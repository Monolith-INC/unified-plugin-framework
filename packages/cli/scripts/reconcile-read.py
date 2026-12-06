"""Read bounded reconciliation inputs through no-follow directory handles."""
import base64
import hashlib
import json
import os
import stat
import sys

MAX_FILE = 256 * 1024
MAX_TOTAL = 4 * 1024 * 1024
MAX_ENTRIES = 1000
MAX_DEPTH = 8


def collect_windows(request):
    # Reuse setup's pinned, non-reparse handles; directory handles deny rename/delete.
    import importlib.util
    from contextlib import ExitStack
    from pathlib import Path
    spec = importlib.util.spec_from_file_location('setup_write_windows', Path(__file__).with_name('setup-write-windows.py'))
    native = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(native)
    root = Path(request['checkout'])
    files, notes, seen = [], [], set()
    count, total = 0, 0

    def note(path, reason):
        notes.append({'path': path, 'reason': reason})

    def visit(path, kind, depth, parts):
        nonlocal count, total
        if depth > MAX_DEPTH or count >= MAX_ENTRIES:
            note(path, 'discovery limit reached')
            return
        count += 1
        target = root.joinpath(*path.split('/'))
        try:
            with ExitStack() as stack:
                native.pin_parent(stack, root, native.components(root, target), False)
                try:
                    handle, info = native.open_handle(stack, target, native.READ_ATTRIBUTES, native.SHARE_READ_WRITE, directory=True)
                    with os.scandir(target) as entries:
                        names = []
                        for entry in entries:
                            names.append(entry.name)
                            if len(names) > MAX_ENTRIES - count:
                                note(path, 'discovery limit reached')
                                return
                    for child in sorted(names):
                        visit(path + '/' + child, kind, depth + 1, parts + [child])
                    return
                except OSError:
                    handle, info = native.open_handle(stack, target, native.READ, native.SHARE_READ_WRITE)
                eligible = path.lower().endswith('.md') if kind == 'markdown' else len(parts) == 2 and len(parts[0]) == 64 and all(c in '0123456789abcdef' for c in parts[0]) and parts[1].endswith('.json')
                if not eligible or path in seen:
                    return
                seen.add(path)
                size = (info.size_high << 32) | info.size_low
                if size > MAX_FILE or total + size > MAX_TOTAL:
                    note(path, 'read limit reached')
                    return
                data = native.read_handle(handle, info)
                total += len(data)
                files.append({'path': path, 'kind': kind, 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': base64.b64encode(data).decode('ascii')})
        except FileNotFoundError:
            note(path, 'missing journal root' if kind == 'journal' and depth == 0 else 'unreadable or unsafe source')
        except (OSError, ValueError):
            note(path, 'unreadable or unsafe source')

    def start(path, kind):
        parts = path.split('/') if isinstance(path, str) else []
        if not parts or any(p in ('', '.', '..') or '\\' in p or ':' in p or p.endswith((' ', '.')) for p in parts):
            note(str(path), 'unsafe path')
            return
        visit(path, kind, 0, [])

    start(request['journalRoot'], 'journal')
    for path in sorted(request.get('sourceRoots', []) + request.get('notes', [])):
        start(path, 'markdown')
    return {'files': sorted(files, key=lambda item: item['path']), 'notes': sorted(notes, key=lambda item: (item['path'], item['reason']))}


def collect(request):
    if os.name == 'nt':
        return collect_windows(request)
    files, notes, seen = [], [], set()
    count, total = 0, 0
    if os.name != 'posix' or not all(hasattr(os, name) for name in ('O_NOFOLLOW', 'O_DIRECTORY')) or os.open not in os.supports_dir_fd:
        return {'files': [], 'notes': [{'path': '.', 'reason': 'secure reading unavailable'}]}
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    try:
        root = os.open(request['checkout'], flags)
    except OSError:
        return {'files': [], 'notes': [{'path': '.', 'reason': 'checkout unavailable or unsafe'}]}

    def note(path, reason):
        notes.append({'path': path, 'reason': reason})

    def visit(parent, name, path, kind, depth, journal_parts):
        nonlocal count, total
        if depth > MAX_DEPTH or count >= MAX_ENTRIES:
            note(path, 'discovery limit reached')
            return
        count += 1
        try:
            fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=parent)
        except FileNotFoundError:
            note(path, 'missing journal root' if kind == 'journal' and depth == 0 else 'unreadable or unsafe source')
            return
        except OSError:
            note(path, 'unreadable or unsafe source')
            return
        try:
            info = os.fstat(fd)
            if stat.S_ISDIR(info.st_mode):
                with os.scandir(fd) as entries:
                    names = []
                    for entry in entries:
                        names.append(entry.name)
                        if len(names) > MAX_ENTRIES - count:
                            note(path, 'discovery limit reached')
                            return
                for child in sorted(names):
                    visit(fd, child, path + '/' + child, kind, depth + 1, journal_parts + [child])
                return
            if not stat.S_ISREG(info.st_mode):
                note(path, 'not a regular file')
                return
            eligible = path.lower().endswith('.md') if kind == 'markdown' else len(journal_parts) == 2 and len(journal_parts[0]) == 64 and all(c in '0123456789abcdef' for c in journal_parts[0]) and journal_parts[1].endswith('.json')
            if not eligible:
                return
            if path in seen:
                return
            seen.add(path)
            if info.st_size > MAX_FILE or total + info.st_size > MAX_TOTAL:
                note(path, 'read limit reached')
                return
            data = bytearray()
            while len(data) <= MAX_FILE:
                chunk = os.read(fd, min(65536, MAX_FILE + 1 - len(data)))
                if not chunk:
                    break
                data.extend(chunk)
            if len(data) > MAX_FILE or total + len(data) > MAX_TOTAL:
                note(path, 'read limit reached')
                return
            total += len(data)
            files.append({'path': path, 'kind': kind, 'sha256': hashlib.sha256(data).hexdigest(), 'bytes': base64.b64encode(data).decode('ascii')})
        except OSError:
            note(path, 'unreadable source')
        finally:
            os.close(fd)

    def start(path, kind):
        parts = path.split('/') if isinstance(path, str) else []
        if not parts or any(p in ('', '.', '..') or '\\' in p for p in parts) or path.startswith('/') or (len(path) > 1 and path[1] == ':'):
            note(str(path), 'unsafe path')
            return
        handle = os.dup(root)
        try:
            for part in parts[:-1]:
                next_handle = os.open(part, flags, dir_fd=handle)
                os.close(handle)
                handle = next_handle
            visit(handle, parts[-1], path, kind, 0, [])
        except FileNotFoundError:
            note(path, 'missing journal root' if kind == 'journal' else 'unreadable or unsafe source')
        except OSError:
            note(path, 'unreadable or unsafe source')
        finally:
            os.close(handle)

    try:
        start(request['journalRoot'], 'journal')
        for path in sorted(request.get('sourceRoots', []) + request.get('notes', [])):
            start(path, 'markdown')
    finally:
        os.close(root)
    return {'files': sorted(files, key=lambda item: item['path']), 'notes': sorted(notes, key=lambda item: (item['path'], item['reason']))}


if __name__ == '__main__':
    try:
        print(json.dumps(collect(json.load(sys.stdin))))
    except (OSError, ValueError, KeyError, TypeError):
        print(json.dumps({'files': [], 'notes': [{'path': '.', 'reason': 'secure reading failed'}]}))
