import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const win = process.platform === 'win32'
const setup =
  'source terminal/codex-profile.sh && python3 terminal/codex-setup.py'
execFileSync(
  win ? 'wsl.exe' : 'bash',
  win
    ? [
        '--exec',
        'bash',
        '-lc',
        setup + ' "$1"',
        'shade',
        join(homedir(), '.shade-swap'),
      ]
    : ['-lc', setup],
  { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: 'inherit' },
)
