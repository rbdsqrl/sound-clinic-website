import client from './client'
import type { ApiResponse } from '../types'

export const pushApi = {
  publicKey: () =>
    client.get<ApiResponse<{ enabled: boolean; publicKey: string }>>('/push/public-key').then(r => r.data.data),

  subscribe: (sub: { endpoint: string; p256dh: string; auth: string }) =>
    client.post<ApiResponse<void>>('/push/subscriptions', sub).then(r => r.data.data),

  unsubscribe: (endpoint: string) =>
    client.post<ApiResponse<void>>('/push/subscriptions/remove', { endpoint }).then(r => r.data.data),
}
