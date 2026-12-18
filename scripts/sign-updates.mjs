import { readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const { version } = config
const key = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH || join(homedir(), '.tauri', 'stermi', 'updater.key')
if (readFileSync(key + '.pub', 'utf8').trim() !== config.plugins.updater.pubkey) {
  throw new Error('La clé de signature ne correspond pas à Stermi.')
}
const files = [
  'installers/Stermi_' + version + '_x64-setup.exe',
  'installers/Stermi-' + version + '.app.tar.gz',
  'installers/Stermi-' + version + '-universal.pkg',
]
for (const path of files) if (!statSync(path).size) throw new Error('Fichier vide · ' + path)
for (const path of files) {
  execFileSync(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js', 'signer', 'sign', '--app-version', version, path], {
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '' },
    stdio: 'inherit',
  })
}
await import('./manifest.mjs')
