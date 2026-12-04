/**
 * Formulas in AI text. Models write maths and chemistry as LaTeX: $F = ma$, $$E = mc^2$$, \( ... \),
 * \[ ... \] and $\ce{2H2 + O2 -> 2H2O}$. These helpers find those pieces so they can be drawn with KaTeX,
 * kept whole when text is split into sentences, and read aloud as words.
 */
export type Piece = { text: string; math?: false } | { text: string; math: true; display: boolean }

// $$..$$ | \[..\] | \(..\) | $..$ (no space just inside, so "$5 and $10" stays text) | bare \ce{..}
const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$(?![\s\d.,]*\$)(?!\s)([^$\n]+?)(?<![\s\\])\$(?!\d)|(\\ce\{(?:[^{}]|\{[^{}]*\})*\})/g

export const hasMath = (s: string) => /\$|\\\(|\\\[|\\ce\{/.test(s)

/** JSON turned "\\frac", "\\beta", "\\times", "\\rightarrow" into control characters: put the backslashes back. */
const unControl = (s: string) => s.replace(/\f/g, '\\f').replace(/\x08/g, '\\b')
const unControlMath = (s: string) => unControl(s).replace(/\t/g, '\\t').replace(/\r/g, '\\r')

export function splitMath(raw: string): Piece[] {
  const text = unControl(raw)
  if (!hasMath(text)) return [{ text }]
  const out: Piece[] = []
  let last = 0
  for (const m of text.matchAll(MATH)) {
    if (m.index! > last) out.push({ text: text.slice(last, m.index) })
    const body = unControlMath(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? '').trim()
    out.push({ text: body, math: true, display: m[1] !== undefined || m[2] !== undefined })
    last = m.index! + m[0].length
  }
  if (last < text.length) out.push({ text: text.slice(last) })
  return out
}

/** Replace formulas with placeholders (no punctuation inside), so "." in "2.5" never splits a sentence. */
export function protectMath(text: string): { text: string; restore: (s: string) => string } {
  const saved: string[] = []
  const t = text.replace(MATH, (m) => `\u0000${saved.push(m) - 1}\u0000`)
  return { text: t, restore: (s) => s.replace(/\u0000(\d+)\u0000/g, (_, i) => saved[Number(i)]) }
}

const WORDS: [RegExp, string][] = [
  [/\\(?:rightarrow|to|longrightarrow|Rightarrow)/g, ' gives '],
  [/\\(?:rightleftharpoons|leftrightarrow|rightleftarrows)/g, ' is in equilibrium with '],
  [/<=>|<->/g, ' is in equilibrium with '],
  [/->|→/g, ' gives '],
  [/\\times|\\cdot/g, ' times '],
  [/\\div/g, ' divided by '],
  [/\\pm/g, ' plus or minus '],
  [/\\(?:leq|le)\b/g, ' less than or equal to '],
  [/\\(?:geq|ge)\b/g, ' greater than or equal to '],
  [/\\neq/g, ' not equal to '],
  [/\\approx/g, ' approximately '],
  [/\\Delta\s*/g, 'change in '],
  [/\\sqrt\{([^{}]*)\}/g, ' square root of $1 '],
  [/\\frac\{([^{}]*)\}\{([^{}]*)\}/g, ' $1 over $2 '],
  [/\^\{?2\}?/g, ' squared '],
  [/\^\{?3\}?/g, ' cubed '],
  [/\^\{([^{}]*)\}|\^(\S)/g, ' to the power $1$2 '],
  [/\\(?:text|mathrm|mathbf|ce|operatorname)\{([^{}]*)\}/g, '$1'],
  [/\\(alpha|beta|gamma|theta|lambda|mu|pi|sigma|omega|rho|epsilon)\b/g, ' $1 '],
  [/\\degree|\^\\circ|\\circ/g, ' degrees '],
  [/\\[,;:! ]/g, ' '],
  [/\\[a-zA-Z]+/g, ' '],
  [/[{}_$]/g, ' '],
]

/** "$\frac{v^2}{r}$" → "v squared over r": formulas spoken instead of read as symbols. */
export function mathToSpeech(text: string): string {
  if (!hasMath(text)) return text
  return splitMath(text)
    .map((p) => (p.math ? WORDS.reduce((s, [re, w]) => s.replace(re, w), p.text) : p.text))
    .join('')
    .replace(/\s{2,}/g, ' ')
}
