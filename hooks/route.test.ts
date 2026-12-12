import { expect, test } from 'claude-code/testing'

async function runTurn($: any, on: any, text: string, id: string, steps = 1) {
  const seen: string[] = []
  await $.turn.start({ text, turnId: id })
  for (let i = 0; i < steps; i++) {
    const s = $.turn.step({ turnId: id, index: i, model: 'claude-opus-5-5', messageCount: 1 })
    for await (const _ of s) { /* drain */ }
    seen.push(await s.result)
  }
  await $.turn.complete({ turnId: id, answer: 'ok', durationMs: 1, isAborted: false, reason: 'end' })
  return seen
}

test('kurze Frage geht an Haiku, Arbeit ans große Modell', async ($, on) => {
  const models: string[] = []
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: any, e: any) { models.push(e.model); return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [] } } as any)
  on('turn.complete', () => ({ text: 'ok' }))
  on('store.set', () => ({ value: undefined }))
  const statuses: (string | undefined)[] = []
  on('ui.status', (_: any, e: any) => { statuses.push(e.text); return { value: undefined } })

  await runTurn($, on, 'Wie spät ist es in Tokio?', 't1')
  await runTurn($, on, 'Bau mir bitte eine Funktion, die CSV-Dateien einliest und prüft', 't2')
  await runTurn($, on, 'Was ist 2+2?', 't3', 8)

  expect(models[0]).toBe('haiku')
  expect(models[1]).toBe('claude-opus-5-5')
  expect(models.slice(2, 8).every(m => m === 'haiku')).toBe(true)
  expect(models[8]).toBe('claude-opus-5-5')
  expect(statuses.filter(Boolean)[0]).toBe('Antwort von: Haiku (gespart)')
  expect(statuses.filter(Boolean)[1]).toBe('Antwort von: Opus 5.5')
})
