import { Fragment, useEffect, useState } from 'react'
import { splitMath } from '@/lib/math'

type Katex = typeof import('katex')['default']
let katex: Katex | undefined
let loading: Promise<Katex> | undefined
/** KaTeX (+ chemistry) is downloaded only the first time a formula appears. */
function loadKatex() {
  loading ??= Promise.all([import('katex'), import('katex/dist/katex.min.css')])
    .then(async ([k]) => {
      await import('katex/contrib/mhchem')
      katex = k.default
      return katex
    })
  return loading
}

function Formula({ tex, display }: { tex: string; display: boolean }) {
  const [, setReady] = useState(!!katex)
  useEffect(() => {
    if (!katex) loadKatex().then(() => setReady(true)).catch(() => {})
  }, [])
  if (!katex) return <span className="font-mono text-[0.92em]">{tex}</span>
  let html: string
  try {
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, strict: 'ignore', output: 'html' })
  } catch {
    return <span className="font-mono text-[0.92em]">{tex}</span>
  }
  return display ? (
    <span className="my-2 block overflow-x-auto overflow-y-hidden" dangerouslySetInnerHTML={{ __html: html }} />
  ) : (
    <span className="katex-inline" dangerouslySetInnerHTML={{ __html: html }} />
  )
}

/** Plain text with any $...$ / \ce{...} formulas drawn properly. */
export function MathText({ text }: { text: string }) {
  const pieces = splitMath(text)
  if (pieces.length === 1 && !pieces[0].math) return <>{text}</>
  return (
    <>
      {pieces.map((p, i) => (p.math ? <Formula key={i} tex={p.text} display={p.display} /> : <Fragment key={i}>{p.text}</Fragment>))}
    </>
  )
}
