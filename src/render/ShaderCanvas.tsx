import { useEffect, useRef } from 'react'
import type { ShaderName, ShaderParams } from '../core/types'
import { VERTEX, fragmentSource, STILL_SHADERS } from './shaders'

/**
 * Um único contexto WebGL por janela renderiza todos os geradores (fundos ao vivo)
 * e copia o resultado para cada <canvas> 2D. Assim não estouramos o limite de contextos WebGL.
 */
interface Inst {
  canvas: HTMLCanvasElement
  ctx: CanvasRenderingContext2D
  name: ShaderName
  params: ShaderParams
  maxW: number
  t0: number
  source?: HTMLVideoElement | HTMLImageElement | null // imagem/vídeo (gerador "midia")
  tex?: WebGLTexture | null
  texFrom?: HTMLVideoElement | HTMLImageElement | null
  cv?: HTMLCanvasElement // GIF animado: quadro atual desenhado aqui
}

const insts = new Set<Inst>()
let gl: WebGLRenderingContext | null = null
let glCanvas: HTMLCanvasElement | null = null
const programs = new Map<ShaderName, { prog: WebGLProgram; loc: Record<string, WebGLUniformLocation | null> }>()
let raf = 0
const startTime = performance.now()

const hex = (h: string): [number, number, number] => {
  const m = h.replace('#', '')
  const n = parseInt(m.length === 3 ? m.split('').map((c) => c + c).join('') : m.slice(0, 6), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

function initGL() {
  if (gl) return gl
  glCanvas = document.createElement('canvas')
  gl = glCanvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true })
  if (!gl) return null
  const buf = gl.createBuffer()
  gl.bindBuffer(gl.ARRAY_BUFFER, buf)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW)
  glCanvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    programs.clear()
    gl = null
  })
  return gl
}

function getProgram(name: ShaderName) {
  const g = initGL()
  if (!g) return null
  let p = programs.get(name)
  if (p) return p
  const sh = (type: number, src: string) => {
    const s = g.createShader(type)!
    g.shaderSource(s, src)
    g.compileShader(s)
    if (!g.getShaderParameter(s, g.COMPILE_STATUS)) console.error('shader', name, g.getShaderInfoLog(s))
    return s
  }
  const prog = g.createProgram()!
  g.attachShader(prog, sh(g.VERTEX_SHADER, VERTEX))
  g.attachShader(prog, sh(g.FRAGMENT_SHADER, fragmentSource(name)))
  g.linkProgram(prog)
  const loc: Record<string, WebGLUniformLocation | null> = {}
  for (const u of ['uRes', 'uTime', 'cA', 'cB', 'cC', 'uInt', 'uScale', 'uWarp', 'uGrain', 'uGlow', 'uContrast', 'uVig', 'uDark', 'uTint', 'uTintAmt', 'uOrigin', 'uTex', 'uGlass', 'uGlassW', 'uGlassS', 'uGlassO']) loc[u] = g.getUniformLocation(prog, u)
  p = { prog, loc }
  programs.set(name, p)
  return p
}

function frame() {
  raf = requestAnimationFrame(frame)
  const g = initGL()
  if (!g || !glCanvas) return
  const now = (performance.now() - startTime) / 1000
  for (const it of insts) {
    const rect = it.canvas.getBoundingClientRect()
    if (rect.width < 2 || rect.height < 2) continue
    const scale = Math.min(1, it.maxW / rect.width) * Math.min(window.devicePixelRatio || 1, 1.5)
    const w = Math.max(2, Math.round(rect.width * scale))
    const h = Math.max(2, Math.round(rect.height * scale))
    if (it.canvas.width !== w || it.canvas.height !== h) {
      it.canvas.width = w
      it.canvas.height = h
    }
    if (glCanvas.width < w || glCanvas.height < h) {
      glCanvas.width = Math.max(glCanvas.width, w)
      glCanvas.height = Math.max(glCanvas.height, h)
    }
    const p = getProgram(it.name)
    if (!p) continue
    g.useProgram(p.prog)
    if (it.name === 'midia') {
      const src = it.source
      const ready = src && (src instanceof HTMLVideoElement ? src.readyState >= 2 && src.videoWidth > 0 : src.complete && src.naturalWidth > 0)
      if (!ready) continue
      if (!it.tex) {
        it.tex = g.createTexture()
        g.bindTexture(g.TEXTURE_2D, it.tex)
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE)
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE)
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR)
        g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR)
      }
      g.activeTexture(g.TEXTURE0)
      g.bindTexture(g.TEXTURE_2D, it.tex)
      // vídeo e GIF: manda o quadro atual sempre; imagem parada: só quando muda
      const gif = src instanceof HTMLImageElement && /\.gif$|image\/gif/i.test(src.dataset.kind ?? '')
      if (src instanceof HTMLVideoElement || gif || it.texFrom !== src) {
        try {
          let up: TexImageSource = src!
          if (gif) {
            const im = src as HTMLImageElement
            const cv = (it.cv ??= document.createElement('canvas'))
            if (cv.width !== im.naturalWidth || cv.height !== im.naturalHeight) {
              cv.width = im.naturalWidth
              cv.height = im.naturalHeight
            }
            cv.getContext('2d')!.drawImage(im, 0, 0)
            up = cv
          }
          g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, up)
        } catch {
          continue
        }
        it.texFrom = src
      }
      g.uniform1i(p.loc.uTex, 0)
    }
    const loc = g.getAttribLocation(p.prog, 'p')
    g.enableVertexAttribArray(loc)
    g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0)
    g.viewport(0, 0, w, h)
    g.uniform2f(p.loc.uRes, w, h)
    g.uniform1f(p.loc.uTime, now * it.params.speed * 2 + it.t0)
    g.uniform3fv(p.loc.cA, hex(it.params.colorA))
    g.uniform3fv(p.loc.cB, hex(it.params.colorB))
    g.uniform3fv(p.loc.cC, hex(it.params.colorC))
    g.uniform1f(p.loc.uInt, it.params.intensity)
    g.uniform1f(p.loc.uScale, it.params.scale)
    const pr = it.params
    // Colunas de vidro: colunas sempre retas e paradas (sem distorção nem granulação piscando)
    const still = STILL_SHADERS.includes(it.name)
    g.uniform1f(p.loc.uWarp, still ? 0 : pr.warp ?? 0)
    g.uniform1f(p.loc.uGrain, still ? 0 : pr.grain ?? 0)
    g.uniform1f(p.loc.uGlow, pr.glow ?? 0)
    g.uniform1f(p.loc.uContrast, pr.contrast ?? 1)
    g.uniform1f(p.loc.uVig, pr.vignette ?? 0)
    g.uniform1f(p.loc.uDark, pr.dark ?? 0)
    g.uniform3fv(p.loc.uTint, hex(pr.tint ?? '#ffffff'))
    g.uniform1f(p.loc.uTintAmt, pr.tintAmt ?? 0)
    g.uniform1f(p.loc.uOrigin, pr.origin ?? 0)
    const gl2 = pr.glass
    g.uniform1f(p.loc.uGlass, gl2 ? (gl2.type === 'circular' ? 2 : 1) : 0)
    g.uniform1f(p.loc.uGlassW, gl2?.width ?? 1)
    g.uniform1f(p.loc.uGlassS, gl2?.strength ?? 0.8)
    g.uniform1f(p.loc.uGlassO, gl2?.origin ?? 0.5)
    g.drawArrays(g.TRIANGLES, 0, 6)
    // WebGL desenha de baixo para cima: copia a região inferior-esquerda
    it.ctx.drawImage(glCanvas, 0, glCanvas.height - h, w, h, 0, 0, w, h)
  }
  if (!insts.size) {
    cancelAnimationFrame(raf)
    raf = 0
  }
}

export function ShaderCanvas({ name, params, maxW = 1600, style, source }: { name: ShaderName; params: ShaderParams; maxW?: number; style?: React.CSSProperties; source?: HTMLVideoElement | HTMLImageElement | null }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const inst = useRef<Inst | null>(null)
  useEffect(() => {
    const c = ref.current!
    const ctx = c.getContext('2d')!
    const it: Inst = { canvas: c, ctx, name, params, maxW, t0: 0, source }
    inst.current = it
    insts.add(it)
    if (!raf) raf = requestAnimationFrame(frame)
    return () => {
      insts.delete(it)
      if (it.tex && gl) gl.deleteTexture(it.tex)
    }
  }, [])
  useEffect(() => {
    if (inst.current) {
      inst.current.name = name
      inst.current.params = params
      inst.current.maxW = maxW
      inst.current.source = source
    }
  }, [name, params, maxW, source])
  return <canvas ref={ref} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', display: 'block', ...style }} />
}
