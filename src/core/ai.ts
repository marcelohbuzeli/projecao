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
  imageModel?: string // modelo do Gemini para gerar imagens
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
  imagePrompt: z.string(),
})
const AiStyle = z.object({
  preset: z.string(),
  accent: z.string(),
  bgColorA: z.string(),
  bgColorB: z.string(),
})
const AiDeck = z.object({ style: AiStyle, slides: z.array(AiSlide) })
export type AiStyleHint = z.infer<typeof AiStyle>
export interface AiResult { slides: DeckSlide[]; style: AiStyleHint | null }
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

const JSON_SHAPE = `Responda APENAS com JSON neste formato: {"style":{"preset":"","accent":"","bgColorA":"","bgColorB":""},"slides":[{"layout":"capa|secao|topicos|versiculo|frase|imagem|texto","kicker":"","title":"","highlight":"","subtitle":"","items":[],"verseText":"","verseRef":"","source":1,"imagePrompt":""}]}`

/** Regras de estilo, imagens e direcionamento do operador (valem para recriar e para criar de documentos) */
const EXTRA = `

ESTILO (campo "style"): só preencha se o DIRECIONAMENTO DO OPERADOR pedir algo de visual (cor, clima, estilo). Senão deixe tudo "".
- preset: um destes ou "": noite (azul escuro, sóbrio), vinho (vinho/dourado, serifado, elegante), grafite (preto e verde-limão, moderno), oceano (azul petróleo), impacto (preto, laranja, letras grandes em maiúsculas), aurora (verde/azul animado), plasma (roxo/laranja animado), colunas (vidro canelado).
- accent: cor de destaque em hex (#rrggbb) se o operador pediu uma cor; senão "".
- bgColorA / bgColorB: duas cores ESCURAS em hex para o degradê do fundo quando o operador pediu uma cor de fundo (ex.: "fundo roxo" -> "#12041f" e "#3b0d5c"). Fundo sempre escuro para o telão. Senão "".

IMAGENS (campo "imagePrompt" de cada slide): só quando o operador pedir imagens. Escreva em inglês uma descrição curta da imagem para um gerador de imagens, no estilo que ele pediu (ex.: "cinematic photo of a mustard seed sprouting, warm light, shallow depth of field, no text"). Nunca peça texto escrito dentro da imagem. Slides com imagem: prefira layouts "imagem", "frase" ou "topicos". Se o operador não pediu imagens, imagePrompt = "".

DIRECIONAMENTO DO OPERADOR: quando vier, siga com prioridade (ex.: "no ponto 3 incluir tal coisa", "juntar os slides 4 e 5", "mais curto"). O que o operador mandar incluir pode entrar mesmo que não esteja no material. Continue nunca inventando texto de versículo.`

async function askClaude(key: string, prompt: string, system0 = SYSTEM)
: Promise<AiDeckT> {
  const [{ default: Anthropic }, { betaZodOutputFormat }] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod')])
  // a chave é do próprio usuário e fica só neste computador
  const system = system0 + EXTRA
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
      systemInstruction: { parts: [{ text: system + EXTRA + '\n\n' + JSON_SHAPE }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', temperature: 0.4 },
    }),
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) throw new Error(j?.error?.message || `Gemini: erro ${r.status}`)
  const text: string = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? ''
  const j0 = JSON.parse(text.replace(/^```json\s*|\s*```$/g, ''))
  // o Gemini às vezes omite campos vazios: completa antes de validar
  j0.style = { preset: '', accent: '', bgColorA: '', bgColorB: '', ...(j0.style ?? {}) }
  j0.slides = (j0.slides ?? []).map((x: any) => ({ layout: 'texto', kicker: '', title: '', highlight: '', subtitle: '', items: [], verseText: '', verseRef: '', source: 0, imagePrompt: '', ...x }))
  const parsed = AiDeck.safeParse(j0)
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

const withInstr = (prompt: string, instructions?: string) =>
  instructions?.trim() ? prompt + `\n\n=== DIRECIONAMENTO DO OPERADOR (siga com prioridade) ===\n${instructions.trim()}` : prompt

const styleOf = (st: AiStyleHint): AiStyleHint | null => (st.preset || st.accent || st.bgColorA ? st : null)

export async function aiRecreate(ai: AiSettings, raw: DeckSlide[], instructions?: string): Promise<AiResult> {
  const prompt = withInstr(userPrompt(raw.map((s) => ({ title: s.title, body: s.body, hasImage: !!s.image }))), instructions)
  let out: AiDeckT
  try {
    out = ai.provider === 'claude' ? await askClaude(ai.claudeKey, prompt) : await askGemini(ai.geminiKey, ai.geminiModel, prompt)
  } catch (e) {
    throw friendly(e)
  }
  const used = new Set<number>()
  const slides = out.slides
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
        imagePrompt: s.imagePrompt.trim() || undefined,
      }
      return slide
    })
    .filter((s) => s.title || s.items?.length || s.verseText || s.subtitle || s.image)
  return { slides, style: styleOf(out.style) }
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

Layouts: "capa", "secao" (kicker = "PONTO 1", "PARTE 2"…), "topicos" (title + items), "versiculo" (verseText + verseRef), "frase" (title curto e forte), "texto" (subtitle com no máximo 2 frases curtas). Use "imagem" só com imagePrompt.

Campos (sempre preencha todos; use "" ou [] quando não houver): kicker, title (até ~8 palavras), highlight (UMA palavra/expressão que está no title, ou ""), subtitle, items, verseText, verseRef, source (use 0).

Escreva em português do Brasil, sem emojis, sem markdown.`

const SYSTEM_AVISO = `Você é designer de uma igreja brasileira. Recebe o texto de um ou mais AVISOS (eventos, inscrições, campanhas) e monta slides curtos para o telão.
- Um slide por aviso (ou dois se tiver muita informação). Título forte, e em items os dados práticos: data, horário, local, valor, como se inscrever. Nada de parágrafos.
- Não invente datas, valores nem informações. Tire o que for redundante.
- Layouts: "capa" (título + subtitle), "topicos" (title + items), "frase" (só título). source = 0.
Campos (sempre preencha todos; use "" ou []): kicker, title, highlight, subtitle, items, verseText, verseRef, source.
Escreva em português do Brasil, sem emojis, sem markdown.`

const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n) + '\n[…cortado]' : t)

export async function aiCreateFromDocs(ai: AiSettings, input: { title: string; kind: DocKind; structure: string; support: string; instructions?: string }): Promise<AiResult> {
  const prompt =
    `Título da mensagem: ${input.title || '(não informado)'}\n\n` +
    `=== ESBOÇO (estrutura dos slides) ===\n${cut(input.structure, 60000)}\n\n` +
    (input.support.trim() ? `=== MATERIAL DE APOIO (só para entender o assunto) ===\n${cut(input.support, 90000)}\n\n` : '') +
    'Monte os slides.'
  const system = input.kind === 'aviso' ? SYSTEM_AVISO : SYSTEM_DOCS
  let out: AiDeckT
  try {
    const p2 = withInstr(prompt, input.instructions)
    out = ai.provider === 'claude' ? await askClaude(ai.claudeKey, p2, system) : await askGemini(ai.geminiKey, ai.geminiModel, p2, system)
  } catch (e) {
    throw friendly(e)
  }
  const slides = out.slides
    .map(
      (s): DeckSlide => ({
        layout: s.layout === 'imagem' && !s.imagePrompt.trim() ? 'texto' : s.layout,
        kicker: s.kicker.trim(),
        title: s.title.trim(),
        highlight: s.highlight.trim(),
        subtitle: s.subtitle.trim(),
        items: s.items.map((x) => x.trim()).filter(Boolean),
        verseText: s.verseText.trim(),
        verseRef: s.verseRef.trim(),
        body: '',
        imagePrompt: s.imagePrompt.trim() || undefined,
      }),
    )
    .filter((s) => s.title || s.items?.length || s.verseText || s.verseRef || s.subtitle)
  return { slides, style: styleOf(out.style) }
}

// ---------- Imagens com IA (Gemini) ----------
export const DEFAULT_IMAGE_MODEL = 'gemini-2.5-flash-image'
export const canMakeImages = (a?: AiSettings) => !!a?.geminiKey?.trim()

/** Gera uma imagem com o Gemini e devolve um dataURL. aspect: '16:9', '1:1'… */
export async function aiImage(ai: AiSettings, prompt: string, aspect = '16:9'): Promise<string> {
  if (!ai.geminiKey?.trim()) throw new Error('gerar imagens precisa da chave do Gemini (Ajustes → IA dos slides)')
  const model = (ai.imageModel || DEFAULT_IMAGE_MODEL).trim()
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ai.geminiKey.trim() },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } },
    }),
  }).catch((e) => {
    throw friendly(e)
  })
  const j = await r.json().catch(() => null)
  if (!r.ok) {
    const m: string = j?.error?.message || `Gemini: erro ${r.status}`
    if (r.status === 429 || /quota/i.test(m)) throw new Error('limite de imagens do Gemini atingido (o plano grátis gera poucas imagens por dia) — tente mais tarde ou ative o faturamento no Google AI Studio')
    throw friendly(new Error(m))
  }
  const part = j?.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data || p.inline_data?.data)
  const d = part?.inlineData ?? part?.inline_data
  if (!d) throw new Error('o Gemini não devolveu imagem (tente descrever de outro jeito)')
  return `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`
}

/** Teste rápido da chave (resposta curta). */
export async function aiTest(ai: AiSettings): Promise<void> {
  const raw: DeckSlide[] = [{ title: 'Teste', body: 'A fé começa pequena e cresce ouvindo a Palavra.' }]
  const r = await aiRecreate(ai, raw)
  if (!r.slides.length) throw new Error('resposta vazia')
}

// ---------- Fundos com IA: a IA escolhe o gerador, as cores e o efeito de vidro ----------
const AiBg = z.object({
  name: z.string(),
  base: z.enum(['plasma', 'aurora', 'gradiente', 'sol']),
  colorA: z.string(),
  colorB: z.string(),
  colorC: z.string(),
  speed: z.number(),
  intensity: z.number(),
  scale: z.number(),
  origin: z.number(),
  glass: z.enum(['nenhum', 'colunas', 'circular']),
  glassWidth: z.number(),
  glassStrength: z.number(),
  glassOrigin: z.number(),
  glow: z.number(),
  contrast: z.number(),
  vignette: z.number(),
  dark: z.number(),
})
const AiBgList = z.object({ options: z.array(AiBg) })
export type AiBgOption = z.infer<typeof AiBg>

const SYSTEM_BG = `Você cria fundos animados para o telão de uma igreja (atrás da letra das músicas). O fundo é gerado ao vivo por um destes geradores:
- plasma: manchas de cor fluindo, orgânico, intenso.
- aurora: faixas de luz como aurora boreal, suave.
- gradiente: degradê vivo com 2 bolhas de cor se movendo devagar, limpo e moderno.
- sol: pôr do sol — círculo claro (colorC) que escurece para colorB e depois para colorA. origin: 0 = sol embaixo, 0.5 = no meio, 1 = em cima.
Efeito de vidro opcional por cima: "colunas" (vidro canelado vertical) ou "circular" (anéis de vidro a partir de glassOrigin: 0 embaixo, 0.5 meio, 1 em cima); "nenhum" sem vidro.

Devolva 3 opções diferentes entre si que atendam o pedido. Regras:
- colorA é o fundo (escuro), colorB a cor principal, colorC o destaque/brilho. Hex #rrggbb.
- O fundo precisa deixar a letra branca legível: predominantemente escuro, sem branco chapado.
- speed 0.1..1 (fundo de igreja costuma ser lento: 0.2..0.5), intensity 0.6..1.4, scale 0.6..1.8.
- glassWidth 0.5..2 (largura das canaletas), glassStrength 0.4..1.2, glow 0..0.5, contrast 0.9..1.3, vignette 0..0.7, dark 0..0.4.
- name: nome curto em português (2 ou 3 palavras).
- Use vidro só se o pedido combinar (vidro, moderno, elegante, canelado…) ou em no máximo 1 das 3 opções.`

/** Pede à IA 3 opções de fundo animado a partir de uma descrição ("roxo calmo com vidro") */
export async function aiBackground(ai: AiSettings, prompt: string): Promise<AiBgOption[]> {
  try {
    if (ai.provider === 'claude' && ai.claudeKey.trim()) {
      const [{ default: Anthropic }, { betaZodOutputFormat }] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod')])
      const client = new Anthropic({ apiKey: ai.claudeKey.trim(), dangerouslyAllowBrowser: true })
      const res = await client.beta.messages.parse({
        model: 'claude-opus-5-5',
        max_tokens: 4000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'low', format: betaZodOutputFormat(AiBgList) },
        system: SYSTEM_BG,
        messages: [{ role: 'user', content: 'Pedido: ' + prompt }],
      })
      if (!res.parsed_output) throw new Error('a IA não devolveu o fundo no formato esperado')
      return res.parsed_output.options
    }
    if (!ai.geminiKey.trim()) throw new Error('ative a IA em Ajustes → IA dos slides')
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(ai.geminiModel.trim() || 'gemini-flash-latest')}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': ai.geminiKey.trim() },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_BG + '\n\nResponda APENAS com JSON: {"options":[{"name":"","base":"plasma|aurora|gradiente|sol","colorA":"#","colorB":"#","colorC":"#","speed":0.3,"intensity":1,"scale":1,"origin":0,"glass":"nenhum|colunas|circular","glassWidth":1,"glassStrength":0.8,"glassOrigin":0.5,"glow":0.2,"contrast":1.1,"vignette":0.4,"dark":0.1}]}' }] },
        contents: [{ role: 'user', parts: [{ text: 'Pedido: ' + prompt }] }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0.9 },
      }),
    })
    const j = await r.json().catch(() => null)
    if (!r.ok) throw new Error(j?.error?.message || `Gemini: erro ${r.status}`)
    const text: string = j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? ''
    const parsed = AiBgList.safeParse(JSON.parse(text.replace(/^```json\s*|\s*```$/g, '')))
    if (!parsed.success) throw new Error('o Gemini não devolveu o fundo no formato esperado')
    return parsed.data.options
  } catch (e) {
    throw friendly(e)
  }
}

/** Fundo verde chapado -> transparente (para "PNG sem fundo"), com limpeza da borda verde */
export async function chromaKeyGreen(dataUrl: string): Promise<Blob> {
  const img = new Image()
  img.src = dataUrl
  await img.decode()
  const c = document.createElement('canvas')
  c.width = img.naturalWidth
  c.height = img.naturalHeight
  const ctx = c.getContext('2d')!
  ctx.drawImage(img, 0, 0)
  const d = ctx.getImageData(0, 0, c.width, c.height)
  const p = d.data
  for (let i = 0; i < p.length; i += 4) {
    const r = p[i], g = p[i + 1], b = p[i + 2]
    const spill = g - Math.max(r, b)
    if (spill > 0) {
      const a = 1 - Math.min(1, Math.max(0, (spill - 25) / 70))
      p[i + 3] = Math.round(255 * a)
      p[i + 1] = Math.max(r, b) + Math.round(spill * 0.15) // tira o verde das bordas
    }
  }
  ctx.putImageData(d, 0, 0)
  return new Promise((res) => c.toBlob((b) => res(b!), 'image/png'))
}
