/**
 * Recriador de slides: lê o conteúdo de um PowerPoint ou PDF (títulos, textos, versículos, imagens)
 * e monta uma apresentação nova no estilo escolhido (fundo escuro, destaques). Roda 100% no navegador.
 */
import { unzipSync, strFromU8 } from 'fflate'
import type { Visual } from './types'

export type SlideLayout = 'capa' | 'secao' | 'topicos' | 'versiculo' | 'frase' | 'imagem' | 'texto'

export interface DeckSlide {
  layout?: SlideLayout // ausente = apresentações antigas (decide pelo conteúdo)
  kicker?: string // rótulo pequeno acima do título ("PONTO 1", "LEITURA")
  title: string
  highlight?: string // palavra do título destacada na cor de destaque
  subtitle?: string
  items?: string[] // tópicos
  verseText?: string
  verseRef?: string
  body: string // texto livre (linhas separadas por \n)
  image?: string // dataURL
  imagePrompt?: string // IA: descrição para gerar a imagem deste slide
}

export interface DeckStyle {
  id: string
  name: string
  bg: Visual
  dim: number // 0..1 escurecer o fundo
  font: string
  titleFont: string
  titleColor: string
  textColor: string
  accent: string
  align: 'left' | 'center'
  upperTitle: boolean
}

export interface Deck {
  v: 1
  name: string
  style: DeckStyle
  slides: DeckSlide[]
}

const shader = (shaderName: 'aurora' | 'plasma' | 'colunas' | 'gradiente', a: string, b: string, c: string, speed = 0.35): Visual => ({
  type: 'shader',
  shader: shaderName,
  params: { colorA: a, colorB: b, colorC: c, speed, intensity: 1, scale: 1, warp: 0, grain: 0, glow: 0, contrast: 1, vignette: 0.4, dark: 0, tint: '#ffffff', tintAmt: 0 },
})

/** Galeria de estilos: todos com fundo escuro (o telão é forte, fundo branco cansa a vista). */
export const DECK_STYLES: DeckStyle[] = [
  { id: 'noite', name: 'Noite', bg: { type: 'gradient', colors: ['#060a18', '#17213f'], angle: 160 }, dim: 0, font: 'Inter', titleFont: 'Montserrat', titleColor: '#ffffff', textColor: '#d9deea', accent: '#f5c542', align: 'left', upperTitle: false },
  { id: 'vinho', name: 'Vinho', bg: { type: 'gradient', colors: ['#12040a', '#3a0c22'], angle: 150 }, dim: 0, font: 'Lora', titleFont: 'Playfair Display', titleColor: '#fff4e6', textColor: '#f0dccb', accent: '#ffcf8a', align: 'center', upperTitle: false },
  { id: 'grafite', name: 'Grafite', bg: { type: 'color', color: '#0f1012' }, dim: 0, font: 'Inter', titleFont: 'Inter', titleColor: '#ffffff', textColor: '#c9c9cf', accent: '#d4ff3f', align: 'left', upperTitle: false },
  { id: 'oceano', name: 'Oceano', bg: { type: 'gradient', colors: ['#020d18', '#0a3550'], angle: 165 }, dim: 0, font: 'Poppins', titleFont: 'Poppins', titleColor: '#ffffff', textColor: '#cfe6f2', accent: '#6ee7ff', align: 'left', upperTitle: false },
  { id: 'impacto', name: 'Impacto', bg: { type: 'color', color: '#09090b' }, dim: 0, font: 'Montserrat', titleFont: 'Bebas Neue', titleColor: '#ffffff', textColor: '#d4d4d8', accent: '#ff5a3c', align: 'center', upperTitle: true },
  { id: 'aurora', name: 'Aurora', bg: shader('aurora', '#030a10', '#0f5c4a', '#3b2bff'), dim: 0.35, font: 'Inter', titleFont: 'Montserrat', titleColor: '#ffffff', textColor: '#e2f3ee', accent: '#19e3b1', align: 'center', upperTitle: false },
  { id: 'plasma', name: 'Plasma', bg: shader('plasma', '#0a0218', '#4a1170', '#a23a12', 0.25), dim: 0.45, font: 'Poppins', titleFont: 'Poppins', titleColor: '#ffffff', textColor: '#efe3f7', accent: '#ffb347', align: 'center', upperTitle: false },
  { id: 'colunas', name: 'Vidro', bg: shader('colunas', '#05030a', '#3a1030', '#6b3a1a', 0.25), dim: 0.4, font: 'Inter', titleFont: 'Montserrat', titleColor: '#ffffff', textColor: '#eadfe6', accent: '#ffcf8a', align: 'left', upperTitle: false },
]

// ---------- destaques ----------
/** Referência bíblica: "Mateus 17:20", "Jo 3.16", "1 Coríntios 13:4-7" */
export const BIBLE_REF = /((?:[1-3]\s?)?[A-ZÁÉÍÓÚÂÊÔ][a-záéíóúâêôãõç]{1,14}\.?\s\d{1,3}[:.]\d{1,3}(?:\s?[-–]\s?\d{1,3})?)/g
export const hasBibleRef = (t: string) => new RegExp(BIBLE_REF.source).test(t)
export const isBullet = (l: string) => /^\s*([•●▪■◦\-–*·]|\d{1,2}[.)])\s+/.test(l)
export const stripBullet = (l: string) => l.replace(/^\s*([•●▪■◦\-–*·]|\d{1,2}[.)])\s+/, '')
export const isQuote = (l: string) => /^\s*["“”'‘]/.test(l)

const clean = (s: string) =>
  s.replace(/\u000b/g, '\n').replace(/[ \t ]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim()

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&amp;/g, '&')

// ---------- PowerPoint ----------
function relsOf(files: Record<string, Uint8Array>, path: string): Record<string, string> {
  const dir = path.slice(0, path.lastIndexOf('/'))
  const name = path.slice(path.lastIndexOf('/') + 1)
  const rel = files[`${dir}/_rels/${name}.rels`]
  const out: Record<string, string> = {}
  if (!rel) return out
  for (const m of strFromU8(rel).matchAll(/<Relationship\b[^>]*>/g)) {
    const id = m[0].match(/Id="([^"]+)"/)?.[1]
    const target = m[0].match(/Target="([^"]+)"/)?.[1]
    if (!id || !target) continue
    out[id] = target.startsWith('/') ? target.slice(1) : resolvePath(dir, target)
  }
  return out
}

function resolvePath(dir: string, rel: string) {
  const parts = dir.split('/').filter(Boolean)
  for (const p of rel.split('/')) {
    if (p === '..') parts.pop()
    else if (p !== '.') parts.push(p)
  }
  return parts.join('/')
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', svg: 'image/svg+xml' }

function toDataUrl(data: Uint8Array, mime: string) {
  let bin = ''
  const step = 0x8000
  for (let i = 0; i < data.length; i += step) bin += String.fromCharCode(...data.subarray(i, i + step))
  return `data:${mime};base64,${btoa(bin)}`
}

interface ShapeText { ph: string | null; paras: { text: string; lvl: number; size: number }[] }

function shapesOf(xml: string): ShapeText[] {
  const out: ShapeText[] = []
  for (const m of xml.matchAll(/<p:sp\b[\s\S]*?<\/p:sp>/g)) {
    const sp = m[0]
    const phTag = sp.match(/<p:ph\b[^>]*>/)?.[0]
    const phType = phTag ? phTag.match(/type="([^"]+)"/)?.[1] ?? 'body' : null
    if (phType && ['sldNum', 'dt', 'ftr', 'hdr'].includes(phType)) continue
    const paras: ShapeText['paras'] = []
    for (const p of sp.matchAll(/<a:p\b[\s\S]*?<\/a:p>/g)) {
      const px = p[0]
      const text = [...px.matchAll(/<a:t>([\s\S]*?)<\/a:t>|<a:br\/>/g)].map((t) => (t[0] === '<a:br/>' ? '\n' : decodeXml(t[1]))).join('')
      if (!text.trim()) continue
      const lvl = +(px.match(/<a:pPr\b[^>]*lvl="(\d)"/)?.[1] ?? 0)
      const size = Math.max(0, ...[...px.matchAll(/<a:rPr\b[^>]*sz="(\d+)"/g)].map((s) => +s[1]))
      paras.push({ text: text.trim(), lvl, size })
    }
    if (paras.length) out.push({ ph: phType, paras })
  }
  return out
}

export function deckFromPptx(buf: ArrayBuffer): DeckSlide[] {
  const files = unzipSync(new Uint8Array(buf))
  const presPath = 'ppt/presentation.xml'
  const pres = files[presPath] ? strFromU8(files[presPath]) : ''
  const presRels = relsOf(files, presPath)
  let slidePaths = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => presRels[m[1]]).filter(Boolean)
  if (!slidePaths.length)
    slidePaths = Object.keys(files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
      .sort((a, b) => +a.match(/\d+/)![0] - +b.match(/\d+/)![0])

  const slides: DeckSlide[] = []
  for (const path of slidePaths) {
    const raw = files[path]
    if (!raw) continue
    const xml = strFromU8(raw)
    if (/<p:sld\b[^>]*show="0"/.test(xml)) continue // slide oculto
    const shapes = shapesOf(xml)
    // título: placeholder de título, senão o texto com a maior fonte
    let ti = shapes.findIndex((s) => s.ph === 'title' || s.ph === 'ctrTitle')
    if (ti < 0 && shapes.length) {
      let best = -1
      let bestSize = 0
      shapes.forEach((s, i) => {
        const sz = Math.max(...s.paras.map((p) => p.size))
        const len = s.paras.reduce((n, p) => n + p.text.length, 0)
        if (sz > bestSize && len < 90) {
          best = i
          bestSize = sz
        }
      })
      ti = best >= 0 && shapes.length > 1 ? best : -1
    }
    const title = ti >= 0 ? clean(shapes[ti].paras.map((p) => p.text).join(' ')) : ''
    const body = shapes
      .filter((_, i) => i !== ti)
      .flatMap((s) => {
        // caixa de tópicos do PowerPoint (placeholder de corpo com 2+ itens): vira lista com marcador
        const list = (s.ph === 'body' || s.ph === 'obj') && s.paras.length >= 2
        return s.paras.map((p) => (p.lvl > 0 ? '  '.repeat(p.lvl) : '') + (list && !isBullet(p.text) ? '- ' : '') + p.text)
      })
      .join('\n')

    // imagem principal do slide (a maior)
    let image: string | undefined
    const rels = relsOf(files, path)
    let biggest = 0
    for (const m of xml.matchAll(/<a:blip\b[^>]*r:embed="([^"]+)"/g)) {
      const target = rels[m[1]]
      const ext = target?.split('.').pop()?.toLowerCase() ?? ''
      const data = target ? files[target] : undefined
      if (!data || !MIME[ext] || data.length < 12000 || data.length <= biggest) continue
      biggest = data.length
      image = toDataUrl(data, MIME[ext])
    }
    if (!title && !body.trim() && !image) continue
    slides.push({ title, body: clean(body), image })
  }
  return slides
}

// ---------- PDF ----------
export async function deckFromPdf(doc: any): Promise<DeckSlide[]> {
  const slides: DeckSlide[] = []
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n)
    const tc = await page.getTextContent()
    const lines: { y: number; x: number; size: number; text: string }[] = []
    for (const it of tc.items as any[]) {
      if (!it.str?.trim()) continue
      const size = Math.hypot(it.transform[2], it.transform[3]) || it.height || 10
      const y = it.transform[5]
      const x = it.transform[4]
      const line = lines.find((l) => Math.abs(l.y - y) < size * 0.5)
      if (line) {
        line.text += (x > line.x && !/\s$/.test(line.text) ? ' ' : '') + it.str
        line.size = Math.max(line.size, size)
      } else lines.push({ y, x, size, text: it.str })
    }
    lines.sort((a, b) => b.y - a.y)
    const useful = lines.filter((l) => !/^\s*\d{1,3}\s*$/.test(l.text))
    if (!useful.length) continue
    const sizes = useful.map((l) => l.size).sort((a, b) => a - b)
    const median = sizes[Math.floor(sizes.length / 2)]
    const max = sizes[sizes.length - 1]
    let titleLines: typeof useful = []
    if (useful.length === 1 || max > median * 1.2) titleLines = useful.filter((l) => l.size >= max * 0.92).slice(0, 3)
    const title = clean(titleLines.map((l) => l.text).join(' '))
    const body = clean(useful.filter((l) => !titleLines.includes(l)).map((l) => l.text).join('\n'))
    slides.push({ title, body })
  }
  return slides
}

export const newDeck = (name: string, slides: DeckSlide[], style: DeckStyle = DECK_STYLES[0]): Deck => ({ v: 1, name, style: structuredClone(style), slides })

/** Miniatura simples para a lista de arquivos */
export function deckThumb(deck: Deck): string {
  const c = document.createElement('canvas')
  c.width = 320
  c.height = 180
  const g = c.getContext('2d')!
  const bg = deck.style.bg
  if (bg.type === 'gradient') {
    const gr = g.createLinearGradient(0, 0, 320, 180)
    gr.addColorStop(0, bg.colors[0])
    gr.addColorStop(1, bg.colors[1])
    g.fillStyle = gr
  } else if (bg.type === 'color') g.fillStyle = bg.color
  else if (bg.type === 'shader') {
    const gr = g.createLinearGradient(0, 0, 320, 180)
    gr.addColorStop(0, bg.params.colorA)
    gr.addColorStop(1, bg.params.colorB)
    g.fillStyle = gr
  } else g.fillStyle = '#0b0b0f'
  g.fillRect(0, 0, 320, 180)
  const first = deck.slides[0]
  g.fillStyle = deck.style.accent
  g.fillRect(24, 112, 40, 4)
  g.fillStyle = deck.style.titleColor
  g.font = `700 22px ${deck.style.titleFont}, Inter, sans-serif`
  const t = (first?.title || first?.body || deck.name).split('\n')[0].slice(0, 26)
  g.fillText(t, 24, 100)
  return c.toDataURL('image/jpeg', 0.75)
}


// ---------- organização sem IA (regras) ----------
const sentences = (t: string) =>
  // não corta em abreviações curtas ("Pr. João", "Dr. Silva")
  t.replace(/\s+/g, ' ').split(/(?<=[a-záéíóúâêôãõç]{3}[.!?;])\s+(?=[A-ZÁÉÍÓÚÂÊÔÃÕÇ"“])/).map((x) => x.trim()).filter(Boolean)

/** Organiza os slides extraídos em layouts (capa, tópicos, versículo…) usando regras simples. */
export function structureSlides(raw: DeckSlide[], firstIsCover = true): DeckSlide[] {
  const out: DeckSlide[] = []
  raw.forEach((r, idx) => {
    const lines = r.body.split('\n').map((l) => l.trim()).filter(Boolean)
    const plain = lines.map((l) => stripBullet(l))
    const joined = plain.join(' ')
    const refInText = joined.match(new RegExp(BIBLE_REF.source))?.[0] ?? ''
    const refInTitle = r.title.match(new RegExp(BIBLE_REF.source))?.[0] ?? ''
    const base: DeckSlide = { title: r.title, body: '', image: r.image }
    // versículo: texto entre aspas ou título que é uma referência
    const quoted = /^["“]/.test(joined) || (refInTitle && r.title.replace(refInTitle, '').trim().length < 4)
    if ((quoted || (refInText && joined.length > 80 && lines.length <= 3)) && joined.length > 20) {
      const ref = refInTitle || refInText
      const text = joined.replace(ref, '').replace(/^[\s(–-]+|[\s)–-]+$/g, '').replace(/^["“]|["”]$/g, '').trim()
      out.push({ ...base, layout: 'versiculo', title: refInTitle ? '' : r.title, verseText: text, verseRef: ref, image: undefined })
      return
    }
    if (!r.title && !lines.length) {
      if (r.image) out.push({ ...base, layout: 'imagem' })
      return
    }
    if (firstIsCover && idx === 0 && r.title && joined.length < 90) {
      out.push({ ...base, layout: 'capa', subtitle: plain.join(' · '), image: undefined })
      return
    }
    if (!lines.length) {
      const m = r.title.match(/^\s*(\d{1,2})[.)-]\s*(.+)$/)
      if (m) out.push({ ...base, layout: 'secao', kicker: `PONTO ${m[1]}`, title: m[2] })
      else out.push({ ...base, layout: r.image ? 'imagem' : 'frase' })
      return
    }
    // tópicos: listas viram itens; parágrafos viram frases curtas
    let items = lines.length >= 2 ? plain : joined.length > 120 ? sentences(joined) : [joined]
    if (items.length === 1 && items[0].length > 140) items = items[0].split(/[,;:]\s+/).filter((x) => x.length > 3)
    if (items.length >= 2 && items.length <= 7) {
      out.push({ ...base, layout: 'topicos', items })
      return
    }
    out.push({ ...base, layout: 'texto', subtitle: joined })
  })
  return out
}


/** Sem IA: transforma o texto de um esboço (Word/PDF) em slides — cada título abre um slide novo. */
export function docToSlides(text: string, title: string): DeckSlide[] {
  const raw: DeckSlide[] = [{ title, body: '' }]
  let cur: DeckSlide | null = null
  for (const line0 of text.split('\n')) {
    const line = line0.trim()
    if (!line) continue
    const h = line.match(/^#{1,3}\s+(.+)$/)
    const numbered = !h && line.length < 70 && /^\d{1,2}[.)]\s+\S/.test(line) && !/[.;:]$/.test(line)
    if (h || numbered) {
      cur = { title: (h ? h[1] : line).trim(), body: '' }
      raw.push(cur)
      continue
    }
    if (!cur || cur.body.split('\n').length >= 6) {
      cur = { title: cur && cur.body ? cur.title : '', body: '' }
      raw.push(cur)
    }
    cur.body += (cur.body ? '\n' : '') + line.replace(/^-\s+/, '• ')
  }
  // o documento começa com um título: ele vira a capa (no lugar do nome do arquivo)
  const first = text.split('\n').find((l) => l.trim())?.trim() ?? ''
  if (/^#{1,3}\s+/.test(first) && raw[1]) raw.splice(0, 2, { title: raw[1].title, body: raw[1].body })
  return structureSlides(raw.filter((r, i) => i === 0 || r.title || r.body))
}

// ---------- exportar ----------
/** Conteúdo dos slides em texto simples (para montar em outro modelo) */
export function deckToText(deck: Deck): string {
  const out: string[] = [deck.name.toUpperCase(), '='.repeat(Math.min(60, deck.name.length + 4)), '']
  deck.slides.forEach((s, i) => {
    out.push(`SLIDE ${i + 1}${s.layout ? ` (${s.layout})` : ''}`)
    if (s.kicker) out.push(s.kicker.toUpperCase())
    if (s.title) out.push(s.title)
    if (s.subtitle) out.push(s.subtitle)
    for (const it of s.items ?? []) out.push(`• ${it}`)
    if (s.verseText) out.push(`“${s.verseText}”${s.verseRef ? ` — ${s.verseRef}` : ''}`)
    if (s.body) out.push(s.body)
    if (s.image) out.push('[imagem]')
    out.push('')
  })
  return out.join('\r\n')
}
