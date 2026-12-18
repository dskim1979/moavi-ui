// MOAVI 쿠버네티스 — 물리 서버나 노드 VM 이 멈추면, 어느 클러스터의 어떤 앱이 영향을 받는지 바로 알림
//  서버·VM 의 상태는 VM 감시(lib/moavi/vmhealth)가 1분마다 읽어 둔 것을 씀: Proxmox 를 더 부르지 않음
//  멀쩡할 때 읽어 둔 배치(노드 → VM, 앱 → 노드)로 계산하므로 클러스터 API 가 함께 멈춰도 말할 수 있음
//  두 번 이어서(약 2분) 멈춰 있을 때만 알리고, 돌아오면 한 번 더 알림. 관리자가 끈 VM 과 점검 중인 VM 은 알리지 않음
//  알리는 곳: 종 메뉴·경보 화면, 메일, (켠 클러스터만) 쿠버네티스 이벤트 → 아코디언의 이벤트 화면에도 보임
//  기록: settings 'moavi_kube_outages' (테넌트마다)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { hasServerFeature } from "@/lib/auth/requireEnterprise"
import { prisma } from "@/lib/db/prisma"
import { MOAVI_KUBERNETES_FEATURE } from "@/lib/moavi/edition"
import { getVmHealthCfg, quietVm, readVmHealth, vmKey, type VmHealth } from "@/lib/moavi/vmhealth/monitor"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import { kube, kubeList, type Kube } from "./client"
import { appUse, type AppUse } from "./model"
import { lossOf, matchNodes, type Affected, type NodePlace } from "./placement"
import { findVms } from "./server"
import { listClusters, targetOf, type KubeCluster } from "./store"

const KEY = "moavi_kube_outages"
const MIN = 60_000
const KEEP = 50
const LIST = 100

export interface Outage { clusterId: string; cluster: string; at: string; end?: string; hosts: string[]; nodes: string[]; manage: "ok" | "lost" | "unknown"; stopped: Affected[]; reduced: Affected[]; place?: { connId: string; host: string } }
interface Kept { open: Record<string, Outage>; past: Outage[] }

/** 멈춘 노드와 그 물리 서버. VM 이 다른 서버로 옮겨 다시 켜졌으면 멈춘 것이 아님 */
export function downNodes(places: NodePlace[], health: { vms: Record<string, Pick<VmHealth, "state" | "node">>; nodes: Record<string, { status: string }> }, quiet: (key: string) => boolean = () => false) {
  const out: { node: string; connId: string; host: string; hostDown: boolean }[] = []
  for (const p of places) {
    if (!p.vm) continue
    const key = vmKey(p.vm.connectionId, p.vm.vmid)
    const vm = health.vms[key]
    const host = vm?.node ?? p.vm.host
    const hostDown = health.nodes[`${p.vm.connectionId}:${host}`]?.status === "offline"
    if (!quiet(key) && (hostDown || vm?.state === "unexpected-stop")) out.push({ node: p.node, connId: p.vm.connectionId, host, hostDown })
  }

  return out
}

export function outageOf(c: Pick<KubeCluster, "id" | "name">, places: NodePlace[], apps: AppUse[], down: ReturnType<typeof downNodes>, now = new Date()): Outage {
  const i = lossOf(places, apps, new Set(down.map(d => d.node)))

  return { clusterId: c.id, cluster: c.name, at: now.toISOString(), hosts: [...new Set(down.filter(d => d.hostDown).map(d => d.host))].sort(), nodes: down.map(d => d.node).sort(), manage: i.manage, stopped: i.stopped.slice(0, LIST), reduced: i.reduced.slice(0, LIST), place: { connId: down[0].connId, host: down[0].host } }
}

const names = (a: Affected[], n = 10) => a.slice(0, n).map(x => `${x.namespace}/${x.name}`).join(", ") + (a.length > n ? ` 외 ${a.length - n}개` : "")
/** 메일과 이벤트에 쓰는 한 문단 */
export function outageText(o: Outage): string {
  const what = o.hosts.length ? `물리 서버 ${o.hosts.join(", ")} 응답 없음` : "노드 VM 이 예기치 않게 꺼짐"
  if (o.end) return `[MOAVI] ${what}: 복구됨. 노드 ${o.nodes.join(", ")}`

  return [`[MOAVI] ${what}. 노드 ${o.nodes.join(", ")}`, o.stopped.length ? `멈춘 앱 ${o.stopped.length}개: ${names(o.stopped)}` : "멈춘 앱 없음", ...(o.reduced.length ? [`일부만 남은 앱 ${o.reduced.length}개: ${names(o.reduced)}`] : []), ...(o.manage === "lost" ? ["관리 노드가 과반수에 모자라 배포와 자동 복구가 멈춤"] : [])].join(". ")
}

const read = async (tenantId: string, db: Pick<typeof prisma, "setting"> = prisma): Promise<Kept> => {
  const v = (await db.setting.findUnique({ where: { key_tenantId: { key: KEY, tenantId } } }))?.value as Partial<Kept> | null | undefined

  return { open: v?.open ?? {}, past: Array.isArray(v?.past) ? v.past : [] }
}
/** 바꿀 것이 없으면 null. MOAVI 가 여러 대여도 실제로 바꾼 쪽만 알리게 잠그고 고침 */
async function change(tenantId: string, fn: (k: Kept) => Kept | null): Promise<boolean> {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${KEY + tenantId}))`
    const next = fn(await read(tenantId, tx as any))
    if (!next) return false
    const value = next as any
    await tx.setting.upsert({ where: { key_tenantId: { key: KEY, tenantId } }, create: { key: KEY, tenantId, value }, update: { value } })

    return true
  })
}
export async function outagesOf(tenantId: string, clusterId: string): Promise<{ open: Outage | null; past: Outage[] }> {
  const k = await read(tenantId)

  return { open: k.open[clusterId] ?? null, past: k.past.filter(o => o.clusterId === clusterId).slice(0, 10) }
}

async function mail(o: Outage) {
  const { getMonitorConfig, mailSettingsFor } = await import("@/lib/moavi/bmc/monitor")
  const { sendMail } = await import("@/lib/moavi/mail/smtp")
  const m = await mailSettingsFor(await getMonitorConfig())
  if (!m.available || !m.enabled || !m.smtp || !m.recipients.length || !(await hasServerFeature("alerts"))) return
  const esc = (s: string) => s.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)
  const when = new Date(o.end ?? o.at).toLocaleString("ko-KR", { timeZone: "Asia/Seoul" })
  const rows = (title: string, list: Affected[]) => (list.length ? `\n\n${title}\n${list.map(a => `- ${a.namespace}/${a.name} (${a.left}/${a.total}개 남음)`).join("\n")}` : "")
  const text = `${outageText(o)}\n\n클러스터: ${o.cluster}\n시각: ${when}${o.end ? "" : rows("멈춘 앱", o.stopped) + rows("일부만 남은 앱", o.reduced)}`
  await sendMail(m.smtp, m.recipients, `[MOAVI] 쿠버네티스 ${o.cluster}: ${o.end ? "복구됨" : o.stopped.length ? `앱 ${o.stopped.length}개 멈춤` : "노드 멈춤"}`, `<p>${esc(text).replace(/\n/g, "<br>")}</p>`, text)
}
/** 노드마다 이벤트 하나. 쿠버네티스가 보통 1시간 뒤에 지움 */
async function event(k: Kube, o: Outage) {
  const at = o.end ?? o.at
  for (const node of o.nodes.slice(0, 10)) await kube(k, "/api/v1/namespaces/default/events", { method: "POST", timeoutMs: 8000, body: {
    apiVersion: "v1", kind: "Event", metadata: { generateName: "moavi-", namespace: "default" }, involvedObject: { apiVersion: "v1", kind: "Node", name: node, uid: node }, type: o.end ? "Normal" : "Warning", reason: o.end ? "MoaviServerRecovered" : "MoaviServerDown",
    message: outageText(o).slice(0, 1000), source: { component: "moavi" }, firstTimestamp: at, lastTimestamp: at, count: 1, reportingComponent: "moavi.io/outage", reportingInstance: "moavi",
  } })
}
async function tell(c: KubeCluster, o: Outage) {
  const say = (how: string) => (e: unknown) => console.error(`[moavi-kube] outage ${how} failed:`, String((e as Error)?.message || e).slice(0, 200))
  if (c.notify?.mail ?? true) await mail(o).catch(say("mail"))
  if (c.notify?.event) await event({ id: c.id, target: targetOf(c) }, o).catch(say("event"))
}

interface Seen { at: number; places: NodePlace[]; apps: AppUse[] }
const seen = new Map<string, Seen>()
/** 몇 번째 이어서 멈춰 있는지 (음수: 돌아온 뒤 몇 번째인지) */
const streak = new Map<string, number>()

async function look(c: KubeCluster): Promise<Seen | null> {
  const had = seen.get(c.id)
  if (had && Date.now() - had.at < 5 * MIN) return had
  try {
    const k: Kube = { id: c.id, target: targetOf(c) }
    const [nodes, pods] = await Promise.all([kubeList(k, "/api/v1/nodes", 1000, { timeoutMs: 10_000 }), kubeList(k, "/api/v1/pods", 20_000, { timeoutMs: 20_000 })])
    const now: Seen = { at: Date.now(), places: matchNodes(nodes.items, pods.items, (await findVms(c, nodes.items)).vms), apps: appUse(pods.items) }
    // 멈춘 뒤에 읽은 것으로 덮으면 '원래 있던 앱'을 잃음: 노드가 모두 정상일 때만 바꿈
    if (!had || now.places.every(p => p.ready)) seen.set(c.id, now)

    return seen.get(c.id)!
  } catch { return had ?? null }
}

export async function checkOutages(): Promise<void> {
  if (!(await hasServerFeature(MOAVI_KUBERNETES_FEATURE).catch(() => false))) return
  const [h, cfg] = await Promise.all([readVmHealth(), getVmHealthCfg()])
  // 감시가 멈춰 있으면 옛 상태로 판단하지 않음
  if (!h.lastRunAt || Date.now() - h.lastRunAt > 5 * MIN) return
  const rows = await prisma.setting.findMany({ where: { key: "moavi_kube_clusters" }, select: { tenantId: true } })
  for (const { tenantId } of rows) await runWithBackgroundTenant(tenantId, async () => {
    const [clusters, kept] = [await listClusters(tenantId), await read(tenantId)]
    for (const c of clusters) {
      const s = await look(c)
      if (!s) continue
      const down = downNodes(s.places, { vms: h.vms, nodes: h.nodes ?? {} }, key => quietVm(cfg, key, Date.now()))
      const open = kept.open[c.id]
      const n = down.length ? Math.max(0, streak.get(c.id) ?? 0) + 1 : Math.min(0, streak.get(c.id) ?? 0) - 1
      streak.set(c.id, n)
      if (n >= 2 && down.some(d => !open?.nodes.includes(d.node))) {
        const o = outageOf(c, s.places, s.apps, down)
        const won = await change(tenantId, k => (k.open[c.id] && down.every(d => k.open[c.id].nodes.includes(d.node)) ? null : { ...k, open: { ...k.open, [c.id]: { ...o, at: k.open[c.id]?.at ?? o.at } } }))
        if (won) await tell(c, o)
      } else if (open && n <= -2) {
        const end = { ...open, end: new Date().toISOString() }
        const won = await change(tenantId, k => { if (!k.open[c.id]) return null; const { [c.id]: _gone, ...rest } = k.open; return { open: rest, past: [end, ...k.past].slice(0, KEEP) } })
        if (won) await tell(c, end)
      }
    }
    // 등록을 지운 클러스터의 것은 치움
    if (Object.keys(kept.open).some(id => !clusters.some(c => c.id === id))) await change(tenantId, k => ({ ...k, open: Object.fromEntries(Object.entries(k.open).filter(([id]) => clusters.some(c => c.id === id))) }))
  })
}

export function startKubeOutageWatch() {
  const g = globalThis as any
  if (g.__moaviKubeOutage) return
  let busy = false
  g.__moaviKubeOutage = setInterval(async () => {
    if (busy) return
    busy = true
    try { await checkOutages() } catch (e) { console.error("[moavi-kube] outage watch failed:", String((e as Error)?.message || e).slice(0, 300)) }
    // 자동 복구도 같은 주기로 (켜 둔 클러스터만)
    try { if (await hasServerFeature(MOAVI_KUBERNETES_FEATURE).catch(() => false)) await (await import("./build/heal")).checkHeal() } catch (e) { console.error("[moavi-kube] heal watch failed:", String((e as Error)?.message || e).slice(0, 300)) } finally { busy = false }
  }, MIN)
  g.__moaviKubeOutage.unref?.()
}

/** 종 메뉴·경보 화면용 (하드웨어 경보와 같은 모양) */
export async function kubeOutageAlerts(en: boolean) {
  return Object.values((await read("default")).open).map(o => ({
    severity: o.stopped.length || o.manage === "lost" ? "crit" : "warn",
    message: en ? `[Kubernetes] ${o.cluster}: ${o.hosts.length ? `server ${o.hosts.join(", ")} down` : `node ${o.nodes.join(", ")} down`}, ${o.stopped.length} app(s) stopped, ${o.reduced.length} reduced` : `[쿠버네티스] ${o.cluster}: ${outageText(o).replace("[MOAVI] ", "")}`.slice(0, 400),
    source: o.cluster, sourceType: "kubernetes", entityType: "node", entityId: o.place?.host ?? "", entityName: o.place?.host ?? "", connId: o.place?.connId, metric: "kube:outage", time: o.at, bmcId: `kube-${o.clusterId}`,
  }))
}
