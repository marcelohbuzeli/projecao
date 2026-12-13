import { useEffect, useState } from 'react'
import type { OutputId, Snapshot } from '../core/types'
import { subscribeSnapshots, subscribeRemote, diag } from '../core/sync'
import { Composite, LiveComposite, getCameraStream } from '../render/Layers'
import { StageView } from '../render/Stage'
import { useForcedFullscreen } from '../ui/fullscreen'
import { b64d } from '../core/envios'

const NAMES: Record<OutputId, string> = { telao: 'Telão central', laterais: 'Projetores laterais', retorno: 'TV de retorno', live: 'Live (OBS)' }

export function OutputPage({ id, room, sb, diag: showDiag }: { id: OutputId; room?: string; sb?: string; diag?: boolean }) {
  const [snap, setSnap] = useState<Snapshot | null>(null)
  const [hint, setHint] = useState(true)
  const [remoteStatus, setRemoteStatus] = useState('')
  const [isFs, setIsFs] = useState(!!document.fullscreenElement)
  // telão, laterais e retorno: sempre em tela cheia (a saída Live é para o OBS)
  useForcedFullscreen(id !== 'live')

  useEffect(() => {
    document.title = NAMES[id] + ' — Projeção'
    document.body.classList.add('output-body')
    if (id === 'live') document.body.classList.add('transparent-body')
    let stop: (() => void) | undefined
    if (id === 'live' && room) {
      let relay: { u: string; k: string } | null = null
      try {
        if (sb) relay = JSON.parse(b64d(sb))
      } catch {
        /* link antigo sem o caminho pela internet */
      }
      subscribeRemote(room, setSnap, setRemoteStatus, relay).then((s) => (stop = s))
    } else {
      stop = subscribeSnapshots(setSnap)
    }
    const fs = () => setIsFs(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', fs)
    const t = setTimeout(() => setHint(false), 6000)
    // esconde o cursor parado
    let ct: number | undefined
    const move = () => {
      document.body.style.cursor = 'default'
      clearTimeout(ct)
      ct = window.setTimeout(() => (document.body.style.cursor = 'none'), 2000)
    }
    window.addEventListener('mousemove', move)
    move()
    return () => {
      stop?.()
      clearTimeout(t)
      document.removeEventListener('fullscreenchange', fs)
      window.removeEventListener('mousemove', move)
    }
  }, [id, room, sb])

  // câmera sempre pronta nas saídas: liga ao abrir (mesmo que a cena atual não use),
  // assim ao trocar para uma cena com câmera ela aparece na hora
  const camDevice = snap?.cameraDeviceId
  useEffect(() => {
    if (id !== 'telao' && id !== 'laterais' || camDevice === undefined) return
    let alive = true
    let t = 0
    const warm = () => getCameraStream(camDevice).then((s) => { if (alive && !s) t = window.setTimeout(warm, 5000) })
    warm()
    return () => { alive = false; clearTimeout(t) }
  }, [id, camDevice])

  return (
    <div
      style={{ position: 'fixed', inset: 0, background: id === 'live' ? 'transparent' : '#000' }}
    >
      {snap &&
        (id === 'telao' ? (
          <Composite look={snap.telao} snap={snap} audible out="telao" />
        ) : id === 'laterais' ? (
          <Composite look={snap.laterais} snap={snap} out="laterais" />
        ) : id === 'retorno' ? (
          <StageView snap={snap} />
        ) : (
          <LiveComposite snap={snap} />
        ))}
      {!snap && id !== 'live' && (
        <div className="out-wait">
          Aguardando o painel de controle…
          <small>Abra o painel nesta mesma máquina e navegador.</small>
        </div>
      )}
      {id !== 'live' && !isFs && (hint || !snap) && (
        <div className="out-hint">
          <b>{NAMES[id]}</b> — clique para tela cheia
        </div>
      )}
      {id === 'live' && showDiag && <LiveDiag snap={snap} hasRelay={!!sb} />}
      {id === 'live' && room && remoteStatus !== 'conectado' && (
        <div className="out-hint" style={{ background: '#0008' }}>Live: {remoteStatus || 'iniciando'} (sala {room})</div>
      )}
    </div>
  )
}

/** Painel de diagnóstico da live (link com &diag=1): mostra por onde a letra está chegando */
function LiveDiag({ snap, hasRelay }: { snap: Snapshot | null; hasRelay: boolean }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const iv = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(iv)
  }, [])
  const chrome = navigator.userAgent.match(/Chrome\/(\d+)/)?.[1] ?? '?'
  const cq = typeof CSS !== 'undefined' && !!CSS.supports?.('height', '1cqh')
  const age = diag.lastMsg ? Math.round((Date.now() - diag.lastMsg) / 1000) + 's atrás' : 'nenhuma ainda'
  const rows: [string, string][] = [
    ['Navegador', `Chrome ${chrome}${/OBS/i.test(navigator.userAgent) ? ' (OBS)' : ''}`],
    ['Medidas modernas (cqh)', cq ? 'sim' : 'não (usando modo compatível)'],
    ['Conexão direta', diag.direct],
    ['Pela internet', hasRelay ? diag.relay : 'link sem caminho pela internet'],
    ['Última atualização', age + (diag.via ? ` (${diag.via})` : '')],
    ['Letra recebida', snap?.text ? (snap.textVisible ? snap.text.text.split('\n')[0].slice(0, 40) : '(oculta)') : '(nenhuma no ar)'],
    ['Tela preta', snap?.black ? 'sim' : 'não'],
  ]
  return (
    <div style={{ position: 'absolute', top: 16, left: 16, zIndex: 50, background: '#000c', color: '#fff', font: '15px/1.5 Inter, Arial, sans-serif', padding: '12px 16px', borderRadius: 10, maxWidth: 560 }}>
      <b>Diagnóstico da live</b>
      {rows.map(([k, v]) => (
        <div key={k}><span style={{ color: '#aaa' }}>{k}:</span> {v}</div>
      ))}
    </div>
  )
}
