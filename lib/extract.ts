// Turn an uploaded file into plain text, in the browser.
// PDFs are parsed with pdf.js here so the Edge Function only ever receives text.

export const ACCEPTED = '.txt,.md,.markdown,.csv,.json,.pdf'

export async function extractText(file: File): Promise<string> {
  const name = file.name.toLowerCase()
  if (name.endsWith('.pdf') || file.type === 'application/pdf') return extractPdf(file)
  return file.text()
}

async function extractPdf(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist')
  pdfjs.GlobalWorkerOptions.workerSrc =
    `https://cdn.jsdelivr.net/npm/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`

  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i)
    const content = await page.getTextContent()
    let line = ''
    let text = ''
    for (const item of content.items) {
      if (!('str' in item)) continue
      line += item.str
      if (item.hasEOL) { text += line.trim() + '\n'; line = '' } else line += ' '
    }
    text += line.trim()
    pages.push(text.trim())
  }
  // A blank line between pages keeps the chunker from gluing pages together.
  return pages.join('\n\n')
}
