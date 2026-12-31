# Eval Noir

An interactive, low-poly Art Deco noir city that teaches engineers who build with LLM agents how to design and run **closed evals** (deterministic, bounded) and **open evals** (open-ended, judge-based), and how to run both together.

```bash
npm install
npm run dev     # http://localhost:5173
npm run build   # static site in dist/ (relative paths, host anywhere)
```

## Districts

| # | District | What it teaches |
|---|---|---|
| I | The Observatory (Vault & Lens) | Definitions, side-by-side comparison, grader spectrum |
| II | The Workshop (Drafting Hall) | Hands-on: build one eval suite for a SQL agent, from criteria to CI |
| III | The Eval Lab | 3 agent workflows × 5 injected faults × closed/open checks, coverage matrix |
| IV | The Tribunal | 13 decision cards: closed, open, or both in sequence? |
| V | The Ratchet Foundry | Weekly simulation: sampling → judge → clusters → triage → closed check |

### The Workshop

1. **Define success**: pick measurable criteria; spot vague and overfit ones.
2. **Build the dataset**: choose ≤ 8 cases for coverage and label the expected behaviour.
3. **Write closed graders**: real JavaScript, run in a sandboxed Web Worker against labelled traces (precision / recall, false alarms).
4. **Calibrate a judge**: label 12 answers yourself, tune the rubric against verbosity bias and noise, and count the failures it catches and the good answers it clears. Then take a final exam on 12 answers it was not tuned on.
5. **Run & triage**: your whole suite over 40 agent runs; find gaps and decide fix vs ratchet vs keep open.
6. **Ship it**: criteria, dataset, graders, judge config and a CI workflow, generated from your choices.

Progress in the Workshop, the Tribunal and the Foundry is saved in `localStorage`. Each has a way to start over.

Keys: `1`–`5` districts, `0` overview, `H` hide UI, `Esc` collapse panel. In the Tribunal, `C` / `O` / `B` answer and `N` goes to the next case.

## Display settings

The top bar has toggles for **quality** (pixel ratio and MSAA), **grain**, **rain**
(umbrellas close when it stops), **reflections** (wet streets and glossy cars, plazas
and umbrellas go matte), **glare** (the bloom halo around lights and neon) and
**motion**. All six are remembered in `localStorage`.
`prefers-reduced-motion` slows the city down automatically.

## Code map

```
src/scene/
  CityScene.ts   renderer, camera/controls, render loop, resize, dispose()  ← start here
  postfx.ts      RenderPass → UnrealBloomPass → OutputPass → custom GrainShader
  sky.ts         crimson gradient dome + sharp cloud-band shader
  skyline.ts     procedural Deco towers (setbacks, crowns), landmarks, geometry merging
  textures.ts    CanvasTexture window atlas, road tile (asphalt, lanes, crossings),
                 paving, plaza inlay, glows
  blimp.ts       faceted blimp + additive searchlight cone + real SpotLight
  world.ts       street life: raised sidewalks, Deco landmark plazas, instanced
                 traffic, police cruisers, street lamps, neon signs, rain
  details.ts     fire escapes, rooftop water towers, awnings over lit shopfronts,
                 manholes with shader-animated steam
  people.ts      pedestrians in coats and fedoras walking the sidewalks; umbrellas
                 open while it rains
  beam.ts        fake-volumetric additive beam shader
  disposables.ts DisposeBag: every GPU resource is tracked and freed together
src/eval/
  types.ts       Scenario / Trace / Check data model
  scenarios.ts   PR agent, RAG agent, SQL agent; build(fault) injects failures
  checks.ts      closed checks (real), open checks (simulated judge), ratcheted checks
  challenges.ts  Tribunal cards
  ratchet.ts     Foundry simulation
  workshop.ts    Workshop content: criteria, cases, grader challenges, judge outputs and exam, suite runs
  workshopSave.ts  Workshop progress: a damaged save keeps its good parts, such as the visitor's code
  sandbox.ts     runs user-written graders in a throwaway Web Worker (no eval, 1.5 s timeout)
src/storage.ts   reads and writes localStorage; bad Tribunal and Foundry saves become a fresh start
src/ui/          React panels; App.tsx wires them to the scene
  SceneHost.tsx  loads the city as a separate file, after the lessons are on screen
```

### Extending

- **New workflow**: add a `Scenario` in `scenarios.ts`. Keep `build('none')` clean, and make every fault change something a check can observe.
- **New check**: add a `CheckDef` to `CLOSED_CHECKS` or `OPEN_CHECKS`. To use a real judge, replace `judge()` in `checks.ts` with a model call and keep the rubric from `howto`.
- **New ratchet**: add a cluster in `ratchet.ts` and a matching entry in `RATCHET_CHECKS` (same id). It shows up in the Lab once it's promoted.
- **Street life**: car counts, sign words and colours (`SIGNS`), lamp spacing and rain density live in `world.ts`.
- **Look**: grain/crush/vignette uniforms in `postfx.ts`; bloom strength/threshold in `makePostFX`; palette in the sky shader and `CityScene` lights.

The open evals are simulated (deterministic features + seeded judge noise), so the app runs offline without API keys.

The fonts (Limelight, IBM Plex Mono and IBM Plex Sans) are bundled with the app under the SIL Open Font License; the licences are in `public/licenses/`.
