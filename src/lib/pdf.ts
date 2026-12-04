/** pdf.js helpers — text extraction per page and page rendering for the citation viewer. */
import * as pdfjs from 'pdfjs-dist'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl

export type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>

export async function openPdf(data: Blob | ArrayBuffer): Promise<PdfDoc> {
  const buf = data instanceof Blob ? await data.arrayBuffer() : data
  return pdfjs.getDocument({ data: new Uint8Array(buf) }).promise
}

export async function extractPdfText(file: Blob, onProgress?: (p: number) => void) {
  let pdf: PdfDoc
  try {
    pdf = await openPdf(file)
  } catch (e) {
    const name = (e as Error).name
    if (name === 'PasswordException') throw new Error('This PDF is password-protected. Remove the password (or take photos of the pages) and try again.')
    throw new Error("This file doesn't look like a valid PDF. Try downloading it again, or upload photos of the pages instead.")
  }
  const pages: { page: number; text: string }[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    let text = ''
    let lastY: number | undefined
    for (const item of content.items as { str?: string; transform?: number[]; hasEOL?: boolean }[]) {
      if (typeof item.str !== 'string') continue
      const y = item.transform?.[5]
      if (lastY !== undefined && y !== undefined && Math.abs(y - lastY) > 4) text += '\n'
      text += item.str + (item.hasEOL ? '\n' : ' ')
      lastY = y
    }
    pages.push({ page: i, text: text.replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim() })
    page.cleanup()
    onProgress?.(i / pdf.numPages)
  }
  const numPages = pdf.numPages
  void pdf.loadingTask.destroy()
  return { pages, numPages }
}

/** Render one PDF page to a JPEG (used to read scanned PDFs with AI). */
export async function renderPdfPageToJpeg(pdf: PdfDoc, pageNum: number, width = 1400): Promise<Blob> {
  const page = await pdf.getPage(pageNum)
  const base = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({ scale: width / base.width })
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(viewport.width)
  canvas.height = Math.round(viewport.height)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  await page.render({ canvas, viewport }).promise
  page.cleanup()
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not render the page'))), 'image/jpeg', 0.85))
}

export async function renderPdfPage(pdf: PdfDoc, pageNum: number, canvas: HTMLCanvasElement, width: number) {
  const page = await pdf.getPage(pageNum)
  const base = page.getViewport({ scale: 1 })
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const viewport = page.getViewport({ scale: (width / base.width) * dpr })
  canvas.width = viewport.width
  canvas.height = viewport.height
  canvas.style.width = `${viewport.width / dpr}px`
  canvas.style.height = `${viewport.height / dpr}px`
  await page.render({ canvas, viewport }).promise
}
