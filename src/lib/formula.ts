/**
 * Tiny, safe math-expression evaluator for AI-generated experiment formulas.
 * A small recursive-descent parser (no eval / new Function): numbers, known variable names, + - * / ^ ( ) ,
 * a whitelist of Math functions, rad()/deg(), PI/E/g. Anything else is rejected, so AI output can never run code.
 * Handles the forms models actually write: "-x^2" (= -(x²)), "2^-1", implicit multiplication like "2x" or "3(a+b)".
 */
const FUNCS: Record<string, (...a: number[]) => number> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sqrt: Math.sqrt,
  abs: Math.abs,
  log: Math.log,
  ln: Math.log,
  log10: Math.log10,
  exp: Math.exp,
  min: Math.min,
  max: Math.max,
  pow: Math.pow,
  floor: Math.floor,
  ceil: Math.ceil,
  round: Math.round,
  rad: (x) => (x * Math.PI) / 180,
  deg: (x) => (x * 180) / Math.PI,
}
const CONSTS: Record<string, number> = { PI: Math.PI, pi: Math.PI, E: Math.E, g: 9.8 }
// own keys only, so names like "constructor" or "__proto__" never reach Object.prototype
const has = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k)

export type Compiled = (vars: Record<string, number>) => number

type Node =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string }
  | { k: 'neg'; a: Node }
  | { k: 'bin'; op: string; a: Node; b: Node }
  | { k: 'call'; fn: (...a: number[]) => number; args: Node[] }

function tokenize(src: string): string[] | null {
  const tokens = src.match(/\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|[A-Za-z_][A-Za-z0-9_]*|[+\-*/^(),]|\s+/g)
  if (!tokens || tokens.join('') !== src) return null // unknown characters present
  return tokens.filter((t) => !/^\s+$/.test(t))
}

function parse(tokens: string[], vars: Set<string>): Node | null {
  let i = 0
  const peek = () => tokens[i]
  const startsPrimary = (t?: string) => t !== undefined && (t === '(' || /^[\d.A-Za-z_]/.test(t))
  const fail = (): never => {
    throw new Error('bad formula')
  }

  const expr = (): Node => {
    let a = term()
    while (peek() === '+' || peek() === '-') {
      const op = tokens[i++]
      a = { k: 'bin', op, a, b: term() }
    }
    return a
  }
  const term = (): Node => {
    let a = unary()
    for (;;) {
      if (peek() === '*' || peek() === '/') {
        const op = tokens[i++]
        a = { k: 'bin', op, a, b: unary() }
      } else if (startsPrimary(peek())) a = { k: 'bin', op: '*', a, b: power() } // implicit: 2x, 3(a+b)
      else return a
    }
  }
  const unary = (): Node => {
    if (peek() === '-') {
      i++
      return { k: 'neg', a: unary() }
    }
    if (peek() === '+') {
      i++
      return unary()
    }
    return power()
  }
  const power = (): Node => {
    const base = primary()
    if (peek() === '^') {
      i++
      return { k: 'bin', op: '^', a: base, b: unary() } // right-associative, allows 2^-1
    }
    return base
  }
  const primary = (): Node => {
    const t = tokens[i++]
    if (t === undefined) return fail()
    if (t === '(') {
      const e = expr()
      if (tokens[i++] !== ')') fail()
      return e
    }
    if (/^[\d.]/.test(t)) {
      const v = Number(t)
      return Number.isFinite(v) ? { k: 'num', v } : fail()
    }
    if (/^[A-Za-z_]/.test(t)) {
      if (vars.has(t)) return { k: 'var', name: t }
      if (has(FUNCS, t) && peek() === '(') {
        i++
        const args: Node[] = []
        if (peek() !== ')') {
          args.push(expr())
          while (peek() === ',') {
            i++
            args.push(expr())
          }
        }
        if (tokens[i++] !== ')') fail()
        return { k: 'call', fn: FUNCS[t], args }
      }
      if (has(CONSTS, t)) return { k: 'num', v: CONSTS[t] }
    }
    return fail() // unknown identifier or stray symbol
  }

  try {
    const tree = expr()
    return i === tokens.length ? tree : null
  } catch {
    return null
  }
}

function evaluate(n: Node, v: Record<string, number>): number {
  switch (n.k) {
    case 'num':
      return n.v
    case 'var':
      return has(v, n.name) ? Number(v[n.name]) : NaN
    case 'neg':
      return -evaluate(n.a, v)
    case 'call':
      return n.fn(...n.args.map((a) => evaluate(a, v)))
    case 'bin': {
      const a = evaluate(n.a, v)
      const b = evaluate(n.b, v)
      return n.op === '+' ? a + b : n.op === '-' ? a - b : n.op === '*' ? a * b : n.op === '/' ? a / b : a ** b
    }
  }
}

export function compileFormula(expr: string, variables: string[]): Compiled | null {
  const src = expr.replace(/×|·/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/\*\*/g, '^').trim()
  if (!src || src.length > 300) return null
  const tokens = tokenize(src)
  if (!tokens?.length) return null
  const tree = parse(tokens, new Set(variables))
  if (!tree) return null
  return (vals) => {
    try {
      const r = Number(evaluate(tree, vals))
      return Number.isFinite(r) ? r : NaN
    } catch {
      return NaN
    }
  }
}

export function fmt(n: number) {
  if (!Number.isFinite(n)) return '—'
  const a = Math.abs(n)
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return n.toExponential(2)
  return String(Math.round(n * 1000) / 1000)
}
