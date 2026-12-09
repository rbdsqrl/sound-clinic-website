import { useCallback, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { pushApi } from '../api/push'

export type PushState =
  | 'checking'      // working out whether this device is already registered — show nothing yet
  | 'unsupported'   // browser can't do web push (or it's the native app shell)
  | 'unavailable'   // server has no push keys configured
  | 'denied'        // the user blocked notifications in the browser
  | 'off'           // can be turned on
  | 'on'            // this device is subscribed

function urlBase64ToArrayBuffer(b64: string): ArrayBuffer {
  const padded = (b64 + '='.repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  const raw = atob(padded)
  return Uint8Array.from(raw, c => c.charCodeAt(0)).buffer as ArrayBuffer
}

const OPT_OUT_KEY = 'push-opted-out'
const optedOut = () => { try { return localStorage.getItem(OPT_OUT_KEY) === '1' } catch { return false } }
const setOptedOut = (v: boolean) => { try { v ? localStorage.setItem(OPT_OUT_KEY, '1') : localStorage.removeItem(OPT_OUT_KEY) } catch { /* ignore */ } }

const supported = () =>
  !Capacitor.isNativePlatform() &&
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window

async function register(publicKey: string) {
  const reg = await navigator.serviceWorker.register('/sw.js')
  await navigator.serviceWorker.ready
  const existing = await reg.pushManager.getSubscription()
  const sub = existing ?? await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: urlBase64ToArrayBuffer(publicKey),
  })
  const json = sub.toJSON()
  // Always (re)send — links the device to whoever is signed in now, and survives the server losing the row.
  await pushApi.subscribe({ endpoint: sub.endpoint, p256dh: json.keys!.p256dh, auth: json.keys!.auth })
}

/** Browser / mobile-browser notifications for task and inquiry reminders. Call once the user is signed in. */
export function usePushNotifications(enabled: boolean) {
  const [state, setState] = useState<PushState>(supported() ? 'checking' : 'unsupported')
  const [publicKey, setPublicKey] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!enabled || !supported()) return
    let cancelled = false
    ;(async () => {
      try {
        const cfg = await pushApi.publicKey()
        if (cancelled) return
        if (!cfg.enabled) return setState('unavailable')
        setPublicKey(cfg.publicKey)
        if (Notification.permission === 'denied') return setState('denied')
        if (Notification.permission === 'default') return setState('off')   // only now is there something to ask
        if (optedOut()) return setState('off')   // the user turned it off here; permission stays granted but we don't re-register
        // Already allowed on this device: it counts as on, whether or not re-registering succeeds this time.
        setState('on')
        await register(cfg.publicKey)   // keep this device linked to whoever is signed in, silently
      } catch { if (!cancelled && Notification.permission === 'default') setState('off') }
    })()
    return () => { cancelled = true }
  }, [enabled])

  const enable = useCallback(async () => {
    setError('')
    if (!supported()) return setError("This browser doesn't support notifications.")
    if (!publicKey) return setError('Notifications are still loading — try again in a moment.')
    try {
      const permission = await Notification.requestPermission()
      if (permission === 'denied') {
        setState('denied')
        return setError('Notifications are blocked for this site — allow them from the lock icon in the address bar, then try again.')
      }
      if (permission !== 'granted') {
        return setError('Permission was not granted. Click Turn on again and choose Allow (check the address bar if no prompt appeared).')
      }
      await register(publicKey)
      setOptedOut(false)
      setState('on')
    } catch (e) {
      const msg = e instanceof Error ? `${e.name}: ${e.message}` : String(e)
      setError(`Could not turn on notifications (${msg}).`)
    }
  }, [publicKey])

  const disable = useCallback(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await pushApi.unsubscribe(sub.endpoint).catch(() => {})
      await sub.unsubscribe()
    }
    setOptedOut(true)
    setState('off')
  }, [])

  return { state, error, enable, disable }
}
