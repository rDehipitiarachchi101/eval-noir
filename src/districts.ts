/**
 * The four districts of the city. Each is a landmark tower that stands for one
 * part of the curriculum. Shared by the 3D scene (positions, camera framing)
 * and the UI (names, blurbs). Plain data only, no Three.js imports.
 */
export type DistrictId = 'concepts' | 'lab' | 'tribunal' | 'foundry'

export interface District {
  id: DistrictId
  numeral: string
  name: string
  landmark: string
  blurb: string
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
    x: -52,
    z: 14,
    height: 74,
    view: { yaw: -30, pitch: 13, dist: 150 },
  },
  {
    id: 'lab',
    numeral: 'II',
    name: 'The Eval Lab',
    landmark: 'Lab Exchange',
    blurb: 'Run both kinds of eval against real agent traces and inject failures.',
    x: 2,
    z: -30,
    height: 84,
    view: { yaw: 10, pitch: 14, dist: 140 },
  },
  {
    id: 'tribunal',
    numeral: 'III',
    name: 'The Tribunal',
    landmark: 'Hall of Verdicts',
    blurb: 'Test your intuition: closed, open, or both in sequence?',
    x: 54,
    z: 8,
    height: 70,
    view: { yaw: 34, pitch: 13, dist: 125 },
  },
  {
    id: 'foundry',
    numeral: 'IV',
    name: 'The Ratchet Foundry',
    landmark: 'Ratchet Works',
    blurb: 'Turn production discoveries into cheap regression checks, week by week.',
    x: 6,
    z: 52,
    height: 46,
    view: { yaw: -14, pitch: 16, dist: 105 },
  },
]

export const districtById = (id: DistrictId) => DISTRICTS.find((d) => d.id === id)!
