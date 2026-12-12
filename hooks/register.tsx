import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Counts, LastAnswer } from '../types'

const PANE = 'spar-modus'
const STORE_KEY = 'spar-modus.enabled'
const SMALL = 'haiku'
// Ab so vielen Schritten (Werkzeug-Runden) in einer Runde übernimmt das große Modell.
const ESCALATE_AT_STEP = 6

const enabled = atom({ plugin: 'spar-modus', key: 'enabled' } as const, true)
const last = atom({ plugin: 'spar-modus', key: 'last' } as const, null as LastAnswer | null, {
  shape: 'last-1',
})
const counts = atom({ plugin: 'spar-modus', key: 'counts' } as const, { small: 0, big: 0 } as Counts, {
  shape: 'counts-1',
})

type Plan = { isSmall: boolean; reason: string; usedModel?: string; escalated?: boolean }
const plans = new Map<string, Plan>()

const BIG_WORDS =
  /\b(bau|baue|implementier|programmier|refactor|refaktor|debug|fehler|bug|fix|code|skript|script|funktion|datei|repo|commit|deploy|analysier|vergleich|erstell|schreib|entwickl|plan|architektur|test|migrier|optimier|recherch|zusammenfass|übersetz|build|write|create|implement|analy[sz]e|explain in detail|step by step|schritt für schritt)/i

function heuristic(text: string): Plan | undefined {
  const t = text.trim()
  if (t === '') return { isSmall: false, reason: 'Fortsetzung, großes Modell' }
  if (/```|\n.*\n.*\n/.test(t)) return { isSmall: false, reason: 'Code oder langer Text' }
  if (/[\w-]+\/[\w./-]+|\.\w{1,4}\b.*\b(ändern|change|edit)/i.test(t) && t.length > 40)
    return { isSmall: false, reason: 'Dateien im Spiel' }
  if (t.length > 400) return { isSmall: false, reason: 'lange Aufgabe' }
  if (BIG_WORDS.test(t) && t.length > 25) return { isSmall: false, reason: 'klingt nach richtiger Arbeit' }
  if (t.length <= 80) return { isSmall: true, reason: 'kurze, einfache Frage' }
  return undefined
}

async function decide($: EngineInterface, text: string): Promise<Plan> {
  const quick = heuristic(text)
  if (quick) return quick
  try {
    const label = await Promise.race([
      $.model.classify(
        `Ist diese Anfrage an einen KI-Assistenten eine einfache Frage/Kleinkram (kurze Antwort, kein Code, keine Dateien, kein mehrstufiges Arbeiten) oder aufwendige Arbeit?\n\n${text.slice(0, 2000)}`,
        ['einfach', 'aufwendig'],
        { model: SMALL },
      ),
      $.clock.sleep(2500).then(() => undefined),
    ])
    if (label === 'einfach') return { isSmall: true, reason: 'als einfach eingestuft' }
    if (label === 'aufwendig') return { isSmall: false, reason: 'als aufwendig eingestuft' }
  } catch {
    // Einstufung fehlgeschlagen: lieber das große Modell.
  }
  return { isSmall: false, reason: 'unklar, sicherheitshalber groß' }
}

function prettyModel(id: string): string {
  const m = /(haiku|sonnet|opus|fable)[-_ ]?(\d+)?(?:[-.](\d+))?/i.exec(id)
  if (!m) return id
  const name = m[1] ?? ''
  const family = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase()
  const version = m[2] ? ` ${m[2]}${m[3] && m[3].length <= 2 ? `.${m[3]}` : ''}` : ''
  return family + version
}

async function setEnabled($: EngineInterface, value: boolean) {
  await update($, enabled, () => value)
  await $.store.set(STORE_KEY, value)
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const stored = await $.store.get(STORE_KEY)
    if (typeof stored === 'boolean') await update($, enabled, () => stored)
    await $.command.register({
      name: 'sparmodus',
      description: 'Spar-Modus: /sparmodus an | aus | (leer = Feld öffnen)',
    })
    void $.ui.open({ id: PANE, title: 'Spar-Modus' })
    return next(e)
  })

  on('command.run', { command: 'sparmodus' }, async ($, e) => {
    const arg = e.args.trim().toLowerCase()
    if (arg === 'an' || arg === 'on') await setEnabled($, true)
    else if (arg === 'aus' || arg === 'off') await setEnabled($, false)
    else if (arg === 'toggle' || arg === 'umschalten') await setEnabled($, !(await read($, enabled)))
    await $.ui.open({ id: PANE, title: 'Spar-Modus' })
    const on_ = await read($, enabled)
    return { text: `Spar-Modus ist ${on_ ? 'AN' : 'AUS'}.` }
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const isOn = await read($, enabled)
    const plan: Plan = isOn ? await decide($, e.text) : { isSmall: false, reason: 'Spar-Modus aus' }
    const result = await next(e)
    plans.set(result.turnId, plan)
    return result
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) return yield* next(e)
    const plan = plans.get(e.turnId)
    let model = e.model
    if (plan?.isSmall) {
      if (e.index >= ESCALATE_AT_STEP) {
        if (!plan.escalated) plan.reason += '; dann zu viel Arbeit, großes Modell übernahm'
        plan.escalated = true
      } else {
        model = SMALL
      }
    }
    if (plan) plan.usedModel = model
    return yield* next(model === e.model ? e : { ...e, model })
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    const plan = plans.get(e.turnId)
    plans.delete(e.turnId)
    const model = plan?.usedModel ?? (await $.session.model())
    const label = prettyModel(model)
    const isSaving = /haiku/i.test(model)
    $.ui.status(`Antwort von: ${label}${isSaving ? ' (gespart)' : ''}`)
    await update($, last, () => ({ model, label, reason: plan?.reason ?? '', isSaving }))
    await update($, counts, c => (isSaving ? { ...c, small: c.small + 1 } : { ...c, big: c.big + 1 }))
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button } = $.ui.resolve(e)
    const isOn = await read($, enabled)
    const ans = await read($, last)
    const c = await read($, counts)
    return (
      <Box flexDirection="column" gap={1}>
        <Box flexDirection="column">
          <Text bold>Spar-Modus: {isOn ? 'AN' : 'AUS'}</Text>
          <Text dimColor>
            {isOn
              ? 'Einfache Fragen beantwortet Haiku, richtige Arbeit das große Modell.'
              : 'Alles geht an das große Modell.'}
          </Text>
        </Box>
        <Button key="toggle" variant={isOn ? undefined : 'primary'} onPress={() => setEnabled($, !isOn)}>
          {isOn ? 'Spar-Modus ausschalten' : 'Spar-Modus einschalten'}
        </Button>
        <Box flexDirection="column">
          <Text bold>Zuletzt geantwortet:</Text>
          {ans ? (
            <Box flexDirection="column">
              <Text color={ans.isSaving ? 'green' : undefined}>
                {ans.label}
                {ans.isSaving ? ' (gespart)' : ''}
              </Text>
              {ans.reason !== '' && <Text dimColor>Grund: {ans.reason}</Text>}
            </Box>
          ) : (
            <Text dimColor>Noch keine Antwort.</Text>
          )}
        </Box>
        <Text dimColor>
          Diese Sitzung: {c.small} × klein, {c.big} × groß
        </Text>
      </Box>
    )
  })
}
