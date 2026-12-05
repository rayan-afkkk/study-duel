const STOP = new Set('the a an and or of to in on is are was were be what why how when which who does do did it this that with for from as by at can you me my i about explain tell please give'.split(' '))

/**
 * Speed: send only the pages that matter for this question (plus the first page for context), not the whole book.
 * A short chapter is sent whole. Pages keep their "[Page N]" markers so citations still work.
 */
export function relevantPages(context: string, question: string, budget = 14_000) {
  if (context.length <= budget) return context
  const pages = context.split(/(?=\[Page \d+\])/).filter((p) => p.trim())
  const words = [...new Set(question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? [])].filter((w) => !STOP.has(w))
  const score = (p: string) => {
    const t = p.toLowerCase()
    return words.reduce((n, w) => n + Math.min(5, t.split(w).length - 1), 0)
  }
  const ranked = pages.map((p, i) => ({ p, i, s: i === 0 ? 1e6 : score(p) })).sort((a, b) => b.s - a.s)
  const keep: typeof ranked = []
  let used = 0
  for (const r of ranked) {
    const piece = r.p.length > budget / 2 ? r.p.slice(0, budget / 2) : r.p
    if (used + piece.length > budget) continue
    keep.push({ ...r, p: piece })
    used += piece.length
  }
  return keep
    .sort((a, b) => a.i - b.i)
    .map((r) => r.p)
    .join('\n\n')
}
