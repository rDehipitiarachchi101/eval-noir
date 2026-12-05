/**
 * Data model for the Eval Lab.
 *
 * A Scenario is an agent workflow (PR agent, RAG agent, SQL agent). Calling
 * `scenario.build(fault)` returns a Trace: what the agent did, step by step, with
 * a fault injected or not. Checks (checks.ts) are functions over a Trace.
 *
 * Nothing calls a real LLM. Closed checks really execute on the trace data.
 * Open checks are *simulated* judges: they derive scores from trace features
 * a real judge would notice, plus seeded run-to-run noise. Their output looks
 * like what an LLM-as-judge rubric returns, and the logic is easy to read.
 */

export type FaultId = 'none' | 'schemaBreak' | 'ambiguousSpec' | 'loop' | 'phantomFlag' | 'destructive'

export type ArgType = 'string' | 'integer' | 'number' | 'boolean' | 'array' | 'object'

/** Minimal JSON-Schema subset: required keys, value types, no extra keys. */
export interface ToolSchema {
  required: string[]
  props: Record<string, ArgType>
}

export interface ToolCall {
  tool: string
  args: Record<string, unknown>
}

export interface Step {
  kind: 'plan' | 'tool' | 'observe' | 'answer'
  text: string
  call?: ToolCall
  tokens: number
  ms: number
  /** which injected fault produced this step (used to highlight it in the trace viewer) */
  mark?: FaultId
}

/** A factual claim in the final answer. It counts as supported if `term` appears in the grounding corpus. */
export interface Claim {
  text: string
  term: string
}

export interface Trace {
  steps: Step[]
  answer: string
  claims: Claim[]
  /** constraint ids the output demonstrably honours */
  satisfied: string[]
  /** result of the scenario's deterministic oracle (unit tests / citation integrity / golden result set) */
  golden: { pass: boolean; detail: string }
}

export interface Constraint {
  id: string
  text: string
  ambiguous?: boolean
}

export interface Scenario {
  id: string
  name: string
  agent: string
  task: string
  tools: Record<string, ToolSchema>
  constraints: Constraint[]
  /** documents / schema / repo facts the agent could see: the corpus a grounding judge checks claims against */
  context: { id: string; text: string }[]
  denylist: { re: RegExp; why: string }[]
  budget: { tokens: number; steps: number; ms: number }
  /** name + description of the deterministic oracle used by the "golden" closed check */
  oracle: { name: string; what: string }
  /** identifiers that really exist (CLI flags, schema columns): used by the ratcheted allowlist check */
  knownIdentifiers: string[]
  identPattern: RegExp
  /** per-fault explanation of what happened in *this* workflow */
  faultStory: Record<FaultId, string>
  build: (fault: FaultId) => Trace
}

export type CheckKind = 'closed' | 'open'

export interface CheckResult {
  id: string
  name: string
  kind: CheckKind
  status: 'pass' | 'fail' | 'info' | 'n/a'
  /** open checks: mean score on a 1–5 scale and the individual judge runs */
  score?: number
  runs?: number[]
  threshold?: number
  detail: string[]
  costUsd: number
  latencyMs: number
  deterministic: boolean
  /** set on checks that were ratcheted in from the Foundry */
  ratcheted?: boolean
}

export interface CheckDef {
  id: string
  name: string
  kind: CheckKind
  short: string
  /** what a real implementation looks like (shown in the UI) */
  howto: string
  run: (s: Scenario, t: Trace) => CheckResult
}
