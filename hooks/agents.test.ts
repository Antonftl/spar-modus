import { expect, test } from 'claude-code/testing'

test('Helfer-Agenten laufen günstig, ausdrückliche Wahl bleibt', async ($, on) => {
  const seen: (string | undefined)[] = []
  on('agent.spawn', (_: any, e: any) => { seen.push(e.model); return { model: e.model ?? e.parentModel, agentId: 'a' } })
  on('store.set', () => ({ value: undefined }))
  const base = { tool_use_id: 't', prompt: 'p', description: 'd', provider: 'model', parentModel: 'claude-opus-5-6' }
  await ($ as any).agent.spawn({ ...base, subagentType: 'Explore' })
  await ($ as any).agent.spawn({ ...base, subagentType: 'general-purpose' })
  await ($ as any).agent.spawn({ ...base, subagentType: 'general-purpose', model: 'opus' })
  expect(seen).toEqual(['haiku', 'sonnet', 'opus'])
})

test('Systemprompt bekommt im Spar-Modus den Hinweis', async ($, on) => {
  on('prompt.compose', () => ({ sections: [] }))
  const r = await ($ as any).prompt.compose({ model: 'claude-opus-5-6', promptModel: 'claude-opus-5-6', surfaces: ['terminal'], tools: ['Agent'], outputStyle: null, traits: [] })
  expect(r.sections.some((s: any) => s.id === 'spar-modus-agents')).toBe(true)
})
