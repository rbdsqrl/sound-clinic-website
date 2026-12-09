import { createContext, useContext, type ReactNode } from 'react'
import { useAuth } from './AuthContext'
import { hasRole } from '../types'
import { usePushNotifications, type PushState } from '../hooks/usePushNotifications'

interface PushContextValue {
  /** Staff are the only ones who receive reminders. */
  isStaff: boolean
  state: PushState
  error: string
  enable: () => Promise<void>
  disable: () => Promise<void>
}

const PushContext = createContext<PushContextValue | null>(null)

/** One shared push-notification state for the banner and the profile menu, so they never disagree. */
export function PushProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const isStaff = !!user && !hasRole(user, 'PARENT') && !hasRole(user, 'PATIENT')
  const push = usePushNotifications(isStaff)
  return <PushContext.Provider value={{ isStaff, ...push }}>{children}</PushContext.Provider>
}

export function usePush(): PushContextValue | null {
  return useContext(PushContext)
}
