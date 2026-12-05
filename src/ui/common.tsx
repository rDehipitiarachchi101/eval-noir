import { useState, type ReactNode } from 'react'
import type { CheckResult } from '../eval/types'

/** Code block with a Copy button (clipboard only works from a click; failures are shown, not thrown). */
export function Code({ children, label }: { children: string; label?: string }) {
  const [state, setState] = useState<'idle' | 'ok' | 'err'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(children)
      setState('ok')
    } catch {
      setState('err')
    }
    setTimeout(() => setState('idle'), 1400)
  }
  return (
    <div className="code">
      <div className="code-bar">
        <span>{label ?? 'sketch'}</span>
        <button type="button" onClick={copy}>{state === 'ok' ? 'Copied' : state === 'err' ? 'Copy blocked' : 'Copy'}</button>
      </div>
      <pre>
        <code>{children}</code>
      </pre>
    </div>
  )
}

export function Kind({ kind }: { kind: 'closed' | 'open' | 'both' }) {
  return <span className={`kind kind-${kind}`}>{kind === 'both' ? 'both in sequence' : kind}</span>
}

export function Status({ r }: { r: CheckResult }) {
  const label = r.status === 'fail' ? 'caught' : r.status === 'pass' ? 'pass' : r.status
  return <span className={`status status-${r.status}`}>{label}</span>
}

export function Section({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) {
  return (
    <section className="sec">
      <div className="sec-head">
        <h3>{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

export const fmtMs = (ms: number) => (ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)}s` : `${ms}ms`)
export const fmtUsd = (v: number) => (v === 0 ? '$0' : v < 0.1 ? `$${v.toFixed(3)}` : `$${v.toFixed(2)}`)
