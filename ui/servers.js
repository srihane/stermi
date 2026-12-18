import { invoke } from '@tauri-apps/api/core'
const key = 'stermi.servers.v1'
export function setupServers(connect) {
  const dialog = document.querySelector('#ssh')
  const form = dialog.querySelector('form')
  const list = dialog.querySelector('#saved')
  const heading = dialog.querySelector('#heading')
  const fields = form.elements
  const servers = JSON.parse(localStorage.getItem(key) || '[]')
  let editing = -1
  const result = document.querySelector('#testResult')
  const test = document.querySelector('#testServer')
  let revision = 0
  function clearTest() {
    revision++
    result.textContent = ''
  }
  const reset = () => {
    clearTest()
    editing = -1
    heading.textContent = 'Ajouter un serveur'
    for (const field of form.querySelectorAll('input')) field.setCustomValidity('')
  }
  function save() {
    localStorage.setItem(key, JSON.stringify(servers))
    form.reset()
    render()
  }
  function render() {
    list.replaceChildren()
    const grouped = servers
      .map((s, i) => ({ s, i }))
      .sort((a, b) => (a.s.group || '').localeCompare(b.s.group || ''))
    let last
    grouped.forEach(({ s, i }) => {
      if (s.group && last !== s.group) {
        const section = document.createElement('h3')
        section.textContent = s.group
        list.append(section)
      }
      last = s.group
      const row = document.createElement('div')
      list.append(row)
      function action(text, run) {
        const button = document.createElement('button')
        button.textContent = text
        button.onclick = run
        row.append(button)
        return button
      }
      const open = action(s.label, () => {
        dialog.close()
        connect(s)
      })
      const address = document.createElement('small')
      address.textContent =
        (s.user ? s.user + '@' : '') +
        s.host +
        (s.port ? ' · ' + s.port : '') +
        (s.environment && s.environment !== 'Standard' ? ' · ' + s.environment : '')
      if (s.environment === 'Production') address.className = 'production'
      open.append(address)
      action('SFTP', () => {
        dialog.close()
        connect({ ...s, sftp: true })
      })
      action('Modifier', () => {
        form.reset()
        editing = i
        heading.textContent = 'Modifier le serveur'
        for (const name of ['label', 'user', 'port', 'host', 'group']) fields[name].value = s[name] ?? ''
        fields.environment.value = s.environment || 'Standard'
        fields.label.focus()
      })
      action('Supprimer', () => {
        if (confirm('Supprimer le favori « ' + s.label + ' » ?')) {
          servers.splice(i, 1)
          save()
        }
      })
    })
  }
  form.onreset = reset
  form.oninput = (e) => {
    e.target.setCustomValidity('')
    clearTest()
  }
  const read = () => {
    const s = Object.fromEntries(new FormData(form))
    for (const name of Object.keys(s)) s[name] = s[name].trim()
    s.port = s.port ? Number(s.port) : null
    return s
  }
  document.querySelector('#tryServer').onclick = () => {
    if (!fields.host.reportValidity() || !fields.port.reportValidity()) return
    const s = read()
    dialog.close()
    connect({ ...s, label: s.label || s.host, temporary: true })
  }
  test.onclick = async () => {
    if (!fields.host.reportValidity() || !fields.port.reportValidity()) return
    const token = ++revision
    test.disabled = true
    result.textContent = 'Vérification SSH…'
    try {
      const message = await invoke('test_ssh', { server: read() })
      if (token === revision) result.textContent = message
    } catch (error) {
      if (token === revision) result.textContent = String(error)
    } finally {
      test.disabled = false
    }
  }
  form.onsubmit = (e) => {
    e.preventDefault()
    const s = read()
    const invalid = (name, message) => {
      fields[name].setCustomValidity(message)
      fields[name].reportValidity()
    }
    if (!s.label || servers.some((v, i) => i !== editing && v.label === s.label))
      return invalid('label', 'Choisis un nom unique.')
    if (!/^(?!-)[a-z0-9._-]+$/i.test(s.host)) {
      try {
        if (!s.host.includes(':') || !new URL('http://[' + s.host + ']/').hostname) throw Error()
      } catch {
        return invalid('host', 'Indique un hôte, un alias ou une adresse IP.')
      }
    }
    if (!/^(?!-)[a-z0-9._-]*$/i.test(s.user)) return invalid('user', 'Utilisateur invalide.')
    servers[editing < 0 ? servers.length : editing] = s
    save()
  }
  document.querySelector('#servers').onclick = () => {
    form.reset()
    render()
    dialog.showModal()
  }
  document.querySelector('#dismiss').onclick = () => dialog.close()
}
