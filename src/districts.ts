/**
 * The five districts of the city, in learning-path order. Each is a landmark
 * that stands for one part of the curriculum. Shared by the 3D scene (positions,
 * camera framing) and the UI (names, blurbs). Plain data only, no Three.js imports.
 */
export type DistrictId = 'concepts' | 'workshop' | 'lab' | 'tribunal' | 'foundry'

export interface District {
  id: DistrictId
  numeral: string
  name: string
  landmark: string
  blurb: string
  /** what you can do after finishing this district (shown on the learning path) */
  outcome: string
  /** ground position of the landmark */
  x: number
  z: number
  /** landmark height, used for framing and label placement */
  height: number
  /** camera framing: yaw around the target (deg, 0 = from +Z), pitch (deg), distance */
  view: { yaw: number; pitch: number; dist: number }
}

export const DISTRICTS: District[] = [
  {
    id: 'concepts',
    numeral: 'I',
    name: 'The Observatory',
    landmark: 'Vault & Lens',
    blurb: 'Mental model: what closed and open evals are, and the grader spectrum between them.',
    outcome: 'Explain when to use each kind of eval, and which grader fits.',
    x: -52,
    z: 14,
    height: 74,
    view: { yaw: -30, pitch: 13, dist: 150 },
  },
  {
    id: 'workshop',
    numeral: 'II',
    name: 'The Workshop',
    landmark: 'Drafting Hall',
    blurb: 'Hands-on: build one complete eval suite for a SQL agent, step by step.',
    outcome: 'Write criteria, build a dataset, code a grader, calibrate a judge, triage results, ship to CI.',
    x: -50,
    z: -44,
    height: 56,
    view: { yaw: -22, pitch: 15, dist: 118 },
  },
  {
    id: 'lab',
    numeral: 'III',
    name: 'The Eval Lab',
    landmark: 'Lab Exchange',
    blurb: 'Run both kinds of eval against simulated agent traces and inject failures.',
    outcome: 'Predict which checks catch which agent failures, and what each costs.',
    x: 2,
    z: -30,
    height: 84,
    view: { yaw: 10, pitch: 14, dist: 140 },
  },
  {
    id: 'tribunal',
    numeral: 'IV',
    name: 'The Tribunal',
    landmark: 'Hall of Verdicts',
    blurb: 'Test your intuition: closed, open, or both in sequence?',
    outcome: 'Pick the right eval for a failure mode quickly, and justify it.',
    x: 54,
    z: 8,
    height: 70,
    view: { yaw: 34, pitch: 13, dist: 125 },
  },
  {
    id: 'foundry',
    numeral: 'V',
    name: 'The Ratchet Foundry',
    landmark: 'Ratchet Works',
    blurb: 'Turn production discoveries into cheap regression checks, week by week.',
    outcome: 'Run evals continuously and ratchet discoveries into CI.',
    x: 6,
    z: 52,
    height: 46,
    view: { yaw: -14, pitch: 16, dist: 105 },
  },
]

export const districtById = (id: DistrictId) => DISTRICTS.find((d) => d.id === id)!
