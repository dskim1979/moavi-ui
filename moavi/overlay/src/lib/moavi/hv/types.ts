// MOAVI 다른 하이퍼바이저 통합 — 공통 틀 (VMware · XCP-ng · Hyper-V · Nutanix)
//  하이퍼바이저마다 '제공자' 하나: 현황 읽기(monitor) · 스냅샷 목록 · VM 작업. 결과 모양은 모두 같음 (VMware 의 VmwMonitor)
//  화면(트리·호스트·VM·알림·대시보드)은 이 모양만 앎
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { VmwMonitor } from '../vmware/monitor'
import type { ActionInput, VmSnapshot } from '../vmware/actions'

export type HvKind = 'vmware' | 'xcpng' | 'hyperv' | 'nutanix'
export const HV_KINDS: HvKind[] = ['vmware', 'xcpng', 'hyperv', 'nutanix']

/** prisma connection 에서 제공자가 쓰는 칸 */
export type HvConnRow = {
  id: string; name: string; type: string; subType?: string | null
  baseUrl: string; apiTokenEnc: string; insecureTLS: boolean
  hypervShareName?: string | null
}
export const HV_CONN_SELECT = { id: true, name: true, type: true, subType: true, baseUrl: true, apiTokenEnc: true, insecureTLS: true, hypervShareName: true } as const

/** 무엇을 할 수 있는지 — 화면이 메뉴를 흐리게 / 숨김 */
export type HvCapabilities = {
  /** 하이퍼바이저 안에서 VM 복제 */
  clone: boolean
  suspend: boolean
  /** 게스트 종료·재시작 (게스트 도구 필요) */
  guestOps: boolean
  /** Proxmox 로 증분 복제 */
  replica: boolean
}

/**
 * 제공자 — 모두 읽기·작업만, 원본 설정은 바꾸지 않음
 *  monitor: VmwMonitor 모양 (hosts · vms · datastores · alarms). isVcenter = 여러 호스트를 묶는 관리 서버(vCenter · 풀 · Prism · 장애 조치 클러스터)인지
 *   VmwVm.tools: 게스트 도구가 돌면 'guestToolsRunning', 아니면 'guestToolsNotRunning', 모르면 ''
 *  snapshots / action: 실패는 VmwareActionError(code: restricted · state · fault · input · timeout) 로, 알아듣는 말
 */
export interface HvProvider {
  kind: HvKind
  label: string
  capabilities: HvCapabilities
  monitor(conn: HvConnRow): Promise<VmwMonitor>
  snapshots(conn: HvConnRow, vmId: string): Promise<VmSnapshot[]>
  action(conn: HvConnRow, vmId: string, input: ActionInput, en: boolean): Promise<'done' | 'running'>
}

/** 연결의 아이디·비밀번호 (설정 > 연결이 'user:password' 로 암호화해 둔 것) */
export function credsOf(apiTokenEnc: string, decrypt: (s: string) => string, defaultUser: string) {
  const creds = decrypt(apiTokenEnc)
  const i = creds.indexOf(':')
  return { user: i > 0 ? creds.slice(0, i) : defaultUser, password: i > 0 ? creds.slice(i + 1) : creds }
}
