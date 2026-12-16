import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { SlideView } from './Slides'
import type { Crop, CameraLayout, LiveMedia, ResolvedLook, Snapshot, TextStyle, Visual, AlertState, GlassFx, ShaderParams } from '../core/types'
import { blobUrl } from '../core/db'
import { isPackMedia, packUrl } from '../core/seasonal'
import { ShaderCanvas } from './ShaderCanvas'

const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' }

// ---------------- arquivos ----------------
export function useBlobUrl(id?: string) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    setUrl(null)
    if (id) blobUrl(id).then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [id])
  return url
}

// ---------------- Visual (tema / sobreposição) ----------------
export function VisualView({ visual, maxW, quality = 'full' }: { visual: Visual; maxW?: number; quality?: 'full' | 'thumb' }) {
  switch (visual.type) {
    case 'none':
      return null
    case 'color':
      return <div style={{ ...fill, background: visual.color }} />
    case 'gradient': {
      const [a, b] = visual.colors
      const bg = visual.angle < 0 ? `radial-gradient(ellipse at center, ${a} 30%, ${b} 100%)` : `linear-gradient(${visual.angle}deg, ${a}, ${b})`
      return <div style={{ ...fill, background: bg }} />
    }
    case 'media':
      return <MediaVisual mediaId={visual.mediaId} kind={visual.kind} fit={visual.fit ?? 'cover'} thumb={quality === 'thumb'} glass={visual.glass} maxW={maxW ?? (quality === 'thumb' ? 320 : 1600)} />
    case 'shader':
      return <ShaderCanvas name={visual.shader} params={visual.params} maxW={maxW ?? (quality === 'thumb' ? 320 : 1600)} />
  }
}

const NEUTRAL: ShaderParams = { colorA: '#000000', colorB: '#000000', colorC: '#000000', speed: 1, intensity: 1, scale: 1 }

function MediaVisual({ mediaId, kind, fit, thumb, glass, maxW = 1600 }: { mediaId: string; kind?: 'image' | 'video'; fit: 'cover' | 'contain' | 'fill'; thumb: boolean; glass?: GlassFx; maxW?: number }) {
  const url = useBlobUrl(mediaId)
  const [el, setEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null)
  const [mime, setMime] = useState('')
  const params = useMemo(() => ({ ...NEUTRAL, glass }), [glass?.type, glass?.width, glass?.strength, glass?.origin])
  const [isVideo, setIsVideo] = useState<boolean | null>(kind ? kind === 'video' : null)
  useEffect(() => {
    if (!url || (kind && !glass)) return
    fetch(url)
      .then((r) => r.blob())
      .then((b) => {
        setMime(b.type)
        if (!kind) setIsVideo(b.type.startsWith('video'))
      })
      .catch(() => setIsVideo(false))
  }, [url, !!glass])
  if (!url || isVideo === null) return null
  if (glass) {
    // vidro por cima da imagem/vídeo: o elemento fica escondido e o WebGL desenha com o efeito
    const hidden: React.CSSProperties = { position: 'absolute', width: 2, height: 2, opacity: 0.01, pointerEvents: 'none' }
    return (
      <>
        {isVideo ? (
          <video ref={setEl} src={url} autoPlay loop muted playsInline style={hidden} />
        ) : (
          <img ref={setEl} src={url} data-kind={mime} style={hidden} />
        )}
        <ShaderCanvas name="midia" params={params} maxW={maxW} source={el} />
      </>
    )
  }
  // miniaturas dos packs usam um vídeo pequeno, para a galeria não pesar
  if (isVideo) return <video src={thumb && isPackMedia(mediaId) ? packUrl(mediaId, true) : url} autoPlay loop muted playsInline style={{ ...fill, objectFit: fit }} />
  return <img src={url} style={{ ...fill, objectFit: fit }} draggable={false} />
}

// ---------------- Unidade de tamanho ----------------
const HAS_CQ = typeof CSS !== 'undefined' && !!CSS.supports?.('height', '1cqh')
/** 1% da altura da tela: usa cqh onde existe; em navegadores antigos (OBS ≤ 30) mede em px. */
function useUnit() {
  const ref = useRef<HTMLDivElement>(null)
  const [u, setU] = useState(HAS_CQ ? '1cqh' : '10.8px')
  useLayoutEffect(() => {
    if (HAS_CQ) return
    const el = ref.current
    if (!el) return
    const f = () => setU(Math.max(1, el.clientHeight) / 100 + 'px')
    f()
    const ro = new ResizeObserver(f)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, u }
}

// ---------------- Transição (fade) ----------------
/**
 * Troca o conteúdo com fade quando a chave `k` muda: o anterior some enquanto o novo aparece.
 * Usado no tema (1,5s, mesmo tempo da luz), na sobreposição, na câmera e na letra ao trocar de cena.
 */
export function Crossfade({ k, children, z, ms = 1500 }: { k: string; children: React.ReactNode; z: number; ms?: number }) {
  const last = useRef<{ k: string; node: React.ReactNode }>({ k, node: children })
  const [olds, setOlds] = useState<{ k: string; node: React.ReactNode; id: number }[]>([])
  const first = useRef(true)
  useLayoutEffect(() => {
    if (last.current.k !== k) {
      const old = { ...last.current, id: Math.random() }
      if (old.node) setOlds((o) => [...o.slice(-1), old])
      window.setTimeout(() => setOlds((o) => o.filter((x) => x !== old)), ms + 60)
    }
    last.current = { k, node: children }
  })
  useEffect(() => {
    first.current = false
  }, [])
  const anim = (name: string): React.CSSProperties => ({ ...fill, zIndex: z, animation: `${name} ${ms}ms ease both` })
  return (
    <>
      {olds.map((o) => (
        <div key={'o' + o.id} style={anim('fadeOut')}>{o.node}</div>
      ))}
      {children ? <div key={'c' + k} style={first.current && !olds.length ? { ...fill, zIndex: z } : anim('fadeIn')}>{children}</div> : null}
    </>
  )
}

// ---------------- Câmera ----------------
const camCache = new Map<string, Promise<MediaStream | null>>()
export function getCameraStream(deviceId: string): Promise<MediaStream | null> {
  let p = camCache.get(deviceId)
  if (!p) {
    p = navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          frameRate: { ideal: 30 },
        },
      })
      .then((s) => {
        // se a câmera cair (cabo, outro programa), libera para pegar de novo
        s.getVideoTracks()[0]?.addEventListener('ended', () => camCache.delete(deviceId))
        return s
      })
      .catch((e) => {
        console.warn('câmera', e)
        camCache.delete(deviceId)
        return null
      })
    camCache.set(deviceId, p)
  }
  return p
}

function CameraFeed({ cam, deviceId }: { cam: CameraLayout; deviceId: string }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState(false)
  useEffect(() => {
    let alive = true
    let timer = 0
    const attach = () =>
      getCameraStream(deviceId).then((s) => {
        if (!alive || !ref.current) return
        if (!s || !s.active) {
          setErr(true)
          timer = window.setTimeout(attach, 3000) // tenta de novo sozinho
          return
        }
        setErr(false)
        if (ref.current.srcObject !== s) ref.current.srcObject = s
        ref.current.play().catch(() => {})
      })
    attach()
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [deviceId])
  const minD = 'min(100cqw, 100cqh)'
  return (
    <div
      style={{
        position: 'absolute',
        zIndex: 3,
        left: cam.x + '%',
        top: cam.y + '%',
        width: cam.w + '%',
        height: cam.h + '%',
        mixBlendMode: cam.blend as any,
        opacity: cam.opacity,
        transition: 'left 1.5s ease, top 1.5s ease, width 1.5s ease, height 1.5s ease, opacity 1.5s ease, border-radius 1.5s ease',
        borderRadius: `calc(${minD} * ${cam.radius / 100})`,
        overflow: 'hidden',
        boxShadow: cam.border ? `0 0 0 calc(${cam.border} * 100cqh / 1080) ${cam.borderColor}` : undefined,
        background: '#000',
      }}
    >
      <video
        ref={ref}
        muted
        playsInline
        autoPlay
        style={{
          ...fill,
          objectFit: cam.fit,
          transform: cam.mirror ? 'scaleX(-1)' : undefined,
          filter: `blur(${cam.blur}px) brightness(${cam.brightness}) saturate(${cam.saturation})`,
        }}
      />
      {err && (
        <div style={{ ...fill, display: 'grid', placeItems: 'center', color: '#fff8', fontSize: '3cqh', fontFamily: 'Inter' }}>
          Câmera indisponível
        </div>
      )}
    </div>
  )
}

// ---------------- Texto (letra / bíblia) ----------------
export function TextBlock({ style, text, reference, k }: { style: TextStyle; text: string; reference?: string; k: string }) {
  const boxRef = useRef<HTMLDivElement>(null)
  const innerRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const box = boxRef.current
    const inner = innerRef.current
    if (!box || !inner) return
    const fit = () => {
      let f = 1
      inner.style.setProperty('--fit', '1')
      if (!style.autoFit) return
      for (let i = 0; i < 14; i++) {
        if (inner.scrollHeight <= box.clientHeight + 1 && inner.scrollWidth <= box.clientWidth + 1) break
        f *= 0.9
        inner.style.setProperty('--fit', String(f))
      }
    }
    fit()
    document.fonts?.ready.then(fit)
    const ro = new ResizeObserver(fit)
    ro.observe(box)
    return () => ro.disconnect()
  }, [text, reference, style])
  // var(--u) = 1% da altura da tela (cqh). Em navegadores antigos (OBS até a versão 30) é calculado em px.
  const stroke = style.outline > 0 ? `calc(${style.outline} * 100 * var(--u, 1cqh) / 1080 * var(--fit, 1))` : undefined
  const justify = style.vAlign === 'top' ? 'flex-start' : style.vAlign === 'bottom' ? 'flex-end' : 'center'
  return (
    <div
      ref={boxRef}
      style={{
        position: 'absolute',
        left: style.box.x + '%',
        top: style.box.y + '%',
        width: style.box.w + '%',
        height: style.box.h + '%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: justify,
        alignItems: style.align === 'left' ? 'flex-start' : style.align === 'right' ? 'flex-end' : 'center',
        overflow: 'hidden',
      }}
    >
      <div
        key={k}
        ref={innerRef}
        className="txt-in"
        style={{
          fontFamily: `'${style.fontFamily}', Inter, sans-serif`,
          fontSize: `calc(${style.fontSize} * var(--u, 1cqh) * var(--fit, 1))`,
          fontWeight: style.fontWeight,
          fontStyle: style.italic ? 'italic' : 'normal',
          color: style.color,
          textTransform: style.uppercase ? 'uppercase' : 'none',
          textAlign: style.align,
          lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing + 'em',
          whiteSpace: 'pre-line',
          textShadow: style.shadow > 0 ? `0 calc(0.25 * var(--u, 1cqh)) calc(1.2 * var(--u, 1cqh)) rgba(0,0,0,${style.shadow}), 0 0 calc(0.3 * var(--u, 1cqh)) rgba(0,0,0,${style.shadow * 0.6})` : 'none',
          WebkitTextStroke: stroke ? `${stroke} ${style.outlineColor}` : undefined,
          paintOrder: 'stroke fill',
          background: style.bgOpacity > 0 ? hexA(style.bgColor, style.bgOpacity) : undefined,
          padding: style.bgOpacity > 0 ? 'calc(0.6 * var(--u, 1cqh)) calc(1.4 * var(--u, 1cqh))' : undefined,
          borderRadius: style.bgOpacity > 0 ? 'calc(0.8 * var(--u, 1cqh))' : undefined,
          maxWidth: '100%',
          overflowWrap: 'break-word',
        }}
      >
        {text}
        {reference && (
          <div style={{ fontSize: style.refSize + '%', marginTop: '0.5em', opacity: 0.85, fontWeight: Math.min(style.fontWeight, 600), textTransform: 'none' }}>
            {reference}
          </div>
        )}
      </div>
    </div>
  )
}

export const hexA = (hex: string, a: number) => {
  const m = hex.replace('#', '')
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m.slice(0, 6), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

// ---------------- Mídia (imagem / vídeo / captura do PowerPoint) ----------------
declare global {
  interface Window {
    __captureStream?: MediaStream | null
  }
}

export function getCaptureStream(): MediaStream | null {
  const own = window.__captureStream
  if (own && own.active) return own
  try {
    const op = window.opener as Window | null
    const s = op?.__captureStream
    if (s && s.active) return s
  } catch {
    /* cross-origin */
  }
  return null
}

export function MediaLayer({ media, audible, contain = true, crop }: { media: LiveMedia; audible: boolean; contain?: boolean; crop?: Crop }) {
  if (media.kind === 'slides') return <SlideView mediaId={media.mediaId!} kind={media.docKind ?? 'pptx'} index={media.slide ?? 0} />
  if (media.kind === 'capture') return <CaptureView nonce={media.nonce} crop={crop} />
  if (media.kind === 'image') return <ImageView id={media.mediaId!} contain={contain} />
  return <VideoView media={media} audible={audible} contain={contain} />
}

function ImageView({ id, contain }: { id: string; contain: boolean }) {
  const url = useBlobUrl(id)
  return <div style={{ ...fill, background: '#000' }}>{/* imagens esticam para encher a tela */}
      {url && <img src={url} className="fade-in" style={{ ...fill, objectFit: contain ? 'fill' : 'cover' }} draggable={false} />}</div>
}

function VideoView({ media, audible, contain }: { media: LiveMedia; audible: boolean; contain: boolean }) {
  const url = useBlobUrl(media.mediaId)
  const ref = useRef<HTMLVideoElement>(null)
  const mRef = useRef(media)
  mRef.current = media
  useEffect(() => {
    const v = ref.current
    if (!v || !url) return
    const expected = () => {
      const m = mRef.current
      let pos = m.playing ? m.offset + (Date.now() - m.startedAt) / 1000 : m.offset
      if (v.duration && isFinite(v.duration)) pos = m.loop ? pos % v.duration : Math.min(pos, v.duration - 0.05)
      return Math.max(0, pos)
    }
    const sync = () => {
      const m = mRef.current
      if (!v.duration) return
      const exp = expected()
      if (Math.abs(v.currentTime - exp) > 0.35) v.currentTime = exp
      if (m.playing && v.paused && !(v.ended && !m.loop)) v.play().catch(() => {})
      if (!m.playing && !v.paused) v.pause()
    }
    v.addEventListener('loadedmetadata', sync)
    const iv = setInterval(sync, 1000)
    sync()
    return () => {
      clearInterval(iv)
      v.removeEventListener('loadedmetadata', sync)
    }
  }, [url, media.nonce, media.playing, media.loop, media.offset, media.startedAt])
  useEffect(() => {
    if (ref.current) ref.current.volume = media.volume
  }, [media.volume])
  return (
    <div style={{ ...fill, background: '#000' }}>
      {url && <video ref={ref} src={url} loop={media.loop} muted={!audible} playsInline autoPlay style={{ ...fill, objectFit: contain ? 'contain' : 'cover' }} />}
    </div>
  )
}

function CaptureView({ nonce, crop }: { nonce: number; crop?: Crop }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [ok, setOk] = useState(true)
  useEffect(() => {
    let cur: MediaStream | null = null
    const attach = () => {
      const s = getCaptureStream()
      if (s !== cur && ref.current) {
        cur = s
        ref.current.srcObject = s
        if (s) ref.current.play().catch(() => {})
      }
      setOk(!!s)
    }
    attach()
    const iv = setInterval(attach, 1000)
    return () => clearInterval(iv)
  }, [nonce])
  return (
    <div style={{ ...fill, background: '#000' }}>
      {crop && (crop.t || crop.b || crop.l || crop.r) ? (
        <div style={{
          position: 'absolute',
          left: `${(-crop.l / (100 - crop.l - crop.r)) * 100}%`,
          top: `${(-crop.t / (100 - crop.t - crop.b)) * 100}%`,
          width: `${(100 * 100) / (100 - crop.l - crop.r)}%`,
          height: `${(100 * 100) / (100 - crop.t - crop.b)}%`,
        }}>
          <video ref={ref} muted playsInline autoPlay style={{ ...fill, objectFit: 'fill' }} />
        </div>
      ) : (
        <video ref={ref} muted playsInline autoPlay style={{ ...fill, objectFit: 'contain' }} />
      )}
      {!ok && (
        <div style={{ ...fill, display: 'grid', placeItems: 'center', color: '#fff6', fontFamily: 'Inter', fontSize: '3cqh' }}>
          Aguardando captura do PowerPoint…
        </div>
      )}
    </div>
  )
}

// ---------------- Aviso ----------------
export function AlertBar({ alert }: { alert: AlertState }) {
  return (
    <div
      className="alert-in"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        [alert.position]: 0,
        background: alert.bg,
        color: alert.color,
        fontFamily: 'Inter, sans-serif',
        fontWeight: 700,
        fontSize: '4.2cqh',
        padding: '1.6cqh 3cqh',
        overflow: 'hidden',
        whiteSpace: alert.scroll ? 'nowrap' : 'normal',
        textAlign: 'center',
        zIndex: 6,
      }}
    >
      {alert.scroll ? <div className="marquee">{alert.text}</div> : alert.text}
    </div>
  )
}

// ---------------- Composição das saídas Telão / Laterais ----------------
export function Composite({ look, snap, audible = false, preview = false, out }: { look: ResolvedLook; snap: Snapshot; audible?: boolean; preview?: boolean; out?: 'telao' | 'laterais' }) {
  const maxW = preview ? 480 : 1920
  const showText = look.lyrics && snap.text && snap.textVisible
  const showMedia = snap.media && (look.media || (snap.media.kind === 'slides' && snap.media.allScreens))
  const unit = useUnit()
  // tela de fundo padrão: quando não há tema, letra nem mídia no ar
  const showDefault = !!snap.defaultBg && !look.theme && !showText && !showMedia
  // Esc: fundo padrão por cima do tema (a câmera continua por cima de tudo)
  const forceDefault = !!snap.defaultBg && !!snap.bgDefault && !showText && !showMedia
  return (
    <div ref={unit.ref} className="out-root" style={{ ...fill, background: '#000', overflow: 'hidden', isolation: 'isolate', containerType: 'size', ['--u' as any]: unit.u }}>
      {/* fundo: tema, ou a tela de fundo padrão quando não há nada no ar — troca com fade de 1,5s */}
      <Crossfade k={forceDefault ? 'default' : look.theme ? 'th:' + look.theme.id : showDefault ? 'default' : 'none'} z={1}>
        {forceDefault ? (
          <MediaVisual mediaId={snap.defaultBg!.mediaId} kind={snap.defaultBg!.kind} fit="fill" thumb={false} />
        ) : look.theme ? (
          <>
            <VisualView visual={look.theme.visual} maxW={maxW} />
            {look.theme.dim > 0 && <div style={{ ...fill, background: `rgba(0,0,0,${look.theme.dim})` }} />}
          </>
        ) : showDefault ? (
          <MediaVisual mediaId={snap.defaultBg!.mediaId} kind={snap.defaultBg!.kind} fit="fill" thumb={false} />
        ) : null}
      </Crossfade>
      <Crossfade k={look.overlay && !forceDefault ? 'ov:' + look.overlay.id : 'none'} z={2}>
        {look.overlay && !forceDefault && (
          <div style={{ ...fill, mixBlendMode: look.overlay.blend as any, opacity: look.overlay.opacity * look.overlayOpacity, transition: 'opacity 1.5s' }}>
            <VisualView visual={look.overlay.visual} maxW={maxW} />
          </div>
        )}
      </Crossfade>
      <Crossfade k={look.camera.enabled ? 'cam' : 'none'} z={3}>
        {look.camera.enabled && <CameraFeed cam={look.camera} deviceId={snap.cameraDeviceId} />}
      </Crossfade>
      <Crossfade k={showText ? 'txt:' + look.style.id : 'none'} z={4} ms={700}>
        {showText && <TextBlock style={look.style} text={snap.text!.text} reference={snap.text!.reference} k={snap.text!.key} />}
      </Crossfade>
      {showMedia && (
        <div style={{ ...fill, zIndex: 5 }}>
          <MediaLayer media={snap.media!} audible={audible} crop={snap.captureCrop} />
        </div>
      )}
      {snap.alert.visible && snap.alert.text && (!out || snap.alert.outputs[out]) && <AlertBar alert={snap.alert} />}
      {snap.black && <div style={{ ...fill, background: '#000', zIndex: 9 }} />}
    </div>
  )
}

// ---------------- Saída da Live (OBS) ----------------
export function LiveComposite({ snap }: { snap: Snapshot }) {
  const show = snap.text && snap.textVisible && !snap.black
  const { ref, u } = useUnit()
  return (
    <div ref={ref} style={{ ...fill, background: snap.liveChroma ? '#00ff00' : 'transparent', overflow: 'hidden', containerType: 'size', ['--u' as any]: u }}>
      {show && <TextBlock style={snap.liveStyle} text={snap.text!.text} reference={snap.text!.reference} k={snap.text!.key} />}
    </div>
  )
}
