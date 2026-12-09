import { useState } from 'react'
import { Bell, X } from 'lucide-react'
import { usePush } from '../../contexts/PushContext'
import { colors } from '../../theme'

const DISMISS_KEY = 'push-prompt-dismissed'

/**
 * Asks staff to turn on browser / phone notifications for task and inquiry reminders. Also keeps an
 * already-allowed device registered. Hidden once enabled, blocked, dismissed, or when the browser can't do it.
 */
export function NotificationPrompt() {
  const push = usePush()
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
  })

  if (!push || dismissed) return null
  const { isStaff, state, error, enable } = push
  // Only ask a device that has never been asked; someone who turned it off from the menu isn't nagged again.
  const neverAsked = typeof Notification !== 'undefined' && Notification.permission === 'default'
  if (!isStaff || (state !== 'off' && !(state === 'denied' && error)) || (state === 'off' && !neverAsked && !error)) return null

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
    setDismissed(true)
  }

  return (
    <div className="flex items-center gap-3 px-4 py-2 text-sm flex-shrink-0"
         style={{ background: 'rgba(99,102,241,0.10)', color: colors.textLight.primary }}>
      <Bell size={16} className="flex-shrink-0" />
      <span className="flex-1 min-w-0">{error || 'Get task and inquiry reminders as notifications on this device.'}</span>
      <button onClick={enable} className="rounded-lg px-3 py-1 text-xs font-semibold flex-shrink-0"
              style={{ background: colors.accent, color: '#fff' }}>
        Turn on
      </button>
      <button onClick={dismiss} aria-label="Dismiss" className="flex-shrink-0 p-1" style={{ color: colors.textLight.muted }}>
        <X size={14} />
      </button>
    </div>
  )
}
