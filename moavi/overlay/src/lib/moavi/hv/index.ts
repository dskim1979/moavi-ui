// MOAVI 다른 하이퍼바이저 통합 — 제공자 등록부와 현황 기억 (30초)
//  화면·대시보드·알림이 같이 불러도 각 하이퍼바이저에는 30초에 한 번만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { VmwMonitor } from '../vmware/monitor'
import { hypervProvider } from './hyperv'
import { nutanixProvider } from './nutanix'
import type { HvConnRow, HvKind, HvProvider } from './types'
import { vmwareProvider } from './vmware'
import { xcpngProvider } from './xcpng'

export * from './types'

const PROVIDERS: Record<HvKind, HvProvider> = { vmware: vmwareProvider, xcpng: xcpngProvider, hyperv: hypervProvider, nutanix: nutanixProvider }

export const providerOf = (type: string): HvProvider | null => PROVIDERS[type as HvKind] ?? null

const TTL_MS = 30_000
const G = globalThis as unknown as { __moaviHvCache?: Map<string, { at: number; value?: VmwMonitor; error?: string; pending?: Promise<VmwMonitor> }> }
const cache = (G.__moaviHvCache ??= new Map())

/** 연결 하나의 현황 (30초 안이면 기억해 둔 것) — 실패하면 오류를 던짐 */
export async function hvMonitorOf(conn: HvConnRow, force = false): Promise<VmwMonitor> {
  const p = providerOf(conn.type)
  if (!p) throw new Error(`Unsupported hypervisor: ${conn.type}`)
  const hit = cache.get(conn.id)
  if (hit?.pending) return hit.pending
  if (!force && hit && Date.now() - hit.at < TTL_MS) {
    if (hit.value) return hit.value
    if (hit.error) throw new Error(hit.error)
  }
  const pending = p.monitor(conn)
  cache.set(conn.id, { at: Date.now(), pending })
  try {
    const value = await pending
    cache.set(conn.id, { at: Date.now(), value })
    return value
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e)
    cache.set(conn.id, { at: Date.now(), error })
    throw new Error(error)
  }
}

export function forgetHvMonitor(connId: string) {
  cache.delete(connId)
}
