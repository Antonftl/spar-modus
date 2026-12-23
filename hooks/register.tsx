import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Counts, LastAnswer, Tier } from '../types'

const PANE = 'spar-modus'
const STORE_KEY = 'spar-modus.enabled'
// Aliase statt fester Versionen: neue Haiku- und Sonnet-Versionen werden automatisch genommen.
const SMALL = 'haiku'
const MID = 'sonnet'
// Ab so vielen Schritten (Werkzeug-Runden) übernimmt die nächste Stufe.
const SMALL_MAX_STEPS = 6
const MID_MAX_STEPS = 25

const enabled = atom({ plugin: 'spar-modus', key: 'enabled' } as const, true)
const last = atom({ plugin: 'spar-modus', key: 'last' } as const, null as LastAnswer | null, {
  shape: 'last-2',
})
const counts = atom(
  { plugin: 'spar-modus', key: 'counts' } as const,
  { small: 0, mid: 0, big: 0, agents: 0 } as Counts,
  { shape: 'counts-3' },
)

// Steht im Systemprompt, solange der Spar-Modus an ist.
const AGENT_HINT =
  'Spar-Modus ist aktiv. Bei großen Aufgaben, die viel Lesen, Suchen oder voneinander unabhängige Teilarbeiten brauchen, ' +
  'verteile diese Teile auf Subagenten (Agent-Werkzeug): sie laufen auf günstigeren Modellen (Haiku für Suchen, Sonnet sonst) ' +
  'und schonen das Kontingent. Starte mehrere davon parallel, wenn die Teile unabhängig sind. ' +
  'Für kleine oder kurze Aufgaben starte keine Subagenten, das kostet mehr, als es spart.'

const TIER_NAME: Record<Tier, string> = { klein: 'kleines', mittel: 'mittleres', groß: 'großes' }

type Plan = { tier: Tier; reason: string; usedModel?: string; usedTier?: Tier; escalated?: boolean }
const plans = new Map<string, Plan>()

const BIG_WORDS =
  /\b(bau|baue|implementier|programmier|refactor|refaktor|debug|fehler|bug|fix|code|skript|script|funktion|datei|repo|commit|deploy|analysier|vergleich|erstell|schreib|entwickl|plan|architektur|test|migrier|optimier|recherch|zusammenfass|übersetz|build|write|create|implement|analy[sz]e|explain in detail|step by step|schritt für schritt)/i

function heuristic(text: string): Plan | undefined {
  const t = text.trim()
  if (t === '') return { tier: 'groß', reason: 'Fortsetzung, großes Modell' }
  if (t.length <= 80 && !BIG_WORDS.test(t) && !/```/.test(t))
    return { tier: 'klein', reason: 'kurze, einfache Frage' }
  return undefined
}

async function decide($: EngineInterface, text: string): Promise<Plan> {
  const quick = heuristic(text)
  if (quick) return quick
  try {
    const label = await Promise.race([
      $.model.classify(
        `Stufe diese Anfrage an einen KI-Assistenten ein.\n` +
          `einfach: kurze Frage oder Kleinkram, keine Dateien, kein mehrstufiges Arbeiten.\n` +
          `normal: übliche Arbeit wie Texte schreiben, kleine bis mittlere Code-Änderungen, Erklärungen, Recherche.\n` +
          `schwer: große oder heikle Aufgaben, Architektur, schwierige Fehlersuche, Änderungen über viele Dateien.\n\n` +
          text.slice(0, 2000),
        ['einfach', 'normal', 'schwer'],
        { model: SMALL },
      ),
      $.clock.sleep(2500).then(() => undefined),
    ])
    if (label === 'einfach') return { tier: 'klein', reason: 'als einfach eingestuft' }
    if (label === 'normal') return { tier: 'mittel', reason: 'als normale Arbeit eingestuft' }
    if (label === 'schwer') return { tier: 'groß', reason: 'als schwere Aufgabe eingestuft' }
  } catch {
    // Einstufung fehlgeschlagen: lieber das große Modell.
  }
  return { tier: 'groß', reason: 'unklar, sicherheitshalber groß' }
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

  // Systemprompt: Hinweis auf Helfer-Agenten, nur wenn der Spar-Modus an ist.
  on('prompt.compose', async ($, e, next) => {
    const result = await next(e)
    if (!(await read($, enabled))) return result
    return { sections: [...result.sections, { id: 'spar-modus-agents', text: AGENT_HINT, scope: 'session' as const }] }
  })

  // Helfer-Agenten laufen auf günstigen Modellen, wenn niemand ausdrücklich ein Modell gewählt hat.
  on('agent.spawn', async ($, e, next) => {
    if (!(await read($, enabled)) || e.model !== undefined) return next(e)
    const isSearch = /explore|search|such|find/i.test(e.subagentType)
    const cheap = isSearch || /haiku/i.test(e.parentModel) ? SMALL : MID
    const result = await next({ ...e, model: cheap })
    await update($, counts, c => ({ ...c, agents: (c.agents ?? 0) + 1 }))
    return result
  })

  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const isOn = await read($, enabled)
    const plan: Plan = isOn ? await decide($, e.text) : { tier: 'groß', reason: 'Spar-Modus aus' }
    const result = await next(e)
    plans.set(result.turnId, plan)
    return result
  })

  on('turn.step', async function* ($, e, next) {
    if (e.agentId !== undefined) return yield* next(e)
    const plan = plans.get(e.turnId)
    let model = e.model
    let tier: Tier = 'groß'
    if (plan) {
      tier = plan.tier
      if (tier === 'klein' && e.index >= SMALL_MAX_STEPS) tier = 'mittel'
      if (tier === 'mittel' && e.index >= MID_MAX_STEPS) tier = 'groß'
      if (tier !== plan.tier && plan.usedTier !== tier) plan.reason += `; dann zu viel Arbeit, ${TIER_NAME[tier]} Modell übernahm`
      if (tier === 'klein') model = SMALL
      if (tier === 'mittel') model = MID
      plan.usedModel = model
      plan.usedTier = tier
    }
    return yield* next(model === e.model ? e : { ...e, model })
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    const plan = plans.get(e.turnId)
    plans.delete(e.turnId)
    const model = plan?.usedModel ?? (await $.session.model())
    const label = prettyModel(model)
    const tier: Tier = plan?.usedTier ?? 'groß'
    const isSaving = tier !== 'groß'
    $.ui.status(`Antwort von: ${label}${isSaving ? ' (gespart)' : ''}`)
    await update($, last, () => ({ model, label, tier, reason: plan?.reason ?? '', isSaving }))
    await update($, counts, c =>
      tier === 'klein' ? { ...c, small: c.small + 1 } : tier === 'mittel' ? { ...c, mid: c.mid + 1 } : { ...c, big: c.big + 1 },
    )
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
              ? 'Kleinkram: Haiku. Normale Arbeit: Sonnet. Schwere Aufgaben: großes Modell.'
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
          Diese Sitzung: {c.small} × klein, {c.mid} × mittel, {c.big} × groß
        </Text>
        <Text dimColor>Helfer-Agenten (günstig gestartet): {c.agents}</Text>
      </Box>
    )
  })
}
