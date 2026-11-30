#!/usr/bin/env sh
set -eu
project=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
cd "$project/extension"
npm ci
npm run package:vsix
"${CODE_SERVER_BIN:-$HOME/.local/bin/code-server}" --install-extension "$project/extension/codeblip-classroom.vsix" --force
printf '%s\n' 'CodeBlip extension installed. Reload open IDE windows.'
