import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import './styles.css'
import { loadState } from './core/store'
import { ControlApp } from './pages/ControlApp'
import { OutputPage } from './pages/OutputPage'
import { UploadPage } from './pages/UploadPage'
import { PrintDeck } from './pages/PrintDeck'
import type { OutputId } from './core/types'

function parseHash() {
  const h = location.hash.replace(/^#\/?/, '')
  const [path, query] = h.split('?')
  const params = new URLSearchParams(query ?? '')
  if (path === 'enviar') return { upload: params.get('c') }
  const pr = path.match(/^imprimir\/(.+)$/)
  if (pr) return { print: pr[1] }
  const m = path.match(/^out\/(telao|laterais|retorno|live)$/)
  return m ? { out: m[1] as OutputId, room: params.get('room') ?? undefined, sb: params.get('sb') ?? undefined, diag: params.has('diag') } : null
}

function Root() {
  const [route, setRoute] = useState(parseHash)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const on = () => setRoute(parseHash())
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  useEffect(() => {
    if (!route) loadState().then(() => setReady(true))
  }, [route])
  if (route && 'upload' in route) return <UploadPage param={route.upload ?? null} />
  if (route && 'print' in route) return <PrintDeck key={route.print} id={route.print!} />
  if (route) return <OutputPage id={route.out} room={route.room} sb={route.sb} diag={route.diag} />
  if (!ready) return <div className="loading">Carregando…</div>
  return <ControlApp />
}

createRoot(document.getElementById('root')!).render(<Root />)
