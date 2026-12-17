// MOAVI 쿠버네티스 만들기 — 계획: 입력 검사, 서버에 나누기, 노드에 넣을 설정. 화면과 서버가 함께 씀 (Node 전용 모듈을 쓰지 않음)
//  셸 스크립트에 들어가는 값은 모두 여기서 글자 종류를 확인한 것만 (주소·이름·버전·토큰)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"

export type Role = "server" | "worker"
export interface PlanNode { name: string; role: Role; host: string; vmid: number; ip: string }
export interface Host { name: string; online: boolean; free: number; cores: number; image: boolean }
export interface NodeSize { cores: number; memory: number; disk: number }

/** 노드에 쓰는 운영체제 (템플릿 카탈로그의 이름) */
export const IMAGES: [string, string][] = [["ubuntu-2404", "Ubuntu 24.04 LTS"], ["ubuntu-2604", "Ubuntu 26.04 LTS"], ["debian-13", "Debian 13"]]
export const KUBE_VIP = "v1.3.2"
export const MAX_NODES = 30

// ---------- 주소 ----------

export function ipNum(ip: string): number | null {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip)
  if (!m || m.slice(1).some(x => Number(x) > 255 || (x.length > 1 && x[0] === "0"))) return null

  return m.slice(1).reduce((n, x) => n * 256 + Number(x), 0)
}
export const ipText = (n: number) => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join(".")

/** 게이트웨이와 같은 대역에서 노드가 쓸 수 있는 주소인지 (대역 주소·브로드캐스트 빼고) */
export function inSubnet(ip: string, gateway: string, prefix: number): boolean {
  const [a, g] = [ipNum(ip), ipNum(gateway)]
  if (a === null || g === null) return false
  const block = 2 ** (32 - prefix)
  const base = Math.floor(g / block) * block

  return a > base && a < base + block - 1
}

/** first 부터 n 개. 쓰는 주소(게이트웨이·대표 주소)는 건너뜀 */
export function ipRun(first: string, n: number, skip: string[] = []): string[] {
  const start = ipNum(first)
  if (start === null) return Array(n).fill("")
  const out: string[] = []
  for (let i = start; out.length < n && i < 2 ** 32; i++) if (!skip.includes(ipText(i))) out.push(ipText(i))

  return out
}

// ---------- 입력 ----------

const ip = z.string().refine(v => ipNum(v) !== null)
const label = z.string().max(50).regex(/^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/)
const pve = z.string().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/)
const sizeOf = z.object({ cores: z.number().int().min(2).max(64), memory: z.number().int().min(2048).max(1048576), disk: z.number().int().min(20).max(4096) })
export const nodeInput = z.object({ name: label, role: z.enum(["server", "worker"]), host: pve, vmid: z.number().int().min(100).max(999_999_999), ip })
export const VERSION = /^v1\.\d{1,3}\.\d{1,3}\+k3s\d{1,2}$/
export const SSH_KEY = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/]{40,2000}={0,3}( [\w.@-]{1,100})?$/

const base = z.object({
  name: label, connectionId: z.string().min(1).max(64), image: z.enum(IMAGES.map(i => i[0]) as [string, ...string[]]), storage: pve, bridge: pve,
  vlan: z.number().int().min(1).max(4094).nullish(), gateway: ip, prefix: z.number().int().min(8).max(30), dns: z.array(ip).min(1).max(3),
  vip: ip.nullish(), version: z.union([z.literal("stable"), z.string().regex(VERSION)]), sshKey: z.string().regex(SSH_KEY).nullish(),
  serverSize: sizeOf, workerSize: sizeOf, nodes: z.array(nodeInput).min(1).max(MAX_NODES),
})
export type BuildInput = z.infer<typeof base>

/** 무엇이 틀렸는지 (화면이 문구로 바꿈). 없으면 null */
export function planProblem(v: Pick<BuildInput, "nodes" | "gateway" | "prefix" | "vip">): string | null {
  const servers = v.nodes.filter(n => n.role === "server").length
  if (servers !== 1 && servers !== 3) return "servers"
  if (servers === 3 && !v.vip) return "vip"
  const ips = [...v.nodes.map(n => n.ip), ...(v.vip ? [v.vip] : [])]
  if (ips.some(x => !inSubnet(x, v.gateway, v.prefix))) return "subnet"
  if (new Set([...ips, v.gateway]).size !== ips.length + 1) return "ipTwice"
  if (new Set(v.nodes.map(n => n.name)).size !== v.nodes.length) return "nameTwice"
  if (new Set(v.nodes.map(n => n.vmid)).size !== v.nodes.length) return "vmidTwice"

  return null
}
export const buildInput = base.superRefine((v, ctx) => {
  const p = planProblem(v)
  if (p) ctx.addIssue({ code: "custom", message: p })
})

// ---------- 서버에 나누기 ----------

/**
 * 관리 노드는 서로 다른 서버에, 작업 노드는 작업 노드가 적은 서버부터 (같으면 남은 메모리가 많은 쪽).
 * 앱을 여러 개로 늘렸을 때 서버 하나가 멈춰도 남는 작업 노드가 있게.
 */
export function spread(roles: Role[], hosts: Host[], mem: { server: number; worker: number }, already: { host: string; role: Role }[] = []): string[] {
  const use = hosts.filter(h => h.online && h.image).map(h => ({ name: h.name, free: h.free, server: 0, worker: 0 }))
  if (!use.length) return roles.map(() => "")
  for (const a of already) { const h = use.find(x => x.name === a.host); if (h) h[a.role]++ }

  return roles.map(role => {
    const h = [...use].sort((a, b) => a[role] - b[role] || (role === "worker" ? a.server - b.server : 0) || b.free - a.free || a.name.localeCompare(b.name))[0]
    h[role]++
    h.free -= mem[role] * 1024 ** 2

    return h.name
  })
}

export interface HostLoss { host: string; manage: boolean; workers: number; totalWorkers: number; nodes: string[] }
/** 서버마다, 그 서버가 멈추면: 관리(과반수)가 이어지는지와 남는 작업 노드 수. 작업 노드가 없으면 관리 노드에서 앱이 돎 */
export function losses(nodes: { name: string; role: Role; host: string }[]): HostLoss[] {
  const servers = nodes.filter(n => n.role === "server")
  const workers = nodes.some(n => n.role === "worker") ? nodes.filter(n => n.role === "worker") : servers

  return [...new Set(nodes.map(n => n.host))].filter(Boolean).sort().map(host => ({
    host, manage: servers.filter(n => n.host !== host).length >= Math.floor(servers.length / 2) + 1,
    workers: workers.filter(n => n.host !== host).length, totalWorkers: workers.length, nodes: nodes.filter(n => n.host === host).map(n => n.name),
  }))
}

// ---------- 노드에 넣을 것 ----------

export interface Tokens { server: string; agent: string }
const q = (s: string) => JSON.stringify(s)

/** 대표 주소(kube-vip): 관리 노드 셋 가운데 살아 있는 하나가 주소를 가짐. k3s 가 이 폴더의 YAML 을 스스로 적용 */
export const vipManifest = (vip: string) => `apiVersion: v1
kind: ServiceAccount
metadata: { name: kube-vip, namespace: kube-system }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRole
metadata: { name: "system:kube-vip-role" }
rules:
  - { apiGroups: [""], resources: ["nodes"], verbs: ["list", "get", "watch"] }
  - { apiGroups: ["coordination.k8s.io"], resources: ["leases"], verbs: ["list", "get", "watch", "update", "create"] }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: "system:kube-vip-binding" }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: "system:kube-vip-role" }
subjects: [{ kind: ServiceAccount, name: kube-vip, namespace: kube-system }]
---
apiVersion: apps/v1
kind: DaemonSet
metadata: { name: kube-vip, namespace: kube-system }
spec:
  selector: { matchLabels: { name: kube-vip } }
  template:
    metadata: { labels: { name: kube-vip } }
    spec:
      hostNetwork: true
      serviceAccountName: kube-vip
      priorityClassName: system-node-critical
      tolerations: [{ operator: Exists }]
      affinity:
        nodeAffinity:
          requiredDuringSchedulingIgnoredDuringExecution:
            nodeSelectorTerms: [{ matchExpressions: [{ key: node-role.kubernetes.io/control-plane, operator: Exists }] }]
      containers:
        - name: kube-vip
          image: ghcr.io/kube-vip/kube-vip:${KUBE_VIP}
          args: ["manager"]
          env:
            - { name: vip_arp, value: "true" }
            - { name: port, value: "6443" }
            - { name: vip_subnet, value: "32" }
            - { name: cp_enable, value: "true" }
            - { name: cp_namespace, value: kube-system }
            - { name: svc_enable, value: "false" }
            - { name: vip_leaderelection, value: "true" }
            - { name: address, value: ${q(vip)} }
            - { name: vip_nodename, valueFrom: { fieldRef: { fieldPath: spec.nodeName } } }
          securityContext: { capabilities: { add: ["NET_ADMIN", "NET_RAW"] } }
`

/** /etc/rancher/k3s/config.yaml. join 이 없으면 첫 관리 노드 */
export function nodeConfig(n: PlanNode, vip: string | null | undefined, tokens: Tokens, join?: string): string {
  const sans = n.role === "server" ? [n.ip, ...(vip ? [vip] : [])] : []

  return [
    join ? `server: ${q(`https://${join}:6443`)}` : "cluster-init: true",
    `token: ${q(n.role === "server" ? tokens.server : tokens.agent)}`,
    ...(n.role === "server" ? [`agent-token: ${q(tokens.agent)}`, "tls-san:", ...sans.map(s => `  - ${q(s)}`)] : []),
    `node-name: ${q(n.name)}`, `node-ip: ${q(n.ip)}`,
  ].join("\n") + "\n"
}

export const NO_INTERNET = 40

/** 설치 전 준비: 첫 부팅 설정이 끝나기를 기다리고, 바깥에서 설치 파일을 받을 수 있는지 봄 */
export const prepareScript = () => `set -u
timeout 600 cloud-init status --wait >/dev/null 2>&1 || true
command -v curl >/dev/null || apt-get -o DPkg::Lock::Timeout=300 update -qq >&2 && command -v curl >/dev/null || apt-get -o DPkg::Lock::Timeout=300 install -y -qq curl >&2
ok=0; for i in 1 2 3 4 5 6; do if curl -fsSL --max-time 15 -o /dev/null https://get.k3s.io; then ok=1; break; fi; sleep 5; done
[ $ok = 1 ] || exit ${NO_INTERNET}
export DEBIAN_FRONTEND=noninteractive
{ apt-get -o DPkg::Lock::Timeout=300 update -qq && apt-get -o DPkg::Lock::Timeout=300 install -y -qq qemu-guest-agent && systemctl start qemu-guest-agent; } >/dev/null 2>&1 || true
exit 0
`

/** k3s 설치. 설치 스크립트가 받은 파일의 해시를 확인함. 다시 돌려도 같은 결과 */
export function installScript(role: Role, config: string, version: string, manifest?: string): string {
  if (version !== "stable" && !VERSION.test(version)) throw new Error("version")

  return `set -euo pipefail
umask 077
mkdir -p /etc/rancher/k3s
cat > /etc/rancher/k3s/config.yaml <<'MOAVI_EOF'
${config}MOAVI_EOF
${manifest ? `mkdir -p /var/lib/rancher/k3s/server/manifests
cat > /var/lib/rancher/k3s/server/manifests/moavi-kube-vip.yaml <<'MOAVI_EOF'
${manifest}MOAVI_EOF
` : ""}f=$(mktemp)
curl -fsSL --retry 3 --max-time 60 -o "$f" https://get.k3s.io
${version === "stable" ? "INSTALL_K3S_CHANNEL=stable" : `INSTALL_K3S_VERSION='${version}'`} INSTALL_K3S_EXEC=${role === "server" ? "server" : "agent"} sh "$f" >&2
rm -f "$f"
echo "MOAVI_VERSION=$(/usr/local/bin/k3s --version | awk 'NR==1{print $3}')"
`
}

/** Ready 인 노드 이름 */
export const READY_SCRIPT = `/usr/local/bin/k3s kubectl get nodes --no-headers 2>/dev/null | awk '$2 ~ /^Ready/ {print "MOAVI_READY=" $1}'\n`

/** MOAVI 가 쓸 계정: 만료되지 않는 서비스 계정 토큰 (k3s 관리자 인증서는 1년 뒤 만료됨) */
export const ACCOUNT_SCRIPT = `set -euo pipefail
k="/usr/local/bin/k3s kubectl"
$k apply -f - >&2 <<'MOAVI_EOF'
apiVersion: v1
kind: ServiceAccount
metadata: { name: moavi, namespace: kube-system }
---
apiVersion: rbac.authorization.k8s.io/v1
kind: ClusterRoleBinding
metadata: { name: moavi }
roleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: cluster-admin }
subjects: [{ kind: ServiceAccount, name: moavi, namespace: kube-system }]
---
apiVersion: v1
kind: Secret
metadata: { name: moavi-token, namespace: kube-system, annotations: { kubernetes.io/service-account.name: moavi } }
type: kubernetes.io/service-account-token
MOAVI_EOF
for i in $(seq 30); do t=$($k -n kube-system get secret moavi-token -o jsonpath='{.data.token}' || true); [ -n "$t" ] && break; sleep 1; done
[ -n "$t" ]
echo "MOAVI_TOKEN=$t"
echo "MOAVI_CA=$($k -n kube-system get secret moavi-token -o jsonpath='{.data.ca\\.crt}')"
`

/** 스크립트가 MOAVI_이름=값 으로 내보낸 것 */
export const outputs = (out: string, key: string): string[] => [...out.matchAll(/^MOAVI_([A-Z]+)=(.*)$/gm)].filter(m => m[1] === key).map(m => m[2].trim())
