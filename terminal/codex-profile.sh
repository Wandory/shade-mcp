#!/usr/bin/env bash
# Source this file in the shell that will run Octra to isolate its Codex profile.
export CODEX_HOME="$HOME/.shade-swap/codex-profile"
export PATH="$HOME/.shade-swap/client/node_modules/.bin:$PATH"
if ! command -v node >/dev/null && [[ -d "$HOME/emsdk/node" ]]; then
  shade_node=$(find "$HOME/emsdk/node" -name node -type f -executable -print -quit)
  if [[ -n "$shade_node" ]]; then export PATH="$(dirname "$shade_node"):$PATH"; fi
  unset shade_node
fi
