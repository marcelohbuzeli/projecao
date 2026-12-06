import { useLayoutEffect, useRef, Fragment } from 'react'
import type { DeckSlide, DeckStyle } from '../core/deck'
import { BIBLE_REF, hasBibleRef, isBullet, stripBullet, isQuote } from '../core/deck'
import { VisualView } from './Layers'

const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }

/** Destaca referências bíblicas com a cor de destaque */
function Hl({ text, accent }: { text: string; accent: string }) {
  const parts = text.split(BIBLE_REF)
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? <b key={i} style={{ color: accent, fontWeight: 800 }}>{p}</b> : <Fragment key={i}>{p}</Fragment>,
      )}
    </>
  )
}

/** Reduz a letra até o texto caber na caixa */
function useFit(dep: unknown) {
  const box = useRef<HTMLDivElement>(null)
  const inner = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const b = box.current
    const el = inner.current
    if (!b || !el) return
    const fit = () => {
      let f = 1
      el.style.setProperty('--f', '1')
      for (let i = 0; i < 14 && (el.scrollHeight > b.clientHeight + 1 || el.scrollWidth > b.clientWidth + 1) && f > 0.3; i++) {
        f *= 0.9
        el.style.setProperty('--f', String(f))
      }
    }
    fit()
    document.fonts?.ready.then(fit)
    const ro = new ResizeObserver(fit)
    ro.observe(b)
    return () => ro.disconnect()
  }, [dep])
  return { box, inner }
}

/** Um slide recriado, ocupando o pai (que deve ser 16:9). Usa unidades cqh/cqw do pai. */
export function DeckSlideView({ slide, style, maxW = 1920 }: { slide: DeckSlide; style: DeckStyle; maxW?: number }) {
  const lines = slide.body ? slide.body.split('\n').filter((l) => l.trim()) : []
  const hasText = !!slide.title || lines.length > 0
  const onlyTitle = !!slide.title && !lines.length
  const onlyImage = !!slide.image && !hasText
  const withImage = !!slide.image && hasText
  const bodyLen = lines.join(' ').length
  const quoteSlide = !slide.title && lines.length > 0 && (isQuote(lines[0]) || (bodyLen > 60 && lines.some(hasBibleRef)))
  // capa: título com no máximo uma ou duas linhas curtas embaixo (nome do pregador, data…)
  const cover = !!slide.title && !slide.image && lines.length > 0 && lines.length <= 2 && bodyLen < 70 && !lines.some(isBullet)
  const center = style.align === 'center' || onlyTitle || quoteSlide || cover
  const titleSize = onlyTitle || cover ? (slide.title.length > 40 ? 9 : 11.5) : slide.title.length > 60 ? 6 : 7.5
  const bodySize = cover ? 4.6 : bodyLen > 500 ? 3.4 : bodyLen > 280 ? 4 : bodyLen > 140 ? 4.8 : quoteSlide ? 6.2 : 5.4
  const { box, inner } = useFit(slide.title + slide.body + style.id + style.font + style.titleFont)

  return (
    <div style={{ ...fill, overflow: 'hidden', background: '#000', containerType: 'size' }}>
      <div style={fill}>
        <VisualView visual={style.bg} maxW={maxW} />
        {style.dim > 0 && <div style={{ ...fill, background: `rgba(0,0,0,${style.dim})` }} />}
      </div>

      {onlyImage && (
        <div style={{ ...fill, padding: '5cqh 5cqw' }}>
          <img src={slide.image} style={{ width: '100%', height: '100%', objectFit: 'contain', filter: 'drop-shadow(0 2cqh 4cqh rgba(0,0,0,.5))' }} draggable={false} />
        </div>
      )}

      {withImage && (
        <div style={{ position: 'absolute', right: '5cqw', top: '10cqh', bottom: '10cqh', width: '40cqw', display: 'flex', alignItems: 'center' }}>
          <img src={slide.image} style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: '1.6cqh', filter: 'drop-shadow(0 2cqh 4cqh rgba(0,0,0,.5))' }} draggable={false} />
        </div>
      )}

      {hasText && (
        <div
          ref={box}
          style={{
            position: 'absolute', top: '9cqh', bottom: '9cqh', left: '7cqw', right: withImage ? '50cqw' : '7cqw',
            display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden',
          }}
        >
          <div
            ref={inner}
            style={{ textAlign: center && !withImage ? 'center' : 'left', display: 'flex', flexDirection: 'column', alignItems: center && !withImage ? 'center' : 'flex-start' }}
          >
            {slide.title && (
              <>
                <div style={{
                  fontFamily: `'${style.titleFont}', Inter, sans-serif`, color: style.titleColor, fontWeight: 800,
                  fontSize: `calc(${titleSize}cqh * var(--f, 1))`, lineHeight: 1.08, letterSpacing: style.titleFont === 'Bebas Neue' ? '0.02em' : '-0.01em',
                  textTransform: style.upperTitle ? 'uppercase' : 'none', textWrap: 'balance' as any, textShadow: '0 0.4cqh 2cqh rgba(0,0,0,.35)',
                }}>
                  <Hl text={slide.title} accent={style.accent} />
                </div>
                <div style={{ width: '9cqh', height: '0.7cqh', borderRadius: 9, background: style.accent, margin: `calc(2.6cqh * var(--f, 1)) 0 calc(3cqh * var(--f, 1))` }} />
              </>
            )}
            {lines.length > 0 && (
              <div style={{
                fontFamily: `'${style.font}', Inter, sans-serif`, color: style.textColor, fontWeight: quoteSlide ? 500 : 400,
                fontSize: `calc(${bodySize}cqh * var(--f, 1))`, lineHeight: 1.35, display: 'flex', flexDirection: 'column', gap: '1.4cqh',
                fontStyle: quoteSlide ? 'italic' : 'normal', textShadow: '0 0.3cqh 1.5cqh rgba(0,0,0,.35)', maxWidth: '100%',
              }}>
                {lines.map((l, i) => {
                  const indent = (l.match(/^ +/)?.[0].length ?? 0) / 2
                  const bullet = isBullet(l)
                  const t = bullet ? stripBullet(l.trim()) : l.trim()
                  const ref = /^\(?\s*(?:[1-3]\s?)?[A-ZÁÉÍÓÚÂÊÔ][a-záéíóúâêôãõç]{1,14}\.?\s\d{1,3}[:.]\d{1,3}(\s?[-–]\s?\d{1,3})?\s*\)?$/.test(t)
                  if (ref)
                    return (
                      <div key={i} style={{ color: style.accent, fontWeight: 800, fontStyle: 'normal', fontSize: '0.8em', letterSpacing: '0.04em', textTransform: 'uppercase', marginTop: '0.4em' }}>{t}</div>
                    )
                  return (
                    <div key={i} style={{ display: 'flex', gap: '0.6em', paddingLeft: indent * 1.4 + 'em', justifyContent: center && !withImage && !bullet ? 'center' : 'flex-start', textAlign: 'inherit' as any }}>
                      {bullet && <span style={{ flex: 'none', width: '0.45em', height: '0.45em', borderRadius: 99, background: style.accent, marginTop: '0.48em' }} />}
                      <span><Hl text={t} accent={style.accent} /></span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
