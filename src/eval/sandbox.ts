import type { GraderTrace } from './workshop'

/**
 * Runs user-written grader code in a throwaway Web Worker.
 *
 * The user's source becomes the worker script itself (a blob: URL), so no
 * eval() or new Function() is needed (both are often blocked by a page's
 * content security policy). The worker is killed after `timeoutMs`, so an
 * infinite loop can't freeze the page.
 */
export interface GradeResult {
  pass?: boolean
  reason?: string
  error?: string
}

/** `error` means the grader couldn't run at all; an error on one trace is in that trace's result. */
export interface GraderRun {
  results?: GradeResult[]
  error?: string
}

export function runGrader(src: string, traces: GraderTrace[], timeoutMs = 1500): Promise<GraderRun> {
  const body = `${src}
;self.onmessage = (e) => {
  if (typeof grade !== 'function') { self.postMessage({ error: 'Define a function named grade(trace).' }); return }
  const out = []
  for (const t of e.data) {
    try {
      const r = grade(Object.freeze({ ...t }))
      out.push(r && typeof r.pass === 'boolean'
        ? { pass: r.pass, reason: String(r.reason ?? '') }
        : { error: 'grade() must return { pass: boolean, reason: string }' })
    } catch (err) { out.push({ error: String((err && err.message) || err) }) }
  }
  self.postMessage({ results: out })
}`
  const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }))
  return new Promise((resolve) => {
    let worker: Worker
    const done = (v: GraderRun) => {
      clearTimeout(timer)
      worker?.terminate()
      URL.revokeObjectURL(url)
      resolve(v)
    }
    const timer = setTimeout(() => done({ error: `Timed out after ${timeoutMs / 1000}s. Is there an infinite loop?` }), timeoutMs)
    try {
      worker = new Worker(url)
    } catch (e) {
      done({ error: `This viewer blocks workers: ${e instanceof Error ? e.message : e}` })
      return
    }
    worker.onmessage = (e) => done(e.data)
    worker.onerror = (e) => {
      e.preventDefault()
      done({ error: e.message || 'Syntax error in your code' })
    }
    worker.postMessage(traces)
  })
}
