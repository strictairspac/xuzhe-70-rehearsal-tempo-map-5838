export type InputValue = string | number
export type Field = { key: string; label: string; type: 'number' | 'text' | 'select'; unit?: string; min?: number; max?: number; step?: number; options?: string[] }
export type Item = { id: string; name: string; group: string; values: Record<string, InputValue>; note: string }
export type Scenario = { name: string; description: string; values: Record<string, InputValue> }
export type Tone = 'good' | 'warn' | 'neutral'
export type Finding = { id: string; title: string; detail: string; value: string; tone: Tone }
export type Metric = { label: string; value: string; detail: string }
export type Mark = { label: string; value: number; limit?: number; group?: string }
export type PlotBlock = { x: number; y: number; width: number; height: number; label?: string; tone?: Tone }
export type PlotPath = { points: [number, number][]; tone?: Tone }
export type PlotLayout = { width: number; height: number; blocks?: PlotBlock[]; paths?: PlotPath[] }
export type Plot = { title: string; unit: string; marks: Mark[]; variant: 'bars' | 'line' | 'range' | 'matrix' | 'stack'; layout?: PlotLayout }
export type Result = { headline: string; summary: string; metrics: Metric[]; findings: Finding[]; plot: Plot }
export type Parameters = Record<string, InputValue>

export type Role = 'operator' | 'reviewer' | 'reader'
export type Snapshot = { id: string; at: string; scenario: string; parameters: Parameters; inputs: string[]; result: Result }
export type Handoff = { runId: string; at: string; note: string; kind?: 'run' | 'splice' }
export type State = { items: Item[]; runs: Snapshot[]; handoffs: Handoff[]; splices: SplicePlan[]; role: Role }

export type SpliceTakeInput = {
  key: 'original' | 'punch'
  label: string
  origin: number
  scale: number
  coverStart: number
  coverEnd: number
  tempo: { start: number; end: number; first: number; last: number }[]
  cues: { id: string; name: string; beat: number; recorded: number; group: string; action: boolean }[]
}
export type SpliceControls = { guard: number; original: Omit<SpliceTakeInput, 'key' | 'label' | 'tempo' | 'cues'>; punch: Omit<SpliceTakeInput, 'key' | 'label' | 'tempo' | 'cues'> }
export type SpliceCandidate = {
  beat: number
  viable: boolean
  originalActionDistance: number | null
  punchActionDistance: number | null
  safety: number | null
  seamOriginal: number | null
  seamPunch: number | null
  retained: number | null
  reasons: string[]
}
export type SpliceCueRoute = {
  id: string
  name: string
  group: string
  beat: number
  side: 'original' | 'punch'
  covered: boolean
  detail: string
}
export type SpliceResult = {
  solvable: boolean
  seam: number | null
  headline: string
  summary: string
  metrics: Metric[]
  findings: Finding[]
  candidates: SpliceCandidate[]
  routes: SpliceCueRoute[]
  plot: Plot
}
export type SplicePlan = {
  id: string
  at: string
  fingerprint: string
  guard: number
  takeSettings: { original: Record<string, number>; punch: Record<string, number> }
  sources: string[]
  result: SpliceResult
}
