// MOAVI 하드웨어(BMC) 알림 API — GET /api/v1/moavi/hardware/alerts
//  상단 알림(종)에 보일 하드웨어 감시의 현재 이상 항목 (lib/moavi/bmc/monitor.ts 상태에서 읽음 — BMC 를 직접 묻지 않음)
//  볼 수 있는 범위: 하드웨어 상태 API 와 같음 (provider 테넌트, 연결 노드 조회 권한 / 연결 안 된 BMC 는 관리자)
//  음소거(경보 화면과 같은 지문)한 항목은 종 메뉴·알림음에서 빠지고 경보 화면에는 '음소거'로. 문구는 화면 언어(NEXT_LOCALE)
//  VM 예기치 않은 종료(lib/moavi/vmhealth)도 같은 목록에 — kind 'vm', href 는 인벤토리의 그 VM
//  로그인 잠금(국가용 1.2.2 관리자 즉시 통보)·저장 공간(7.4.1)도 — kind 'security', 보안 정책 관리 권한, 모든 판. 확인하면 종에서 빠짐(경보 화면에는 남음)
//  ack: 확인 기록(누가·언제, lib/moavi/bmc/acks.ts) — 확인해도 경보는 남고, 복구되면 자동으로 사라짐
//  POST ?action=ack|delete { ids } — 확인 / 삭제(이번 발생을 목록에서 지움, 다시 생기면 새 경보) · 종 메뉴·알림음·모니터링 > 경보 화면이 씀
//  nodeOk: 등록한 연결 노드가 클러스터에 실제로 있는 것을 확인했는지 (아니면 화면이 노드 대신 설정 > 하드웨어(BMC) 로 이동) — 클러스터별 5분 캐시
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hardware/alerts/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { prisma } from "@/lib/db/prisma"
import { checkPermission, filterNodesByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { generateFingerprint } from "@/lib/alerts/fingerprint"
import { BMC_TENANT } from "@/lib/moavi/bmc/store"
import { moaviBmcDashboardAlerts } from "@/lib/moavi/bmc/monitor"
import { moaviVmHealthAlerts } from "@/lib/moavi/vmhealth/monitor"
import { kubeOutageAlerts } from "@/lib/moavi/kube/outage"
import { requestIsEnglish } from "@/lib/moavi/i18n"
import { pveFetch } from "@/lib/proxmox/client"
import { getConnectionById } from "@/lib/connections/getConnection"
import { ackBmcAlerts, getBmcAcks, validAck } from "@/lib/moavi/bmc/acks"
import { audit } from "@/lib/audit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const NODES_TTL = 5 * 60_000
const g = globalThis as any
const nodesCache: Map<string, { at: number; names: Set<string> | null }> = g.__moaviBmcNodeNames || (g.__moaviBmcNodeNames = new Map())

/** 클러스터의 노드 이름 (읽지 못하면 null — 확인하지 않음) */
async function nodeNames(connId: string): Promise<Set<string> | null> {
  const hit = nodesCache.get(connId)
  if (hit && Date.now() - hit.at < NODES_TTL) return hit.names
  let names: Set<string> | null = null
  try {
    const conn = await getConnectionById(connId, BMC_TENANT)
    const list = await pveFetch<any[]>(conn, "/nodes")
    names = new Set((Array.isArray(list) ? list : []).map(n => String(n?.node || "")).filter(Boolean))
  } catch {}
  nodesCache.set(connId, { at: Date.now(), names })
  return names
}

/** 이 사용자에게 보이는 BMC 경보 (종 메뉴와 같은 범위, 음소거 포함 — silencedUntil 로 표시) — 로그인 안 됨이면 null */
async function visibleAlerts(req: Request) {
  const en = requestIsEnglish(req)
  const denied = await checkPermission(PERMISSIONS.NODE_VIEW)
  if (denied) return { list: [] as any[], user: null }
  const session = await getServerSession(authOptions)
  if (!session?.user?.id) return null
  const tenantId = await getCurrentTenantId()
  if (tenantId !== BMC_TENANT) return { list: [] as any[], user: session.user }
  // 로그인 잠금 — 보안기능이라 판과 상관없이 보안 정책 관리자에게
  let security: any[] = []
  if (!(await checkPermission(PERMISSIONS.ADMIN_COMPLIANCE))) {
    security = await (await import("@/lib/moavi/auth/national")).securityLockAlerts(en).catch(() => [])
    // 저장 공간 경고·감사기록 저장 실패 (국가용 7.4.1·7.5.1, lib/moavi/audit/storage)
    security = security.concat((await import("@/lib/moavi/audit/storage")).storageAlerts(en))
    // 신뢰할 수 없는 서버 인증서(연결 거부)·자동 고정 확인 필요 (국가용 ③, lib/moavi/peertls)
    security = security.concat(await (await import("@/lib/moavi/peertls/trust")).tlsTrustAlerts(en).catch(() => []))
  }
  const withIds = (list: any[]) => list.map(a => ({ ...a, id: `bmc-${a.bmcId}-${a.metric}`, fingerprint: `moavi-sec-${a.metric}`, silenced: false, silencedUntil: null }))
  // 하드웨어·VM 상태 화면은 모든 판 무료, 알림 종으로 알려 주는 것은 스탠다드부터 (MOAVI 라이선스 기능 alerts)
  if (!(await (await import("@/lib/auth/requireEnterprise")).hasServerFeature("alerts").catch(() => false))) return { list: withIds(security), user: session.user }

  // 하드웨어(BMC) 경보 + VM 예기치 않은 종료 경보 (lib/moavi/vmhealth — 같은 길로 종 메뉴·알림음·경보 화면에)
  let alerts: any[] = [...await moaviBmcDashboardAlerts(en, true), ...await moaviVmHealthAlerts(en).catch(() => []), ...await kubeOutageAlerts(en).catch(() => [])]
  const isAdmin = !(await checkPermission(PERMISSIONS.ADMIN_SETTINGS))
  const linked = alerts.filter(a => a.entityType === "node" && a.connId)
  const allowed = new Set(
    (await filterNodesByPermission(session.user.id, linked.map(a => ({ connId: a.connId!, node: a.entityId })), PERMISSIONS.NODE_VIEW, tenantId))
      .map((n: any) => `${n.connId}/${n.node}`),
  )
  alerts = alerts.filter(a => (a.entityType === "node" && a.connId ? allowed.has(`${a.connId}/${a.entityId}`) : isAdmin))
  // 음소거: 경보 화면의 음소거(같은 지문, /api/v1/alerts/silence) — 끝나는 시각까지
  const silences = new Map<string, Date | null>()
  try {
    const rows = await (prisma as any).alertSilence.findMany({
      where: { OR: [{ silencedUntil: null }, { silencedUntil: { gt: new Date() } }] }, select: { fingerprint: true, silencedUntil: true },
    })
    for (const r of rows) silences.set(r.fingerprint, r.silencedUntil)
  } catch {}
  return {
    list: alerts.map(a => {
      const fingerprint = generateFingerprint({ source: a.source || "", severity: a.severity, entityType: a.entityType, entityId: a.entityId, metric: a.metric })
      return { ...a, id: `bmc-${a.bmcId}-${a.metric}`, fingerprint, silenced: silences.has(fingerprint), silencedUntil: silences.get(fingerprint) ?? null }
    }).concat(withIds(security)),
    user: session.user,
  }
}

//  ?view=page — 모니터링 > 경보 화면: 음소거한 것도 (상태 '음소거'), 삭제한 것은 빼고
//  기본(종 메뉴·알림음): 음소거·삭제한 것은 빼고
export async function GET(req: Request) {
  try {
    const page = new URL(req.url).searchParams.get("view") === "page"
    const v = await visibleAlerts(req)
    if (!v) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const acks = await getBmcAcks()
    const alerts = v.list
      .map(a => ({ ...a, ack: validAck(acks, a.id, a.time) }))
      .filter(a => !a.ack?.deletedAt && (page || !a.silenced))
      .filter(a => page || !(a.sourceType === "security" && a.ack))   // 로그인 잠금은 확인하면 종에서 빠짐

    const known = new Map<string, Set<string> | null>()
    for (const c of new Set(alerts.filter(a => a.entityType === "node" && a.connId).map(a => a.connId!))) known.set(c, await nodeNames(c))
    const data = alerts
      .sort((a, b) => (a.severity === b.severity ? b.time.localeCompare(a.time) : a.severity === "crit" ? -1 : 1))
      .map(a => ({
        id: a.id,
        severity: a.severity,
        message: a.message,
        server: a.source,
        node: a.entityType === "node" ? a.entityId : null,
        connId: a.connId || null,
        // 노드가 있는 것을 확인했을 때만 노드 화면으로 (연결 ID 가 바뀌었거나 목록을 못 읽으면 설정 > 하드웨어(BMC))
        nodeOk: a.entityType === "node" && !!a.connId && !!known.get(a.connId)?.has(a.entityId),
        since: a.time,
        ack: a.ack ? { by: a.ack.by, at: a.ack.at } : null,
        kind: a.sourceType === "vm" ? "vm" : a.sourceType === "disk" ? "disk" : a.sourceType === "security" ? "security" : "bmc", // disk = 노드 디스크 수명·SMART (lib/moavi/disks)
        href: a.vm ? `/infrastructure/inventory?vmid=${a.vm.vmid}&connId=${a.vm.connId}&node=${encodeURIComponent(a.vm.node)}&type=${a.vm.type}`
          // 보안 알림: 서버 인증서·잠금은 '접속 · 인증서' 의 그 탭, 나머지는 보안 정책
          : a.sourceType === "security" ? (/인증서|certificate/i.test(a.message) ? "/settings?tab=access-control&sub=certs" : /로그인 잠금|Sign-in locked/.test(a.message) ? "/settings?tab=access-control&sub=locks" : "/settings?tab=security-policy") : undefined,
        ...(page ? { fingerprint: a.fingerprint, silenced: a.silenced, silencedUntil: a.silencedUntil ? new Date(a.silencedUntil).toISOString() : null } : {}),
      }))
    return NextResponse.json({ data })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

//  POST ?action=ack | delete { ids } — 보이는 경보만, 감사 로그
async function handlePost(req: Request) {
  try {
    const action = new URL(req.url).searchParams.get("action")
    if (action !== "ack" && action !== "delete") return NextResponse.json({ error: "Unknown action" }, { status: 400 })
    if (action === "delete") {
      const denied = await checkPermission(PERMISSIONS.ALERTS_MANAGE)
      if (denied) return denied
    }
    const v = await visibleAlerts(req)
    if (!v) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    const body = await req.json().catch(() => ({}))
    const ids = (Array.isArray(body?.ids) ? body.ids : []).map((x: any) => String(x))
    const visible = new Set(v.list.map(a => a.id))
    const want = ids.filter((id: string) => visible.has(id))   // 볼 수 있는 경보만
    const by = String((v.user as any)?.email || (v.user as any)?.name || (v.user as any)?.id || "unknown")
    const done = await ackBmcAlerts(v.list.map(a => ({ id: a.id, since: a.time })), want, by, action)
    for (const id of done) {
      const a = v.list.find(x => x.id === id)
      await audit({
        action: action === "delete" ? "delete" : "update", category: "system", resourceType: "moavi_bmc_alert", resourceId: id, resourceName: a?.source,
        details: { decision: action === "delete" ? "deleted" : "acknowledged", message: String(a?.message || "").slice(0, 200), severity: a?.severity, since: a?.time },
      }).catch(() => {})
    }
    return NextResponse.json({ ok: true, count: done.length })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || String(e) }, { status: 500 })
  }
}

export const POST = withAudit({ category: "alerts", resourceType: "moavi_hardware_alert" }, handlePost)
