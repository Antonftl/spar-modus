import { expect, test } from 'claude-code/testing'

async function runTurn($: any, text: string, id: string, steps = 1) {
  await $.turn.start({ text, turnId: id })
  for (let i = 0; i < steps; i++) {
    const s = $.turn.step({ turnId: id, index: i, model: 'claude-opus-5-6', messageCount: 1 })
    for await (const _ of s) { /* drain */ }
  }
  await $.turn.complete({ turnId: id, answer: 'ok', durationMs: 1, isAborted: false, reason: 'end' })
}

test('klein, mittel und groß werden richtig verteilt', async ($, on) => {
  const models: string[] = []
  let verdict = 'normal'
  on('turn.start', (_: any, e: any) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_: any, e: any) {
    models.push(e.model)
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [] }
  } as any)
  on('turn.complete', () => ({ text: 'ok' }))
  on('store.set', () => ({ value: undefined }))
  on('model.classify', () => ({ value: verdict }))
  // Die Wartezeit der Einstufung läuft im Test nie ab.
  on('clock.sleep', () => new Promise(() => {}))
  const statuses: string[] = []
  on('ui.status', (_: any, e: any) => { if (e.text) statuses.push(e.text); return { value: undefined } })

  await runTurn($, 'Wie spät ist es in Tokio?', 't1')
  await runTurn($, 'Schreib mir bitte eine kurze Funktion, die eine CSV-Datei einliest und die Zeilen zählt', 't2')
  verdict = 'schwer'
  await runTurn($, 'Bau die ganze Architektur meiner App um, über alle Module hinweg, mit Migration der Datenbank', 't3')
  await runTurn($, 'Was ist 2+2?', 't4', 8)

  expect(models[0]).toBe('haiku')
  expect(models[1]).toBe('sonnet')
  expect(models[2]).toBe('claude-opus-5-6')
  expect(models.slice(3, 9).every(m => m === 'haiku')).toBe(true)
  expect(models[9]).toBe('sonnet')
  expect(statuses[0]).toBe('Antwort von: Haiku (gespart)')
  expect(statuses[1]).toBe('Antwort von: Sonnet (gespart)')
  expect(statuses[2]).toBe('Antwort von: Opus 5.6')
})
