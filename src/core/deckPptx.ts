/**
 * Exporta uma apresentação recriada para PowerPoint (.pptx) EDITÁVEL:
 * textos de verdade (dá para trocar fonte, cor, copiar para outro modelo), formas e imagens.
 * O fundo vai como imagem (gradiente nas cores do estilo).
 */
import type { Deck, DeckSlide, DeckStyle } from './deck'
import { structureSlides } from './deck'
import { downloadBlob } from './files'

const W = 13.333
const H = 7.5
const X0 = 0.93
const CW = W - X0 * 2
const SERIFS = ['Playfair Display', 'Lora', 'Merriweather', 'Georgia', 'Times New Roman']
const hx = (c: string) => c.replace('#', '').slice(0, 6).toUpperCase()

/** Fundo do estilo desenhado numa imagem 1920x1080 (cores, escurecer, brilho na cor de destaque, vinheta) */
function backgroundPng(st: DeckStyle): string {
  const c = document.createElement('canvas')
  c.width = 1920
  c.height = 1080
  const g = c.getContext('2d')!
  const bg = st.bg
  const lin = (cols: string[], angle = 150) => {
    const a = ((angle - 90) * Math.PI) / 180
    const r = Math.hypot(960, 540)
    const gr = g.createLinearGradient(960 - Math.cos(a) * r, 540 - Math.sin(a) * r, 960 + Math.cos(a) * r, 540 + Math.sin(a) * r)
    cols.forEach((col, i) => gr.addColorStop(i / Math.max(1, cols.length - 1), col))
    return gr
  }
  if (bg.type === 'color') g.fillStyle = bg.color
  else if (bg.type === 'gradient') g.fillStyle = lin(bg.colors, bg.angle)
  else if (bg.type === 'shader') g.fillStyle = lin([bg.params.colorA, bg.params.colorA, bg.params.colorB], 160)
  else g.fillStyle = '#0b0b0f'
  g.fillRect(0, 0, 1920, 1080)
  if (bg.type === 'shader') {
    // manchas de luz suaves nas cores do gerador
    for (const [x, y, col, rad] of [[1400, 300, bg.params.colorB, 900], [500, 850, bg.params.colorC, 700]] as const) {
      const rg = g.createRadialGradient(x, y, 0, x, y, rad)
      rg.addColorStop(0, col + '99')
      rg.addColorStop(1, col + '00')
      g.fillStyle = rg
      g.fillRect(0, 0, 1920, 1080)
    }
  }
  if (st.dim > 0) {
    g.fillStyle = `rgba(0,0,0,${st.dim})`
    g.fillRect(0, 0, 1920, 1080)
  }
  const glow = g.createRadialGradient(1690, 160, 0, 1690, 160, 900)
  glow.addColorStop(0, st.accent + '22')
  glow.addColorStop(1, st.accent + '00')
  g.fillStyle = glow
  g.fillRect(0, 0, 1920, 1080)
  const vig = g.createRadialGradient(960, 540, 500, 960, 540, 1150)
  vig.addColorStop(0, 'rgba(0,0,0,0)')
  vig.addColorStop(1, 'rgba(0,0,0,0.45)')
  g.fillStyle = vig
  g.fillRect(0, 0, 1920, 1080)
  return c.toDataURL('image/jpeg', 0.8)
}

const img64 = (d: string) => d.replace(/^data:/, '')

/** Título com a palavra de destaque em outra cor */
function runs(text: string, highlight: string | undefined, color: string, accent: string) {
  const i = highlight && highlight.length > 1 ? text.toLowerCase().indexOf(highlight.toLowerCase()) : -1
  if (i < 0) return [{ text, options: { color: hx(color) } }]
  return [
    { text: text.slice(0, i), options: { color: hx(color) } },
    { text: text.slice(i, i + highlight!.length), options: { color: hx(accent) } },
    { text: text.slice(i + highlight!.length), options: { color: hx(color) } },
  ].filter((r) => r.text)
}

export async function downloadDeckPptx(deck: Deck, fileName: string) {
  const { default: PptxGenJS } = await import('pptxgenjs')
  const pptx = new PptxGenJS()
  pptx.layout = 'LAYOUT_WIDE'
  pptx.title = deck.name
  const st = deck.style
  // fundo em JPEG (leve) em cada slide: abre igual no PowerPoint, Google Slides, Keynote e outros
  const bgData = img64(backgroundPng(st))
  const center = st.align === 'center'
  const serif = SERIFS.includes(st.titleFont) ? st.titleFont : SERIFS.includes(st.font) ? st.font : 'Georgia'
  const T = { fontFace: st.titleFont, bold: !['Bebas Neue', 'Anton'].includes(st.titleFont), margin: 0, fit: 'shrink' as const }
  const B = { fontFace: st.font, color: hx(st.textColor), margin: 0, fit: 'shrink' as const }
  const up = (t: string) => (st.upperTitle ? t.toUpperCase() : t)

  for (const raw of deck.slides) {
    const s: DeckSlide = raw.layout ? raw : structureSlides([raw], false)[0] ?? { ...raw, layout: 'texto', subtitle: raw.body }
    const slide = pptx.addSlide()
    slide.background = { data: bgData }
    const items = s.items ?? []
    const kicker = (x: number, y: number, w: number, align: 'left' | 'center' = 'left') => {
      if (!s.kicker) return
      slide.addText(s.kicker.toUpperCase(), { x, y, w, h: 0.4, fontFace: st.font, fontSize: 14, bold: true, color: hx(st.accent), charSpacing: 4, align, margin: 0 })
    }
    const bar = (x: number, y: number, w = 0.9) => slide.addShape(pptx.ShapeType.rect, { x, y, w, h: 0.07, fill: { color: hx(st.accent) }, line: { color: hx(st.accent), width: 0 } })

    switch (s.layout) {
      case 'capa': {
        const align = center ? 'center' : 'left'
        kicker(X0, 1.9, CW, align)
        slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: X0, y: 2.35, w: center ? CW : CW * 0.8, h: 2.3, fontSize: s.title.length > 36 ? 54 : 70, align, valign: 'bottom' })
        bar(center ? W / 2 - 0.45 : X0, 4.9)
        if (s.subtitle) slide.addText(s.subtitle, { ...B, x: X0, y: 5.15, w: CW, h: 0.6, fontSize: 20, align })
        break
      }
      case 'secao': {
        const num = (s.kicker ?? '').match(/\d+/)?.[0]
        if (num) slide.addText(num, { x: 7.6, y: -0.2, w: 5.5, h: 7.9, fontFace: st.titleFont, fontSize: 400, bold: true, color: hx(st.accent), transparency: 82, align: 'right', valign: 'middle', margin: 0 })
        slide.addShape(pptx.ShapeType.rect, { x: X0, y: 2.3, w: 0.08, h: 2.9, fill: { color: hx(st.accent) }, line: { color: hx(st.accent), width: 0 } })
        kicker(X0 + 0.35, 2.45, 8)
        slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: X0 + 0.35, y: 2.9, w: 8, h: 1.9, fontSize: s.title.length > 40 ? 44 : 54, valign: 'top' })
        if (s.subtitle) slide.addText(s.subtitle, { ...B, x: X0 + 0.35, y: 4.85, w: 8, h: 0.6, fontSize: 20 })
        break
      }
      case 'topicos': {
        let y = 0.68
        if (s.kicker) {
          kicker(X0, y, CW)
          y += 0.45
        }
        if (s.title) {
          slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: X0, y, w: CW, h: 1.0, fontSize: s.title.length > 45 ? 34 : 42, valign: 'top' })
          y += 1.05
        }
        if (s.subtitle) {
          slide.addText(s.subtitle, { ...B, x: X0, y, w: CW, h: 0.45, fontSize: 18 })
          y += 0.5
        }
        const top = Math.max(y + 0.25, 2.2)
        const areaH = 6.85 - top
        const hasImg = !!s.image
        const listW = hasImg ? 6.7 : CW
        if (hasImg) slide.addImage({ data: img64(s.image!), x: 8.2, y: top, w: 4.2, h: Math.min(areaH, 4.4), sizing: { type: 'cover', w: 4.2, h: Math.min(areaH, 4.4) } })
        if (items.length >= 4 && !hasImg) {
          const rows = Math.ceil(items.length / 2)
          const gap = 0.25
          const cw = (CW - gap) / 2
          const ch = (areaH - gap * (rows - 1)) / rows
          items.forEach((it, i) => {
            const cx = X0 + (i % 2) * (cw + gap)
            const cy = top + Math.floor(i / 2) * (ch + gap)
            slide.addShape(pptx.ShapeType.roundRect, { x: cx, y: cy, w: cw, h: ch, rectRadius: 0.15, fill: { color: 'FFFFFF', transparency: 93 }, line: { color: 'FFFFFF', transparency: 85, width: 0.75 } })
            slide.addText(String(i + 1).padStart(2, '0'), { x: cx + 0.25, y: cy, w: 0.8, h: ch, fontFace: st.titleFont, fontSize: 24, bold: true, color: hx(st.accent), valign: 'middle', margin: 0 })
            slide.addText(it, { ...B, x: cx + 1.05, y: cy + 0.1, w: cw - 1.3, h: ch - 0.2, fontSize: 22, valign: 'middle' })
          })
        } else {
          const rh = Math.min(1.25, areaH / Math.max(1, items.length))
          const fs = items.length <= 3 ? 28 : 24
          items.forEach((it, i) => {
            const ry = top + i * rh
            if (i) slide.addShape(pptx.ShapeType.line, { x: X0, y: ry, w: listW, h: 0, line: { color: 'FFFFFF', transparency: 85, width: 0.75 } })
            slide.addText(String(i + 1).padStart(2, '0'), { x: X0, y: ry, w: 0.95, h: rh, fontFace: st.titleFont, fontSize: fs, bold: true, color: hx(st.accent), valign: 'middle', margin: 0 })
            slide.addText(it, { ...B, x: X0 + 1.0, y: ry, w: listW - 1.0, h: rh, fontSize: fs, valign: 'middle' })
          })
        }
        break
      }
      case 'versiculo': {
        const len = (s.verseText ?? '').length
        slide.addText('“', { x: 0.5, y: -0.3, w: 3, h: 3, fontFace: serif, fontSize: 220, color: hx(st.accent), transparency: 75, margin: 0, valign: 'top' })
        const label = s.title || s.kicker
        if (label) slide.addText(label.toUpperCase(), { x: X0, y: 1.0, w: CW, h: 0.4, fontFace: st.font, fontSize: 14, bold: true, color: hx(st.accent), charSpacing: 4, align: 'center', margin: 0 })
        slide.addText(s.verseText ?? '', { x: 1.4, y: 1.55, w: W - 2.8, h: 3.9, fontFace: serif, italic: true, fontSize: len > 320 ? 24 : len > 200 ? 28 : len > 110 ? 34 : 40, color: hx(st.titleColor), align: 'center', valign: 'middle', margin: 0, fit: 'shrink' })
        if (s.verseRef) slide.addText(`—   ${s.verseRef.toUpperCase()}   —`, { x: X0, y: 5.7, w: CW, h: 0.5, fontFace: st.font, fontSize: 18, bold: true, color: hx(st.accent), charSpacing: 3, align: 'center', margin: 0 })
        break
      }
      case 'frase': {
        const hasImg = !!s.image
        const tw = hasImg ? 6.6 : CW
        const align = hasImg ? 'left' : 'center'
        bar(hasImg ? X0 : W / 2 - 0.4, 2.15, 0.8)
        kicker(X0, 1.6, tw, align)
        slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: X0, y: 2.45, w: tw, h: 2.6, fontSize: s.title.length > 60 ? 38 : 50, align, valign: 'top' })
        if (s.subtitle) slide.addText(s.subtitle, { ...B, x: X0, y: 5.15, w: tw, h: 0.7, fontSize: 20, align })
        if (hasImg) slide.addImage({ data: img64(s.image!), x: 8.1, y: 1.4, w: 4.3, h: 4.7, sizing: { type: 'cover', w: 4.3, h: 4.7 } })
        break
      }
      case 'imagem': {
        if (s.image) slide.addImage({ data: img64(s.image), x: 0.8, y: 0.52, w: W - 1.6, h: H - 1.04, sizing: { type: s.title ? 'cover' : 'contain', w: W - 1.6, h: H - 1.04 } })
        if (s.title || s.kicker) {
          slide.addShape(pptx.ShapeType.rect, { x: 0.8, y: H - 2.2, w: W - 1.6, h: 1.68, fill: { color: '000000', transparency: 35 }, line: { color: '000000', width: 0 } })
          kicker(1.3, H - 2.0, W - 2.6)
          if (s.title) slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: 1.3, y: H - 1.6, w: W - 2.6, h: 0.9, fontSize: 32 })
        }
        break
      }
      default: {
        const hasImg = !!s.image
        const tw = hasImg ? 6.6 : CW
        const align = center && !hasImg ? 'center' : 'left'
        kicker(X0, 1.2, tw, align)
        if (s.title) {
          slide.addText(runs(up(s.title), s.highlight, st.titleColor, st.accent), { ...T, x: X0, y: 1.6, w: tw, h: 1.1, fontSize: 38, align, valign: 'bottom' })
          bar(align === 'center' ? W / 2 - 0.4 : X0, 2.9, 0.8)
        }
        slide.addText(s.subtitle || s.body, { ...B, x: X0, y: 3.15, w: tw, h: 3.4, fontSize: 22, align, valign: 'top' })
        if (hasImg) slide.addImage({ data: img64(s.image!), x: 8.1, y: 1.3, w: 4.3, h: 4.9, sizing: { type: 'cover', w: 4.3, h: 4.9 } })
      }
    }
  }
  const blob = (await pptx.write({ outputType: 'blob' })) as Blob
  downloadBlob(blob, fileName.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.pptx')
}
