import { useEffect, useState } from 'react'
import type { Deck } from '../core/deck'
import { DeckSlideView } from '../render/DeckView'
import { getDeck } from '../render/Slides'
import { deleteBlob, saveBlob } from '../core/db'
import { uid } from '../core/defaults'

/** Abre uma janela com todos os slides em páginas 16:9 e chama "Imprimir → Salvar como PDF". */
export async function downloadDeckPdf(deck: Deck) {
  const id = 'print-' + uid()
  await saveBlob(id, new Blob([JSON.stringify(deck)], { type: 'application/json' }))
  const w = window.open(`${location.href.split('#')[0]}#/imprimir/${id}`, '_blank')
  if (!w) alert('O navegador bloqueou a janela. Permita pop-ups para este site e tente de novo.')
}

export function PrintDeck({ id }: { id: string }) {
  const [deck, setDeck] = useState<Deck | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    document.body.classList.add('print-body')
    getDeck(id).then((d) => {
      if (!d) return setErr('Apresentação não encontrada. Feche esta janela e clique em baixar de novo.')
      setDeck(d)
      document.title = d.name
      // arquivo temporário: apaga depois de um tempo (se recarregar a janela, ainda funciona)
      window.setTimeout(() => deleteBlob(id).catch(() => {}), 10 * 60 * 1000)
    })
  }, [id])
  useEffect(() => {
    if (!deck) return
    // espera as fontes e os fundos animados desenharem antes de abrir a impressão
    let t = 0
    document.fonts.ready.then(() => (t = window.setTimeout(() => window.print(), 1800)))
    return () => clearTimeout(t)
  }, [deck])
  if (err) return <div className="print-bar">{err}</div>
  if (!deck) return <div className="print-bar">Preparando os slides…</div>
  return (
    <>
      <div className="print-bar">
        <b>{deck.name}</b> · {deck.slides.length} slides — na janela de impressão, em <b>Destino</b>, escolha <b>Salvar como PDF</b>.
        <button className="btn btn-primary" onClick={() => window.print()}>Salvar PDF</button>
      </div>
      {deck.slides.map((s, i) => (
        <div key={i} className="print-slide">
          <DeckSlideView slide={s} style={deck.style} maxW={1920} />
        </div>
      ))}
    </>
  )
}
