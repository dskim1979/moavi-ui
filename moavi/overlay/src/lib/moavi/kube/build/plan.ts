// MOAVI 쿠버네티스 만들기 — 계획: 입력 검사, 서버에 나누기, 노드에 넣을 설정. 화면과 서버가 함께 씀 (Node 전용 모듈을 쓰지 않음)
//  셸 스크립트에 들어가는 값은 모두 여기서 글자 종류를 확인한 것만 (주소·이름·버전·토큰)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { z } from "zod"
import { distOf, DISTROS, K3S, type Dist } from "./distro"
import { auditFiles, KUBELET_ARGS, manifestPerms, serverConfig } from "./harden"

export type Role = "server" | "worker"
export interface PlanNode { name: string; role: Role; host: string; vmid: number; ip: string }
export interface Host { name: string; online: boolean; free: number; cores: number; image: boolean }
export interface NodeSize { cores: number; memory: number; disk: number }

/** 노드에 쓰는 운영체제 (템플릿 카탈로그의 이름) */
export const IMAGES: [string, string][] = [["ubuntu-2404", "Ubuntu 24.04 LTS"], ["ubuntu-2604", "Ubuntu 26.04 LTS"], ["debian-13", "Debian 13"]]
/** 아코디언을 설치할 서버로 고를 수 있는 운영체제. 매뉴얼의 예시는 Rocky 9 */
export const ACCORDION_IMAGES: [string, string][] = [["rocky-9", "Rocky Linux 9"], ["ubuntu-2404", "Ubuntu 24.04 LTS"]]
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
/** k3s 버전 (설치 묶음은 k3s 만) */
export const VERSION = K3S.version
/** 어느 배포판이든 */
export const ANY_VERSION = /^v1\.\d{1,3}\.\d{1,3}\+(k3s|rke2r)\d{1,2}$/
export const SSH_KEY = /^(ssh-ed25519|ssh-rsa|ecdsa-sha2-nistp(256|384|521)) [A-Za-z0-9+/]{40,2000}={0,3}( [\w.@-]{1,100})?$/

/** 사내 이미지 저장소: 노드가 바깥 레지스트리 대신 여기서 받음. 주소 뒤에 경로를 적으면 이미지 이름 앞에 붙임 (Harbor 프로젝트) */
export const mirrorInput = z.object({
  url: z.string().max(300).regex(/^https:\/\/[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?(\/[a-z0-9][a-z0-9._-]*)*$/),
  username: z.string().max(200).regex(/^[\x21-\x7e]*$/), password: z.string().max(500).regex(/^[\x21-\x7e]*$/),
  ca: z.string().max(64 * 1024).regex(/^-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s-]+-----END CERTIFICATE-----\s*$/).nullish(),
})
export type Mirror = z.infer<typeof mirrorInput>

const base = z.object({
  name: label, connectionId: z.string().min(1).max(64), image: z.enum([...new Set([...IMAGES, ...ACCORDION_IMAGES].map(i => i[0]))] as [string, ...string[]]), storage: pve, bridge: pve,
  vlan: z.number().int().min(1).max(4094).nullish(), gateway: ip, prefix: z.number().int().min(8).max(30), dns: z.array(ip).min(1).max(3),
  vip: ip.nullish(), version: z.union([z.literal("stable"), z.string().regex(ANY_VERSION)]),
  /** 없으면 k3s */
  distro: z.enum(DISTROS).optional(), sshKey: z.string().regex(SSH_KEY).nullish(),
  /** 노드가 인터넷에 나갈 수 없음: MOAVI 에 올려 둔 설치 묶음을 보내 설치 */
  offline: z.boolean().optional(),
  /** 인터넷 없는 곳에서: 설치 묶음에 든 Velero(백업)를 함께 설치. 인터넷이 되면 앱 목록(apps)으로 설치함 */
  velero: z.boolean().optional(),
  /** VM 만 만들고 쿠버네티스는 맨텍 아코디언의 설치 화면이 깖 */
  purpose: z.literal("accordion").optional(),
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
  if (v.offline && v.version === "stable") ctx.addIssue({ code: "custom", message: "offlineVersion" })
  if (v.version !== "stable" && !distOf(v).version.test(v.version)) ctx.addIssue({ code: "custom", message: "versionDistro" })
  if (v.purpose === "accordion") {
    // 설치 화면이 접속할 사용자의 키. MOAVI 의 키는 밖으로 내보내지 않음
    if (!v.sshKey) ctx.addIssue({ code: "custom", message: "needKey" })
    if (!v.nodes.some(n => n.role === "worker")) ctx.addIssue({ code: "custom", message: "needWorker" })
  } else if (!IMAGES.some(i => i[0] === v.image)) ctx.addIssue({ code: "custom", message: "image" })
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

/** /etc/rancher/<배포판>/config.yaml. join 이 없으면 첫 관리 노드 (RKE2 는 처음부터 etcd 라 cluster-init 이 없음) */
export function nodeConfig(n: PlanNode, vip: string | null | undefined, tokens: Tokens, join?: string, d: Dist = K3S): string {
  const sans = n.role === "server" ? [n.ip, ...(vip ? [vip] : [])] : []

  return [
    ...(join ? [`server: ${q(`https://${join}:${d.join}`)}`] : d.id === "k3s" ? ["cluster-init: true"] : []),
    `token: ${q(n.role === "server" ? tokens.server : tokens.agent)}`,
    ...(n.role === "server" ? [`agent-token: ${q(tokens.agent)}`, "tls-san:", ...sans.map(s => `  - ${q(s)}`), ...serverConfig(d)] : []),
    `node-name: ${q(n.name)}`, `node-ip: ${q(n.ip)}`,
    "kubelet-arg:", ...KUBELET_ARGS.map(a => `  - ${q(a)}`),
  ].join("\n") + "\n"
}

export const NO_INTERNET = 40

/** 설치 묶음을 노드에 내려놓는 곳과, 묶음에 든 파일 */
export const DROP = "/var/lib/moavi"
export const BUNDLE_FILES = ["install.sh", "k3s", "images.tar.zst", "kube-vip.tar"] as const
/** RKE2 묶음: 공식 설치 스크립트가 INSTALL_RKE2_ARTIFACT_PATH 로 쓰는 파일(설치 파일·해시 목록) + 기본 부품·네트워크(canal) 이미지 */
export const RKE2_IMAGES = ["rke2-images-core.linux-amd64.tar.zst", "rke2-images-canal.linux-amd64.tar.zst"] as const
export const RKE2_BUNDLE_FILES = ["install.sh", "rke2.linux-amd64.tar.gz", "sha256sum-amd64.txt", ...RKE2_IMAGES, "kube-vip.tar"] as const
export const bundleFiles = (d: Dist): readonly string[] => (d.id === "rke2" ? RKE2_BUNDLE_FILES : BUNDLE_FILES)
/** 묶음에 있으면 함께 쓰는 것: Velero 이미지(노드가 뜰 때 읽음)와 차트(MOAVI 가 설치). 없는 옛 묶음도 그대로 됨 */
export const VELERO_IMAGES = "velero.tar"
export const VELERO_CHART = "velero-chart.tgz"
export const VELERO_FILES = [VELERO_IMAGES, VELERO_CHART] as const
/** MetalLB 이미지(외부 주소)와 차트: 인터넷 없는 클러스터에서 외부 주소를 정할 때 씀 */
export const METALLB_IMAGES = "metallb.tar"
export const METALLB_CHART = "metallb-chart.tgz"
export const METALLB_FILES = [METALLB_IMAGES, METALLB_CHART] as const
/** 함께 보낸 이미지가 있으면 노드가 뜰 때 읽는 폴더로 */
const veleroImages = (dir: string) => [VELERO_IMAGES, METALLB_IMAGES].map(f => `[ ! -f ${f} ] || mv -f ${f} ${dir}/agent/images/${f}
`).join("")
const place = (vip: boolean) => `cd ${DROP}
mkdir -p /var/lib/rancher/k3s/agent/images
install -m 0755 k3s /usr/local/bin/k3s
mv -f images.tar.zst /var/lib/rancher/k3s/agent/images/k3s-airgap-images-amd64.tar.zst
${vip ? "mv -f kube-vip.tar /var/lib/rancher/k3s/agent/images/kube-vip.tar\n" : ""}${veleroImages("/var/lib/rancher/k3s")}rm -f k3s
`
/** RKE2 묶음에서: 이미지는 RKE2 가 뜰 때 읽는 폴더로, 설치 파일은 공식 스크립트가 해시를 확인하고 깖 */
const rke2Offline = (role: Role, vip: boolean, d: Dist) => `cd ${DROP}
mkdir -p ${d.data}/agent/images
mv -f ${RKE2_IMAGES.join(" ")} ${d.data}/agent/images/
${vip ? `mv -f kube-vip.tar ${d.data}/agent/images/kube-vip.tar\n` : ""}${veleroImages(d.data)}INSTALL_RKE2_ARTIFACT_PATH=${DROP} INSTALL_RKE2_TYPE=${role === "server" ? "server" : "agent"} sh ${DROP}/install.sh >&2
rm -f rke2.linux-amd64.tar.gz
`
/** 받아 온 설치 스크립트로 설치하거나 올림. 묶음에서 설치하면 내려받지 않음
 *  RKE2 의 설치 스크립트는 파일만 놓고 서비스를 켜지 않음: 켜고 다시 시작 (올릴 때도 새 파일로 다시 뜨게) */
const install = (role: Role, version: string, offline: boolean, vip: boolean, d: Dist = K3S) => d.id === "rke2" ? `${offline ? rke2Offline(role, vip, d) : `f=$(mktemp)
curl -fsSL --retry 3 --max-time 60 -o "$f" ${d.get}
${version === "stable" ? "INSTALL_RKE2_CHANNEL=stable" : `INSTALL_RKE2_VERSION='${version}'`} INSTALL_RKE2_TYPE=${role === "server" ? "server" : "agent"} sh "$f" >&2
rm -f "$f"
`}${role === "server" ? manifestPerms(d) : ""}systemctl enable ${d.unit[role]} >&2
systemctl restart ${d.unit[role]}
` : offline ? `${place(vip)}INSTALL_K3S_SKIP_DOWNLOAD=true INSTALL_K3S_FORCE_RESTART=true INSTALL_K3S_EXEC=${role === "server" ? "server" : "agent"} sh ${DROP}/install.sh >&2
` : `f=$(mktemp)
curl -fsSL --retry 3 --max-time 60 -o "$f" https://get.k3s.io
${version === "stable" ? "INSTALL_K3S_CHANNEL=stable" : `INSTALL_K3S_VERSION='${version}'`} INSTALL_K3S_EXEC=${role === "server" ? "server" : "agent"} sh "$f" >&2
rm -f "$f"
`
const sayVersion = (d: Dist) => `echo "MOAVI_VERSION=$(${d.bin} --version | awk 'NR==1{print $3}')"\n`
/** pin: 정한 버전이어야 함 (묶음·올리기) */
const checked = (version: string, pin: boolean, d: Dist) => { if (!d.version.test(version) && (pin || version !== "stable")) throw new Error("version") }

const REGISTRIES = ["docker.io", "ghcr.io", "quay.io", "registry.k8s.io", "gcr.io", "public.ecr.aws"]
/** /etc/rancher/<배포판>/registries.yaml (k3s·RKE2 같은 형식) */
export function registriesConfig(m: Mirror, d: Dist = K3S): string {
  const u = new URL(m.url)
  const path = u.pathname.replace(/^\/|\/$/g, "")
  const auth = m.username ? { auth: { username: m.username, password: m.password } } : {}
  const tls = m.ca ? { tls: { ca_file: mirrorCa(d) } } : {}

  // JSON 은 YAML 이기도 함
  return JSON.stringify({ mirrors: Object.fromEntries(REGISTRIES.map(r => [r, { endpoint: [u.origin], ...(path ? { rewrite: { "^(.*)$": `${path}/$1` } } : {}) }])), ...(m.username || m.ca ? { configs: { [u.host]: { ...auth, ...tls } } } : {}) }, null, 1) + "\n"
}
const mirrorCa = (d: Dist) => `${d.etc}/moavi-registry-ca.crt`
const registries = (m: Mirror, d: Dist) => `${m.ca ? `cat > ${mirrorCa(d)} <<'MOAVI_EOF'\n${m.ca.trim()}\nMOAVI_EOF\n` : ""}cat > ${d.etc}/registries.yaml <<'MOAVI_EOF'
${registriesConfig(m, d)}MOAVI_EOF
`

/** 설치 전 준비: 첫 부팅 설정이 끝나기를 기다리고, 바깥에서 설치 파일을 받을 수 있는지 봄 */
export const prepareScript = (offline = false, d: Dist = K3S) => offline ? `set -u
timeout 600 cloud-init status --wait >/dev/null 2>&1 || true
mkdir -p ${DROP} && chmod 700 ${DROP}
` : `set -u
timeout 600 cloud-init status --wait >/dev/null 2>&1 || true
command -v curl >/dev/null || apt-get -o DPkg::Lock::Timeout=300 update -qq >&2 && command -v curl >/dev/null || apt-get -o DPkg::Lock::Timeout=300 install -y -qq curl >&2
ok=0; for i in 1 2 3 4 5 6; do if curl -fsSL --max-time 15 -o /dev/null ${d.get}; then ok=1; break; fi; sleep 5; done
[ $ok = 1 ] || exit ${NO_INTERNET}
export DEBIAN_FRONTEND=noninteractive
{ apt-get -o DPkg::Lock::Timeout=300 update -qq && apt-get -o DPkg::Lock::Timeout=300 install -y -qq qemu-guest-agent && systemctl start qemu-guest-agent; } >/dev/null 2>&1 || true
exit 0
`

/** 아코디언용 서버: 첫 부팅을 기다리고 인벤토리에 적을 네트워크 장치 이름을 알아냄. 설치는 하지 않음 */
export const NIC_SCRIPT = `set -u
timeout 600 cloud-init status --wait >/dev/null 2>&1 || true
{ command -v qemu-ga || { command -v dnf && timeout 300 dnf install -y -q qemu-guest-agent || timeout 300 apt-get install -y -qq qemu-guest-agent; systemctl enable --now qemu-guest-agent; }; } >/dev/null 2>&1 || true
echo "MOAVI_NIC=$(ip -o -4 route show default | awk '{for (i = 1; i < NF; i++) if ($i == "dev") print $(i + 1)}' | head -n 1)"
`

/** k3s·RKE2 설치. 설치 스크립트가 받은 파일의 해시를 확인함. 다시 돌려도 같은 결과 */
export function installScript(role: Role, config: string, version: string, o: { manifest?: string; mirror?: Mirror; offline?: boolean; distro?: Dist } = {}): string {
  const d = o.distro ?? K3S
  checked(version, !!o.offline, d)

  return `set -euo pipefail
umask 077
mkdir -p ${d.etc}
cat > ${d.etc}/config.yaml <<'MOAVI_EOF'
${config}MOAVI_EOF
${role === "server" ? auditFiles(d) : ""}${o.mirror ? registries(o.mirror, d) : ""}${o.manifest ? `mkdir -p ${d.data}/server/manifests
cat > ${d.data}/server/manifests/moavi-kube-vip.yaml <<'MOAVI_EOF'
${o.manifest}MOAVI_EOF
` : ""}${install(role, version, !!o.offline, role === "server", d)}${sayVersion(d)}`
}

/** 설정은 그대로 두고 k3s 만 새 버전으로. 서비스가 다시 시작하는 동안에도 앱의 컨테이너는 계속 돎 */
export function upgradeScript(role: Role, version: string, offline: boolean, d: Dist = K3S): string {
  checked(version, true, d)

  return `set -euo pipefail
umask 077
${install(role, version, offline, role === "server", d)}${sayVersion(d)}`
}

/** Ready 인 노드 이름 */
export const readyScript = (d: Dist) => `${d.kubectl} get nodes --no-headers 2>/dev/null | awk '$2 ~ /^Ready/ {print "MOAVI_READY=" $1}'\n`
export const READY_SCRIPT = readyScript(K3S)

/** MOAVI 가 쓸 계정: 만료되지 않는 서비스 계정 토큰 (k3s·RKE2 관리자 인증서는 1년 뒤 만료됨) */
export const accountScript = (d: Dist) => `set -euo pipefail
k="${d.kubectl}"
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
export const ACCOUNT_SCRIPT = accountScript(K3S)

/** 스크립트가 MOAVI_이름=값 으로 내보낸 것 */
export const outputs = (out: string, key: string): string[] => [...out.matchAll(/^MOAVI_([A-Z]+)=(.*)$/gm)].filter(m => m[1] === key).map(m => m[2].trim())
