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

/** Saved JSON if it passes `isValid`; otherwise (missing, broken, outdated or blocked) a fresh start. */
export function loadSaved<T>(key: string, isValid: (v: unknown) => v is T, fresh: () => T): T {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(key) ?? 'null')
    if (isValid(saved)) return saved
  } catch {
    /* storage unavailable or not JSON */
  }
  return fresh()
}
