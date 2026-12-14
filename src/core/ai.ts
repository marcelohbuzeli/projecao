/**
 * IA do recriador de slides: lê o conteúdo extraído do PowerPoint/PDF e devolve slides estruturados
 * (capa, tópicos, versículo, frase…) já resumidos para acompanhar a pregação.
 * Provedores: Claude (chave da Anthropic do usuário) ou Gemini (chave grátis do Google AI Studio).
 * A chave fica só neste navegador (não vai no backup).
 */
import { z } from 'zod'
import type { DeckSlide } from './deck'

export type AiProvider = 'claude' | 'gemini'
export interface AiSettings {
  provider: AiProvider
  claudeKey: string
  geminiKey: string
  geminiModel: string
}
export const defaultAi = (): AiSettings => ({ provider: 'claude', claudeKey: '', geminiKey: '', geminiModel: 'gemini-flash-latest' })
export const aiReady = (a?: AiSettings) => !!a && (a.provider === 'claude' ? !!a.claudeKey.trim() : !!a.geminiKey.trim())

const LAYOUTS = ['capa', 'secao', 'topicos', 'versiculo', 'frase', 'imagem', 'texto'] as const
export type SlideLayout = (typeof LAYOUTS)[number]

const AiSlide = z.object({
  layout: z.enum(LAYOUTS),
  kicker: z.string(),
  title: z.string(),
  highlight: z.string(),
  subtitle: z.string(),
  items: z.array(z.string()),
  verseText: z.string(),
  verseRef: z.string(),
  source: z.number().int(),
})
const AiDeck = z.object({ slides: z.array(AiSlide) })
type AiDeckT = z.infer<typeof AiDeck>

const SYSTEM = `Você é designer de apresentações de uma igreja brasileira. Recebe o conteúdo de slides que um pastor preparou para a pregação e devolve os mesmos slides reorganizados para projeção num telão.

O objetivo é a congregação ACOMPANHAR a pregação, não ler tudo o que o pastor fala. Por isso:
- Mantenha a ordem e o sentido dos slides. Não invente conteúdo, não acrescente ideias, não mude a teologia. Você só reorganiza, resume e tira o que sobra.
- Parágrafos longos viram de 2 a 5 tópicos curtos (no máximo ~10 palavras cada), com as palavras do próprio pastor sempre que possível.
- Textos bíblicos são sagrados: nunca resuma nem reescreva um versículo citado. Copie o texto como veio e coloque a referência (ex.: "Mateus 17:20") em verseRef. Se o versículo for muito longo (mais de ~60 palavras), divida em dois slides seguidos com a mesma referência, sem cortar palavras.
- Tire o que é desnecessário na projeção: números de página, rodapés, nome do arquivo, datas repetidas, "obrigado", links, avisos de direitos, textos repetidos em todos os slides, instruções para o próprio pastor.
- Pode juntar slides quase vazios com o seguinte, ou dividir um slide muito cheio em dois. Slides que só têm uma imagem continuam como layout "imagem".

Para cada slide escolha o layout:
- "capa": abertura da mensagem (título da pregação; subtitle com pregador/série/data se houver).
- "secao": início de uma parte ("1. A fé começa pequena", "Parte 2"…). Use kicker para o número/rótulo ("PONTO 1", "PARTE 2").
- "topicos": título + items (2 a 6 tópicos curtos).
- "versiculo": verseText + verseRef (title vazio ou bem curto, ex.: "Leitura").
- "frase": uma frase de impacto curta, em title.
- "imagem": quando o slide original é essencialmente uma imagem; title curto opcional.
- "texto": só quando nada acima servir (subtitle com no máximo 2 frases curtas).

Campos (sempre preencha todos; use "" ou [] quando não houver):
- kicker: rótulo pequeno acima do título, em poucas palavras (ex.: "PONTO 1", "LEITURA", "APLICAÇÃO"). Pode ser "".
- title: curto e forte (até ~8 palavras).
- highlight: UMA palavra ou expressão curta que já está no title para destacar em cor (ou "").
- subtitle: linha de apoio curta (ou "").
- items: tópicos (só em "topicos"; senão []).
- verseText / verseRef: só em "versiculo" (ou quando o slide cita um versículo junto com o título).
- source: o número do slide original (começando em 1) de onde veio o conteúdo; usado para manter a imagem do slide.

Escreva em português do Brasil, sem emojis, sem markdown.`

function userPrompt(raw: { title: string; body: string; hasImage: boolean }[]) {
  return (
    'Slides originais do pastor:\n\n' +
    raw
      .map((s, i) => `--- Slide ${i + 1}${s.hasImage ? ' [tem imagem]' : ''} ---\nTítulo: ${s.title || '(sem título)'}\nTexto:\n${s.body || '(sem texto)'}`)
      .join('\n\n') +
    '\n\nDevolva os slides reorganizados.'
  )
}

const JSON_SHAPE = `Responda APENAS com JSON neste formato: {"slides":[{"layout":"capa|secao|topicos|versiculo|frase|imagem|texto","kicker":"","title":"","highlight":"","subtitle":"","items":[],"verseText":"","verseRef":"","source":1}]}`

async function askClaude(key: string, prompt: string, system = SYSTEM): Promise<AiDeckT> {
  const [{ default: Anthropic }, { betaZodOutputFormat }] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod')])
  // a chave é do próprio usuário e fica só neste computador
  const client = new Anthropic({ apiKey: key.trim(), dangerouslyAllowBrowser: true })
  const res = await client.beta.messages.parse({
    model: 'claude-opus-5-5',
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: betaZodOutputFormat(AiDeck) },
    system,
    messages: [{ role: 'user', content: prompt }],
  })
  if (res.stop_reason === 'refusal') throw new Error('a IA recusou este conteúdo')
  if (res.stop_reason === 'max_tokens') throw new Error('apresentação grande demais para uma vez só')
  if (!res.parsed_output) throw new Error('a IA não devolveu os slides no formato esperado')
  return res.parsed_output
}

async function askGemini(key: string, model: string, prompt: string, system = SYSTEM): Promise<AiDeckT> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.trim() || 'gemini-flash-latest')}:generateContent`
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key.trim() },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system + '\n\n' + JSON_SHAPE }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
    }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error?.message || `Gemini: erro ${r.status}`)
  const text: string = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? ''
  const parsed = AiDeck.safeParse(JSON.parse(text.replace(/^```json\s*|\s*```$/g, '')))
  if (!parsed.success) throw new Error('o Gemini não devolveu os slides no formato esperado')
  return parsed.data
}

/** Manda os slides extraídos para a IA e devolve os slides recriados (com as imagens originais mantidas). */
function friendly(e: any): Error {
  const status = e?.status as number | undefined
  const msg = String(e?.message || e)
  if (status === 401 || /api[_ -]?key|x-api-key|API_KEY_INVALID/i.test(msg)) return new Error('chave inválida — confira em Ajustes → IA dos slides')
  if (status === 402 || /credit|billing|balance/i.test(msg)) return new Error('sem créditos na conta da IA')
  if (status === 429 || /quota|rate/i.test(msg)) return new Error('limite de uso atingido — espere um pouco e tente de novo')
  if (/Failed to fetch|NetworkError/i.test(msg)) return new Error('sem internet ou a rede bloqueou a IA')
  return e instanceof Error ? e : new Error(msg)
}

export async function aiRecreate(ai: AiSettings, raw: DeckSlide[]): Promise<DeckSlide[]> {
  const prompt = userPrompt(raw.map((s) => ({ title: s.title, body: s.body, hasImage: !!s.image })))
  let out: AiDeckT
  try {
    out = ai.provider === 'claude' ? await askClaude(ai.claudeKey, prompt) : await askGemini(ai.geminiKey, ai.geminiModel, prompt)
  } catch (e) {
    throw friendly(e)
  }
  const used = new Set<number>()
  return out.slides
    .map((s) => {
      const src = raw[s.source - 1]
      // a imagem do slide original vai junto (uma vez só), em layouts que mostram imagem
      let image: string | undefined
      if (src?.image && !used.has(s.source) && (s.layout === 'imagem' || s.layout === 'topicos' || s.layout === 'texto' || s.layout === 'frase')) {
        image = src.image
        used.add(s.source)
      }
      const slide: DeckSlide = {
        layout: s.layout,
        kicker: s.kicker.trim(),
        title: s.title.trim(),
        highlight: s.highlight.trim(),
        subtitle: s.subtitle.trim(),
        items: s.items.map((x) => x.trim()).filter(Boolean),
        verseText: s.verseText.trim(),
        verseRef: s.verseRef.trim(),
        body: '',
        image,
      }
      return slide
    })
    .filter((s) => s.title || s.items?.length || s.verseText || s.subtitle || s.image)
}

// ---------- Criador: slides a partir de documentos (esboço + material de apoio) ----------
export type DocKind = 'pregacao' | 'aviso' | 'outro'

const SYSTEM_DOCS = `Você é designer de apresentações de uma igreja brasileira. Recebe o ESBOÇO que um pastor escreveu (Word ou PDF) e, às vezes, um MATERIAL DE APOIO (artigo, estudo) sobre o mesmo tema. Você monta os slides para projeção no telão.

Regras:
- A ESTRUTURA vem do esboço: siga a ordem e as partes dele. Cada ponto principal do esboço vira um slide de "secao" seguido dos slides de conteúdo dele.
- O material de apoio serve só para você ENTENDER o assunto e escrever tópicos mais claros quando o esboço estiver vago. Não traga para os slides ideias que não estão no esboço; não invente.
- A congregação precisa ACOMPANHAR, não ler a pregação: tópicos curtos (até ~10 palavras), de 2 a 5 por slide, com as palavras do pastor sempre que possível.
- Versículos citados no esboço são sagrados: copie o texto exatamente como veio, com a referência em verseRef. Se o esboço só cita a referência (ex.: "Jo 3.16") sem o texto, faça um slide "versiculo" com verseRef e verseText vazio — NUNCA escreva o texto do versículo de memória.
- Tire o que é só para o pastor: instruções, lembretes, tempo, "contar a história", "orar", observações pessoais, referências bibliográficas, cabeçalho, rodapé.
- Primeiro slide: "capa" com o título da mensagem (e subtitle com série/pregador/data se houver). Termine com um slide "frase" ou "topicos" de aplicação/conclusão SE o esboço tiver conclusão.
- Use o layout "frase" para frases de impacto que o pastor destacou.
- Entre 6 e 25 slides, conforme o tamanho do esboço.

Layouts: "capa", "secao" (kicker = "PONTO 1", "PARTE 2"…), "topicos" (title + items), "versiculo" (verseText + verseRef), "frase" (title curto e forte), "texto" (subtitle com no máximo 2 frases curtas). Não use "imagem".

Campos (sempre preencha todos; use "" ou [] quando não houver): kicker, title (até ~8 palavras), highlight (UMA palavra/expressão que está no title, ou ""), subtitle, items, verseText, verseRef, source (use 0).

Escreva em português do Brasil, sem emojis, sem markdown.`

const SYSTEM_AVISO = `Você é designer de uma igreja brasileira. Recebe o texto de um ou mais AVISOS (eventos, inscrições, campanhas) e monta slides curtos para o telão.
- Um slide por aviso (ou dois se tiver muita informação). Título forte, e em items os dados práticos: data, horário, local, valor, como se inscrever. Nada de parágrafos.
- Não invente datas, valores nem informações. Tire o que for redundante.
- Layouts: "capa" (título + subtitle), "topicos" (title + items), "frase" (só título). source = 0.
Campos (sempre preencha todos; use "" ou []): kicker, title, highlight, subtitle, items, verseText, verseRef, source.
Escreva em português do Brasil, sem emojis, sem markdown.`

const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '\n[…cortado]' : t)

export async function aiCreateFromDocs(ai: AiSettings, input: { title: string; kind: DocKind; structure: string; support: string }): Promise<DeckSlide[]> {
  const prompt =
    `Título da mensagem: ${input.title || '(não informado)'}\n\n` +
    `=== ESBOÇO (estrutura dos slides) ===\n${cut(input.structure, 60000)}\n\n` +
    (input.support.trim() ? `=== MATERIAL DE APOIO (só para entender o assunto) ===\n${cut(input.support, 90000)}\n\n` : '') +
    'Monte os slides.'
  const system = input.kind === 'aviso' ? SYSTEM_AVISO : SYSTEM_DOCS
  let out: AiDeckT
  try {
    out = ai.provider === 'claude' ? await askClaude(ai.claudeKey, prompt, system) : await askGemini(ai.geminiKey, ai.geminiModel, prompt, system)
  } catch (e) {
    throw friendly(e)
  }
  return out.slides
    .map(
      (s): DeckSlide => ({
        layout: s.layout === 'imagem' ? 'texto' : s.layout,
        kicker: s.kicker.trim(),
        title: s.title.trim(),
        highlight: s.highlight.trim(),
        subtitle: s.subtitle.trim(),
        items: s.items.map((x) => x.trim()).filter(Boolean),
        verseText: s.verseText.trim(),
        verseRef: s.verseRef.trim(),
        body: '',
      }),
    )
    .filter((s) => s.title || s.items?.length || s.verseText || s.verseRef || s.subtitle)
}

/** Teste rápido da chave (resposta curta). */
export async function aiTest(ai: AiSettings): Promise<void> {
  const raw: DeckSlide[] = [{ title: 'Teste', body: 'A fé começa pequena e cresce ouvindo a Palavra.' }]
  const r = await aiRecreate(ai, raw)
  if (!r.length) throw new Error('resposta vazia')
}
