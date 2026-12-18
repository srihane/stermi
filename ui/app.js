import { invoke, Channel } from '@tauri-apps/api/core'
import { Terminal } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { SearchAddon } from '@xterm/addon-search'
import '@xterm/xterm/css/xterm.css'
import {
  createIcons,
  Server,
  SquareTerminal,
  Plus,
  FolderOpen,
  Columns2,
  Search,
  PanelRight,
  GitBranch,
  RefreshCw,
  ArrowDown,
  X,
  Folder,
  Settings,
  Command,
  PanelsTopLeft,
  UserRound,
} from 'lucide'
import { setupServers } from './servers.js'
createIcons({
  icons: {
    Server,
    SquareTerminal,
    Plus,
    FolderOpen,
    Columns2,
    Search,
    PanelRight,
    GitBranch,
    RefreshCw,
    ArrowDown,
    X,
    Folder,
    Settings,
    Command,
    PanelsTopLeft,
    UserRound,
  },
})
import { $, el, sheet, show, ask, confirmAction, notice, load, button } from './common.js'
import { refresh as gitRefresh } from './git.js'
import { preferences, options, settings, accounts, palette, updates } from './tools.js'
let testing = false,
  restoring = false
let current,
  seq = 0,
  profiles,
  home
const tabs = [],
  select = $('select'),
  repo = $('#repo')
const active = () => current?.active
function footer() {
  const p = active()
  $('#path').textContent = p.server?.host || p.cwd
  $('#size').textContent = p.term.cols + ' × ' + p.term.rows
  $('#shell').textContent = p.dead ? 'Session terminée' : p.name
}
function refresh(force = false) {
  return gitRefresh(active(), force)
}
function focus(p) {
  const changed = active() !== p
  current = p.tab
  current.active = p
  for (const t of tabs) {
    t.page.hidden = t !== current
    t.button.classList.toggle('on', t === current)
  }
  for (const v of current.panes) v.box.classList.toggle('selected', v === p)
  footer()
  if (changed) {
    delete repo.dataset.state
    repo.replaceChildren()
    refresh()
    save()
  }
  p.term.focus()
}
function close(p) {
  if (p.closed) return
  if (p.tab.panes.length === 1 && !restoring && !p.server?.temporary) remember(p.tab)
  const t = p.tab
  p.closed = true
  p.observer.disconnect()
  p.term.dispose()
  p.box.remove()
  invoke('close_session', { id: p.id })
  t.panes.splice(t.panes.indexOf(p), 1)
  if (!t.panes.length) {
    t.page.remove()
    t.button.remove()
    tabs.splice(tabs.indexOf(t), 1)
    if (t === current) {
      current = null
      if (tabs.length) focus(tabs.at(-1).active)
      else create()
    }
  } else {
    if (t.active === p) {
      if (t === current) focus(t.panes[0])
      else t.active = t.panes[0]
    }
    decorate(t)
  }
  save()
}
async function create(
  cwd = active()?.cwd || home,
  split = false,
  server = null,
  shell = select.value,
  paused = false,
) {
  const profile = Math.max(
    0,
    profiles.findIndex((v) => v[0] === shell),
  )
  const name = server ? (server.sftp ? 'SFTP · ' : 'SSH · ') + server.label : profiles[profile][0]
  let tab = current
  if (!split || !tab) {
    tab = { panes: [], page: el('section', $('article')), button: el('button', $('nav')) }
    tabs.push(tab)
    el('span', tab.button, server?.label || cwd.split(/[\\/]/).filter(Boolean).pop() || name)
    tab.button.title = server?.host || cwd
    wireTab(tab)
    tab.button.onclick = () => focus(tab.active)
    el('em', tab.button, '×').onclick = (e) => {
      e.stopPropagation()
      closeTab(tab)
    }
    tab.button.scrollIntoView({ block: 'nearest' })
  } else if (tab.panes.length >= 3) return
  const id = ++seq,
    box = el('div', tab.page, '', 'pane'),
    bar = el('div', box, '', 'bar')
  el('b', bar, '❯_')
  el('span', bar, name)
  if (server?.environment === 'Production') el('strong', bar, 'PRODUCTION', 'production')
  const x = el('button', bar, '×')
  x.title = 'Fermer la session'
  const host = el('div', box, '', 'host')
  const term = new Terminal(options())
  const fit = new FitAddon(),
    search = new SearchAddon()
  term.loadAddon(fit)
  term.loadAddon(search)
  term.open(host)
  const remote = !!server || name === 'WSL'
  const p = { term, box, id, name, cwd, tab, search, server, remote, fit, shell: profiles[profile][0] }
  if (!remote) {
    term.parser.registerOscHandler(9337, (path) => {
      if (/^[a-z]:[\\/]/i.test(path)) directory(p, path)
      return true
    })
    term.parser.registerOscHandler(7, (url) => {
      try {
        const path = decodeURIComponent(new URL(url).pathname)
        if (/^\/[a-z]:\//i.test(path)) directory(p, path.slice(1))
      } catch {}
      return true
    })
  }
  tab.panes.push(p)
  x.onclick = () => close(p)
  box.onmousedown = () => {
    if (active() !== p) focus(p)
  }
  term.textarea.addEventListener('focus', () => {
    if (active() !== p) focus(p)
  })
  focus(p)
  fit.fit()
  const resize = () => {
    if (host.clientWidth > 40) {
      fit.fit()
      if (active() === p) footer()
    }
  }
  p.observer = new ResizeObserver(resize)
  p.observer.observe(host)
  term.onResize(({ cols, rows }) => {
    if (p.ready && !p.dead) invoke('resize', { id, cols, rows }).catch(console.error)
  })
  term.onData((data) => {
    if (!p.dead && !p.paused) invoke('write_session', { id, data }).catch(console.error)
  })
  term.attachCustomKeyEventHandler((e) => {
    const k = e.key.toLowerCase()
    if ((e.metaKey || (e.ctrlKey && e.shiftKey)) && ['t', 'd', 'w', 'f', 'p', 'h', 'r'].includes(k))
      return false
    if ((e.metaKey || e.ctrlKey) && k === 'c' && term.hasSelection()) {
      if (e.type === 'keydown') navigator.clipboard.writeText(term.getSelection())
      return false
    }
    if ((e.metaKey || e.ctrlKey) && k === 'v') return false
    return true
  })
  function reconnect() {
    const resume = button(bar, server ? 'Reconnecter' : 'Relancer', async () => {
      resume.remove()
      term.reset()
      await launch()
      term.focus()
    })
  }
  async function launch() {
    p.paused = false
    p.dead = false
    p.ready = false
    const output = new Channel()
    output.onmessage = (bytes) => {
      if (p.closed) return
      if (bytes.length) term.write(new Uint8Array(bytes))
      else {
        p.dead = true
        term.writeln('\r\n[Session terminée]')
        invoke('close_session', { id })
        footer()
        reconnect()
      }
    }
    try {
      const { cols, rows } = term
      await invoke('open_session', {
        options: { id, profile, server, sftp: !!server?.sftp, cwd: p.cwd, cols, rows },
        output,
      })
      if (p.closed) return invoke('close_session', { id })
      p.ready = true
      if (!p.dead && (cols !== term.cols || rows !== term.rows))
        await invoke('resize', { id, cols: term.cols, rows: term.rows })
    } catch (e) {
      if (!p.closed && !p.dead) {
        p.dead = true
        term.writeln(String(e))
        footer()
        reconnect()
      }
    }
  }
  if (server && paused) {
    p.paused = true
    reconnect()
    term.writeln('Session suspendue · ' + server.host)
  } else await launch()
  return p
}
$('#plus').onclick = () => create()
$('#split').onclick = () => create(undefined, true)
$('#folder').onclick = $('#choose').onclick = async () => {
  const path = await invoke('folder')
  if (path) create(path)
}
$('#panel').onclick = () => {
  $('aside').hidden = !$('aside').hidden
  save()
  refresh()
  active()?.term.focus()
}
$('#refresh').onclick = () => refresh(true)
$('#find').onclick = () => {
  $('form').hidden = false
  $('input').focus()
}
$('#hide').onclick = () => {
  $('form').hidden = true
  active().term.focus()
}
$('form').onsubmit = (e) => {
  e.preventDefault()
  active().search.findNext($('input').value)
}
window.addEventListener(
  'keydown',
  (e) => {
    if ($('dialog[open]')) return
    if (e.key === 'Escape' && !$('form').hidden) $('#hide').click()
    if (!active() || !(e.metaKey || (e.ctrlKey && e.shiftKey))) return
    const fn = {
      p: () => $('#commands').click(),
      h: () => $('#spaces').click(),
      r: reopen,
      t: () => create(),
      d: () => create(undefined, true),
      w: () => close(active()),
      f: () => $('#find').click(),
    }[e.key.toLowerCase()]
    if (fn) {
      e.preventDefault()
      fn()
    }
  },
  true,
)
async function init() {
  ;[profiles, home] = await Promise.all([invoke('profiles'), invoke('home')])
  for (const [name] of profiles) el('option', select, name)
  select.value = profiles.some(([name]) => name === localStorage.shell)
    ? localStorage.shell
    : profiles[0][0]
  select.onchange = () => {
    localStorage.shell = select.value
  }
  testing = await invoke('smoke_mode')
  if(testing) await invoke('smoke_trace',{stage:'init'})
  if (testing) select.selectedIndex = 0
  setupServers((server) => create(home, false, server))
  apply()
  const state = !testing && preferences.restore && load('session', null)
  if (state?.tabs?.length) await restore(state)
  else await create()
  if (!testing) updates.start()
  setInterval(async () => {
    if (!document.hasFocus()) return
    const p = active()
    if (p && !p.remote && !p.dead && navigator.platform.includes('Mac')) {
      const dir = await invoke('session_dir', { id: p.id })
      if (dir) directory(p, dir)
    }
    refresh()
  }, 3500)
}
init()
  .then(smoke)
  .catch(async (e) => {
    el('p', $('article'), String(e))
    if (await invoke('smoke_mode')) {
      await invoke('smoke_trace', {stage:String(e)})
      await invoke('finish_smoke', {ok:false})
    }
  })

async function smoke() {
  if (!(await invoke('smoke_mode'))) return
  await invoke('smoke_trace',{stage:'shell'})
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const p = active()
  await delay(800)
  p.term.input("echo 'STERMI")
  p.term.input(' ')
  p.term.input(' ')
  p.term.input("OK'\r")
  for (let i = 0; i < 80; i++) {
    await delay(150)
    const b = p.term.buffer.active
    const expected = 'STERMI  OK'
    const rendered = p.box.querySelector('.xterm-rows')
    if (
      Array.from({ length: b.length }, (_, n) => b.getLine(n).translateToString(true)).includes(
        expected,
      ) &&
      [...rendered.children].some((row) => row.innerText.trimEnd() === expected)
    ) {
      await invoke('smoke_trace',{stage:'split'})
      await create(p.cwd, true)
      await invoke('smoke_trace',{stage:'opened'})
      let ok = active().ready && current.panes.length === 2
      rename(current)
      $('#content input').value = 'Test Stermi'
      $('#content button').click()
      ok = ok && snapshot(current).label === 'Test Stermi'
      close(active())
      await invoke('smoke_trace',{stage:'closed'})
      for (const id of ['spaces', 'commands', 'settings', 'accounts']) {
        $('#' + id).click()
        ok = ok && sheet.open && $('#content').childElementCount > 0
        sheet.close()
      }
      $('#servers').click()
      ok = ok && $('#ssh').open && !!$('#testServer')
      const saved = localStorage.getItem('stermi.servers.v1')
      $('#editor [name=host]').value = '-invalid'
      $('#testServer').click()
      for (let n = 0; n < 40 && $('#testServer').disabled; n++) await delay(50)
      ok =
        ok &&
        $('#testResult').textContent.includes('invalide') &&
        localStorage.getItem('stermi.servers.v1') === saved
      $('#dismiss').click()
      const original = snapshot(current)
      await invoke('smoke_trace',{stage:'restore'})
      await fromSnapshot(original)
      ok = ok && tabs.length === 2 && current.label === 'Test Stermi' && active().shell === p.shell
      closeTab(current)
      ok = ok && active() === p
      if (navigator.platform.startsWith('Win')) {
        p.term.input('Set-Location -LiteralPath $env:SystemRoot\r')
        for (let n = 0; n < 30 && p.cwd === home; n++) await delay(100)
        if (p.cwd === home) return invoke('finish_smoke', { ok: false })
        for (const [shell, cmd] of [
          ['CMD', 'cd /d %SystemRoot%'],
          ['Git Bash', 'cd /c/Windows'],
        ]) {
          if (!profiles.some((v) => v[0] === shell)) continue
          await invoke('smoke_trace',{stage:shell})
          const extra = await create(home, false, null, shell)
          await delay(1100)
          extra.term.input(cmd + '\r')
          for (let n = 0; n < 40 && !/windows$/i.test(extra.cwd); n++) await delay(100)
          if (!/windows$/i.test(extra.cwd)) return invoke('finish_smoke', { ok: false })
          close(extra)
        }
      }
      await invoke('finish_smoke', { ok: ok && active() === p })
      return
    }
  }
  await invoke('finish_smoke', { ok: false })
}

const closed = [],
  menu = $('#context')
function basename(s) {
  return s.split(/[\\/]/).filter(Boolean).pop() || s
}
function directory(p, dir) {
  if (p.closed || dir === p.cwd || !dir || dir.includes('\0')) return
  p.cwd = dir
  if (p.tab.panes[0] === p) {
    p.tab.button.title = dir
    decorate(p.tab)
  }
  if (p === active()) {
    footer()
    refresh()
  }
  save()
}
function decorate(t) {
  const p = t.panes[0]
  if (!p) return
  t.button.firstChild.textContent = (t.pin ? '◆ ' : '') + (t.label || p.server?.label || basename(p.cwd))
  t.button.style.color = t.color || ''
  t.button.lastChild.hidden = !!t.pin
}
function snapshot(t) {
  const { label, color, pin } = t
  return {
    label,
    color,
    pin,
    vertical: t.page.classList.contains('stack'),
    index: t.panes.indexOf(t.active),
    panes: t.panes.map(({ cwd, shell, server }) => ({ cwd, shell, server })),
  }
}
function state() {
  const kept = tabs.filter((t) => t.panes.some((p) => !p.server?.temporary))
  return {
    tabs: kept.map((t) => {
      const info = snapshot(t)
      info.panes = info.panes.filter((p) => !p.server?.temporary)
      if (t.panes[0].server?.temporary) delete info.label
      return info
    }),
    index: Math.max(0, kept.indexOf(current)),
    hidden: $('aside').hidden,
  }
}
function save() {
  if (testing || restoring || !tabs.length) return
  if (preferences.restore) localStorage.session = JSON.stringify(state())
  else localStorage.removeItem('session')
}
function remember(t) {
  closed.unshift(snapshot(t))
  if (closed.length > 12) closed.pop()
}
async function fromSnapshot(info) {
  let t
  for (const [i, p] of info.panes.entries()) {
    const opening = create(p.cwd, i > 0, p.server, p.shell, true)
    t = current
    // create constructs the pane before waiting on its native shell.
    opening.catch((e) => notice(String(e)))
  }
  if (!t) return
  t.label = info.label
  t.color = info.color
  t.pin = info.pin
  t.page.classList.toggle('stack', !!info.vertical)
  decorate(t)
  focus(t.panes[info.index] || t.panes[0])
  save()
}
async function restore(info) {
  restoring = true
  try {
    $('aside').hidden = info.hidden
    for (const entry of info.tabs) await fromSnapshot(entry)
    if (tabs[info.index]) focus(tabs[info.index].active)
  } finally {
    restoring = false
    save()
  }
}
function reopen() {
  if (closed.length) return fromSnapshot(closed.shift())
}
function rename(t) {
  ask(
    'Renommer l’onglet',
    'Nom',
    t.label || t.button.firstChild.textContent.replace(/^◆ /, ''),
    (name) => {
      t.label = name
      decorate(t)
      save()
    },
  )
}
function closeTab(t) {
  const info = snapshot(t)
  for (const p of [...t.panes]) close(p)
  if (!info.panes.some((p) => p.server?.temporary)) closed[0] = info
}
function sortTabs() {
  tabs.sort((a, b) => Number(!!b.pin) - Number(!!a.pin))
  for (const tab of tabs) $('nav').append(tab.button)
  save()
}
let dragged
function wireTab(t) {
  const b = t.button
  b.ondblclick = () => rename(t)
  b.draggable = true
  b.ondragstart = (e) => {
    dragged = t
    e.dataTransfer.setData('text/plain', b.firstChild.textContent)
  }
  b.ondragend = () => {
    dragged = null
  }
  b.ondragover = (e) => {
    if (dragged) e.preventDefault()
  }
  b.ondrop = (e) => {
    e.preventDefault()
    if (!dragged || dragged === t) return
    const to = tabs.indexOf(t)
    tabs.splice(tabs.indexOf(dragged), 1)
    tabs.splice(to, 0, dragged)
    sortTabs()
  }
  b.oncontextmenu = (e) => {
    e.preventDefault()
    menu.replaceChildren()
    function action(label, fn) {
      button(menu, label, () => {
        menu.hidden = true
        return fn()
      })
    }
    action('Renommer', () => rename(t))
    action(t.pin ? 'Désépingler' : 'Épingler', () => {
      t.pin = !t.pin
      decorate(t)
      sortTabs()
    })
    const swatches = el('div', menu, '', 'tools')
    for (const color of ['', '#67e3bc', '#90b7ff', '#f0b660', '#da9cff', '#ff8797']) {
      const pick = button(
        swatches,
        color ? '●' : '×',
        () => {
          t.color = color
          decorate(t)
          save()
          menu.hidden = true
        },
        color || 'Réinitialiser',
      )
      pick.style.color = color
    }
    action('Dupliquer', () => fromSnapshot(snapshot(t)))
    for (const [title, stack] of [
      ['Diviser en colonnes', false],
      ['Diviser en lignes', true],
    ]) {
      action(title, () => {
        if (t.panes.length >= 3) return notice('Limite de trois volets par onglet.')
        focus(t.active)
        t.page.classList.toggle('stack', stack)
        return create(undefined, true)
      })
    }
    action('Rouvrir le dernier onglet', reopen)
    for (const [title, others] of [
      ['Fermer les autres', tabs.filter((v) => v !== t && !v.pin)],
      ['Fermer à droite', tabs.slice(tabs.indexOf(t) + 1).filter((v) => !v.pin)],
    ]) {
      if (others.length)
        action(title, () =>
          confirmAction(title, 'Fermer ' + others.length + ' onglet(s) et leurs processus ?', () =>
            others.forEach(closeTab),
          ),
        )
    }
    action('Fermer', () => closeTab(t))
    menu.hidden = false
    menu.style.left = Math.min(e.clientX, innerWidth - menu.offsetWidth - 8) + 'px'
    menu.style.top = Math.min(e.clientY, innerHeight - menu.offsetHeight - 8) + 'px'
  }
}
document.addEventListener('pointerdown', (e) => {
  if (!menu.contains(e.target)) menu.hidden = true
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') menu.hidden = true
})
function apply() {
  const opts = options()
  document.body.dataset.theme = preferences.theme
  document.body.style.setProperty('--terminal', opts.theme.background)
  for (const t of tabs)
    for (const p of t.panes) {
      p.term.options = opts
      if (t === current) p.fit.fit()
    }
  save()
}
$('#settings').onclick = () => settings(apply, select)
$('#accounts').onclick = () =>
  accounts(
    () => $('#servers').click(),
    (cmd) => insert(cmd),
  )
$('#clone').onclick = () =>
  ask('Cloner un dépôt', 'URL GitHub ou GitLab · HTTPS ou SSH', '', async (url) => {
    notice('Sélectionne le dossier parent. Le dépôt s’ouvrira dans un nouvel onglet.', 'Clonage')
    const dest = await invoke('clone_repo', { url })
    sheet.close()
    if (dest) await create(dest)
  })
function insert(cmd) {
  const p = active()
  if (!p || p.dead || p.paused) return notice('Ouvre une session active.')
  sheet.close()
  p.term.focus()
  p.term.paste(cmd)
}
$('#commands').onclick = () =>
  palette(
    insert,
    [...repo.querySelectorAll('.filename')].map((e) => e.textContent),
    active()?.remote,
    repo.branches || [],
  )
$('#spaces').onclick = () => {
  const root = show('Espaces de travail')
  const spaces = load('spaces', [])
  button(root, '＋ Enregistrer cette disposition', () =>
    ask('Nouvel espace', 'Nom', '', (name) => {
      const entry = { name, state: state() }
      localStorage.spaces = JSON.stringify([entry, ...spaces.filter((s) => s.name !== name)])
      $('#spaces').click()
    }),
  )
  el(
    'p',
    root,
    'Ouvrir un espace ajoute ses onglets à la session actuelle. Les connexions SSH restent suspendues.',
  )
  for (const space of spaces) {
    const row = el('div', root, '', 'tools')
    button(row, space.name + ' · ' + space.state.tabs.length, async () => {
      sheet.close()
      const before = tabs.length
      await restore({ ...space.state, index: space.state.index + before })
      sortTabs()
    })
    button(row, 'Supprimer', () =>
      confirmAction('Supprimer cet espace ?', space.name, () => {
        localStorage.spaces = JSON.stringify(spaces.filter((s) => s !== space))
        $('#spaces').click()
      }),
    )
  }
  button(root, 'Rouvrir le dernier onglet', () => {
    sheet.close()
    reopen()
  }).disabled = !closed.length
}
document.addEventListener(
  'wheel',
  (e) => {
    if (!(e.ctrlKey || e.metaKey) || !$('article').contains(e.target)) return
    e.preventDefault()
    preferences.size = Math.max(10, Math.min(30, preferences.size - Math.sign(e.deltaY)))
    localStorage.preferences = JSON.stringify(preferences)
    apply()
  },
  { passive: false },
)
