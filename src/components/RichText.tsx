import { Fragment } from 'react'
import { MathText } from './MathText'
import { protectMath } from '@/lib/math'

/** Renders **bold** segments and $formulas$ from AI text. */
export function Inline({ text }: { text: string }) {
  // formulas first, so a "*" inside one (e.g. a*b) can't be taken for bold
  const { text: safe, restore } = protectMath(text)
  const parts = safe.split(/(\*\*[^*]+\*\*)/g)
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith('**') && p.endsWith('**') ? (
          <strong key={i}>
            <MathText text={restore(p.slice(2, -2))} />
          </strong>
        ) : (
          <Fragment key={i}>
            <MathText text={restore(p.replace(/\*\*/g, ''))} />
          </Fragment>
        ),
      )}
    </>
  )
}
