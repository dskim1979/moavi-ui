// MOAVI 쿠버네티스 관리 — 다 만든 클러스터를 손봄: 작업 노드 빼기·바꾸기, 버전 올리기, 자동 백업 정하기, 백업 시점으로 되돌리기
//  만들기와 같은 기록·잠금을 씀. 끝난 부분(done)을 적어 두므로 끊기면 이어서 할 수 있음
//  노드는 하나씩: 앞의 노드가 정상으로 돌아온 것을 보고 다음으로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"

import { drain } from "../actions"
import { kube, KubeError, type Kube } from "../client"
import { getCluster, rememberChart, targetOf } from "../store"
import { bundledMetallbChart, metallbBundle, sendBundle, sendMetallbImages } from "./bundle"
import { agentScript, backupScript, leaveScript, publicPlan, rejoinScript, restoreScript, s3Script, snapshotScript, stepTo, stopScript } from "./care-plan"
import { distOf } from "./distro"
import { DROP, outputs, upgradeScript, type PlanNode } from "./plan"
import { encDone, encEnableScript, encRotateScript, encState, encStatusScript, hardenScript, restartScript, workerHardenScript } from "./harden"
import { LB_CHART, LB_NS, LB_OFF_SCRIPT, LB_OFFLINE_VALUES, LB_RELEASE, lbAddresses, lbImportScript, lbObjects, pingScript } from "./lb"
import { removeVm } from "./pve"
import { runScript, SshError, type SshResult } from "./ssh"
import { BuildError, clean, saveBuild, sealSecret, secretOf, type Build } from "./store"

const MIN = 60_000
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
export const snapshotName = (why: string) => `moavi-${why}`.replace(/[^A-Za-z0-9.-]/g, "-").slice(0, 80)

export interface LiveNode { name: string; ready: boolean; version: string }
export const liveNodes = async (k: Kube): Promise<LiveNode[]> => ((await kube<any>(k, "/api/v1/nodes?limit=500")).items ?? []).map((n: any) => ({ name: n.metadata.name, ready: (n.status?.conditions ?? []).some((c: any) => c.type === "Ready" && c.status === "True"), version: String(n.status?.nodeInfo?.kubeletVersion ?? "") }))

/** 아직 이 노드에 붙어 있는 디스크: 떼기 전에 VM 을 지우면 다른 노드에서 한참 쓸 수 없음 */
const attachedTo = async (k: Kube, node: string): Promise<string[]> => ((await kube<any>(k, "/apis/storage.k8s.io/v1/volumeattachments?limit=500")).items ?? []).filter((a: any) => a.spec?.nodeName === node).map((a: any) => String(a.spec.source?.persistentVolumeName ?? a.metadata.name))

/** 올려도 되는지. 문제가 없으면 null */
export function upgradeProblem(nodes: LiveNode[], to: string): BuildError | null {
  const down = nodes.find(n => !n.ready)
  if (down) return new BuildError("notAllReady", down.name, down.name)
  for (const n of nodes) {
    const s = stepTo(n.version, to)
    if (s !== "same" && s !== "up") return new BuildError(s === "older" ? "versionOlder" : s === "skips" ? "versionSkips" : "versionUnknown", `${n.version} → ${to}`, n.name)
  }

  return null
}

export async function runCare(tenantId: string, id: string, runId: string): Promise<void> {
  let b: Build
  const touch = (edit: (b: Build) => Build = x => x) => saveBuild(tenantId, id, runId, edit)
  try { b = await touch() } catch { return }
  const job = b.job!
  const { input: v } = b
  const d = distOf(v)
  const secret = secretOf(b)
  const secrets = [secret.key, secret.tokens.server, secret.tokens.agent, secret.mirror?.password ?? "", secret.plan?.s3?.secretKey ?? "", secret.plan?.s3?.accessKey ?? ""]
  const servers = v.nodes.filter(n => n.role === "server")
  const first = servers[0]
  const started = Date.now()
  let takenOver = false
  /** 바꾸기: VM 을 지운 뒤 같은 실행으로 노드 만들기를 이어 감 */
  let rebuild = false
  const beat = setInterval(() => { touch().catch(e => { if (e instanceof BuildError) takenOver = true }) }, 20_000)
  const note = async (text: string, node?: string, edit: (b: Build) => Build = x => x) => {
    if (takenOver) throw new BuildError("takenOver")
    b = await touch(x => edit({ ...x, log: [...x.log, { at: new Date().toISOString(), step: x.step, ...(node ? { node } : {}), text }] }))
  }
  const did = (mark: string) => b.job!.done.includes(mark)
  /** 한 부분. 끝낸 것은 다시 하지 않음 */
  const part = async (mark: string, fn: () => Promise<unknown>) => {
    if (did(mark)) return
    if (takenOver) throw new BuildError("takenOver")
    await fn()
    await note(mark, undefined, x => ({ ...x, job: { ...x.job!, done: [...x.job!.done, mark] } }))
  }
  const ssh = async (n: PlanNode, script: string, timeoutMs: number, code: string): Promise<SshResult> => {
    let r: SshResult
    try { r = await runScript({ host: n.ip, key: secret.key, hostKey: b.nodes[n.name]?.hostKey, timeoutMs }, script) } catch (e) {
      throw new BuildError(e instanceof SshError && e.code === "hostKey" ? "hostKey" : e instanceof SshError && e.code === "connect" ? "ssh" : code, (e as Error).message, n.name)
    }
    if (r.code !== 0) throw new BuildError(code, r.err || r.out, n.name)

    return r
  }

  try {
    const cluster = b.clusterId ? await getCluster(tenantId, b.clusterId) : null
    if (!cluster) throw new BuildError("unregistered")
    if (cluster.readOnly) throw new BuildError("readOnly")
    const k: Kube = { id: cluster.id, target: targetOf(cluster) }

    const lease = (name: string) => kube<any>(k, `/apis/coordination.k8s.io/v1/namespaces/kube-node-lease/leases/${name}`, { timeoutMs: 8000 }).then(l => String(l?.spec?.renewTime ?? ""), () => "")
    /** 다시 시작한 뒤 노드가 새로 소식을 보내고 정상이 될 때까지. 시계가 다를 수 있어 소식의 시각이 바뀌는 것만 봄 */
    const back = async (n: PlanNode, want?: string) => {
      let seen = ""
      for (const until = Date.now() + 10 * MIN; ;) {
        const now = await lease(n.name)
        const fresh = !!now && !!seen && now !== seen
        seen ||= now
        if (fresh) {
          const live = (await liveNodes(k).catch(() => [])).find(x => x.name === n.name)
          if (live?.ready && (!want || live.version === want)) return
        }
        if (takenOver) throw new BuildError("takenOver")
        if (Date.now() > until) throw new BuildError("notReady", n.name, n.name)
        await sleep(6000)
      }
    }
    const api = async () => {
      for (const until = Date.now() + 5 * MIN; ;) {
        try { await kube(k, "/api/v1/namespaces?limit=1", { timeoutMs: 8000 }); return } catch (e) {
          if (Date.now() > until || takenOver) throw new BuildError("api", `${cluster.server}: ${(e as Error).message}`)
          await sleep(5000)
        }
      }
    }

    if (job.kind === "upgrade") {
      // 중간에 실패해 이어서 하는 때는 그 노드가 정상이 아닐 수 있음
      if (!job.done.length) { const p = upgradeProblem(await liveNodes(k), job.to); if (p) throw p }
      await part("snapshot", () => ssh(first, snapshotScript(snapshotName(`before-${job.to}`), d), 5 * MIN, "snapshot"))
      for (const n of [...servers, ...v.nodes.filter(x => x.role === "worker")]) {
        await part(`node:${n.name}`, async () => {
          await note("start", n.name)
          if (v.offline) {
            await ssh(n, `mkdir -p ${DROP} && chmod 700 ${DROP}\n`, MIN, "bundleSend")
            await sendBundle(tenantId, job.to, { host: n.ip, key: secret.key, hostKey: b.nodes[n.name]?.hostKey }, n.role).catch(e => { throw new BuildError(e instanceof BuildError ? e.code : "bundleSend", (e as Error).message, n.name) })
          }
          await ssh(n, upgradeScript(n.role, job.to, !!v.offline, d), 15 * MIN, "upgrade")
          await back(n, job.to)
        })
      }
      await note("done", undefined, x => ({ ...x, version: job.to }))
    }

    if (job.kind === "remove" || job.kind === "replace") {
      const n = v.nodes.find(x => x.name === job.node)
      if (!n || n.role !== "worker") throw new BuildError("notWorker", job.node)
      const force = job.kind === "replace" || job.force
      const deleteVm = job.kind === "replace" || job.deleteVm
      await part("drain", async () => {
        for (const until = Date.now() + 15 * MIN; ;) {
          const live = (await liveNodes(k)).find(x => x.name === n.name)
          if (!live) return
          const r = await drain(k, { name: n.name, force })
          if (r.needsForce) throw new BuildError("drainForce", r.blocked.map(x => x.pod).slice(0, 8).join(", "), n.name)
          // 꺼진 노드는 파드가 지워졌다고 알려 줄 수 없음: 노드를 빼면 쿠버네티스가 치움
          const attached = live.ready && r.done ? await attachedTo(k, n.name) : []
          if ((r.done && !attached.length) || !live.ready) return
          if (takenOver) throw new BuildError("takenOver")
          if (Date.now() > until) throw new BuildError("drain", [...r.waiting.map(w => `${w.pod} (${w.why})`), ...attached].slice(0, 8).join(", "), n.name)
          await sleep(6000)
        }
      })
      await part("leave", async () => {
        await ssh(n, leaveScript(d), 5 * MIN, "leave").catch(async e => {
          // 응답하지 않는 노드는 VM 을 지우거나 이미 꺼져 있을 때만 넘어감
          const live = (await liveNodes(k)).find(x => x.name === n.name)
          if (!deleteVm && live?.ready) throw e
        })
      })
      if (deleteVm) await part("vm", async () => {
        const gone = await removeVm(await getConnectionById(v.connectionId), b.id, v, n).catch(e => { throw e instanceof BuildError ? e : new BuildError("vmDelete", (e as Error).message, n.name) })
        if (gone) await audit({ action: "delete", category: "kubernetes", resourceType: "vm", resourceId: String(n.vmid), resourceName: n.name, details: { cluster: v.name, node: n.host, connectionId: v.connectionId }, status: "success" })
      })
      await part("node", () => kube(k, `/api/v1/nodes/${n.name}`, { method: "DELETE" }).catch(e => { if (!(e instanceof KubeError && e.status === 404)) throw e }))
      if (job.kind === "replace") {
        // 같은 이름·주소·VM 번호로 다시 만듦: 노드 더하기와 같은 길
        await note("rebuild", n.name, ({ job: _j, ...x }) => ({ ...x, nodes: { ...x.nodes, [n.name]: { state: "wait" as const } } }))
        await audit({ action: "update", category: "kubernetes", resourceType: "kube_cluster", resourceId: cluster.id, resourceName: v.name, details: { job: "replace", node: n.name, vmid: n.vmid }, status: "success" })
        rebuild = true
      } else await note("done", undefined, x => { const { [n.name]: _gone, ...nodes } = x.nodes; return { ...x, nodes, input: { ...x.input, nodes: x.input.nodes.filter(y => y.name !== n.name) } } })
    }
    if (rebuild) return

    if (job.kind === "lb") {
      const range = { from: job.from, to: job.to }
      await part("check", async () => {
        // 지금 쓰는 범위 안의 주소는 MetalLB 가 내준 것일 수 있음
        const before = new Set(b.lb ? lbAddresses(b.lb) : [])
        const used = outputs((await ssh(first, pingScript(lbAddresses(range).filter(x => !before.has(x))), 3 * MIN, "lbCheck")).out, "USED")
        if (used.length) throw new BuildError("lbUsed", used.slice(0, 10).join(", "))
      })
      // 처음 한 번만: 관리 노드마다 servicelb 를 끄고 다시 시작 (하나씩). RKE2 에는 servicelb 가 없음
      if (!b.lb && d.id === "k3s") for (const n of servers) await part(`node:${n.name}`, async () => { await ssh(n, LB_OFF_SCRIPT, 5 * MIN, "lbOff"); await back(n) })
      // 인터넷 없는 곳: 올려 둔 묶음의 MetalLB 이미지를 노드마다 보내 바로 불러들임
      const fromBundle = v.offline ? await metallbBundle(tenantId) : null
      if (v.offline && !fromBundle) throw new BuildError("lbOffline")
      if (fromBundle) for (const n of v.nodes) await part(`images:${n.name}`, async () => {
        await ssh(n, `mkdir -p ${DROP} && chmod 700 ${DROP}\n`, MIN, "bundleSend")
        await sendMetallbImages(tenantId, fromBundle, { host: n.ip, key: secret.key, hostKey: b.nodes[n.name]?.hostKey }).catch(e => { throw new BuildError(e instanceof BuildError ? e.code : "bundleSend", (e as Error).message, n.name) })
        await ssh(n, lbImportScript(d), 5 * MIN, "lbImages")
      })
      await part("metallb", async () => {
        // 필요할 때만 불러옴 (helm 쪽은 무거움)
        const [{ current, upgradeArgs }, { helm }, { chartFile }] = await Promise.all([import("../helm/ops"), import("../helm/run"), import("../helm/source")])
        await kube(k, `/api/v1/namespaces/${LB_NS}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "v1", kind: "Namespace", metadata: { name: LB_NS, labels: { "pod-security.kubernetes.io/enforce": "privileged", "moavi.io/managed": "true" } } } })
        const data = fromBundle
          ? await bundledMetallbChart(tenantId, fromBundle).then(x => { if (!x) throw new BuildError("lbOffline"); return x })
          : (await chartFile({ from: "repo", url: LB_CHART.url, chart: LB_CHART.chart, version: LB_CHART.version }).catch(e => { throw new BuildError("lbChart", (e as Error).message) })).data
        await rememberChart(tenantId, cluster.id, `${LB_NS}/${LB_RELEASE}`, { url: LB_CHART.url, chart: LB_CHART.chart })
        await helm(k, [...upgradeArgs({ ns: LB_NS, release: LB_RELEASE, upgrade: !!(await current(k, LB_NS, LB_RELEASE)) }), "--wait", "--timeout", "8m", "--history-max", "5", "-o", "json", "--hide-notes"], { chart: data, values: fromBundle ? LB_OFFLINE_VALUES : "" }, 10 * MIN).catch(e => { throw new BuildError("lbInstall", (e as Error).message) })
      })
      await part("pool", async () => {
        // 막 설치한 MetalLB 의 검사(webhook)가 뜨기까지 조금 걸림
        for (const until = Date.now() + 3 * MIN; ;) {
          try {
            for (const o of lbObjects(range)) await kube(k, `${o.path}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: o.body })
            break
          } catch (e) {
            if (Date.now() > until || takenOver) throw new BuildError("lbPool", (e as Error).message)
            await sleep(6000)
          }
        }
      })
      await note("done", undefined, x => ({ ...x, lb: range }))
    }

    if (job.kind === "harden") {
      const status = async () => { const o = (await ssh(first, encStatusScript(d), MIN, "encrypt")).out; return encState(key => outputs(o, key)[0]) }
      // 이미 다 켜진 클러스터: 감사 로그 등 설정만 다시 쓰고, 암호화 쪽은 건너뜀
      const already = encDone(await status(), d)
      await part("enable", () => (already ? Promise.resolve() : ssh(first, encEnableScript(d), 2 * MIN, "encrypt")))
      for (const n of servers) await part(`node:${n.name}`, async () => { await ssh(n, hardenScript(d), 5 * MIN, "harden"); await back(n) })
      await part("rotate", async () => {
        // 이어서 할 때: 다시 암호화까지 끝났으면 다시 돌리지 않음 (다시 시작 전이라 키 비교는 아직 다를 수 있음)
        if (already || (await status()).stage === "reencrypt_finished") return
        await ssh(first, encRotateScript(d), 3 * MIN, "encrypt")
        // 이미 있는 Secret 을 다시 암호화 (초당 5개쯤): 끝날 때까지
        for (const until = Date.now() + 20 * MIN; ;) {
          const s = await status()
          if (s.stage === "reencrypt_finished") return
          if (takenOver) throw new BuildError("takenOver")
          if (Date.now() > until) throw new BuildError("encrypt", `stage ${s.stage || "?"}`, first.name)
          await sleep(10_000)
        }
      })
      // 모든 관리 노드가 새 키로 다시 뜨게
      for (const n of servers) await part(`again:${n.name}`, async () => { if (already) return; await ssh(n, restartScript(d), 5 * MIN, "harden"); await back(n) })
      // 작업 노드의 kubelet: 하나씩
      for (const n of v.nodes.filter(x => x.role === "worker")) await part(`worker:${n.name}`, async () => { await ssh(n, workerHardenScript(d), 3 * MIN, "harden"); await back(n) })
      await part("check", async () => {
        const s = await status()
        if (!encDone(s, d)) throw new BuildError("encrypt", `${s.enabled ? "Enabled" : "Disabled"} · ${s.stage || "?"} · ${s.match ? "hashes match" : "hashes differ"}`, first.name)
      })
      await note("done")
    }

    if (job.kind === "backup") {
      const plan = secret.plan
      if (!plan) throw new BuildError("missing")
      for (const n of servers) await part(`node:${n.name}`, async () => { await ssh(n, backupScript(plan, servers.length, d), 5 * MIN, "backupSet"); await back(n) })
      if (plan.s3) await part("s3", async () => {
        const name = snapshotName("s3-check")
        const r = await ssh(first, snapshotScript(name, d), 8 * MIN, "s3")
        if (outputs((await ssh(first, s3Script(name, d), 2 * MIN, "s3")).out, "UPLOADED")[0] !== "yes") throw new BuildError("s3", r.err, first.name)
      })
      const { plan: _used, ...rest } = secret
      await note("done", undefined, x => ({ ...x, backup: publicPlan(plan), secret: sealSecret(rest) }))
    }

    if (job.kind === "restore") {
      const others = servers.slice(1)
      // 되돌리기를 되돌릴 수 있게. 클러스터가 이미 고장 났으면 남길 수 없음
      await part("snapshot", () => ssh(first, snapshotScript(snapshotName("before-restore"), d), 5 * MIN, "snapshot").catch(() => undefined))
      for (const n of others) await part(`stop:${n.name}`, () => ssh(n, stopScript(d), 5 * MIN, "restore"))
      await part("reset", () => ssh(first, restoreScript(job.snapshot, d), 15 * MIN, "restore"))
      await api()
      for (const n of others) await part(`node:${n.name}`, async () => { await ssh(n, rejoinScript(d), 10 * MIN, "restore"); await back(n) })
      for (const n of v.nodes.filter(x => x.role === "worker")) await part(`node:${n.name}`, async () => { await ssh(n, agentScript(d), 5 * MIN, "restore"); await back(n) })
      await back(first)
      await note("done")
    }

    await touch(({ job: _j, ...x }) => ({ ...x, status: "done" }))
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_cluster", resourceId: cluster.id, resourceName: v.name, details: { job: job.kind, ...(job.kind === "upgrade" ? { to: job.to } : job.kind === "remove" ? { node: job.node, deleteVm: job.deleteVm } : job.kind === "replace" ? { node: job.node } : job.kind === "lb" ? { from: job.from, to: job.to } : job.kind === "restore" ? { snapshot: job.snapshot } : {}), seconds: Math.round((Date.now() - started) / 1000) }, status: "success" })
  } catch (e) {
    if (e instanceof BuildError && e.code === "takenOver") return
    const x = e instanceof BuildError ? e : new BuildError("failed", (e as Error)?.message || String(e))
    const error = { code: x.code, ...(x.node ? { node: x.node } : {}), text: clean(x.message, secrets) }
    await touch(y => ({ ...y, status: "failed", error, log: [...y.log, { at: new Date().toISOString(), step: y.step, ...(x.node ? { node: x.node } : {}), text: `failed:${x.code}` }] })).catch(() => undefined)
    await audit({ action: "update", category: "kubernetes", resourceType: "kube_cluster", resourceId: b.clusterId ?? id, resourceName: v.name, details: { job: job.kind, code: x.code, node: x.node }, status: "failure", errorMessage: error.text.slice(0, 500) })
  } finally {
    clearInterval(beat)
    if (rebuild && !takenOver) await (await import("./run")).runBuild(tenantId, id, runId)
  }
}
