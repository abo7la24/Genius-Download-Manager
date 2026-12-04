// Builds a new GDM version, ready to publish. It sends nothing anywhere.
//
//   npm run release -- --en "What is new" --ar "..." --fr "..."
//
// Before it: raise "version" in package.json (GDM only updates to a higher number).
// After it: create the GitHub release on the web page and attach the installer, then run publish.ps1 -Release.
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const pkg = require('../package.json')
const { isNewer } = require('../main/updater.cjs')
const repo = 'https://github.com/abo7la24/Genius-Download-Manager'
const tag = `v${pkg.version}`
const run = (cmd, args, opts = {}) => {
  if (spawnSync(cmd, args, { stdio: 'inherit', ...opts }).status !== 0) { console.error(`Failed: ${cmd} ${args.join(' ')}`); process.exit(1) }
}

const published = await (await fetch(pkg.gdmUpdateUrl)).json()
if (!isNewer(pkg.version, published.version)) {
  console.error(`Version ${published.version} is already published. Raise "version" in package.json first.`)
  process.exit(1)
}

run('npx', ['vite', 'build'], { shell: true })
run('npx', ['electron-builder', '--win', 'nsis'], { shell: true, env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' } })
run(process.execPath, ['scripts/make-update.mjs', '--base', `${repo}/releases/download/${tag}/`, ...process.argv.slice(2)])

console.log(`
Next:
  1. Commit the new version.
  2. Open ${repo}/releases/new
     Tag: ${tag}    Attach: release/update/GDM-Setup-${pkg.version}.exe    then "Publish release".
  3. Run: powershell -ExecutionPolicy Bypass -File ..\\publish.ps1 -Release`)
