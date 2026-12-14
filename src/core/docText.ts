/**
 * Lê o texto de documentos do pastor (Word .docx, PDF, texto, PowerPoint) para o Criador de slides.
 * Tudo no navegador. Títulos viram "# ", listas viram "- ".
 */
import { unzipSync, strFromU8 } from 'fflate'
import { deckFromPptx, deckFromPdf } from './deck'

/** O que abre o Criador de slides (arquivos e, quando vem de um envio, o culto e o tipo) */
export interface DocsSeed {
  files: File[]
  date?: string
  kind?: 'pregacao' | 'aviso' | 'outro'
  title?: string
  envioIds?: string[] // envios de origem (marcados como usados ao agendar)
}

export const DOC_EXT = /\.(docx|doc|odt|txt|md|rtf|pdf|pptx|ppsx)$/i
/** Arquivos que são texto (esboço, artigo) e não slides prontos */
export const isTextDoc = (name?: string | null) => !!name && /\.(docx|doc|odt|txt|md|rtf)$/i.test(name)

const ent = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&amp;/g, '&')

function wordXml(xml: string, opts: { p: string; t: string; style: RegExp; list: RegExp }) {
  const out: string[] = []
  const paras = xml.match(new RegExp(`<${opts.p}[ >][\\s\\S]*?</${opts.p}>`, 'g')) ?? []
  for (const p of paras) {
    let text = ''
    const re = new RegExp(`<${opts.t}(?: [^>]*)?>([^<]*)</${opts.t}>|<w:tab/>|<w:br/>|<text:tab/>|<text:line-break/>`, 'g')
    let m: RegExpExecArray | null
    while ((m = re.exec(p))) text += m[1] !== undefined ? m[1] : m[0].includes('tab') ? ' ' : '\n'
    text = ent(text).replace(/[ \t]+/g, ' ').trim()
    if (!text) continue
    const st = p.match(opts.style)?.[1] ?? ''
    if (/heading|t[ií]tulo|title|ttulo/i.test(st)) {
      const lvl = Math.min(3, parseInt(st.replace(/\D/g, '') || '1') || 1)
      out.push('#'.repeat(lvl) + ' ' + text)
    } else if (opts.list.test(p)) out.push('- ' + text)
    else out.push(text)
  }
  return out.join('\n')
}

async function docxText(buf: ArrayBuffer) {
  const z = unzipSync(new Uint8Array(buf))
  const doc = z['word/document.xml']
  if (!doc) throw new Error('não parece um arquivo do Word')
  return wordXml(strFromU8(doc), { p: 'w:p', t: 'w:t', style: /<w:pStyle w:val="([^"]+)"/, list: /<w:numPr>/ })
}

async function odtText(buf: ArrayBuffer) {
  const z = unzipSync(new Uint8Array(buf))
  const doc = z['content.xml']
  if (!doc) throw new Error('arquivo .odt inválido')
  const xml = strFromU8(doc)
  const out: string[] = []
  for (const m of xml.matchAll(/<text:(p|h)\b[^>]*>([\s\S]*?)<\/text:\1>/g)) {
    const t = ent(m[2].replace(/<text:(tab|s)\/>/g, ' ').replace(/<text:line-break\/>/g, '\n').replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim()
    if (t) out.push((m[1] === 'h' ? '# ' : '') + t)
  }
  return out.join('\n')
}

function rtfText(s: string) {
  return s
    .replace(/\\par[d]?/g, '\n')
    .replace(/\{\\\*[^}]*\}/g, '')
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Texto do arquivo, ou erro com mensagem amigável. */
export async function extractDocText(file: File): Promise<string> {
  const n = file.name.toLowerCase()
  if (/\.docx$/.test(n)) return docxText(await file.arrayBuffer())
  if (/\.odt$/.test(n)) return odtText(await file.arrayBuffer())
  if (/\.doc$/.test(n)) throw new Error('arquivo .doc antigo — abra no Word e salve como .docx')
  if (/\.(txt|md)$/.test(n)) return (await file.text()).trim()
  if (/\.rtf$/.test(n)) return rtfText(await file.text())
  if (/\.(pptx|ppsx)$/.test(n)) {
    const slides = deckFromPptx(await file.arrayBuffer())
    return slides.map((s, i) => `# Slide ${i + 1}${s.title ? ': ' + s.title : ''}\n${s.body}`).join('\n\n')
  }
  if (/\.pdf$/.test(n) || file.type === 'application/pdf') {
    const { pdfjs } = await import('../render/Slides')
    const lib = await pdfjs()
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
    const pages = await deckFromPdf(doc)
    return pages.map((p) => [p.title && '# ' + p.title, p.body].filter(Boolean).join('\n')).join('\n\n')
  }
  throw new Error('tipo de arquivo não suportado (use Word .docx, PDF ou texto)')
}

/** PDF em pé (A4, artigo) em vez de deitado (slide)? */
export async function pdfIsPortrait(file: File): Promise<boolean> {
  try {
    const { pdfjs } = await import('../render/Slides')
    const lib = await pdfjs()
    const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
    const vp = (await doc.getPage(1)).getViewport({ scale: 1 })
    return vp.height > vp.width * 1.05
  } catch {
    return false
  }
}
