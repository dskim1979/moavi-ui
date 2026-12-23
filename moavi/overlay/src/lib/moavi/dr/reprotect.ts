// MOAVI 사이트 복구 — 장애 전환 뒤 VMware 기준으로 다시 보호 (장애 전환의 짝)
//  VMware 원본이 살아 있는지 먼저 보고, 그때만 DR 에서 켠 Proxmox VM 을 지우고 처음부터 다시 복제 (lib/migration/warm/replica.ts)
//  원본에 닿지 않으면 아무것도 지우지 않음 — DR VM 이 유일한 운영본일 수 있으므로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { runWithBackgroundTenant } from '@/lib/tenant/background'
import { isReprotecting, reprotectBlocker, reprotectReplicaFromSource } from '@/lib/migration/warm/replica'
import { HV_CONN_SELECT } from '@/lib/moavi/hv/types'
import { hvMonitorOf } from '@/lib/moavi/hv'

/** 다시 보호하기 전 확인 — 안 되면 까닭 (영문, 화면이 그대로 보여 줌) */
export async function reprotectPreflight(prisma: any, job: any): Promise<string | null> {
  const blocked = reprotectBlocker(job)
  if (blocked) return blocked
  if (isReprotecting(job.id)) return 'Protecting again is already running for this VM'
  const name = job.sourceVmName || job.sourceVmId
  const conn = await prisma.connection.findUnique({ where: { id: job.sourceConnectionId }, select: HV_CONN_SELECT })
  if (!conn) return `The VMware connection of ${name} no longer exists`
  if (conn.type !== 'vmware') return 'Protecting again is for VMware sources only'
  let vms: any[]
  try {
    vms = ((await hvMonitorOf(conn, true)) as any)?.vms ?? []
  } catch (e: any) {
    return `VMware (${conn.name}) is not reachable yet: ${e?.message || e}. Nothing was removed.`
  }
  if (!vms.some(v => v?.mor === job.sourceVmId)) return `The VMware VM ${name} was not found on ${conn.name}. Nothing was removed.`
  return null
}

/** 여러 VM 을 차례로 다시 보호 (뒤에서) — 하나가 실패해도 다음 VM 은 함 */
export function reprotectInBackground(tenantId: string, jobIds: string[], by: string | null): void {
  void runWithBackgroundTenant(tenantId, async () => {
    for (const id of jobIds) {
      await reprotectReplicaFromSource(id, tenantId, by).catch(err => console.error('[dr] reprotect', id, err))
    }
  }).catch(err => console.error('[dr] reprotect', err))
}
