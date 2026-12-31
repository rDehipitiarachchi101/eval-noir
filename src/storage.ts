/** localStorage helpers. Storage can be blocked, full or hold anything, so nothing here throws. */

export function store(key: string, v: string) {
  try {
    localStorage.setItem(key, v)
  } catch {
    /* storage unavailable */
  }
}

export function load(key: string) {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Saved JSON of any shape, or null if it is missing, broken or blocked. */
export function readSaved(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null')
  } catch {
    return null
  }
}

/** Saved JSON if it passes `isValid`; otherwise (missing, broken, outdated or blocked) a fresh start. */
export function loadSaved<T>(key: string, isValid: (v: unknown) => v is T, fresh: () => T): T {
  const saved = readSaved(key)
  return isValid(saved) ? saved : fresh()
}

/* Checks for the parts of a save. */
export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const isWhole = (v: unknown, min: number, max: number): v is number => Number.isInteger(v) && (v as number) >= min && (v as number) <= max
