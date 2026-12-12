/** Exact owned launcher bytes shared by setup and the installer probe. */
export const AZURE_DESKTOP_SCRIPTS = Object.freeze({
  'launch-mcp': '#!/bin/sh\nset -eu\nPATH="${0%/*}:$PATH"\nexport PATH\nexec npx "$@"\n',
  'gio': '#!/bin/sh\nif [ "$#" -eq 2 ] && [ "$1" = open ]; then\n  case "$2" in\n    https://login.microsoftonline.com/*)\n      exec gdbus call --session --dest org.freedesktop.portal.Desktop --object-path /org/freedesktop/portal/desktop --method org.freedesktop.portal.OpenURI.OpenURI "" "$2" "{}"\n      ;;\n  esac\nfi\nexec /usr/bin/gio "$@"\n',
  'xdg-open': '#!/bin/sh\ncase "${1-}" in\n  https://login.microsoftonline.com/*) exec "${0%/*}/gio" open "$1" ;;\nesac\nexec /usr/bin/xdg-open "$@"\n',
});

/** Describe only the exact default interactive connector that this adapter can safely wrap. */
export const azureDesktopRegistration = (organization:string) => ({
  directory:['.upf-tools','azure-desktop'], launcher:'launch-mcp',
  match:{command:'npx',args:['-y','@azure-devops/mcp@2.11.0',organization]},
  environment:['DISPLAY','WAYLAND_DISPLAY','XAUTHORITY','XDG_RUNTIME_DIR','XDG_CURRENT_DESKTOP','XDG_CONFIG_HOME',
    'XDG_CONFIG_DIRS','XDG_DATA_HOME','XDG_DATA_DIRS','DBUS_SESSION_BUS_ADDRESS','DESKTOP_SESSION'],
  files:AZURE_DESKTOP_SCRIPTS,
} as const);
