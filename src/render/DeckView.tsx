import { useLayoutEffect, useRef, Fragment } from 'react'
import type { DeckSlide, DeckStyle } from '../core/deck'
import { BIBLE_REF, structureSlides } from '../core/deck'
import { VisualView, hexA } from './Layers'

const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }
const SERIFS = ['Playfair Display', 'Lora', 'Merriweather', 'Georgia', 'Times New Roman']

/** Apresentações antigas (sem layout) são organizadas na hora */
function normalize(s: DeckSlide): DeckSlide {
  if (s.layout) return s
  return structureSlides([s], false)[0] ?? { ...s, layout: 'texto', subtitle: s.body }
}

/** Título com a palavra de destaque colorida (e referências bíblicas também) */
function Rich({ text, highlight, accent }: { text: string; highlight?: string; accent: string }) {
  if (highlight && highlight.length > 1) {
    const i = text.toLowerCase().indexOf(highlight.toLowerCase())
    if (i >= 0)
      return (
        <>
          {text.slice(0, i)}
          <span style={{ color: accent }}>{text.slice(i, i + highlight.length)}</span>
          {text.slice(i + highlight.length)}
        </>
      )
  }
  const parts = text.split(BIBLE_REF)
  return <>{parts.map((p, i) => (i % 2 === 1 ? <span key={i} style={{ color: accent }}>{p}</span> : <Fragment key={i}>{p}</Fragment>))}</>
}

/** Reduz a letra (--f) até tudo caber na caixa */
function useFit(dep: string) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const b = box.current
    if (!b) return
    const fit = () => {
      let f = 1
      b.style.setProperty('--f', '1')
      for (let i = 0; i < 16 && (b.scrollHeight > b.clientHeight + 1 || b.scrollWidth > b.clientWidth + 1) && f > 0.35; i++) {
        f *= 0.92
        b.style.setProperty('--f', String(f))
      }
    }
    fit()
    document.fonts?.ready.then(fit)
    const ro = new ResizeObserver(fit)
    ro.observe(b)
    return () => ro.disconnect()
  }, [dep])
  return box
}

const sz = (cqh: number) => `calc(${cqh}cqh * var(--f, 1))`

/** Um slide recriado, ocupando o pai (16:9). Diagramação por layout. */
export function DeckSlideView({ slide: raw, style, maxW = 1920 }: { slide: DeckSlide; style: DeckStyle; maxW?: number }) {
  const s = normalize(raw)
  const st = style
  const box = useFit(JSON.stringify(s).length + ':' + s.title + st.id + st.font + st.titleFont + st.align)
  const center = st.align === 'center'
  const serifVerse = SERIFS.includes(st.titleFont) ? st.titleFont : SERIFS.includes(st.font) ? st.font : 'Lora'
  const titleBase: React.CSSProperties = {
    fontFamily: `'${st.titleFont}', Inter, sans-serif`,
    color: st.titleColor,
    fontWeight: st.titleFont === 'Bebas Neue' || st.titleFont === 'Anton' ? 400 : 800,
    lineHeight: 1.04,
    letterSpacing: st.titleFont === 'Bebas Neue' ? '0.01em' : '-0.02em',
    textTransform: st.upperTitle ? 'uppercase' : 'none',
    textWrap: 'balance' as any,
    margin: 0,
  }
  const textBase: React.CSSProperties = { fontFamily: `'${st.font}', Inter, sans-serif`, color: st.textColor, lineHeight: 1.32 }
  const kicker = (k?: string, alignCenter = false) =>
    k ? (
      <div style={{ display: 'flex', alignItems: 'center', gap: '1.6cqh', justifyContent: alignCenter ? 'center' : 'flex-start', marginBottom: sz(2.4) }}>
        <span style={{ width: '5cqh', height: '0.45cqh', background: st.accent, borderRadius: 9 }} />
        <span style={{ fontFamily: `'${st.font}', Inter, sans-serif`, color: st.accent, fontWeight: 700, fontSize: sz(2.6), letterSpacing: '0.28em', textTransform: 'uppercase' }}>{k}</span>
        {alignCenter && <span style={{ width: '5cqh', height: '0.45cqh', background: st.accent, borderRadius: 9 }} />}
      </div>
    ) : null
  const glass: React.CSSProperties = { background: 'rgba(255,255,255,0.055)', border: '1px solid rgba(255,255,255,0.10)', borderRadius: '2.2cqh', backdropFilter: 'blur(1.5cqh)' }
  const items = s.items ?? []
  const img = s.image

  let content: React.ReactNode
  let deco: React.ReactNode = null
  switch (s.layout) {
    case 'capa':
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: center ? 'center' : 'flex-start', textAlign: center ? 'center' : 'left', maxWidth: center ? '100%' : '78%' }}>
          {kicker(s.kicker, center)}
          <h1 style={{ ...titleBase, fontSize: sz(s.title.length > 36 ? 10 : 13) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h1>
          <div style={{ width: '12cqh', height: '0.8cqh', background: st.accent, borderRadius: 9, margin: `${sz(4)} 0 ${sz(3.2)}` }} />
          {s.subtitle && <div style={{ ...textBase, fontSize: sz(3.6), opacity: 0.85, letterSpacing: '0.04em' }}>{s.subtitle}</div>}
        </div>
      )
      break
    case 'secao': {
      const num = (s.kicker ?? '').match(/\d+/)?.[0]
      deco = num ? (
        <div style={{
          position: 'absolute', right: '4cqw', top: '50%', transform: 'translateY(-52%)', fontFamily: `'${st.titleFont}', Inter, sans-serif`,
          fontWeight: 900, fontSize: '78cqh', lineHeight: 1, color: 'transparent', WebkitTextStroke: `0.35cqh ${hexA(st.accent, 0.35)}`, pointerEvents: 'none',
        }}>{num}</div>
      ) : null
      content = (
        <>
          <div style={{ position: 'relative', display: 'flex', flexDirection: 'column', alignItems: 'flex-start', maxWidth: '72%', borderLeft: `0.9cqh solid ${st.accent}`, paddingLeft: '4cqh' }}>
            {kicker(s.kicker)}
            <h2 style={{ ...titleBase, fontSize: sz(s.title.length > 40 ? 8 : 10) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h2>
            {s.subtitle && <div style={{ ...textBase, fontSize: sz(3.6), marginTop: sz(3), opacity: 0.85 }}>{s.subtitle}</div>}
          </div>
        </>
      )
      break
    }
    case 'topicos': {
      const many = items.length >= 4 && !img
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', justifyContent: 'center' }}>
          {kicker(s.kicker)}
          {s.title && <h2 style={{ ...titleBase, fontSize: sz(s.title.length > 45 ? 6.4 : 8) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h2>}
          {s.subtitle && <div style={{ ...textBase, fontSize: sz(3.2), opacity: 0.8, marginTop: sz(1.4) }}>{s.subtitle}</div>}
          <div style={{ display: 'flex', gap: '4cqw', marginTop: sz(5), alignItems: 'center' }}>
            <div style={many
              ? { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: sz(3), flex: 1 }
              : { display: 'flex', flexDirection: 'column', flex: 1 }}>
              {items.map((it, i) => (
                <div key={i} style={many
                  ? { ...glass, display: 'flex', gap: '2.6cqh', alignItems: 'flex-start', padding: `${sz(3.6)} ${sz(3.6)}` }
                  : { display: 'flex', gap: '3cqh', alignItems: 'baseline', padding: `${sz(2.2)} 0`, borderTop: i ? '1px solid rgba(255,255,255,0.10)' : 'none' }}>
                  <span style={{ fontFamily: `'${st.titleFont}', Inter, sans-serif`, color: st.accent, fontWeight: 800, fontSize: sz(many ? 4.4 : 5.4), lineHeight: 1.1, minWidth: '1.6em', fontVariantNumeric: 'tabular-nums' }}>{String(i + 1).padStart(2, '0')}</span>
                  <span style={{ ...textBase, fontSize: sz(many ? 4.4 : items.length <= 3 ? 5.6 : 4.8), fontWeight: 500, lineHeight: 1.25 }}><Rich text={it} accent={st.accent} /></span>
                </div>
              ))}
            </div>
            {img && (
              <div style={{ width: '38cqw', height: '52cqh', flex: 'none', borderRadius: '2.4cqh', overflow: 'hidden', boxShadow: '0 3cqh 6cqh rgba(0,0,0,.45)' }}>
                <img src={img} style={{ width: '100%', height: '100%', objectFit: 'cover' }} draggable={false} />
              </div>
            )}
          </div>
        </div>
      )
      break
    }
    case 'versiculo': {
      const len = (s.verseText ?? '').length
      content = (
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', width: '100%', position: 'relative' }}>
          <div style={{ position: 'absolute', top: '-16cqh', left: '-2cqw', fontFamily: `'${serifVerse}', Georgia, serif`, fontSize: '42cqh', lineHeight: 1, color: hexA(st.accent, 0.22), pointerEvents: 'none' }}>“</div>
          {kicker(s.title || s.kicker, true)}
          <div style={{ fontFamily: `'${serifVerse}', Georgia, serif`, color: st.titleColor, fontStyle: 'italic', fontWeight: 500, lineHeight: 1.3, fontSize: sz(len > 320 ? 4.4 : len > 200 ? 5.2 : len > 110 ? 6.2 : 7.4), textWrap: 'balance' as any, maxWidth: '88%' }}>
            {s.verseText}
          </div>
          {s.verseRef && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '2cqh', marginTop: sz(4.5) }}>
              <span style={{ width: '6cqh', height: '0.3cqh', background: hexA(st.accent, 0.6) }} />
              <span style={{ fontFamily: `'${st.font}', Inter, sans-serif`, color: st.accent, fontWeight: 800, fontSize: sz(3.2), letterSpacing: '0.22em', textTransform: 'uppercase' }}>{s.verseRef}</span>
              <span style={{ width: '6cqh', height: '0.3cqh', background: hexA(st.accent, 0.6) }} />
            </div>
          )}
        </div>
      )
      break
    }
    case 'frase':
      content = (
        <div style={{ display: 'flex', gap: '5cqw', alignItems: 'center', width: '100%' }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: img ? 'flex-start' : 'center', textAlign: img ? 'left' : 'center' }}>
            {kicker(s.kicker, !img)}
            <div style={{ width: '8cqh', height: '0.8cqh', background: st.accent, borderRadius: 9, marginBottom: sz(4) }} />
            <h2 style={{ ...titleBase, fontSize: sz(s.title.length > 60 ? 7 : 9.5) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h2>
            {s.subtitle && <div style={{ ...textBase, fontSize: sz(3.6), marginTop: sz(3.4), opacity: 0.85 }}>{s.subtitle}</div>}
          </div>
          {img && <img src={img} style={{ width: '40cqw', height: '60cqh', objectFit: 'cover', borderRadius: '2.4cqh', boxShadow: '0 3cqh 6cqh rgba(0,0,0,.45)' }} draggable={false} />}
        </div>
      )
      break
    case 'imagem':
      content = (
        <div style={{ position: 'absolute', inset: 0, borderRadius: '2.6cqh', overflow: 'hidden', boxShadow: '0 4cqh 8cqh rgba(0,0,0,.5)', background: '#0006' }}>
          {img && <img src={img} style={{ width: '100%', height: '100%', objectFit: s.title ? 'cover' : 'contain' }} draggable={false} />}
          {(s.title || s.kicker) && (
            <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, padding: '10cqh 4cqw 4cqh', background: 'linear-gradient(transparent, rgba(0,0,0,.78))' }}>
              {kicker(s.kicker)}
              {s.title && <h2 style={{ ...titleBase, fontSize: sz(6) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h2>}
            </div>
          )}
        </div>
      )
      break
    default:
      content = (
        <div style={{ display: 'flex', gap: '5cqw', alignItems: 'center', width: '100%' }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: center && !img ? 'center' : 'flex-start', textAlign: center && !img ? 'center' : 'left' }}>
            {kicker(s.kicker, center && !img)}
            {s.title && <h2 style={{ ...titleBase, fontSize: sz(7) }}><Rich text={s.title} highlight={s.highlight} accent={st.accent} /></h2>}
            {s.title && <div style={{ width: '8cqh', height: '0.7cqh', background: st.accent, borderRadius: 9, margin: `${sz(3)} 0` }} />}
            <div style={{ ...textBase, fontSize: sz(4.4), maxWidth: '62ch', whiteSpace: 'pre-line' }}><Rich text={s.subtitle || s.body} accent={st.accent} /></div>
          </div>
          {img && <img src={img} style={{ width: '38cqw', height: '56cqh', objectFit: 'cover', borderRadius: '2.4cqh', boxShadow: '0 3cqh 6cqh rgba(0,0,0,.45)' }} draggable={false} />}
        </div>
      )
  }

  const glowPos = s.layout === 'capa' || s.layout === 'versiculo' || s.layout === 'frase' ? '50% 55%' : '88% 15%'
  return (
    <div style={{ ...fill, overflow: 'hidden', background: '#000', containerType: 'size' }}>
      <div style={fill}>
        <VisualView visual={st.bg} maxW={maxW} />
        {st.dim > 0 && <div style={{ ...fill, background: `rgba(0,0,0,${st.dim})` }} />}
      </div>
      {/* profundidade: brilho suave na cor de destaque + vinheta */}
      <div style={{ ...fill, background: `radial-gradient(circle at ${glowPos}, ${hexA(st.accent, 0.12)} 0%, transparent 45%)` }} />
      <div style={{ ...fill, background: 'radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,.45) 100%)' }} />
      {deco}
      <div
        ref={box}
        style={{
          position: 'absolute', top: '9cqh', bottom: '9cqh', left: '7cqw', right: '7cqw', overflow: 'hidden',
          display: 'flex', alignItems: 'center', justifyContent: center || s.layout === 'versiculo' ? 'center' : 'flex-start',
        }}
      >
        {content}
      </div>
    </div>
  )
}
