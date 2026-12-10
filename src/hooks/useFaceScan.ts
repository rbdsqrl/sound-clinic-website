import { useRef, useState, useCallback, useEffect } from 'react'
import * as faceapi from 'face-api.js'
import { fivePoints, sfaceEmbedding } from '../lib/sface'

/** Which model turns a face into numbers: the original face-api.js (dlib) net, or SFace. A person's face is only comparable with the same model. */
export type FaceEngine = 'dlib' | 'sface'

export type ScanStatus = 'idle' | 'scanning' | 'detected'
export type FaceMatchStatus = 'idle' | 'checking' | 'matched' | 'no-match'

/** What the scan sees right now, one entry per thing a person can adjust. 'unknown' = not measured yet (e.g. no face in view). */
export interface ScanChecks {
  found: 'ok' | 'bad' | 'unknown'
  size: 'ok' | 'far' | 'close' | 'unknown'
  facing: 'ok' | 'turned' | 'unknown'
  clarity: 'ok' | 'low' | 'unknown'
  lighting: 'ok' | 'dark' | 'bright' | 'unknown'
}
const NO_CHECKS: ScanChecks = { found: 'unknown', size: 'unknown', facing: 'unknown', clarity: 'unknown', lighting: 'unknown' }

/** Plain-language list of what is wrong right now — shown under the camera, and kept with a failed check-in for the manager. */
export function describeChecks(c: ScanChecks | undefined): string[] {
  const out: string[] = []
  if (!c) return out
  if (c.found === 'bad') out.push('No face found — centre your face in the outline and look at the camera')
  if (c.size === 'far') out.push('Too far away — move closer until your face fills the outline')
  if (c.size === 'close') out.push('Too close — move back a little so your whole face fits')
  if (c.facing === 'turned') out.push('Turned away — face the camera straight on')
  if (c.lighting === 'dark') out.push('Too dark — face a window or lamp')
  if (c.lighting === 'bright') out.push('Too bright or backlit — don’t sit with a strong light behind you')
  if (c.clarity === 'low') out.push('Picture isn’t clear — hold still and add light on your face')
  return out
}

interface Options {
  /** Stop once enough samples are collected (enrolment) instead of tracking continuously (check-in / verify). */
  oneShot?: boolean
  /** Good frames to collect; the descriptor is their average. Default 5 for oneShot, else 3. */
  samples?: number
  /** Which model reads the face. Default dlib. */
  engine?: FaceEngine
}

// What counts as a usable frame. A blurry, tiny or sideways face gives a poor descriptor, and that — not the matching
// itself — is the commonest reason a phone fails to match, so such frames are skipped rather than submitted.
const MIN_DETECTION_SCORE = 0.7
const MIN_FACE_WIDTH_RATIO = 0.22      // face box width / video width — "move closer" below this
const MAX_FACE_WIDTH_RATIO = 0.75      // …and "move back" above this, when the face would be cut off
const MAX_YAW = 0.3                    // nose offset from the eye midpoint, as a fraction of eye distance
const DARK_BELOW = 70                  // mean brightness (0–255) of the frame
const BRIGHT_ABOVE = 200
const LOOP_PAUSE_MS = 150              // breathing room between frames; the loop never overlaps itself
const SAMPLE_SPACING_ENROLL_MS = 450   // enrolment samples are spread out so they differ a little (more forgiving matching)
const SAMPLE_SPACING_LIVE_MS = 200
const FACE_LOST_AFTER_MS = 1500        // forget collected frames when the face has been gone this long
const ERROR_AFTER_FAILURES = 3         // this many frames in a row failing is a real problem, not a dropped frame

const mean = (pts: faceapi.Point[]) => ({
  x: pts.reduce((a, p) => a + p.x, 0) / pts.length,
  y: pts.reduce((a, p) => a + p.y, 0) / pts.length,
})

function averageDescriptor(list: number[][]): number[] {
  const out = new Array<number>(list[0].length).fill(0)
  for (const d of list) for (let i = 0; i < d.length; i++) out[i] += d[i]
  return out.map(v => v / list.length)
}

let snapCanvas: HTMLCanvasElement | null = null
/** The current video frame as a small JPEG data URL (≈320px wide) — enough to recognise a face, light enough to store. */
function snapshotOf(video: HTMLVideoElement): string | null {
  try {
    const w = 320, h = Math.round(w * video.videoHeight / video.videoWidth)
    if (!snapCanvas) snapCanvas = document.createElement('canvas')
    snapCanvas.width = w; snapCanvas.height = h
    snapCanvas.getContext('2d')!.drawImage(video, 0, 0, w, h)
    return snapCanvas.toDataURL('image/jpeg', 0.7)
  } catch { return null }
}

let lightCanvas: HTMLCanvasElement | null = null
/** Average brightness of the whole frame, 0–255 — a tiny downscaled copy, so it costs next to nothing. */
function frameBrightness(video: HTMLVideoElement): number {
  if (!lightCanvas) { lightCanvas = document.createElement('canvas'); lightCanvas.width = 32; lightCanvas.height = 24 }
  const ctx = lightCanvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(video, 0, 0, 32, 24)
  const d = ctx.getImageData(0, 0, 32, 24).data
  let sum = 0
  for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]
  return sum / (d.length / 4)
}

export function useFaceScan(
  active: boolean,
  videoRef: React.RefObject<HTMLVideoElement | null>,
  options: Options = {},
) {
  const oneShotOpt = options.oneShot ?? false
  const engine: FaceEngine = options.engine ?? 'dlib'
  const target = options.samples ?? (oneShotOpt ? 5 : 3)
  const stopLoop = useRef<(() => void) | null>(null)
  const retryLoop = useRef<(() => void) | null>(null)

  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle')
  /** The average of the good frames collected — null until there are enough. */
  const [descriptor, setDescriptor] = useState<number[] | null>(null)
  /** The individual good frames (enrolment sends these all, so matching can use the closest). */
  const [descriptors, setDescriptors] = useState<number[][]>([])
  const [hint, setHint] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: target })
  const [checks, setChecks] = useState<ScanChecks>(NO_CHECKS)
  /** Set when the scanner itself keeps failing (not just "no face yet") so the screen can say so instead of sitting silent. */
  const [scanError, setScanError] = useState<string | null>(null)
  /** A photo of the face when it was detected, to keep if the match fails. Null until a face is captured. */
  const [snapshot, setSnapshot] = useState<string | null>(null)
  /** Distinct things the camera complained about since the scan began (or since "try again") — kept with a failed check-in. */
  const [issuesSeen, setIssuesSeen] = useState<string[]>([])

  const stop = useCallback(() => {
    stopLoop.current?.()
    stopLoop.current = null
    setScanStatus('idle')
    setDescriptor(null)
    setDescriptors([])
    setHint('')
    setChecks(NO_CHECKS)
    setScanError(null)
    setSnapshot(null)
    setIssuesSeen([])
    retryLoop.current = null
    setProgress({ done: 0, total: target })
  }, [target])

  useEffect(() => {
    if (!active) { stop(); return }
    if (stopLoop.current) return

    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let ring: number[][] = []
    let lastGoodAt = 0
    let lastSeenAt = Date.now()
    let failures = 0
    stopLoop.current = () => { cancelled = true; if (timer) clearTimeout(timer) }
    // "Try again": throw away the captured face and issues so far and scan afresh.
    retryLoop.current = () => { forget(); seen.clear(); setIssuesSeen([]); lastGoodAt = 0 }
    setScanStatus('scanning')
    setProgress({ done: 0, total: target })

    const spacing = oneShotOpt ? SAMPLE_SPACING_ENROLL_MS : SAMPLE_SPACING_LIVE_MS

    // Only re-render when something actually changed.
    let lastChecksKey = ''
    const seen = new Set<string>()
    const publish = (c: ScanChecks) => {
      const key = JSON.stringify(c)
      if (key !== lastChecksKey) {
        lastChecksKey = key; setChecks(c)
        const before = seen.size
        // "No face found" is just the scan starting up; only real adjustments are worth telling a manager.
        describeChecks({ ...c, found: 'unknown' }).forEach(m => seen.add(m.split(' — ')[0]))
        if (seen.size !== before) setIssuesSeen([...seen])
      }
    }

    const forget = () => {
      ring = []
      setSnapshot(null)
      setDescriptor(null)
      setDescriptors([])
      setProgress({ done: 0, total: target })
      setScanStatus('scanning')
    }

    // One frame at a time: the next starts only after this one finishes, so a slow phone is never buried under
    // overlapping detections (which is what made it slower still).
    const tick = async () => {
      if (cancelled) return
      const video = videoRef.current
      try {
        if (video && video.readyState >= 2 && video.videoWidth > 0) {
          const b = frameBrightness(video)
          const lighting: ScanChecks['lighting'] = b < DARK_BELOW ? 'dark' : b > BRIGHT_ABOVE ? 'bright' : 'ok'

          const det = await faceapi
            .detectSingleFace(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
            .withFaceLandmarks()
          if (cancelled) return

          if (!det) {
            publish({ ...NO_CHECKS, found: 'bad', lighting })
            setHint(lighting === 'dark' ? 'It’s too dark — face a window or lamp' : 'Looking for your face…')
            if (Date.now() - lastSeenAt > FACE_LOST_AFTER_MS && ring.length > 0) forget()
          } else {
            lastSeenAt = Date.now()
            const { score, box } = det.detection
            const lm = det.landmarks
            const eyeL = mean(lm.getLeftEye()), eyeR = mean(lm.getRightEye())
            const eyeDist = Math.hypot(eyeR.x - eyeL.x, eyeR.y - eyeL.y) || 1
            const yaw = Math.abs(lm.getNose()[3].x - (eyeL.x + eyeR.x) / 2) / eyeDist
            const ratio = box.width / video.videoWidth

            const size: ScanChecks['size'] = ratio < MIN_FACE_WIDTH_RATIO ? 'far' : ratio > MAX_FACE_WIDTH_RATIO ? 'close' : 'ok'
            const facing: ScanChecks['facing'] = yaw > MAX_YAW ? 'turned' : 'ok'
            const clarity: ScanChecks['clarity'] = score < MIN_DETECTION_SCORE ? 'low' : 'ok'
            publish({ found: 'ok', size, facing, clarity, lighting })

            if (size === 'far') setHint('Move a little closer')
            else if (size === 'close') setHint('Move back a little — your whole face should fit')
            else if (lighting === 'dark') setHint('It’s too dark — face a window or lamp')
            else if (lighting === 'bright') setHint('Too bright — avoid a light directly behind or beside you')
            else if (clarity === 'low') setHint('The picture isn’t clear — hold still and improve the light on your face')
            else if (facing === 'turned') setHint('Look straight at the camera')
            else if (Date.now() - lastGoodAt >= spacing) {
              setHint(oneShotOpt ? 'Hold still — turn your head very slightly between captures' : 'Hold still…')
              let d: number[]
              if (engine === 'sface') {
                d = await sfaceEmbedding(video, fivePoints(lm.positions))
              } else {
                const [crop] = await faceapi.extractFaces(video, [det.alignedRect])
                d = Array.from(await faceapi.computeFaceDescriptor(crop) as Float32Array)
              }
              if (cancelled) return
              lastGoodAt = Date.now()
              ring = [...ring, d].slice(-target)
              setProgress({ done: ring.length, total: target })
              if (ring.length >= target) {
                setSnapshot(snapshotOf(video))
                setDescriptors(ring)
                setDescriptor(averageDescriptor(ring))
                setScanStatus('detected')
                setHint('')
                if (oneShotOpt) return          // enrolment has what it needs
              }
            }
          }
          failures = 0
          setScanError(null)
        }
      } catch (e) {
        // One dropped frame (video not ready, tab backgrounded) is normal; several in a row is the scanner itself failing,
        // and the person should be told rather than left looking at a screen that never reacts.
        failures += 1
        if (failures >= ERROR_AFTER_FAILURES) setScanError(e instanceof Error ? e.message : 'The face scanner stopped working')
      }
      if (!cancelled) timer = setTimeout(tick, LOOP_PAUSE_MS)
    }
    timer = setTimeout(tick, 0)

    return () => stop()
  }, [active, stop, engine]) // eslint-disable-line react-hooks/exhaustive-deps

  const retry = useCallback(() => retryLoop.current?.(), [])

  return { scanStatus, descriptor, descriptors, hint, progress, checks, scanError, snapshot, issuesSeen, retry, stop }
}
