import { register } from './octra.mjs'

if (process.argv.includes('--codex')) await import('./codex-setup.mjs')

if (process.argv.includes('--classic')) {
  register()
  console.log(
    'Registered @shade for the optional private form. Run npm run octra.',
  )
} else {
  await import('./background.mjs')
}
