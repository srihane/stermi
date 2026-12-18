// Background checks only fetch metadata. Installing requires explicit confirmation.
export function createUpdates({ request, badge, confirm, message, enabled }) {
  let checking = null
  let installing = false
  let available = null

  function render(version) {
    available = version
    badge.hidden = !version
    badge.disabled = installing
    badge.textContent = installing ? 'Mise à jour…' : version ? '↑ Mettre à jour · ' + version : ''
    badge.title = version ? 'Installer Stermi ' + version : ''
  }

  async function install(version) {
    if (installing || version !== available) return
    installing = true
    render(version)
    message('Téléchargement et vérification de la signature…')
    try {
      await request(version)
      message('Mise à jour installée. Redémarrage de Stermi…')
    } catch (error) {
      message(String(error))
    } finally {
      installing = false
      render(available)
    }
  }

  badge.onclick = () => {
    if (!available || installing) return
    const version = available
    confirm(version, () => install(version))
  }

  async function check(manual = false) {
    if (installing || (!manual && !enabled())) return
    if (!checking) checking = request(null).finally(() => { checking = null })
    try {
      const version = await checking
      if (installing || (!manual && !enabled())) return
      render(version)
      if (manual) {
        if (version) badge.onclick()
        else message('Stermi est à jour.')
      }
    } catch (error) {
      if (manual) message(String(error))
    }
  }

  function start() {
    check()
    return setInterval(() => check(), 6 * 60 * 60 * 1000)
  }
  return { check, start }
}
