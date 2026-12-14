import { useMemo, useState } from 'react'
import { Shuffle, Save, Play, ArrowLeft, Upload } from 'lucide-react'
import { useStore, useSnapshot, setState, actions, findStyle, getState } from '../core/store'
import type { ShaderName, ShaderParams, Snapshot, ResolvedLook, Theme, Overlay, Visual, GlassFx, BlendMode } from '../core/types'
import { Btn, Slider, ColorField, Toggle } from '../ui/common'
import { Composite } from '../render/Layers'
import { ShaderCanvas } from '../render/ShaderCanvas'
import { SHADER_LABELS, STUDIO_SHADERS, OVERLAY_SHADERS, STILL_SHADERS, ORIGIN_SHADERS } from '../render/shaders'
import { uid, defaultCamera } from '../core/defaults'
import { toast } from '../ui/uiStore'
import { useVisualImport } from '../ui/importVisual'

export const PALETTES: { name: string; c: [string, string, string] }[] = [
  { name: 'Brasa', c: ['#0b0503', '#ff6a1a', '#ffd29a'] },
  { name: 'Oceano', c: ['#020a14', '#1677ff', '#6ee7ff'] },
  { name: 'Aurora', c: ['#030a10', '#21d19f', '#7c5cff'] },
  { name: 'Ouro', c: ['#0a0702', '#c8932a', '#fff1c1'] },
  { name: 'Rosa', c: ['#0d0309', '#e0457b', '#ffc4a8'] },
  { name: 'Púrpura', c: ['#08030f', '#8b3dff', '#ff5fd2'] },
  { name: 'Floresta', c: ['#020a05', '#1f9d55', '#c6f68d'] },
  { name: 'Gelo', c: ['#05080c', '#8fb3d9', '#ffffff'] },
  { name: 'Vinho', c: ['#060309', '#99244f', '#ffcf8a'] },
  { name: 'Mono', c: ['#050505', '#8a8a8a', '#ffffff'] },
]

export const START_PARAMS: ShaderParams = {
  colorA: '#060309', colorB: '#99244f', colorC: '#ffcf8a',
  speed: 0.5, intensity: 1, scale: 1,
  warp: 0.2, grain: 0, glow: 0.2, contrast: 1.1, vignette: 0.4, dark: 0, tint: '#ffffff', tintAmt: 0,
}
const OVERLAY_START: ShaderParams = { ...START_PARAMS, colorA: '#000000', colorB: '#ffffff', colorC: '#ffd27a', warp: 0, vignette: 0, contrast: 1, glow: 0 }

/** Modos de mesclagem com nomes do Photoshop/Canva em português */
export const BLENDS: { id: BlendMode; label: string; hint: string }[] = [
  { id: 'normal', label: 'Normal', hint: 'por cima, como está' },
  { id: 'screen', label: 'Tela', hint: 'o preto some; bom para luzes e partículas' },
  { id: 'overlay', label: 'Sobrepor', hint: 'mistura contraste e cor' },
  { id: 'soft-light', label: 'Luz suave', hint: 'sobrepor mais delicado' },
  { id: 'multiply', label: 'Multiplicar', hint: 'o branco some; escurece' },
  { id: 'lighten', label: 'Clarear', hint: 'fica o mais claro dos dois' },
  { id: 'darken', label: 'Escurecer', hint: 'fica o mais escuro dos dois' },
  { id: 'color-dodge', label: 'Subexpor cor', hint: 'brilho forte' },
  { id: 'hard-light', label: 'Luz forte', hint: 'contraste forte' },
  { id: 'luminosity', label: 'Luminosidade', hint: 'só a luz, sem a cor' },
]

const GLASS_DEFAULT: GlassFx = { type: 'colunas', width: 1, strength: 0.8, origin: 0.5 }

type Kind = 'theme' | 'overlay'
type Step = 'visual' | 'cor' | 'vidro' | 'acabamento' | 'mescla' | 'movimento'

const rnd = (a: number, b: number) => a + Math.random() * (b - a)
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)]

export const glassOf = (v: Visual): GlassFx | undefined => (v.type === 'shader' ? v.params.glass : v.type === 'media' ? v.glass : undefined)
export function withGlass(v: Visual, g: GlassFx | undefined): Visual {
  if (v.type === 'shader') return { ...v, params: { ...v.params, glass: g } }
  if (v.type === 'media') return { ...v, glass: g }
  return v
}

/** Estúdio: cria/edita um fundo (tema) ou uma sobreposição. */
export function Studio({ kind, item, onClose }: { kind: Kind; item: Theme | Overlay | null; onClose: () => void }) {
  const styles = useStore((s) => s.styles)
  const themes = useStore((s) => s.themes)
  const media = useStore((s) => s.media.filter((m) => m.kind === 'image' || m.kind === 'video'))
  const liveThemeId = useStore((s) => s.live.themeId)
  const snap = useSnapshot()
  const isOv = kind === 'overlay'

  const [editingId, setEditingId] = useState<string | null>(item?.id ?? null)
  const [name, setName] = useState(item?.name ?? '')
  const [visual, setVisual] = useState<Visual>(() =>
    item && (item.visual.type === 'shader' || item.visual.type === 'media')
      ? structuredClone(item.visual)
      : { type: 'shader', shader: isOv ? 'particulas' : 'aurora', params: isOv ? OVERLAY_START : START_PARAMS },
  )
  const [dim, setDim] = useState(item && 'dim' in item ? item.dim : 0)
  const [blend, setBlend] = useState<BlendMode>(item && 'blend' in item ? item.blend : 'screen')
  const [opacity, setOpacity] = useState(item && 'opacity' in item ? item.opacity : 0.85)
  const [bgId, setBgId] = useState<string>(liveThemeId ?? themes.find((t) => t.visual.type !== 'color')?.id ?? '')
  const [withText, setWithText] = useState(false)
  const [step, setStep] = useState<Step>('visual')

  const isShader = visual.type === 'shader'
  const params: ShaderParams = visual.type === 'shader' ? visual.params : { ...START_PARAMS }
  const set = (p: Partial<ShaderParams>) => setVisual((v) => (v.type === 'shader' ? { ...v, params: { ...v.params, ...p } } : v))
  const glass = glassOf(visual)
  const setGlass = (g: GlassFx | undefined) => setVisual((v) => withGlass(v, g))
  const shader = visual.type === 'shader' ? visual.shader : null
  const still = !shader || STILL_SHADERS.includes(shader)
  const isSun = shader === 'sol'

  const steps: { id: Step; label: string }[] = [
    { id: 'visual', label: 'Visual' },
    ...(isShader ? [{ id: 'cor' as Step, label: 'Cor' }] : []),
    { id: 'vidro', label: 'Vidro' },
    ...(isOv ? [{ id: 'mescla' as Step, label: 'Mesclagem' }] : []),
    { id: 'acabamento', label: 'Acabamento' },
    ...(isShader ? [{ id: 'movimento' as Step, label: 'Movimento' }] : []),
  ]
  const curStep = steps.some((s) => s.id === step) ? step : 'visual'
  const nextStep = steps[steps.findIndex((s) => s.id === curStep) + 1]

  const imp = useVisualImport((m, f) => {
    setVisual((v) => ({ type: 'media', mediaId: m.id, kind: m.kind as 'image' | 'video', fit: 'cover', glass: glassOf(v) }))
    if (!name.trim()) setName(m.name)
    // sobreposição: PNG/GIF com transparência fica normal; foto ou vídeo (fundo preto) usa Tela
    if (isOv) setBlend(/png|gif|webp/i.test(f.type || f.name) ? 'normal' : 'screen')
    toast('Importado — ajuste e salve')
  })

  // ---------- prévia ----------
  const vis = useMemo(() => visual, [visual])
  const previewTheme = isOv ? themes.find((t) => t.id === bgId) ?? null : { id: 'studio', name: 'Estúdio', visual: vis, dim }
  const look: ResolvedLook = {
    theme: previewTheme,
    overlay: isOv ? { id: 'studio-ov', name: 'Estúdio', visual: vis, blend, opacity } : null,
    overlayOpacity: 1,
    lyrics: withText,
    style: findStyle({ styles } as any, 'st-telao'),
    camera: { ...defaultCamera(), enabled: false },
    media: false,
  }
  const fake: Snapshot = {
    ...snap,
    text: { kind: 'song', title: 'Exemplo', text: 'Santo, Santo, Santo\nDeus todo-poderoso', next: '', key: 'studio' },
    textVisible: true,
    media: null,
    black: false,
    bgDefault: false,
    alert: { ...snap.alert, visible: false },
  }

  const surprise = () => {
    const p = pick(PALETTES).c
    setVisual((v) => ({
      type: 'shader',
      shader: pick(isOv ? OVERLAY_SHADERS : STUDIO_SHADERS),
      params: {
        ...(v.type === 'shader' ? v.params : START_PARAMS),
        colorA: isOv ? '#000000' : p[0], colorB: p[1], colorC: p[2],
        speed: rnd(0.2, 0.7), intensity: rnd(0.8, 1.3), scale: rnd(0.7, 1.5), origin: pick([0, 0.5, 1]),
        warp: rnd(0, 0.4), grain: 0, glow: rnd(0, 0.4), contrast: rnd(1, 1.3), vignette: isOv ? 0 : rnd(0.2, 0.6), dark: 0, tint: '#ffffff', tintAmt: 0,
        glass: !isOv && Math.random() < 0.35 ? { ...GLASS_DEFAULT, type: pick(['colunas', 'circular'] as const), origin: pick([0, 0.5, 1]) } : undefined,
      },
    }))
  }

  const label = name.trim() || `${shader ? SHADER_LABELS[shader] : 'Imagem'} ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`
  const save = (goLive = false) => {
    let id = editingId
    const exists = id && (isOv ? getState().overlays : getState().themes).some((t) => t.id === id)
    if (!exists) id = uid()
    if (isOv) {
      const ov: Overlay = { id: id!, name: label, visual, blend, opacity }
      setState((s) => ({ ...s, overlays: exists ? s.overlays.map((t) => (t.id === id ? ov : t)) : [...s.overlays, ov] }))
      if (goLive) actions.setOverlay(id!)
    } else {
      const th: Theme = { id: id!, name: label, visual, dim }
      setState((s) => ({ ...s, themes: exists ? s.themes.map((t) => (t.id === id ? th : t)) : [...s.themes, th] }))
      if (goLive) actions.setTheme(id!)
    }
    setEditingId(id)
    setName(label)
    toast(exists ? 'Atualizado' : isOv ? 'Sobreposição salva — já está na galeria' : 'Fundo salvo — já está na galeria de Temas')
  }

  const baseShaders = isOv ? OVERLAY_SHADERS : STUDIO_SHADERS
  const tileParams = isOv ? { ...params, colorA: '#000000' } : params

  return (
    <div className="studio">
      <section className="studio-stage">
        <div className="studio-top">
          <Btn small kind="ghost" icon={ArrowLeft} onClick={onClose}>Galeria</Btn>
          <b>{editingId ? 'Editando' : isOv ? 'Nova sobreposição' : 'Novo fundo'}</b>
        </div>
        <div className="studio-preview">
          <Composite look={look} snap={fake} out="telao" />
        </div>
        <div className="studio-bar">
          <span className="hint mono">{shader ? SHADER_LABELS[shader] : visual.type === 'media' ? (visual.kind === 'video' ? 'Vídeo' : 'Imagem') : ''}{glass ? ` + vidro ${glass.type === 'circular' ? 'circular' : 'em colunas'}` : ''}{isOv ? ` · ${BLENDS.find((b) => b.id === blend)?.label}` : ''}</span>
          <div className="grow" />
          {isOv && (
            <label className="row" style={{ gap: 6 }}>
              <span className="hint">Fundo da prévia</span>
              <select value={bgId} onChange={(e) => setBgId(e.target.value)}>
                {themes.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          )}
          <Toggle label="Ver com letra" value={withText} onChange={setWithText} />
        </div>
        <div className="studio-actions">
          <input placeholder={isOv ? 'Nome da sobreposição…' : 'Nome do fundo…'} value={name} onChange={(e) => setName(e.target.value)} />
          <Btn icon={Save} onClick={() => save(false)}>{editingId ? 'Salvar alterações' : 'Salvar'}</Btn>
          <Btn kind="live" icon={Play} onClick={() => save(true)}>Salvar e pôr no ar</Btn>
        </div>
      </section>

      <aside className="studio-panel">
        <nav className="studio-steps">
          {steps.map((s, i) => (
            <button key={s.id} className={curStep === s.id ? 'on' : ''} onClick={() => setStep(s.id)}>
              <small>{String(i + 1).padStart(2, '0')}</small>
              {s.label}
            </button>
          ))}
        </nav>
        <div className="studio-body">
          {curStep === 'visual' && (
            <>
              <h5 className="studio-h">Gerador ao vivo</h5>
              <div className="studio-grid">
                {baseShaders.map((n) => (
                  <button key={n} className={'studio-tile' + (shader === n ? ' on' : '')} onClick={() => setVisual((v) => ({ type: 'shader', shader: n, params: { ...(v.type === 'shader' ? v.params : isOv ? OVERLAY_START : START_PARAMS), glass: glassOf(v) } }))}>
                    <div className="studio-tile-img"><ShaderCanvas name={n} params={{ ...tileParams, glass: undefined }} maxW={220} /></div>
                    <span>{SHADER_LABELS[n]}</span>
                  </button>
                ))}
              </div>
              <h5 className="studio-h">Imagem, GIF ou vídeo</h5>
              <div className="media-pick">
                <button className="mp add" onClick={imp.pick} title="Importar do computador"><Upload size={16} /><small>Importar</small></button>
                {media.map((m) => (
                  <button key={m.id} className={'mp' + (visual.type === 'media' && visual.mediaId === m.id ? ' on' : '')} onClick={() => setVisual((v) => ({ type: 'media', mediaId: m.id, kind: m.kind as any, fit: 'cover', glass: glassOf(v) }))} style={{ background: `#000 url(${m.thumb}) center/cover` }} title={m.name}>
                    {m.kind === 'video' && <span className="badge-r">VÍDEO</span>}
                  </button>
                ))}
              </div>
              {imp.busy && <p className="hint">Importando…</p>}
              {isShader && (
                <>
                  <h5 className="studio-h">Ajustes</h5>
                  {shader && ORIGIN_SHADERS.includes(shader) && (
                    <OriginChips label="Centro do sol" value={params.origin ?? 0} onChange={(v) => set({ origin: v })} />
                  )}
                  <Slider label={isSun ? 'Brilho do sol' : 'Intensidade'} min={isSun ? 0 : 0.2} max={2} step={0.05} value={params.intensity} onChange={(v) => set({ intensity: v })} />
                  <Slider label={isSun ? 'Tamanho do sol' : 'Tamanho / densidade'} min={0.3} max={3} step={0.05} value={params.scale} onChange={(v) => set({ scale: v })} />
                </>
              )}
            </>
          )}

          {curStep === 'cor' && isShader && (
            <>
              <h5 className="studio-h">Paletas</h5>
              <div className="studio-palettes">
                {PALETTES.map((p) => (
                  <button key={p.name} className={'pal' + (params.colorB === p.c[1] && params.colorC === p.c[2] ? ' on' : '')} onClick={() => set({ colorA: isOv ? '#000000' : p.c[0], colorB: p.c[1], colorC: p.c[2] })}>
                    <i style={{ background: `linear-gradient(135deg, ${p.c[0]} 0%, ${p.c[1]} 55%, ${p.c[2]} 100%)` }} />
                    {p.name}
                  </button>
                ))}
              </div>
              <h5 className="studio-h">Cores próprias</h5>
              <ColorField label="Fundo" value={params.colorA} onChange={(v) => set({ colorA: v })} />
              <ColorField label="Cor principal" value={params.colorB} onChange={(v) => set({ colorB: v })} />
              <ColorField label="Destaque" value={params.colorC} onChange={(v) => set({ colorC: v })} />
              {isSun && <p className="hint"><b>Destaque</b> = centro claro do sol · <b>Cor principal</b> = meio · <b>Fundo</b> = bordas escuras.</p>}
              {isOv && <p className="hint">Em sobreposição o fundo preto some no modo <b>Tela</b>.</p>}
            </>
          )}

          {curStep === 'vidro' && (
            <>
              <p className="hint">Vidro canelado por cima do {isShader ? 'gerador' : visual.type === 'media' && visual.kind === 'video' ? 'vídeo' : 'arquivo'}. Fica mais bonito com fundos que têm cor e movimento (Plasma, Gradiente, vídeos).</p>
              <div className="glass-pick">
                {([['', 'Sem vidro'], ['colunas', 'Colunas'], ['circular', 'Circular']] as const).map(([t, l]) => (
                  <button key={l} className={'studio-tile' + ((glass?.type ?? '') === t ? ' on' : '')} onClick={() => setGlass(t ? { ...GLASS_DEFAULT, ...glass, type: t } : undefined)}>
                    <div className="studio-tile-img">
                      {visual.type === 'shader' ? (
                        <ShaderCanvas name={visual.shader} params={{ ...params, glass: t ? { ...GLASS_DEFAULT, ...glass, type: t } : undefined }} maxW={220} />
                      ) : (
                        <div className="glass-ico" data-t={t} />
                      )}
                    </div>
                    <span>{l}</span>
                  </button>
                ))}
              </div>
              {glass && (
                <>
                  {glass.type === 'circular' && <OriginChips label="Centro dos círculos" value={glass.origin ?? 0.5} onChange={(v) => setGlass({ ...glass, origin: v })} />}
                  <Slider label={glass.type === 'circular' ? 'Largura dos anéis' : 'Largura das colunas'} min={0.3} max={3} step={0.05} value={glass.width} onChange={(v) => setGlass({ ...glass, width: v })} />
                  <Slider label="Força do vidro" min={0.1} max={1.5} step={0.05} value={glass.strength} onChange={(v) => setGlass({ ...glass, strength: v })} />
                </>
              )}
            </>
          )}

          {curStep === 'mescla' && isOv && (
            <>
              <p className="hint">Como a sobreposição se mistura com o fundo que estiver no ar.</p>
              <div className="blend-grid">
                {BLENDS.map((b) => (
                  <button key={b.id} className={'blend-opt' + (blend === b.id ? ' on' : '')} onClick={() => setBlend(b.id)}>
                    <b>{b.label}</b>
                    <small>{b.hint}</small>
                  </button>
                ))}
              </div>
              <Slider label="Opacidade" min={0} max={1} step={0.01} value={opacity} onChange={setOpacity} />
            </>
          )}

          {curStep === 'acabamento' && (
            <>
              {!isOv && <Slider label="Escurecer (para a letra ler melhor)" min={0} max={0.9} step={0.01} value={isShader ? params.dark ?? 0 : dim} onChange={(v) => (isShader ? set({ dark: v }) : setDim(v))} />}
              {isShader ? (
                <>
                  {!still && <Slider label="Granulação (filme)" min={0} max={1} step={0.01} value={params.grain ?? 0} onChange={(v) => set({ grain: v })} />}
                  <Slider label="Brilho (glow)" min={0} max={1} step={0.01} value={params.glow ?? 0} onChange={(v) => set({ glow: v })} />
                  <Slider label="Contraste" min={0.5} max={2} step={0.01} value={params.contrast ?? 1} onChange={(v) => set({ contrast: v })} />
                  <Slider label="Vinheta (escurecer bordas)" min={0} max={1} step={0.01} value={params.vignette ?? 0} onChange={(v) => set({ vignette: v })} />
                  <ColorField label="Tingir com a cor" value={params.tint ?? '#ffffff'} onChange={(v) => set({ tint: v })} />
                  <Slider label="Força do tom" min={0} max={1} step={0.01} value={params.tintAmt ?? 0} onChange={(v) => set({ tintAmt: v })} />
                  <div className="row wrap">
                    <button className="chip" onClick={() => set({ grain: 0, glow: 0, contrast: 1, vignette: 0, dark: 0 })}>Limpo</button>
                    <button className="chip" onClick={() => set({ glow: 0.1, contrast: 1.25, vignette: 0.55, dark: 0.1 })}>Fosco</button>
                    <button className="chip" onClick={() => set({ glow: 0.55, contrast: 1.1, vignette: 0.3, dark: 0 })}>Luminoso</button>
                    <button className="chip" onClick={() => set({ glow: 0.2, contrast: 1.4, vignette: 0.75, dark: 0.2 })}>Cinema</button>
                  </div>
                </>
              ) : (
                <p className="hint">Imagens e vídeos são esticados para encher a tela inteira.</p>
              )}
            </>
          )}

          {curStep === 'movimento' && isShader && (
            <>
              <Slider label="Velocidade" min={0} max={2} step={0.01} value={params.speed} onChange={(v) => set({ speed: v })} />
              {!still && <Slider label="Distorção (ondular)" min={0} max={1} step={0.01} value={params.warp ?? 0} onChange={(v) => set({ warp: v })} />}
              <Slider label={isSun ? 'Tamanho do sol' : 'Tamanho / densidade'} min={0.3} max={3} step={0.05} value={params.scale} onChange={(v) => set({ scale: v })} />
              <p className="hint">O fundo é gerado ao vivo, sem fim e sem emenda — não precisa exportar vídeo.</p>
            </>
          )}
        </div>
        <div className="studio-foot">
          <Btn icon={Shuffle} onClick={surprise}>Surpreenda-me</Btn>
          <div className="grow" />
          {nextStep && <Btn kind="primary" onClick={() => setStep(nextStep.id)}>{nextStep.label} →</Btn>}
        </div>
      </aside>
      {imp.node}
    </div>
  )
}

function OriginChips({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="row wrap">
        {[{ v: 0, l: 'Embaixo' }, { v: 0.5, l: 'No meio' }, { v: 1, l: 'Em cima' }].map((o) => (
          <button key={o.v} className={'chip' + (value === o.v ? ' on' : '')} onClick={() => onChange(o.v)}>{o.l}</button>
        ))}
      </div>
    </div>
  )
}

