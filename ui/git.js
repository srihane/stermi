import { invoke } from '@tauri-apps/api/core'
import { $, el, show, ask, button, confirmAction, notice } from './common.js'

const repo = $('#repo')
let token = 0
let busy = false
export async function refresh(p, forced = false) {
  const id = ++token
  if (!p || $('aside').hidden || busy) return
  if (p.remote) {
    repo.branches = []
    repo.textContent = 'Session distante · Utilise Git en ligne de commande.'
    return
  }
  const cwd = p.cwd
  try {
    const { root, branch, branches, files, commits } = await invoke('status', { cwd })
    if (id !== token || p.closed || cwd !== p.cwd) return
    const hash = JSON.stringify([cwd, branch, branches, files, commits])
    if (!forced && repo.dataset.state === hash) return
    repo.dataset.state = hash
    repo.branches = branches
    const scroll = repo.scrollTop
    repo.replaceChildren()
    async function run(action, value = '', preview = false) {
      if (busy) return
      busy = true
      repo.inert = true
      const message = el('div', repo, 'Git · ' + action + '…', 'pending')
      try {
        const out = await invoke('operation', { cwd: root, action, value })
        if (preview) notice(out || 'Aucune différence disponible.', value || 'Git')
        else if (['push', 'fetch', 'pull', 'commit', 'stash', 'apply'].includes(action))
          notice(out || 'Opération terminée.', 'Git · ' + action)
      } catch (e) {
        notice(String(e), 'Git · ' + action)
      } finally {
        busy = false
        repo.inert = false
        message.remove()
        $('#refresh').click()
      }
    }
    const bar = el('div', repo, '', 'tools branch')
    button(
      bar,
      branch,
      () => {
        const page = show('Changer de branche')
        button(page, '＋ Nouvelle branche', () =>
          ask('Créer une branche', 'Nom', '', (name) => run('new', name)),
        )
        for (const name of branches)
          button(page, name, () => {
            page.closest('dialog').close()
            return run('switch', name)
          }).disabled = name === branch
      },
      'Changer de branche',
    )
    button(bar, 'Graphe', () => run('graph', '', true))
    const tools = el('div', repo, '', 'tools')
    for (const name of ['fetch', 'pull', 'push'])
      button(tools, name, () => confirmAction('git ' + name, root + ' · ' + branch, () => run(name)))
    el('h3', repo, 'Changements · ' + files.length)
    if (!files.length) el('p', repo, 'Aucun changement')
    for (const [code, path] of files.slice(0, 200)) {
      const row = el('div', repo, '', 'row')
      el('code', row, code.trim())
      const indexed = code[0] !== ' ' && code !== '??'
      const diff = button(
        row,
        path,
        async () => {
          if (code === '??') {
            notice('Fichier non suivi. Ajoute-le à l’index pour voir son contenu dans le diff.')
            return
          }
          const parts = []
          for (const [action, title] of [
            ['cached', 'Index'],
            ['diff', 'Modifications locales'],
          ]) {
            const text = await invoke('operation', { cwd: root, action, value: path })
            if (text) parts.push(title + '\n' + text)
          }
          notice(parts.join('\n') || 'Aucune différence.', path)
        },
        path,
      )
      diff.className = 'filename'
      if (code[1] !== ' ') button(row, '+', () => run('stage', path), 'Ajouter à l’index')
      if (indexed) button(row, '−', () => run('unstage', path), 'Retirer de l’index')
    }
    if (files.length > 200) el('p', repo, '+ ' + (files.length - 200) + ' fichiers')
    button(repo, 'Commit de l’index', () =>
      ask('Commit · ' + branch, 'Message de commit', '', (msg) => run('commit', msg)),
    ).className = 'primary'
    const stash = el('div', repo, '', 'tools')
    button(stash, 'Stash', () =>
      ask('Mettre les modifications suivies de côté', 'Nom', '', (name) => run('stash', name)),
    )
    button(stash, 'Liste', () => run('stashes', '', true))
    button(stash, 'Appliquer', () =>
      confirmAction('Appliquer le dernier stash', root, () => run('apply')),
    )
    el('h3', repo, 'Derniers commits')
    for (const [hash, title] of commits) {
      const item = el('div', repo, '', 'commit')
      el('span', item, title).title = title
      el('small', item, hash)
    }
    repo.scrollTop = scroll
  } catch (e) {
    if (token === id) {
      delete repo.dataset.state
      repo.branches = []
      repo.textContent = String(e)
    }
  }
}
