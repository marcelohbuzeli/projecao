import { RefreshCw, MonitorUp, Download, Upload, Copy, QrCode, ExternalLink, Monitor, Send, Archive, ShieldCheck, Sparkles, Lock } from 'lucide-react'
import { defaultAi, aiTest, DEFAULT_IMAGE_MODEL, type AiSettings } from '../core/ai'
import qrcode from 'qrcode-generator'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore, setState, setLive, getState } from '../core/store'
import { Btn, Toggle, Modal } from '../ui/common'
import { peerStatus, stopLivePeer, startLivePeer, relayState, relayClients } from '../core/sync'
import { exportBackup, importBackup, downloadBlob } from '../core/files'
import { toast } from '../ui/uiStore'
import { getCameraStream } from '../render/Layers'
import { windowsPolicyReg } from '../ui/fullscreen'
import { b64e, cleanUrl, randomCode, setupSql, uploadLink, listEnvios, checkUploadCode, schemaVersion, SCHEMA_VERSION, type EnviosConfig } from '../core/envios'
import { refreshEnvios } from './live/EnviosPanel'

// ---------------- telas / janelas de saída ----------------
type OutKey = 'telao' | 'laterais' | 'retorno'
const OUT_NAMES: Record<OutKey, string> = { telao: 'Telão central', laterais: 'Projetores laterais (splitter)', retorno: 'TV de retorno' }

export interface ScreenInfo { key: string; label: string; left: number; top: number; width: number; height: number; primary: boolean }

const screenKey = (s: any) => `${s.left},${s.top},${s.width}x${s.height}`

export async function detectScreens(): Promise<ScreenInfo[] | null> {
  const w = window as any
  if (!w.getScreenDetails) return null
  try {
    const d = await w.getScreenDetails()
    return d.screens.map((s: any, i: number) => ({
      key: screenKey(s),
      label: s.label || `Tela ${i + 1}`,
      left: s.left,
      top: s.top,
      width: s.width,
      height: s.height,
      primary: s.isPrimary,
    }))
  } catch {
    return null
  }
}

export const baseUrl = () => location.href.split('#')[0]

const opened: Partial<Record<string, Window | null>> = {}
export async function openOutput(id: OutKey | 'live') {
  const url = `${baseUrl()}#/out/${id}`
  const map = getState().settings.screenMap
  const screens = await detectScreens()
  const scr = screens?.find((s) => s.key === map[id])
  const feat = scr
    ? `popup,fullscreen,left=${scr.left},top=${scr.top},width=${scr.width},height=${scr.height}`
    : `popup,width=960,height=540,left=${80 + Object.keys(opened).length * 40},top=${80 + Object.keys(opened).length * 40}`
  const w = window.open(url, 'projecao-' + id, feat)
  if (!w) {
    alert('O navegador bloqueou a janela. Permita pop-ups para este site (ícone na barra de endereço) e tente de novo.')
    return
  }
  opened[id] = w
  if (scr) {
    try {
      w.moveTo(scr.left, scr.top)
      w.resizeTo(scr.width, scr.height)
    } catch {
      /* ignore */
    }
  }
}

export async function openAllOutputs() {
  for (const id of ['telao', 'laterais', 'retorno'] as OutKey[]) await openOutput(id)
}

function DefaultBgSection() {
  const media = useStore((s) => s.media.filter((m) => m.kind === 'image' || m.kind === 'video'))
  const cur = useStore((s) => s.settings.defaultBgId ?? '')
  const set = (p: { defaultBgId?: string | null }) => setState((s) => ({ ...s, settings: { ...s.settings, ...p } }))
  const sel = media.find((m) => m.id === cur)
  return (
    <section className="card">
      <h4>Tela de fundo padrão</h4>
      <p className="hint">Imagem (ou vídeo) que aparece ao apertar <b>Esc</b>: entra no lugar da letra e do tema, e onde tem câmera a câmera continua. Também aparece quando não há nada no ar. A <b>Tela preta (B)</b> é sempre preta.</p>
      <div className="row" style={{ alignItems: 'flex-start' }}>
        <div className="preview-box" style={{ width: 200, aspectRatio: '16/9', flex: 'none', background: '#000' }}>
          {sel?.thumb && <img src={sel.thumb} style={{ width: '100%', height: '100%', objectFit: 'fill' }} />}
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <select value={cur} onChange={(e) => set({ defaultBgId: e.target.value || null })}>
            <option value="">Nenhuma (tela preta)</option>
            {media.map((m) => <option key={m.id} value={m.id}>{m.kind === 'video' ? 'Vídeo: ' : 'Imagem: '}{m.name}</option>)}
          </select>
          <p className="hint">Importe a imagem em Arquivos (ou Biblioteca) e escolha aqui. Também dá para clicar com o botão direito no arquivo → “Usar como tela de fundo padrão”.</p>
        </div>
      </div>
    </section>
  )
}

function FullscreenSetupSection() {
  const download = () => {
    const blob = new Blob([windowsPolicyReg(location.origin)], { type: 'text/plain' })
    downloadBlob(blob, 'projecao-tela-cheia.reg')
  }
  return (
    <section className="card">
      <h4>Saídas sempre em tela cheia</h4>
      <p className="hint">
        Telão, laterais e TV de retorno abrem e ficam em tela cheia, por cima de tudo, sem barra de título nem botões de fechar/minimizar.
        Para isso acontecer <b>sem precisar clicar em cada tela</b>, configure o computador da igreja uma vez:
      </p>
      <ol className="steps">
        <li>
          <b>Baixe o arquivo de configuração</b>
          <p>Ele libera para este site: tela cheia automática, pop-ups, posição das janelas e a câmera/placa de captura sem perguntar (Chrome e Edge no Windows). Se já instalou antes, instale de novo.</p>
          <Btn small kind="primary" icon={ShieldCheck} onClick={download}>Baixar configuração (.reg)</Btn>
        </li>
        <li>
          <b>Dê dois cliques no arquivo baixado</b>
          <p>Aceite o aviso do Windows (Sim → Sim → OK). Precisa ser um usuário administrador.</p>
        </li>
        <li>
          <b>Feche e abra o navegador de novo</b>
          <p>Depois disso, “Abrir saídas” já abre cada tela em tela cheia. O Chrome passa a mostrar “gerenciado pela organização”: é normal.</p>
        </li>
      </ol>
      <p className="hint" style={{ marginTop: 12 }}>Sem essa configuração, basta clicar uma vez em cada tela. Não existe atalho para sair da tela cheia nas saídas; para fechar uma, clique nela e use Alt+F4.</p>
    </section>
  )
}

function ScreensSection() {
  const map = useStore((s) => s.settings.screenMap)
  const [screens, setScreens] = useState<ScreenInfo[] | null | undefined>(undefined)
  const detect = async () => setScreens(await detectScreens())
  useEffect(() => {
    detect()
  }, [])
  return (
    <section className="card">
      <h4>Telas (saídas HDMI)</h4>
      <p className="hint">
        Escolha em qual monitor cada saída abre. Na primeira vez o Chrome pede permissão para “gerenciar janelas” — aceite.
        Cada saída abre em tela cheia no monitor escolhido.
      </p>
      {screens === null && (
        <div className="help-box warn">
          Não consegui listar os monitores. Use o <b>Google Chrome</b> ou <b>Edge</b> atualizado e clique em “Detectar telas”.
          Se continuar, as janelas abrem soltas: arraste cada uma para o monitor certo e clique nela.
        </div>
      )}
      <div className="row" style={{ marginBottom: 10 }}>
        <Btn icon={RefreshCw} onClick={detect}>Detectar telas</Btn>
        {screens && <span className="hint">{screens.length} tela(s) encontrada(s)</span>}
      </div>
      {screens && (
        <div className="screen-map">
          <div className="screens-vis">
            {(() => {
              const minL = Math.min(...screens.map((s) => s.left))
              const minT = Math.min(...screens.map((s) => s.top))
              const maxR = Math.max(...screens.map((s) => s.left + s.width))
              const maxB = Math.max(...screens.map((s) => s.top + s.height))
              const W = maxR - minL
              const H = maxB - minT
              return (
                <div style={{ position: 'relative', width: '100%', aspectRatio: `${W}/${H}` }}>
                  {screens.map((s, i) => {
                    const outs = (Object.keys(OUT_NAMES) as OutKey[]).filter((k) => map[k] === s.key)
                    return (
                      <div key={s.key} className="screen-box" style={{ left: ((s.left - minL) / W) * 100 + '%', top: ((s.top - minT) / H) * 100 + '%', width: (s.width / W) * 100 + '%', height: (s.height / H) * 100 + '%' }}>
                        <b>{i + 1}</b>
                        <small>{s.width}×{s.height}{s.primary ? ' · principal' : ''}</small>
                        {outs.map((o) => <span key={o}>{OUT_NAMES[o].split(' (')[0]}</span>)}
                      </div>
                    )
                  })}
                </div>
              )
            })()}
          </div>
          {(Object.keys(OUT_NAMES) as OutKey[]).map((k) => (
            <div key={k} className="row screen-row">
              <b>{OUT_NAMES[k]}</b>
              <select value={map[k] ?? ''} onChange={(e) => setState((s) => ({ ...s, settings: { ...s.settings, screenMap: { ...s.settings.screenMap, [k]: e.target.value } } }))}>
                <option value="">— janela solta —</option>
                {screens.map((s, i) => (
                  <option key={s.key} value={s.key}>Tela {i + 1}: {s.label} ({s.width}×{s.height}){s.primary ? ' — principal' : ''}</option>
                ))}
              </select>
              <Btn small onClick={() => openOutput(k)}>Abrir</Btn>
            </div>
          ))}
        </div>
      )}
      {!screens && (
        <div className="row">
          {(Object.keys(OUT_NAMES) as OutKey[]).map((k) => (
            <Btn key={k} small onClick={() => openOutput(k)}>Abrir {OUT_NAMES[k].split(' (')[0]}</Btn>
          ))}
        </div>
      )}
      <div className="row" style={{ marginTop: 10 }}>
        <Btn icon={MonitorUp} kind="primary" onClick={openAllOutputs}>Abrir todas as saídas</Btn>
      </div>
    </section>
  )
}

// ---------------- câmera ----------------
function CameraSection() {
  const deviceId = useStore((s) => s.live.cameraDeviceId)
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [err, setErr] = useState('')
  const vref = useRef<HTMLVideoElement>(null)
  const list = async () => {
    try {
      const d = await navigator.mediaDevices.enumerateDevices()
      setDevices(d.filter((x) => x.kind === 'videoinput'))
    } catch (e: any) {
      setErr(e.message)
    }
  }
  const allow = async () => {
    setErr('')
    const s = await getCameraStream(deviceId)
    if (!s) setErr('Não foi possível abrir a câmera / placa de captura. Verifique se está conectada e se outro programa (ex.: OBS) não está usando.')
    else if (vref.current) {
      vref.current.srcObject = s
      vref.current.play().catch(() => {})
    }
    list()
  }
  useEffect(() => {
    list()
  }, [])
  useEffect(() => {
    if (devices.some((d) => d.label)) allow()
  }, [deviceId])
  return (
    <section className="card">
      <h4>Câmera / placa de captura (sinal da live)</h4>
      <p className="hint">A placa HDMI→USB aparece como uma câmera. Escolha ela aqui. Ela vai para as cenas que têm câmera ligada.</p>
      <div className="row">
        <select value={deviceId} onChange={(e) => setLive((l) => ({ ...l, cameraDeviceId: e.target.value }))} style={{ flex: 1 }}>
          <option value="">Padrão do sistema</option>
          {devices.map((d, i) => (
            <option key={d.deviceId || i} value={d.deviceId}>{d.label || `Câmera ${i + 1} (permita o acesso para ver o nome)`}</option>
          ))}
        </select>
        <Btn onClick={allow}>Permitir / testar</Btn>
      </div>
      {err && <div className="help-box warn">{err}</div>}
      <div className="preview-box" style={{ aspectRatio: '16/9', marginTop: 10, maxWidth: 420 }}>
        <video ref={vref} muted playsInline autoPlay style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
      </div>
      <p className="hint">Importante: a placa de captura só pode ser usada por um programa por vez no Windows. Feche o OBS deste computador antes de usar.</p>
    </section>
  )
}

// ---------------- live / OBS ----------------
function LiveSection() {
  const room = useStore((s) => s.settings.roomId)
  const enabled = useStore((s) => s.settings.liveEnabled)
  const chroma = useStore((s) => s.live.liveChroma)
  const [, force] = useState(0)
  useEffect(() => {
    const l = () => force((x) => x + 1)
    peerStatus.listeners.add(l)
    return () => {
      peerStatus.listeners.delete(l)
    }
  }, [])
  const env = useStore((s) => s.settings.envios)
  // com o Supabase configurado, o link leva também o caminho pela internet (funciona em qualquer rede)
  const sbParam = env?.url && env.key ? '&sb=' + b64e(JSON.stringify({ u: cleanUrl(env.url), k: env.key.trim() })) : ''
  const url = `${baseUrl()}#/out/live?room=${room}${sbParam}`
  return (
    <section className="card">
      <h4>Letra para a live (OBS no computador da live)</h4>
      <p className="hint">
        No OBS do computador da live: <b>Fontes → + → Navegador</b>, cole o endereço abaixo, largura <b>1920</b> e altura <b>1080</b>.
        A letra chega com fundo transparente pela internet/rede, sem cabo. Use o estilo “Live” nas cenas para definir o visual.
      </p>
      <div className="row">
        <input readOnly value={url} style={{ flex: 1, fontFamily: 'monospace' }} onFocus={(e) => e.target.select()} />
        <Btn kind="primary" onClick={() => { navigator.clipboard.writeText(url); toast('Endereço copiado') }}>Copiar</Btn>
      </div>
      {sbParam ? (
        <p className="hint" style={{ marginTop: 6 }}>
          Este link usa dois caminhos: direto entre os computadores e pela internet (Supabase), que funciona mesmo em redes que bloqueiam a conexão direta.
          <b> Se o OBS já tinha o link antigo, cole este de novo.</b> Caminho pela internet: <b>{relayState}</b> · OBS recebendo pela internet: <b>{relayClients}</b>.
          <br />Não aparece no OBS? Abra este <button className="link" style={{ margin: 0 }} onClick={() => { navigator.clipboard.writeText(url + '&diag=1'); toast('Link de diagnóstico copiado') }}>link de diagnóstico</button> no OBS (ou no Chrome do computador da live) para ver o que está acontecendo.
        </p>
      ) : (
        <p className="hint" style={{ marginTop: 6 }}>Dica: configure o <b>Envio para pastores</b> (Supabase) para o link também funcionar em redes que bloqueiam a conexão direta.</p>
      )}
      <div className="row" style={{ marginTop: 8 }}>
        <Toggle
          label="Enviar letra para a live"
          value={enabled}
          onChange={(v) => {
            setState((s) => ({ ...s, settings: { ...s.settings, liveEnabled: v } }))
            if (v) startLivePeer(room)
            else stopLivePeer()
          }}
        />
        <span className={'status-pill ' + (peerStatus.state === 'online' ? 'ok' : '')}>
          {peerStatus.state}{peerStatus.state === 'online' ? ` · ${peerStatus.clients} OBS conectado(s)` : ''}
        </span>
        <Btn
          small
          kind="ghost"
          onClick={() => {
            if (!confirm('Gerar um novo código de sala? Vai precisar colar o novo endereço no OBS.')) return
            const r = Math.random().toString(36).slice(2, 8)
            stopLivePeer()
            setState((s) => ({ ...s, settings: { ...s.settings, roomId: r } }))
            if (enabled) setTimeout(() => startLivePeer(r), 500)
          }}
        >
          Novo código
        </Btn>
      </div>
      <details style={{ marginTop: 10 }}>
        <summary>Alternativa por cabo (chroma key)</summary>
        <p className="hint">
          Se preferir mandar por HDMI, abra a saída “Live” numa tela e no OBS use o filtro <b>Chroma Key</b> (verde).
        </p>
        <div className="row">
          <Toggle label="Fundo verde (chroma)" value={chroma} onChange={(v) => setLive((l) => ({ ...l, liveChroma: v }))} />
          <Btn small onClick={() => openOutput('live')}>Abrir saída Live neste PC</Btn>
        </div>
      </details>
    </section>
  )
}

function EnviosSection() {
  const saved = useStore((s) => s.settings.envios)
  const [status, setStatus] = useState<'' | 'ok' | 'testing' | string>('')
  const [qr, setQr] = useState(false)
  useEffect(() => {
    if (!getState().settings.envios)
      setState((s) => ({ ...s, settings: { ...s.settings, envios: { url: '', key: '', up: randomCode(), admin: randomCode() } } }))
  }, [])
  if (!saved) return null
  const cfg: EnviosConfig = saved
  const set = (p: Partial<EnviosConfig>) => setState((s) => ({ ...s, settings: { ...s.settings, envios: { ...cfg, ...p } } }))
  const ready = !!(cfg.url && cfg.key)
  const link = ready ? uploadLink(baseUrl(), cfg) : ''
  const copy = (t: string, msg: string) => {
    navigator.clipboard.writeText(t)
    toast(msg)
  }
  const test = async () => {
    setStatus('testing')
    try {
      const okUp = await checkUploadCode(cfg)
      await listEnvios(cfg)
      if (!okUp) throw new Error('os códigos não batem — rode o script do passo 2 de novo')
      if ((await schemaVersion(cfg)) < SCHEMA_VERSION) throw new Error('o sistema foi atualizado — copie o script do passo 2 e rode de novo no Supabase')
      setStatus('ok')
      refreshEnvios(true)
    } catch (e: any) {
      setStatus(e?.message || String(e))
    }
  }
  const steps = (
    <>
      <ol className="steps env-steps">
        <li>
          <b>Crie uma conta grátis</b>
          <p>Em <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com</a> → <i>New project</i> (qualquer nome, região São Paulo, guarde a senha).</p>
        </li>
        <li>
          <b>Crie a estrutura</b>
          <p>No projeto: <i>SQL Editor</i> → <i>New query</i> → cole o script → <i>Run</i>.</p>
          <Btn small kind="primary" onClick={() => copy(setupSql(cfg), 'Script copiado')}>Copiar script</Btn>
        </li>
        <li>
          <b>Conecte este painel</b>
          <p>Em <i>Project Settings → API Keys</i>/<i>Data API</i>: copie a <i>Project URL</i> e a chave <i>publishable</i> (ou <i>anon</i>).</p>
          <div className="env-fields">
            <input placeholder="https://xxxx.supabase.co" value={cfg.url} onChange={(e) => { set({ url: e.target.value.trim() }); setStatus('') }} />
            <input placeholder="Chave publishable / anon" value={cfg.key} onChange={(e) => { set({ key: e.target.value.trim() }); setStatus('') }} />
          </div>
          <div className="row">
            <Btn small disabled={!ready || status === 'testing'} onClick={test}>Testar conexão</Btn>
            {status === 'ok' && <span className="status-pill ok">conectado</span>}
            {status === 'testing' && <span className="status-pill">testando…</span>}
            {status && status !== 'ok' && status !== 'testing' && <span className="hint" style={{ color: 'var(--live)' }}>{status}</span>}
          </div>
        </li>
      </ol>
      <p className="hint" style={{ marginTop: 12 }}>
        <b>Trocar códigos (se o link vazar):</b> gera códigos novos; depois rode o script de novo e mande o link novo — o antigo para de funcionar.
      </p>
      <Btn small kind="danger" onClick={() => { if (confirm('Gerar códigos novos? O link atual para de funcionar até você rodar o script de novo no Supabase.')) { set({ up: randomCode(), admin: randomCode() }); setStatus('') } }}>Gerar novos códigos</Btn>
    </>
  )
  return (
    <section className="card">
      <h4>Link de envio para os pastores</h4>
      {ready ? (
        <>
          <p className="hint">Mande este link (ou mostre o QR code) para quem vai enviar slides, vídeos e avisos. Quem tem o link só consegue enviar — a lista fica só aqui, na aba <b>Envios</b>.</p>
          <div className="row">
            <input readOnly value={link} style={{ flex: 1, fontFamily: 'var(--mono)', fontSize: 11 }} onFocus={(e) => e.target.select()} />
            <Btn kind="primary" icon={Copy} onClick={() => copy(link, 'Link copiado')}>Copiar</Btn>
            <Btn icon={QrCode} onClick={() => setQr(true)}>QR code</Btn>
            <Btn icon={ExternalLink} onClick={() => window.open(link, '_blank')} title="Abrir a página de envio">Abrir</Btn>
          </div>
          <details style={{ marginTop: 12 }}>
            <summary>Configuração do servidor (Supabase)</summary>
            {steps}
          </details>
        </>
      ) : (
        <>
          <p className="hint">Configure o servidor gratuito uma vez para gerar o link.</p>
          {steps}
        </>
      )}
      {qr && <QrModal link={link} onClose={() => setQr(false)} />}
    </section>
  )
}

function QrModal({ link, onClose }: { link: string; onClose: () => void }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(link)
    q.make()
    return q.createSvgTag({ cellSize: 8, margin: 3, scalable: true })
  }, [link])
  const download = () => {
    const img = new Image()
    img.onload = () => {
      const c = document.createElement('canvas')
      c.width = c.height = 1200
      const g = c.getContext('2d')!
      g.fillStyle = '#fff'
      g.fillRect(0, 0, 1200, 1200)
      g.drawImage(img, 0, 0, 1200, 1200)
      c.toBlob((b) => b && downloadBlob(b, 'qr-envio-projecao.png'))
    }
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  }
  return (
    <Modal title="QR code — envio para a projeção" onClose={onClose} footer={<><Btn icon={Download} onClick={download}>Baixar imagem</Btn><Btn kind="primary" onClick={onClose}>Fechar</Btn></>}>
      <div className="qr-box">
        <div className="qr-img" dangerouslySetInnerHTML={{ __html: svg }} />
        <p>Aponte a câmera do celular para abrir a página de envio.</p>
      </div>
    </Modal>
  )
}

function AiSection() {
  const saved = useStore((s) => s.settings.ai)
  const ai: AiSettings = { ...defaultAi(), ...saved }
  const [status, setStatus] = useState('')
  const hasKey = !!(ai.provider === 'claude' ? ai.claudeKey : ai.geminiKey).trim()
  const [editing, setEditing] = useState(false)
  const set = (p: Partial<AiSettings>) => { setState((s) => ({ ...s, settings: { ...s.settings, ai: { ...ai, ...p } } })); setStatus('') }
  const test = async () => {
    setStatus('testando…')
    try {
      await aiTest(ai)
      setStatus('ok')
    } catch (e: any) {
      setStatus(e?.message || String(e))
    }
  }
  const mask = (k: string) => (k.trim() ? '•••• ' + k.trim().slice(-4) : '')
  const open = editing || !hasKey
  return (
    <section className="card">
      <h4>IA dos slides</h4>
      <p className="hint">
        A IA lê o material do pastor (slides, Word ou PDF), entende o conteúdo, tira o que sobra e monta slides em tópicos.
        Versículos ficam como estão. A chave fica salva só neste computador (não vai no backup).
      </p>
      {!open ? (
        <div className="ai-locked">
          <Lock size={16} />
          <div>
            <b>IA ativada — {ai.provider === 'claude' ? 'Claude' : 'Gemini'}</b>
            <span className="hint mono">chave {mask(ai.provider === 'claude' ? ai.claudeKey : ai.geminiKey)}</span>
          </div>
          <div className="grow" />
          <Btn small disabled={status === 'testando…'} onClick={test}>Testar</Btn>
          <Btn small kind="ghost" onClick={() => { if (confirm('Mexer na chave da IA? Só o responsável pela projeção deve alterar.')) setEditing(true) }}>Alterar</Btn>
        </div>
      ) : (
        <>
          <div className="row wrap" style={{ marginBottom: 10 }}>
            <button className={'chip' + (ai.provider === 'gemini' ? ' on' : '')} onClick={() => set({ provider: 'gemini' })}>Gemini (Google, grátis)</button>
            <button className={'chip' + (ai.provider === 'claude' ? ' on' : '')} onClick={() => set({ provider: 'claude' })}>Claude (Anthropic)</button>
          </div>
          {ai.provider === 'claude' ? (
            <>
              <p className="hint">Crie a chave em <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer">console.anthropic.com → API Keys</a>. Usa o modelo Claude Opus 5.5 (poucos centavos por pregação).</p>
              <input type="password" autoComplete="off" placeholder="sk-ant-…" value={ai.claudeKey} onChange={(e) => set({ claudeKey: e.target.value })} style={{ width: '100%', fontFamily: 'var(--mono)' }} />
              <label className="field" style={{ marginTop: 8 }}><span>Chave do Gemini (opcional — o Claude não gera imagens; com ela dá para criar imagens e sobreposições)</span><input type="password" autoComplete="off" value={ai.geminiKey} onChange={(e) => set({ geminiKey: e.target.value })} style={{ fontFamily: 'var(--mono)' }} /></label>
            </>
          ) : (
            <>
              <p className="hint">Crie a chave grátis em <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>. No plano grátis há limite diário e o Google pode usar o conteúdo enviado para melhorar os produtos dele.</p>
              <input type="password" autoComplete="off" placeholder="Chave do Gemini" value={ai.geminiKey} onChange={(e) => set({ geminiKey: e.target.value })} style={{ width: '100%', fontFamily: 'var(--mono)' }} />
              <div className="row" style={{ marginTop: 8, gap: 10 }}>
                <label className="field grow"><span>Modelo de texto</span><input value={ai.geminiModel} onChange={(e) => set({ geminiModel: e.target.value })} /></label>
                <label className="field grow"><span>Modelo de imagens</span><input value={ai.imageModel || DEFAULT_IMAGE_MODEL} onChange={(e) => set({ imageModel: e.target.value })} /></label>
              </div>
            </>
          )}
          <div className="row" style={{ marginTop: 10 }}>
            <Btn small disabled={status === 'testando…' || !hasKey} onClick={test}>Testar</Btn>
            {hasKey && <Btn small kind="primary" icon={Lock} onClick={() => setEditing(false)}>Salvar e esconder</Btn>}
          </div>
        </>
      )}
      {status && (
        <div className="row" style={{ marginTop: 8 }}>
          {status === 'ok' ? <span className="status-pill ok">funcionando</span> : <span className="hint" style={{ color: status === 'testando…' ? undefined : 'var(--live)' }}>{status}</span>}
        </div>
      )}
    </section>
  )
}

function BackupSection() {
  const ref = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  return (
    <section className="card card-sm">
      <h4>Backup</h4>
      <p className="hint">Tudo fica salvo neste navegador. Exporte para levar a outro computador e importe lá.</p>
      <div className="row">
        <Btn small disabled={busy} onClick={async () => { setBusy(true); await exportBackup(); setBusy(false) }} icon={Download}>Exportar</Btn>
        <Btn small icon={Upload} onClick={() => ref.current?.click()}>Importar</Btn>
        <input
          ref={ref}
          type="file"
          accept=".zip"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            if (f && confirm('Importar vai SUBSTITUIR tudo que está neste computador. Continuar?')) {
              try {
                await importBackup(f)
              } catch (er: any) {
                alert(er.message)
              }
            }
            e.target.value = ''
          }}
        />
      </div>
    </section>
  )
}

function ShortcutsNote() {
  const rows = [
    ['→ ↓ PgDn Espaço', 'próximo slide'],
    ['← ↑ PgUp', 'slide anterior'],
    ['Esc', 'tela de fundo padrão'],
    ['1', 'limpar letra'],
    ['B ou .', 'tela preta'],
    ['M', 'tirar mídia'],
    ['A', 'aviso'],
    ['Shift + 1…9', 'cena'],
  ]
  return (
    <div className="settings-shortcuts">
      <small>Atalhos</small>
      {rows.map(([k, d]) => (
        <div key={k}><code>{k}</code><span>{d}</span></div>
      ))}
    </div>
  )
}

type SettingsTab = 'telas' | 'envios' | 'ia' | 'backup'
const SETTINGS_TABS: { id: SettingsTab; label: string; icon: typeof Monitor }[] = [
  { id: 'telas', label: 'Telas, câmera e OBS', icon: Monitor },
  { id: 'envios', label: 'Envio para pastores', icon: Send },
  { id: 'ia', label: 'IA dos slides', icon: Sparkles },
  { id: 'backup', label: 'Backup', icon: Archive },
]

export function SettingsPage() {
  const [tab, setTab] = useState<SettingsTab>('telas')
  return (
    <div className="settings-page">
      <nav className="settings-nav">
        {SETTINGS_TABS.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <t.icon size={15} strokeWidth={1.75} />
            {t.label}
          </button>
        ))}
        <div className="grow" />
        <ShortcutsNote />
      </nav>
      <div className="settings-body">
        {tab === 'telas' && (
          <>
            <ScreensSection />
            <DefaultBgSection />
            <FullscreenSetupSection />
            <CameraSection />
            <LiveSection />
          </>
        )}
        {tab === 'envios' && <EnviosSection />}
        {tab === 'ia' && <AiSection />}
        {tab === 'backup' && <BackupSection />}
      </div>
    </div>
  )
}
