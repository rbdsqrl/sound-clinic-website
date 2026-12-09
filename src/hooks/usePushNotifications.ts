import { useCallback, useEffect, useState } from 'react'
import { Capacitor } from '@capacitor/core'
import { pushApi } from '../api/push'

export type PushState =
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
  const [state, setState] = useState<PushState>(supported() ? 'off' : 'unsupported')
  const [publicKey, setPublicKey] = useState('')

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
        if (Notification.permission === 'granted') {
          await register(cfg.publicKey)   // already allowed — keep this device registered silently
          if (!cancelled) setState('on')
        }
      } catch { /* leave as 'off' — reminders still arrive by email */ }
    })()
    return () => { cancelled = true }
  }, [enabled])

  const enable = useCallback(async () => {
    if (!supported() || !publicKey) return
    const permission = await Notification.requestPermission()
    if (permission !== 'granted') return setState(permission === 'denied' ? 'denied' : 'off')
    await register(publicKey)
    setState('on')
  }, [publicKey])

  const disable = useCallback(async () => {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js')
    const sub = await reg?.pushManager.getSubscription()
    if (sub) {
      await pushApi.unsubscribe(sub.endpoint).catch(() => {})
      await sub.unsubscribe()
    }
    setState('off')
  }, [])

  return { state, enable, disable }
}
