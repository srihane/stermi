import { createUpdates } from './updates.js'
import { invoke } from '@tauri-apps/api/core'
import { $, el, show, sheet, notice, button, toggle, pick, load, confirmAction } from './common.js'

const themes = {
  Stermi: ['#101217', '#e0e5ee', '#66e4bc', '#365367'],
  'Tokyo Night': ['#1a1b26', '#c0caf5', '#7aa2f7', '#33467c'],
  Nord: ['#2e3440', '#eceff4', '#88c0d0', '#4c566a'],
  Dracula: ['#282a36', '#f8f8f2', '#bd93f9', '#44475a'],
  Catppuccin: ['#1e1e2e', '#cdd6f4', '#f5c2e7', '#45475a'],
  Clair: ['#fafafa', '#202337', '#365e91', '#b9d6fe'],
}
export const preferences = {
  theme: 'Stermi',
  size: 15,
  font: 'Cascadia Mono',
  cursor: 'block',
  blink: true,
  restore: true,
  history: false,
  updates: true,
  ...load('preferences', {}),
}
export function options() {
  const p = preferences
  const [background, foreground, cursor, selectionBackground] = themes[p.theme] || themes.Stermi
  const light = p.theme === 'Clair'
  return {
    cursorBlink: p.blink,
    cursorStyle: p.cursor,
    fontFamily: p.font + ', Menlo, Consolas, monospace',
    fontSize: p.size,
    lineHeight: 1.26,
    scrollback: 10000,
    theme: {
      background,
      foreground,
      cursor,
      selectionBackground,
      green: light ? '#006c4d' : '#66e4bc',
      blue: light ? '#1450a3' : '#85b5ff',
      red: light ? '#b3233c' : '#ff8898',
      yellow: light ? '#855700' : '#ffd389',
    },
  }
}
export function settings(apply, select) {
  const root = show('Préférences')
  function change(key, value) {
    preferences[key] = value
    localStorage.preferences = JSON.stringify(preferences)
    apply()
  }
  const p = preferences
  el('h3', root, 'Terminal')
  pick(
    root,
    'Shell par défaut',
    [...select.options].map((o) => o.value),
    select.value,
    (v) => {
      select.value = v
      select.onchange()
    },
  )
  pick(root, 'Thème', Object.keys(themes), p.theme, (v) => change('theme', v))
  pick(
    root,
    'Police',
    ['Cascadia Mono', 'Consolas', 'Menlo', 'JetBrains Mono', 'Fira Code', 'Courier New', 'monospace'],
    p.font,
    (v) => change('font', v),
  )
  pick(
    root,
    'Taille du texte',
    Array.from({ length: 21 }, (_, i) => 10 + i),
    p.size,
    (v) => change('size', +v),
  )
  pick(root, 'Curseur', ['block', 'bar', 'underline'], p.cursor, (v) => change('cursor', v))
  toggle(root, 'Curseur clignotant', p.blink, (v) => change('blink', v))
  el('h3', root, 'Session')
  toggle(root, 'Restaurer les onglets au lancement', p.restore, (v) => change('restore', v))
  toggle(root, 'Historique local de la palette', p.history, (v) => {
    change('history', v)
    if (!v) localStorage.removeItem('history')
  })
  el(
    'p',
    root,
    'Les commandes choisies dans la palette restent sur cet ordinateur. Désactiver cette option efface leur historique.',
  )
  toggle(root, 'Vérifier au lancement puis toutes les 6 heures', p.updates, (v) => {
    change('updates', v)
    if (v) updates.check()
  })
  button(root, 'Vérifier les mises à jour', () => updates.check(true))
}

export const updates = createUpdates({
  request: (install) => invoke('update_app', { install }),
  badge: $('#upgrade'),
  enabled: () => preferences.updates,
  message: (text) => notice(text, 'Mises à jour'),
  confirm: (version, install) => confirmAction(
    'Installer Stermi ' + version + ' ?',
    'Stermi téléchargera la mise à jour et redémarrera. Les processus actifs seront interrompus. Enregistre ton travail avant de confirmer.',
    install,
  ),
})
export function accounts(openSSH, insert) {
  const root = show('Comptes Git')
  el(
    'p',
    root,
    'Connexion HTTPS avec Git Credential Manager. Ton navigateur peut s’ouvrir pour autoriser le compte.',
  )
  for (const provider of ['github', 'gitlab']) {
    const title = provider === 'github' ? 'GitHub' : 'GitLab.com'
    el('h3', root, title)
    const row = el('div', root, '', 'tools')
    const result = el('p', root)
    const auth = async (mode) => {
      row.inert = true
      result.textContent = 'Connexion en cours…'
      try {
        result.textContent = (await invoke('account', { provider, mode })) || 'Aucun compte enregistré.'
      } catch (e) {
        result.textContent = String(e)
      } finally {
        row.inert = false
      }
    }
    button(row, 'Connexion OAuth', () => auth('browser')).className = 'primary'
    if (provider === 'github') {
      button(row, 'Code appareil', () => insert('git credential-manager github login --device'))
      button(row, 'Comptes', () => auth('list'))
    } else button(row, 'Autres méthodes', () => auth('select'))
  }
  el('h3', root, 'SSH')
  button(root, 'Gérer les connexions SSH', () => {
    sheet.close()
    openSSH()
  })
  el(
    'p',
    root,
    'Les options ci-dessous préparent la commande dans le terminal. Vérifie-la avant de valider avec Entrée.',
  )
  const row = el('div', root, '', 'tools')
  for (const host of ['github.com', 'gitlab.com'])
    button(row, 'Tester ' + host, () => insert('ssh -T git@' + host))
}
const commands = [
  'git status',
  'git status --short',
  'git diff',
  'git diff --staged',
  'git log --oneline --graph',
  'git branch -a',
  'git switch ',
  'git switch -c ',
  'git fetch',
  'git pull --ff-only',
  'git push',
  'git stash list',
  'git remote -v',
  'git add ',
  'git commit -m ""',
  'npm run dev',
  'npm test',
  'npm run build',
  'cargo test',
  'cargo build',
  'docker ps',
  'docker compose up',
  'wsl --list --verbose',
]
export function palette(insert, paths, remote, branches) {
  const root = show('Palette de commandes')
  const field = el('input', root)
  field.placeholder = 'Rechercher une commande…'
  field.autocomplete = 'off'
  el('p', root, '↑ ↓ Sélectionner · Tab Compléter · Entrée Insérer sans exécuter')
  const favorites = load('favorites', [])
  const pin = button(root, '☆ Ajouter aux favoris', () => {
    const value = field.value.trim()
    if (!value) return
    const pos = favorites.indexOf(value)
    if (pos < 0) favorites.unshift(value)
    else favorites.splice(pos, 1)
    localStorage.favorites = JSON.stringify(favorites)
    render()
  })
  const results = el('div', root)
  const history = preferences.history && !remote ? load('history', []) : []
  const safe = (v) => /^[\w.\/-]+$/.test(v)
  const list = [
    ...new Set([
      ...history,
      ...commands,
      ...(remote ? [] : branches.filter(safe).map((v) => 'git switch ' + v)),
      ...paths.filter(safe).map((v) => 'git add -- ' + v),
    ]),
  ]
  let index = 0,
    filtered = []
  function choose(cmd) {
    if (!cmd || /[\r\n\x00-\x1f]/.test(cmd)) return
    if (preferences.history && !remote && !/(token|password|secret|key|https?:|@|bearer)/i.test(cmd))
      localStorage.history = JSON.stringify([cmd, ...history.filter((s) => s !== cmd)].slice(0, 100))
    insert(cmd)
  }
  function render() {
    const terms = field.value.toLowerCase().split(/\s+/)
    pin.hidden = !field.value.trim()
    pin.textContent = favorites.includes(field.value.trim())
      ? '★ Retirer des favoris'
      : '☆ Enregistrer cette commande localement'
    filtered = [...new Set([...favorites, ...list])].filter((cmd) =>
      terms.every((t) => cmd.toLowerCase().includes(t)),
    )
    results.replaceChildren()
    filtered.slice(0, 80).forEach((cmd, i) => {
      const item = button(results, cmd, () => choose(cmd))
      if (i === index) item.className = 'chosen'
      if (favorites.includes(cmd)) el('small', item, '★')
      else if (history.includes(cmd)) el('small', item, 'Historique')
    })
    if (!filtered.length) el('p', results, 'Entrée pour insérer cette commande.')
  }
  field.oninput = () => {
    index = 0
    render()
  }
  field.onkeydown = (e) => {
    if (e.isComposing) return
    if (e.key === 'Enter') {
      e.preventDefault()
      choose(filtered[index] || field.value)
    }
    if (e.key === 'Tab' && filtered[index]) {
      e.preventDefault()
      field.value = filtered[index]
      index = 0
      render()
    }
    if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      index = Math.max(0, Math.min(filtered.length - 1, 79, index + (e.key === 'ArrowDown' ? 1 : -1)))
      render()
      results.children[index]?.scrollIntoView({ block: 'nearest' })
    }
  }
  render()
  field.focus()
}
