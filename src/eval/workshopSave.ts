/**
 * The Workshop's saved progress, and how a damaged save is repaired.
 * A bad part is reset or dropped on its own, so it never costs the visitor the code they wrote.
 */
import { isObject, isWhole } from '../storage'
import type { GradeResult, GraderRun } from './sandbox'
import {
  BEHAVIOURS,
  CASES,
  CHALLENGES,
  CRITERIA,
  DEFAULT_JUDGE,
  JUDGE_CRITERIA,
  OUTPUTS,
  RUN_CLUSTERS,
  TRIAGE,
  type Behaviour,
  type JudgeConfig,
  type TriageAction,
} from './workshop'

export type Label = 'pass' | 'fail'
export interface Metrics {
  tp: number
  fp: number
  fn: number
  tn: number
  errors: number
}
export interface WS {
  step: number
  criteria: string[]
  criteriaChecked: boolean
  cases: Record<string, Behaviour | ''>
  casesChecked: boolean
  code: { A: string; B: string }
  tab: 'A' | 'B'
  graded: { A?: Metrics; B?: Metrics }
  judge: JudgeConfig
  myLabels: Record<string, Label>
  judgeRun: number
  showExpert: boolean
  /** judge settings used for the final exam: the first attempt, then the latest retake */
  exam: JudgeConfig[]
  /** the exam was taken before starting over, so its answers are no longer new */
  examSeen: boolean
  triage: Record<string, TriageAction>
  triageChecked: boolean
  shipped: boolean
}

export const initial = (): WS => ({
  step: 0,
  criteria: [],
  criteriaChecked: false,
  cases: {},
  casesChecked: false,
  code: { A: CHALLENGES[0].starter, B: CHALLENGES[1].starter },
  tab: 'A',
  graded: {},
  judge: DEFAULT_JUDGE,
  myLabels: {},
  judgeRun: 0,
  showExpert: false,
  exam: [],
  examSeen: false,
  triage: {},
  triageChecked: false,
  shipped: false,
})

export const metricsOf = (results: GradeResult[], bad: boolean[]): Metrics => {
  const m: Metrics = { tp: 0, fp: 0, fn: 0, tn: 0, errors: 0 }
  results.forEach((r, i) => {
    if (r.error || r.pass === undefined) return void m.errors++
    const flagged = !r.pass
    if (flagged && bad[i]) m.tp++
    else if (flagged && !bad[i]) m.fp++
    else if (!flagged && bad[i]) m.fn++
    else m.tn++
  })
  return m
}

/** A run that fails before grading anything has no score, so the grader's earlier one goes too. */
export function recordRun(s: WS, id: WS['tab'], run: GraderRun): WS {
  const { traces } = CHALLENGES.find((c) => c.id === id)!
  const score = run.results && metricsOf(run.results, traces.map((t) => t.bad))
  return { ...s, graded: { ...s.graded, [id]: score } }
}

const LAST_STEP = 5
const idsOf = <T extends string>(items: readonly { id: T }[]) => items.map((x) => x.id)

const isFlag = (v: unknown): v is boolean => typeof v === 'boolean'
const isOneOf = <T extends string>(v: unknown, options: readonly T[]): v is T => (options as readonly unknown[]).includes(v)
const isMetrics = (v: unknown): v is Metrics => isObject(v) && [v.tp, v.fp, v.fn, v.tn, v.errors].every((n) => isWhole(n, 0, Infinity))

/** The known ids in a saved list, once each and in their saved order. */
const keepKnown = <T extends string>(list: unknown, ids: readonly T[]): T[] =>
  Array.isArray(list) ? [...new Set<unknown>(list)].filter((v) => isOneOf(v, ids)) : []

/** The entries of a saved record that pass `isGood`. */
const keepEntries = <T>(record: unknown, isGood: (id: string, v: unknown) => boolean) =>
  Object.fromEntries(Object.entries(isObject(record) ? record : {}).filter(([id, v]) => isGood(id, v))) as Record<string, T>

/** Nothing was dropped, so a "checked" result still describes everything the visitor picked. */
const isIntact = (saved: unknown, kept: object) =>
  (Array.isArray(kept) ? Array.isArray(saved) : isObject(saved)) && Object.keys(saved as object).length === Object.keys(kept).length

const isJudgeSetting: { [K in keyof JudgeConfig]: (v: unknown) => v is JudgeConfig[K] } = {
  criteria: (v): v is JudgeConfig['criteria'] => Array.isArray(v) && isIntact(v, keepKnown(v, idsOf(JUDGE_CRITERIA))),
  ignoreLength: isFlag,
  evidence: isFlag,
  agg: (v): v is JudgeConfig['agg'] => isOneOf(v, ['mean', 'min']),
  // the ends of the threshold slider
  threshold: (v): v is number => typeof v === 'number' && v >= 2.5 && v <= 4.5,
}

function restoreJudge(v: unknown): JudgeConfig {
  const saved = isObject(v) ? v : {}
  return {
    criteria: Array.isArray(saved.criteria) ? keepKnown(saved.criteria, idsOf(JUDGE_CRITERIA)) : DEFAULT_JUDGE.criteria,
    ignoreLength: isJudgeSetting.ignoreLength(saved.ignoreLength) ? saved.ignoreLength : DEFAULT_JUDGE.ignoreLength,
    evidence: isJudgeSetting.evidence(saved.evidence) ? saved.evidence : DEFAULT_JUDGE.evidence,
    agg: isJudgeSetting.agg(saved.agg) ? saved.agg : DEFAULT_JUDGE.agg,
    threshold: isJudgeSetting.threshold(saved.threshold) ? saved.threshold : DEFAULT_JUDGE.threshold,
  }
}

const isJudge = (v: unknown): v is JudgeConfig =>
  isObject(v) && (Object.keys(isJudgeSetting) as (keyof JudgeConfig)[]).every((k) => isJudgeSetting[k](v[k]))

/** Exam attempts are kept or dropped whole: filling in a setting would invent a result the visitor never got. */
function restoreExam(saved: Record<string, unknown>): Pick<WS, 'exam' | 'examSeen'> {
  const attempts: unknown[] = Array.isArray(saved.exam) ? saved.exam : []
  const firstBad = attempts.findIndex((a) => !isJudge(a))
  const exam = (firstBad < 0 ? attempts : attempts.slice(0, firstBad)) as JudgeConfig[]
  // Older saves lack these fields, which is fine. If one is there but unreadable, assume the answers were seen:
  // promising a "fair attempt" to someone who has seen them would be wrong.
  const examLost = 'exam' in saved && (!Array.isArray(saved.exam) || firstBad === 0)
  const seen = 'examSeen' in saved && saved.examSeen !== false
  return { exam, examSeen: examLost || seen }
}

/** Progress from a parsed save of any shape. Missing and bad parts start fresh; good parts stay as they were. */
export function restore(saved: unknown): WS {
  const fresh = initial()
  if (!isObject(saved)) return fresh

  const code = isObject(saved.code) ? saved.code : {}
  const criteria = keepKnown(saved.criteria, idsOf(CRITERIA))
  const cases = keepEntries<Behaviour | ''>(saved.cases, (id, v) => isOneOf(id, idsOf(CASES)) && (v === '' || isOneOf(v, idsOf(BEHAVIOURS))))
  const triage = keepEntries<TriageAction>(saved.triage, (id, v) => isOneOf(id, idsOf(RUN_CLUSTERS)) && isOneOf(v, idsOf(TRIAGE)))

  return {
    step: isWhole(saved.step, 0, LAST_STEP) ? saved.step : fresh.step,
    criteria,
    criteriaChecked: saved.criteriaChecked === true && isIntact(saved.criteria, criteria),
    cases,
    casesChecked: saved.casesChecked === true && isIntact(saved.cases, cases),
    code: {
      A: typeof code.A === 'string' ? code.A : fresh.code.A,
      B: typeof code.B === 'string' ? code.B : fresh.code.B,
    },
    tab: isOneOf(saved.tab, ['A', 'B']) ? saved.tab : fresh.tab,
    // a result only means something next to the code that earned it
    graded: keepEntries<Metrics>(saved.graded, (id, v) => isOneOf(id, ['A', 'B']) && typeof code[id] === 'string' && isMetrics(v)),
    judge: restoreJudge(saved.judge),
    myLabels: keepEntries<Label>(saved.myLabels, (id, v) => isOneOf(id, idsOf(OUTPUTS)) && isOneOf(v, ['pass', 'fail'])),
    judgeRun: isWhole(saved.judgeRun, 0, Number.MAX_SAFE_INTEGER) ? saved.judgeRun : fresh.judgeRun,
    showExpert: saved.showExpert === true,
    ...restoreExam(saved),
    triage,
    triageChecked: saved.triageChecked === true && isIntact(saved.triage, triage),
    shipped: saved.shipped === true,
  }
}
