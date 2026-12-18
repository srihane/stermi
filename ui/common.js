export const $ = (s) => document.querySelector(s)
export function el(tag, parent, text = '', cls = '') {
  const e = document.createElement(tag)
  e.textContent = text
  e.className = cls
  parent.append(e)
  return e
}
export function button(root, label, run, tip = '') {
  const btn = el('button', root, label)
  btn.type = 'button'
  btn.title = tip
  btn.onclick = async (e) => {
    if (btn.disabled) return
    btn.disabled = true
    try {
      await run(e)
    } catch (error) {
      notice(String(error))
    } finally {
      btn.disabled = false
    }
  }
  return btn
}
export const sheet = $('#sheet')
export function show(title) {
  const body = $('#content')
  body.replaceChildren()
  $('#sheet h2 span').textContent = title
  if (!sheet.open) sheet.showModal()
  body.scrollTop = 0
  return body
}
$('#sheet h2 button').onclick = () => sheet.close()
export function notice(text, title = 'Stermi') {
  const root = show(title)
  el('pre', root, text)
}
export function ask(title, label, value, done) {
  const root = show(title)
  const field = el('input', root)
  field.placeholder = label
  field.value = value
  field.maxLength = 160
  const ok = button(root, 'Valider', () => {
    if (!field.value.trim()) return
    sheet.close()
    return done(field.value.trim())
  })
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) ok.click()
  }
  field.focus()
  field.select()
}
export function confirmAction(title, text, done) {
  const root = show(title)
  el('p', root, text)
  const row = el('div', root, '', 'tools')
  button(row, 'Annuler', () => sheet.close())
  button(row, 'Confirmer', () => {
    sheet.close()
    return done()
  }).className = 'primary'
}
export function load(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback
  } catch {
    return fallback
  }
}
export function pick(root, label, items, value, change) {
  const row = el('label', root, label, 'preference')
  const select = el('select', row)
  for (const item of items) el('option', select, item)
  select.value = value
  select.onchange = () => change(select.value)
}
export function toggle(root, label, value, change) {
  const row = el('label', root, label, 'preference')
  const input = el('input', row)
  input.type = 'checkbox'
  input.checked = value
  input.onchange = () => change(input.checked)
}
