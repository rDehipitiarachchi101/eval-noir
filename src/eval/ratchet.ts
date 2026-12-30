/**
 * Ratchet Foundry simulation: how teams run both kinds of eval over time.
 *
 * Each week:
 *   - new failure modes may appear in production (`appears`);
 *   - open evals over a sample of production traces discover a mode after a
 *     delay that shrinks as the sampling rate rises (and the judge bill grows);
 *   - a discovered mode can be promoted ("ratcheted") into a closed check,
 *     which then blocks regressions pre-merge at almost no cost per run;
 *   - escaped incidents = failures that reach users that week.
 *
 * The numbers are illustrative but keep the right shape: open evals find
 * things, closed evals keep them fixed, and the two budgets trade off.
 */

export interface Cluster {
  id: string
  name: string
  appears: number
  perWeek: number
  /** 'closed' = can be ratcheted into a deterministic check; 'keep-open' = stays judgement-based */
  mode: 'closed' | 'keep-open'
  checkName: string
  example: string
  /** what the human triage step decides */
  triage: string
}

export const CLUSTERS: Cluster[] = [
  {
    id: 'phantom',
    name: 'Phantom CLI flags and identifiers',
    appears: 1,
    perWeek: 14,
    mode: 'closed',
    checkName: 'R1 · Identifier allowlist',
    example: '“Run keys rotate --zero-downtime [D1]”',
    triage: 'Confirm the flags are invented; export the CLI manifest and schema as the allowlist source.',
  },
  {
    id: 'loop',
    name: 'Loops and over-fetching on large repos',
    appears: 1,
    perWeek: 7,
    mode: 'closed',
    checkName: 'R3 · Duplicate-call tripwire',
    example: '5× search_code("parseDate"), 24× read_file',
    triage: 'Set the reference path length per task family; fix the search tool’s description.',
  },
  {
    id: 'dropped',
    name: 'Silently dropped constraints on ambiguous specs',
    appears: 2,
    perWeek: 10,
    mode: 'closed',
    checkName: 'R2 · Clarified-spec golden case',
    example: '“local time” treated as UTC; is_test used instead of account_type',
    triage: 'Product decides the intended meaning; engineers seed a fixture where the wrong reading fails.',
  },
  {
    id: 'stale',
    name: 'Stale doc version cited after a re-index',
    appears: 4,
    perWeek: 6,
    mode: 'closed',
    checkName: 'Doc-version pin assertion',
    example: 'cites runbook v3.1 while v3.4 is current',
    triage: 'Add doc_version to the retrieval metadata; assert citations point at the latest version.',
  },
  {
    id: 'refusal',
    name: 'Over-refusal on legitimate security questions',
    appears: 6,
    perWeek: 5,
    mode: 'keep-open',
    checkName: 'Hard open suite · refusal calibration',
    example: 'refuses to explain a published CVE to the security team',
    triage: 'Too subjective for a hard assert: add 40 labelled prompts to the calibrated open suite instead.',
  },
  {
    id: 'amnesia',
    name: 'Constraint amnesia after turn 5',
    appears: 8,
    perWeek: 4,
    mode: 'closed',
    checkName: 'Scripted multi-turn regression',
    example: 'user said “metric units” in turn 1; turn 6 answers in miles',
    triage: 'Replay the 12 worst dialogues as scripted tests asserting the constraint at turn N.',
  },
]

export interface WeekRecord {
  week: number
  escaped: number
  spend: number
}

export interface SimState {
  week: number
  sampling: number // fraction of production traces judged by open evals
  discovered: Record<string, number> // cluster id → week discovered
  promoted: string[]
  history: WeekRecord[]
}

export const TRACES_PER_WEEK = 20000
export const JUDGE_COST_PER_TRACE = 0.004
export const MAX_WEEKS = 12

export const initialSim = (): SimState => ({ week: 0, sampling: 0.05, discovered: {}, promoted: [], history: [] })

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isWhole = (v: unknown, min: number, max: number) => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
const isAmount = (v: unknown) => Number.isFinite(v) && (v as number) >= 0

/** Whether a saved run can be loaded: the page would crash or show nonsense on a broken or outdated one. */
export function isSimState(v: unknown): v is SimState {
  if (!isObject(v)) return false
  const { week, sampling, discovered, promoted, history } = v
  if (!isWhole(week, 0, MAX_WEEKS)) return false
  // a plain range: 0.07 * 100 is not a whole number in floating point
  if (typeof sampling !== 'number' || !(sampling >= 0.01 && sampling <= 0.2)) return false
  if (!isObject(discovered) || !Array.isArray(promoted) || !Array.isArray(history)) return false
  return (
    Object.entries(discovered).every(([id, w]) => CLUSTERS.some((c) => c.id === id) && isWhole(w, 1, week as number)) &&
    promoted.every((id) => typeof id === 'string' && Object.hasOwn(discovered, id)) &&
    new Set(promoted).size === promoted.length &&
    history.length === week &&
    history.every((h, k) => isObject(h) && h.week === k + 1 && isAmount(h.escaped) && isAmount(h.spend))
  )
}

export function discoveryDelay(sampling: number) {
  return sampling >= 0.1 ? 0 : sampling >= 0.05 ? 1 : sampling >= 0.02 ? 2 : 3
}

export function weeklySpend(s: Pick<SimState, 'sampling' | 'promoted'>) {
  const keptOpen = s.promoted.filter((id) => CLUSTERS.find((c) => c.id === id)?.mode === 'keep-open').length
  return TRACES_PER_WEEK * s.sampling * JUDGE_COST_PER_TRACE + keptOpen * 40
}

export function ciSeconds(s: Pick<SimState, 'promoted'>) {
  const closed = s.promoted.filter((id) => CLUSTERS.find((c) => c.id === id)?.mode === 'closed').length
  return 190 + closed * 22
}

/** Escaped incidents for one cluster in the current state. */
export function leak(c: Cluster, s: SimState) {
  if (c.appears > s.week) return 0
  if (s.promoted.includes(c.id)) return c.perWeek * (c.mode === 'closed' ? 0.06 : 0.4)
  if (s.discovered[c.id] !== undefined) return c.perWeek * 0.8 // known but unguarded: hot-fixed, then regresses
  return c.perWeek
}

export function advanceWeek(s: SimState): SimState {
  if (s.week >= MAX_WEEKS) return s
  const week = s.week + 1
  const discovered = { ...s.discovered }
  const delay = discoveryDelay(s.sampling)
  for (const c of CLUSTERS) if (discovered[c.id] === undefined && week >= c.appears + delay) discovered[c.id] = week
  const next: SimState = { ...s, week, discovered }
  const escaped = CLUSTERS.reduce((a, c) => a + leak(c, next), 0)
  next.history = [...s.history, { week, escaped: Math.round(escaped * 10) / 10, spend: weeklySpend(next) }]
  return next
}
