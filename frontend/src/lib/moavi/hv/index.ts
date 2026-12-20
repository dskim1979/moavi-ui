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
