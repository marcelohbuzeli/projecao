import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, ImageOff, Play, Save, Loader2, Wand2, Sparkles, Settings2, ArrowUp, ArrowDown, FileDown, CalendarCheck, FileText, Upload, X } from 'lucide-react'
import { downloadDeckPdf } from './PrintDeck'
import { downloadDeckPptx } from '../core/deckPptx'
import { useStore, getState, setState, actions } from '../core/store'
import { setUI, select, toast } from '../ui/uiStore'
import { Btn, Modal, ColorField, FontSelect, Slider, Toggle } from '../ui/common'
import { DECK_STYLES, deckFromPptx, deckFromPdf, newDeck, deckThumb, structureSlides, docToSlides, type Deck, type DeckStyle, type DeckSlide, type SlideLayout } from '../core/deck'
import { aiRecreate, aiReady, defaultAi, aiCreateFromDocs, aiImage, canMakeImages, type DocKind, type AiStyleHint } from '../core/ai'
import { extractDocText, DOC_EXT, type DocsSeed } from '../core/docText'
import { uploadFile, createEnvio, setEnvioStatus, nextWeekday, isoDate, fmtServiceDate } from '../core/envios'
import { refreshEnvios } from './live/EnviosPanel'
import { addToService } from './live/LeftPanel'
import { loadBible } from '../core/db'
import { parseRef, refLabel } from '../core/bible'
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

const DOC_KINDS: { id: DocKind; label: string }[] = [
  { id: 'pregacao', label: 'Pregação' },
  { id: 'aviso', label: 'Avisos' },
  { id: 'outro', label: 'Outro' },
]

const HEX = /^#[0-9a-f]{6}$/i
/** Aplica o estilo que a IA escolheu a partir do direcionamento ("fundo roxo", "estilo elegante"…) */
function applyHint(base: DeckStyle, h: AiStyleHint | null): DeckStyle {
  if (!h) return base
  let st = base
  const preset = DECK_STYLES.find((x) => x.id === h.preset)
  if (preset) st = structuredClone(preset)
  if (HEX.test(h.bgColorA) && HEX.test(h.bgColorB)) st = { ...st, bg: { type: 'gradient', colors: [h.bgColorA, h.bgColorB], angle: 155 }, dim: 0 }
  if (HEX.test(h.accent)) st = { ...st, accent: h.accent }
  return st
}

/** Reduz a imagem gerada (JPEG 1280px) para a apresentação não ficar pesada */
async function shrinkImage(url: string): Promise<string> {
  const img = new Image()
  img.src = url
  await img.decode()
  const s = Math.min(1, 1280 / img.naturalWidth)
  const c = document.createElement('canvas')
  c.width = Math.round(img.naturalWidth * s)
  c.height = Math.round(img.naturalHeight * s)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}

interface DocFile { file: File; role: 'estrutura' | 'apoio'; text?: string; err?: string }

/** Versículos que a IA deixou só com a referência: completa com a Bíblia instalada (nunca inventa o texto). */
async function fillVerses(slides: DeckSlide[]): Promise<DeckSlide[]> {
  const need = slides.some((s) => s.layout === 'versiculo' && s.verseRef && !s.verseText)
  if (!need) return slides
  const bible = await loadBible(getState().settings.bibleId).catch(() => null)
  if (!bible) return slides
  return slides.map((s) => {
    if (s.layout !== 'versiculo' || !s.verseRef || s.verseText) return s
    if (!/\d+\s*[:.]\s*\d+/.test(s.verseRef)) return s
    const r = parseRef(bible, s.verseRef.replace(/\s*\(.*\)\s*$/, ''))
    if (!r) return s
    const verses = bible.books[r.book]?.chapters[r.chapter - 1]?.slice(r.verseFrom - 1, Math.min(r.verseTo, r.verseFrom + 5))
    if (!verses?.length) return s
    return { ...s, verseText: verses.join(' '), verseRef: refLabel(bible, r) }
  })
}

/**
 * Recriar slides (a IA lê o PowerPoint/PDF do pastor e monta de novo) ou
 * Criar slides a partir de documentos (esboço em Word/PDF + material de apoio), com agendamento para um culto.
 */
export function Recreator({ mediaId, docs }: { mediaId?: string; docs?: DocsSeed }) {
  const media = useStore((s) => (mediaId ? s.media.find((m) => m.id === mediaId) : undefined))
  const docMode = !!docs
  const [docFiles, setDocFiles] = useState<DocFile[]>([])
  const [docTitle, setDocTitle] = useState(docs?.title ?? '')
  const [docKind, setDocKind] = useState<DocKind>(docs?.kind ?? 'pregacao')
  const [docDate, setDocDate] = useState(docs?.date ?? nextWeekday(0))
  const src = media ?? (docMode ? ({ id: '', name: docTitle.trim() || 'Nova apresentação', kind: 'docs' } as unknown as MediaItem) : undefined)
  const themes = useStore((s) => s.themes)
  const aiCfg = useStore((s) => ({ ...defaultAi(), ...s.settings.ai }))
  const [raw, setRaw] = useState<DeckSlide[] | null>(null)
  const [deck, setDeck] = useState<Deck | null>(null)
  const [err, setErr] = useState('')
  const [phase, setPhase] = useState<'lendo' | 'ia' | 'setup' | ''>(docMode ? 'setup' : 'lendo')
  const [aiMsg, setAiMsg] = useState('')
  const [cur, setCur] = useState(0)
  const [busy, setBusy] = useState(false)
  const close = () => setUI(docMode ? { createDocs: null } : { recreateId: null })

  const [instr, setInstr] = useState('')
  const [imgMsg, setImgMsg] = useState('')
  const instrRef = useRef('')
  instrRef.current = instr

  /** Gera as imagens que a IA sugeriu (Gemini), uma por vez, e coloca nos slides */
  const genImages = async (slides: DeckSlide[]) => {
    const todo = slides.map((s, i) => ({ s, i })).filter((x) => x.s.imagePrompt && !x.s.image)
    if (!todo.length) return
    const ai = getState().settings.ai ?? defaultAi()
    if (!canMakeImages(ai)) {
      setImgMsg('A IA sugeriu imagens, mas gerar imagens precisa da chave do Gemini (Ajustes → IA dos slides).')
      return
    }
    let n = 0
    for (const { s, i } of todo) {
      setImgMsg(`Gerando imagens com IA… ${++n} de ${todo.length}`)
      try {
        const url = await shrinkImage(await aiImage(ai, s.imagePrompt + '. No text, no letters, no watermark.', '16:9'))
        setDeck((d) => (d ? { ...d, slides: d.slides.map((x, j) => (j === i && x.imagePrompt === s.imagePrompt ? { ...x, image: url } : x)) } : d))
      } catch (e: any) {
        setImgMsg('Não consegui gerar as imagens: ' + (e?.message || e))
        return
      }
    }
    setImgMsg('')
  }

  const runAi = async (rawSlides: DeckSlide[], keepStyle?: DeckStyle) => {
    setPhase('ia')
    setAiMsg('')
    setImgMsg('')
    try {
      const res = await aiRecreate(getState().settings.ai ?? defaultAi(), rawSlides, instrRef.current)
      const slides = res.slides
      if (!slides.length) throw new Error('a IA não devolveu slides')
      setDeck((d) => ({ ...(d ?? newDeck(src!.name, [])), slides, style: applyHint(keepStyle ?? d?.style ?? structuredClone(DECK_STYLES[0]), res.style) }))
      setCur(0)
      setPhase('')
      genImages(slides)
      return
    } catch (e: any) {
      console.error(e)
      setAiMsg('A IA não conseguiu agora (' + (e?.message || e) + '). Mostrando a versão organizada sem IA.')
      setDeck((d) => d ?? newDeck(src!.name, structureSlides(rawSlides)))
    }
    setPhase('')
  }

  useEffect(() => {
    if (!src || docMode) return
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

  // ---------- criar a partir de documentos ----------
  const addDocs = async (list: File[]) => {
    const fresh: DocFile[] = list.filter((f) => DOC_EXT.test(f.name) || f.type === 'application/pdf').map((file) => ({ file, role: 'estrutura' }))
    if (fresh.length < list.length) toast('Use Word (.docx), PDF, PowerPoint ou texto')
    if (!fresh.length) return
    const auto = !docTitle.trim()
    if (auto) setDocTitle(fresh[0].file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim())
    setDocFiles((d) => [...d, ...fresh])
    for (const f of fresh) {
      let text = ''
      let err = ''
      try {
        text = await extractDocText(f.file)
        if (!text.trim()) err = 'não encontrei texto (é uma imagem escaneada?)'
        // o título do documento é melhor que o nome do arquivo
        const h = text.split('\n').find((l) => l.trim())?.match(/^#{1,3}\s+(.{3,80})$/)
        if (auto && h && f === fresh[0]) setDocTitle(h[1].trim())
      } catch (e: any) {
        err = e?.message || String(e)
      }
      setDocFiles((d) => {
        const next = d.map((x) => (x.file === f.file ? { ...x, text, err } : x))
        // vários arquivos: o menor é o esboço, os maiores são material de apoio
        const ok = next.filter((x) => x.text && !x.err)
        if (ok.length >= 2 && ok.length === next.filter((x) => !x.err).length) {
          const min = ok.reduce((a, b) => ((a.text!.length <= b.text!.length) ? a : b))
          return next.map((x) => (x.text && !x.err ? { ...x, role: x === min ? 'estrutura' : 'apoio' } : x))
        }
        return next
      })
    }
  }
  useEffect(() => {
    if (docs?.files.length) addDocs(docs.files)
  }, [])

  const docsReady = docFiles.some((d) => d.role === 'estrutura' && d.text && !d.err) && !docFiles.some((d) => d.text === undefined && !d.err)
  const createFromDocs = async (keepStyle?: DeckStyle) => {
    const structure = docFiles.filter((d) => d.role === 'estrutura' && d.text).map((d) => d.text).join('\n\n')
    const support = docFiles.filter((d) => d.role === 'apoio' && d.text).map((d) => d.text).join('\n\n')
    const title = docTitle.trim() || 'Nova apresentação'
    const style = keepStyle ?? deck?.style ?? structuredClone(DECK_STYLES[0])
    setAiMsg('')
    setImgMsg('')
    if (aiReady(getState().settings.ai)) {
      setPhase('ia')
      try {
        const res = await aiCreateFromDocs(getState().settings.ai ?? defaultAi(), { title, kind: docKind, structure, support, instructions: instrRef.current })
        if (!res.slides.length) throw new Error('a IA não devolveu slides')
        const slides = await fillVerses(res.slides)
        setDeck({ ...newDeck(title, slides), style: applyHint(style, res.style) })
        setCur(0)
        setPhase('')
        genImages(slides)
        return
      } catch (e: any) {
        console.error(e)
        setAiMsg('A IA não conseguiu agora (' + (e?.message || e) + '). Mostrando a versão organizada sem IA.')
      }
    }
    setDeck({ ...newDeck(title, docToSlides(structure, title)), style })
    setCur(0)
    setPhase('')
  }

  const ENVIO_KIND = { pregacao: 'slide', aviso: 'aviso', outro: 'outro' } as const
  const schedule = async () => {
    if (!deck) return
    setBusy(true)
    const name = docTitle.trim() || deck.name
    const final: Deck = { ...deck, name }
    const cfg = getState().settings.envios
    try {
      if (cfg?.url && cfg.key && cfg.up) {
        const json = JSON.stringify(final)
        const file = new File([json], name.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) + '.projecao.json', { type: 'application/json' })
        const path = await uploadFile(cfg, file, docDate, ENVIO_KIND[docKind], () => {})
        await createEnvio(cfg, {
          service_date: docDate,
          kind: ENVIO_KIND[docKind],
          sender: 'Criado na projeção',
          title: name,
          note: null,
          file_path: path,
          file_name: file.name,
          file_size: file.size,
          mime: 'application/json',
          expires_on: docDate,
        })
        for (const id of docs?.envioIds ?? []) await setEnvioStatus(cfg, id, 'importado').catch(() => {})
        close()
        setUI({ leftTab: 'envios' })
        await refreshEnvios(true)
        toast(`Agendado para ${fmtServiceDate(docDate).toLowerCase()} — está em Envios`)
      } else {
        // sem envios configurados: guarda em Arquivos e põe no culto
        const id = uid()
        const json = JSON.stringify(final)
        await saveBlob(id, new Blob([json], { type: 'application/json' }))
        const item: MediaItem = { id, name, kind: 'deck', thumb: deckThumb(final), size: json.length, createdAt: Date.now() }
        setState((s) => ({ ...s, media: [item, ...s.media] }))
        if (docDate <= isoDate(new Date(Date.now() + 6 * 864e5))) addToService({ type: 'pptx', mediaId: id } as any)
        close()
        toast('Salvo em Arquivos (configure o Envio para pastores para agendar por culto)')
      }
    } catch (e: any) {
      toast('Erro ao agendar: ' + (e?.message || e))
    }
    setBusy(false)
  }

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
      const name = docMode ? docTitle.trim() || deck.name : src.kind === 'deck' ? deck.name : `${deck.name} (recriado)`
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
      toast(editing ? 'Apresentação atualizada' : docMode ? 'Salvo em Arquivos' : 'Slides recriados — já trocados no culto')
    } catch (e: any) {
      toast('Erro ao salvar: ' + (e?.message || e))
    }
    setBusy(false)
  }

  const ready = aiReady(aiCfg)
  const layout = slide?.layout ?? 'texto'

  return (
    <Modal
      title={docMode ? 'Criar slides a partir de Word / PDF' : src.kind === 'deck' ? `Editar — ${src.name}` : `Recriar slides — ${src.name}`}
      onClose={close}
      wide
      footer={
        docMode && phase === 'setup' ? (
          <>
            <span className="hint" style={{ marginRight: 'auto' }}>{ready ? 'A IA lê o esboço, usa o material de apoio para entender e monta os slides.' : 'Sem IA ativada: o app só separa o texto em slides.'}</span>
            <Btn onClick={close}>Cancelar</Btn>
            <Btn kind="primary" icon={ready ? Sparkles : Wand2} disabled={!docsReady} onClick={() => createFromDocs()}>{ready ? 'Criar slides com IA' : 'Criar slides'}</Btn>
          </>
        ) : docMode ? (
          <>
            <Btn icon={phase === 'ia' ? Loader2 : Sparkles} disabled={phase !== '' || !ready} onClick={() => createFromDocs(deck?.style)} title="A IA lê os arquivos de novo e refaz os slides">Refazer com IA</Btn>
            <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPptx(deck, docTitle.trim() || deck.name).catch((e) => toast('Erro ao gerar PPTX: ' + (e?.message || e)))}>PPTX</Btn>
            <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPdf({ ...deck, name: docTitle.trim() || deck.name })}>PDF</Btn>
            <span className="grow" style={{ marginRight: 'auto' }} />
            <Btn onClick={close}>Cancelar</Btn>
            <Btn icon={busy ? Loader2 : Play} disabled={!deck || busy || phase !== ''} onClick={() => save(true)} title="Guarda em Arquivos e já põe no ar">Apresentar agora</Btn>
            <Btn kind="primary" icon={busy ? Loader2 : CalendarCheck} disabled={!deck || busy || phase !== ''} onClick={schedule}>Agendar · {fmtShortDate(docDate)}</Btn>
          </>
        ) : (
        <>
          {raw && (ready ? (
            <Btn icon={phase === 'ia' ? Loader2 : Sparkles} disabled={phase !== ''} onClick={() => runAi(raw, deck?.style)} title="A IA lê tudo de novo e refaz os slides">Refazer com IA</Btn>
          ) : (
            <Btn icon={Settings2} onClick={() => { close(); setUI({ page: 'settings' }) }}>Ativar IA</Btn>
          ))}
          <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPptx(deck, docMode ? docTitle.trim() || deck.name : src.kind === 'deck' ? deck.name : `${deck.name} (recriado)`).catch((e) => toast('Erro ao gerar PPTX: ' + (e?.message || e)))} title="Baixa em PowerPoint editável">Baixar PPTX</Btn>
          <Btn icon={FileDown} disabled={!deck || phase !== ''} onClick={() => deck && downloadDeckPdf({ ...deck, name: docMode ? docTitle.trim() || deck.name : src.kind === 'deck' ? deck.name : `${deck.name} (recriado)` })} title="Baixa os slides como estão agora, em PDF">Baixar PDF</Btn>
          <span className="hint" style={{ marginRight: 'auto' }}>O original continua em Arquivos.</span>
          <Btn onClick={close}>Cancelar</Btn>
          <Btn icon={busy ? Loader2 : Save} disabled={!deck || busy || phase !== ''} onClick={() => save(false)}>Salvar</Btn>
          <Btn kind="live" icon={Play} disabled={!deck || busy || phase !== ''} onClick={() => save(true)}>Salvar e apresentar</Btn>
        </>
        )
      }
    >
      {docMode && phase === 'setup' && (
        <div className="dc-setup">
          <label
            className="dc-drop"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => { e.preventDefault(); addDocs(Array.from(e.dataTransfer.files)) }}
          >
            <Upload size={22} strokeWidth={1.6} />
            <b>Arraste aqui o esboço e o material de apoio</b>
            <span className="hint">Word (.docx), PDF, PowerPoint ou texto — pode ser mais de um arquivo</span>
            <input type="file" multiple hidden accept=".docx,.odt,.txt,.md,.rtf,.pdf,.pptx,.ppsx,.doc" onChange={(e) => { addDocs(Array.from(e.target.files ?? [])); e.target.value = '' }} />
          </label>
          {docFiles.length > 0 && (
            <div className="dc-files">
              {docFiles.map((d, i) => (
                <div key={i} className={'dc-file' + (d.err ? ' bad' : '')}>
                  <FileText size={16} />
                  <div className="dc-file-body">
                    <b>{d.file.name}</b>
                    <span className="hint">{d.err ? d.err : d.text === undefined ? 'lendo…' : `${d.text.split(/\s+/).filter(Boolean).length} palavras`}</span>
                  </div>
                  {!d.err && (
                    <div className="seg">
                      <button className={d.role === 'estrutura' ? 'on' : ''} onClick={() => setDocFiles((x) => x.map((y, j) => (j === i ? { ...y, role: 'estrutura' } : y)))} title="O conteúdo deste arquivo vira os slides">Esboço (vira slide)</button>
                      <button className={d.role === 'apoio' ? 'on' : ''} onClick={() => setDocFiles((x) => x.map((y, j) => (j === i ? { ...y, role: 'apoio' } : y)))} title="A IA só lê para entender melhor o assunto">Material de apoio</button>
                    </div>
                  )}
                  <button className="icon-btn" title="Tirar" onClick={() => setDocFiles((x) => x.filter((_, j) => j !== i))}><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <label className="field">
            <span>Direcionamento para a IA (opcional)</span>
            <textarea rows={3} value={instr} onChange={(e) => setInstr(e.target.value)} placeholder={'Ex.: fundo roxo e elegante · use imagens em estilo fotografia cinematográfica · no ponto 3 incluir o versículo de Hebreus 11:1 · no máximo 12 slides'} />
          </label>
          <ScheduleFields title={docTitle} setTitle={setDocTitle} kind={docKind} setKind={setDocKind} date={docDate} setDate={setDocDate} />
          {!ready && (
            <div className="help-box">Com a IA ativada o resultado fica muito melhor (resume em tópicos e usa o artigo para entender). Peça ao responsável para ativar em <b>Ajustes → IA dos slides</b>.</div>
          )}
        </div>
      )}
      {err && <div className="help-box warn">{err}</div>}
      {!ready && deck && !err && !docMode && (
        <div className="help-box">Sem IA, o app só reorganiza o texto. Para <b>resumir em tópicos e tirar o que sobra</b>, ative em <b>Ajustes → IA dos slides</b> (Claude ou Gemini grátis).</div>
      )}
      {aiMsg && <div className="help-box warn">{aiMsg}</div>}
      {imgMsg && <div className={'help-box' + (/^Gerando/.test(imgMsg) ? '' : ' warn')}>{/^Gerando/.test(imgMsg) && <Loader2 className="spin" size={14} style={{ verticalAlign: -2, marginRight: 6 }} />}{imgMsg}</div>}
      {(phase === 'ia' || phase === 'lendo') && !err && (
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
            {docMode && (
              <>
                <h5 className="studio-h"><CalendarCheck size={13} /> Agendar</h5>
                <ScheduleFields title={docTitle} setTitle={setDocTitle} kind={docKind} setKind={setDocKind} date={docDate} setDate={setDocDate} compact />
              </>
            )}
            {ready && (
              <>
                <h5 className="studio-h"><Sparkles size={13} /> Pedir à IA</h5>
                <textarea className="rc-instr" rows={4} value={instr} onChange={(e) => setInstr(e.target.value)} placeholder={'Ex.: fundo roxo · imagens estilo aquarela · no ponto 3 incluir tal coisa · juntar os slides 4 e 5'} />
                <Btn small kind="primary" icon={Sparkles} disabled={phase !== '' || (!raw && !docMode)} onClick={() => (docMode ? createFromDocs(deck?.style) : raw && runAi(raw, deck?.style))}>Refazer com estas instruções</Btn>
              </>
            )}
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

const fmtShortDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '')
}

function ScheduleFields(p: { title: string; setTitle: (v: string) => void; kind: DocKind; setKind: (v: DocKind) => void; date: string; setDate: (v: string) => void; compact?: boolean }) {
  const today = isoDate(new Date())
  const quick = [
    { label: 'Hoje', d: today },
    { label: 'Quarta', d: nextWeekday(3) },
    { label: 'Domingo', d: nextWeekday(0) },
  ]
  return (
    <div className={'dc-sched' + (p.compact ? ' compact' : '')}>
      <label className="field"><span>Título</span><input value={p.title} onChange={(e) => p.setTitle(e.target.value)} placeholder="Título da mensagem" /></label>
      <div className="field">
        <span>É para</span>
        <div className="row wrap">
          {DOC_KINDS.map((k) => (
            <button key={k.id} className={'chip' + (p.kind === k.id ? ' on' : '')} onClick={() => p.setKind(k.id)}>{k.label}</button>
          ))}
        </div>
      </div>
      <div className="field">
        <span>Qual culto</span>
        <div className="row wrap">
          {quick.map((q) => (
            <button key={q.label} className={'chip' + (p.date === q.d ? ' on' : '')} onClick={() => p.setDate(q.d)}>{q.label} {q.d.slice(8)}/{q.d.slice(5, 7)}</button>
          ))}
          <input type="date" value={p.date} min={today} onChange={(e) => e.target.value && p.setDate(e.target.value)} />
        </div>
      </div>
    </div>
  )
}
