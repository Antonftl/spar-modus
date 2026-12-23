import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'spar-modus',
  component: 'Pane',
  requestId: 'spar-modus',
  props: {
    title: 'Spar-Modus',
    isFocused: false,
    bodyColumns: 40,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 20 },
    view: {},
  },
} as const

test('das Feld zeigt den Spar-Modus und schaltet ihn um', async ($, on) => {
  on('store.set', () => ({ value: undefined }))
  for (const surface of ['terminal', 'desktop', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Spar-Modus:/ }))?.text).toBe('Spar-Modus: AN')
    await ui.unmount()
  }
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'toggle' })
  expect((await ui.find({ type: 'Text', text: /Spar-Modus:/ }))?.text).toBe('Spar-Modus: AUS')
  expect((await ui.find({ type: 'Text', text: /Noch keine/ }))?.text).toBe('Noch keine Antwort.')
  await ui.unmount()
})
