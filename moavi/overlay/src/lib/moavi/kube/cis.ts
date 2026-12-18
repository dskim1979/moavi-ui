// MOAVI 쿠버네티스 — CIS 노드 점검: 노드 안의 파일·프로세스 설정을 CIS 기준으로 봄
//  공개 도구 kube-bench (Apache-2.0) 를 노드마다 한 번 돌리는 Job 으로 실행하고, 결과(JSON)는 그 로그에서 읽음
//  결과는 클러스터에만 남음 (Job 은 7일 뒤 스스로 지워짐). 노드의 파일은 읽기만 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { createHash } from "node:crypto"

import { kube, KubeError, kubeList, type Kube } from "./client"

export const CIS_NS = "moavi-cis"
export const CIS_IMAGE = "docker.io/aquasec/kube-bench:v0.17.0"
const LABEL = "moavi.io/cis"
const K3S_BENCHMARK = "k3s-cis-1.11"
/** kube-bench v0.17 에 든 RKE2 기준 가운데 가장 새것. RKE2 는 관리 부품이 정적 파드라 /var/lib/rancher/rke2/agent/pod-manifests 를 읽음 */
const RKE2_BENCHMARK = "rke2-cis-1.9"
const missing = (e: unknown) => { if (e instanceof KubeError && e.status === 404) return null; throw e }

export interface CisItem { id: string; text: string; status: "FAIL" | "WARN"; fix: string; scored: boolean; actual?: string }
export interface CisNode { node: string; role: "server" | "worker"; state: "running" | "done" | "failed"; at: string; why?: string; pass: number; fail: number; warn: number; items: CisItem[] }
export interface CisView { benchmark: string; nodes: CisNode[]; running: boolean }

const jobName = (node: string) => `moavi-cis-${createHash("sha256").update(node).digest("hex").slice(0, 10)}`
const isServer = (n: any) => Object.keys(n.metadata?.labels ?? {}).some(l => l === "node-role.kubernetes.io/control-plane" || l === "node-role.kubernetes.io/master")
/** kube-bench 이미지에는 journalctl 이 없음: k3s 는 API 서버·스케줄러 설정을 저널에만 남기므로, 노드의 journalctl 을 읽기 전용 /host 로 실행 */
//  k3s 는 설정 줄을 msg="Running kubelet --a=1 --b=0" 처럼 남겨 마지막 값에 " 가 붙음 (0" 로 읽혀 틀린 실패가 남) → 줄 끝의 " 를 뗌
export const JOURNAL_SHIM = `#!/bin/sh
for b in /usr/bin/journalctl /bin/journalctl; do
  if [ -x "/host$b" ]; then chroot /host "$b" "$@" | sed -e 's/"$//'; exit 0; fi
done
echo "journalctl not found on the node" >&2
exit 1
`
const TOOLS = "moavi-cis-tools"
const isK3s = (n: any) => /k3s/.test(String(n.status?.nodeInfo?.kubeletVersion ?? ""))
const isRke2 = (n: any) => /rke2/.test(String(n.status?.nodeInfo?.kubeletVersion ?? ""))
/** 노드의 배포판에 맞는 기준. 모르면 kube-bench 가 버전으로 고름 */
const benchmarkOf = (n: any): string | null => (isK3s(n) ? K3S_BENCHMARK : isRke2(n) ? RKE2_BENCHMARK : null)

/** kube-bench 의 JSON 결과에서 고칠 것만 (FAIL·WARN) */
export function parseBench(out: string): { pass: number; fail: number; warn: number; items: CisItem[] } | null {
  const line = out.split("\n").map(l => l.trim()).filter(l => l.startsWith("{")).pop()
  if (!line) return null
  let j: any
  try { j = JSON.parse(line) } catch { return null }
  const items: CisItem[] = []
  for (const c of j.Controls ?? []) for (const t of c.tests ?? []) for (const r of t.results ?? []) {
    if (r.status === "FAIL" || r.status === "WARN") items.push({ id: String(r.test_number ?? ""), text: String(r.test_desc ?? ""), status: r.status, fix: String(r.remediation ?? "").slice(0, 1500), scored: !!r.scored, ...(r.actual_value ? { actual: String(r.actual_value).slice(0, 600) } : {}) })
  }
  const t = j.Totals ?? {}

  return { pass: Number(t.total_pass ?? 0), fail: Number(t.total_fail ?? 0), warn: Number(t.total_warn ?? 0), items }
}

export function cisJob(node: string, server: boolean, benchmark: string | null) {
  const mounts: [string, string][] = [["/var/lib/rancher", "/var/lib/rancher"], ["/etc/rancher", "/etc/rancher"], ["/var/lib/kubelet", "/var/lib/kubelet"], ["/etc/kubernetes", "/etc/kubernetes"], ["/var/lib/etcd", "/var/lib/etcd"], ["/etc/systemd", "/etc/systemd"], ["/lib/systemd", "/lib/systemd"], ["/etc/cni/net.d", "/etc/cni/net.d"], ["/opt/cni/bin", "/opt/cni/bin"], ["/var/lib/cni", "/var/lib/cni"], ["/usr/local/bin", "/usr/local/mount-from-host/bin"], ["/", "/host"]]
  const args = ["run", "--json", ...(benchmark ? ["--benchmark", benchmark] : []), ...(server ? [] : ["--targets", "node"])]
  const name = jobName(node)

  return {
    apiVersion: "batch/v1", kind: "Job", metadata: { name, namespace: CIS_NS, labels: { [LABEL]: "true" }, annotations: { "moavi.io/node": node } },
    spec: {
      backoffLimit: 0, ttlSecondsAfterFinished: 7 * 86400, activeDeadlineSeconds: 600,
      template: {
        metadata: { labels: { [LABEL]: "true" } },
        spec: {
          nodeName: node, hostPID: true, restartPolicy: "Never", tolerations: [{ operator: "Exists" }], automountServiceAccountToken: false,
          containers: [{ name: "kube-bench", image: CIS_IMAGE, command: ["kube-bench"], args, resources: { requests: { cpu: "50m", memory: "64Mi" }, limits: { memory: "256Mi" } }, volumeMounts: [...mounts.map(([, at], i) => ({ name: `h${i}`, mountPath: at, readOnly: true })), { name: "tools", mountPath: "/usr/local/sbin", readOnly: true }] }],
          volumes: [...mounts.map(([from], i) => ({ name: `h${i}`, hostPath: { path: from } })), { name: "tools", configMap: { name: TOOLS, defaultMode: 0o755 } }],
        },
      },
    },
  }
}

/** 노드마다 점검을 새로 시작 (앞의 결과는 지움) */
export async function runCis(k: Kube): Promise<number> {
  const nodes = (await kubeList(k, "/api/v1/nodes")).items
  await kube(k, `/api/v1/namespaces/${CIS_NS}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "v1", kind: "Namespace", metadata: { name: CIS_NS, labels: { "pod-security.kubernetes.io/enforce": "privileged", "moavi.io/managed": "true" } } } })
  await kube(k, `/api/v1/namespaces/${CIS_NS}/configmaps/${TOOLS}?fieldManager=moavi&force=true`, { method: "PATCH", contentType: "application/apply-patch+yaml", body: { apiVersion: "v1", kind: "ConfigMap", metadata: { name: TOOLS, namespace: CIS_NS, labels: { "moavi.io/managed": "true" } }, data: { journalctl: JOURNAL_SHIM } } })
  for (const j of (await kubeList(k, `/apis/batch/v1/namespaces/${CIS_NS}/jobs?labelSelector=${encodeURIComponent(LABEL)}`)).items) await kube(k, `/apis/batch/v1/namespaces/${CIS_NS}/jobs/${j.metadata.name}?propagationPolicy=Background`, { method: "DELETE" }).catch(missing)
  // 지운 Job 이 사라질 때까지 (같은 이름으로 다시 만듦)
  for (let i = 0; i < 30; i++) {
    if (!(await kubeList(k, `/apis/batch/v1/namespaces/${CIS_NS}/jobs?labelSelector=${encodeURIComponent(LABEL)}`)).items.length) break
    await new Promise(r => setTimeout(r, 1000))
  }
  for (const n of nodes) await kube(k, `/apis/batch/v1/namespaces/${CIS_NS}/jobs`, { method: "POST", body: cisJob(n.metadata.name, isServer(n), benchmarkOf(n)) })

  return nodes.length
}

export async function cisView(k: Kube): Promise<CisView> {
  const [nodes, jobs, pods] = await Promise.all([
    kubeList(k, "/api/v1/nodes"),
    kubeList(k, `/apis/batch/v1/namespaces/${CIS_NS}/jobs?labelSelector=${encodeURIComponent(LABEL)}`).catch(missing),
    kubeList(k, `/api/v1/namespaces/${CIS_NS}/pods?labelSelector=${encodeURIComponent(LABEL)}`).catch(missing),
  ])
  const benchmark = nodes.items.map(benchmarkOf).find(Boolean) ?? "auto"
  const out: CisNode[] = []
  for (const j of jobs?.items ?? []) {
    const node = String(j.metadata.annotations?.["moavi.io/node"] ?? "")
    const n = nodes.items.find(x => x.metadata.name === node)
    const pod = (pods?.items ?? []).filter(p => p.metadata.labels?.["job-name"] === j.metadata.name).pop()
    const base = { node, role: n && isServer(n) ? "server" as const : "worker" as const, at: String(j.status?.completionTime ?? j.metadata.creationTimestamp ?? ""), pass: 0, fail: 0, warn: 0, items: [] }
    const phase = pod?.status?.phase
    if (phase === "Succeeded") {
      const log = await kube<string>(k, `/api/v1/namespaces/${CIS_NS}/pods/${pod.metadata.name}/log`, { raw: true, maxBytes: 8 * 1024 * 1024 }).catch(() => "")
      const r = parseBench(String(log))
      out.push(r ? { ...base, state: "done", ...r } : { ...base, state: "failed", why: "output" })
    } else if (phase === "Failed" || (j.status?.failed ?? 0) > 0) out.push({ ...base, state: "failed", why: String(pod?.status?.containerStatuses?.[0]?.state?.terminated?.reason ?? j.status?.conditions?.find((c: any) => c.type === "Failed")?.reason ?? "Failed") })
    // 끝났는데 파드가 없음: 노드를 바꾸거나 지워 결과(파드 기록)가 함께 사라짐. 점검 중으로 두면 다시 점검을 누를 수 없음
    else if (!pod && ((j.status?.succeeded ?? 0) > 0 || j.status?.completionTime || Date.now() - Date.parse(String(j.metadata.creationTimestamp ?? "")) > 20 * 60_000)) out.push({ ...base, state: "failed", why: "gone" })
    else {
      // 이미지를 받지 못하는 것은 실패로 보임 (인터넷 없는 곳 등)
      const wait = pod?.status?.containerStatuses?.[0]?.state?.waiting?.reason
      out.push(/ImagePull|ErrImage/.test(String(wait ?? "")) ? { ...base, state: "failed", why: String(wait) } : { ...base, state: "running" })
    }
  }
  out.sort((a, b) => (a.role === b.role ? a.node.localeCompare(b.node) : a.role === "server" ? -1 : 1))

  return { benchmark, nodes: out, running: out.some(n => n.state === "running") }
}
