// Packs de fundos com data para sair do ar. Os vídeos vêm junto com o sistema (pasta public/).
import type { AppState } from './store'
import type { Theme, Visual } from './types'

const PACK = 'natal2026'
/** Sai em 1º/01/2027 ao meio-dia (não à meia-noite, para não sumir no meio do culto da virada). */
export const PACK_EXPIRES = new Date(2027, 0, 1, 12, 0, 0).getTime()
const PREFIX = `builtin:${PACK}/`

const ITEMS: [file: string, name: string][] = [
  ['01-portal-vermelho', 'Natal · Portal vermelho'],
  ['02-portal-verde', 'Natal · Portal verde'],
  ['03-vitrais-vermelho', 'Natal · Vitrais vermelhos'],
  ['04-vitrais-verde', 'Natal · Vitrais verdes'],
  ['05-arcos-vermelho', 'Natal · Arcos'],
  ['06-raios-vermelhos', 'Natal · Raios vermelhos'],
  ['07-raios-laranja', 'Natal · Raios laranja'],
  ['08-losangos', 'Natal · Losangos'],
  ['09-caleidoscopio', 'Natal · Caleidoscópio'],
  ['10-medalhao', 'Natal · Príncipe da Paz'],
  ['11-coroa-manjedoura', 'Natal · Coroa e manjedoura'],
  ['12-cortina-vermelha', 'Natal · Cortina vermelha'],
  ['13-cortina-verde', 'Natal · Cortina verde'],
  ['14-raios-dourados', 'Virada · Raios dourados'],
  ['15-virada-orbitas', 'Virada · Órbitas de luz'],
]

export const isPackMedia = (id?: string) => !!id?.startsWith('builtin:')
/** Endereço do vídeo que vem junto com o sistema. mini = versão leve para as miniaturas. */
export const packUrl = (id: string, mini = false) => {
  const path = id.slice('builtin:'.length)
  return './' + (mini ? path.replace('/', '/mini/') : path)
}

const fromPack = (v: Visual) => v.type === 'media' && v.mediaId.startsWith(PREFIX)

/**
 * Antes da validade: instala o pack uma vez (se alguém apagar um fundo, ele não volta).
 * Depois: remove os fundos e tudo que aponta para eles. keepLive = não tira o que está no ar.
 */
export function applySeasonal(s: AppState, { keepLive = false, now = Date.now() } = {}): AppState {
  const installed = s.settings.packs ?? []
  if (now < PACK_EXPIRES) {
    if (installed.includes(PACK)) return s
    const add: Theme[] = ITEMS.map(([file, name]) => ({
      id: `${PACK}-${file}`, name, dim: 0,
      visual: { type: 'media', mediaId: `${PREFIX}${file}.mp4`, kind: 'video', fit: 'cover' },
    }))
    const at = s.themes.findIndex((t) => t.id === 'th-preto') + 1
    return { ...s, themes: [...s.themes.slice(0, at), ...add, ...s.themes.slice(at)], settings: { ...s.settings, packs: [...installed, PACK] } }
  }
  const themes = new Set(s.themes.filter((t) => fromPack(t.visual) && !(keepLive && t.id === s.live.themeId)).map((t) => t.id))
  const overlays = new Set(s.overlays.filter((o) => fromPack(o.visual) && !(keepLive && o.id === s.live.overlayId)).map((o) => o.id))
  if (!themes.size && !overlays.size) return s
  const swap = <T extends string | null | undefined>(id: T, gone: Set<string>, to: string | null) => (id && gone.has(id) ? to : id)
  return {
    ...s,
    themes: s.themes.filter((t) => !themes.has(t.id)),
    overlays: s.overlays.filter((o) => !overlays.has(o.id)),
    scenes: s.scenes.map((c) => ({ ...c, themeId: swap(c.themeId, themes, 'th-preto') as string | null, overlayId: swap(c.overlayId, overlays, null) as string | null })),
    service: s.service.map((i) => (i.type === 'song' && i.themeId && themes.has(i.themeId) ? { ...i, themeId: undefined } : i)),
    live: { ...s.live, themeId: swap(s.live.themeId, themes, 'th-preto') as string | null, overlayId: swap(s.live.overlayId, overlays, null) as string | null },
  }
}
