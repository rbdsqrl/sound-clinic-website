import { useState } from 'react'
import { Bell, X } from 'lucide-react'
import { useAuth } from '../../contexts/AuthContext'
import { hasRole } from '../../types'
import { usePushNotifications } from '../../hooks/usePushNotifications'
import { colors } from '../../theme'

const DISMISS_KEY = 'push-prompt-dismissed'

/**
 * Asks staff to turn on browser / phone notifications for task and inquiry reminders. Also keeps an
 * already-allowed device registered. Hidden once enabled, blocked, dismissed, or when the browser can't do it.
 */
export function NotificationPrompt() {
  const { user } = useAuth()
  const isStaff = !!user && !hasRole(user, 'PARENT') && !hasRole(user, 'PATIENT')
  const { state, enable } = usePushNotifications(isStaff)
  const [dismissed, setDismissed] = useState(() => {
    try { return localStorage.getItem(DISMISS_KEY) === '1' } catch { return false }
  })

  if (!isStaff || state !== 'off' || dismissed) return null

  const dismiss = () => {
    try { localStorage.setItem(DISMISS_KEY, '1') } catch { /* ignore */ }
    setDismissed(true)
  }

  return (
    <div className="flex items-center gap-3 px-4 py-2 text-sm flex-shrink-0"
         style={{ background: 'rgba(99,102,241,0.10)', color: colors.textLight.primary }}>
      <Bell size={16} className="flex-shrink-0" />
      <span className="flex-1 min-w-0">Get task and inquiry reminders as notifications on this device.</span>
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
