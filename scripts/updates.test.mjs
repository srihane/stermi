import test from 'node:test'
import assert from 'node:assert/strict'
import { createUpdates } from '../ui/updates.js'

function setup() {
  const ui = { badge: { hidden: true }, calls: [], messages: [], next: '0.2.2', enabled: true }
  ui.updates = createUpdates({
    badge: ui.badge,
    confirm: (version, proceed) => { ui.proceed = proceed; ui.version = version },
    request: async version => {
      ui.calls.push(version)
      if (ui.next instanceof Error) throw ui.next
      return ui.next
    },
    message: text => ui.messages.push(text),
    enabled: () => ui.enabled,
  })
  return ui
}

test('automatic checks only offer the update and coalesce concurrent requests', async () => {
  const ui = setup()
  await Promise.all([ui.updates.check(), ui.updates.check()])
  assert.equal(ui.badge.hidden, false)
  assert.match(ui.badge.textContent, /0\.2\.2/)
  assert.equal(ui.proceed, undefined)
  ui.badge.onclick()
  assert.deepEqual(ui.calls, [null])
  assert.equal(ui.version, '0.2.2')
  await Promise.all([ui.proceed(), ui.proceed()])
  assert.deepEqual(ui.calls, [null, '0.2.2'])
})

test('stale confirmation cannot install a different release', async () => {
  const ui = setup()
  await ui.updates.check(true)
  ui.next = '0.2.3'
  await ui.updates.check()
  await ui.proceed()
  assert.deepEqual(ui.calls, [null, null])
  ui.next = null
  await ui.updates.check()
  assert.equal(ui.badge.hidden, true)
})

test('offline checks are silent, manual checks remain available when disabled', async () => {
  const ui = setup()
  ui.next = new Error('offline')
  await ui.updates.check()
  assert.equal(ui.messages.length, 0)
  ui.enabled = false
  await ui.updates.check()
  assert.deepEqual(ui.calls, [null])
  await ui.updates.check(true)
  assert.match(ui.messages[0], /offline/)
})

test('failed installation restores the button and reports the error', async () => {
  const ui = setup()
  await ui.updates.check(true)
  ui.next = new Error('signature invalid')
  await ui.proceed()
  assert.equal(ui.badge.disabled, false)
  assert.match(ui.messages.at(-1), /signature invalid/)
})
