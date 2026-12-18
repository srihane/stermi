import { readFileSync, writeFileSync, statSync } from 'node:fs'
const config = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'))
const { version } = config
if (!config.plugins.updater.pubkey) throw new Error('Public key missing in tauri.conf.json')
function asset(name) {
  if (!statSync('installers/' + name).size) throw new Error('Empty installer')
  const signature = readFileSync('installers/' + name + '.sig', 'utf8').trim()
  if (!signature) throw new Error('Missing signature')
  return {
    signature,
    url: 'https://github.com/srihane/stermi/releases/download/v' + version + '/' + name,
  }
}
const mac = asset('Stermi-' + version + '.app.tar.gz')
const windows = asset('Stermi_' + version + '_x64-setup.exe')
writeFileSync(
  'installers/latest.json',
  JSON.stringify(
    {
      version,
      pub_date: new Date().toISOString(),
      platforms: { 'darwin-aarch64': mac, 'darwin-x86_64': mac, 'windows-x86_64': windows },
    },
    null,
    2,
  ),
)
