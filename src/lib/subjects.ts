/**
 * Which school subject a chat message is about, so each teacher only teaches their own subject and the chat can
 * hand a question to the right teacher. A quick word check runs before the AI is asked (instant, and free); the
 * AI double-checks the messages this can't place (see the "subject" field of the chat task).
 */
import { TEACHERS, type Teacher } from './teachers'

export const SUBJECTS = ['computer', 'maths', 'english', 'physics', 'chemistry', 'biology', 'urdu', 'islamiat', 'pakstudies', 'history', 'geography'] as const
export type Subject = (typeof SUBJECTS)[number]

export const SUBJECT_LABEL: Record<Subject, string> = {
  computer: 'Computer Science',
  maths: 'Maths',
  english: 'English',
  physics: 'Physics',
  chemistry: 'Chemistry',
  biology: 'Biology',
  urdu: 'Urdu',
  islamiat: 'Islamiat',
  pakstudies: 'Pakistan Studies',
  history: 'History',
  geography: 'Geography',
}

/** Words and phrases that clearly belong to one subject (lower case; matched as whole words). */
const WORDS: Record<Subject, string[]> = {
  computer: ['computer', 'computers', 'ram', 'rom', 'cpu', 'processor', 'hardware', 'software', 'operating system', 'programming', 'program', 'programs', 'code', 'coding', 'python', 'java', 'javascript', 'c++', 'html', 'css', 'algorithm', 'algorithms', 'flowchart', 'binary', 'byte', 'bytes', 'internet', 'network', 'networking', 'database', 'spreadsheet', 'excel', 'ms word', 'keyboard', 'mouse', 'monitor', 'hard disk', 'storage device', 'input device', 'output device', 'logic gate', 'logic gates', 'boolean', 'pseudocode', 'loop', 'variable in programming', 'compiler', 'website', 'email', 'cyber', 'motherboard', 'usb', 'pixel'],
  maths: ['maths', 'math', 'mathematics', 'algebra', 'equation', 'equations', 'quadratic', 'solve for', 'fraction', 'fractions', 'decimal', 'percentage', 'geometry', 'triangle', 'angle', 'angles', 'perimeter', 'area of', 'volume of', 'trigonometry', 'sin', 'cos', 'tan', 'calculus', 'derivative', 'differentiate', 'integral', 'integrate', 'matrix', 'matrices', 'probability', 'statistics', 'median', 'mode of', 'polynomial', 'polynomials', 'theorem', 'pythagoras', 'logarithm', 'ratio', 'proportion', 'square root', 'lcm', 'hcf', 'factorise', 'factorize', 'simplify', 'set theory', 'sets', 'arithmetic', 'multiply', 'multiplication', 'division', 'integer', 'integers'],
  english: ['english', 'grammar', 'tense', 'tenses', 'noun', 'nouns', 'pronoun', 'verb', 'verbs', 'adjective', 'adverb', 'preposition', 'conjunction', 'punctuation', 'essay', 'essays', 'letter writing', 'application writing', 'paragraph', 'poem', 'poetry', 'stanza', 'comprehension', 'synonym', 'synonyms', 'antonym', 'antonyms', 'vocabulary', 'spelling', 'idiom', 'idioms', 'active voice', 'passive voice', 'direct speech', 'indirect speech', 'narration', 'precis', 'summary writing', 'shakespeare', 'novel', 'figure of speech', 'metaphor', 'simile'],
  physics: ['physics', 'force', 'forces', 'motion', 'newton', "newton's", 'velocity', 'acceleration', 'momentum', 'inertia', 'friction', 'gravity', 'gravitational', 'kinetic energy', 'potential energy', 'work done', 'pressure', 'wave', 'waves', 'sound waves', 'reflection', 'refraction', 'lens', 'mirror', 'electricity', 'electric current', 'voltage', 'resistance', 'ohm', 'magnet', 'magnetism', 'thermodynamics', 'kinematics', 'projectile', 'pendulum', 'speed of light', 'nuclear', 'radioactivity', 'half-life'],
  chemistry: ['chemistry', 'atom', 'atoms', 'molecule', 'molecules', 'element', 'elements', 'compound', 'compounds', 'periodic table', 'chemical', 'reaction', 'reactions', 'acid', 'acids', 'base', 'bases', 'salt', 'ph', 'chemical bond', 'covalent', 'ionic', 'valency', 'mole', 'moles', 'oxidation', 'reduction', 'hydrocarbon', 'organic chemistry', 'isotope', 'electrolysis', 'catalyst'],
  biology: ['biology', 'cell', 'cells', 'photosynthesis', 'respiration', 'heart', 'blood', 'dna', 'gene', 'genes', 'plant', 'plants', 'animal', 'animals', 'enzyme', 'enzymes', 'digestion', 'nervous system', 'kidney', 'bacteria', 'organism', 'ecosystem', 'evolution', 'chlorophyll', 'mitosis', 'meiosis', 'tissue', 'organ', 'hormone', 'skeleton'],
  urdu: ['urdu', 'اردو', 'ghazal', 'nazm', 'mazmoon', 'tashreeh', 'ghalib', 'mir taqi'],
  islamiat: ['islamiat', 'quran', 'hadith', 'prophet', 'namaz', 'salah', 'zakat', 'hajj', 'seerah', 'sunnah', 'roza'],
  pakstudies: ['pakistan studies', 'pak studies', 'pak study', 'two-nation theory', 'two nation theory', 'quaid', 'quaid-e-azam', 'allama iqbal', 'lahore resolution', 'pakistan movement', 'independence of pakistan'],
  history: ['history', 'mughal', 'mughals', 'british raj', 'world war', 'empire', 'ancient', 'civilization', 'revolution'],
  geography: ['geography', 'continent', 'continents', 'climate', 'river', 'rivers', 'mountain', 'mountains', 'latitude', 'longitude', 'map reading', 'population', 'desert', 'earthquake', 'volcano'],
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PATTERNS = Object.fromEntries(
  SUBJECTS.map((s) => [s, WORDS[s].map((w) => new RegExp(`(^|[^a-z0-9\\u0600-\\u06ff])${escape(w)}(?=$|[^a-z0-9\\u0600-\\u06ff])`, 'i'))]),
) as Record<Subject, RegExp[]>

/** The subject a message is clearly about, or null when it's unclear (a greeting, app help, or a tie). */
export function detectSubject(text: string): Subject | null {
  const t = ` ${text.toLowerCase()} `
  let best: Subject | null = null
  let bestScore = 0
  let tie = false
  for (const s of SUBJECTS) {
    const score = PATTERNS[s].reduce((n, re) => n + (re.test(t) ? 1 : 0), 0)
    if (score > bestScore) {
      best = s
      bestScore = score
      tie = false
    } else if (score > 0 && score === bestScore) tie = true
  }
  return bestScore > 0 && !tie ? best : null
}

/** Subjects a teacher teaches. */
export const subjectsOf = (t: Teacher): Subject[] => t.tags.filter((x): x is Subject => (SUBJECTS as readonly string[]).includes(x))
export const teaches = (t: Teacher, s: Subject) => subjectsOf(t).includes(s)

/** The teacher who takes a subject (the first in the list who teaches it; Sir Usama comes first for Computer). */
export const teacherFor = (s: Subject): Teacher | undefined => TEACHERS.find((t) => teaches(t, s))

/** "Computer Science and Maths" */
export const subjectList = (subjects: Subject[]) => {
  const names = subjects.map((s) => SUBJECT_LABEL[s])
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}

/** Everything the teachers in the app cover, e.g. "Computer Science, Maths and English". */
export const coveredSubjects = () => subjectList(SUBJECTS.filter((s) => teacherFor(s)))
