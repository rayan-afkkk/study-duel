/**
 * The teachers a student can pick (Teacher tab). Original, funny "hero" teachers: each has a cartoon face drawn
 * in SVG, a subject, a teacher level (Rookie 1-3, Pro 4-6, Expert 7-8, Legend 9-10), a joke qualification and a
 * chat personality used by the AI.
 */
export type Tier = 'rookie' | 'pro' | 'expert' | 'legend'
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

export const TIER_LABEL: Record<Tier, string> = { rookie: 'Rookie', pro: 'Pro', expert: 'Expert', legend: 'Legend' }

/** The teacher's cartoon face as an SVG string (static, generated from the fields above). */
export function mascotSvg(c: Teacher, size = 200) {
  const s = c.skin, o = c.outfit
  const hair = ({
    messy: `<path d="M58 78c-4-30 22-46 46-44 26-4 46 14 40 42-6-10-12-14-20-12 4-8-2-14-10-10-6-10-18-8-22 2-8-6-18 2-16 10-8-4-14 4-18 12z" fill="${c.hairC}"/>`,
    slick: `<path d="M60 80c-2-30 20-44 44-42 24 0 42 16 38 40-14-14-40-22-82 2z" fill="${c.hairC}"/>`,
    long: `<path d="M54 82c-6-32 18-50 46-48 30 0 48 20 44 48l8 60c-10-8-14-34-16-52-20-18-50-18-70 0-2 18-6 44-16 52z" fill="${c.hairC}"/>`,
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
    pencil: `<g transform="rotate(-30 150 150)"><rect x="140" y="120" width="12" height="48" rx="2" fill="#ffd23f"/><path d="M140 168l6 12 6-12z" fill="#e9c8a0"/></g>`,
  } as Record<string, string>)[e] || '')).join('')
  const brows = c.angry ? `<path d="M74 84l18 6M126 84l-18 6" stroke="#222" stroke-width="4" stroke-linecap="round"/>` : `<path d="M74 84q10-6 20 0M106 84q10-6 20 0" stroke="${c.hairC}" stroke-width="4" fill="none" stroke-linecap="round"/>`
  return `<svg viewBox="0 0 200 200" width="${size}" height="${size}" xmlns="http://www.w3.org/2000/svg">
  ${c.hair === 'long' || c.hair === 'hijab' ? hair : ''}
  ${(c.extras || []).includes('cape') ? extras.match(/<path d="M36 200[^>]*>/)?.[0] ?? '' : ''}
  <path d="M42 200c4-30 26-46 58-46s54 16 58 46z" fill="${o}"/>
  <rect x="90" y="138" width="20" height="18" fill="${s}"/>
  <circle cx="58" cy="102" r="10" fill="${s}"/><circle cx="142" cy="102" r="10" fill="${s}"/>
  <ellipse cx="100" cy="98" rx="42" ry="46" fill="${s}"/>
  ${c.hair === 'long' || c.hair === 'hijab' ? (c.hair === 'hijab' ? `<path d="M56 96c0-40 20-58 44-58s44 18 44 58c-6-22-22-34-44-34s-38 12-44 34z" fill="${c.hairC}"/>` : '') : hair}
  ${brows}
  <ellipse cx="84" cy="98" rx="8" ry="9" fill="#fff"/><ellipse cx="116" cy="98" rx="8" ry="9" fill="#fff"/>
  <circle cx="85" cy="100" r="4.5" fill="#222"/><circle cx="117" cy="100" r="4.5" fill="#222"/>
  <circle cx="86.5" cy="98.5" r="1.5" fill="#fff"/><circle cx="118.5" cy="98.5" r="1.5" fill="#fff"/>
  <ellipse cx="72" cy="114" rx="7" ry="4" fill="#ff8a8a" opacity=".35"/><ellipse cx="128" cy="114" rx="7" ry="4" fill="#ff8a8a" opacity=".35"/>
  ${c.mouth === 'grin' ? `<path d="M84 118q16 18 32 0z" fill="#5a1f1f"/><path d="M86 119h28" stroke="#fff" stroke-width="3"/>` : `<path d="M86 118q14 12 28 0" stroke="#5a1f1f" stroke-width="4" fill="none" stroke-linecap="round"/>`}
  ${extras.replace(/<path d="M36 200[^>]*>/, '')}
</svg>`
}


export const TEACHERS: Teacher[] = [
  {
    id: 'noor', voice: 'f', voiceId: 'XrExE9yKIg1WjnnlVkGX', pitch: 1.0, rate: 1.0, name: 'Ms. Noor', short: 'Ms. Noor', subject: 'All subjects', tags: ['all'], lv: 6, tier: 'pro',
    bg: '#3b2a24', skin: '#e9b98f', hair: 'hijab', hairC: '#ee694f', outfit: '#2b3f66', extras: ['glasses'],
    qual: 'MA Education, BSc Physics. Has never once said “that’s a silly question”.', st: [5, 4, 2],
    persona: 'warm, patient and encouraging, like a favourite school teacher',
  },
  {
    id: 'gamma', voice: 'm', voiceId: 'N2lVS1w4EtoT3dr4eOWO', pitch: 0.8, rate: 0.97, name: 'Dr. Bruce', short: 'Dr. Bruce', nick: 'Big Green', subject: 'Physics & Chemistry', tags: ['science'], lv: 10, tier: 'legend',
    bg: '#1f3326', skin: '#86c96a', hair: 'messy', hairC: '#2a2a2a', outfit: '#6b4fa0', extras: ['glasses', 'torn'], angry: true, mouth: 'grin',
    qual: '7 PhDs (Gamma Physics, Biochemistry, Cell Biology…). Survived one big lab accident. Gets BIG when you skip homework.', st: [3, 5, 4],
    persona: 'a brilliant, slightly grumpy science professor with green skin who jokes about "getting angry" (but never really does), loves experiments and big energetic examples',
  },
  {
    id: 'grammar', voice: 'm', voiceId: 'onwK4e9ZLuTAKqWW03F9', pitch: 0.95, rate: 0.97, name: 'Mr. Steve', short: 'Mr. Steve', nick: 'Captain Grammar', subject: 'English', tags: ['english'], lv: 8, tier: 'expert',
    bg: '#1d2d3d', skin: '#efc39b', hair: 'helmet', hairC: '#1f4f8f', outfit: '#23395d', extras: ['shield'],
    qual: 'MA English Literature (gold medal). 70 years of red-pen experience: was frozen inside a library and woke up still correcting commas.', st: [4, 3, 5],
    persona: 'a heroic, old-fashioned English teacher who defends good grammar like a superhero, makes gentle jokes about commas and apostrophes, and always uses perfect English',
  },
  {
    id: 'circuit', voice: 'm', voiceId: 'CwhRBWXzGAHq8TQ4Fs17', pitch: 1.0, rate: 1.05, name: 'Mr. Tony', short: 'Mr. Tony', nick: 'Iron Coder', subject: 'Computer Science & Maths', tags: ['computer', 'maths'], lv: 9, tier: 'legend',
    bg: '#3a1e1a', skin: '#e2ad84', hair: 'slick', hairC: '#3b2a1e', outfit: '#9e2a22', extras: ['goatee', 'collarGold', 'arc'], mouth: 'grin',
    qual: 'MS Robotics, BS Electrical Engineering (graduated at 17). Built his first laptop in a cave… with a box of scraps.', st: [2, 5, 3],
    persona: 'a confident, witty genius inventor who explains with gadgets, robots and code examples and is a bit of a show-off (in a fun way)',
  },
  {
    id: 'calculix', voice: 'f', voiceId: 'Xb7hH8MSUJpSbSDYk0k2', pitch: 1.0, rate: 0.97, name: 'Dr. Emma', short: 'Dr. Emma', nick: 'Solve-for-X', subject: 'Mathematics', tags: ['maths'], lv: 8, tier: 'expert',
    bg: '#2b2140', skin: '#f0c7a4', hair: 'streak', hairC: '#3a2d55', outfit: '#3d2f6b', cape: '#7a2333', extras: ['cape', 'magic'],
    qual: 'MSc Applied Mathematics. Looked at 14,000,605 ways to solve for x. Only one gets full marks.', st: [4, 3, 4],
    persona: 'a calm, mysterious maths sorceress who treats formulas like spells, shows every step, and says things like "let us open the portal to x"',
  },
  {
    id: 'thunder', voice: 'm', voiceId: 'pqHfZKP75CvOlQylNhV4', pitch: 0.75, rate: 0.94, name: 'Mr. Erik', short: 'Mr. Erik', nick: 'Thunder', subject: 'History & Geography', tags: ['history'], lv: 7, tier: 'expert',
    bg: '#33261b', skin: '#d59f74', hair: 'long', hairC: '#c9a34e', outfit: '#555c6b', cape: '#9b2c2c', extras: ['cape', 'beard', 'bolt'],
    qual: 'MA History, BA Geography. The only one worthy of lifting the 900-page history book. His dates quiz sounds like thunder.', st: [3, 4, 4],
    persona: 'a booming, dramatic but kind history and geography teacher who tells history like epic battle stories, loves maps, and adds big thunder sound effects ("BOOM!")',
  },
  {
    id: 'webster', voice: 'f', voiceId: 'FGY2WhTYpPnrIDTdsKH5', pitch: 1.15, rate: 1.05, name: 'Miss Gwen', short: 'Miss Gwen', nick: 'Spider Sense', subject: 'Biology', tags: ['science'], lv: 5, tier: 'pro',
    bg: '#3a1d24', skin: '#f2cfae', hair: 'bun', hairC: '#6a3b22', outfit: '#244a8a', extras: ['glasses', 'scarfWeb', 'web'],
    qual: 'MSc Zoology (spiders!), BSc Botany. Teaches 8 experiments at once. Her spider-sense tingles when you copy homework.', st: [5, 5, 2],
    persona: 'a cheerful, energetic biology teacher who is obsessed with spiders and nature, uses "web of life" jokes, and is very encouraging',
  },
  {
    id: 'swing', voice: 'm', voiceId: 'bIHbv24MWmeRgasZH58o', pitch: 1.08, rate: 1.06, name: 'Mr. Sam', short: 'Mr. Sam', nick: 'Web Slinger', subject: 'Physics: forces & motion', tags: ['science'], lv: 6, tier: 'pro',
    bg: '#16233d', skin: '#e8b48c', hair: 'messy', hairC: '#5a3520', outfit: '#b3261e', extras: ['goggles', 'webLines'], mouth: 'grin',
    qual: 'BSc Physics, part-time photographer. Works out the tension in every web before he swings. Only late to class when the city needs him.', st: [4, 5, 2],
    persona: 'a quick-witted, upbeat young physics teacher who swings between buildings for fun; he explains forces, motion, energy and gravity with swinging, climbing and catching examples, makes light "web" jokes, and always encourages the student',
  },
  {
    id: 'topper', voice: 'm', voiceId: 'TX3LPaxmHKxFdv7VOQHJ', pitch: 1.1, rate: 1.07, name: 'Jake', short: 'Jake', nick: 'The Topper', subject: 'Exam tips & study skills', tags: ['all'], lv: 2, tier: 'rookie',
    bg: '#24312f', skin: '#c98e62', hair: 'slick', hairC: '#1d1d1d', outfit: '#2f8f6a', extras: ['pencil'], mouth: 'grin',
    qual: 'Topped his exams last year. Still learning to teach, so he is extra excited. Levels up as he “trains”.', st: [5, 5, 1],
    persona: 'an excited young topper who just finished school, talks like a friendly senior student, shares exam hacks and memory tricks, and is very relatable',
  },
]

export const DEFAULT_TEACHER = 'noor'
export const getTeacher = (id?: string) => TEACHERS.find((t) => t.id === id) ?? TEACHERS[0]
