/**
 * MOAVI: a change made through MOAVI reaches the change journal at once.
 * After a successful mutating route the engine is told which connection (and
 * guest) changed, and reads it now instead of at its next poll (firewall
 * every 5 minutes). A change made in Proxmox's own UI is still picked up by the
 * poll only. Fire and forget: never delays or fails the route.
 */

import { orchestratorFetch } from '@/lib/orchestrator/client'

type Params = Record<string, string | string[]> | undefined

const one = (v: unknown): string | undefined => (typeof v === 'string' && v !== '' ? v : undefined)

/** What to tell the engine for this route, or null when it is not about a Proxmox guest or firewall. */
export function changePokeFor(path: string, params: Params, category: string): { connectionId: string; vmid?: string; firewall?: true } | null {
  const connectionId = one(params?.connectionId) ?? (path.includes('/connections/') ? one(params?.id) : undefined)

  if (!connectionId) return null
  const vmidRaw = one(params?.vmid)
  const vmid = vmidRaw && /^\d+$/.test(vmidRaw) ? vmidRaw : undefined
  const firewall = category === 'firewall' || path.includes('/firewall')

  if (!firewall && !vmid) return null

  return { connectionId, ...(vmid ? { vmid } : {}), ...(firewall ? { firewall: true as const } : {}) }
}

export function pokeChanges(path: string, params: Params, category: string): void {
  const body = changePokeFor(path, params, category)

  if (!body) return
  void orchestratorFetch('/changes/poke', { method: 'POST', body, timeout: 5000 }).catch(() => {})
}
