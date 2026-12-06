import { useEffect, useState } from 'react'
import { Plus, Trash2, ImageOff, Play, Save, Loader2, Wand2 } from 'lucide-react'
import { useStore, getState, setState, actions } from '../core/store'
import { setUI, select, toast } from '../ui/uiStore'
import { Btn, Modal, ColorField, FontSelect, Slider, Toggle } from '../ui/common'
import { DECK_STYLES, deckFromPptx, deckFromPdf, newDeck, deckThumb, type Deck, type DeckStyle, type DeckSlide } from '../core/deck'
import { DeckSlideView } from '../render/DeckView'
import { getBuf, getPdf, getDeck } from '../render/Slides'
import { saveBlob, deleteBlob } from '../core/db'
import { uid } from '../core/defaults'
import type { MediaItem } from '../core/types'

/** Recriar slides: lê o PowerPoint/PDF do pastor e monta de novo, com fundo escuro e destaques. */
export function Recreator({ mediaId }: { mediaId: string }) {
  const src = useStore((s) => s.media.find((m) => m.id === mediaId))
  const themes = useStore((s) => s.themes)
  const [deck, setDeck] = useState<Deck | null>(null)
  const [err, setErr] = useState('')
  const [cur, setCur] = useState(0)
  const [busy, setBusy] = useState(false)
  const close = () => setUI({ recreateId: null })

  useEffect(() => {
    if (!src) return
    let alive = true
    ;(async () => {
      try {
        let d: Deck | null = null
        if (src.kind === 'deck') {
          const old = await getDeck(src.id)
          d = old ? structuredClone(old) : null
        } else if (src.kind === 'pdf') {
          d = newDeck(src.name, await deckFromPdf(await getPdf(src.id)))
        } else {
          const buf = await getBuf(src.id)
          if (buf) d = newDeck(src.name, deckFromPptx(buf.slice(0)))
        }
        if (!alive) return
        if (!d || !d.slides.length) setErr('Não encontrei texto nem imagens neste arquivo. Se o slide for uma imagem só, apresente o original.')
        else setDeck(d)
      } catch (e: any) {
        console.error(e)
        if (alive) setErr('Não consegui ler este arquivo (' + (e?.message || e) + ').')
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
      slides.splice(cur + 1, 0, { title: 'Novo slide', body: '' })
      setCur(cur + 1)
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
        service: s.service.map((it) => ('mediaId' in it && it.mediaId === src.id ? { ...it, type: 'pptx', mediaId: id } as any : it)),
      }))
      if (editing) deleteBlob(src.id).catch(() => {})
      const wasLive = getState().live.media?.mediaId === src.id
      close()
      await select({ type: 'pptx', mediaId: id })
      if (present || wasLive) actions.presentSlides(item, deck.slides.length, wasLive ? getState().live.media?.slide ?? 0 : 0, getState().live.media?.allScreens ?? false)
      toast(editing ? 'Apresentação atualizada' : 'Slides recriados — já trocados no culto')
    } catch (e: any) {
      toast('Erro ao salvar: ' + (e?.message || e))
    }
    setBusy(false)
  }

  return (
    <Modal
      title={src.kind === 'deck' ? `Editar — ${src.name}` : `Recriar slides — ${src.name}`}
      onClose={close}
      wide
      footer={
        <>
          <span className="hint" style={{ marginRight: 'auto' }}>O original continua em Arquivos.</span>
          <Btn onClick={close}>Cancelar</Btn>
          <Btn icon={busy ? Loader2 : Save} disabled={!deck || busy} onClick={() => save(false)}>Salvar</Btn>
          <Btn kind="live" icon={Play} disabled={!deck || busy} onClick={() => save(true)}>Salvar e apresentar</Btn>
        </>
      }
    >
      {err && <div className="help-box warn">{err}</div>}
      {!deck && !err && <div className="empty" style={{ padding: 40 }}><Loader2 className="spin" size={20} /> Lendo os slides…</div>}
      {deck && style && slide && (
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
              <label className="field"><span>Título</span><input value={slide.title} onChange={(e) => setSlide({ title: e.target.value })} placeholder="(sem título)" /></label>
              <label className="field">
                <span>Texto — uma linha por tópico · comece com “-” para marcador · referências como “João 3:16” ficam em destaque</span>
                <textarea rows={6} value={slide.body} onChange={(e) => setSlide({ body: e.target.value })} />
              </label>
              <div className="row">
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
                <button
                  key={st.id}
                  className={'rc-style' + (style.id === st.id ? ' on' : '')}
                  onClick={() => setStyle({ ...structuredClone(st) })}
                >
                  <div className="rc-frame"><DeckSlideView slide={slide} style={st} maxW={240} /></div>
                  <span>{st.name}</span>
                </button>
              ))}
            </div>
            <h5 className="studio-h">Ajustes</h5>
            <ColorField label="Cor de destaque" value={style.accent} onChange={(v) => setStyle({ accent: v })} />
            <ColorField label="Cor do título" value={style.titleColor} onChange={(v) => setStyle({ titleColor: v })} />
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
