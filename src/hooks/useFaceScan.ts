import { useRef, useState, useCallback, useEffect } from 'react'
import * as faceapi from 'face-api.js'
import { fivePoints, sfaceEmbedding } from '../lib/sface'

/** Which model turns a face into numbers: the original face-api.js (dlib) net, or SFace. A person's face is only comparable with the same model. */
export type FaceEngine = 'dlib' | 'sface'

export type ScanStatus = 'idle' | 'scanning' | 'detected'
export type FaceMatchStatus = 'idle' | 'checking' | 'matched' | 'no-match'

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
const MAX_YAW = 0.3                    // nose offset from the eye midpoint, as a fraction of eye distance
const LOOP_PAUSE_MS = 150              // breathing room between frames; the loop never overlaps itself
const SAMPLE_SPACING_ENROLL_MS = 450   // enrolment samples are spread out so they differ a little (more forgiving matching)
const SAMPLE_SPACING_LIVE_MS = 200
const FACE_LOST_AFTER_MS = 1500        // forget collected frames when the face has been gone this long

const mean = (pts: faceapi.Point[]) => ({
  x: pts.reduce((a, p) => a + p.x, 0) / pts.length,
  y: pts.reduce((a, p) => a + p.y, 0) / pts.length,
})

function averageDescriptor(list: number[][]): number[] {
  const out = new Array<number>(list[0].length).fill(0)
  for (const d of list) for (let i = 0; i < d.length; i++) out[i] += d[i]
  return out.map(v => v / list.length)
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

  const [scanStatus, setScanStatus] = useState<ScanStatus>('idle')
  /** The average of the good frames collected — null until there are enough. */
  const [descriptor, setDescriptor] = useState<number[] | null>(null)
  /** The individual good frames (enrolment sends these all, so matching can use the closest). */
  const [descriptors, setDescriptors] = useState<number[][]>([])
  const [hint, setHint] = useState('')
  const [progress, setProgress] = useState({ done: 0, total: target })

  const stop = useCallback(() => {
    stopLoop.current?.()
    stopLoop.current = null
    setScanStatus('idle')
    setDescriptor(null)
    setDescriptors([])
    setHint('')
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
    stopLoop.current = () => { cancelled = true; if (timer) clearTimeout(timer) }
    setScanStatus('scanning')
    setProgress({ done: 0, total: target })

    const spacing = oneShotOpt ? SAMPLE_SPACING_ENROLL_MS : SAMPLE_SPACING_LIVE_MS

    const forget = () => {
      ring = []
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
          const det = await faceapi
            .detectSingleFace(video, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.5 }))
            .withFaceLandmarks()
          if (cancelled) return

          if (!det) {
            setHint('Looking for your face…')
            if (Date.now() - lastSeenAt > FACE_LOST_AFTER_MS && ring.length > 0) forget()
          } else {
            lastSeenAt = Date.now()
            const { score, box } = det.detection
            const lm = det.landmarks
            const eyeL = mean(lm.getLeftEye()), eyeR = mean(lm.getRightEye())
            const eyeDist = Math.hypot(eyeR.x - eyeL.x, eyeR.y - eyeL.y) || 1
            const yaw = Math.abs(lm.getNose()[3].x - (eyeL.x + eyeR.x) / 2) / eyeDist

            if (box.width / video.videoWidth < MIN_FACE_WIDTH_RATIO) setHint('Move a little closer')
            else if (score < MIN_DETECTION_SCORE) setHint('Find better light and hold still')
            else if (yaw > MAX_YAW) setHint('Look straight at the camera')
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
                setDescriptors(ring)
                setDescriptor(averageDescriptor(ring))
                setScanStatus('detected')
                setHint('')
                if (oneShotOpt) return          // enrolment has what it needs
              }
            }
          }
        }
      } catch {
        // a dropped frame (video not ready, tab backgrounded) — just try the next one
      }
      if (!cancelled) timer = setTimeout(tick, LOOP_PAUSE_MS)
    }
    timer = setTimeout(tick, 0)

    return () => stop()
  }, [active, stop, engine]) // eslint-disable-line react-hooks/exhaustive-deps

  return { scanStatus, descriptor, descriptors, hint, progress, stop }
}
