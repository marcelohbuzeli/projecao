/**
 * Bíblias da coletânea github.com/damarals/biblias (18 versões em português).
 * Cada computador/celular baixa os livros direto do repositório (raw.githubusercontent, com CORS)
 * e guarda no banco local do navegador. Instala sozinho na primeira vez que o painel abre.
 */
import type { BibleVersion } from './types'
import { BOOKS_PT } from './bible'
import { saveBible } from './db'
import { getState, setState } from './store'

export const ONLINE_BIBLES: { abbrev: string; name: string }[] = [
  { abbrev: 'NVI', name: 'Nova Versão Internacional' },
  { abbrev: 'NAA', name: 'Nova Almeida Atualizada' },
  { abbrev: 'ARA', name: 'Almeida Revista e Atualizada' },
  { abbrev: 'ARC', name: 'Almeida Revista e Corrigida' },
  { abbrev: 'ACF', name: 'Almeida Corrigida e Fiel' },
  { abbrev: 'NVT', name: 'Nova Versão Transformadora' },
  { abbrev: 'NTLH', name: 'Nova Tradução na Linguagem de Hoje' },
  { abbrev: 'AS21', name: 'Almeida Século 21' },
  { abbrev: 'KJA', name: 'King James Atualizada' },
  { abbrev: 'KJF', name: 'King James Fiel' },
  { abbrev: 'NBV', name: 'Nova Bíblia Viva' },
  { abbrev: 'JFAA', name: 'Almeida Atualizada' },
  { abbrev: 'TB', name: 'Tradução Brasileira' },
  { abbrev: 'BLIVRE', name: 'Bíblia Livre' },
  { abbrev: 'ALM1911', name: 'Almeida 1911' },
  { abbrev: 'OL', name: 'O Livro' },
  { abbrev: 'MENS', name: 'A Mensagem' },
  { abbrev: 'VFL', name: 'Versão Fácil de Ler' },
]

const CODES = 'GEN EXO LEV NUM DEU JOS JDG RUT 1SA 2SA 1KI 2KI 1CH 2CH EZR NEH EST JOB PSA PRO ECC SNG ISA JER LAM EZK DAN HOS JOL AMO OBA JON MIC NAM HAB ZEP HAG ZEC MAL MAT MRK LUK JHN ACT ROM 1CO 2CO GAL EPH PHP COL 1TH 2TH 1TI 2TI TIT PHM HEB JAS 1PE 2PE 1JN 2JN 3JN JUD REV'.split(' ')
const BASE = 'https://raw.githubusercontent.com/damarals/biblias/main/data/canonical'

export const onlineId = (abbrev: string) => 'gh-' + abbrev

interface CanonBook { name?: string; abbrev?: string; chapters: { number: number; verses: { number: number; text: string }[] }[] }

async function fetchJson<T>(url: string, tries = 3): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url)
      if (!r.ok) throw new Error(`erro ${r.status}`)
      return (await r.json()) as T
    } catch (e) {
      if (i >= tries - 1) throw e
      await new Promise((res) => setTimeout(res, 800 * (i + 1)))
    }
  }
}

/** Baixa uma versão inteira (66 livros) e grava no banco local. */
export async function installOnlineBible(abbrev: string, onProgress?: (done: number, total: number) => void) {
  const meta = ONLINE_BIBLES.find((b) => b.abbrev === abbrev)
  if (!meta) throw new Error('versão desconhecida')
  const books: BibleVersion['books'] = new Array(CODES.length)
  let done = 0
  let next = 0
  const worker = async () => {
    while (next < CODES.length) {
      const i = next++
      const b = await fetchJson<CanonBook>(`${BASE}/${abbrev}/${CODES[i]}.json`)
      const chapters: string[][] = []
      for (const ch of b.chapters ?? []) {
        const verses: string[] = []
        for (const v of ch.verses ?? []) verses[v.number - 1] = (v.text ?? '').trim()
        chapters[ch.number - 1] = Array.from(verses, (x) => x ?? '')
      }
      books[i] = { name: BOOKS_PT[i][0], abbrev: BOOKS_PT[i][1], chapters: Array.from(chapters, (x) => x ?? []) }
      onProgress?.(++done, CODES.length)
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker))
  const bible: BibleVersion = { id: onlineId(abbrev), name: abbrev, abbrev, books }
  await saveBible(bible)
  setState((s) => ({
    ...s,
    bibles: s.bibles.some((x) => x.id === bible.id) ? s.bibles : [...s.bibles, { id: bible.id, name: meta.abbrev, abbrev: meta.abbrev }],
    settings: { ...s.settings, bibleId: s.settings.bibleId || bible.id },
  }))
}

export const onlineStatus = { busy: '', listeners: new Set<() => void>() }
const emit = () => onlineStatus.listeners.forEach((l) => l())

let running = false
/** Instala, em segundo plano, as versões da coletânea que ainda não estão neste aparelho. */
export async function ensureOnlineBibles() {
  if (running) return
  running = true
  try {
    for (const b of ONLINE_BIBLES) {
      const s = getState()
      if (s.bibles.some((x) => x.id === onlineId(b.abbrev))) continue
      if (s.settings.biblesRemoved?.includes(b.abbrev)) continue
      onlineStatus.busy = `Baixando Bíblia ${b.abbrev}…`
      emit()
      try {
        await installOnlineBible(b.abbrev, (d, t) => {
          onlineStatus.busy = `Baixando Bíblia ${b.abbrev} (${Math.round((d / t) * 100)}%)`
          emit()
        })
      } catch (e) {
        console.warn('bíblia', b.abbrev, e)
        break // sem internet: tenta de novo na próxima vez que abrir
      }
    }
  } finally {
    onlineStatus.busy = ''
    emit()
    running = false
  }
}
