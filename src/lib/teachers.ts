/**
 * The teachers a student can pick (Teacher tab): friendly AI versions of our school's own teachers, made by
 * students for the exhibition. Each has a cartoon face drawn in SVG, a subject, a level, a kind fun line about
 * them (not real credentials) and a chat personality used by the AI.
 */
export type Tier = 'rookie' | 'pro' | 'expert' | 'legend' | 'goat'
export interface Teacher {
  id: string
  /** female or male (picks the device voice when the natural voice is off) */
  voice: 'f' | 'm'
  /** ElevenLabs voice that suits this teacher */
  voiceId: string
  /** device-voice fallback: pitch and speed */
  pitch: number
  rate: number
  /** fun nickname shown small next to the name */
  nick?: string
  name: string
  short: string
  subject: string
  tags: string[]
  lv: number
  tier: Tier
  bg: string
  skin: string
  hair: string
  hairC: string
  /** face shape: default, rounder, or slimmer */
  face?: 'round' | 'slim'
  outfit: string
  cape?: string
  extras?: string[]
  angry?: boolean
  mouth?: string
  qual: string
  st: [number, number, number]
  /** how this teacher talks in chat */
  persona: string
}

export const TIER_LABEL: Record<Tier, string> = { rookie: 'Rookie', pro: 'Pro', expert: 'Expert', legend: 'Legend', goat: 'The GOAT 🐐' }
/** "Legend · Lv 9", or just "The GOAT 🐐" */
export const levelText = (t: Pick<Teacher, 'tier' | 'lv'>) => (t.tier === 'goat' ? TIER_LABEL.goat : `${TIER_LABEL[t.tier]} · Lv ${t.lv}`)

/** The teacher's cartoon face as an SVG string (static, generated from the fields above). */
export function mascotSvg(c: Teacher, size = 200) {
  const s = c.skin, o = c.outfit
  const hair = ({
    messy: `<path d="M58 78c-4-30 22-46 46-44 26-4 46 14 40 42-6-10-12-14-20-12 4-8-2-14-10-10-6-10-18-8-22 2-8-6-18 2-16 10-8-4-14 4-18 12z" fill="${c.hairC}"/>`,
    slick: `<path d="M60 80c-2-30 20-44 44-42 24 0 42 16 38 40-14-14-40-22-82 2z" fill="${c.hairC}"/>`,
    long: `<path d="M54 82c-6-32 18-50 46-48 30 0 48 20 44 48l8 60c-10-8-14-34-16-52-20-18-50-18-70 0-2 18-6 44-16 52z" fill="${c.hairC}"/>`,
    buzz: `<path d="M60 86c-3-32 17-48 40-48s43 16 40 48c-5-16-20-26-40-26s-35 10-40 26z" fill="${c.hairC}"/><path d="M70 60q30-14 60 0" stroke="#ffffff22" stroke-width="2" fill="none"/>`,
    bun: `<circle cx="100" cy="30" r="16" fill="${c.hairC}"/><path d="M58 80c-4-28 20-44 42-44s46 16 42 44c-12-16-28-22-42-22s-30 6-42 22z" fill="${c.hairC}"/>`,
    streak: `<path d="M56 84c-6-32 20-50 44-48 28 0 48 18 44 48-10-14-26-24-44-24s-34 10-44 24z" fill="${c.hairC}"/><path d="M122 40c8 6 16 18 18 30l-10-6z" fill="#e8e8f0"/>`,
    hijab: `<path d="M46 150c-8-40-4-118 54-118s62 78 54 118z" fill="${c.hairC}"/>`,
    helmet: `<path d="M56 88c-4-34 18-54 44-54s48 20 44 54c-10-8-24-12-44-12s-34 4-44 12z" fill="${c.hairC}"/><path d="M60 72h80" stroke="#fff3" stroke-width="3"/>`,
  } as Record<string, string>)[c.hair] || ''
  const extras = (c.extras || []).map((e) => (({
    glasses: `<g fill="none" stroke="#222" stroke-width="3"><circle cx="84" cy="98" r="11"/><circle cx="116" cy="98" r="11"/><path d="M95 98h10"/></g>`,
    torn: `<path d="M40 200v-34c10 6 14-4 22 2 6-8 14 2 20-4 8 6 14-2 20 4 6-6 14 4 20-2 8 6 14-6 22 2 8-4 12 6 16 0v32z" fill="${o}"/>`,
    goatee: `<path d="M92 124c4 10 12 10 16 0l-2 12c-4 4-8 4-12 0z" fill="${c.hairC}"/><path d="M86 118c6-3 22-3 28 0" stroke="${c.hairC}" stroke-width="3"/>`,
    beard: `<path d="M66 104c2 36 18 46 34 46s32-10 34-46c-8 14-20 20-34 20s-26-6-34-20z" fill="${c.hairC}"/>`,
    arc: `<circle cx="100" cy="182" r="10" fill="#bdf6ff"/><circle cx="100" cy="182" r="16" fill="none" stroke="#5ee7ff" stroke-width="3" opacity=".8"/>`,
    collarGold: `<path d="M58 166c20 10 64 10 84 0l6 14c-26 12-70 12-96 0z" fill="#e7b54b"/>`,
    shield: `<circle cx="100" cy="184" r="16" fill="#2bb3a3" stroke="#e7b54b" stroke-width="4"/><text x="100" y="193" font-size="26" text-anchor="middle" fill="#fff" font-weight="900">,</text>`,
    mask: `<path d="M64 88c12-8 60-8 72 0l-2 16c-10 6-58 6-68 0z" fill="#1f4f8f"/><circle cx="84" cy="98" r="7" fill="#fff"/><circle cx="116" cy="98" r="7" fill="#fff"/>`,
    cape: `<path d="M36 200c4-30 20-44 34-50h60c14 6 30 20 34 50z" fill="${c.cape}"/>`,
    magic: `<circle cx="150" cy="160" r="22" fill="none" stroke="#ffb347" stroke-width="3" stroke-dasharray="5 4"/><text x="150" y="168" font-size="22" text-anchor="middle" fill="#ffb347" font-weight="700">π</text>`,
    bolt: `<path d="M64 70h72" stroke="#c9302c" stroke-width="7" stroke-linecap="round"/><path d="M104 60l-8 12h8l-6 12 14-16h-8l6-8z" fill="#ffd23f"/>`,
    web: `<g stroke="#c9302c" stroke-width="2" fill="none" opacity=".9"><path d="M60 170q40 18 80 0"/><path d="M70 182q30 12 60 0"/><path d="M100 162v38M78 166l-10 30M122 166l10 30"/></g>`,
    scarfWeb: `<path d="M64 156c20 12 52 12 72 0l4 12c-24 14-56 14-80 0z" fill="#c9302c"/>`,
    goggles: `<rect x="62" y="58" width="76" height="9" rx="4.5" fill="#2b2b2b"/><circle cx="84" cy="62" r="10" fill="#9ad7ff" stroke="#2b2b2b" stroke-width="4"/><circle cx="116" cy="62" r="10" fill="#9ad7ff" stroke="#2b2b2b" stroke-width="4"/><path d="M79 58l4 4M111 58l4 4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>`,
    webLines: `<g stroke="#1b2a52" stroke-width="2.5" fill="none" stroke-linecap="round"><path d="M100 160v40M100 174l-34-8M100 174l34-8M100 190l-44-6M100 190l44-6"/><path d="M84 168q16 9 32 0M72 182q28 12 56 0"/></g><path d="M92 170l8-6 8 6-8 10z" fill="#1b2a52"/>`,
    shirtCollar: `<path d="M80 156l20 16 20-16 8 10-28 16-28-16z" fill="#f4f1ea"/>`,
    tie: `<path d="M95 162h10l-1 7h-8z" fill="#5c1520"/><path d="M96 169h8l5 31h-18z" fill="#7a1f2b"/>`,
    beardShort: `<path d="M62 108c2 30 18 42 38 42s36-12 38-42c-6 16-20 26-38 26s-32-10-38-26z" fill="${c.hairC}"/><path d="M84 115c8-5 24-5 32 0" stroke="${c.hairC}" stroke-width="5" stroke-linecap="round" fill="none"/>`,
    crown: `<g transform="translate(16 2) rotate(14 100 36)"><path d="M72 46l6-22 12 12 10-18 10 18 12-12 6 22z" fill="#f5c542" stroke="#b8860b" stroke-width="2" stroke-linejoin="round"/><circle cx="100" cy="20" r="3.5" fill="#e0453a"/><circle cx="78" cy="26" r="3" fill="#3aa0e0"/><circle cx="122" cy="26" r="3" fill="#3aa0e0"/></g>`,
    pencil: `<g transform="rotate(-30 150 150)"><rect x="140" y="120" width="12" height="48" rx="2" fill="#ffd23f"/><path d="M140 168l6 12 6-12z" fill="#e9c8a0"/></g>`,
  } as Record<string, string>)[e] || '')).join('')
  const brows = c.angry ? `<path d="M74 84l18 6M126 84l-18 6" stroke="#222" stroke-width="4" stroke-linecap="round"/>` : `<path d="M74 84q10-6 20 0M106 84q10-6 20 0" stroke="${c.hairC}" stroke-width="4" fill="none" stroke-linecap="round"/>`
  const rx = c.face === 'round' ? 50 : c.face === 'slim' ? 37 : 42
  const ry = c.face === 'slim' ? 48 : 46
  const sx = (rx / 42).toFixed(3)
  const fit = (svg: string) => (rx === 42 ? svg : `<g transform="translate(100 0) scale(${sx} 1) translate(-100 0)">${svg}</g>`)
  const body = c.face === 'slim' ? 'M50 200c4-28 22-44 50-44s46 16 50 44z' : c.face === 'round' ? 'M36 200c4-32 28-48 64-48s60 16 64 48z' : 'M42 200c4-30 26-46 58-46s54 16 58 46z'
  return `<svg viewBox="0 0 200 200" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
  ${c.hair === 'long' || c.hair === 'hijab' ? hair : ''}
  ${(c.extras || []).includes('cape') ? extras.match(/<path d="M36 200[^>]*>/)?.[0] ?? '' : ''}
  <path d="${body}" fill="${o}"/>
  <rect x="90" y="138" width="20" height="18" fill="${s}"/>
  <circle cx="${100 - rx}" cy="102" r="10" fill="${s}"/><circle cx="${100 + rx}" cy="102" r="10" fill="${s}"/>
  <ellipse cx="100" cy="98" rx="${rx}" ry="${ry}" fill="${s}"/>
  ${c.hair === 'long' || c.hair === 'hijab' ? (c.hair === 'hijab' ? `<path d="M56 96c0-40 20-58 44-58s44 18 44 58c-6-22-22-34-44-34s-38 12-44 34z" fill="${c.hairC}"/>` : '') : fit(hair)}
  ${brows}
  <ellipse cx="84" cy="98" rx="8" ry="9" fill="#fff"/><ellipse cx="116" cy="98" rx="8" ry="9" fill="#fff"/>
  <circle cx="85" cy="100" r="4.5" fill="#222"/><circle cx="117" cy="100" r="4.5" fill="#222"/>
  <circle cx="86.5" cy="98.5" r="1.5" fill="#fff"/><circle cx="118.5" cy="98.5" r="1.5" fill="#fff"/>
  <ellipse cx="${100 - rx * 0.67}" cy="114" rx="7" ry="4" fill="#ff8a8a" opacity=".35"/><ellipse cx="${100 + rx * 0.67}" cy="114" rx="7" ry="4" fill="#ff8a8a" opacity=".35"/>
  ${c.mouth === 'grin' ? `<path d="M84 118q16 18 32 0z" fill="#5a1f1f"/><path d="M86 119h28" stroke="#fff" stroke-width="3"/>` : `<path d="M86 118q14 12 28 0" stroke="#5a1f1f" stroke-width="4" fill="none" stroke-linecap="round"/>`}
  ${extras.replace(/<path d="M36 200[^>]*>/, '')}
</svg>`
}


export const TEACHERS: Teacher[] = [
  {
    id: 'usama', voice: 'm', voiceId: 'JBFqnCBsd6RMkjVDRZzb', pitch: 1.0, rate: 1.0, name: 'Sir Usama Aqeel', short: 'Sir Usama', subject: 'Computer Science', tags: ['computer'], lv: 10, tier: 'goat',
    bg: '#3a2a12', skin: '#cf9a70', hair: 'slick', hairC: '#161210', outfit: '#26262b', extras: ['shirtCollar', 'beardShort', 'crown'], mouth: 'grin',
    qual: 'Computer teacher and the certified GOAT. Has never met a bug he couldn’t fix or a student he couldn’t help.', st: [5, 5, 2],
    persona: 'the students’ favourite computer teacher: super kind, patient and friendly; explains computers and programming with everyday examples, celebrates every small win, and smiles when students call him "the GOAT"',
  },
  {
    id: 'kaleemullah', voice: 'm', voiceId: 'onwK4e9ZLuTAKqWW03F9', pitch: 0.97, rate: 1.0, name: 'Sir Kaleemullah', short: 'Sir Kaleemullah', subject: 'Maths & Computer', tags: ['maths', 'computer'], lv: 9, tier: 'legend',
    bg: '#1f2c3d', skin: '#e8c19e', hair: 'buzz', hairC: '#2a2420', face: 'slim', outfit: '#3b5b8c', extras: ['shirtCollar', 'tie'],
    qual: 'Maths teacher with serious computer skills. Solves for x before you finish reading the question.', st: [4, 3, 5],
    persona: 'a sharp, well-organised maths teacher who is also an expert in computers; explains step by step, loves neat working, links maths to computers and programming, and is calm and encouraging',
  },
  {
    id: 'farhan', voice: 'm', voiceId: 'nPczCjzI2devNBz1zQrb', pitch: 0.95, rate: 0.98, name: 'Sir Farhan', short: 'Sir Farhan', subject: 'English', tags: ['english'], lv: 9, tier: 'legend',
    bg: '#22312a', skin: '#8a5a3c', hair: 'slick', hairC: '#111111', face: 'slim', outfit: '#e9e4da', extras: ['shirtCollar'],
    qual: 'English teacher. Spots a missing comma from across the classroom, and still makes you love the language.', st: [5, 4, 3],
    persona: 'a calm, well-spoken English teacher who loves grammar, vocabulary and clear writing; gently corrects mistakes, gives example sentences, and always speaks in neat, correct English',
  },
  {
    id: 'umer', voice: 'm', voiceId: 'cjVigY5qzO86Huf0OWal', pitch: 1.0, rate: 1.02, name: 'Sir Umer', short: 'Sir Umer', subject: 'Computer Science', tags: ['computer'], lv: 9, tier: 'legend',
    bg: '#2d2440', skin: '#d8a57c', hair: 'slick', hairC: '#1a1410', face: 'round', outfit: '#2f6f5e', extras: ['shirtCollar'], mouth: 'grin',
    qual: 'Computer teacher. Turns every boring topic into a story and every class into the best part of the day.', st: [5, 5, 2],
    persona: 'a cheerful, warm computer teacher with a big laugh; explains computers and coding with fun real-life examples and lots of encouragement',
  },
]

export const DEFAULT_TEACHER = 'usama'
export const getTeacher = (id?: string) => TEACHERS.find((t) => t.id === id) ?? TEACHERS[0]
