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

let lastWarnAt = 0

/**
 * Awaited by the route (at most 2 s, the engine answers at once and reads
 * afterwards) so the call is made inside the request it belongs to. A failure
 * is logged — at most once a minute — and never reaches the response.
 */
export async function pokeChanges(path: string, params: Params, category: string): Promise<void> {
  const body = changePokeFor(path, params, category)

  if (!body) return
  try {
    await orchestratorFetch('/changes/poke', { method: 'POST', body, timeout: 2000 })
  } catch (e: any) {
    if (Date.now() - lastWarnAt > 60_000) {
      lastWarnAt = Date.now()
      console.warn('[changes] poke failed:', String(e?.message || e).replace(/[\r\n]/g, ' ').slice(0, 300))
    }
  }
}
