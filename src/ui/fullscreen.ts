import { useEffect, useState } from 'react'

/**
 * Tela cheia do painel do operador: só pelo botão ⛶ no canto de cima (ao lado do relógio).
 * O Esc fica "travado": um toque continua limpando a letra; para sair da tela cheia, segure o Esc.
 */
export const isFullscreen = () => !!document.fullscreenElement

export async function enterFullscreen() {
  if (isFullscreen()) return
  try {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
    await (navigator as any).keyboard?.lock?.(['Escape']).catch(() => {})
  } catch {
    /* o navegador recusou (precisa de um clique) */
  }
}

export async function exitFullscreen() {
  ;(navigator as any).keyboard?.unlock?.()
  if (isFullscreen()) await document.exitFullscreen().catch(() => {})
}

export const toggleFullscreen = () => (isFullscreen() ? exitFullscreen() : enterFullscreen())

export function useIsFullscreen() {
  const [fs, setFs] = useState(isFullscreen)
  useEffect(() => {
    const on = () => setFs(isFullscreen())
    document.addEventListener('fullscreenchange', on)
    return () => document.removeEventListener('fullscreenchange', on)
  }, [])
  return fs
}

/**
 * Saídas (telão, laterais, retorno): ficam SEMPRE em tela cheia, sem barra de título nem botões.
 * - Tenta entrar sozinha assim que abre e sempre que a janela ganha foco ou sai da tela cheia.
 *   Sem clique, o Chrome/Edge só deixa se a política "tela cheia automática" estiver instalada
 *   (Ajustes → Telas → "Configurar este computador").
 * - Sem a política, entra no primeiro clique ou tecla na janela.
 * - Não existe atalho para sair (o Esc fica travado). Para fechar: Alt+F4 na janela.
 */
export function useForcedFullscreen(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return
    const go = () => {
      if (isFullscreen()) return
      document.documentElement
        .requestFullscreen({ navigationUI: 'hide' } as FullscreenOptions)
        .then(() => (navigator as any).keyboard?.lock?.(['Escape']).catch(() => {}))
        .catch(() => {})
    }
    const onChange = () => {
      if (!isFullscreen()) setTimeout(go, 300)
    }
    const onVis = () => document.visibilityState === 'visible' && go()
    go()
    document.addEventListener('fullscreenchange', onChange)
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('focus', go)
    window.addEventListener('pointerdown', go, true)
    window.addEventListener('keydown', go, true)
    return () => {
      document.removeEventListener('fullscreenchange', onChange)
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('focus', go)
      window.removeEventListener('pointerdown', go, true)
      window.removeEventListener('keydown', go, true)
    }
  }, [enabled])
}

/** Arquivo .reg que libera tela cheia automática, pop-ups e posição das janelas para este site (Chrome e Edge no Windows). */
export function windowsPolicyReg(origin: string) {
  const keys = ['AutomaticFullscreenAllowedForUrls', 'PopupsAllowedForUrls', 'WindowManagementAllowedForUrls', 'VideoCaptureAllowedUrls']
  const lines = ['Windows Registry Editor Version 5.00', '']
  for (const browser of ['Google\\Chrome', 'Microsoft\\Edge'])
    for (const k of keys) lines.push(`[HKEY_LOCAL_MACHINE\\SOFTWARE\\Policies\\${browser}\\${k}]`, `"50"="${origin}"`, '')
  return lines.join('\r\n')
}
