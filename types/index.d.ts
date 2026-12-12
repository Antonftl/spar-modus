export type LastAnswer = {
  model: string
  label: string
  reason: string
  isSaving: boolean
}

export type Counts = { small: number; big: number }

declare module 'claude-code' {
  interface PluginState {
    'spar-modus': {
      enabled: boolean
      last: Shaped<LastAnswer | null>
      counts: Shaped<Counts>
    }
  }
}
