/** Upload pipeline: PDF / text / photos → per-page chunks with page numbers in IndexedDB. */
import { db, type Chunk, type StudyDoc } from './db'
import { AiError, callAi } from './aiClient'
import { imageToBase64, sleep, uid } from './utils'

const CHUNK_SIZE = 1800

export function chunkPage(docId: string, page: number, text: string, image?: Blob): Chunk[] {
  const clean = text.replace(/\r/g, '').trim()
  if (!clean) return [{ docId, page, text: '', image }]
  const out: Chunk[] = []
  const paras = clean.split(/\n{2,}/)
  let buf = ''
  for (const para of paras) {
    if ((buf + '\n\n' + para).length > CHUNK_SIZE && buf) {
      out.push({ docId, page, text: buf })
      buf = para
    } else buf = buf ? `${buf}\n\n${para}` : para
  }
  if (buf) out.push({ docId, page, text: buf })
  if (image && out[0]) out[0].image = image
  return out
}

/** Split plain text into pseudo-pages (~2500 chars, or form-feeds) so citations still work. */
function splitTextPages(text: string) {
  const byFF = text.split('\f')
  if (byFF.length > 1) return byFF
  const pages: string[] = []
  const paras = text.split(/\n{2,}/)
  let buf = ''
  for (const p of paras) {
    if ((buf + p).length > 2500 && buf) {
      pages.push(buf)
      buf = p
    } else buf = buf ? `${buf}\n\n${p}` : p
  }
  if (buf) pages.push(buf)
  return pages.length ? pages : [text]
}

export type Progress = (label: string, pct: number) => void

const nextColor = async () => (await db.documents.count()) % 5

/** Read one page image with AI, retrying busy/rate-limited moments so one hiccup doesn't lose the whole upload. */
export async function ocrImage(blob: Blob): Promise<{ text: string; blob: Blob }> {
  const img = await imageToBase64(blob)
  let last: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await callAi('ocr', { images: [{ mimeType: img.mimeType, data: img.data }] })
      return { text: res.data.text ?? '', blob: img.blob }
    } catch (e) {
      last = e
      if (e instanceof AiError && e.permanent) break
      await sleep(attempt === 0 ? 2000 : 5000)
    }
  }
  throw last instanceof Error ? last : new Error('Could not read this page.')
}

/** Run jobs a few at a time (pages are read in parallel, but without flooding the AI's rate limit). */
async function pool<T>(items: T[], limit: number, job: (item: T, index: number) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      await job(items[i], i)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
}
const OCR_PARALLEL = 3

/** Pages with (almost) no selectable text are scans — read them with AI instead. */
const MAX_OCR_PAGES = 30
async function ocrScannedPdf(file: File, pages: { page: number; text: string }[], onProgress?: Progress) {
  const { openPdf, renderPdfPageToJpeg } = await import('./pdf')
  const pdf = await openPdf(file)
  const todo = pages.filter((p) => p.text.length < 30).slice(0, MAX_OCR_PAGES)
  try {
    let done = 0
    onProgress?.(`Scanned PDF — reading ${todo.length} pages with AI…`, 0.1)
    // render pages one by one (pdf.js is single-threaded) but read them with AI in parallel
    const jpegs: Blob[] = []
    for (const p of todo) jpegs.push(await renderPdfPageToJpeg(pdf, p.page))
    await pool(todo, OCR_PARALLEL, async (p, i) => {
      p.text = (await ocrImage(jpegs[i])).text
      done++
      onProgress?.(`Scanned PDF — read ${done} of ${todo.length} pages with AI…`, 0.1 + (0.85 * done) / todo.length)
    })
  } finally {
    void pdf.loadingTask.destroy()
  }
  return todo.length
}

export async function ingestPdf(file: File, onProgress?: Progress) {
  const { extractPdfText } = await import('./pdf')
  onProgress?.('Reading PDF pages…', 0.05)
  const { pages, numPages } = await extractPdfText(file, (p) => onProgress?.('Extracting text…', 0.05 + p * 0.9))
  if (!numPages) throw new Error('This PDF has no pages.')
  const scanned = pages.filter((p) => p.text.length < 30).length
  if (scanned > 0 && scanned >= pages.length / 2) await ocrScannedPdf(file, pages, onProgress)
  const totalText = pages.reduce((n, p) => n + p.text.length, 0)
  if (totalText < 40) throw new Error("We couldn't find any readable text in this PDF. Try clearer photos of the pages instead.")
  const id = uid()
  const doc: StudyDoc = {
    id,
    title: file.name.replace(/\.pdf$/i, ''),
    kind: 'pdf',
    createdAt: Date.now(),
    pageCount: numPages,
    pdf: file,
    color: await nextColor(),
  }
  await db.transaction('rw', db.documents, db.chunks, async () => {
    await db.documents.add(doc)
    await db.chunks.bulkAdd(pages.flatMap((p) => chunkPage(id, p.page, p.text)))
  })
  onProgress?.('Done', 1)
  return doc
}

export async function ingestText(title: string, text: string) {
  const id = uid()
  const pages = splitTextPages(text)
  const doc: StudyDoc = { id, title, kind: 'text', createdAt: Date.now(), pageCount: pages.length, color: await nextColor() }
  await db.transaction('rw', db.documents, db.chunks, async () => {
    await db.documents.add(doc)
    await db.chunks.bulkAdd(pages.flatMap((t, i) => chunkPage(id, i + 1, t)))
  })
  return doc
}

/** Photos of book pages → Gemini vision OCR (one page per photo). */
export async function ingestImages(title: string, files: File[], onProgress?: Progress) {
  const id = uid()
  const read: { text: string; blob: Blob }[] = []
  let done = 0
  onProgress?.(`Reading ${files.length} ${files.length === 1 ? 'page' : 'pages'} with AI…`, 0.02)
  await pool(files, OCR_PARALLEL, async (file, i) => {
    try {
      read[i] = await ocrImage(file)
    } catch (e) {
      throw new Error(`Couldn't read page ${i + 1}: ${(e as Error).message}`)
    }
    done++
    onProgress?.(`Read ${done} of ${files.length} pages with AI…`, done / files.length)
  })
  const chunks: Chunk[] = read.flatMap((page, i) => chunkPage(id, i + 1, page.text, page.blob))
  const chars = read.reduce((n, p) => n + p.text.trim().length, 0)
  if (chars < 40) throw new Error("We couldn't read any text in these photos. Try again with clear, well-lit photos of the page.")
  const doc: StudyDoc = { id, title, kind: 'image', createdAt: Date.now(), pageCount: files.length, color: await nextColor() }
  await db.transaction('rw', db.documents, db.chunks, async () => {
    await db.documents.add(doc)
    await db.chunks.bulkAdd(chunks)
  })
  onProgress?.('Done', 1)
  return doc
}
