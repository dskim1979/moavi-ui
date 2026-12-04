// MOAVI VMware 모니터링 — 설정 > 연결의 VMware 연결로 로그인해 현황을 읽고 30초 동안 기억 (화면·대시보드·알림이 같이 써도 vCenter 에 한 번만)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { decryptSecret } from '@/lib/crypto/secret'
import { soapLogin, soapLogout } from '@/lib/vmware/soap'

import { readVmwareMonitor, type VmwMonitor } from './monitor'

const TTL_MS = 30_000
const cache = new Map<string, { at: number; value?: VmwMonitor; error?: string; pending?: Promise<VmwMonitor> }>()

export type VmwConnRow = { id: string; name: string; baseUrl: string; apiTokenEnc: string; insecureTLS: boolean }

export const VMW_CONN_SELECT = { id: true, name: true, baseUrl: true, apiTokenEnc: true, insecureTLS: true } as const

async function readOnce(conn: VmwConnRow): Promise<VmwMonitor> {
  const creds = decryptSecret(conn.apiTokenEnc)
  const i = creds.indexOf(':')
  const user = i > 0 ? creds.slice(0, i) : 'root'
  const pass = i > 0 ? creds.slice(i + 1) : creds
  const session = await soapLogin(conn.baseUrl.replace(/\/$/, ''), user, pass, conn.insecureTLS)
  try {
    return await readVmwareMonitor(session)
  } finally {
    await soapLogout(session)
  }
}

/** 연결 하나의 현황 (30초 안에 다시 물으면 기억해 둔 것) — 실패하면 오류를 던짐 */
export async function vmwareMonitorOf(conn: VmwConnRow, force = false): Promise<VmwMonitor> {
  const hit = cache.get(conn.id)
  if (hit?.pending) return hit.pending
  if (!force && hit && Date.now() - hit.at < TTL_MS) {
    if (hit.value) return hit.value
    if (hit.error) throw new Error(hit.error)
  }
  const pending = readOnce(conn)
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

/** 작업 뒤 — 다음 조회 때 새로 읽게 */
export function forgetVmwareMonitor(connId: string) {
  cache.delete(connId)
}

/** 로그인해서 fn 을 하고 로그아웃 (VM 작업용) */
export async function withVmwareSession<T>(conn: VmwConnRow, fn: (session: Awaited<ReturnType<typeof soapLogin>>) => Promise<T>): Promise<T> {
  const creds = decryptSecret(conn.apiTokenEnc)
  const i = creds.indexOf(':')
  const session = await soapLogin(conn.baseUrl.replace(/\/$/, ''), i > 0 ? creds.slice(0, i) : 'root', i > 0 ? creds.slice(i + 1) : creds, conn.insecureTLS)
  try {
    return await fn(session)
  } finally {
    await soapLogout(session)
  }
}
