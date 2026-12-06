"""Decode confined journal observations with the installed continuity codec."""
import json
import sys
from dataclasses import asdict

sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
from session_codec import decode, request as decode_request, session
from session_model import Ready, Session, existing_event, latest, identity
from session_store import revision_token
from session_model import Request


def main(data):
    parsed = []
    bad = []
    versions = []
    own_folder = identity(data['chat'])
    for item in data['files']:
        folder, name = item['path'].rsplit('/', 2)[-2:]
        raw = item['content'].encode('utf-8')
        record = session(decode(item['content']))
        valid = isinstance(record, Session) and identity(record.chat) == folder and name == record.id + '.json'
        if folder == own_folder:
            versions.append((name, identity(raw.hex())))
            if not valid or record.chat != data['chat'] or record.checkout != data['checkout']:
                bad.append(item['path'])
        if valid and record.checkout == data['checkout']:
            parsed.append(record)
    own = tuple(s for s in parsed if s.chat == data['chat'])
    if 'checkpoint' in data:
        checkpoint = decode_request(data['checkpoint'])
        replay = existing_event(checkpoint, own) if isinstance(checkpoint, Request) else None
        return {'sessionId': replay.session.id if isinstance(replay, Ready) else None}
    ids = {s.id for s in own}
    ancestors = [s.previous for s in own if s.previous]
    external = {s.id for s in parsed if s.chat != data['chat']}
    roots = [s for s in own if not s.previous or s.previous not in ids]
    if len(ids) != len(own) or len(ancestors) != len(set(ancestors)) or (own and len(roots) != 1) or any(s.previous and s.previous not in external for s in roots):
        bad.append('invalid journal chain')
    head = latest(own)
    if own and (head is None or sum(s.id not in set(ancestors) for s in own) != 1):
        bad.append('invalid journal chain')
    if not own:
        candidates = tuple(s for s in parsed if s.chat != data['chat'])
        ancestors = {s.previous for s in candidates}
        head = max((s for s in candidates if s.id not in ancestors), key=lambda s: (s.observed_at, s.started_at, s.id), default=None)
    request = Request('revision', data['chat'], data['checkout'])
    return {'bad': bad, 'revision': revision_token(request, tuple(sorted(versions))),
            'progress': asdict(head.progress) if head is not None else {'orientation': [], 'decisions': [], 'evidence': [], 'unfinished': []}}

try:
    print(json.dumps(main(json.load(sys.stdin))))
except (OSError, ValueError, TypeError, KeyError, ImportError, RecursionError):
    print(json.dumps({'error': 'journal decoder unavailable'}))
