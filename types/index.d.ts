export type Tier = 'klein' | 'mittel' | 'groß'

export type LastAnswer = {
  model: string
  label: string
  tier: Tier
  reason: string
  isSaving: boolean
}

export type Counts = { small: number; mid: number; big: number; agents: number }

declare module 'claude-code' {
  interface PluginState {
    'spar-modus': {
      enabled: boolean
      last: Shaped<LastAnswer | null>
      counts: Shaped<Counts>
    }
  }
}
