// MOAVI VM 상태 감시 경보 → 대시보드 '알림 목록'·'경보' 숫자 위젯 (GET /api/v1/dashboard 의 alerts·alertsSummary)
//  종 메뉴(api/v1/moavi/hardware/alerts)와 같은 규칙: 그 VM 을 볼 권한, 삭제한 경보 제외, 음소거(같은 지문) 중 제외
//  점검 중·감시 끔 VM 은 moaviVmHealthAlerts 가 이미 뺌. provider 테넌트만
//  대시보드 API 가 권한 필터를 거친 뒤 화면용 목록에만 더함 (원래 제품의 경보 DB 에는 넣지 않음 — 경보 화면 중복 방지)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/vmhealth/ 로 복사하고 dashboard/route.ts 에 연결합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"
import { filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { generateFingerprint } from "@/lib/alerts/fingerprint"
import { getBmcAcks, validAck } from "@/lib/moavi/bmc/acks"
import { moaviVmHealthAlerts } from "@/lib/moavi/vmhealth/monitor"

export async function moaviVmDashboardAlerts(userId: string, tenantId: string, en: boolean) {
  if (tenantId !== "default") return []
  const list = await moaviVmHealthAlerts(en)
  if (!list.length) return []
  const allowed = new Set(
    (await filterVmsByPermission(userId, list.map(a => ({ connId: a.vm.connId, node: a.vm.node, type: a.vm.type, vmid: String(a.vm.vmid) })), PERMISSIONS.VM_VIEW, tenantId))
      .map((v: any) => `${v.connId}:${v.vmid}`),
  )
  const acks = await getBmcAcks()
  const silenced = new Set<string>()
  try {
    const rows = await (prisma as any).alertSilence.findMany({
      where: { OR: [{ silencedUntil: null }, { silencedUntil: { gt: new Date() } }] }, select: { fingerprint: true },
    })
    for (const r of rows) silenced.add(r.fingerprint)
  } catch {}
  const out: any[] = []
  for (const a of list) {
    if (!allowed.has(`${a.vm.connId}:${a.vm.vmid}`)) continue
    const id = `bmc-${a.bmcId}-${a.metric}`
    if (validAck(acks, id, a.time)?.deletedAt) continue
    const fingerprint = generateFingerprint({ source: a.source || "", severity: a.severity, entityType: a.entityType, entityId: a.entityId, metric: a.metric })
    if (silenced.has(fingerprint)) continue
    out.push({ ...a, id, fingerprint })
  }
  return out
}
