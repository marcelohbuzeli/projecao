/**
 * Importar imagem, GIF ou vídeo para fundo/sobreposição.
 * Vídeos longos (ex.: fundos de 1 hora) abrem o "Escolher trecho": grava só o pedaço escolhido (WebM leve, sem som).
 */
import { useEffect, useRef, useState } from 'react'
import { Scissors, Loader2, Play, Pause } from 'lucide-react'
import { Btn, Modal, fmtSize } from './common'
import { importMediaFiles } from '../core/files'
import { toast } from './uiStore'
import type { MediaItem } from '../core/types'

const LONG = 45 // segundos: acima disso, oferece cortar
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

export function probeDuration(file: File): Promise<number> {
  return new Promise((res) => {
    const v = document.createElement('video')
    v.preload = 'metadata'
    v.muted = true
    const url = URL.createObjectURL(file)
    v.onloadedmetadata = () => {
      res(v.duration)
      URL.revokeObjectURL(url)
    }
    v.onerror = () => res(0)
    v.src = url
  })
}

/** Escolher um trecho do vídeo e gravar só ele (em tempo real) */
export function TrimVideo({ file, onDone, onCancel }: { file: File; onDone: (f: File) => void; onCancel: () => void }) {
  const ref = useRef<HTMLVideoElement>(null)
  const [url] = useState(() => URL.createObjectURL(file))
  const [dur, setDur] = useState(0)
  const [start, setStart] = useState(0)
  const [len, setLen] = useState(20)
  const [playing, setPlaying] = useState(true)
  const [rec, setRec] = useState<number | null>(null) // progresso 0..1
  const stopRef = useRef(false)
  useEffect(() => () => URL.revokeObjectURL(url), [url])

  // prévia em loop dentro do trecho
  useEffect(() => {
    const v = ref.current
    if (!v || rec !== null) return
    v.currentTime = start
    const t = () => {
      if (v.currentTime >= start + len || v.currentTime < start - 0.5) v.currentTime = start
    }
    v.addEventListener('timeupdate', t)
    return () => v.removeEventListener('timeupdate', t)
  }, [start, len, rec])

  const end = Math.min(dur, start + len)
  const cut = async () => {
    const v = ref.current!
    const cap = (v as any).captureStream?.() as MediaStream | undefined
    if (!cap || typeof MediaRecorder === 'undefined') {
      toast('Este navegador não consegue cortar vídeo — use o Chrome ou o Edge')
      return
    }
    stopRef.current = false
    setRec(0)
    v.pause()
    v.currentTime = start
    await new Promise((r) => (v.onseeked = r))
    const stream = new MediaStream(cap.getVideoTracks())
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? ''
    const mr = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 10_000_000 })
    const chunks: Blob[] = []
    mr.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    const done = new Promise<void>((r) => (mr.onstop = () => r()))
    mr.start(500)
    await v.play()
    await new Promise<void>((r) => {
      const tick = () => {
        if (stopRef.current || v.currentTime >= end - 0.05 || v.ended) return r()
        setRec((v.currentTime - start) / (end - start))
        requestAnimationFrame(tick)
      }
      tick()
    })
    v.pause()
    mr.stop()
    await done
    if (stopRef.current) {
      setRec(null)
      return
    }
    const name = file.name.replace(/\.[^.]+$/, '') + ` (trecho ${fmt(start)}).webm`
    onDone(new File(chunks, name, { type: 'video/webm' }))
  }

  return (
    <Modal
      title="Escolher um trecho do vídeo"
      onClose={() => (rec === null ? onCancel() : (stopRef.current = true))}
      wide
      footer={
        <>
          <span className="hint" style={{ marginRight: 'auto' }}>
            {rec === null ? `Vídeo de ${fmt(dur)} (${fmtSize(file.size)}). O fundo toca o trecho em loop — fica bem mais leve.` : 'Gravando o trecho… deixe esta janela aberta.'}
          </span>
          {rec === null ? (
            <>
              <Btn onClick={() => onDone(file)}>Usar o vídeo inteiro</Btn>
              <Btn kind="primary" icon={Scissors} disabled={!dur} onClick={cut}>Cortar {Math.round(end - start)}s</Btn>
            </>
          ) : (
            <Btn onClick={() => (stopRef.current = true)}>Cancelar</Btn>
          )}
        </>
      }
    >
      <div className="trim">
        <div className="trim-video">
          <video ref={ref} src={url} muted playsInline autoPlay loop={false} onLoadedMetadata={(e) => setDur(e.currentTarget.duration)} />
          {rec !== null && (
            <div className="trim-rec">
              <Loader2 className="spin" size={18} /> Cortando… {Math.round(rec * 100)}%
            </div>
          )}
        </div>
        {rec === null && dur > 0 && (
          <>
            <div className="trim-bar">
              <button className="icon-btn" onClick={() => { const v = ref.current!; if (v.paused) { v.play(); setPlaying(true) } else { v.pause(); setPlaying(false) } }}>
                {playing ? <Pause size={14} /> : <Play size={14} />}
              </button>
              <input type="range" min={0} max={Math.max(0, dur - 1)} step={0.5} value={start} onChange={(e) => setStart(+e.target.value)} style={{ flex: 1 }} />
              <span className="mono hint">{fmt(start)} → {fmt(end)}</span>
            </div>
            <div className="row wrap">
              <span className="hint">Duração do trecho:</span>
              {[10, 20, 30, 60].map((n) => (
                <button key={n} className={'chip' + (len === n ? ' on' : '')} onClick={() => setLen(n)}>{n}s</button>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

/**
 * Botão/fluxo de importar para fundo ou sobreposição.
 * `pick()` abre o seletor; vídeos longos passam pelo corte; no fim chama onImported com o arquivo já em Arquivos.
 */
export function useVisualImport(onImported: (m: MediaItem, file: File) => void) {
  const input = useRef<HTMLInputElement>(null)
  const [trim, setTrim] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const finish = async (f: File) => {
    setTrim(null)
    setBusy(true)
    try {
      const [m] = await importMediaFiles([f])
      if (m) onImported(m, f)
      else toast('Formato não aceito — use imagem (PNG, JPG, GIF, WebP) ou vídeo (MP4, WebM, MOV)')
    } finally {
      setBusy(false)
    }
  }
  const handle = async (f: File | undefined) => {
    if (!f) return
    if (f.type.startsWith('audio/') || /\.(mp3|wav|m4a|ogg)$/i.test(f.name)) {
      toast('Arquivo de áudio (MP3) não serve de fundo — use imagem, GIF ou vídeo')
      return
    }
    if (f.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|mkv)$/i.test(f.name)) {
      const d = await probeDuration(f)
      if (d > LONG) return setTrim(f)
    }
    finish(f)
  }
  const node = (
    <>
      <input ref={input} type="file" hidden accept="image/*,video/*,.gif,.mp4,.webm,.mov,.m4v" onChange={(e) => { handle(e.target.files?.[0]); e.target.value = '' }} />
      {trim && <TrimVideo file={trim} onDone={finish} onCancel={() => setTrim(null)} />}
    </>
  )
  return { pick: () => input.current?.click(), drop: (f: File) => handle(f), node, busy }
}
