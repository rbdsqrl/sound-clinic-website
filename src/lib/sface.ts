import * as ort from 'onnxruntime-web/wasm'
// Imported as URLs so the bundler serves them (and hashes them, so browsers cache them) — no copy kept in public/.
import ortWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import ortMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.mjs?url'

/**
 * SFace (OpenCV Zoo, Apache-2.0) face embedding, run on the phone with ONNX Runtime. It turns a face aligned to a
 * 112×112 template into 128 numbers; the server only ever receives those numbers, never a picture.
 *
 * The face is found and its landmarks located by face-api.js (already loaded for the scan); this module aligns the face using
 * five of those landmarks, exactly as SFace expects, and reads it.
 */

const MODEL_URL = '/models/face_recognition_sface_2021dec_int8.onnx'
const SIZE = 112

// ONNX Runtime's WebAssembly files are self-hosted (bundled with the site) rather than fetched from a third-party CDN. Single-threaded:
// multi-threading needs cross-origin isolation headers this site doesn't set, and a 112×112 face is small enough not to need it.
ort.env.wasm.wasmPaths = { wasm: ortWasmUrl, mjs: ortMjsUrl }
ort.env.wasm.numThreads = 1

// Where the five landmarks sit in an aligned 112×112 face (the standard ArcFace template SFace was trained with):
// image-left eye, image-right eye, nose tip, image-left mouth corner, image-right mouth corner.
const TEMPLATE: [number, number][] = [
  [38.2946, 51.6963], [73.5318, 51.5014], [56.0252, 71.7366], [41.5493, 92.3655], [70.7299, 92.2041],
]

let sessionPromise: Promise<ort.InferenceSession> | null = null

/** Downloads and prepares the model (once). Safe to call repeatedly. */
export function loadSface(): Promise<void> {
  if (!sessionPromise) {
    sessionPromise = ort.InferenceSession.create(MODEL_URL, { executionProviders: ['wasm'] })
    sessionPromise.catch(() => { sessionPromise = null })   // let a failed download be retried
  }
  return sessionPromise.then(() => undefined)
}

interface Pt { x: number; y: number }

/** The five points SFace aligns on, from face-api's 68-point landmarks. */
export function fivePoints(positions: Pt[]): Pt[] {
  const mean = (idx: number[]) => ({
    x: idx.reduce((a, i) => a + positions[i].x, 0) / idx.length,
    y: idx.reduce((a, i) => a + positions[i].y, 0) / idx.length,
  })
  return [
    mean([36, 37, 38, 39, 40, 41]),   // image-left eye
    mean([42, 43, 44, 45, 46, 47]),   // image-right eye
    positions[30],                    // nose tip
    positions[48],                    // image-left mouth corner
    positions[54],                    // image-right mouth corner
  ]
}

/** Least-squares similarity transform (scale + rotation + shift) taking the detected points onto the template. */
function similarity(src: Pt[]) {
  const n = src.length
  const ms = { x: src.reduce((a, p) => a + p.x, 0) / n, y: src.reduce((a, p) => a + p.y, 0) / n }
  const md = { x: TEMPLATE.reduce((a, p) => a + p[0], 0) / n, y: TEMPLATE.reduce((a, p) => a + p[1], 0) / n }
  let num1 = 0, num2 = 0, den = 0
  for (let i = 0; i < n; i++) {
    const ax = src[i].x - ms.x, ay = src[i].y - ms.y
    const bx = TEMPLATE[i][0] - md.x, by = TEMPLATE[i][1] - md.y
    num1 += ax * bx + ay * by
    num2 += ax * by - ay * bx
    den += ax * ax + ay * ay
  }
  const a = num1 / den, b = num2 / den
  return { a, b, tx: md.x - (a * ms.x - b * ms.y), ty: md.y - (b * ms.x + a * ms.y) }
}

let canvas: HTMLCanvasElement | null = null

/**
 * The 128-number SFace embedding of the face in {@code video}, given its five landmark points in the video's pixel
 * coordinates. Returned L2-normalised (length 1), which is how SFace vectors are compared.
 */
export async function sfaceEmbedding(video: HTMLVideoElement, landmarks: Pt[]): Promise<number[]> {
  const session = await (sessionPromise ?? (loadSface().then(() => sessionPromise!)))

  if (!canvas) { canvas = document.createElement('canvas'); canvas.width = SIZE; canvas.height = SIZE }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  const { a, b, tx, ty } = similarity(landmarks)
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, SIZE, SIZE)
  ctx.imageSmoothingQuality = 'high'
  ctx.setTransform(a, b, -b, a, tx, ty)        // x' = a·x − b·y + tx ; y' = b·x + a·y + ty
  ctx.drawImage(video, 0, 0)
  ctx.setTransform(1, 0, 0, 1, 0, 0)

  // RGBA bytes -> planar RGB floats, 0–255, no mean/scale (what OpenCV's SFace feeds the network).
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data
  const plane = SIZE * SIZE
  const input = new Float32Array(3 * plane)
  for (let i = 0; i < plane; i++) {
    input[i] = px[i * 4]; input[plane + i] = px[i * 4 + 1]; input[2 * plane + i] = px[i * 4 + 2]
  }
  const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]) })
  const raw = out[session.outputNames[0]].data as Float32Array

  let norm = 0
  for (const v of raw) norm += v * v
  norm = Math.sqrt(norm) || 1
  return Array.from(raw, v => v / norm)
}
