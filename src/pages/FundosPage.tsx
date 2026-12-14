import { useEffect, useRef, useState } from 'react'
import { Plus, Upload, Sparkles, Pencil, Copy, Trash2, Loader2, Layers, Image as ImageIcon, Check } from 'lucide-react'
import { useStore, setState, actions, getState } from '../core/store'
import type { Theme, Overlay, Visual, ShaderParams } from '../core/types'
import { useUI, setUI, toast } from '../ui/uiStore'
import { Btn, Modal, useContextMenu } from '../ui/common'
import { VisualView } from '../render/Layers'
import { ShaderCanvas } from '../render/ShaderCanvas'
import { SHADER_LABELS } from '../render/shaders'
import { uid } from '../core/defaults'
import { Studio, START_PARAMS, glassOf, BLENDS } from './BgStudio'
import { VisualEditor } from './LibraryPage'
import { useVisualImport } from '../ui/importVisual'
import { aiBackground, aiImage, aiReady, canMakeImages, chromaKeyGreen, defaultAi, type AiBgOption } from '../core/ai'
import { importMediaFiles } from '../core/files'

type Kind = 'theme' | 'overlay'

/** Fundos: galeria de temas e de sobreposições, com criar, importar e criar com IA */
export function FundosPage() {
  const tab = useUI((u) => u.fundosTab)
  const [studio, setStudio] = useState<{ kind: Kind; item: Theme | Overlay | null } | null>(null)
  if (studio) return <Studio key={studio.item?.id ?? 'novo'} kind={studio.kind} item={studio.item} onClose={() => setStudio(null)} />
  return (
    <div className="fundos-page">
      <nav className="pg-modes">
        <button className={tab === 'themes' ? 'on' : ''} onClick={() => setUI({ fundosTab: 'themes' })}><ImageIcon size={14} /> Fundos</button>
        <button className={tab === 'overlays' ? 'on' : ''} onClick={() => setUI({ fundosTab: 'overlays' })}><Layers size={14} /> Sobreposições</button>
      </nav>
      <Gallery key={tab} kind={tab === 'themes' ? 'theme' : 'overlay'} openStudio={(item) => setStudio({ kind: tab === 'themes' ? 'theme' : 'overlay', item })} />
    </div>
  )
}

const visualLabel = (v: Visual) => {
  const g = glassOf(v)
  const base = v.type === 'shader' ? SHADER_LABELS[v.shader] : v.type === 'media' ? (v.kind === 'video' ? 'Vídeo' : 'Imagem') : v.type === 'gradient' ? 'Degradê' : v.type === 'color' ? 'Cor' : 'Nada'
  return base + (g ? ' + vidro' : '')
}

/** Só renderiza o visual ao vivo quando o card aparece na tela */
function LiveCard({ visual, dim, under, blend, opacity }: { visual: Visual; dim?: number; under?: Visual | null; blend?: string; opacity?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [vis, setVis] = useState(false)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setVis(e.isIntersecting), { rootMargin: '100px' })
    io.observe(ref.current!)
    return () => io.disconnect()
  }, [])
  return (
    <div ref={ref} className="fd-thumb">
      {vis && (
        <div style={{ position: 'absolute', inset: 0, isolation: 'isolate', background: '#000' }}>
          {under && <VisualView visual={under} quality="thumb" maxW={360} />}
          <div style={{ position: 'absolute', inset: 0, mixBlendMode: (blend ?? 'normal') as any, opacity: opacity ?? 1 }}>
            <VisualView visual={visual} quality="thumb" maxW={360} />
          </div>
          {!!dim && <div style={{ position: 'absolute', inset: 0, background: `rgba(0,0,0,${dim})` }} />}
        </div>
      )}
    </div>
  )
}

function Gallery({ kind, openStudio }: { kind: Kind; openStudio: (item: Theme | Overlay | null) => void }) {
  const isOv = kind === 'overlay'
  const items = useStore((s) => (isOv ? s.overlays : s.themes)) as (Theme | Overlay)[]
  const liveId = useStore((s) => (isOv ? s.live.overlayId : s.live.themeId))
  const liveTheme = useStore((s) => s.themes.find((t) => t.id === s.live.themeId) ?? null)
  const [legacy, setLegacy] = useState<Theme | Overlay | null>(null)
  const [ai, setAi] = useState(false)
  const ctx = useContextMenu()

  const saveItem = (it: Theme | Overlay) =>
    setState((s) => {
      const key = isOv ? 'overlays' : 'themes'
      const arr = s[key] as (Theme | Overlay)[]
      return { ...s, [key]: arr.some((x) => x.id === it.id) ? arr.map((x) => (x.id === it.id ? it : x)) : [...arr, it] }
    })
  const remove = (it: Theme | Overlay) => {
    if (!confirm(`Excluir "${it.name}"?`)) return
    setState((s) => (isOv ? { ...s, overlays: s.overlays.filter((x) => x.id !== it.id) } : { ...s, themes: s.themes.filter((x) => x.id !== it.id) }))
  }
  const edit = (it: Theme | Overlay) => (it.visual.type === 'shader' || it.visual.type === 'media' ? openStudio(structuredClone(it)) : setLegacy(structuredClone(it)))
  const goLive = (it: Theme | Overlay) => (isOv ? actions.setOverlay(liveId === it.id ? null : it.id) : actions.setTheme(it.id))

  // importar: cria o fundo/sobreposição na hora e abre no estúdio para ajustar
  const imp = useVisualImport((m, f) => {
    const visual: Visual = { type: 'media', mediaId: m.id, kind: m.kind as 'image' | 'video', fit: 'cover' }
    const it: Theme | Overlay = isOv
      ? { id: uid(), name: m.name, visual, blend: /png|gif|webp/i.test(f.type || f.name) ? 'normal' : 'screen', opacity: 1 }
      : { id: uid(), name: m.name, visual, dim: 0 }
    saveItem(it)
    toast(isOv ? 'Sobreposição criada — ajuste a mesclagem' : 'Fundo criado')
    openStudio(it)
  })

  return (
    <div className="fd-body">
      <div className="fd-toolbar">
        <Btn kind="primary" icon={Plus} onClick={() => openStudio(null)}>{isOv ? 'Criar sobreposição' : 'Criar fundo'}</Btn>
        <Btn icon={imp.busy ? Loader2 : Upload} disabled={imp.busy} onClick={imp.pick}>Importar imagem, GIF ou vídeo</Btn>
        <Btn icon={Sparkles} onClick={() => setAi(true)}>Criar com IA</Btn>
        <span className="hint">
          {isOv
            ? 'Sobreposição = camada por cima do fundo (luzes, partículas, texturas, PNG sem fundo), com modo de mesclagem.'
            : 'Fundo = o que fica atrás da letra. Clique para pôr no ar; botão direito para mais opções.'}
        </span>
      </div>
      <div
        className="fd-grid"
        onDragOver={(e) => e.dataTransfer.types.includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          const f = e.dataTransfer.files[0]
          if (f) {
            e.preventDefault()
            e.stopPropagation()
            imp.drop(f)
          }
        }}
      >
        {items.map((it) => (
          <div
            key={it.id}
            className={'fd-card' + (liveId === it.id ? ' live' : '')}
            onContextMenu={(e) =>
              ctx.open(e, [
                { label: 'Editar', onClick: () => edit(it) },
                { label: liveId === it.id && isOv ? 'Tirar do ar' : 'Pôr no ar', onClick: () => goLive(it) },
                { label: 'Duplicar', onClick: () => saveItem({ ...structuredClone(it), id: uid(), name: it.name + ' (cópia)' }) },
                { label: 'Renomear', onClick: () => { const n = prompt('Nome', it.name); if (n?.trim()) saveItem({ ...it, name: n.trim() }) } },
                { label: 'Excluir', danger: true, onClick: () => remove(it) },
              ])
            }
          >
            <button className="fd-card-img" onClick={() => goLive(it)} title={liveId === it.id ? 'No ar' : 'Pôr no ar'}>
              <LiveCard visual={it.visual} dim={'dim' in it ? it.dim : 0} under={isOv ? liveTheme?.visual : null} blend={'blend' in it ? it.blend : undefined} opacity={'opacity' in it ? it.opacity : undefined} />
              {liveId === it.id && <span className="fd-live">NO AR</span>}
            </button>
            <div className="fd-card-info">
              <div>
                <b>{it.name}</b>
                <small>{visualLabel(it.visual)}{'blend' in it ? ' · ' + (BLENDS.find((b) => b.id === it.blend)?.label ?? it.blend) : ''}</small>
              </div>
              <button className="icon-btn" title="Editar" onClick={() => edit(it)}><Pencil size={14} /></button>
              <button className="icon-btn" title="Duplicar" onClick={() => saveItem({ ...structuredClone(it), id: uid(), name: it.name + ' (cópia)' })}><Copy size={14} /></button>
              <button className="icon-btn" title="Excluir" onClick={() => remove(it)}><Trash2 size={14} /></button>
            </div>
          </div>
        ))}
        <button className="fd-card fd-new" onClick={() => openStudio(null)}>
          <Plus size={22} strokeWidth={1.5} />
          <span>{isOv ? 'Criar sobreposição' : 'Criar fundo'}</span>
          <small className="hint">ou arraste um arquivo para cá</small>
        </button>
      </div>
      {legacy && <VisualEditor item={legacy} kind={kind} onClose={() => setLegacy(null)} onSave={(it) => { saveItem(it); setLegacy(null) }} />}
      {ai && (isOv ? <AiOverlay onClose={() => setAi(false)} onCreated={(it) => { saveItem(it); setAi(false); openStudio(it) }} /> : <AiTheme onClose={() => setAi(false)} onPick={(it) => { setAi(false); openStudio(it) }} />)}
      {imp.node}
      {ctx.node}
    </div>
  )
}

// ---------- IA: fundo animado ----------
const optToVisual = (o: AiBgOption): Visual => {
  const n = (x: number, a: number, b: number) => Math.min(b, Math.max(a, Number.isFinite(x) ? x : a))
  const hex = (h: string, d: string) => (/^#[0-9a-f]{6}$/i.test(h) ? h : d)
  const params: ShaderParams = {
    ...START_PARAMS,
    colorA: hex(o.colorA, '#05030a'), colorB: hex(o.colorB, '#5b2bd9'), colorC: hex(o.colorC, '#ffb36b'),
    speed: n(o.speed, 0.05, 1.5), intensity: n(o.intensity, 0.3, 2), scale: n(o.scale, 0.4, 2.5), origin: [0, 0.5, 1].reduce((a, b) => (Math.abs(b - o.origin) < Math.abs(a - o.origin) ? b : a)),
    warp: o.base === 'sol' ? 0 : 0.15, grain: 0, glow: n(o.glow, 0, 1), contrast: n(o.contrast, 0.6, 1.8), vignette: n(o.vignette, 0, 1), dark: n(o.dark, 0, 0.8),
    glass: o.glass === 'nenhum' ? undefined : { type: o.glass, width: n(o.glassWidth, 0.3, 3), strength: n(o.glassStrength, 0.1, 1.5), origin: [0, 0.5, 1].reduce((a, b) => (Math.abs(b - o.glassOrigin) < Math.abs(a - o.glassOrigin) ? b : a)) },
  }
  return { type: 'shader', shader: o.base, params }
}

const BG_IDEAS = ['Roxo profundo, calmo, com vidro circular embaixo', 'Pôr do sol dourado e elegante', 'Azul e verde como aurora, bem suave', 'Vinho e dourado com colunas de vidro', 'Laranja vibrante para louvor animado']

function AiTheme({ onClose, onPick }: { onClose: () => void; onPick: (t: Theme) => void }) {
  const aiCfg = useStore((s) => ({ ...defaultAi(), ...s.settings.ai }))
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [opts, setOpts] = useState<AiBgOption[]>([])
  const run = async () => {
    setBusy(true)
    setErr('')
    try {
      setOpts(await aiBackground(aiCfg, q))
    } catch (e: any) {
      setErr(e?.message || String(e))
    }
    setBusy(false)
  }
  const ready = aiReady(aiCfg)
  return (
    <Modal title="Criar fundo com IA" onClose={onClose} wide footer={<><span className="hint" style={{ marginRight: 'auto' }}>A IA escolhe o gerador, as cores e o vidro. Depois você ajusta no estúdio.</span><Btn onClick={onClose}>Fechar</Btn><Btn kind="primary" icon={busy ? Loader2 : Sparkles} disabled={!ready || busy || !q.trim()} onClick={run}>{opts.length ? 'Gerar outras' : 'Gerar 3 opções'}</Btn></>}>
      {!ready && <div className="help-box warn">Ative a IA em <b>Ajustes → IA dos slides</b>.</div>}
      <label className="field"><span>Como você quer o fundo?</span>
        <textarea rows={3} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ex.: roxo profundo e calmo, com vidro circular saindo de baixo, para a ministração" onKeyDown={(e) => e.key === 'Enter' && (e.metaKey || e.ctrlKey) && run()} />
      </label>
      <div className="row wrap" style={{ marginTop: 6 }}>
        {BG_IDEAS.map((i) => <button key={i} className="chip" onClick={() => setQ(i)}>{i}</button>)}
      </div>
      {err && <div className="help-box warn">{err}</div>}
      {opts.length > 0 && (
        <div className="ai-opts">
          {opts.map((o, i) => {
            const v = optToVisual(o)
            return (
              <button key={i} className="studio-tile" onClick={() => onPick({ id: uid(), name: o.name || 'Fundo IA', visual: v, dim: 0 })}>
                <div className="studio-tile-img big">{v.type === 'shader' && <ShaderCanvas name={v.shader} params={v.params} maxW={480} />}</div>
                <span>{o.name} · {SHADER_LABELS[o.base]}{o.glass !== 'nenhum' ? ' + vidro' : ''}</span>
              </button>
            )
          })}
        </div>
      )}
    </Modal>
  )
}

// ---------- IA: sobreposição (imagem gerada pelo Gemini) ----------
type OvMode = 'recorte' | 'luz' | 'inteira'
const OV_MODES: { id: OvMode; label: string; hint: string }[] = [
  { id: 'recorte', label: 'PNG sem fundo', hint: 'objeto recortado por cima do fundo (cruz, pomba, moldura, flores…)' },
  { id: 'luz', label: 'Luz e brilho', hint: 'luzes, partículas, poeira — o preto some (modo Tela)' },
  { id: 'inteira', label: 'Imagem inteira', hint: 'textura ou foto que se mistura com o fundo (Sobrepor)' },
]
const OV_SUFFIX: Record<OvMode, string> = {
  recorte: 'Isolated subject centered on a perfectly flat, uniform pure green (#00FF00) chroma key background. No shadows on the background, no green on the subject, no text.',
  luz: 'Light effect only, on a pure solid black background (#000000), nothing else in the frame, no text. Glowing, high contrast, suitable as a screen-blend overlay.',
  inteira: 'Full-frame texture, no text, no watermark.',
}

function AiOverlay({ onClose, onCreated }: { onClose: () => void; onCreated: (o: Overlay) => void }) {
  const aiCfg = useStore((s) => ({ ...defaultAi(), ...s.settings.ai }))
  const [q, setQ] = useState('')
  const [mode, setMode] = useState<OvMode>('luz')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [img, setImg] = useState<{ url: string; blob: Blob } | null>(null)
  const run = async () => {
    setBusy(true)
    setErr('')
    setImg(null)
    try {
      const url = await aiImage(aiCfg, `${q.trim()}. ${OV_SUFFIX[mode]}`, '16:9')
      const blob = mode === 'recorte' ? await chromaKeyGreen(url) : await (await fetch(url)).blob()
      setImg({ url: URL.createObjectURL(blob), blob })
    } catch (e: any) {
      setErr(e?.message || String(e))
    }
    setBusy(false)
  }
  const use = async () => {
    if (!img) return
    const ext = mode === 'recorte' ? 'png' : img.blob.type.includes('jpeg') ? 'jpg' : 'png'
    const name = (q.trim().slice(0, 40) || 'Sobreposição IA')
    const [m] = await importMediaFiles([new File([img.blob], `${name}.${ext}`, { type: img.blob.type || 'image/png' })])
    if (!m) return toast('Não consegui salvar a imagem')
    onCreated({ id: uid(), name, visual: { type: 'media', mediaId: m.id, kind: 'image', fit: 'cover' }, blend: mode === 'luz' ? 'screen' : mode === 'inteira' ? 'overlay' : 'normal', opacity: mode === 'inteira' ? 0.6 : 1 })
  }
  const can = canMakeImages(aiCfg)
  const liveTheme = getState().themes.find((t) => t.id === getState().live.themeId)
  return (
    <Modal
      title="Criar sobreposição com IA"
      onClose={onClose}
      wide
      footer={
        <>
          <span className="hint" style={{ marginRight: 'auto' }}>Gerado pelo Gemini (imagem). O plano grátis gera poucas imagens por dia.</span>
          <Btn onClick={onClose}>Fechar</Btn>
          <Btn icon={busy ? Loader2 : Sparkles} disabled={!can || busy || !q.trim()} onClick={run}>{img ? 'Gerar outra' : 'Gerar'}</Btn>
          <Btn kind="primary" icon={Check} disabled={!img} onClick={use}>Usar esta</Btn>
        </>
      }
    >
      {!can && <div className="help-box warn">Gerar imagens precisa da <b>chave do Gemini</b> (Ajustes → IA dos slides).</div>}
      <div className="row wrap" style={{ marginBottom: 10 }}>
        {OV_MODES.map((m) => (
          <button key={m.id} className={'blend-opt' + (mode === m.id ? ' on' : '')} onClick={() => setMode(m.id)} style={{ flex: 1 }}>
            <b>{m.label}</b>
            <small>{m.hint}</small>
          </button>
        ))}
      </div>
      <label className="field"><span>O que criar?</span>
        <textarea rows={2} value={q} onChange={(e) => setQ(e.target.value)} placeholder={mode === 'recorte' ? 'Ex.: uma cruz de madeira rústica no lado direito' : mode === 'luz' ? 'Ex.: raios de luz dourada vindo do alto, partículas de poeira' : 'Ex.: textura de papel antigo'} />
      </label>
      {err && <div className="help-box warn">{err}</div>}
      {busy && <div className="rc-loading"><Loader2 className="spin" size={20} /><b>Gerando a imagem…</b></div>}
      {img && (
        <div className="preview-box ai-ov-prev" style={{ aspectRatio: '16/9' }}>
          <div style={{ position: 'absolute', inset: 0, isolation: 'isolate', background: '#000' }}>
            {liveTheme && <VisualView visual={liveTheme.visual} maxW={900} />}
            <img src={img.url} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'fill', mixBlendMode: mode === 'luz' ? 'screen' : mode === 'inteira' ? 'overlay' : 'normal', opacity: mode === 'inteira' ? 0.6 : 1 }} />
          </div>
        </div>
      )}
    </Modal>
  )
}

