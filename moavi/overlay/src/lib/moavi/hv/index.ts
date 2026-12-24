// MOAVI 다른 하이퍼바이저 통합 — 제공자 등록부와 현황 기억 (30초)
//  화면·대시보드·알림이 같이 불러도 각 하이퍼바이저에는 30초에 한 번만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { QuickStore } from '../quickRead'
import type { VmwMonitor } from '../vmware/monitor'
import { hypervProvider } from './hyperv'
import { nutanixProvider } from './nutanix'
import type { HvConnRow, HvKind, HvProvider } from './types'
import { vmwareProvider } from './vmware'
import { xcpngProvider } from './xcpng'

export * from './types'

const PROVIDERS: Record<HvKind, HvProvider> = { vmware: vmwareProvider, xcpng: xcpngProvider, hyperv: hypervProvider, nutanix: nutanixProvider }

export const providerOf = (type: string): HvProvider | null => PROVIDERS[type as HvKind] ?? null

const G = globalThis as unknown as { __moaviHvStore?: QuickStore<VmwMonitor> }
const store = (G.__moaviHvStore ??= new QuickStore<VmwMonitor>(30_000))

// 주소·계정을 바꾸면 예전 값을 쓰지 않음
const keyOf = (c: HvConnRow) => [c.type, c.subType ?? '', c.baseUrl, c.apiTokenEnc, c.insecureTLS].join('|')
const readerOf = (conn: HvConnRow) => async () => {
  const p = providerOf(conn.type)
  if (!p) throw new Error(`Unsupported hypervisor: ${conn.type}`)
  return p.monitor(conn)
}

/** 연결 하나의 현황 (30초 안이면 기억해 둔 것) — 실패하면 오류를 던짐 */
export const hvMonitorOf = (conn: HvConnRow, force = false): Promise<VmwMonitor> => store.get(conn.id, keyOf(conn), readerOf(conn), force)

/** 화면용 — 직전 값을 바로 주고 새 값은 뒤에서 읽음. 처음이면 waitMs 까지만 기다림 (느린 관리 서버 하나가 나머지를 붙잡지 않게) */
export const hvQuickOf = (conn: HvConnRow, waitMs: number) => store.quick(conn.id, keyOf(conn), readerOf(conn), waitMs)

/** 작업 뒤 — 다음 조회 때 새로 읽게 */
export const forgetHvMonitor = (connId: string) => store.forget(connId)

/**
 * 권한 확인용 자원 id — "<연결 id>:<VM id>" (감사 기록과 같은 모양)
 *  연결 범위 권한(연결 id)은 이 id 를 덮고, 다른 연결에만 받은 권한은 덮지 못함
 */
export const hvVmResourceId = (connId: string, vmId: string) => `${connId}:${vmId}`

/** 감사 기록용 VM 이름 — 서버가 읽어 둔 현황에서 (못 읽으면 VM id). 느린 관리 서버를 오래 기다리지 않음 */
export async function hvVmNameOf(conn: HvConnRow, vmId: string, waitMs = 1500): Promise<string> {
  try {
    const r = await hvQuickOf(conn, waitMs)
    return r.value?.vms.find(v => v.mor === vmId)?.name || vmId
  } catch {
    return vmId
  }
}
