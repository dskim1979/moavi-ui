// MOAVI 쿠버네티스 — MOAVI 가 만든 클러스터 하나 (만들기 기록)
//  GET                                                : 노드와 고를 수 있는 버전, 자동 백업 설정
//  GET ?snapshots=1                                   : 첫 관리 노드에 있는 etcd 백업
//  GET ?download=<이름>                               : 백업 파일 받기 (클러스터의 모든 비밀값이 들어 있음)
//  GET ?leaving=<노드>                                : 이 작업 노드를 빼면 생기는 일
//  POST { action: 'resume' }                          : 실패·중단한 곳부터 이어서
//       { action: 'add', nodes: [작업 노드] }          : 작업 노드 더하기
//       { action: 'remove', node, force, deleteVm }    : 작업 노드 빼기
//       { action: 'upgrade', to }                      : 쿠버네티스 버전 올리기
//       { action: 'snapshot' }                         : 지금 etcd 백업
//       { action: 'backup', plan }                     : 자동 백업 정하기 (주기·개수·S3)
//       { action: 'restore', snapshot }                : 백업 시점으로 되돌리기
//       { action: 'dismiss' }                          : 실패한 관리 작업을 그만둠 (클러스터와 기록은 그대로)
//       { action: 'lb', from, to }                     : 외부 주소 풀 (MetalLB). 처음이면 k3s 의 servicelb 를 끄고 관리 노드를 하나씩 다시 시작
//       { action: 'heal', on, minutes }                : 자동 복구 (응답 없는 작업 노드의 VM 을 다시 시작하고, 그래도 안 되면 다시 만듦). 켜려면 VM 끄기·지우기 권한도
//  DELETE                                             : 기록 지우기 (VM·클러스터는 그대로. 이 뒤로는 위의 일을 할 수 없음)
//  DELETE ?vms=1                                      : 클러스터를 통째로 지우기 — MOAVI 가 만든 표시가 있는 노드 VM 을 끄고 지운 뒤 등록·기록도 지움 (VM 끄기·지우기 권한)
//  모두 k8s.manage. 노드를 더하거나 지우면 VM 권한도
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { Readable } from "node:stream"

import { after } from "next/server"
import { z } from "zod"

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { drainPlan } from "@/lib/moavi/kube/actions"
import { addressProblem, buildFail, mayBuild } from "@/lib/moavi/kube/build/access"
import { hasBundle, listBundles, metallbBundle } from "@/lib/moavi/kube/build/bundle"
import { liveNodes, snapshotName, upgradeProblem } from "@/lib/moavi/kube/build/care"
import { backupPlan, choices, listScript, SNAPSHOT, snapshotsDir, snapshotScript, snapshotsOf } from "@/lib/moavi/kube/build/care-plan"
import { distOf } from "@/lib/moavi/kube/build/distro"
import { ANY_VERSION, MAX_NODES, nodeInput, outputs, planProblem } from "@/lib/moavi/kube/build/plan"
import { lbInput, lbProblem } from "@/lib/moavi/kube/build/lb"
import { choiceProblem, options, removeVm } from "@/lib/moavi/kube/build/pve"
import { startBuild } from "@/lib/moavi/kube/build/run"
import { openFile, runScript } from "@/lib/moavi/kube/build/ssh"
import { BuildError, clean, dismissJob, editHeal, dropBuild, getBuild, isStalled, publicBuild, sealSecret, secretOf, type Build, type Job } from "@/lib/moavi/kube/build/store"
import { releasedVersions } from "@/lib/moavi/kube/build/versions"
import { kubeList, type Kube } from "@/lib/moavi/kube/client"
import { fail, guard, ok, readOnlyDenied } from "@/lib/moavi/kube/server"
import { getCluster, removeCluster, targetOf } from "@/lib/moavi/kube/store"
import { PERMISSIONS } from "@/lib/rbac"
import { checkVmidAgainstTenantRange } from "@/lib/tenant/vmidRange"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
type Ctx = { params: Promise<{ id: string }> }

const snapshot = z.string().regex(SNAPSHOT)
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("add"), nodes: z.array(nodeInput.extend({ role: z.literal("worker") })).min(1).max(10) }),
  z.object({ action: z.literal("remove"), node: z.string().max(50), force: z.boolean(), deleteVm: z.boolean() }),
  z.object({ action: z.literal("upgrade"), to: z.string().regex(ANY_VERSION) }),
  z.object({ action: z.literal("snapshot") }),
  z.object({ action: z.literal("backup"), plan: backupPlan }),
  z.object({ action: z.literal("restore"), snapshot }),
  z.object({ action: z.literal("dismiss") }),
  lbInput.extend({ action: z.literal("lb") }),
  z.object({ action: z.literal("harden") }),
  z.object({ action: z.literal("heal"), on: z.boolean(), minutes: z.number().int().min(5).max(120) }),
])

const firstOf = (b: Build) => {
  const n = b.input.nodes.find(x => x.role === "server")!

  return { name: n.name, host: n.ip, key: secretOf(b).key, hostKey: b.nodes[n.name]?.hostKey }
}
const onFirst = async (b: Build, script: string, timeoutMs: number) => {
  const { name, ...login } = firstOf(b)
  const r = await runScript({ ...login, timeoutMs }, script).catch(e => { throw new BuildError("ssh", (e as Error).message, name) })
  if (r.code !== 0) throw new BuildError("snapshot", clean(r.err || r.out, [login.key]), name)

  return r
}
/** 등록된 클러스터. 만들기가 끝난 뒤에만 */
async function clusterOf(tenantId: string, b: Build) {
  const cluster = b.clusterId ? await getCluster(tenantId, b.clusterId) : null
  if (!cluster) throw new BuildError("unregistered")

  return { cluster, k: { id: cluster.id, target: targetOf(cluster) } as Kube }
}

export async function GET(req: Request, ctx: Ctx) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const q = new URL(req.url).searchParams
  try {
    const b = await getBuild(g.tenantId, (await ctx.params).id)
    if (!b) throw new BuildError("missing")
    if (q.get("snapshots")) return ok(snapshotsOf(outputs((await onFirst(b, listScript(distOf(b.input)), 30_000)).out, "SNAP")))
    const file = q.get("download")
    if (file) {
      if (!SNAPSHOT.test(file)) return fail("Invalid value", 400)
      const row = (status: "success" | "failure", errorMessage?: string) => audit({ action: "export", category: "kubernetes", resourceType: "kube_etcd_snapshot", resourceId: b.id, resourceName: `${b.input.name}: ${file}`, status, ...(errorMessage ? { errorMessage } : {}) })
      const { name, ...login } = firstOf(b)
      let s: Readable
      try { s = await openFile(login, `${snapshotsDir(distOf(b.input))}/${file}`) } catch (e) { await row("failure", (e as Error).message.slice(0, 300)); throw new BuildError("ssh", (e as Error).message, name) }
      await row("success")

      return new Response(Readable.toWeb(s) as ReadableStream, { headers: { "content-type": "application/octet-stream", "content-disposition": `attachment; filename="${b.input.name}-${file}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } })
    }
    const { k } = await clusterOf(g.tenantId, b)
    const leaving = q.get("leaving")
    if (leaving) {
      const n = b.input.nodes.find(x => x.name === leaving)
      if (n?.role !== "worker") throw new BuildError("notWorker", leaving)
      const [pods, pvs, live] = await Promise.all([kubeList(k, `/api/v1/pods?fieldSelector=${encodeURIComponent(`spec.nodeName=${n.name}`)}`), kubeList(k, "/api/v1/persistentvolumes"), liveNodes(k)])
      const plan = drainPlan(pods.items)
      const here = (pv: any) => (pv.spec?.nodeAffinity?.required?.nodeSelectorTerms ?? []).some((t: any) => [...(t.matchExpressions ?? []), ...(t.matchFields ?? [])].some((m: any) => m.operator === "In" && (m.values ?? []).length === 1 && m.values[0] === n.name))

      return ok({
        moves: plan.evict.length, blocked: plan.blocked.slice(0, 50), ready: !!live.find(x => x.name === n.name)?.ready, lastWorker: b.input.nodes.filter(x => x.role === "worker").length === 1,
        volumes: pvs.items.filter(here).map(pv => (pv.spec.claimRef ? `${pv.spec.claimRef.namespace}/${pv.spec.claimRef.name}` : pv.metadata.name)).slice(0, 50),
      })
    }
    const nodes = await liveNodes(k)
    const lowest = nodes.map(n => n.version).sort((x, y) => x.localeCompare(y, undefined, { numeric: true }))[0] ?? ""
    const bundles = await listBundles(g.tenantId)
    const released = b.input.offline ? [] : await releasedVersions(distOf(b.input))

    return ok({ nodes, version: lowest, versions: choices(lowest, b.input.offline ? bundles.map(x => x.version) : released ?? []), unread: released === null, offline: !!b.input.offline, backup: b.backup ?? null })
  } catch (e) {
    return buildFail(e)
  }
}

export async function POST(req: Request, ctx: Ctx) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const parsed = body.safeParse(await req.json().catch(() => null))
  if (!parsed.success) return fail("Invalid value", 400, { fields: [...new Set(parsed.error.issues.map(i => i.path.join(".")))] })
  const v = parsed.data
  try {
    const b = await getBuild(g.tenantId, (await ctx.params).id)
    if (!b) throw new BuildError("missing")
    const row = (details: object = {}, error?: string) => audit({ action: "update", category: "kubernetes", resourceType: "kube_build", resourceId: b.id, resourceName: b.input.name, details: { action: v.action, ...details }, status: error ? "failure" : "success", ...(error ? { errorMessage: error.slice(0, 500) } : {}) })
    if (v.action === "dismiss") {
      const next = await dismissJob(g.tenantId, b.id)
      await row({ job: b.job?.kind })

      return ok(publicBuild(next))
    }
    if (v.action === "heal") {
      const { cluster } = await clusterOf(g.tenantId, b)
      if (cluster.readOnly) { await row({}, "View only"); return readOnlyDenied() }
      // 켜면 MOAVI 가 사람 대신 VM 을 다시 시작하고 지움: 그 권한이 있는 사람만 켬
      const denied = v.on ? await mayBuild(b.input.connectionId, [...new Set(b.input.nodes.filter(n => n.role === "worker").map(n => n.host))], [PERMISSIONS.VM_STOP, PERMISSIONS.VM_DELETE]) : null
      if (denied) { await row({ on: v.on }, "Permission denied"); return denied }
      const next = await editHeal(g.tenantId, b.id, h => ({ ...h, on: v.on, minutes: v.minutes, ...(v.on ? {} : { restarted: {} }) }))
      await row({ on: v.on, minutes: v.minutes })

      return ok(publicBuild(next))
    }
    if (v.action === "resume" && b.status === "done") return ok(publicBuild(b))

    // ---------- 다 만든 클러스터 손보기 ----------
    if (v.action !== "resume" && v.action !== "add") {
      const { cluster, k } = await clusterOf(g.tenantId, b)
      if (cluster.readOnly) { await row({}, "View only"); return readOnlyDenied() }
      if (b.status !== "done") throw new BuildError(b.status === "running" ? "busy" : "notDone")
      if (v.action === "snapshot") {
        try { await onFirst(b, snapshotScript(snapshotName("manual"), distOf(b.input)), 50_000) } catch (e) { await row({}, (e as Error).message); throw e }
        await row()

        return ok({ ok: true })
      }
      let job: Job
      if (v.action === "remove") {
        const n = b.input.nodes.find(x => x.name === v.node)
        if (n?.role !== "worker") throw new BuildError("notWorker", v.node)
        const denied = v.deleteVm ? await mayBuild(b.input.connectionId, [n.host], [PERMISSIONS.VM_STOP, PERMISSIONS.VM_DELETE]) : null
        if (denied) { await row({ node: v.node, deleteVm: v.deleteVm }, "Permission denied"); return denied }
        job = { kind: "remove", node: v.node, force: v.force, deleteVm: v.deleteVm, done: [] }
      } else if (v.action === "upgrade") {
        const problem = upgradeProblem(await liveNodes(k), v.to)
        if (problem) throw problem
        if (b.input.offline && !(await hasBundle(g.tenantId, v.to))) throw new BuildError("bundleMissing", v.to)
        job = { kind: "upgrade", to: v.to, done: [] }
      } else if (v.action === "restore") {
        if (!snapshotsOf(outputs((await onFirst(b, listScript(distOf(b.input)), 30_000)).out, "SNAP")).some(s => s.name === v.snapshot)) throw new BuildError("noSnapshot", v.snapshot)
        job = { kind: "restore", snapshot: v.snapshot, done: [] }
      } else if (v.action === "lb") {
        const p = lbProblem(v, b.input)
        if (p) throw new BuildError(p.code, p.detail)
        // 인터넷 없는 곳: MetalLB 가 든 설치 묶음이 있어야 함
        if (b.input.offline && !(await metallbBundle(g.tenantId))) throw new BuildError("lbOffline")
        job = { kind: "lb", from: v.from, to: v.to, done: [] }
      } else if (v.action === "harden") {
        job = { kind: "harden", done: [] }
      } else job = { kind: "backup", done: [] }
      const next = await startBuild(g.tenantId, b.id, after, x => {
        if (x.status !== "done") throw new BuildError("busy")

        return { ...x, job, ...(v.action === "backup" ? { secret: sealSecret({ ...secretOf(x), plan: v.plan }) } : {}) }
      })
      await row(v.action === "backup" ? { every: v.plan.every, keep: v.plan.keep, s3: v.plan.s3?.endpoint } : Object.fromEntries(Object.entries(v).filter(([x]) => x !== "action")))

      return ok(publicBuild(next))
    }

    // ---------- 만들기 이어서 · 작업 노드 더하기 ----------
    const added = v.action === "add" ? v.nodes : []
    if (b.clusterId && (await getCluster(g.tenantId, b.clusterId))?.readOnly) { await row({}, "View only"); return readOnlyDenied() }
    const going = b.job?.kind === "remove" && b.job.deleteVm ? b.input.nodes.filter(n => n.name === (b.job as { node: string }).node) : []
    const denied = !b.job ? await mayBuild(b.input.connectionId, (added.length ? added : b.input.nodes).map(n => n.host)) : going.length ? await mayBuild(b.input.connectionId, going.map(n => n.host), [PERMISSIONS.VM_STOP, PERMISSIONS.VM_DELETE]) : null
    if (denied) { await row(added.length ? { nodes: added.map(n => `${n.name} ${n.host} ${n.vmid}`) } : b.job ? { job: b.job.kind } : {}, "Permission denied"); return denied }
    if (added.length) {
      if (b.status !== "done") throw new BuildError("notDone")
      const nodes = [...b.input.nodes, ...added]
      if (nodes.length > MAX_NODES) throw new BuildError("tooMany")
      const twice = planProblem({ ...b.input, nodes })
      if (twice) throw new BuildError(twice)
      if (b.input.offline && !(await hasBundle(g.tenantId, b.version ?? ""))) throw new BuildError("bundleMissing", b.version)
      for (const n of added) {
        const r = await checkVmidAgainstTenantRange(g.tenantId, n.vmid)
        if (!r.ok) return fail(r.error!, r.status ?? 400)
      }
      const problem = choiceProblem({ ...b.input, nodes: added }, await options(await getConnectionById(b.input.connectionId))) ?? (await addressProblem(added))
      if (problem) throw problem
    }
    const next = await startBuild(g.tenantId, b.id, after, x => {
      if (!added.length) return x
      // 그사이 다른 사람이 더했을 수 있어 잠근 채로 한 번 더 봄
      const nodes = [...x.input.nodes, ...added]
      if (x.status !== "done" || planProblem({ ...x.input, nodes })) throw new BuildError("busy")

      return { ...x, input: { ...x.input, nodes }, nodes: { ...x.nodes, ...Object.fromEntries(added.map(n => [n.name, { state: "wait" as const }])) } }
    })
    await row(added.length ? { nodes: added.map(n => `${n.name} ${n.host} ${n.vmid} ${n.ip}`) } : b.job ? { job: b.job.kind } : {})

    return ok(publicBuild(next))
  } catch (e) {
    return buildFail(e)
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  const g = await guard("k8s.manage")
  if ("denied" in g) return g.denied
  const id = (await ctx.params).id
  if (new URL(req.url).searchParams.get("vms") === "1") return dropWithVms(g.tenantId, id)
  try {
    const b = await dropBuild(g.tenantId, id)
    if (!b) throw new BuildError("missing")
    await audit({ action: "delete", category: "kubernetes", resourceType: "kube_build", resourceId: b.id, resourceName: b.input.name, status: "success" })

    return ok({ ok: true })
  } catch (e) {
    return buildFail(e)
  }
}

/** 클러스터를 통째로 지움: 작업 노드부터 VM 을 지우고(MOAVI 가 만든 표시가 없으면 멈춤), 다 지운 뒤에만 등록과 기록을 지움 */
async function dropWithVms(tenantId: string, id: string) {
  const b = await getBuild(tenantId, id)
  if (!b) return buildFail(new BuildError("missing"))
  const row = (status: "success" | "failure", details: object, errorMessage?: string) => audit({ action: "delete", category: "kubernetes", resourceType: "kube_cluster", resourceId: b.clusterId ?? b.id, resourceName: b.input.name, details: { deleteVm: true, ...details }, status, ...(errorMessage ? { errorMessage: errorMessage.slice(0, 500) } : {}) })
  if (b.status === "running" && !isStalled(b)) return buildFail(new BuildError("busy"))
  if (b.clusterId && (await getCluster(tenantId, b.clusterId))?.readOnly) { await row("failure", {}, "View only"); return readOnlyDenied() }
  const denied = await mayBuild(b.input.connectionId, b.input.nodes.map(n => n.host), [PERMISSIONS.VM_STOP, PERMISSIONS.VM_DELETE])
  if (denied) { await row("failure", {}, "Permission denied"); return denied }
  const gone: number[] = []
  try {
    const conn = await getConnectionById(b.input.connectionId)
    // 작업 노드 → 관리 노드 차례로. 하나라도 실패하면 기록을 남겨 두어 다시 할 수 있게
    for (const n of [...b.input.nodes].sort((x, y) => (x.role === y.role ? 0 : x.role === "worker" ? -1 : 1))) {
      await removeVm(conn, b.id, b.input, n).catch(e => { throw e instanceof BuildError ? e : new BuildError("vmDelete", (e as Error).message, n.name) })
      gone.push(n.vmid)
    }
    if (b.clusterId) await removeCluster(tenantId, b.clusterId)
    await dropBuild(tenantId, b.id)
    await row("success", { vms: gone })

    return ok({ ok: true, vms: gone })
  } catch (e) {
    await row("failure", { vms: gone }, (e as Error).message)

    return buildFail(e)
  }
}
