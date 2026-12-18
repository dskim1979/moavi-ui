// MOAVI 쿠버네티스 자동 복구 — MOAVI 가 만든 클러스터의 작업 노드가 계속 응답하지 않으면
//  1 정해 둔 시간(분)이 지나면 VM 을 다시 시작 (꺼져 있으면 켬)
//  2 다시 그만큼 지나도 그대로면 VM 을 지우고 같은 이름·주소·VM 번호로 다시 만듦 (노드 더하기와 같은 길)
//  지키는 것
//   - 관리 노드는 손대지 않음 (etcd 구성원)
//   - 작업 노드의 40% 넘게(최소 1대 넘게) 한꺼번에 응답하지 않으면 네트워크나 서버 문제로 보고 기다림
//   - 쿠버네티스 API 에 닿지 않으면 아무것도 하지 않음 (판단할 근거가 없음)
//   - 클러스터마다 한 번에 하나, 다른 관리 작업이 돌 때는 기다림
//   - VM 설명에 이 클러스터의 표시가 있는 것만 다시 시작함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { prisma } from "@/lib/db/prisma"
import { pveFetch } from "@/lib/proxmox/client"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import type { Kube } from "../client"
import { getCluster, targetOf } from "../store"
import { liveNodes, type LiveNode } from "./care"
import { ownMark } from "./pve"
import { startBuild } from "./run"
import { editHeal, listBuilds, type Build, type Heal } from "./store"

const MIN = 60_000
/** 노드마다 응답이 없어진 때. MOAVI 가 다시 시작하면 처음부터 셈 (서두르지 않는 쪽) */
const since = new Map<string, number>()

export type HealStep = { did: "restart" | "replace"; node: string } | { did: "hold"; why: string } | null

/** 이번에 할 일. 시간과 상태만 보고 정함 (시험하기 쉽게) */
export function nextHeal(b: Pick<Build, "input">, heal: Heal, live: LiveNode[], sick: Map<string, number>, now: number): HealStep {
  const workers = b.input.nodes.filter(n => n.role === "worker")
  const down = workers.filter(w => !live.find(x => x.name === w.name)?.ready)
  if (!down.length) return null
  if (down.length > Math.max(1, Math.floor(workers.length * 0.4))) return { did: "hold", why: `${down.length}/${workers.length}` }
  const wait = heal.minutes * MIN
  for (const n of down) {
    const from = sick.get(n.name)
    if (from === undefined || now - from < wait) continue
    const restarted = heal.restarted?.[n.name]
    // 이번에 응답이 없어진 뒤로 다시 시작한 적이 없으면 다시 시작부터
    if (!restarted || restarted < from) return { did: "restart", node: n.name }
    if (now - restarted >= wait) return { did: "replace", node: n.name }
  }

  return null
}

async function restartVm(b: Build, node: string): Promise<string> {
  const n = b.input.nodes.find(x => x.name === node)!
  const conn = await getConnectionById(b.input.connectionId)
  const vm = ((await pveFetch<any[]>(conn, "/cluster/resources?type=vm")) ?? []).find(g => Number(g.vmid) === n.vmid)
  if (!vm) return "missing"
  const path = `/nodes/${encodeURIComponent(String(vm.node))}/qemu/${n.vmid}`
  const cfg = await pveFetch<any>(conn, `${path}/config`)
  if (!String(cfg?.description ?? "").includes(ownMark(b.id))) return "notOurs"
  await pveFetch(conn, `${path}/status/${vm.status === "running" ? "reset" : "start"}`, { method: "POST" })

  return vm.status === "running" ? "reset" : "start"
}

export async function healCluster(tenantId: string, b: Build, now = Date.now()): Promise<HealStep> {
  if (!b.heal?.on || b.status !== "done" || !b.clusterId || b.input.purpose) return null
  const cluster = await getCluster(tenantId, b.clusterId)
  if (!cluster || cluster.readOnly) return null
  const k: Kube = { id: cluster.id, target: targetOf(cluster) }
  const live = await liveNodes(k).catch(() => null)
  if (!live) return null
  const sick = new Map<string, number>()
  for (const n of b.input.nodes) {
    const key = `${b.id}/${n.name}`
    if (live.find(x => x.name === n.name)?.ready) since.delete(key)
    else { if (!since.has(key)) since.set(key, now); sick.set(n.name, since.get(key)!) }
  }
  const s = nextHeal(b, b.heal, live, sick, now)
  if (!s) return null
  const at = new Date(now).toISOString()
  if (s.did === "hold") {
    if (b.heal.last?.did !== "hold") await editHeal(tenantId, b.id, h => h && { ...h, last: { at, node: "", did: "hold", why: s.why } })
    return s
  }
  const row = (status: "success" | "failure", details: object, errorMessage?: string) => audit({ action: "update", category: "kubernetes", resourceType: "kube_heal", resourceId: cluster.id, resourceName: b.input.name, details: { node: s.node, did: s.did, ...details }, status, ...(errorMessage ? { errorMessage } : {}) })
  if (s.did === "restart") {
    try {
      const how = await restartVm(b, s.node)
      await editHeal(tenantId, b.id, h => h && { ...h, restarted: { ...h.restarted, [s.node]: now }, last: { at, node: s.node, did: "restart", why: how } })
      await row(how === "notOurs" || how === "missing" ? "failure" : "success", { how })
    } catch (e) { await row("failure", {}, (e as Error).message.slice(0, 300)) }

    return s
  }
  try {
    await startBuild(tenantId, b.id, fn => { void fn() }, x => {
      if (x.status !== "done") throw new Error("busy")

      return { ...x, job: { kind: "replace", node: s.node, done: [] } }
    })
    since.delete(`${b.id}/${s.node}`)
    await editHeal(tenantId, b.id, h => { if (!h) return h; const { [s.node]: _r, ...rest } = h.restarted ?? {}; return { ...h, restarted: rest, last: { at, node: s.node, did: "replace" } } })
    await row("success", {})
  } catch (e) { await row("failure", {}, (e as Error).message.slice(0, 300)) }

  return s
}

/** 1분마다 (서버 장애 감시와 함께) */
export async function checkHeal(): Promise<void> {
  const rows = await prisma.setting.findMany({ where: { key: "moavi_kube_builds" }, select: { tenantId: true } })
  for (const { tenantId } of rows) await runWithBackgroundTenant(tenantId, async () => {
    for (const b of await listBuilds(tenantId)) if (b.heal?.on) await healCluster(tenantId, b).catch(e => console.error("[moavi-kube] heal failed:", String((e as Error)?.message || e).slice(0, 300)))
  })
}
