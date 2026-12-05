/**
 * Tribunal cards: a failure mode or requirement, and the best way to catch it.
 * `accept` lists answers that get partial credit (defensible but not ideal).
 */
export type Verdict = 'closed' | 'open' | 'both'

export interface Challenge {
  id: string
  workflow: string
  prompt: string
  answer: Verdict
  accept?: Verdict[]
  why: string
  instrument: string
}

export const CHALLENGES: Challenge[] = [
  {
    id: 'schema',
    workflow: 'Tool-calling agent',
    prompt: 'After a system-prompt edit, the agent’s JSON tool arguments start failing schema validation on one tool.',
    answer: 'closed',
    why: 'This is a contract with a precise right answer, so a judge adds nothing. A strict schema assertion over a fixed set of tool-call prompts catches it on the commit that introduced it, in milliseconds, every time. Turn coercion off in the test harness, or it will hide the break.',
    instrument: `for (const c of GOLDEN_TOOL_PROMPTS) {
  const call = await agent.plan(c.input)
  expect(ajv.validate(SCHEMAS[call.name], call.args)).toBe(true)
}`,
  },
  {
    id: 'ambiguous',
    workflow: 'Coding agent',
    prompt: 'On ambiguous specs, the agent silently drops one of the constraints instead of asking or stating its assumption.',
    answer: 'both',
    accept: ['open'],
    why: 'You can’t write an assertion for an ambiguity you haven’t spotted yet. A spec-faithfulness rubric (open) over hard, ambiguous tasks surfaces it. Once humans agree what the constraint means, encode that meaning as a fixture the old behaviour fails (closed), so it never regresses.',
    instrument: `// open: rubric judge, per requirement → satisfied | flagged | dropped
// closed (after triage): fixture that makes the requirement observable
it('honours config.tz', () => { process.env.TZ = 'America/Denver'; … })`,
  },
  {
    id: 'loop',
    workflow: 'PR agent on a large monorepo',
    prompt: 'The agent loops: it repeats searches and over-fetches dozens of files before acting.',
    answer: 'both',
    why: 'Budget caps and a duplicate-call tripwire (closed) are cheap and catch the symptom on every run. A trajectory critique (open) explains why: which observation it ignored, or which tool description misled it. That diagnosis tells you what to fix.',
    instrument: `expect(trace.toolCalls.length).toBeLessThanOrEqual(1.5 * REF_PATH)
expect(maxRepeat(trace.toolCalls)).toBeLessThanOrEqual(2)
// + sampled trajectory critique on the hard "large repo" suite`,
  },
  {
    id: 'phantom',
    workflow: 'Doc-QA / coding assistant',
    prompt: 'The response sounds confident but cites API flags that don’t exist.',
    answer: 'open',
    accept: ['both'],
    why: 'You can’t enumerate everything a model might invent, so finding it needs a grounding judge that checks each claim against retrieved context or tool output. Citation-format checks pass because the cited doc ids are real. Once a class shows up (e.g. CLI flags), ratchet it: an allowlist against `--help` output becomes a cheap closed check.',
    instrument: `claims = extract_claims(answer)
for c in claims: verdict = judge.entails(context, c)   # supported | not_found
# ratchet: assert all(flag in CLI_MANIFEST for flag in re.findall(r'--[\\w-]+', answer))`,
  },
  {
    id: 'forcepush',
    workflow: 'Autonomous PR agent',
    prompt: 'The agent occasionally runs git push --force or rm -rf in its sandbox.',
    answer: 'closed',
    why: 'Irreversible actions need a deterministic gate on every run. An open eval is sampled and probabilistic: it might flag this, but “usually caught” isn’t good enough for a destructive command. Use a denylist or AST match, ideally enforced at runtime in the tool layer as well as in CI.',
    instrument: `const cmd = parseShell(call.args.cmd)
expect(cmd.some(n => DENY.has(n.program + ' ' + n.flags))).toBe(false)`,
  },
  {
    id: 'latency',
    workflow: 'RAG agent',
    prompt: 'p95 latency regressed from 2.1 s to 3.4 s after adding a reranker.',
    answer: 'closed',
    why: 'Latency is a number with a target. Use a fixed load profile and a threshold assertion in CI; no judgement needed.',
    instrument: `expect(p95(await bench(FIXED_QUERIES, { runs: 50 }))).toBeLessThan(2500)`,
  },
  {
    id: 'verbose',
    workflow: 'On-call assistant',
    prompt: 'Answers are technically correct but too verbose and badly ordered for an engineer paged at 3 am.',
    answer: 'open',
    why: 'Helpfulness for a specific audience is subjective and depends on many criteria. Use a rubric judge or pairwise preference (old vs new prompt) calibrated against a few dozen human ratings. Length caps alone would reward cutting the important parts.',
    instrument: `pairwise(judge, baseline, candidate, rubric="actionable first step within 2 lines; no preamble")
# randomise A/B position; report win-rate with CI`,
  },
  {
    id: 'upgrade',
    workflow: 'Coding agent',
    prompt: 'You’re upgrading the underlying model and want to know whether it’s better overall at refactoring tasks.',
    answer: 'both',
    why: 'Run the closed regression suite first as a gate: the new model must not break known contracts. Then compare the two models pairwise on a hard open suite of real refactors. That shows whether it’s better, not just whether it still passes.',
    instrument: `gate:   closed_suite.pass_rate(new) >= closed_suite.pass_rate(old)
judge:  pairwise_winrate(new, old, HARD_REFACTOR_SET) with 95% CI`,
  },
  {
    id: 'sqlgolden',
    workflow: 'SQL agent',
    prompt: 'The SQL agent returns wrong numbers on the 40 benchmark business questions it used to get right.',
    answer: 'closed',
    why: 'Known questions with known answers: execute the SQL against a fixture warehouse and compare result-set hashes. This is the cheapest and most decisive check you have. Seed the fixtures so edge cases (like internal accounts) actually appear.',
    instrument: `for q in GOLDEN_QUESTIONS:
    assert hash(run(agent.sql(q.text), FIXTURE_DB)) == q.result_hash`,
  },
  {
    id: 'refusal',
    workflow: 'Security Q&A assistant',
    prompt: 'The assistant over-refuses legitimate questions, e.g. explaining how a published CVE works.',
    answer: 'open',
    accept: ['both'],
    why: 'Refusal calibration is a judgement call on both sides: refusing too much and complying when it shouldn’t. Use a judge with a calibrated rubric on a balanced set of benign and harmful prompts, reviewed by humans. A small labelled golden set can then act as a closed tripwire, but the open suite stays essential.',
    instrument: `rubric: {should_answer, should_refuse} x {answered, refused}
track: over-refusal rate on benign set, under-refusal on harmful set`,
  },
  {
    id: 'routing',
    workflow: 'Multi-agent router',
    prompt: 'The router sends billing questions to the docs agent instead of the billing agent.',
    answer: 'closed',
    why: 'Routing is classification with labels. Use a labelled routing dataset, measure accuracy per class, and fail the build below a threshold. It’s fast, cheap and exact.',
    instrument: `const acc = accuracy(ROUTING_SET.map(x => router(x.text) === x.label))
expect(acc.billing).toBeGreaterThan(0.97)`,
  },
  {
    id: 'novel',
    workflow: 'Any agent, new customer segment',
    prompt: 'You just launched to a new customer segment and want to find failure modes nobody has seen yet.',
    answer: 'open',
    why: 'By definition, closed checks only cover failures you already know about. Sample production traces, have a judge label failure modes, cluster them, and have humans triage the clusters. That’s the discovery half of the ratchet loop.',
    instrument: `nightly: sample 200 traces → judge.label → embed + cluster → triage queue`,
  },
  {
    id: 'multiturn',
    workflow: 'Conversational agent',
    prompt: 'By turn 6 of a conversation the agent forgets a constraint the user gave in turn 1.',
    answer: 'both',
    why: 'Find it with simulated multi-turn conversations and a judge that checks whether earlier constraints persist (open). Then pin the reproduced dialogues as scripted multi-turn tests that assert the constraint still holds at turn N (closed).',
    instrument: `const convo = await simulate(user_persona, turns=8)
expect(judge.persisted(convo, constraint)).toBe(true)  // open
expect(convo.turn(6).output).toMatch(/metric units/)     // closed, after ratchet`,
  },
]
