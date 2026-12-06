import { useEffect, useState } from 'react'
import { Plus, Trash2, ImageOff, Play, Save, Loader2, Wand2, Sparkles, Settings2, ArrowUp, ArrowDown, FileDown } from 'lucide-react'
import { downloadDeckPdf } from './PrintDeck'
import { downloadDeckPptx } from '../core/deckPptx'
import { useStore, getState, setState, actions } from '../core/store'
import { setUI, select, toast } from '../ui/uiStore'
import { Btn, Modal, ColorField, FontSelect, Slider, Toggle } from '../ui/common'
import { DECK_STYLES, deckFromPptx, deckFromPdf, newDeck, deckThumb, structureSlides, type Deck, type DeckStyle, type DeckSlide, type SlideLayout } from '../core/deck'
import { aiRecreate, aiReady, defaultAi } from '../core/ai'
import { DeckSlideView } from '../render/DeckView'
import { getBuf, getPdf, getDeck } from '../render/Slides'
import { saveBlob, deleteBlob } from '../core/db'
import { uid } from '../core/defaults'
import type { MediaItem } from '../core/types'

const LAYOUTS: { id: SlideLayout; label: string }[] = [
  { id: 'capa', label: 'Capa' },
  { id: 'secao', label: 'Seção' },
  { id: 'topicos', label: 'Tópicos' },
  { id: 'versiculo', label: 'Versículo' },
  { id: 'frase', label: 'Frase' },
  { id: 'imagem', label: 'Imagem' },
  { id: 'texto', label: 'Texto' },
]

/** Volta um slide recriado para texto corrido (para a IA refazer) */
const toRaw = (s: DeckSlide): DeckSlide => ({
  title: [s.kicker, s.title].filter(Boolean).join(' — '),
  body: [s.subtitle, ...(s.items ?? []), s.verseText && `"${s.verseText}" ${s.verseRef ?? ''}`, s.body].filter(Boolean).join('\n'),
  image: s.image,
})

/** Recriar slides: a IA lê o PowerPoint/PDF do pastor e monta de novo, diagramado e com fundo escuro. */
export function Recreator({ mediaId }: { mediaId: string }) {
  const src = useStore((s) => s.media.find((m) => m.id === mediaId))
  const themes = useStore((s) => s.themes)
  const aiCfg = useStore((s) => ({ ...defaultAi(), ...s.settings.ai }))
  const [raw, setRaw] = useState<DeckSlide[] | null>(null)
  const [deck, setDeck] = useState<Deck | null>(null)
  const [err, setErr] = useState('')
  const [phase, setPhase] = useState<'lendo' | 'ia' | ''>('lendo')
  const [aiMsg, setAiMsg] = useState('')
  const [cur, setCur] = useState(0)
  const [busy, setBusy] = useState(false)
  const close = () => setUI({ recreateId: null })

  const runAi = async (rawSlides: DeckSlide[], keepStyle?: DeckStyle) => {
    setPhase('ia')
    setAiMsg('')
    try {
      const slides = await aiRecreate(getState().settings.ai ?? defaultAi(), rawSlides)
      if (!slides.length) throw new Error('a IA não devolveu slides')
      setDeck((d) => ({ ...(d ?? newDeck(src!.name, [])), slides, style: keepStyle ?? d?.style ?? structuredClone(DECK_STYLES[0]) }))
      setCur(0)
    } catch (e: any) {
      console.error(e)
      setAiMsg('A IA não conseguiu agora (' + (e?.message || e) + '). Mostrando a versão organizada sem IA.')
      setDeck((d) => d ?? newDeck(src!.name, structureSlides(rawSlides)))
    }
    setPhase('')
  }

  useEffect(() => {
    if (!src) return
    let alive = true
    ;(async () => {
      try {
        if (src.kind === 'deck') {
          const old = await getDeck(src.id)
          if (!alive) return
          if (!old) throw new Error('arquivo não encontrado')
          setDeck(structuredClone(old))
          setRaw(old.slides.map(toRaw))
          setPhase('')
          return
        }
        let r: DeckSlide[] = []
        if (src.kind === 'pdf') r = await deckFromPdf(await getPdf(src.id))
        else {
          const buf = await getBuf(src.id)
          if (buf) r = deckFromPptx(buf.slice(0))
        }
        if (!alive) return
        if (!r.length) {
          setErr('Não encontrei texto nem imagens neste arquivo. Se o slide for uma imagem só, apresente o original.')
          setPhase('')
          return
        }
        setRaw(r)
        if (aiReady(getState().settings.ai)) await runAi(r)
        else {
          setDeck(newDeck(src.name, structureSlides(r)))
          setPhase('')
        }
      } catch (e: any) {
        console.error(e)
        if (alive) {
          setErr('Não consegui ler este arquivo (' + (e?.message || e) + ').')
          setPhase('')
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [src?.id])

  if (!src) return null
  const style = deck?.style
  const slide = deck?.slides[cur]
  const setStyle = (p: Partial<DeckStyle>) => setDeck((d) => (d ? { ...d, style: { ...d.style, ...p } } : d))
  const setSlide = (p: Partial<DeckSlide>) => setDeck((d) => (d ? { ...d, slides: d.slides.map((s, i) => (i === cur ? { ...s, ...p } : s)) } : d))
  const removeSlide = () =>
    setDeck((d) => {
      if (!d || d.slides.length <= 1) return d
      const slides = d.slides.filter((_, i) => i !== cur)
      setCur((c) => Math.min(c, slides.length - 1))
      return { ...d, slides }
    })
  const addSlide = () =>
    setDeck((d) => {
      if (!d) return d
      const slides = [...d.slides]
      slides.splice(cur + 1, 0, { layout: 'topicos', title: 'Novo slide', items: ['Primeiro tópico'], body: '' })
      setCur(cur + 1)
      return { ...d, slides }
    })
  const move = (dir: -1 | 1) =>
    setDeck((d) => {
      if (!d) return d
      const j = cur + dir
      if (j < 0 || j >= d.slides.length) return d
      const slides = [...d.slides]
      ;[slides[cur], slides[j]] = [slides[j], slides[cur]]
      setCur(j)
      return { ...d, slides }
    })

  const save = async (present: boolean) => {
    if (!deck) return
    setBusy(true)
    try {
      const id = uid()
      const json = JSON.stringify(deck)
      await saveBlob(id, new Blob([json], { type: 'application/json' }))
      const name = src.kind === 'deck' ? deck.name : `${deck.name} (recriado)`
      const item: MediaItem = { id, name, kind: 'deck', thumb: deckThumb(deck), size: json.length, createdAt: Date.now() }
      const editing = src.kind === 'deck'
      setState((s) => ({
        ...s,
        media: editing ? s.media.map((m) => (m.id === src.id ? item : m)) : [item, ...s.media],
        // no culto, troca o original pelo recriado
        service: s.service.map((it) => ('mediaId' in it && it.mediaId === src.id ? ({ ...it, type: 'pptx', mediaId: id } as any) : it)),
      }))
      if (editing) deleteBlob(src.id).catch(() => {})
      const live = getState().live.media
      const wasLive = live?.mediaId === src.id
      close()
      await select({ type: 'pptx', mediaId: id })
      if (present || wasLive) actions.presentSlides(item, deck.slides.length, wasLive ? live?.slide ?? 0 : 0, live?.allScreens ?? false)
      toast(editing ? 'Apresentação atualizada' : 'Slides recriados — já trocados no culto')
    } catch (e: any) {
      toast('Erro ao salvar: ' + (e?.message || e))
    }
    setBusy(false)
  }

  const ready = aiReady(aiCfg)
  const layout = slide?.layout ?? 'texto'

  return (
    <Modal
      title={src.kind === 'deck' ? `Editar — ${src.name}` : `Recriar slides — ${src.name}`}
      onClose={close}
      wide
      footer={
        <>
          {raw && (ready ? (
            <Btn icon={phase === 'ia' ? Loader2 : Sparkles} disabled={phase !== ''} onClick={() => runAi(raw, deck?.style)} title="A IA lê tudo de novo e refaz os slides">Refazer com IA</Btn>
          ) : (
            <Btn icon={Settings2} onClick={() => { close(); setUI({ page: 'settings' }) }}>Ativar IA</Btn>
          ))}
          <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPptx(deck, src.kind === 'deck' ? deck.name : `${deck.name} (recriado)`).catch((e) => toast('Erro ao gerar PPTX: ' + (e?.message || e)))} title="Baixa em PowerPoint editável">Baixar PPTX</Btn>
          <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPdf({ ...deck, name: src.kind === 'deck' ? deck.name : `${deck.name} (recriado)` })} title="Baixa os slides como estão agora, em PDF">Baixar PDF</Btn>
          <span className="hint" style={{ marginRight: 'auto' }}>O original continua em Arquivos.</span>
          <Btn onClick={close}>Cancelar</Btn>
          <Btn icon={busy ? Loader2 : Save} disabled={!deck || busy || phase !== ''} onClick={() => save(false)}>Salvar</Btn>
          <Btn kind="live" icon={Play} disabled={!deck || busy || phase !== ''} onClick={() => save(true)}>Salvar e apresentar</Btn>
        </>
      }
    >
      {err && <div className="help-box warn">{err}</div>}
      {!ready && deck && !err && (
        <div className="help-box">Sem IA, o app só reorganiza o texto. Para <b>resumir em tópicos e tirar o que sobra</b>, ative em <b>Ajustes → IA dos slides</b> (Claude ou Gemini grátis).</div>
      )}
      {aiMsg && <div className="help-box warn">{aiMsg}</div>}
      {phase !== '' && !err && (
        <div className="rc-loading">
          <Loader2 className="spin" size={22} />
          <b>{phase === 'ia' ? 'A IA está lendo a pregação e montando os slides…' : 'Lendo os slides…'}</b>
          {phase === 'ia' && <span className="hint">Leva uns segundos. Versículos ficam como estão; o resto vira tópicos.</span>}
        </div>
      )}
      {deck && style && slide && phase === '' && (
        <div className="recreator">
          <div className="rc-list">
            {deck.slides.map((s, i) => (
              <button key={i} className={'rc-thumb' + (i === cur ? ' on' : '')} onClick={() => setCur(i)}>
                <span className="rc-num">{i + 1}</span>
                <div className="rc-frame"><DeckSlideView slide={s} style={style} maxW={240} /></div>
              </button>
            ))}
            <Btn small icon={Plus} onClick={addSlide}>Novo slide</Btn>
          </div>

          <div className="rc-main">
            <div className="rc-frame big"><DeckSlideView slide={slide} style={style} maxW={1280} /></div>
            <div className="rc-edit">
              <div className="row wrap">
                {LAYOUTS.map((l) => (
                  <button key={l.id} className={'chip' + (layout === l.id ? ' on' : '')} onClick={() => setSlide({ layout: l.id })}>{l.label}</button>
                ))}
              </div>
              <div className="rc-fields">
                <label className="field"><span>Rótulo (pequeno, acima)</span><input value={slide.kicker ?? ''} onChange={(e) => setSlide({ kicker: e.target.value })} placeholder="ex.: PONTO 1" /></label>
                <label className="field grow2"><span>{layout === 'versiculo' ? 'Título (opcional, ex.: Leitura)' : 'Título'}</span><input value={slide.title} onChange={(e) => setSlide({ title: e.target.value })} /></label>
                <label className="field"><span>Palavra em destaque</span><input value={slide.highlight ?? ''} onChange={(e) => setSlide({ highlight: e.target.value })} placeholder="uma palavra do título" /></label>
              </div>
              {layout === 'topicos' && (
                <label className="field"><span>Tópicos — um por linha</span>
                  <textarea rows={5} value={(slide.items ?? []).join('\n')} onChange={(e) => setSlide({ items: e.target.value.split('\n') })} onBlur={(e) => setSlide({ items: e.target.value.split('\n').map((x) => x.trim()).filter(Boolean) })} />
                </label>
              )}
              {layout === 'versiculo' && (
                <div className="rc-fields">
                  <label className="field grow2"><span>Versículo</span><textarea rows={4} value={slide.verseText ?? ''} onChange={(e) => setSlide({ verseText: e.target.value })} /></label>
                  <label className="field"><span>Referência</span><input value={slide.verseRef ?? ''} onChange={(e) => setSlide({ verseRef: e.target.value })} placeholder="João 3:16" /></label>
                </div>
              )}
              {layout !== 'versiculo' && layout !== 'imagem' && (
                <label className="field"><span>{layout === 'texto' ? 'Texto' : 'Linha de apoio (opcional)'}</span>
                  <textarea rows={layout === 'texto' ? 4 : 2} value={slide.subtitle ?? ''} onChange={(e) => setSlide({ subtitle: e.target.value })} />
                </label>
              )}
              <div className="row">
                <button className="icon-btn" title="Mover para cima" disabled={cur === 0} onClick={() => move(-1)}><ArrowUp size={14} /></button>
                <button className="icon-btn" title="Mover para baixo" disabled={cur === deck.slides.length - 1} onClick={() => move(1)}><ArrowDown size={14} /></button>
                {slide.image && <Btn small icon={ImageOff} onClick={() => setSlide({ image: undefined })}>Tirar imagem</Btn>}
                <Btn small kind="danger" icon={Trash2} disabled={deck.slides.length <= 1} onClick={removeSlide}>Apagar slide</Btn>
                <span className="hint" style={{ marginLeft: 'auto' }}>slide {cur + 1} de {deck.slides.length}</span>
              </div>
            </div>
          </div>

          <aside className="rc-side">
            <h5 className="studio-h"><Wand2 size={13} /> Estilo</h5>
            <div className="rc-styles">
              {DECK_STYLES.map((st) => (
                <button key={st.id} className={'rc-style' + (style.id === st.id ? ' on' : '')} onClick={() => setStyle({ ...structuredClone(st) })}>
                  <div className="rc-frame"><DeckSlideView slide={slide} style={st} maxW={240} /></div>
                  <span>{st.name}</span>
                </button>
              ))}
            </div>
            <h5 className="studio-h">Ajustes</h5>
            <ColorField label="Cor de destaque" value={style.accent} onChange={(v) => setStyle({ accent: v })} />
            <ColorField label="Cor do título" value={style.titleColor} onChange={(v) => setStyle({ titleColor: v })} />
            <ColorField label="Cor do texto" value={style.textColor} onChange={(v) => setStyle({ textColor: v })} />
            <label className="field"><span>Fonte do título</span><FontSelect value={style.titleFont} onChange={(v) => setStyle({ titleFont: v })} /></label>
            <label className="field"><span>Fonte do texto</span><FontSelect value={style.font} onChange={(v) => setStyle({ font: v })} /></label>
            <div className="row wrap">
              <button className={'chip' + (style.align === 'left' ? ' on' : '')} onClick={() => setStyle({ align: 'left' })}>À esquerda</button>
              <button className={'chip' + (style.align === 'center' ? ' on' : '')} onClick={() => setStyle({ align: 'center' })}>Centralizado</button>
            </div>
            <Toggle label="Título em MAIÚSCULAS" value={style.upperTitle} onChange={(v) => setStyle({ upperTitle: v })} />
            <Slider label="Escurecer o fundo" min={0} max={0.85} step={0.01} value={style.dim} onChange={(v) => setStyle({ dim: v })} />
            <label className="field">
              <span>Usar um fundo da biblioteca</span>
              <select value="" onChange={(e) => { const t = themes.find((x) => x.id === e.target.value); if (t) setStyle({ bg: structuredClone(t.visual), dim: Math.max(style.dim, 0.35) }) }}>
                <option value="">Escolher tema…</option>
                {themes.filter((t) => t.visual.type !== 'none').map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          </aside>
        </div>
      )}
    </Modal>
  )
}
