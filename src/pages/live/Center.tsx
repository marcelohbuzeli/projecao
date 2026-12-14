import { SlidersHorizontal, Pencil, Play, Pause, RotateCcw, X, Presentation, ScreenShare, Square, ChevronLeft, ChevronRight, Loader2, Wand2, FileDown, FileText } from 'lucide-react'
import { getDeck } from '../../render/Slides'
import { deckToText } from '../../core/deck'
import { downloadDeckPdf } from '../PrintDeck'
import { downloadDeckPptx } from '../../core/deckPptx'
import { useState, useRef, useEffect } from 'react'
import { useStore, actions, setLive, getState, setState } from '../../core/store'
import { useUI, goLive, setUI, toast } from '../../ui/uiStore'
import { Btn, Slider, Toggle, useContextMenu, useDragScroll } from '../../ui/common'
import { SceneCard } from '../../ui/SceneCard'
import { pptxToWindowedShow, downloadBlob, slidesKind } from '../../core/files'
import { getBlob } from '../../core/db'
import { MediaLayer } from '../../render/Layers'
import { uid } from '../../core/defaults'
import { fmtDur } from './LeftPanel'
import { SlideView, useSlidesInfo } from '../../render/Slides'

export function ScenePad() {
  const scenes = useStore((s) => s.scenes)
  const active = useStore((s) => s.live.sceneId)
  const ctx = useContextMenu()
  const gridRef = useDragScroll<HTMLDivElement>()
  return (
    <section className="scene-pad">
      <div className="sec-head">
        <h4>Cenas</h4>
        <Btn small kind="ghost" icon={SlidersHorizontal} onClick={() => setUI({ page: 'program' })}>Editar cenas</Btn>
      </div>
      <div className="scene-grid" ref={gridRef}>
        {scenes.map((sc, i) => (
          <SceneCard
            key={sc.id}
            scene={sc}
            active={sc.id === active}
            onClick={() => actions.applyScene(sc.id)}
            onContext={(e) =>
              ctx.open(e, [
                { label: 'Editar na Programação', onClick: () => setUI({ page: 'program' }) },
                {
                  label: 'Duplicar',
                  onClick: () => setState((s) => ({ ...s, scenes: [...s.scenes, { ...structuredClone(sc), id: uid(), name: sc.name + ' (cópia)' }] })),
                },
              ])
            }
          />
        ))}
      </div>
      {ctx.node}
    </section>
  )
}

export function SelectionView() {
  const sel = useUI((u) => u.selection)
  const slides = useUI((u) => u.selectionSlides)
  const title = useUI((u) => u.selectionTitle)
  const cursor = useUI((u) => u.cursor)
  if (!sel)
    return (
      <section className="selection empty-sel">
        <div className="empty">
          Escolha uma música, um versículo ou um arquivo à esquerda (ou no culto, à direita).
          <br />
          <small>Atalhos: → / PageDown / espaço = próximo · ← / PageUp = anterior · Esc = fundo padrão · 1 = limpar letra · B = tela preta</small>
        </div>
      </section>
    )
  if (sel.type === 'media') return <MediaPanel mediaId={sel.mediaId} />
  if (sel.type === 'pptx') return <SlidesPanel mediaId={sel.mediaId} />
  const key = sel.type === 'song' ? 'song:' + sel.songId : `bible:${sel.versionId}:${sel.book}:${sel.chapter}`
  const liveIdx = cursor?.key === key ? cursor.index : -1
  const target = sel.type === 'bible' ? sel.verse - 1 : -1
  return (
    <section className="selection">
      <div className="sec-head">
        <h4>
          {title}
          {sel.type === 'song' && (
            <button className="link" onClick={() => setUI({ editSongId: sel.songId })}><Pencil size={13} /> editar</button>
          )}
        </h4>
        <span className="hint">clique num slide para colocar no ar</span>
      </div>
      <div className={'slide-grid' + (sel.type === 'bible' ? ' bible' : '')}>
        {slides.map((s, i) => (
          <button
            key={i}
            className={'slide' + (i === liveIdx ? ' live' : '') + (i === target ? ' target' : '')}
            onClick={() => goLive(i)}
            onContextMenu={(e) => {
              e.preventDefault()
              if (sel.type === 'song') setUI({ editSongId: sel.songId })
            }}
          >
            <span className="slide-label">
              {i + 1}
              {s.label && sel.type === 'song' ? ' · ' + s.label : ''}
            </span>
            <span className="slide-text">{s.text}</span>
          </button>
        ))}
        {!slides.length && <div className="empty">Sem slides. Clique em editar para escrever a letra.</div>}
      </div>
    </section>
  )
}

function MediaPanel({ mediaId }: { mediaId: string }) {
  const m = useStore((s) => s.media.find((x) => x.id === mediaId))
  const live = useStore((s) => s.live.media)
  const [loop, setLoop] = useState(false)
  if (!m) return <section className="selection"><div className="empty">Arquivo não encontrado.</div></section>
  const isLive = live?.mediaId === m.id
  return (
    <section className="selection">
      <div className="sec-head">
        <h4>{m.name}</h4>
        <span className="hint">{m.kind === 'video' ? 'Vídeo' + (m.duration ? ' · ' + fmtDur(m.duration) : '') : 'Imagem'}</span>
      </div>
      <div className="media-panel">
        <div className="media-preview">
          {isLive && live ? (
            <div style={{ position: 'absolute', inset: 0, containerType: 'size' }}>
              <MediaLayer media={live} audible={false} />
            </div>
          ) : (
            <img src={m.thumb} />
          )}
          {isLive && <span className="sc-live" style={{ position: 'absolute', top: 8, left: 8 }}>NO AR</span>}
        </div>
        <div className="media-actions">
          <Btn kind="live" icon={Play} onClick={() => actions.playMedia(m, m.kind === 'video' && loop)}>Mostrar no telão</Btn>
          {m.kind === 'video' && (
            <>
              <Toggle label="Repetir em loop" value={isLive && live ? live.loop : loop} onChange={(v) => { setLoop(v); if (isLive) setLive((l) => (l.media ? { ...l, media: { ...l.media, loop: v } } : l)) }} />
              {isLive && (
                <>
                  <Btn icon={live!.playing ? Pause : Play} onClick={actions.togglePause}>{live!.playing ? 'Pausar' : 'Continuar'}</Btn>
                  <Btn icon={RotateCcw} onClick={actions.restartMedia}>Tocar de novo</Btn>
                  <Slider label="Volume" min={0} max={1} step={0.05} value={live!.volume} onChange={(v) => setLive((l) => (l.media ? { ...l, media: { ...l.media, volume: v } } : l))} />
                </>
              )}
            </>
          )}
          {isLive && <Btn kind="danger" icon={X} onClick={actions.clearMedia}>Tirar do ar</Btn>}
          <p className="hint">A mídia fica por cima de tudo. Ao tirar do ar, o fundo e a letra que estavam embaixo continuam.</p>
        </div>
      </div>
    </section>
  )
}

declare global {
  interface Window {
    __captureStream?: MediaStream | null
  }
}

export async function startCapture(name: string) {
  try {
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { ideal: 30 }, cursor: 'never' } as any,
      audio: false,
      selfBrowserSurface: 'exclude',
      preferCurrentTab: false,
      surfaceSwitching: 'include',
    } as any)
    window.__captureStream?.getTracks().forEach((t) => t.stop())
    window.__captureStream = stream
    stream.getVideoTracks()[0].addEventListener('ended', () => {
      if (window.__captureStream === stream) window.__captureStream = null
      if (getState().live.media?.kind === 'capture') actions.clearMedia()
    })
    actions.showCapture(name)
    toast('Captura no ar')
  } catch (e) {
    console.warn(e)
    toast('Captura cancelada')
  }
}

export function stopCapture() {
  window.__captureStream?.getTracks().forEach((t) => t.stop())
  window.__captureStream = null
  if (getState().live.media?.kind === 'capture') actions.clearMedia()
}

function PptxCapture({ mediaId }: { mediaId: string }) {
  const m = useStore((s) => s.media.find((x) => x.id === mediaId))
  const live = useStore((s) => s.live.media)
  const crop = useStore((s) => s.live.captureCrop)
  const [busy, setBusy] = useState(false)
  if (!m) return <section className="selection"><div className="empty">Arquivo não encontrado.</div></section>
  const capturing = live?.kind === 'capture'
  const setCrop = (k: 't' | 'b' | 'l' | 'r', v: number) => setLive((l) => ({ ...l, captureCrop: { ...l.captureCrop, [k]: v } }))
  return (
    <section className="selection">
      <div className="sec-head">
        <h4>PowerPoint — {m.name}</h4>
        <span className="hint">com animações, pelo próprio PowerPoint</span>
      </div>
      <div className="pptx-panel">
        <ol className="steps">
          <li>
            <b>Abrir a apresentação</b>
            <p>Abre direto no PowerPoint, já em apresentação numa janela (com animações e transições).</p>
            <div className="row">
              <Btn
                kind="primary"
                disabled={busy}
                onClick={async () => {
                  setBusy(true)
                  const b = await pptxToWindowedShow(m.id)
                  setBusy(false)
                  if (b) downloadBlob(b, m.name + '.ppsx')
                  else toast('Não consegui preparar o arquivo — use "Arquivo original"')
                }}
              >
                <Presentation size={16} strokeWidth={1.75} /> Abrir no PowerPoint
              </Btn>
              <Btn
                onClick={async () => {
                  const b = await getBlob(m.id)
                  if (b) downloadBlob(b, m.name + '.pptx')
                }}
              >
                Arquivo original
              </Btn>
            </div>
            <small>Dica: na primeira vez, no download do Chrome escolha “Sempre abrir arquivos deste tipo”. Daí abre sozinho.</small>
          </li>
          <li>
            <b>Mandar para as telas</b>
            <p>Escolha a janela do PowerPoint na lista. Ela vai para o telão, para os laterais e para a TV de retorno.</p>
            <div className="row">
              {!capturing ? (
                <Btn kind="live" icon={ScreenShare} onClick={() => startCapture(m.name)}>Capturar janela do PowerPoint</Btn>
              ) : (
                <>
                  <Btn kind="danger" icon={Square} onClick={stopCapture}>Encerrar apresentação</Btn>
                  <Btn onClick={() => startCapture(m.name)}>Trocar janela</Btn>
                </>
              )}
            </div>
          </li>
          <li>
            <b>Passar os slides</b>
            <p>Clique uma vez na janela do PowerPoint (no monitor do operador). O passador e as setas passam a controlar a apresentação, com animações.</p>
          </li>
        </ol>
        <div className="pptx-side">
          <div className="media-preview">
            {capturing && live ? (
              <div style={{ position: 'absolute', inset: 0, containerType: 'size' }}>
                <MediaLayer media={live} audible={false} crop={crop} />
              </div>
            ) : (
              <div className="empty">Prévia da captura</div>
            )}
          </div>
          <details>
            <summary>Recortar bordas da janela</summary>
            <Slider label="Cima" min={0} max={20} step={0.5} value={crop.t} onChange={(v) => setCrop('t', v)} suffix="%" />
            <Slider label="Baixo" min={0} max={20} step={0.5} value={crop.b} onChange={(v) => setCrop('b', v)} suffix="%" />
            <Slider label="Esquerda" min={0} max={20} step={0.5} value={crop.l} onChange={(v) => setCrop('l', v)} suffix="%" />
            <Slider label="Direita" min={0} max={20} step={0.5} value={crop.r} onChange={(v) => setCrop('r', v)} suffix="%" />
          </details>
        </div>
      </div>
    </section>
  )
}

/** Apresentação (PowerPoint ou PDF) desenhada pelo próprio app: sem abrir o PowerPoint. */
function SlidesPanel({ mediaId }: { mediaId: string }) {
  const m = useStore((s) => s.media.find((x) => x.id === mediaId))
  const live = useStore((s) => s.live.media)
  const kind = slidesKind(m?.kind)
  const info = useSlidesInfo(m?.id, kind)
  const [start, setStart] = useState(0)
  const [all, setAll] = useState(false)
  if (!m) return <section className="selection"><div className="empty">Arquivo não encontrado.</div></section>
  const isLive = live?.kind === 'slides' && live.mediaId === m.id
  const count = info?.count ?? 0
  const cur = isLive ? live!.slide ?? 0 : start
  const allScreens = isLive ? !!live!.allScreens : all
  const present = () => info && actions.presentSlides(m, count, cur, allScreens)
  return (
    <section className="selection">
      <div className="sec-head">
        <h4>{m.name}</h4>
        <span className="hint">{kind === 'pdf' ? 'PDF' : kind === 'deck' ? 'Recriado' : 'PowerPoint'}{count ? ` · ${count} slides` : ''} · setas ← → passam os slides</span>
      </div>
      <div className="slides-panel">
        <div className="slides-ctl">
          {!isLive ? (
            <Btn kind="live" icon={Play} disabled={!info} onClick={present}>Apresentar</Btn>
          ) : (
            <>
              <Btn icon={ChevronLeft} disabled={cur <= 0} onClick={() => actions.slideStep(-1)}>Voltar</Btn>
              <Btn kind="primary" disabled={cur >= count - 1} onClick={() => actions.slideStep(1)}>Avançar <ChevronRight size={15} /></Btn>
              <Btn kind="danger" icon={X} onClick={actions.clearMedia}>Encerrar</Btn>
            </>
          )}
          <Btn icon={Wand2} onClick={() => setUI({ recreateId: m.id })} title="Lê o slide do pastor e monta de novo com fundo escuro e destaques">{kind === 'deck' ? 'Editar estilo' : 'Recriar (fundo escuro)'}</Btn>
          {kind === 'deck' && (
            <>
              <Btn icon={FileDown} title="Baixa os slides recriados em PowerPoint editável (textos de verdade)" onClick={async () => { const d = await getDeck(m.id); if (d) downloadDeckPptx(d, m.name).catch((e) => toast('Erro ao gerar PPTX: ' + (e?.message || e))) }}>Baixar PPTX</Btn>
              <Btn icon={FileDown} title="Baixa os slides recriados em PDF (leve, sem animação)" onClick={async () => { const d = await getDeck(m.id); if (d) downloadDeckPdf(d) }}>Baixar PDF</Btn>
              <Btn icon={FileText} title="Baixa só o conteúdo (títulos, tópicos e versículos) em texto" onClick={async () => { const d = await getDeck(m.id); if (d) downloadBlob(new Blob(['\ufeff' + deckToText(d)], { type: 'text/plain;charset=utf-8' }), `${m.name}.txt`) }}>Texto</Btn>
            </>
          )}
          <div className="grow" />
          <Toggle
            label="Mostrar em todas as telas"
            value={allScreens}
            onChange={(v) => (isLive ? actions.setSlidesAllScreens(v) : setAll(v))}
          />
        </div>
        <div className="slides-main">
          <div className="slides-cur">
            <div className="slides-frame">
              {info === undefined ? <div className="empty"><Loader2 className="spin" size={20} /> Abrindo…</div> : <SlideView mediaId={m.id} kind={kind} index={cur} />}
              {isLive && <span className="sc-live" style={{ position: 'absolute', top: 8, left: 8 }}>NO AR</span>}
            </div>
            <span className="hint">{isLive ? 'No ar agora' : 'Prévia'} · slide {count ? cur + 1 : 0} de {count}</span>
          </div>
          <div className="slides-next">
            <div className="slides-frame">
              {info && cur + 1 < count ? <SlideView mediaId={m.id} kind={kind} index={cur + 1} /> : <div className="empty">{info ? 'Fim da apresentação' : ''}</div>}
            </div>
            <span className="hint">Próximo</span>
          </div>
        </div>
        {count > 1 && (
          <div className="slides-nums">
            {Array.from({ length: count }, (_, i) => (
              <button key={i} className={i === cur ? 'on' : ''} onClick={() => (isLive ? actions.slideGo(i) : setStart(i))}>{i + 1}</button>
            ))}
          </div>
        )}
        {count > 0 && (
          <div className="slides-thumbs">
            {Array.from({ length: count }, (_, i) => (
              <button
                key={i}
                className={'slides-thumb' + (i === cur ? ' on' : '') + (isLive && i === cur ? ' live' : '')}
                onClick={() => (isLive ? actions.slideGo(i) : setStart(i))}
                onDoubleClick={() => { if (!isLive && info) actions.presentSlides(m, count, i, allScreens) }}
                title={isLive ? `Ir para o slide ${i + 1}` : `Começar do slide ${i + 1} (2 cliques apresenta)`}
              >
                <LazyThumb mediaId={m.id} kind={kind} index={i} />
                <span>{i + 1}</span>
              </button>
            ))}
          </div>
        )}
        <p className="hint">
          Desligado: vai só para as telas da cena que mostram mídia (ex.: slide no telão e câmera nos laterais). A TV de retorno mostra o slide com relógio e cronômetro.
        </p>
        {kind === 'pptx' && (
          <details className="slides-fallback">
            <summary>O slide ficou diferente do original? Usar o PowerPoint (avançado)</summary>
            <PptxCapture mediaId={m.id} />
          </details>
        )}
      </div>
    </section>
  )
}

/** Miniatura de um slide: só desenha quando aparece na tela (apresentações grandes não travam). */
function LazyThumb({ mediaId, kind, index }: { mediaId: string; kind: 'pptx' | 'pdf' | 'deck'; index: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [show, setShow] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && setShow(true), { rootMargin: '200px' })
    io.observe(el)
    return () => io.disconnect()
  }, [])
  return <div ref={ref} className="slides-thumb-img">{show && <SlideView mediaId={mediaId} kind={kind} index={index} />}</div>
}
