// MOAVI 쿠버네티스 만들기 — 실행: 이미지 → VM → 접속 → 첫 관리 노드 → 나머지 → 확인 → 등록
//  브라우저와 상관없이 서버에서 돎. 단계마다 기록하고 모두 다시 돌려도 되므로, 끊기거나 실패하면 이어서 할 수 있음
//  작업 노드 더하기도 같은 실행: 이미 들어온 노드는 건너뜀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { audit } from "@/lib/audit"
import { getConnectionById } from "@/lib/connections/getConnection"
import { runWithBackgroundTenant } from "@/lib/tenant/background"

import { forgetAgent, kube } from "../client"
import type { KubeTarget } from "../kubeconfig"
import { newRun, runSet } from "../helm/sets"
import { addCluster, getCluster, KubeStoreError, rememberChart, targetOf } from "../store"
import { bundledVeleroChart, sendBundle } from "./bundle"
import { runCare } from "./care"
import { distOf } from "./distro"
import { accountScript, installScript, NIC_SCRIPT, NO_INTERNET, nodeConfig, outputs, prepareScript, readyScript, vipManifest, type PlanNode } from "./plan"
import { ensureImage, ensureVm } from "./pve"
import { runScript, SshError, type SshResult } from "./ssh"
import { BuildError, claimBuild, clean, saveBuild, sealSecret, secretOf, type Build, type NodeState, type Step } from "./store"

const MIN = 60_000
const ORDER: NodeState[] = ["wait", "vm", "boot", "joined", "ready"]
const past = (b: Build, n: PlanNode, s: NodeState) => ORDER.indexOf(b.nodes[n.name]?.state ?? "wait") >= ORDER.indexOf(s)
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

export async function runBuild(tenantId: string, id: string, runId: string): Promise<void> {
  let b: Build
  const touch = (edit: (b: Build) => Build = x => x) => saveBuild(tenantId, id, runId, edit)
  try { b = await touch() } catch { return }
  const { input: v } = b
  const d = distOf(v)
  const secret = secretOf(b)
  const secrets = [secret.key, secret.tokens.server, secret.tokens.agent, secret.mirror?.password ?? ""]
  const servers = v.nodes.filter(n => n.role === "server")
  const first = servers[0]
  let takenOver = false
  /** 다 만들면 이어서 할 앱 설치 */
  let apps: (() => Promise<void>) | undefined
  const beat = setInterval(() => { touch().catch(e => { if (e instanceof BuildError) takenOver = true }) }, 20_000)

  // 노드 여럿이 함께 기록하므로, 늦게 도착한 옛 값으로 되돌아가지 않게
  const save = async (edit: (b: Build) => Build) => { const next = await touch(edit); if (next.beat >= b.beat) b = next }
  const step = async (s: Step) => { if (takenOver) throw new BuildError("takenOver"); await save(x => ({ ...x, step: s, log: [...x.log, { at: new Date().toISOString(), step: s }] })) }
  /** hostKey 가 null 이면 기억한 것을 지움 (VM 을 새로 만든 경우) */
  const mark = (n: PlanNode, state: NodeState, hostKey?: string | null) => save(x => ({
    ...x, nodes: { ...x.nodes, [n.name]: { ...x.nodes[n.name], state, ...(hostKey === undefined ? {} : { hostKey: hostKey ?? undefined }) } }, log: [...x.log, { at: new Date().toISOString(), step: x.step, node: n.name, text: state }],
  }))
  /** 노드마다 따로. 하나가 실패해도 나머지가 끝나기를 기다린 뒤 멈춤 (반쯤 된 상태로 남지 않게) */
  const each = async (nodes: PlanNode[], fn: (n: PlanNode) => Promise<void>) => {
    const r = await Promise.allSettled(nodes.map(fn))
    const bad = r.findIndex(x => x.status === "rejected")
    if (bad < 0) return
    const e = (r[bad] as PromiseRejectedResult).reason
    throw e instanceof BuildError && !e.node && e.code !== "takenOver" ? new BuildError(e.code, e.message, nodes[bad].name) : e instanceof BuildError ? e : new BuildError("failed", (e as Error).message, nodes[bad].name)
  }
  const ssh = async (n: PlanNode, script: string, timeoutMs: number): Promise<SshResult> => {
    try {
      return await runScript({ host: n.ip, key: secret.key, hostKey: b.nodes[n.name]?.hostKey, timeoutMs }, script)
    } catch (e) {
      throw e instanceof SshError && e.code === "hostKey" ? new BuildError("hostKey", e.message, n.name) : e
    }
  }
  const must = async (n: PlanNode, script: string, timeoutMs: number, code: string) => {
    const r = await ssh(n, script, timeoutMs).catch(e => { throw e instanceof BuildError ? e : new BuildError(code, (e as Error).message, n.name) })
    if (r.code !== 0) throw new BuildError(r.code === NO_INTERNET ? "internet" : code, r.err || r.out, n.name)

    return r
  }
  const ready = async () => new Set(outputs((await ssh(first, readyScript(d), 30_000).catch(() => null))?.out ?? "", "READY"))

  try {
    const conn = await getConnectionById(v.connectionId)

    await step("image")
    const images = new Map<string, string>()
    // 차례로: 공유 저장소면 같은 파일을 두 번 받지 않게
    for (const host of new Set(v.nodes.filter(n => !past(b, n, "vm")).map(n => n.host))) images.set(host, await ensureImage(conn, host, v.image, v.storage, v.offline))

    await step("vms")
    for (const [host, image] of images) for (const n of v.nodes.filter(x => x.host === host && !past(b, x, "vm"))) {
      const made = await ensureVm(conn, b.id, v, n, image, secret.publicKey).catch(e => { throw e instanceof BuildError ? e : new BuildError("vm", (e as Error).message, n.name) })
      await mark(n, "vm", made ? null : undefined)
      if (made) await audit({ action: "create", category: "kubernetes", resourceType: "vm", resourceId: String(n.vmid), resourceName: n.name, details: { cluster: v.name, node: n.host, connectionId: v.connectionId, role: n.role }, status: "success" })
    }

    await step("boot")
    await each(v.nodes.filter(n => !past(b, n, "boot")), async n => {
      const until = Date.now() + 10 * MIN
      for (;;) {
        try { await mark(n, "vm", (await ssh(n, "exit 0\n", 30_000)).hostKey); break } catch (e) {
          if (e instanceof BuildError) throw e
          if (Date.now() > until || takenOver) throw new BuildError("ssh", (e as Error).message, n.name)
          await sleep(8000)
        }
      }
      if (v.purpose) {
        const nic = outputs((await must(n, NIC_SCRIPT, 20 * MIN, "prepare")).out, "NIC")[0] ?? ""
        await save(x => ({ ...x, nodes: { ...x.nodes, [n.name]: { ...x.nodes[n.name], ...(/^[A-Za-z0-9._-]{1,15}$/.test(nic) ? { nic } : {}) } } }))
      } else await must(n, prepareScript(v.offline, d), 20 * MIN, "prepare")
      await mark(n, "boot")
    })

    if (v.purpose) {
      await save(x => ({ ...x, status: "done", nodes: Object.fromEntries(Object.entries(x.nodes).map(([k, n]) => [k, { ...n, state: "ready" as const }])) }))
      await audit({ action: "create", category: "kubernetes", resourceType: "kube_cluster", resourceId: id, resourceName: v.name, details: { purpose: v.purpose, nodes: v.nodes.length }, status: "success" })

      return
    }

    const install = async (n: PlanNode) => {
      const isFirst = n === first
      const config = nodeConfig(n, v.vip, secret.tokens, isFirst ? undefined : first.ip, d)
      const want = isFirst ? (b.version ?? v.version) : b.version!
      if (v.offline) await sendBundle(tenantId, want, { host: n.ip, key: secret.key, hostKey: b.nodes[n.name]?.hostKey }, n.role, !!v.velero, !!b.lb).catch(e => { throw new BuildError(e instanceof BuildError ? e.code : "bundleSend", (e as Error).message, n.name) })
      const r = await must(n, installScript(n.role, config, want, { manifest: isFirst && v.vip ? vipManifest(v.vip) : undefined, mirror: secret.mirror, offline: v.offline, distro: d }), 15 * MIN, "install")
      const version = outputs(r.out, "VERSION")[0]
      if (isFirst) {
        if (!d.version.test(version ?? "")) throw new BuildError("install", `Unexpected version: ${version}`, n.name)
        await save(x => ({ ...x, version }))
      }
      await mark(n, "joined")
    }
    await step("first")
    if (!past(b, first, "joined")) await install(first)

    // 관리 노드는 하나씩: etcd 구성원이 한 번에 둘 늘면 과반수를 잃을 수 있음
    await step("servers")
    for (const n of servers.slice(1).filter(x => !past(b, x, "joined"))) await install(n)

    await step("workers")
    await each(v.nodes.filter(n => n.role === "worker" && !past(b, n, "joined")), install)

    await step("ready")
    for (const until = Date.now() + 10 * MIN; ;) {
      const now = await ready()
      for (const n of v.nodes) if (now.has(n.name) && !past(b, n, "ready")) await mark(n, "ready")
      const left = v.nodes.filter(n => !now.has(n.name))
      if (!left.length) break
      if (Date.now() > until || takenOver) throw new BuildError("notReady", left.map(n => n.name).join(", "), left[0].name)
      await sleep(8000)
    }

    await step("register")
    let clusterId = b.clusterId && (await getCluster(tenantId, b.clusterId)) ? b.clusterId : undefined
    const registered = !!clusterId
    if (!clusterId) {
      const r = await must(first, accountScript(d), 2 * MIN, "register")
      const [token, ca] = ["TOKEN", "CA"].map(k => Buffer.from(outputs(r.out, k)[0] ?? "", "base64").toString("utf8"))
      if (!token || !ca.includes("-----BEGIN CERTIFICATE")) throw new BuildError("register", "No account token", first.name)
      const target: KubeTarget = { server: `https://${v.vip || first.ip}:6443`, ca, auth: { token } }
      const probe = { id: `check-${runId}`, target }
      try {
        // 대표 주소는 늦게 올라올 수 있음
        for (const until = Date.now() + 3 * MIN; ;) {
          try { await kube(probe, "/api/v1/namespaces?limit=1", { timeoutMs: 8000 }); break } catch (e) {
            if (Date.now() > until || takenOver) throw new BuildError("api", `${target.server}: ${(e as Error).message}`)
            await sleep(5000)
          }
        }
      } finally { forgetAgent(probe.id) }
      let name = v.name
      for (let i = 2; !clusterId; i++) {
        try { clusterId = (await addCluster(tenantId, { name, connectionIds: [v.connectionId] }, target)).id } catch (e) {
          // 그사이 같은 이름으로 등록한 것이 있으면 번호를 붙임
          if (!(e instanceof KubeStoreError && e.code === "name") || i > 20) throw e
          name = `${v.name}-${i}`
        }
      }
    }
    const { apps: wanted, ...kept } = secret
    if (wanted?.length) {
      // 앱 설치를 시작하지 못해도 클러스터는 다 만든 것: 화면에서 따로 설치할 수 있음
      const r = await newRun(tenantId, clusterId, wanted).catch(async e => { await audit({ action: "create", category: "kubernetes", resourceType: "kube_app_set", resourceId: clusterId!, resourceName: v.name, status: "failure", errorMessage: clean((e as Error).message, secrets) }); return null })
      if (r) apps = () => runSet(tenantId, r.clusterId, r.runId)
    }
    // 인터넷 없는 곳: 앱 목록 대신 묶음에 든 Velero 를 설치 (이미지는 노드가 뜰 때 이미 읽음)
    if (v.offline && v.velero && !registered) { const cid = clusterId; apps = () => veleroFromBundle(tenantId, cid, b.version ?? v.version, v.name, secrets) }
    await save(x => ({ ...x, status: "done", clusterId, ...(wanted ? { secret: sealSecret(kept) } : {}) }))
    // 새 노드에도 저장소를 쓸 수 있게. 안 되더라도 노드는 다 더한 것: 저장소 화면에서 다시 맞출 수 있음
    if (registered) await import("../storage").then(m => m.syncAfterNodes(tenantId, clusterId!)).catch(() => undefined)
    await audit({ action: registered ? "update" : "create", category: "kubernetes", resourceType: "kube_cluster", resourceId: clusterId, resourceName: v.name, details: { built: true, version: b.version, nodes: v.nodes.length }, status: "success" })
  } catch (e) {
    if (e instanceof BuildError && e.code === "takenOver") return
    const x = e instanceof BuildError ? e : new BuildError("failed", (e as Error)?.message || String(e))
    const error = { code: x.code, ...(x.node ? { node: x.node } : {}), text: clean(x.message, secrets) }
    await touch(y => ({ ...y, status: "failed", error, log: [...y.log, { at: new Date().toISOString(), step: y.step, ...(x.node ? { node: x.node } : {}), text: `failed:${x.code}` }] })).catch(() => undefined)
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_cluster", resourceId: id, resourceName: v.name, details: { built: true, step: b.step, code: x.code, node: x.node }, status: "failure", errorMessage: error.text.slice(0, 500) })
  } finally {
    clearInterval(beat)
  }
  await apps?.()
}

/** 맡고 나서 뒤에서 실행 (요청이 끝난 뒤에도 요청한 고객 안에서) */
export async function startBuild(tenantId: string, id: string, after: (fn: () => Promise<void>) => void, edit?: (b: Build) => Build): Promise<Build> {
  const runId = crypto.randomUUID()
  // 설치 전인 노드는 VM 부터 다시 확인: 그사이 VM 을 지우고 이어서 하는 경우
  const again = (b: Build): Build => ({ ...b, nodes: Object.fromEntries(Object.entries(b.nodes).map(([k, n]) => [k, n.state === "vm" || n.state === "boot" ? { ...n, state: "wait" as const } : n])) })
  const b = await claimBuild(tenantId, id, runId, x => again(edit ? edit(x) : x))
  after(() => runWithBackgroundTenant(tenantId, () => (b.job ? runCare : runBuild)(tenantId, id, runId)))

  return b
}

/** 묶음에 든 Velero 차트로 설치. 실패해도 클러스터는 다 만든 것: 백업 화면에서 다시 설치할 수 있음 (감사 기록만) */
async function veleroFromBundle(tenantId: string, clusterId: string, version: string, name: string, secrets: string[]): Promise<void> {
  const fail = (e: unknown) => audit({ action: "create", category: "kubernetes", resourceType: "kube_app_set", resourceId: clusterId, resourceName: `${name}: velero`, details: { offline: true }, status: "failure", errorMessage: clean((e as Error)?.message ?? String(e), secrets).slice(0, 500) })
  try {
    const chart = await bundledVeleroChart(tenantId, version)
    if (!chart) return
    const cluster = await getCluster(tenantId, clusterId)
    if (!cluster) return
    const [{ current, upgradeArgs }, { helm }, { appOf }] = await Promise.all([import("../helm/ops"), import("../helm/run"), import("../helm/catalog")])
    const app = appOf("velero")!
    const k = { id: cluster.id, target: targetOf(cluster) }
    await kube(k, `/api/v1/namespaces/${app.namespace}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "v1", kind: "Namespace", metadata: { name: app.namespace, labels: { "pod-security.kubernetes.io/enforce": "privileged", "moavi.io/managed": "true" } } } })
    await rememberChart(tenantId, cluster.id, `${app.namespace}/${app.release}`, { url: app.repo, chart: app.chart })
    await helm(k, [...upgradeArgs({ ns: app.namespace, release: app.release, upgrade: !!(await current(k, app.namespace, app.release)) }), "--wait", "--timeout", "8m", "--history-max", "5", "-o", "json", "--hide-notes"], { chart, values: app.values }, 10 * MIN)
    await audit({ action: "create", category: "kubernetes", resourceType: "kube_app_set", resourceId: clusterId, resourceName: `${name}: velero`, details: { offline: true, chart: app.version }, status: "success" })
  } catch (e) { await fail(e) }
}
