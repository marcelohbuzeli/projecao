import { useState } from 'react'
import { Copy } from 'lucide-react'
import { useStore, useSnapshot, setState, bibleLook, getState, findStyle } from '../core/store'
import type { Snapshot, TextStyle } from '../core/types'
import { Toggle, Slider, Btn, Tabs } from '../ui/common'
import { Composite, LiveComposite } from '../render/Layers'
import { StyleEditor } from './ProgramPage'
import { toast } from '../ui/uiStore'

const SAMPLE = {
  kind: 'bible' as const,
  title: 'João 3',
  text: 'Porque Deus amou o mundo de tal maneira que deu o seu Filho unigênito, para que todo aquele que nele crê não pereça, mas tenha a vida eterna.',
  next: '',
  reference: 'João 3:16',
  key: 'bible-sample',
}

type Out = 'telao' | 'laterais' | 'live'

/** Layout fixo da Bíblia: aqui se ajusta fonte, alinhamento e posição. O fundo é o que estiver no ar. */
export function BibleLayoutPage() {
  const st = useStore((s) => s)
  const bl = st.bibleLayout
  const snap = useSnapshot()
  const [out, setOut] = useState<Out>('telao')
  const styleId = out === 'telao' ? bl.telaoStyleId : out === 'laterais' ? bl.lateraisStyleId : bl.liveStyleId ?? 'st-biblia-live'
  const style = findStyle(st, styleId)
  const setBl = (p: Partial<typeof bl>) => setState((s) => ({ ...s, bibleLayout: { ...s.bibleLayout, ...p } }))
  const setBox = (p: Partial<TextStyle['box']>) =>
    setState((s) => ({ ...s, styles: s.styles.map((x) => (x.id === style.id ? { ...x, box: { ...x.box, ...p } } : x)) }))
  const fake: Snapshot = {
    ...snap,
    text: snap.text?.kind === 'bible' ? snap.text : SAMPLE,
    textVisible: true,
    media: null,
    black: false,
    alert: { ...snap.alert, visible: false },
  }
  const copyToOther = () => {
    const from = findStyle(getState(), styleId)
    const toId = out === 'telao' ? bl.lateraisStyleId : bl.telaoStyleId
    setState((s) => ({ ...s, styles: s.styles.map((x) => (x.id === toId ? { ...from, id: toId, name: x.name } : x)) }))
    toast(out === 'telao' ? 'Copiado para os laterais' : 'Copiado para o telão')
  }
  return (
    <div className="bible-layout">
      <section className="bl-stage">
        <div className="bl-head">
          <div>
            <h3>Layout da Bíblia</h3>
            <p className="hint">
              Quando um versículo vai ao ar, as telas usam sempre este layout (sem câmera e sem sobreposição). O <b>fundo</b> é o que estiver no ar — troque na tela Ao vivo.
            </p>
          </div>
          <Toggle label="Usar layout da Bíblia" value={bl.enabled} onChange={(v) => setBl({ enabled: v })} />
        </div>
        <div className={'bl-previews' + (bl.enabled ? '' : ' off')}>
          {(['telao', 'laterais'] as const).map((o) => (
            <figure key={o} className={out === o ? 'sel' : ''} onClick={() => setOut(o)}>
              <div className="preview-box"><Composite look={bibleLook(getState(), st.live.looks[o], o)} snap={fake} preview out={o} /></div>
              <figcaption>{o === 'telao' ? 'Telão central' : 'Projetores laterais'}{out === o ? ' · editando' : ''}</figcaption>
            </figure>
          ))}
          <figure className={out === 'live' ? 'sel' : ''} onClick={() => setOut('live')}>
            <div className="preview-box live-checker"><LiveComposite snap={{ ...fake, black: false, liveChroma: false, liveStyle: findStyle(st, bl.liveStyleId ?? 'st-biblia-live') }} /></div>
            <figcaption>Live (OBS) — letra sobre a transmissão{out === 'live' ? ' · editando' : ''}</figcaption>
          </figure>
        </div>
        {!bl.enabled && <p className="hint text-center">Desligado: os versículos seguem a cena que estiver no ar.</p>}
      </section>
      <aside className="bl-side">
        <Tabs
          value={out}
          onChange={setOut}
          tabs={[
            { id: 'telao', label: 'Telão' },
            { id: 'laterais', label: 'Laterais' },
            { id: 'live', label: 'Live (OBS)' },
          ]}
        />
        <div className="bl-editor">
          <h5 className="studio-h">Posição do texto</h5>
          <Slider label="Da esquerda" min={0} max={60} step={0.5} value={style.box.x} onChange={(v) => setBox({ x: v, w: Math.min(style.box.w, 100 - v) })} suffix="%" />
          <Slider label="Do topo" min={0} max={90} step={0.5} value={style.box.y} onChange={(v) => setBox({ y: v, h: Math.min(style.box.h, 100 - v) })} suffix="%" />
          <Slider label="Largura" min={20} max={100} step={0.5} value={style.box.w} onChange={(v) => setBox({ w: Math.min(v, 100 - style.box.x) })} suffix="%" />
          <Slider label="Altura" min={10} max={100} step={0.5} value={style.box.h} onChange={(v) => setBox({ h: Math.min(v, 100 - style.box.y) })} suffix="%" />
          <h5 className="studio-h">Texto</h5>
          <StyleEditor styleId={styleId} />
          {out !== 'live' && <Btn small icon={Copy} onClick={copyToOther}>{out === 'telao' ? 'Copiar este visual para os laterais' : 'Copiar este visual para o telão'}</Btn>}
        </div>
      </aside>
    </div>
  )
}
