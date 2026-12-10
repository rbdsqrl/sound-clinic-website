import { useState, type RefObject } from 'react'
import { Camera, CheckCircle, AlertTriangle, XCircle, Circle, Loader2, ChevronDown, ChevronRight, RotateCcw } from 'lucide-react'
import { Button } from '../../components/ui/Button'
import { colors, surface, successAlpha, dangerAlpha, border } from '../../theme'
import { describeChecks, type ScanStatus, type FaceMatchStatus, type ScanChecks } from '../../hooks/useFaceScan'

interface CameraViewProps {
  mode: 'enroll' | 'checkin' | 'verify'
  scanStatus: ScanStatus
  hasCaptured: boolean
  /** Which recognition model is reading the face — shown so two models can be compared on the same people. */
  engineLabel?: string
  /** What the scan sees right now — drives the checklist under the camera. */
  checks?: ScanChecks
  /** The scanner (or the face models) failed — shown so the screen never just sits silent. */
  scanError?: string | null
  /** Live guidance from the scan — "Move a little closer", "Look straight at the camera"… */
  hint?: string
  /** Good frames collected so far out of the number needed. */
  progress?: { done: number; total: number }
  faceMatchStatus: FaceMatchStatus
  cameraActive: boolean
  modelsLoading: boolean
  videoRef: (node: HTMLVideoElement | null) => void
  canvasRef: RefObject<HTMLCanvasElement>
  onOpenCamera: () => void
  onClose: () => void
  /** The photo taken when the face was detected — shown with a Try again button so a bad capture can be redone. */
  snapshot?: string | null
  onTryAgain?: () => void
  faceEnrolled?: boolean
  onReRegister?: () => void
}

/**
 * The face guide, in the camera's 400×300 viewBox. The head is about 42% of the frame's width — roughly arm's length for a
 * phone's front camera — so "fill the outline" is also the distance the scan needs (it asks for a face at least ~22% of the frame).
 */
const HEAD_PATH =
  'M200 34 C252 34 284 72 284 128 C284 168 270 204 246 232 C232 248 216 256 200 256 ' +
  'C184 256 168 248 154 232 C130 204 116 168 116 128 C116 72 148 34 200 34 Z'
const EARS_PATH = 'M116 112 C102 112 100 150 116 158 M284 112 C298 112 300 150 284 158'
const FEATURES_PATH =                                   // eyes, nose, mouth — where they should sit
  'M156 124 Q171 116 186 124 M214 124 Q229 116 244 124 ' +
  'M200 132 L200 170 M189 174 Q200 181 211 174 ' +
  'M177 208 Q200 222 223 208'
const SHOULDERS_PATH = 'M40 300 C52 272 118 266 156 256 M360 300 C348 272 282 266 244 256'

function cameraBadgeColor(faceMatch: FaceMatchStatus, scan: ScanStatus, hasCaptured: boolean) {
  if (faceMatch === 'matched')  return '#86efac'
  if (faceMatch === 'no-match') return '#f87171'
  if (faceMatch === 'checking') return '#fbbf24'
  if (hasCaptured || scan === 'detected') return '#86efac'
  if (scan === 'scanning')      return '#fbbf24'
  return '#4ade80'
}

function cameraBadgeDot(faceMatch: FaceMatchStatus, scan: ScanStatus, hasCaptured: boolean) {
  if (faceMatch === 'matched')  return 'bg-green-400'
  if (faceMatch === 'no-match') return 'bg-red-400'
  if (faceMatch === 'checking') return 'bg-yellow-400 animate-pulse'
  if (hasCaptured || scan === 'detected') return 'bg-green-400'
  if (scan === 'scanning')      return 'bg-yellow-400 animate-pulse'
  return 'bg-green-300'
}

function cameraBadgeLabel(faceMatch: FaceMatchStatus, scan: ScanStatus, hasCaptured: boolean) {
  if (faceMatch === 'matched')  return 'Face matched'
  if (faceMatch === 'no-match') return 'Face mismatch'
  if (faceMatch === 'checking') return 'Matching…'
  if (hasCaptured)              return 'Face captured'
  if (scan === 'detected')      return 'Face detected'
  if (scan === 'scanning')      return 'Detecting…'
  return 'Live'
}

type RowState = 'ok' | 'bad' | 'wait'

/** One line of the checklist: a tick when fine, a cross with exactly what to change when not, a dot while not measured yet. */
function CheckRow({ state, children }: { state: RowState; children: React.ReactNode }) {
  const Icon = state === 'ok' ? CheckCircle : state === 'bad' ? XCircle : Circle
  const color = state === 'ok' ? colors.status.success : state === 'bad' ? colors.status.error : colors.text.dim
  return (
    <li className="flex items-start gap-2 text-xs" style={{ color: state === 'bad' ? colors.text.primary : colors.text.muted }}>
      <Icon size={13} style={{ color, flexShrink: 0, marginTop: 1 }} />
      <span>{children}</span>
    </li>
  )
}

const TIPS = [
  'Face a window or lamp so the light falls on your face — avoid a bright light behind you.',
  'Hold the phone at eye level, about an arm’s length away, so your face fills the outline.',
  'Take off hats, sunglasses and masks. Glasses are fine if they don’t glare.',
  'Keep a relaxed expression and stay still. While registering, tilt your head very slightly between captures.',
]

/** A collapsed-by-default "show more" row, so detail is there when wanted but never in the way. */
function Disclosure({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className="flex items-center gap-1 text-xs font-medium" style={{ color: colors.text.muted }}>
        <Chevron size={13} /> {label}
      </button>
      {open && <div className="mt-2">{children}</div>}
    </div>
  )
}

/**
 * Below the camera: only what is going wrong (so the person knows what to adjust), or the capture count when nothing is.
 * The full checklist and the how-to tips are there too, but collapsed — nobody has to read them unless they want to.
 */
function Guidelines({ mode, checks, progress, hasCaptured, modelsLoading, scanError }: {
  mode: 'enroll' | 'checkin' | 'verify'
  checks?: ScanChecks
  progress?: { done: number; total: number }
  hasCaptured: boolean
  modelsLoading: boolean
  scanError?: string | null
}) {
  const c = checks
  const isEnroll = mode === 'enroll'
  const rowFor = (ok: boolean, bad: boolean): RowState => (ok ? 'ok' : bad ? 'bad' : 'wait')

  // Only measured-and-failing things count; "not measured yet" (e.g. distance while no face is in view) is not a failure.
  const failures = describeChecks(c)

  const showProgress = isEnroll && failures.length === 0 && !!progress && progress.total > 1

  return (
    <div className="space-y-2.5">
      {scanError && (
        <div className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
          style={{ background: dangerAlpha(0.08), border: `1px solid ${dangerAlpha(0.25)}`, color: colors.text.primary }}>
          <AlertTriangle size={13} style={{ color: colors.status.error, flexShrink: 0, marginTop: 1 }} />
          <span>
            The face scanner ran into a problem ({scanError}). Close the camera and open it again, or reload the page.
            If it keeps happening, tell your administrator.
          </span>
        </div>
      )}

      {modelsLoading && (
        <p className="flex items-center gap-2 text-xs" style={{ color: colors.text.muted }}>
          <Loader2 size={13} className="animate-spin" />
          Preparing face recognition — the first time on a phone this can take a minute on mobile data.
        </p>
      )}

      {failures.length > 0 && (
        <ul className="space-y-1.5" aria-live="polite">
          {failures.map(f => <CheckRow key={f} state="bad">{f}</CheckRow>)}
        </ul>
      )}

      {showProgress && progress && (
        <ul aria-live="polite">
          <CheckRow state={progress.done >= progress.total ? 'ok' : 'wait'}>
            Capture {Math.min(progress.done, progress.total)}/{progress.total}
            {progress.done < progress.total ? ' — keep still' : ''}
          </CheckRow>
        </ul>
      )}

      {(
        <div className="space-y-2">
          <Disclosure label="Everything the camera checks">
            <ul className="space-y-1.5">
              <CheckRow state={rowFor(c?.found === 'ok', c?.found === 'bad')}>Face found</CheckRow>
              <CheckRow state={rowFor(c?.size === 'ok', c?.size === 'far' || c?.size === 'close')}>Distance is right</CheckRow>
              <CheckRow state={rowFor(c?.facing === 'ok', c?.facing === 'turned')}>Looking straight at the camera</CheckRow>
              <CheckRow state={rowFor(c?.lighting === 'ok', c?.lighting === 'dark' || c?.lighting === 'bright')}>Lighting is good</CheckRow>
              <CheckRow state={rowFor(c?.clarity === 'ok', c?.clarity === 'low')}>Picture is clear</CheckRow>
            </ul>
          </Disclosure>
          {(isEnroll || !hasCaptured) && (
            <Disclosure label={isEnroll ? 'For a good registration' : 'Tips'}>
              <ul className="space-y-1 list-disc pl-4">
                {TIPS.map(t => <li key={t} className="text-xs" style={{ color: colors.text.muted }}>{t}</li>)}
              </ul>
            </Disclosure>
          )}
        </div>
      )}
    </div>
  )
}

export function CameraView({
  mode,
  scanStatus,
  hasCaptured,
  engineLabel,
  checks,
  scanError,
  hint,
  progress,
  faceMatchStatus,
  cameraActive,
  modelsLoading,
  videoRef,
  canvasRef,
  onOpenCamera,
  onClose,
  snapshot,
  onTryAgain,
  faceEnrolled,
  onReRegister,
}: CameraViewProps) {
  const isEnroll  = mode === 'enroll'
  const isCheckin = mode === 'checkin'

  const outlineColor =
    faceMatchStatus === 'matched'  ? '#86efac' :
    faceMatchStatus === 'no-match' ? '#f87171' :
    faceMatchStatus === 'checking' ? '#fbbf24' :
    hasCaptured                    ? '#4ade80' :
    'rgba(255,255,255,0.6)'
  const outlineDashed = !hasCaptured && faceMatchStatus === 'idle'

  return (
    <div>
      <p className="text-xs font-medium mb-2 uppercase tracking-wider" style={{ color: colors.text.dim }}>
        {isEnroll ? 'Fit your face inside the outline' : 'Face verification'}
        {engineLabel && <span className="normal-case tracking-normal ml-2 opacity-70">· {engineLabel}</span>}
      </p>
      {!cameraActive ? (
        <Button variant="secondary" onClick={onOpenCamera} loading={modelsLoading}>
          <Camera size={15} />
          {modelsLoading ? 'Loading face models…' : 'Open Camera'}
        </Button>
      ) : (
        <div className="space-y-3">
          <div className="relative rounded-xl overflow-hidden bg-black" style={{ aspectRatio: '4/3', maxHeight: 280 }}>
            <video ref={videoRef} autoPlay muted playsInline className="w-full h-full object-cover" />
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none"
              viewBox="0 0 400 300"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
            >
              <defs>
                <mask id="face-outline-mask">
                  <rect width="400" height="300" fill="white" />
                  <path d={HEAD_PATH} fill="black" />
                </mask>
              </defs>
              {/* Dim everything outside the head so the face is what you look at */}
              <rect width="400" height="300" fill="rgba(0,0,0,0.4)" mask="url(#face-outline-mask)" />
              <g fill="none" stroke={outlineColor} strokeLinecap="round" strokeLinejoin="round">
                <path d={HEAD_PATH} strokeWidth="2.5" strokeDasharray={outlineDashed ? '10 5' : undefined} />
                <path d={EARS_PATH} strokeWidth="2" opacity={0.85} />
                <path d={SHOULDERS_PATH} strokeWidth="2" opacity={0.6} />
                {outlineDashed && <path d={FEATURES_PATH} strokeWidth="1.5" opacity={0.45} />}
              </g>
              {outlineDashed && (
                <text x="200" y="284" textAnchor="middle" fill="rgba(255,255,255,0.8)" fontSize="10" fontWeight="500">
                  Fill the outline with your face
                </text>
              )}
            </svg>
            <div
              className="absolute bottom-2 right-2 rounded-lg px-2 py-1 text-xs font-medium flex items-center gap-1"
              style={{ background: 'rgba(0,0,0,0.6)', color: cameraBadgeColor(faceMatchStatus, scanStatus, hasCaptured) }}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${cameraBadgeDot(faceMatchStatus, scanStatus, hasCaptured)}`} />
              {cameraBadgeLabel(faceMatchStatus, scanStatus, hasCaptured)}
            </div>
          </div>

          {/* Live one-line guidance */}
          {!hasCaptured && faceMatchStatus === 'idle' && hint && (
            <p className="text-xs text-center font-medium" style={{ color: colors.text.primary }} aria-live="polite">{hint}</p>
          )}

          <Guidelines mode={mode} checks={checks} progress={progress} hasCaptured={hasCaptured}
            modelsLoading={modelsLoading} scanError={scanError} />

          {/* Enroll: face captured confirmation */}
          {isEnroll && hasCaptured && (
            <div
              className="flex items-center gap-2 rounded-xl px-3 py-2.5 text-sm"
              style={{ background: successAlpha(0.1), border: `1px solid ${successAlpha(0.3)}` }}
            >
              <CheckCircle size={14} style={{ color: colors.status.success, flexShrink: 0 }} />
              <span style={{ color: colors.text.primary }}>
                Face captured — click <strong>Save</strong> to Register
              </span>
            </div>
          )}

          {/* The captured photo, with a way to redo it */}
          {!isEnroll && hasCaptured && snapshot && onTryAgain && (
            <div className="flex items-center gap-3 rounded-xl px-3 py-2.5"
              style={{ background: surface.filterStrip, border: `1px solid ${border.divider}` }}>
              <img src={snapshot} alt="Your captured face" className="rounded-lg object-cover flex-shrink-0"
                style={{ width: 72, height: 54 }} />
              <p className="text-xs flex-1" style={{ color: colors.text.muted }}>Photo captured. Not a good one?</p>
              <Button variant="secondary" onClick={onTryAgain}>
                <RotateCcw size={13} /> Try again
              </Button>
            </div>
          )}

          {/* Face mismatch — shown as soon as the capture is checked, before check-in */}
          {(mode === 'verify' || mode === 'checkin') && faceMatchStatus === 'no-match' && (
            <div
              className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm"
              style={{ background: dangerAlpha(0.08), border: `1px solid ${dangerAlpha(0.2)}` }}
            >
              <AlertTriangle size={14} style={{ color: colors.status.error, flexShrink: 0, marginTop: 1 }} />
              <span style={{ color: colors.text.primary }}>
                Face mismatch — this doesn’t match the face you registered. Face a window or lamp (not behind you), hold the phone at eye level and keep still; it re-checks automatically.
              </span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <button onClick={onClose} className="text-xs" style={{ color: colors.text.muted }}>
              Close camera
            </button>
            {isCheckin && faceEnrolled && onReRegister && (
              <button onClick={onReRegister} className="text-xs underline" style={{ color: colors.text.muted }}>
                Re-register face
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
