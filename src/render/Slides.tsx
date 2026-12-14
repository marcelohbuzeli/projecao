import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { getBlob } from '../core/db'
import type { Deck } from '../core/deck'
import { DeckSlideView } from './DeckView'

/**
 * Slides (PowerPoint .pptx ou PDF) desenhados direto no navegador, sem abrir o PowerPoint.
 * Cada janela (painel, telão, laterais, retorno) lê o arquivo do banco local e desenha o slide pedido.
 */
export type SlidesKind = 'pptx' | 'pdf' | 'deck'

export interface SlidesInfo {
  count: number
  aspect: number // largura / altura
}

const bufCache = new Map<string, Promise<ArrayBuffer | null>>()
function getBuf(id: string) {
  let p = bufCache.get(id)
  if (!p) {
    p = getBlob(id).then((b) => (b ? b.arrayBuffer() : null))
    bufCache.set(id, p)
    p.then((b) => !b && bufCache.delete(id))
  }
  return p
}

// ---------- apresentação recriada (JSON) ----------
const deckCache = new Map<string, Promise<Deck | null>>()
export function getDeck(id: string) {
  let p = deckCache.get(id)
  if (!p) {
    p = getBuf(id).then((b) => (b ? (JSON.parse(new TextDecoder().decode(b)) as Deck) : null)).catch(() => null)
    deckCache.set(id, p)
    p.then((d) => !d && deckCache.delete(id))
  }
  return p
}

// ---------- PDF ----------
let pdfjsP: Promise<any> | null = null
export function pdfjs() {
  if (!pdfjsP)
    pdfjsP = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, w]) => {
      lib.GlobalWorkerOptions.workerSrc = w.default
      return lib
    })
  return pdfjsP
}
const pdfCache = new Map<string, Promise<any>>()
function getPdf(id: string) {
  let p = pdfCache.get(id)
  if (!p) {
    p = Promise.all([pdfjs(), getBuf(id)]).then(([lib, buf]) => {
      if (!buf) throw new Error('arquivo não encontrado')
      return lib.getDocument({ data: new Uint8Array(buf.slice(0)) }).promise
    })
    pdfCache.set(id, p)
    p.catch(() => pdfCache.delete(id))
  }
  return p
}

// ---------- PowerPoint ----------
let pptxLibP: Promise<typeof import('pptx-preview')> | null = null
const pptxLib = () => (pptxLibP ??= import('pptx-preview'))

const infoCache = new Map<string, Promise<SlidesInfo | null>>()

export function getSlidesInfo(id: string, kind: SlidesKind): Promise<SlidesInfo | null> {
  const k = kind + ':' + id
  let p = infoCache.get(k)
  if (!p) {
    p = (async () => {
      try {
        if (kind === 'deck') {
          const d = await getDeck(id)
          return d ? { count: d.slides.length, aspect: 16 / 9 } : null
        }
        if (kind === 'pdf') {
          const doc = await getPdf(id)
          const page = await doc.getPage(1)
          const vp = page.getViewport({ scale: 1 })
          return { count: doc.numPages, aspect: vp.width / vp.height }
        }
        const [lib, buf] = await Promise.all([pptxLib(), getBuf(id)])
        if (!buf) return null
        const host = document.createElement('div')
        const pv = lib.init(host, { width: 1280, height: 720, mode: 'slide' })
        const pptx = await pv.load(buf.slice(0))
        const info = { count: pptx.slides.length, aspect: pptx.width && pptx.height ? pptx.width / pptx.height : 16 / 9 }
        try {
          pv.destroy()
        } catch {
          /* ignore */
        }
        return info
      } catch (e) {
        console.error('slides', e)
        return null
      }
    })()
    infoCache.set(k, p)
    p.then((v) => !v && infoCache.delete(k))
  }
  return p
}

export function useSlidesInfo(id: string | undefined, kind: SlidesKind) {
  const [info, setInfo] = useState<SlidesInfo | null | undefined>(undefined)
  useEffect(() => {
    if (!id) return
    let alive = true
    setInfo(undefined)
    getSlidesInfo(id, kind).then((v) => alive && setInfo(v))
    return () => {
      alive = false
    }
  }, [id, kind])
  return info
}

/** Miniatura (imagem) do 1º slide, para a lista de arquivos */
export async function slidesThumb(file: File, kind: 'pptx' | 'pdf'): Promise<string | undefined> {
  try {
    if (kind === 'pdf') {
      const lib = await pdfjs()
      const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise
      const page = await doc.getPage(1)
      const vp0 = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: 320 / vp0.width })
      const c = document.createElement('canvas')
      c.width = Math.round(vp.width)
      c.height = Math.round(vp.height)
      await page.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c }).promise
      return c.toDataURL('image/jpeg', 0.7)
    }
    const lib = await pptxLib()
    const pv = lib.init(document.createElement('div'), { width: 320, height: 180, mode: 'slide' })
    const pptx = await pv.load(await file.arrayBuffer())
    const t = pptx.thumbnail as unknown as string
    return typeof t === 'string' && t.startsWith('data:') ? t : undefined
  } catch {
    return undefined
  }
}

const BASE_W = 1280

/** Desenha o slide `index` (0 = primeiro) ocupando o espaço do pai, centralizado e sem cortar. */
export function SlideView({ mediaId, kind, index, bg = '#000' }: { mediaId: string; kind: SlidesKind; index: number; bg?: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const info = useSlidesInfo(mediaId, kind)

  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])

  const aspect = info?.aspect ?? 16 / 9
  const fitW = size.h ? Math.min(size.w, size.h * aspect) : size.w
  const fitH = fitW / aspect

  return (
    <div ref={boxRef} style={{ position: 'absolute', inset: 0, background: bg, overflow: 'hidden' }}>
      {info === null && <div className="slides-err">Não consegui abrir este arquivo</div>}
      {info && fitW > 2 && (
        <div style={{ position: 'absolute', left: (size.w - fitW) / 2, top: (size.h - fitH) / 2, width: fitW, height: fitH, overflow: 'hidden' }}>
          {kind === 'deck' ? (
            <DeckPage mediaId={mediaId} index={Math.min(index, info.count - 1)} />
          ) : kind === 'pdf' ? (
            <PdfPage mediaId={mediaId} index={Math.min(index, info.count - 1)} w={fitW} h={fitH} />
          ) : (
            <PptxSlide mediaId={mediaId} index={Math.min(index, info.count - 1)} scale={fitW / BASE_W} aspect={aspect} />
          )}
        </div>
      )}
    </div>
  )
}

function DeckPage({ mediaId, index }: { mediaId: string; index: number }) {
  const [deck, setDeck] = useState<Deck | null>(null)
  useEffect(() => {
    let alive = true
    getDeck(mediaId).then((d) => alive && setDeck(d))
    return () => {
      alive = false
    }
  }, [mediaId])
  const sl = deck?.slides[index]
  return sl ? <DeckSlideView slide={sl} style={deck!.style} /> : null
}

export { getPdf, getBuf }

function PdfPage({ mediaId, index, w, h }: { mediaId: string; index: number; w: number; h: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let task: any
    let alive = true
    ;(async () => {
      const doc = await getPdf(mediaId)
      const page = await doc.getPage(index + 1)
      if (!alive || !ref.current) return
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const vp0 = page.getViewport({ scale: 1 })
      const vp = page.getViewport({ scale: (w * dpr) / vp0.width })
      const c = ref.current
      const off = document.createElement('canvas')
      off.width = Math.round(vp.width)
      off.height = Math.round(vp.height)
      task = page.render({ canvasContext: off.getContext('2d')!, viewport: vp, canvas: off })
      await task.promise
      if (!alive) return
      c.width = off.width
      c.height = off.height
      c.getContext('2d')!.drawImage(off, 0, 0)
    })().catch(() => {})
    return () => {
      alive = false
      task?.cancel?.()
    }
  }, [mediaId, index, Math.round(w), Math.round(h)])
  return <canvas ref={ref} style={{ width: '100%', height: '100%', display: 'block', background: '#fff' }} />
}

function PptxSlide({ mediaId, index, scale, aspect }: { mediaId: string; index: number; scale: number; aspect: number }) {
  const hostRef = useRef<HTMLDivElement>(null)
  const pvRef = useRef<any>(null)
  const [ready, setReady] = useState(false)
  const baseH = Math.round(BASE_W / aspect)

  useEffect(() => {
    let alive = true
    const host = hostRef.current!
    ;(async () => {
      const [lib, buf] = await Promise.all([pptxLib(), getBuf(mediaId)])
      if (!alive || !buf) return
      host.innerHTML = ''
      const pv = lib.init(host, { width: BASE_W, height: baseH, mode: 'slide' })
      await pv.load(buf.slice(0))
      if (!alive) return
      pvRef.current = pv
      setReady(true)
    })().catch((e) => console.error('pptx', e))
    return () => {
      alive = false
      pvRef.current = null
      setReady(false)
      host.innerHTML = ''
    }
  }, [mediaId, baseH])

  useEffect(() => {
    if (!ready || !pvRef.current) return
    try {
      pvRef.current.renderSingleSlide(index)
    } catch (e) {
      console.error('pptx slide', e)
    }
  }, [ready, index])

  return (
    <div
      ref={hostRef}
      className="pptx-host"
      style={{ position: 'absolute', left: 0, top: 0, width: BASE_W, height: baseH, transform: `scale(${scale})`, transformOrigin: '0 0' }}
    />
  )
}
