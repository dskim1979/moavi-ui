// MOAVI 연결 범위·권한 도우미 — 엔진(유료 기능)에 넘길 '이 사용자가 볼 수 있는 범위'를 frontend 에서 판단
//  - allowedConnections: 테넌트 범위 → RBAC 범위(노드 조회) 안의 PVE 연결 (GPU·보고서·배포·AI 도구가 같은 규칙)
//  - deployScope: VM 배포 — 연결 범위 + 엔진이 알려 준 후보 노드를 노드 조회 권한으로 거른 목록 (2단계)
//  - reportHardware: 운영 현황 보고서의 하드웨어(BMC) 부분 — BMC 감시는 무료 기능이라 frontend 에서 만들어 엔진에 넘김
//  예전 lib/moavi/reports/collect.ts 에서 옮김 (수집·작성은 엔진으로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSessionPrisma } from "@/lib/tenant"
import { getTenantInfrastructureScope, inventoryConnectionPlan } from "@/lib/tenant/infraScope"
import { prisma as globalPrisma } from "@/lib/db/prisma"
import { filterNodesByPermission, getCurrentRbacInfraScope, PERMISSIONS } from "@/lib/rbac"
import { filterCandidateConnections } from "@/lib/rbac/infraScope"
import { getMonitorState, incidentsInPeriod } from "@/lib/moavi/bmc/monitor"
import { listServers as listBmcServers } from "@/lib/moavi/bmc/store"
import { engineJson } from "@/lib/moavi/engineProxy"

export type ReportType = "ops" | "resource" | "asset"

export type ConnMeta = { id: string; name: string; tenantId: string | null }

/** VM 배포를 쓸 수 있는 테넌트 (provider) */
export const DEPLOY_TENANT = "default"

export async function allowedConnections(tenantId: string, only?: string[]) {
  const prisma = await getSessionPrisma()
  const plan = inventoryConnectionPlan(await getTenantInfrastructureScope(tenantId))
  const connPrisma = plan.pveClient === "global" ? globalPrisma : prisma
  let conns = (await connPrisma.connection.findMany({ select: { id: true, name: true, type: true, tenantId: true } }))
    .filter((c: any) => c.type === "pve")
  if (plan.pveConnectionIds) {
    const allowed = new Set(plan.pveConnectionIds)
    conns = conns.filter((c: any) => allowed.has(c.id))
  }
  conns = filterCandidateConnections(conns, await getCurrentRbacInfraScope([PERMISSIONS.NODE_VIEW]))
  if (only?.length) {
    const want = new Set(only)
    conns = conns.filter((c: any) => want.has(c.id))
  }
  return conns as Array<{ id: string; name: string; tenantId?: string | null }>
}

/** 엔진에 넘길 연결 목록 모양 */
export const connMeta = (c: { id: string; name: string; tenantId?: string | null }): ConnMeta => ({ id: c.id, name: c.name, tenantId: c.tenantId ?? null })

/**
 * VM 배포 범위 (엔진 /moavi/deploy 의 ctx.moavi { connections, allowedNodes })
 *  노드 조회 권한은 엔진이 읽은 노드에 달려 있어 두 번 — 후보 노드를 묻고(POST /moavi/deploy/scope) RBAC 로 거른 '연결/노드' 목록
 */
export async function deployScope(user: { userId: string; tenantId: string }, connId?: string): Promise<{ connections: ConnMeta[]; allowedNodes: string[] }> {
  const connections = (await allowedConnections(user.tenantId)).filter(c => !connId || c.id === connId).map(connMeta)
  const sc = await engineJson<{ nodes?: { connId: string; node: string }[] }>("POST", "/moavi/deploy/scope", { connections })
  const allowedNodes = (await filterNodesByPermission(user.userId, sc?.nodes || [], PERMISSIONS.NODE_VIEW, user.tenantId)).map((n: any) => `${n.connId}/${n.node}`)
  return { connections, allowedNodes }
}

/**
 * 하드웨어(BMC) 감시 부분 (운영 현황 보고서, 기본 테넌트만 — BMC 등록은 provider 테넌트에만 있음)
 *  문구는 { ko, en } 그대로 넘기고 보고서 언어로 고름 — 엔진이 보고서를 만들 때(app/api/v1/moavi/reports) 넘김
 */
export async function reportHardware(type: ReportType, tenantId: string, fromMs: number, toMs: number) {
  let hardware: any = null
  if (type === "ops" && tenantId === "default") {
    try {
      const [mon, bmcs] = await Promise.all([getMonitorState(), listBmcServers()])
      if (mon.enabled && bmcs.length && mon.lastRunAt) {
        // 보고 기간 기준: 지난 기간 보고서에는 지금 상태를 넣지 않고 그 기간에 있었던 이상만 (기간에 지금이 들어 있을 때만 현재 상태도)
        const live = toMs > Date.now()
        const coveredFrom = mon.firstRunAt || Math.min(mon.lastRunAt, ...mon.events.map(e => e.at))
        hardware = {
          at: mon.lastRunAt,
          live,
          covered: coveredFrom < toMs, // 보고 기간에 감시 기록이 있는지
          coveredFrom,
          servers: bmcs.map(b => {
            const x = mon.servers[b.id]
            return {
              name: b.name,
              node: b.node || null,
              checked: !!x,
              reachable: x ? x.reachable : null,
              health: x?.health || null,
              alarms: live ? Object.values(x?.active || {}).map(a => ({ severity: a.severity, text: a.text, since: a.since, key: a.key })) : [],
              incidents: incidentsInPeriod(mon.events, b.id, fromMs, toMs),
            }
          }),
        }
      }
    } catch {}
  }
  return hardware
}
