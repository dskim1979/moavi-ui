// MOAVI 데모 — 쿠버네티스 화면용 가짜 응답 (실제 클러스터 없이 모든 탭이 열리게)
//  - moaviDemo.ts 의 moaviDemoResponse() 가 GET /api/v1/moavi/kube/** 를 여기로 넘김 (바꾸는 요청은 그쪽에서 막힘)
//  - 응답 모양은 실제 경로와 같음: { data: … } (components/moavi/kube/shared.tsx api())
//  - 노드 이름 = 데모 인벤토리의 VM 이름 (k8s-master-01 …, dev-env-01 …) → 서버 연결·'멈추면?'·VM 백업이 인벤토리와 맞음
//
//  클러스터 셋
//   · 운영 쿠버네티스 (RKE2) — MOAVI 로 만든 클러스터: 제어 노드 3 + 작업 노드 9, 쇼핑몰·결제·모니터링 앱, 문제 몇 개
//   · 개발 k3s — 서버 1 + 에이전트 2 (제어 노드 하나라 '제어 노드 한 대' 위험 표시)
//   · 대외 서비스 (관리형) — 조회 전용, VM 연결 없음
import { NextResponse } from 'next/server'
import { lossOf, type NodePlace } from '@/lib/moavi/kube/placement'
import { buildOf, chartsOf, dropMade, isDone, madeOf, startMade, versionOf, type Made } from './kubeMade' // '새로 만들기' 를 끝까지

const HDR = { 'Cache-Control': 'no-store' }
const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: HDR })
const ok = (data: any) => json({ data })
const isEn = (req: Request) => /(?:^|;\s*)NEXT_LOCALE=en(?:;|$)/.test(req.headers.get('cookie') || '')

const now = () => Date.now()
const ago = (min: number) => new Date(now() - min * 60_000).toISOString()
const ahead = (days: number) => new Date(now() + days * 86_400_000).toISOString()
const GiB = 1024 ** 3
/** 매일 2시 백업 이름 (n 일 전) — 날짜가 늘 오늘 기준 */
const daily = (n: number) => `daily-${new Date(now() - n * 86_400_000).toISOString().slice(0, 10).replace(/-/g, '')}`

// ---------------------------------------------------------------- 클러스터와 노드
const PVE = 'demo-pve-cluster-001'
const PVE_NAME = '○○시청 운영 클러스터'

type NodeDef = { name: string; cp: boolean; vmid?: number; host?: string; cpu: number; memGi: number; ip: string; status?: 'Ready' | 'NotReady'; pressures?: string[]; use: [number, number] }
type ClusterDef = {
  id: string; name: string; server: string; version: string; distro: 'rke2' | 'k3s' | 'eks'; readOnly: boolean; podAccess: boolean
  connectionIds: string[]; nodes: NodeDef[]; createdDays: number
  /** 방문자가 데모에서 방금 만든 것 */
  made?: Made
}

const PROD: ClusterDef = {
  id: 'demo-k8s-prod', name: '운영 쿠버네티스', server: 'https://10.10.20.10:6443', version: 'v1.31.4+rke2r1', distro: 'rke2', readOnly: false, podAccess: true,
  connectionIds: [PVE], createdDays: 142,
  nodes: [
    { name: 'k8s-master-01', cp: true, vmid: 208, host: 'pve-node-08', cpu: 4, memGi: 8, ip: '10.10.20.11', use: [31, 58] },
    { name: 'k8s-master-02', cp: true, vmid: 209, host: 'pve-node-10', cpu: 4, memGi: 8, ip: '10.10.20.12', use: [27, 55] },
    { name: 'k8s-master-03', cp: true, vmid: 210, host: 'pve-node-02', cpu: 4, memGi: 8, ip: '10.10.20.13', use: [29, 61] },
    { name: 'k8s-worker-01', cp: false, vmid: 211, host: 'pve-node-01', cpu: 8, memGi: 32, ip: '10.10.20.21', use: [46, 63] },
    { name: 'k8s-worker-02', cp: false, vmid: 212, host: 'pve-node-12', cpu: 8, memGi: 32, ip: '10.10.20.22', use: [52, 70] },
    { name: 'k8s-worker-03', cp: false, vmid: 213, host: 'pve-node-02', cpu: 8, memGi: 32, ip: '10.10.20.23', use: [38, 57] },
    { name: 'k8s-worker-04', cp: false, vmid: 214, host: 'pve-node-12', cpu: 8, memGi: 32, ip: '10.10.20.24', use: [61, 74] },
    { name: 'k8s-worker-05', cp: false, vmid: 215, host: 'pve-node-08', cpu: 8, memGi: 32, ip: '10.10.20.25', use: [44, 59] },
    { name: 'k8s-worker-06', cp: false, vmid: 216, host: 'pve-node-01', cpu: 8, memGi: 32, ip: '10.10.20.26', use: [35, 52] },
    { name: 'k8s-worker-07', cp: false, vmid: 265, host: 'pve-node-09', cpu: 8, memGi: 32, ip: '10.10.20.27', use: [72, 81], pressures: ['DiskPressure'] },
    { name: 'k8s-worker-08', cp: false, vmid: 266, host: 'pve-node-07', cpu: 8, memGi: 32, ip: '10.10.20.28', use: [41, 66] },
    { name: 'k8s-worker-09', cp: false, vmid: 267, host: 'pve-node-12', cpu: 8, memGi: 32, ip: '10.10.20.29', use: [33, 48] },
  ],
}
const DEV: ClusterDef = {
  id: 'demo-k8s-dev', name: '개발 k3s', server: 'https://10.10.30.10:6443', version: 'v1.31.4+k3s1', distro: 'k3s', readOnly: false, podAccess: true,
  connectionIds: [PVE], createdDays: 61,
  nodes: [
    { name: 'dev-env-01', cp: true, vmid: 221, host: 'pve-node-04', cpu: 4, memGi: 16, ip: '10.10.30.11', use: [22, 47] },
    { name: 'dev-env-02', cp: false, vmid: 222, host: 'pve-node-11', cpu: 4, memGi: 16, ip: '10.10.30.12', use: [37, 55] },
    { name: 'dev-env-03', cp: false, vmid: 223, host: 'pve-node-05', cpu: 4, memGi: 16, ip: '10.10.30.13', use: [18, 39] },
  ],
}
const EDGE: ClusterDef = {
  id: 'demo-k8s-edge', name: '대외 서비스 (관리형)', server: 'https://3F2A9C.gr7.ap-northeast-2.eks.amazonaws.com', version: 'v1.30.6-eks-7f9249a', distro: 'eks', readOnly: true, podAccess: false,
  connectionIds: [], createdDays: 33,
  nodes: [
    { name: 'ip-172-31-10-41.ap-northeast-2.compute.internal', cp: false, cpu: 4, memGi: 16, ip: '172.31.10.41', use: [48, 62] },
    { name: 'ip-172-31-22-17.ap-northeast-2.compute.internal', cp: false, cpu: 4, memGi: 16, ip: '172.31.22.17', use: [53, 68] },
    { name: 'ip-172-31-35-88.ap-northeast-2.compute.internal', cp: false, cpu: 4, memGi: 16, ip: '172.31.35.88', use: [39, 57] },
  ],
}
const CLUSTERS = [PROD, DEV, EDGE]

/** 쿠버네티스 노드 VM 의 IP (VMID → IP) — 네트워크 구성·IP·MAC 관리와 맞춤 */
export const kubeNodeIps = (): Record<number, string> =>
  Object.fromEntries(CLUSTERS.flatMap(c => c.nodes.filter(n => n.vmid).map(n => [n.vmid as number, n.ip])))

/** 이 방문자가 만든 것. 요청마다 kubeDemoResponse 가 정함 (응답은 기다림 없이 만들어지므로 다른 방문자의 것과 섞이지 않음) */
let made: Made[] = []
const clusterOf = (m: Made): ClusterDef => {
  const v = m.input
  return {
    id: m.clusterId, name: v.name, server: `https://${v.vip || v.nodes[0].ip}:6443`, version: versionOf(v), distro: v.distro ?? 'k3s', readOnly: false, podAccess: true,
    connectionIds: [v.connectionId], createdDays: (Date.now() - m.at) / 86_400_000, made: m,
    nodes: v.nodes.map((n, i) => { const cp = n.role === 'server', size = cp ? v.serverSize : v.workerSize; return { name: n.name, cp, vmid: n.vmid, host: n.host, cpu: size.cores, memGi: Math.round(size.memory / 1024), ip: n.ip, use: [(cp ? 14 : 8) + (i % 3), (cp ? 33 : 21) + (i % 4)] as [number, number] } }),
  }
}
const all = (): ClusterDef[] => [...CLUSTERS, ...made.filter(m => !m.input.purpose && isDone(m)).map(clusterOf)]
const byId = (id: string) => all().find(c => c.id === id)

// ---------------------------------------------------------------- 앱(워크로드)
type AppDef = { kind: 'Deployment' | 'StatefulSet' | 'DaemonSet'; ns: string; name: string; want: number; bad?: number; pin?: string[]; image: string; chart?: string; cpu: number; mem: number; port?: number; ingress?: string }
const PROD_APPS: AppDef[] = [
  { kind: 'Deployment', ns: 'shop', name: 'storefront', want: 4, image: 'harbor.city.go.kr/shop/storefront:2.14.3', cpu: 0.25, mem: 512, port: 8080, ingress: 'shop.city.go.kr' },
  { kind: 'Deployment', ns: 'shop', name: 'catalog-api', want: 3, image: 'harbor.city.go.kr/shop/catalog-api:1.9.0', cpu: 0.5, mem: 768, port: 8080 },
  { kind: 'Deployment', ns: 'shop', name: 'order-worker', want: 2, bad: 1, image: 'harbor.city.go.kr/shop/order-worker:1.9.0', cpu: 0.5, mem: 1024 },
  { kind: 'StatefulSet', ns: 'shop', name: 'redis', want: 3, image: 'valkey/valkey:8.0.2', cpu: 0.25, mem: 1024, port: 6379 },
  { kind: 'Deployment', ns: 'payment', name: 'payment-api', want: 3, pin: ['k8s-worker-02', 'k8s-worker-04', 'k8s-worker-09'], image: 'harbor.city.go.kr/pay/payment-api:3.2.1', cpu: 0.5, mem: 1024, port: 8443, ingress: 'pay.city.go.kr' },
  { kind: 'StatefulSet', ns: 'payment', name: 'postgres', want: 3, bad: 1, image: 'ghcr.io/cloudnative-pg/postgresql:16.6', cpu: 1, mem: 4096, port: 5432 },
  { kind: 'Deployment', ns: 'portal', name: 'civil-portal', want: 3, image: 'harbor.city.go.kr/portal/civil-portal:5.0.7', cpu: 0.5, mem: 1024, port: 8080, ingress: 'www.city.go.kr' },
  { kind: 'Deployment', ns: 'portal', name: 'search', want: 2, image: 'harbor.city.go.kr/portal/search:latest', cpu: 1, mem: 2048, port: 9200 },
  { kind: 'StatefulSet', ns: 'monitoring', name: 'prometheus-monitoring-kube-prometheus-prometheus', want: 1, image: 'quay.io/prometheus/prometheus:v3.1.0', chart: 'kube-prometheus-stack', cpu: 1, mem: 6144, port: 9090 },
  { kind: 'Deployment', ns: 'monitoring', name: 'monitoring-grafana', want: 1, image: 'docker.io/grafana/grafana:11.4.0', chart: 'kube-prometheus-stack', cpu: 0.25, mem: 512, port: 3000, ingress: 'grafana.k8s.city.go.kr' },
  { kind: 'DaemonSet', ns: 'monitoring', name: 'monitoring-prometheus-node-exporter', want: 12, image: 'quay.io/prometheus/node-exporter:v1.8.2', chart: 'kube-prometheus-stack', cpu: 0.05, mem: 64 },
  { kind: 'Deployment', ns: 'ingress-nginx', name: 'ingress-nginx-controller', want: 2, image: 'registry.k8s.io/ingress-nginx/controller:v1.12.0', cpu: 0.5, mem: 512, port: 443 },
  { kind: 'Deployment', ns: 'cert-manager', name: 'cert-manager', want: 1, image: 'quay.io/jetstack/cert-manager-controller:v1.16.2', cpu: 0.1, mem: 128 },
  { kind: 'Deployment', ns: 'velero', name: 'velero', want: 1, image: 'velero/velero:v1.15.1', cpu: 0.25, mem: 256 },
  { kind: 'Deployment', ns: 'argocd', name: 'argocd-server', want: 2, image: 'quay.io/argoproj/argocd:v2.13.3', chart: 'argo-cd', cpu: 0.25, mem: 256, port: 8080 },
  { kind: 'Deployment', ns: 'trivy-system', name: 'trivy-operator', want: 1, image: 'aquasec/trivy-operator:0.24.1', chart: 'trivy-operator', cpu: 0.25, mem: 512 },
  { kind: 'Deployment', ns: 'kube-system', name: 'coredns', want: 2, image: 'rancher/hardened-coredns:v1.12.0', cpu: 0.1, mem: 128, port: 53 },
  { kind: 'Deployment', ns: 'kube-system', name: 'metrics-server', want: 1, image: 'rancher/hardened-k8s-metrics-server:v0.7.2', cpu: 0.1, mem: 128 },
]
const DEV_APPS: AppDef[] = [
  { kind: 'Deployment', ns: 'dev', name: 'storefront', want: 1, image: 'harbor.city.go.kr/shop/storefront:2.15.0-rc1', cpu: 0.25, mem: 512, port: 8080, ingress: 'shop.dev.city.go.kr' },
  { kind: 'Deployment', ns: 'dev', name: 'catalog-api', want: 1, image: 'harbor.city.go.kr/shop/catalog-api:1.10.0-rc2', cpu: 0.25, mem: 512, port: 8080 },
  { kind: 'StatefulSet', ns: 'dev', name: 'postgres', want: 1, image: 'postgres:16.6', cpu: 0.5, mem: 1024, port: 5432 },
  { kind: 'Deployment', ns: 'ci', name: 'gitea', want: 1, image: 'gitea/gitea:1.23.1', chart: 'gitea', cpu: 0.25, mem: 512, port: 3000, ingress: 'git.dev.city.go.kr' },
  { kind: 'Deployment', ns: 'ci', name: 'jenkins', want: 1, image: 'jenkins/jenkins:2.479.3-lts', chart: 'jenkins', cpu: 1, mem: 2048, port: 8080 },
  { kind: 'Deployment', ns: 'kube-system', name: 'coredns', want: 1, image: 'rancher/mirrored-coredns-coredns:1.12.0', cpu: 0.1, mem: 128, port: 53 },
  { kind: 'Deployment', ns: 'kube-system', name: 'traefik', want: 1, image: 'rancher/mirrored-library-traefik:3.1.6', cpu: 0.1, mem: 128, port: 443 },
  { kind: 'Deployment', ns: 'kube-system', name: 'metrics-server', want: 1, image: 'rancher/mirrored-metrics-server:v0.7.2', cpu: 0.1, mem: 128 },
]
const EDGE_APPS: AppDef[] = [
  { kind: 'Deployment', ns: 'public', name: 'open-api-gateway', want: 3, image: '123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/open-api:4.2.0', cpu: 0.5, mem: 1024, port: 8080, ingress: 'api.city.go.kr' },
  { kind: 'Deployment', ns: 'public', name: 'notice-board', want: 2, image: '123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/notice:1.3.2', cpu: 0.25, mem: 512, port: 8080 },
  { kind: 'Deployment', ns: 'kube-system', name: 'coredns', want: 2, image: '602401143452.dkr.ecr.ap-northeast-2.amazonaws.com/eks/coredns:v1.11.3', cpu: 0.1, mem: 128, port: 53 },
]
/** 갓 만든 클러스터: 기본 부품과 함께 고른 앱만 */
const madeApps = (m: Made): AppDef[] => [
  ...DEV_APPS.filter(a => a.ns === 'kube-system' && (m.input.distro !== 'rke2' || a.name !== 'traefik')),
  ...chartsOf(m).map((a): AppDef => ({ kind: 'Deployment', ns: a.namespace, name: a.release, want: 1, image: `${a.chart}:${a.version}`, chart: a.chart, cpu: 0.2, mem: 256 })),
]
const appsOf = (c: ClusterDef) => (c.made ? madeApps(c.made) : c === PROD ? PROD_APPS : c === DEV ? DEV_APPS : EDGE_APPS)
const SYSTEM_NS = /^(kube-(system|public|node-lease|flannel)|.*-system|tigera-operator|local-path-storage)$/

const workers = (c: ClusterDef) => { const w = c.nodes.filter(n => !n.cp); return w.length ? w : c.nodes }
/** 앱의 파드가 놓인 노드 — 결정적으로 (같은 화면을 다시 열어도 같은 배치) */
function podsOf(c: ClusterDef, a: AppDef): { name: string; node: string; ok: boolean }[] {
  const pool = a.kind === 'DaemonSet' ? c.nodes : workers(c)
  const seed = [...a.name].reduce((s, ch) => s + ch.charCodeAt(0), 0)
  const n = a.kind === 'DaemonSet' ? pool.length : a.want
  return Array.from({ length: n }, (_, i) => {
    const node = a.pin?.[i] ?? (a.kind === 'DaemonSet' ? pool[i].name : pool[(seed + i * 5) % pool.length].name)
    const suffix = a.kind === 'StatefulSet' ? String(i) : a.kind === 'DaemonSet' ? (seed * 31 + i * 7919).toString(36).slice(-5) : `${(seed * 97).toString(36).slice(-6)}-${(seed * 13 + i * 104729).toString(36).slice(-5)}`
    return { name: `${a.name}-${suffix}`, node, ok: !(a.bad && i === n - 1) }
  })
}

const levelOfApp = (a: AppDef) => (a.bad ? (a.bad >= a.want ? 'bad' : 'warn') : 'ok')

function problemsOf(c: ClusterDef) {
  const out: any[] = []
  if (c === PROD) {
    const pg = podsOf(c, PROD_APPS[5]).at(-1)!
    out.push({ level: 'bad', kind: 'Pod', namespace: 'payment', name: pg.name, reason: 'CrashLoopBackOff', message: 'back-off 5m0s restarting failed container=postgres', since: ago(47), count: 1, node: pg.node, container: 'postgres', restarts: 14, owner: { kind: 'StatefulSet', name: 'postgres' } })
    const ow = podsOf(c, PROD_APPS[2]).at(-1)!
    out.push({ level: 'warn', kind: 'Pod', namespace: 'shop', name: ow.name, reason: 'ImagePullBackOff', message: 'Back-off pulling image "harbor.city.go.kr/shop/order-worker:1.9.0"', since: ago(12), count: 1, node: ow.node, container: 'order-worker', restarts: 0, owner: { kind: 'Deployment', name: 'order-worker' } })
    out.push({ level: 'warn', kind: 'Node', name: 'k8s-worker-07', reason: 'DiskPressure', message: '노드 디스크 사용량 87% — 이미지 정리가 필요합니다', since: ago(95) })
  }
  return out
}

// ---------------------------------------------------------------- 목록 · 대시보드
function healthOf(c: ClusterDef) {
  const ready = c.nodes.filter(n => n.status !== 'NotReady').length
  return { up: true, accordion: false, version: c.version, nodes: c.nodes.length, ready, cpu: c.nodes.reduce((s, n) => s + n.cpu, 0), memory: c.nodes.reduce((s, n) => s + n.memGi * GiB, 0) }
}
function clusterRow(c: ClusterDef) {
  return {
    id: c.id, name: c.name, server: c.server, connectionIds: c.connectionIds, podAccess: c.podAccess, readOnly: c.readOnly,
    rates: { cpuHour: 45, memGbHour: 6, storageGbMonth: 120, currency: 'KRW' }, notify: { mail: true, event: true },
    createdAt: ago(c.createdDays * 1440), health: healthOf(c),
  }
}

function dashState(c: ClusterDef) {
  const apps = appsOf(c)
  const nodes = c.nodes.map(n => {
    const pods = apps.flatMap(a => podsOf(c, a)).filter(p => p.node === n.name)
    return { name: n.name, level: n.pressures?.length ? 'warn' : 'ok', status: n.status ?? 'Ready', control: n.cp, cpu: n.use[0], memory: n.use[1], pods: pods.length + (n.cp ? 6 : 3), bad: pods.filter(p => !p.ok).length }
  })
  const cores = c.nodes.reduce((s, n) => s + n.cpu, 0), mem = c.nodes.reduce((s, n) => s + n.memGi * GiB, 0)
  const usedCores = c.nodes.reduce((s, n) => s + (n.cpu * n.use[0]) / 100, 0), usedMem = c.nodes.reduce((s, n) => s + (n.memGi * GiB * n.use[1]) / 100, 0)
  const podTotal = nodes.reduce((s, n) => s + n.pods, 0), podBad = nodes.reduce((s, n) => s + n.bad, 0)
  const problems = problemsOf(c)
  return {
    version: c.version, metrics: true, nodes,
    cpu: { used: Math.round(usedCores * 10) / 10, of: cores }, memory: { used: Math.round(usedMem), of: mem }, pods: { used: podTotal - podBad, of: podTotal },
    namespaces: new Set(apps.map(a => a.ns)).size + 4,
    apps: apps.map(a => { const p = podsOf(c, a); return { kind: a.kind, namespace: a.ns, name: a.name, ok: p.filter(x => x.ok).length, bad: p.filter(x => !x.ok).length } }),
    appCount: apps.length, problems, problemCount: { bad: problems.filter(p => p.level === 'bad').length, warn: problems.filter(p => p.level === 'warn').length },
    events: eventsOf(c).filter(e => e.type === 'Warning').slice(0, 8),
  }
}

function eventsOf(c: ClusterDef) {
  if (c === EDGE) return [{ type: 'Normal', reason: 'ScalingReplicaSet', message: 'Scaled up replica set open-api-gateway-7d9c to 3', count: 1, at: ago(180), kind: 'Deployment', name: 'open-api-gateway', namespace: 'public' }]
  const ev = (min: number, type: string, reason: string, message: string, kind: string, name: string, namespace: string, count = 1) => ({ type, reason, message, count, at: ago(min), kind, name, namespace })
  if (c.made) return c.nodes.map(n => ({ ...ev(0, 'Normal', 'RegisteredNode', `Node ${n.name} event: Registered Node ${n.name} in Controller`, 'Node', n.name, ''), at: ago(c.createdDays * 1440) }))
  if (c === DEV) return [ev(14, 'Normal', 'Pulled', 'Successfully pulled image "harbor.city.go.kr/shop/storefront:2.15.0-rc1"', 'Pod', 'storefront', 'dev'), ev(90, 'Normal', 'ScalingReplicaSet', 'Scaled up replica set jenkins-5c8f to 1', 'Deployment', 'jenkins', 'ci')]
  const pg = podsOf(c, PROD_APPS[5]).at(-1)!, ow = podsOf(c, PROD_APPS[2]).at(-1)!
  return [
    ev(2, 'Warning', 'BackOff', 'Back-off restarting failed container postgres', 'Pod', pg.name, 'payment', 14),
    ev(4, 'Warning', 'Failed', 'Failed to pull image "harbor.city.go.kr/shop/order-worker:1.9.0": unauthorized: authentication required', 'Pod', ow.name, 'shop', 6),
    ev(9, 'Normal', 'SuccessfulCreate', 'Created pod: storefront-6b9f7c-x2k4q', 'ReplicaSet', 'storefront-6b9f7c', 'shop'),
    ev(31, 'Warning', 'EvictionThresholdMet', 'Attempting to reclaim ephemeral-storage', 'Node', 'k8s-worker-07', '', 3),
    ev(66, 'Normal', 'ScalingReplicaSet', 'Scaled up replica set storefront-6b9f7c to 4', 'Deployment', 'storefront', 'shop'),
    ev(120, 'Normal', 'Completed', `Backup completed: ${daily(0)}`, 'Backup', daily(0), 'velero'),
  ]
}

function trend(range: string, id: string) {
  const k = id === DEV.id ? 0.55 : id === EDGE.id ? 1.1 : id === PROD.id ? 1 : 0.3
  const span = range === '24h' ? 24 * 60 : range === '6h' ? 360 : 60
  const steps = 60, t0 = now() - span * 60_000
  const pts = (base: number, amp: number) => Array.from({ length: steps + 1 }, (_, i) => [Math.round(t0 + (i * span * 60_000) / steps), Math.round((base + amp * Math.sin(i / 6) + (i % 7) * 0.6) * 10) / 10])
  return { from: 'prometheus', cpu: pts(46 * k, 9 * k), memory: pts(61 * k, 4) }
}

// ---------------------------------------------------------------- 클러스터 화면 (view=…)
function nodeView(c: ClusterDef, n: NodeDef) {
  return {
    name: n.name, level: n.pressures?.length ? 'warn' : 'ok', status: n.status ?? 'Ready',
    roles: n.cp ? (c.distro === 'k3s' ? ['control-plane', 'master'] : ['control-plane', 'etcd', 'master']) : [],
    version: c.version, ip: n.ip, uuid: `4c4c4544-00${n.ip.split('.').pop()!.padStart(2, '0')}-1051-8053-b4c04f4d3${n.ip.split('.').pop()!.padStart(3, '0')}`,
    cpu: n.cpu, memory: n.memGi * GiB, pods: 110, pressures: n.pressures ?? [], unschedulable: false,
    os: c.distro === 'eks' ? 'Amazon Linux 2023' : 'Ubuntu 24.04.1 LTS', runtime: c.distro === 'eks' ? 'containerd://1.7.23' : 'containerd://1.7.23-k3s2',
  }
}
function appUse(c: ClusterDef) {
  return appsOf(c).map(a => {
    const at = new Map<string, { node: string; ok: number; bad: number }>()
    for (const p of podsOf(c, a)) { const e = at.get(p.node) ?? { node: p.node, ok: 0, bad: 0 }; p.ok ? e.ok++ : e.bad++; at.set(p.node, e) }
    return { kind: a.kind, namespace: a.ns, name: a.name, want: a.kind === 'DaemonSet' ? c.nodes.length : a.want, at: [...at.values()] }
  })
}

function overview(c: ClusterDef) {
  const apps = appsOf(c)
  const allPods = apps.flatMap(a => podsOf(c, a))
  const sysPods = c.nodes.reduce((n, x) => n + (x.cp ? 6 : 3), 0) // 노드마다 있는 시스템 파드 — 대시보드 파드 수와 같게
  return {
    version: c.version, platform: c.distro === 'rke2' ? 'RKE2' : c.distro === 'k3s' ? 'k3s' : 'Amazon EKS', metrics: true,
    nodes: c.nodes.map(n => ({ ...nodeView(c, n), asked: { cpu: Math.round(n.cpu * (n.use[0] + 12)) / 100, memory: Math.round((n.memGi * GiB * (n.use[1] + 8)) / 100), pods: allPods.filter(p => p.node === n.name).length }, used: { cpu: Math.round(n.cpu * n.use[0]) / 100, memory: Math.round((n.memGi * GiB * n.use[1]) / 100) } })),
    counts: { namespaces: new Set(apps.map(a => a.ns)).size + 4, pods: allPods.length + sysPods, running: allPods.filter(p => p.ok).length + sysPods, workloads: apps.length, volumes: apps.filter(a => a.kind === 'StatefulSet').reduce((s, a) => s + a.want, 0), finished: c === PROD ? 6 : 2 },
    apps: appUse(c), problems: problemsOf(c), accessExpires: c.readOnly ? ahead(21) : null,
  }
}

function topology(c: ClusterDef) {
  const items: any[] = [], links: any[] = []
  const seen = new Set<string>()
  const add = (it: any) => { if (!seen.has(it.id)) { seen.add(it.id); items.push(it) } }
  for (const n of c.nodes) add({ id: `Node//${n.name}`, col: 'node', kind: 'Node', name: n.name, namespace: '', level: n.pressures?.length ? 'warn' : 'ok', note: `${n.ip}${n.cp ? ' · control-plane' : ''}` })
  for (const a of appsOf(c)) {
    const sys = SYSTEM_NS.test(a.ns) || a.ns === 'monitoring' || a.ns === 'ingress-nginx' || a.ns === 'cert-manager' || a.ns === 'velero' || a.ns === 'argocd'
    const pods = podsOf(c, a), ready = pods.filter(p => p.ok).length
    const appId = `${a.kind}/${a.ns}/${a.name}`
    add({ id: appId, col: 'app', kind: a.kind, name: a.name, namespace: a.ns, level: levelOfApp(a), note: `${ready}/${pods.length}`, ready, want: pods.length, system: sys || undefined, why: a.bad ? 'notReady' : undefined, disks: a.kind === 'StatefulSet' ? pods.map((_, i) => `data-${a.name}-${i}`) : undefined })
    const per = new Map<string, number>()
    for (const p of pods) per.set(p.node, (per.get(p.node) ?? 0) + 1)
    for (const [node, cnt] of per) links.push([appId, `Node//${node}`, cnt])
    if (a.port) {
      const svcId = `Service/${a.ns}/${a.name}`
      add({ id: svcId, col: 'service', kind: 'Service', name: a.name, namespace: a.ns, level: 'ok', note: `ClusterIP :${a.port}`, system: sys || undefined })
      links.push([svcId, appId])
      if (a.ingress) {
        const inId = `Ingress/${a.ns}/${a.name}`
        add({ id: inId, col: 'entry', kind: 'Ingress', name: a.name, namespace: a.ns, level: 'ok', note: a.ingress })
        links.push([inId, svcId])
      }
      if (a.name === 'ingress-nginx-controller' || a.name === 'traefik') {
        const lb = `LoadBalancer/${a.ns}/${a.name}`
        add({ id: lb, col: 'entry', kind: 'LoadBalancer', name: a.name, namespace: a.ns, level: 'ok', note: c === PROD ? '10.10.20.100 (MetalLB)' : '10.10.30.100' })
        links.push([lb, svcId])
      }
    }
  }
  return { items, links }
}

function appViews(c: ClusterDef, ns?: string | null) {
  const groups = new Map<string, AppDef[]>()
  for (const a of appsOf(c)) {
    if (ns && a.ns !== ns) continue
    const key = a.chart ? `${a.ns}/${a.chart}` : `${a.ns}/${a.name}`
    groups.set(key, [...(groups.get(key) ?? []), a])
  }
  return [...groups.entries()].map(([key, list]) => {
    const pods = list.flatMap(a => podsOf(c, a))
    const lv = list.some(a => levelOfApp(a) === 'bad') ? 'bad' : list.some(a => levelOfApp(a) === 'warn') ? 'warn' : 'ok'
    const first = list[0]
    return {
      key, name: first.chart ?? first.name, namespace: first.ns, manager: first.chart ? 'Helm' : first.ns.startsWith('kube') ? c.distro : 'Argo CD',
      version: first.image.split(':').pop() ?? '', level: lv, workloads: list.length, pods: pods.length,
      hosts: list.filter(a => a.ingress).map(a => a.ingress!),
      members: list.flatMap(a => graphOf(c, a).nodes.map(n => n.id)),
    }
  })
}
/** 앱 하나의 관계 그림: 입구 → 서비스 → 워크로드 → 파드 · 디스크 */
function graphOf(c: ClusterDef, a: AppDef) {
  const ns = a.ns, nodes: any[] = [], edges: any[] = []
  const id = `${a.kind}/${ns}/${a.name}`
  nodes.push({ id, kind: a.kind, name: a.name, namespace: ns, level: levelOfApp(a), note: `${a.want - (a.bad ?? 0)}/${a.want}` })
  if (a.port) { const sv = `Service/${ns}/${a.name}`; nodes.push({ id: sv, kind: 'Service', name: a.name, namespace: ns, level: 'ok', note: `:${a.port}` }); edges.push([sv, id]) }
  if (a.ingress) { const i = `Ingress/${ns}/${a.name}`; nodes.push({ id: i, kind: 'Ingress', name: a.name, namespace: ns, level: 'ok', note: a.ingress }); edges.push([i, `Service/${ns}/${a.name}`]) }
  podsOf(c, a).forEach((p, i) => {
    const pid = `Pod/${ns}/${p.name}`
    nodes.push({ id: pid, kind: 'Pod', name: p.name, namespace: ns, level: p.ok ? 'ok' : 'bad', note: p.ok ? 'Running' : a.ns === 'payment' ? 'CrashLoopBackOff' : 'Pending' }); edges.push([id, pid])
    if (a.kind === 'StatefulSet') { const v = `PersistentVolumeClaim/${ns}/data-${a.name}-${i}`; nodes.push({ id: v, kind: 'PersistentVolumeClaim', name: `data-${a.name}-${i}`, namespace: ns, level: 'ok', note: ns === 'payment' ? '100Gi' : '20Gi' }); edges.push([pid, v]) }
  })
  return { nodes, edges }
}
function graph(c: ClusterDef, ns: string) {
  const parts = appsOf(c).filter(x => x.ns === ns).map(a => graphOf(c, a))
  return { nodes: parts.flatMap(g => g.nodes), edges: parts.flatMap(g => g.edges) }
}

function namespaces(c: ClusterDef) {
  const apps = appsOf(c)
  const names = [...new Set(apps.map(a => a.ns)), 'default', 'kube-public', 'kube-node-lease']
  const psa: Record<string, string> = { payment: 'restricted', shop: 'baseline', portal: 'baseline', public: 'baseline', dev: 'baseline' }
  return {
    rows: names.map(name => ({
      name, phase: 'Active', createdAt: ago((c.createdDays - (name.length % 9)) * 1440), level: psa[name] ?? (SYSTEM_NS.test(name) ? 'privileged' : ''),
      pods: apps.filter(a => a.ns === name).reduce((s, a) => s + podsOf(c, a).length, 0),
      quotas: psa[name] ? [{ name: 'moavi-quota', hard: { 'requests.cpu': '16', 'requests.memory': '64Gi', pods: '100' }, used: { 'requests.cpu': '5250m', 'requests.memory': '18Gi', pods: String(apps.filter(a => a.ns === name).reduce((s, a) => s + a.want, 0)) } }] : [],
    })),
  }
}
function members(ns: string) {
  return {
    rows: [
      { kind: 'Group', name: `${ns}-developers`, access: true, role: 'edit', binding: `moavi-${ns}-edit`, ours: true },
      { kind: 'User', name: 'kim.ops@city.go.kr', access: true, role: 'admin', binding: `moavi-${ns}-admin`, ours: true },
      { kind: 'ServiceAccount', name: `${ns}:deployer`, access: true, role: 'edit', binding: 'deployer-edit', ours: false },
    ],
    accounts: ['default', 'deployer'],
  }
}

// --- 자원 탐색기 (kubectl get 표와 같은 모양)
const BUILTIN = [
  ['Pod', true], ['Deployment', true], ['StatefulSet', true], ['DaemonSet', true], ['ReplicaSet', true], ['Job', true], ['CronJob', true], ['HorizontalPodAutoscaler', true], ['PodDisruptionBudget', true],
  ['Service', true], ['Ingress', true], ['IngressClass', false], ['NetworkPolicy', true], ['EndpointSlice', true],
  ['PersistentVolumeClaim', true], ['PersistentVolume', false], ['StorageClass', false], ['VolumeAttachment', false],
  ['ConfigMap', true], ['Secret', true], ['ResourceQuota', true], ['LimitRange', true], ['PriorityClass', false],
  ['ServiceAccount', true], ['Role', true], ['RoleBinding', true], ['ClusterRole', false], ['ClusterRoleBinding', false],
  ['Node', false], ['Namespace', false], ['Event', true], ['CustomResourceDefinition', false],
] as const
const kinds = () => ({
  builtin: BUILTIN.map(([key, namespaced]) => ({ key, namespaced })),
  custom: [
    { key: 'Certificate.v1.cert-manager.io', kind: 'Certificate', group: 'cert-manager.io', namespaced: true },
    { key: 'Backup.v1.velero.io', kind: 'Backup', group: 'velero.io', namespaced: true },
    { key: 'Application.v1alpha1.argoproj.io', kind: 'Application', group: 'argoproj.io', namespaced: true },
    { key: 'ServiceMonitor.v1.monitoring.coreos.com', kind: 'ServiceMonitor', group: 'monitoring.coreos.com', namespaced: true },
  ],
})
const age = (min: number) => (min < 60 ? `${min}m` : min < 1440 ? `${Math.floor(min / 60)}h` : `${Math.floor(min / 1440)}d`)
const col = (...names: string[]) => names.map(name => ({ name, wide: false }))

function listKind(c: ClusterDef, kind: string, ns?: string | null) {
  const apps = appsOf(c).filter(a => !ns || a.ns === ns)
  const days = c.createdDays * 1440
  const row = (name: string, namespace: string | null, cells: string[], min = days) => ({ cells: [name, ...cells], name, namespace, createdAt: ago(min) })
  let columns = col('Name', 'Age'), rows: any[] = []
  switch (kind) {
    case 'Pod':
      columns = col('Name', 'Ready', 'Status', 'Restarts', 'Age', 'IP', 'Node')
      rows = apps.flatMap(a => podsOf(c, a).map((p, i) => row(p.name, a.ns, [p.ok ? '1/1' : '0/1', p.ok ? 'Running' : a.ns === 'payment' ? 'CrashLoopBackOff' : 'ImagePullBackOff', p.ok ? '0' : a.ns === 'payment' ? '14 (2m ago)' : '0', age(p.ok ? 2880 + i * 300 : 47), `10.42.${(i % 8) + 1}.${(p.name.length * 7) % 250}`, p.node], p.ok ? 2880 + i * 300 : 47)))
      break
    case 'Deployment': case 'StatefulSet': case 'DaemonSet':
      columns = kind === 'DaemonSet' ? col('Name', 'Desired', 'Current', 'Ready', 'Up-to-date', 'Available', 'Age') : kind === 'StatefulSet' ? col('Name', 'Ready', 'Age') : col('Name', 'Ready', 'Up-to-date', 'Available', 'Age')
      rows = apps.filter(a => a.kind === kind).map(a => { const w = kind === 'DaemonSet' ? c.nodes.length : a.want, r = w - (a.bad ?? 0)
        return row(a.name, a.ns, kind === 'DaemonSet' ? [String(w), String(w), String(r), String(w), String(r), age(days)] : kind === 'StatefulSet' ? [`${r}/${w}`, age(days)] : [`${r}/${w}`, String(w), String(r), age(days)]) })
      break
    case 'Service':
      columns = col('Name', 'Type', 'Cluster-IP', 'External-IP', 'Port(s)', 'Age')
      rows = apps.filter(a => a.port).map((a, i) => row(a.name, a.ns, [a.name.includes('ingress') || a.name === 'traefik' ? 'LoadBalancer' : 'ClusterIP', `10.43.${i + 10}.${(a.name.length * 11) % 250}`, a.name.includes('ingress') || a.name === 'traefik' ? (c === PROD ? '10.10.20.100' : '10.10.30.100') : '<none>', `${a.port}/TCP`, age(days)]))
      break
    case 'Ingress':
      columns = col('Name', 'Class', 'Hosts', 'Address', 'Ports', 'Age')
      rows = apps.filter(a => a.ingress).map(a => row(a.name, a.ns, [c === DEV ? 'traefik' : 'nginx', a.ingress!, c === PROD ? '10.10.20.100' : '10.10.30.100', '80, 443', age(days)]))
      break
    case 'PersistentVolumeClaim':
      columns = col('Name', 'Status', 'Volume', 'Capacity', 'Access Modes', 'StorageClass', 'Age')
      rows = apps.filter(a => a.kind === 'StatefulSet').flatMap(a => Array.from({ length: a.want }, (_, i) => row(`data-${a.name}-${i}`, a.ns, ['Bound', `pvc-${(a.name.length * 7919 + i).toString(16)}e1c-4a7b-9d2e`, a.ns === 'payment' ? '100Gi' : '20Gi', 'RWO', 'moavi-ceph-rbd', age(days)])))
      break
    case 'Node':
      columns = col('Name', 'Status', 'Roles', 'Age', 'Version')
      rows = c.nodes.map(n => row(n.name, null, [n.pressures?.length ? 'Ready' : 'Ready', n.cp ? 'control-plane,etcd,master' : '<none>', age(days), c.version]))
      break
    case 'Namespace':
      columns = col('Name', 'Status', 'Age')
      rows = namespaces(c).rows.map(r => row(r.name, null, ['Active', age(days)]))
      break
    case 'ConfigMap':
      columns = col('Name', 'Data', 'Age')
      rows = apps.map(a => row(`${a.name}-config`, a.ns, [String(2 + (a.name.length % 4)), age(days)]))
      break
    case 'Secret':
      columns = col('Name', 'Type', 'Data', 'Age')
      rows = apps.map(a => row(`${a.name}-secret`, a.ns, ['Opaque', '3', age(days)]))
      break
    case 'StorageClass':
      columns = col('Name', 'Provisioner', 'ReclaimPolicy', 'VolumeBindingMode', 'Age')
      rows = [row('moavi-ceph-rbd (default)', null, ['rbd.csi.ceph.com', 'Delete', 'Immediate', age(days)]), row('local-path', null, ['rancher.io/local-path', 'Delete', 'WaitForFirstConsumer', age(days)])]
      break
    case 'Event':
      columns = col('Last Seen', 'Type', 'Reason', 'Object', 'Message')
      rows = eventsOf(c).filter(e => !ns || e.namespace === ns).map(e => ({ cells: [age(Math.max(1, Math.round((now() - Date.parse(e.at)) / 60_000))), e.type, e.reason, `${e.kind.toLowerCase()}/${e.name}`, e.message], name: `${e.name}.${e.reason.toLowerCase()}`, namespace: e.namespace || null, createdAt: e.at }))
      break
    case 'CronJob':
      columns = col('Name', 'Schedule', 'Suspend', 'Active', 'Last Schedule', 'Age')
      rows = c === EDGE ? [] : [row('db-dump', c === PROD ? 'payment' : 'dev', ['0 2 * * *', 'False', '0', '21h', age(days)]), row('image-prune', 'kube-system', ['0 4 * * 0', 'False', '0', '3d', age(days)])]
      break
    default:
      rows = []
  }
  return { kind, namespaced: !!BUILTIN.find(b => b[0] === kind)?.[1] || !['Node', 'Namespace', 'StorageClass', 'PersistentVolume', 'ClusterRole', 'ClusterRoleBinding', 'IngressClass', 'PriorityClass', 'CustomResourceDefinition', 'VolumeAttachment'].includes(kind), columns, rows, next: null, more: 0 }
}

function objectOf(c: ClusterDef, kind: string, ns: string | null, name: string) {
  const app = appsOf(c).find(a => a.ns === ns && (a.name === name || name.startsWith(`${a.name}-`)))
  const labels: Record<string, string> = app ? { 'app.kubernetes.io/name': app.name, 'app.kubernetes.io/part-of': app.ns } : { 'kubernetes.io/metadata.name': name }
  const pods = app && kind !== 'Pod' ? podsOf(c, app).map(p => ({ name: p.name, node: p.node, phase: p.ok ? 'Running' : 'Pending', level: p.ok ? 'ok' : 'bad', ready: p.ok ? '1/1' : '0/1', restarts: p.ok ? 0 : 14 })) : []
  const yaml = [
    `apiVersion: ${kind === 'Pod' || kind === 'Service' || kind === 'ConfigMap' || kind === 'Node' || kind === 'Namespace' ? 'v1' : 'apps/v1'}`, `kind: ${kind}`, 'metadata:', `  name: ${name}`, ...(ns ? [`  namespace: ${ns}`] : []),
    '  labels:', ...Object.entries(labels).map(([k, v]) => `    ${k}: ${v}`),
    ...(app ? ['spec:', ...(kind === 'Pod' ? [] : [`  replicas: ${app.want}`]), '  template:', '    spec:', '      containers:', `      - name: ${app.name}`, `        image: ${app.image}`, '        resources:', `          requests: { cpu: "${app.cpu}", memory: "${app.mem}Mi" }`, ...(app.ns === 'ci' ? [] : [`          limits: { cpu: "${app.cpu * 2}", memory: "${app.mem * 2}Mi" }`])] : []),
  ].join('\n')
  const ev = eventsOf(c).filter(e => e.name === name || (app && e.name.startsWith(app.name)))
  return {
    yaml, kind, name, namespace: ns, createdAt: ago(c.createdDays * 1440), labels,
    ...(kind === 'Secret' ? { secretKeys: ['username', 'password', 'url'] } : {}),
    ...(app && kind !== 'Pod' ? { replicas: app.want } : {}),
    ...(kind === 'CronJob' ? { suspended: false } : {}), ...(kind === 'Node' ? { unschedulable: false } : {}),
    ...(kind === 'Pod' && app ? { containers: [app.name], owner: { kind: app.kind === 'Deployment' ? 'ReplicaSet' : app.kind, name: app.kind === 'Deployment' ? `${app.name}-6b9f7c` : app.name } } : {}),
    pods, events: ev,
  }
}
function history(c: ClusterDef, ns: string, name: string) {
  const app = appsOf(c).find(a => a.ns === ns && a.name === name)
  if (!app) return { revisions: [] }
  const [img, tag] = [app.image.slice(0, app.image.lastIndexOf(':')), app.image.split(':').pop()!]
  const prev = tag.replace(/(\d+)(?!.*\d)/, d => String(Math.max(0, Number(d) - 1)))
  return {
    revisions: [
      { revision: 7, current: true, createdAt: ago(60 * 26), images: [app.image], cause: 'Argo CD 동기화 (main@4f2a91c)', changed: [{ op: '-', text: `image: ${img}:${prev}` }, { op: '+', text: `image: ${app.image}` }] },
      { revision: 6, current: false, createdAt: ago(60 * 24 * 9), images: [`${img}:${prev}`], cause: 'kubectl set resources', changed: [{ op: '-', text: `memory: ${app.mem / 2}Mi` }, { op: '+', text: `memory: ${app.mem}Mi` }] },
      { revision: 5, current: false, createdAt: ago(60 * 24 * 23), images: [`${img}:${prev}`], cause: '', changed: [{ op: ' ', text: 'replicas 변경 없음' }] },
    ],
  }
}

function metrics(c: ClusterDef, ns: string | null, range: string) {
  const apps = appsOf(c).filter(a => !ns || a.ns === ns)
  const pods = apps.flatMap(a => podsOf(c, a).map((p, i) => ({
    namespace: a.ns, name: p.name, owner: `${a.kind}/${a.name}`,
    cpu: p.ok ? Math.round(a.cpu * (0.4 + ((i * 37) % 50) / 100) * 1000) / 1000 : 0.002, memory: Math.round(a.mem * 1024 * 1024 * (0.45 + ((i * 29) % 40) / 100)),
    asked: { cpu: a.cpu, memory: a.mem * 1024 * 1024 }, limit: { cpu: a.ns === 'ci' ? 0 : a.cpu * 2, memory: a.ns === 'ci' ? 0 : a.mem * 2 * 1024 * 1024 },
  })))
  const span = range === '7d' ? 7 * 1440 : range === '24h' ? 1440 : range === '6h' ? 360 : 60
  const t0 = now() - span * 60_000, steps = 48
  const line = (name: string, base: number, amp: number, phase: number) => ({ name, points: Array.from({ length: steps + 1 }, (_, i) => [Math.round(t0 + (i * span * 60_000) / steps), Math.max(0, Math.round((base + amp * Math.sin(i / 5 + phase)) * 1000) / 1000)]) })
  const top = [...new Set(apps.map(a => a.ns))].slice(0, 5)
  return {
    live: true, pods,
    series: {
      cpu: top.map((n, i) => line(n, 0.8 + i * 0.6, 0.3, i)),
      memory: top.map((n, i) => line(n, (2 + i) * GiB, 0.3 * GiB, i)),
      received: top.map((n, i) => line(n, (120 + i * 60) * 1024, 40 * 1024, i)),
      sent: top.map((n, i) => line(n, (90 + i * 50) * 1024, 30 * 1024, i + 1)),
    },
    source: { name: c === PROD ? 'Thanos (monitoring)' : 'Prometheus', thanos: c === PROD },
  }
}

function security(c: ClusterDef) {
  const f = (check: string, severity: string, namespace: string, target: string, detail: string) => ({ check, severity, namespace, target, detail })
  const findings = c === EDGE
    ? [f('no-network-policy', 'medium', 'public', 'Namespace/public', '네트워크 정책이 없어 모든 파드끼리 통신할 수 있습니다')]
    : [
      f('privileged', 'high', 'monitoring', 'DaemonSet/monitoring-prometheus-node-exporter', 'hostNetwork·hostPID 를 씁니다 (노드 지표 수집용)'),
      f('latest-tag', 'medium', 'portal', 'Deployment/search', "이미지 태그가 'latest' 입니다"),
      f('no-limits', 'medium', c === DEV ? 'ci' : 'shop', c === DEV ? 'Deployment/jenkins' : 'Deployment/order-worker', 'CPU·메모리 상한(limits)이 없습니다'),
      f('run-as-root', 'medium', 'payment', 'StatefulSet/postgres', 'runAsNonRoot 가 설정되지 않았습니다'),
      f('no-network-policy', 'low', 'portal', 'Namespace/portal', '네트워크 정책이 없습니다'),
      f('writable-root', 'low', 'shop', 'Deployment/storefront', '루트 파일 시스템이 쓰기 가능합니다'),
    ]
  return {
    findings, total: findings.length,
    access: [
      { who: 'kim.ops@city.go.kr', kind: 'User', role: 'cluster-admin', scope: '*', binding: 'moavi-admin' },
      { who: 'platform-team', kind: 'Group', role: 'admin', scope: 'shop', binding: 'moavi-shop-admin' },
      { who: 'payment-devs', kind: 'Group', role: 'edit', scope: 'payment', binding: 'moavi-payment-edit' },
      { who: 'argocd:argocd-application-controller', kind: 'ServiceAccount', role: 'cluster-admin', scope: '*', binding: 'argocd-application-controller' },
    ],
  }
}
const rbac = () => ({
  items: [
    { id: '5.1.1', who: 'argocd:argocd-application-controller', kind: 'ServiceAccount', via: 'ClusterRoleBinding/argocd-application-controller', role: 'cluster-admin', scope: '*', detail: 'cluster-admin 역할을 받았습니다' },
    { id: '5.1.3', who: 'monitoring:monitoring-kube-prometheus-operator', kind: 'ServiceAccount', via: 'ClusterRoleBinding/monitoring-operator', role: 'monitoring-operator', scope: '*', detail: "역할에 '*' 동사가 있습니다" },
    { id: '5.1.5', who: 'shop:default', kind: 'ServiceAccount', via: '', role: '', scope: 'shop', detail: '기본 서비스 계정 토큰이 자동으로 붙습니다' },
    { id: '5.1.6', who: 'payment:default', kind: 'ServiceAccount', via: '', role: '', scope: 'payment', detail: '기본 서비스 계정 토큰이 자동으로 붙습니다' },
    { id: '5.1.8', who: 'kim.ops@city.go.kr', kind: 'User', via: 'ClusterRoleBinding/moavi-admin', role: 'cluster-admin', scope: '*', detail: 'bind·escalate·impersonate 권한이 있습니다', moavi: true },
  ],
  defaults: [
    { namespace: 'shop', automount: true, bound: false, pods: 9 },
    { namespace: 'payment', automount: true, bound: false, pods: 6 },
    { namespace: 'portal', automount: false, bound: false, pods: 5 },
  ],
})
function vulns(c: ClusterDef) {
  const v = (image: string, critical: number, high: number, medium: number, low: number, workloads: string[], top: any[]) => ({ image, critical, high, medium, low, workloads, scannedAt: ago(180), top })
  const cve = (id: string, severity: string, pkg: string, installed: string, fixed: string, title: string) => ({ id, severity, pkg, installed, fixed, title, url: `https://avd.aquasec.com/nvd/${id.toLowerCase()}` })
  if (c !== PROD) return { installed: false, denied: false, images: [] }
  return {
    installed: true, denied: false,
    images: [
      v('harbor.city.go.kr/portal/search:latest', 1, 4, 9, 12, ['portal/Deployment/search'], [cve('CVE-2024-45337', 'CRITICAL', 'golang.org/x/crypto', 'v0.29.0', 'v0.31.0', 'Misuse of ServerConfig.PublicKeyCallback may cause authorization bypass'), cve('CVE-2024-6119', 'HIGH', 'openssl', '3.0.13', '3.0.15', 'Possible denial of service in X.509 name checks')]),
      v('ghcr.io/cloudnative-pg/postgresql:16.6', 0, 2, 6, 18, ['payment/StatefulSet/postgres'], [cve('CVE-2024-10979', 'HIGH', 'postgresql-16', '16.4', '16.5', 'PL/Perl environment variable changes execute arbitrary code')]),
      v('harbor.city.go.kr/shop/storefront:2.14.3', 0, 1, 3, 7, ['shop/Deployment/storefront'], [cve('CVE-2024-21538', 'HIGH', 'cross-spawn', '7.0.3', '7.0.5', 'Regular Expression Denial of Service (ReDoS) in cross-spawn')]),
      v('docker.io/grafana/grafana:11.4.0', 0, 0, 2, 5, ['monitoring/Deployment/monitoring-grafana'], []),
    ],
  }
}
function certificates(c: ClusterDef) {
  const rows = appsOf(c).filter(a => a.ingress).map((a, i) => ({ namespace: a.ns, name: `${a.name}-tls`, subject: `CN=${a.ingress}`, names: [a.ingress!], issuer: i === 1 ? 'CN=City Internal CA' : "CN=R11, O=Let's Encrypt", notAfter: ahead(i === 1 ? 12 : 54 + i * 9), daysLeft: i === 1 ? 12 : 54 + i * 9, level: i === 1 ? 'warn' : 'ok', auto: i !== 1 }))
  return { denied: false, certManager: c !== EDGE, failing: [], rows }
}

function release(c: ClusterDef, name: string, ns: string, chart: string, chartVersion: string, appVersion: string, revision: number, min: number, status = 'deployed') {
  return { name, namespace: ns, revision, status, chart, chartVersion, appVersion, updated: ago(min), description: status === 'deployed' ? 'Upgrade complete' : 'Install failed: context deadline exceeded' }
}
function helmReleases(c: ClusterDef) {
  if (c.made) return chartsOf(c.made).map(a => release(c, a.release, a.namespace, a.chart, a.version, a.version, 1, c.createdDays * 1440))
  if (c === PROD) return [
    release(c, 'monitoring', 'monitoring', 'kube-prometheus-stack', '96.5.0', 'v0.79.2', 4, 60 * 24 * 12),
    release(c, 'ingress-nginx', 'ingress-nginx', 'ingress-nginx', '4.12.0', '1.12.0', 3, 60 * 24 * 30),
    release(c, 'cert-manager', 'cert-manager', 'cert-manager', 'v1.16.2', 'v1.16.2', 2, 60 * 24 * 41),
    release(c, 'velero', 'velero', 'velero', '8.2.0', '1.15.1', 2, 60 * 24 * 20),
    release(c, 'argocd', 'argocd', 'argo-cd', '10.20.12', 'v2.13.3', 5, 60 * 24 * 8),
    release(c, 'trivy-operator', 'trivy-system', 'trivy-operator', '0.39.0', '0.24.1', 1, 60 * 24 * 15),
  ]
  if (c === DEV) return [release(c, 'gitea', 'ci', 'gitea', '12.7.0', '1.23.1', 2, 60 * 24 * 9), release(c, 'jenkins', 'ci', 'jenkins', '5.15.15', '2.479.3', 3, 60 * 24 * 3), release(c, 'loki', 'monitoring', 'loki', '22.3.0', '3.3.2', 1, 60 * 30, 'failed')]
  return []
}
function helmDetail(c: ClusterDef, ns: string, name: string) {
  const r = helmReleases(c).find(x => x.namespace === ns && x.name === name)
  if (!r) return null
  const ws = appsOf(c).filter(a => a.ns === ns).map(a => ({ kind: a.kind, name: a.name, want: a.want, ready: a.want - (a.bad ?? 0), level: levelOfApp(a) }))
  return { release: r, workloads: ws, notes: `${r.chart} 가 설치되었습니다.\n\n상태 확인: kubectl --namespace ${ns} get pods -l "release=${name}"`, history: Array.from({ length: r.revision }, (_, i) => ({ ...r, revision: r.revision - i, status: i === 0 ? r.status : 'superseded', updated: ago(60 * 24 * (12 + i * 10)) })), resources: ['Deployment', 'Service', 'ConfigMap', 'ServiceAccount', 'ClusterRole'] }
}
function gitops(c: ClusterDef) {
  if (c !== PROD) return { argo: false, flux: false, items: [] }
  const it = (name: string, ns: string, sync: string, health: string, level: string, message = '') => ({ tool: 'Argo CD', kind: 'Application', namespace: 'argocd', name, level, sync, health, source: `https://git.city.go.kr/platform/deploy.git · apps/${ns}`, revision: '4f2a91c', suspended: false, message, updated: ago(60 * 3) })
  return { argo: true, flux: false, items: [it('shop', 'shop', 'Synced', 'Degraded', 'warn', 'order-worker: 1/2 ready'), it('payment', 'payment', 'Synced', 'Degraded', 'bad', 'postgres-2 CrashLoopBackOff'), it('portal', 'portal', 'OutOfSync', 'Healthy', 'warn', '변경 2건이 아직 반영되지 않았습니다'), it('platform', 'kube-system', 'Synced', 'Healthy', 'ok')] }
}
function backups(c: ClusterDef) {
  if (c === EDGE) return { installed: false, denied: false, namespace: 'velero', backups: [], schedules: [], locations: [], restores: [] }
  const b = (name: string, min: number, phase = 'Completed', items = 1842, warnings = 0) => ({ name, phase, level: phase === 'Completed' ? (warnings ? 'warn' : 'ok') : 'bad', started: ago(min), finished: ago(min - 9), expires: ahead(30 - Math.floor(min / 1440)), namespaces: c === PROD ? ['shop', 'payment', 'portal'] : ['dev', 'ci'], location: 'minio-seoul', items, warnings, errors: phase === 'Completed' ? 0 : 3 })
  return {
    installed: true, denied: false, namespace: 'velero',
    backups: [b(daily(0), 130), b(daily(1), 1570, 'Completed', 1838, 2), b(daily(2), 3010), b(daily(3), 4450, 'PartiallyFailed', 1790)],
    schedules: [{ name: 'daily', cron: '0 2 * * *', paused: false, last: ago(130), namespaces: c === PROD ? ['shop', 'payment', 'portal'] : ['dev', 'ci'], keep: 720, errors: [] }, { name: 'weekly-full', cron: '0 3 * * 0', paused: c === DEV, last: ago(60 * 24 * 3), namespaces: ['*'], keep: 2160, errors: [] }],
    locations: [{ name: 'minio-seoul', provider: 'aws', bucket: 'k8s-backup', prefix: c.id, url: 'https://minio.city.go.kr:9000', region: 'kr-seoul', insecure: false, phase: 'Available', message: '', isDefault: true }],
    restores: [{ name: `restore-portal-${daily(14).slice(6)}`, backup: daily(14), phase: 'Completed', started: ago(60 * 24 * 14), warnings: 1, errors: 0, reason: '' }],
  }
}
function costs(c: ClusterDef) {
  const rows = [...new Set(appsOf(c).map(a => a.ns))].map(ns => {
    const list = appsOf(c).filter(a => a.ns === ns)
    const cpu = list.reduce((s, a) => s + a.cpu * a.want, 0), memory = list.reduce((s, a) => s + (a.mem / 1024) * a.want, 0), storage = list.filter(a => a.kind === 'StatefulSet').reduce((s, a) => s + a.want * (ns === 'payment' ? 100 : 20), 0)
    const monthly = Math.round(cpu * 45 * 730 + memory * 6 * 730 + storage * 120)
    return { namespace: ns, cpu: Math.round(cpu * 100) / 100, memory: Math.round(memory * GiB), storage: storage * GiB, monthly, ...(c === PROD ? { measured: Math.round(monthly * 0.82) } : {}) }
  })
  return { rates: { cpuHour: 45, memGbHour: 6, storageGbMonth: 120, currency: 'KRW' }, opencost: c === PROD, rows }
}
const access = (c: ClusterDef) => ({
  rows: c.readOnly ? [{ name: 'moavi-viewer', role: 'view', scope: '*', expires: ahead(21), by: 'admin' }] : [
    { name: 'vendor-shop-maint', role: 'edit', scope: 'shop', expires: ahead(5), by: 'kim.ops' },
    { name: 'audit-2026q4', role: 'view', scope: '*', expires: ahead(18), by: 'admin' },
  ],
})

// ---------------------------------------------------------------- 서버 연결 · 멈추면? · 장애
function placement(c: ClusterDef) {
  const places = c.nodes.map(n => ({
    node: n.name, controlPlane: n.cp, ready: n.status !== 'NotReady', pods: appsOf(c).flatMap(a => podsOf(c, a)).filter(p => p.node === n.name).length + (n.cp ? 6 : 3),
    vm: n.vmid ? { connectionId: PVE, cluster: PVE_NAME, host: n.host!, vmid: n.vmid, name: n.name, status: 'running', sure: true } : null,
  }))
  const host = (h: string) => `${PVE_NAME} / ${h}`
  // 실제 findRisks 와 같은 규칙: 제어 노드 과반이 한 서버에 / 여러 파드 앱이 한 서버에만
  const risks: any[] = []
  const linked = c.nodes.filter(n => n.host)
  const hosts = new Set(linked.map(n => n.host!))
  const cps = c.nodes.filter(n => n.cp)
  if (cps.length > 1 && hosts.size > 1) for (const h of hosts) {
    const here = cps.filter(n => n.host === h)
    if (here.length && cps.length - here.length < Math.floor(cps.length / 2) + 1) risks.push({ level: 'bad', code: here.length === cps.length ? 'control-plane' : 'quorum', host: host(h), names: here.map(n => n.name), total: cps.length })
  }
  if (hosts.size > 1) {
    const per = new Map<string, string[]>()
    for (const a of appsOf(c)) {
      if (a.kind === 'DaemonSet') continue
      const run = podsOf(c, a).filter(p => p.ok)
      const at = new Set(run.map(p => c.nodes.find(n => n.name === p.node)?.host))
      if (run.length > 1 && at.size === 1 && [...at][0]) per.set([...at][0]!, [...(per.get([...at][0]!) ?? []), `${a.ns}/${a.name}`])
    }
    for (const [h, names] of per) risks.push({ level: 'warn', code: 'workload', host: host(h), names: names.sort() })
  }
  return { places, risks, unreadable: [], apps: appUse(c) }
}
function outages(c: ClusterDef) {
  if (c !== PROD) return { open: null, past: [] }
  const gone = c.nodes.filter(n => n.host === 'pve-node-12').map(n => n.name)
  const hit = lossOf(placement(c).places as NodePlace[], appUse(c) as any, new Set(gone))
  return {
    open: null,
    past: [{
      clusterId: c.id, cluster: c.name, at: ago(60 * 24 * 11 + 40), end: ago(60 * 24 * 11 + 12), hosts: [`${PVE_NAME} / pve-node-12`], nodes: gone, manage: hit.manage,
      stopped: hit.stopped, reduced: hit.reduced, place: { connId: PVE, host: 'pve-node-12' },
    }],
  }
}

function vmbackup(c: ClusterDef) {
  return {
    rows: c.nodes.filter(n => n.vmid).map((n, i) => ({
      node: n.name, controlPlane: n.cp, cluster: PVE_NAME, host: n.host!, vmid: n.vmid!, inJob: c === DEV && i === 2 ? false : true, last: c === DEV && i === 2 ? null : ago(60 * (n.cp ? 7 : 31) + i * 3),
      storage: 'pbs-main', level: c === DEV && i === 2 ? 'bad' : 'ok', why: c === DEV && i === 2 ? 'nojob' : 'ok',
    })),
    unreadable: [],
  }
}

// ---------------------------------------------------------------- 보안 점검 · 정책 · 저장소 · 이미지 저장소
function cis(c: ClusterDef) {
  const item = (id: string, text: string, status: 'FAIL' | 'WARN', fix: string, actual?: string) => ({ id, text, status, fix, scored: status === 'FAIL', actual })
  const benchmark = c.distro === 'k3s' ? 'k3s-cis-1.11' : 'rke2-cis-1.11'
  return {
    benchmark, running: false,
    nodes: c.nodes.filter(n => n.vmid).slice(0, c === PROD ? 5 : 3).map(n => n.cp
      ? { node: n.name, role: 'server', state: 'done', at: ago(60 * 20), pass: 58, fail: 1, warn: 9, items: [item('1.1.12', 'etcd 데이터 디렉터리 소유자가 etcd:etcd 인지', 'FAIL', 'chown etcd:etcd /var/lib/rancher/rke2/server/db/etcd', 'root:root'), item('1.2.12', 'admission 플러그인 AlwaysPullImages 사용', 'WARN', 'kube-apiserver 에 --enable-admission-plugins=...,AlwaysPullImages')] }
      : { node: n.name, role: 'worker', state: 'done', at: ago(60 * 20), pass: 21, fail: 0, warn: 3, items: [item('4.2.6', '--protect-kernel-defaults=true', 'WARN', 'kubelet 설정에 protect-kernel-defaults: true')] }),
  }
}
function policy(c: ClusterDef) {
  return {
    supported: c !== EDGE,
    rules: [{ id: 'registries', mode: 'deny', registries: ['harbor.city.go.kr', 'registry.k8s.io', 'quay.io', 'docker.io'] }, { id: 'noLatest', mode: 'warn' }, { id: 'limits', mode: 'warn' }, { id: 'privileged', mode: 'deny' }, { id: 'label', mode: 'off', label: 'owner' }],
    skip: ['kube-system', 'monitoring'],
    violations: c === EDGE ? [] : [
      { rule: 'noLatest', namespace: 'portal', target: 'Deployment/search', detail: 'harbor.city.go.kr/portal/search:latest' },
      { rule: 'limits', namespace: c === DEV ? 'ci' : 'shop', target: c === DEV ? 'Deployment/jenkins' : 'Deployment/order-worker', detail: 'limits.memory 없음' },
    ],
    preview: { registries: 0, noLatest: 1, limits: 1, privileged: 0, label: 7 },
  }
}
function storage(c: ClusterDef) {
  const disks = appsOf(c).filter(a => a.kind === 'StatefulSet').flatMap(a => podsOf(c, a).map((p, i) => ({ claim: `${a.ns}/data-${a.name}-${i}`, volume: `pvc-${(a.name.length * 7919 + i).toString(16)}e1c-4a7b-9d2e`, size: a.ns === 'payment' ? '100Gi' : '20Gi', class: 'moavi-ceph-rbd', node: p.node, state: 'Bound' })))
  return {
    link: c.readOnly ? null : { connectionId: PVE, url: 'https://10.10.10.1:8006', region: 'pve-cluster-001', user: 'moavi-csi@pve', owner: 1, doing: 'setup', status: 'done', step: 'done', startedAt: ago(60 * 24 * (c.createdDays - 1)), stalled: false },
    classes: c.readOnly ? [{ name: 'gp3', driver: 'ebs.csi.aws.com', storage: '', fs: 'ext4', keep: false, isDefault: true, ours: false, used: 2 }] : [
      { name: 'moavi-ceph-rbd', driver: 'csi.proxmox.sinextra.dev', storage: 'ceph-rbd', fs: 'ext4', keep: true, isDefault: true, ours: true, used: disks.length },
      { name: 'local-path', driver: 'rancher.io/local-path', storage: '', fs: '', keep: false, isDefault: false, ours: false, used: 0 },
    ],
    disks, foreign: false, nodes: c.nodes.map(n => ({ name: n.name, ready: true, uses: disks.filter(d => d.node === n.name).length, zone: n.host ?? '' })),
    claims: c === DEV ? [{ ns: 'ci', name: 'jenkins-home', size: '30Gi', class: 'local-path' }, { ns: 'ci', name: 'gitea-data', size: '20Gi', class: 'local-path' }] : [], old: [], move: null,
  }
}
const storageOptions = () => ({ region: 'pve-cluster-001', storages: [{ name: 'ceph-rbd', type: 'rbd', shared: true, hosts: ['pve-node-01', 'pve-node-02', 'pve-node-08', 'pve-node-12'], free: 18.4 * 1024 * GiB, total: 32 * 1024 * GiB }, { name: 'local-lvm', type: 'lvmthin', shared: false, hosts: ['pve-node-01'], free: 1.2 * 1024 * GiB, total: 1.8 * 1024 * GiB }], urls: ['https://10.10.10.1:8006'] })
const registry = (c: ClusterDef) => ({
  registries: c.readOnly ? [] : [{ name: 'harbor-city', server: 'harbor.city.go.kr', user: 'robot$k8s-pull', namespaces: appsOf(c).filter(a => a.image.startsWith('harbor')).map(a => a.ns).filter((v, i, s) => s.indexOf(v) === i).map(ns => ({ ns, attached: ns !== 'portal', updated: ago(60 * 24 * 4) })) }],
})

// ---------------------------------------------------------------- 함대 (여러 클러스터)
function fleetApps() {
  return all().map(c => ({ id: c.id, name: c.name, readOnly: c.readOnly, state: c.readOnly ? 'denied' : 'ok', apps: c.readOnly ? [] : helmReleases(c).map(r => ({ name: r.name, namespace: r.namespace, chart: r.chart, version: r.chartVersion, status: r.status })) }))
}
function search(q: string) {
  const s = q.toLowerCase().replace(/^image:/, '')
  const hits: any[] = []
  for (const c of all()) {
    for (const a of appsOf(c)) {
      if (a.name.includes(s) || a.ns.includes(s) || (q.startsWith('image:') && a.image.includes(s)))
        hits.push({ clusterId: c.id, cluster: c.name, kind: a.kind, namespace: a.ns, name: a.name, state: `${a.want - (a.bad ?? 0)}/${a.want}`, level: levelOfApp(a) })
    }
    for (const n of c.nodes) if (n.name.includes(s)) hits.push({ clusterId: c.id, cluster: c.name, kind: 'Node', namespace: '', name: n.name, state: 'Ready', level: n.pressures?.length ? 'warn' : 'ok' })
  }
  return { hits: hits.slice(0, 50), more: hits.length > 50, unreachable: [] }
}
function compare(a: ClusterDef, b: ClusterDef) {
  const rows: any[] = [{ area: 'version', item: 'Kubernetes', a: a.version, b: b.version }, { area: 'nodes', item: '노드 수', a: String(a.nodes.length), b: String(b.nodes.length) }]
  const relA = helmReleases(a), relB = helmReleases(b)
  for (const name of [...new Set([...relA, ...relB].map(r => r.chart))]) {
    const x = relA.find(r => r.chart === name), y = relB.find(r => r.chart === name)
    if (x?.chartVersion !== y?.chartVersion) rows.push({ area: 'apps', item: name, a: x?.chartVersion ?? '', b: y?.chartVersion ?? '' })
  }
  const nsA = new Set(appsOf(a).map(x => x.ns)), nsB = new Set(appsOf(b).map(x => x.ns))
  for (const ns of [...new Set([...nsA, ...nsB])]) if (nsA.has(ns) !== nsB.has(ns)) rows.push({ area: 'namespaces', item: ns, a: nsA.has(ns) ? '✓' : '', b: nsB.has(ns) ? '✓' : '' })
  rows.push({ area: 'classes', item: 'moavi-ceph-rbd', a: a.readOnly ? '' : '✓', b: b.readOnly ? '' : '✓' })
  return { rows, a: { name: a.name, version: a.version }, b: { name: b.name, version: b.version } }
}

// ---------------------------------------------------------------- MOAVI 가 만든 클러스터 (작업 기록 · 관리)
function builds() {
  const nodeStates = Object.fromEntries(PROD.nodes.map(n => [n.name, { state: 'ready', nic: 'eth0' }]))
  const input = {
    name: 'prod-rke2', connectionId: PVE, image: 'ubuntu-2404', storage: 'ceph-rbd', bridge: 'vmbr1', vlan: 20, gateway: '10.10.20.1', prefix: 24, dns: ['10.10.10.53'], vip: '10.10.20.10', version: 'v1.31.4+rke2r1', distro: 'rke2', offline: true, velero: true,
    serverSize: { cores: 4, memory: 8192, disk: 60 }, workerSize: { cores: 8, memory: 32768, disk: 120 },
    nodes: PROD.nodes.map(n => ({ name: n.name, role: n.cp ? 'server' : 'worker', host: n.host, vmid: n.vmid, ip: n.ip })),
  }
  const log = ['image', 'vms', 'boot', 'first', 'servers', 'workers', 'ready', 'register'].map((step, i) => ({ at: ago(60 * 24 * PROD.createdDays - i * 3), step, text: step === 'register' ? 'MOAVI 에 클러스터를 등록했습니다' : undefined }))
  return [
    { id: 'demo-build-prod', input, status: 'done', step: 'register', nodes: nodeStates, log, version: 'v1.31.4+rke2r1', clusterId: PROD.id, createdAt: ago(60 * 24 * PROD.createdDays + 30), startedAt: ago(60 * 24 * PROD.createdDays + 28), backup: { every: '6h', keep: 28, s3: { endpoint: 'https://minio.city.go.kr:9000', bucket: 'etcd-snapshots', folder: 'prod-rke2', region: 'kr-seoul' } }, heal: { on: true, minutes: 10, restarted: 1, last: { at: ago(60 * 24 * 11 + 35), node: 'k8s-worker-04', did: 'restart', why: 'NotReady 10분' } }, stalled: false },
    { id: 'demo-build-dev', input: { ...input, name: 'dev-k3s', distro: 'k3s', version: 'v1.31.4+k3s1', vlan: 30, gateway: '10.10.30.1', vip: undefined, offline: false, serverSize: { cores: 4, memory: 16384, disk: 60 }, workerSize: { cores: 4, memory: 16384, disk: 80 }, nodes: DEV.nodes.map(n => ({ name: n.name, role: n.cp ? 'server' : 'worker', host: n.host, vmid: n.vmid, ip: n.ip })) }, status: 'done', step: 'register', nodes: Object.fromEntries(DEV.nodes.map(n => [n.name, { state: 'ready' }])), log: log.map(l => ({ ...l, at: ago(60 * 24 * DEV.createdDays) })), version: 'v1.31.4+k3s1', clusterId: DEV.id, createdAt: ago(60 * 24 * DEV.createdDays + 20), startedAt: ago(60 * 24 * DEV.createdDays + 18), stalled: false },
  ]
}
function care(c: ClusterDef) {
  return {
    nodes: c.nodes.map(n => ({ name: n.name, ready: true, version: c.version })), version: c.version,
    versions: c.distro === 'k3s' ? ['v1.31.5+k3s1', 'v1.32.1+k3s1'] : ['v1.31.5+rke2r1', 'v1.32.1+rke2r1'], unread: false, offline: c === PROD,
    backup: c === PROD ? { every: '6h', keep: 28, s3: { endpoint: 'https://minio.city.go.kr:9000', bucket: 'etcd-snapshots', folder: 'prod-rke2', region: 'kr-seoul' } } : null,
  }
}
const snapshots = () => Array.from({ length: 6 }, (_, i) => ({ name: `etcd-snapshot-k8s-master-01-${Math.floor((now() - i * 6 * 3_600_000) / 1000)}`, size: 48 * 1024 * 1024 + i * 211_000, at: ago(i * 360 + 25) }))
const bundles = () => [
  { version: 'v1.31.4+rke2r1', size: 2.31 * GiB, kubeVip: 'v0.8.7', addedAt: ago(60 * 24 * 150), distro: 'rke2', velero: 'v1.15.1', metallb: 'v0.14.9' },
  { version: 'v1.32.1+rke2r1', size: 2.38 * GiB, kubeVip: 'v0.8.7', addedAt: ago(60 * 24 * 9), distro: 'rke2', velero: 'v1.15.1', metallb: 'v0.14.9' },
  { version: 'v1.31.4+k3s1', size: 0.86 * GiB, kubeVip: 'v0.8.7', addedAt: ago(60 * 24 * 70), distro: 'k3s' },
]
const buildOptions = () => ({
  hosts: ['pve-node-01', 'pve-node-02', 'pve-node-04', 'pve-node-05', 'pve-node-08', 'pve-node-12'].map((name, i) => ({ name, online: true, free: (180 - i * 17) * GiB, cores: 64, image: i < 3 })),
  storages: [{ name: 'ceph-rbd', hosts: ['pve-node-01', 'pve-node-02', 'pve-node-04', 'pve-node-05', 'pve-node-08', 'pve-node-12'], shared: true, free: 18.4 * 1024 * GiB }, { name: 'local-lvm', hosts: ['pve-node-01'], shared: false, free: 1.2 * 1024 * GiB }],
  bridges: [{ name: 'vmbr0', hosts: ['pve-node-01', 'pve-node-02', 'pve-node-04', 'pve-node-05', 'pve-node-08', 'pve-node-12'] }, { name: 'vmbr1', hosts: ['pve-node-01', 'pve-node-02', 'pve-node-04', 'pve-node-05', 'pve-node-08', 'pve-node-12'] }],
  nextVmid: 300, usedVmids: [...made.flatMap(m => m.input.nodes.map(n => n.vmid)), 208, 209, 210, 211, 212, 213, 214, 215, 216, 221, 222, 223, 265, 266, 267], unread: [],
})
const repos = () => [{ id: 'repo-harbor', name: 'harbor-charts', url: 'https://harbor.city.go.kr/chartrepo/platform', username: 'robot$charts', hasCa: true, createdAt: ago(60 * 24 * 80) }]

function podLogs(container: string | null) {
  const t = (s: number) => new Date(now() - s * 1000).toISOString()
  const pg = (s: number) => t(s).replace('T', ' ').replace('Z', ' UTC')
  if (container === 'postgres') return [`${t(130)} ${pg(130)} [1] LOG:  starting PostgreSQL 16.6 on x86_64-pc-linux-gnu`, `${t(129)} ${pg(129)} [1] LOG:  listening on IPv4 address "0.0.0.0", port 5432`, `${t(128)} ${pg(128)} [29] FATAL:  could not open file "pg_wal/00000002.history": Permission denied`, `${t(127)} ${pg(127)} [1] LOG:  startup process (PID 29) exited with exit code 1`, `${t(126)} ${pg(126)} [1] LOG:  aborting startup due to startup process failure`].join('\n')
  return Array.from({ length: 12 }, (_, i) => `${t(120 - i * 10)} {"level":"info","msg":"GET /healthz 200","latency_ms":${2 + (i % 5)}}`).join('\n')
}


// ---------------------------------------------------------------- Helm: 읽기용 POST (버전 목록·차트 정보·현재 값·미리보기)
const CHART_INFO: Record<string, { version: string; appVersion: string; description: string; home: string; values: string }> = {
  'kube-prometheus-stack': { version: '96.5.0', appVersion: 'v0.79.2', description: 'Prometheus · Alertmanager · Grafana 로 클러스터를 지켜봅니다', home: 'https://github.com/prometheus-community/helm-charts', values: 'grafana:\n  enabled: true\n  adminPassword: ""\nprometheus:\n  prometheusSpec:\n    retention: 15d\n' },
}
const chartInfo = (name: string) => CHART_INFO[name] ?? { version: '1.4.2', appVersion: '1.4.2', description: `${name} 차트`, home: '', values: 'replicaCount: 1\nresources: {}\n' }
function helmPlan(ns: string, release: string, upgrade: boolean) {
  const row = (kind: string, name: string, change: string) => ({ kind, name, namespace: kind.startsWith('Cluster') ? '' : ns, change })
  return {
    rows: upgrade
      ? [row('Deployment', release, 'change'), row('ConfigMap', `${release}-config`, 'change'), row('Service', release, 'same'), row('ServiceAccount', release, 'same')]
      : [row('ServiceAccount', release, 'add'), row('ConfigMap', `${release}-config`, 'add'), row('Service', release, 'add'), row('Deployment', release, 'add'), row('ClusterRole', release, 'add'), row('ClusterRoleBinding', release, 'add')],
    open: [{ kind: 'Service', name: release, detail: 'ClusterIP :80' }], disks: [], images: [`docker.io/library/${release}:1.4.2`], warnings: [], crds: 0, crdsLeft: 0,
  }
}
async function helmPost(req: Request, c: ClusterDef) {
  const v: any = await req.json().catch(() => ({}))
  const name = String(v.chart ?? v.ref?.chart ?? (v.ref?.url ? String(v.ref.url).split('/').filter(Boolean).pop() : '') ?? v.release ?? 'app') || String(v.release ?? 'app')
  switch (v.op) {
    case 'list': {
      if (!v.chart) return ok({ charts: Object.keys(CHART_INFO).concat(['argo-cd', 'cert-manager', 'harbor', 'ingress-nginx', 'longhorn', 'metallb', 'opencost', 'trivy-operator', 'velero']).sort().map(n => ({ name: n, version: chartInfo(n).version, description: chartInfo(n).description })) })
      const top = chartInfo(name)
      const [maj, min, pat] = top.version.replace(/^v/, '').split('.').map(Number)
      return ok({ versions: Array.from({ length: 6 }, (_, i) => ({ version: `${maj}.${Math.max(0, min - i)}.${i ? 0 : pat}`, appVersion: top.appVersion })) })
    }
    case 'chart': { const i = chartInfo(name); return ok({ name, version: v.ref?.version || i.version, appVersion: i.appVersion, description: i.description, home: i.home, library: false, values: i.values }) }
    case 'current': {
      const r = helmReleases(c).find(x => x.namespace === v.ns && x.name === v.release)
      if (!r) return json({ error: '릴리스가 없습니다', code: 'helm.noRelease' }, 404)
      return ok({ ...r, values: chartInfo(r.chart).values, source: { url: 'https://prometheus-community.github.io/helm-charts', chart: r.chart }, blocked: '' })
    }
    case 'removal': return ok({ rows: helmPlan(v.ns, v.release, false).rows.map(r => ({ ...r, change: 'remove' })), kept: [], crds: [], disks: [] })
    case 'preview': {
      const i = chartInfo(name)
      return ok({ sha: 'demo', checked: true, chart: { name: v.release, namespace: v.ns, revision: v.upgrade ? 5 : 1, status: 'pending-install', chart: name, chartVersion: v.ref?.version || i.version, appVersion: i.appVersion, updated: new Date().toISOString(), description: '' }, plan: helmPlan(v.ns, v.release, !!v.upgrade) })
    }
    default: return null
  }
}

/** 갓 만든 클러스터에는 아직 없는 것들 (업무 앱의 점검 결과·권한·백업 …). 없으면 undefined → 다른 클러스터와 같은 답 */
function freshView(c: ClusterDef, view: string): any {
  switch (view) {
    case 'security': return { findings: [], total: 0, access: [{ who: 'moavi:moavi', kind: 'ServiceAccount', role: 'cluster-admin', scope: '*', binding: 'moavi' }] }
    case 'rbac': return { items: [], defaults: [] }
    case 'backups': return { ...backups(EDGE), installed: c.made!.charts.includes('velero') }
    case 'access': return { rows: [] }
    case 'certificates': return { ...certificates(c), certManager: c.made!.charts.includes('cert-manager') }
    case 'cis': return { ...cis(c), nodes: [] }
    case 'policy': return { ...policy(c), rules: policy(c).rules.map(r => ({ ...r, mode: 'off' })), skip: [], violations: [], preview: {} }
    case 'storage': return { ...storage(c), link: null, classes: [{ name: 'local-path', driver: 'rancher.io/local-path', storage: '', fs: '', keep: false, isDefault: true, ours: false, used: 0 }] }
    case 'registry': return { registries: [] }
    case 'vmbackup': return { ...vmbackup(c), rows: vmbackup(c).rows.map(r => ({ ...r, inJob: false, last: null, level: 'bad', why: 'nojob' })) }
  }
}

// ---------------------------------------------------------------- 입구
/** GET /api/v1/moavi/kube/** 면 가짜 응답, 아니면 null */
export function kubeDemoResponse(req: Request, path: string, method: string): Response | Promise<Response> | null {
  if (!path.startsWith('/api/v1/moavi/kube/')) return null
  made = madeOf(req)
  if (method === 'POST' && path === '/api/v1/moavi/kube/builds') {
    const taken = { names: [...CLUSTERS.map(c => c.name), ...builds().map(b => b.input.name)], vmids: CLUSTERS.flatMap(c => c.nodes.flatMap(n => (n.vmid ? [n.vmid] : []))) }
    return req.clone().json().catch(() => null).then(v => {
      const r = startMade(req, v, taken), res = json(r.body, r.status)
      if (r.cookie) res.headers.set('Set-Cookie', r.cookie)
      return res
    })
  }
  const gone = method === 'DELETE' && /^\/api\/v1\/moavi\/kube\/(?:builds|clusters)\/([^/]+)$/.exec(path)
  if (gone) return dropMade(req, gone[1]) ? ok({}) : null
  if (method === 'POST') {
    // 바꾸지 않는 Helm 읽기만 (버전 목록·차트·현재 값·미리보기). 설치·삭제 등은 null → 데모에서 막힘
    const m = /^\/api\/v1\/moavi\/kube\/clusters\/([^/]+)\/helm$/.exec(path), c = m && byId(decodeURIComponent(m[1]))
    if (!c || c.readOnly) return null
    return req.clone().json().then((v: any) => (['list', 'chart', 'current', 'removal', 'preview'].includes(v?.op) ? helmPost(req, c) : null)).catch(() => null)
      .then(r => r ?? json({ error: isEn(req) ? 'This action is disabled in demo mode.' : '데모 모드에서는 이 작업을 할 수 없습니다.' }, 403))
  }
  if (method !== 'GET') return null
  const url = new URL(req.url), q = url.searchParams
  const rest = path.slice('/api/v1/moavi/kube/'.length).split('/').map(decodeURIComponent)
  const en = isEn(req)

  switch (rest[0]) {
    case 'clusters': {
      if (rest.length === 1) return ok(all().map(clusterRow))
      const c = byId(rest[1])
      if (!c) return json({ error: en ? 'Cluster not found' : '클러스터를 찾을 수 없습니다' }, 404)
      const sub = rest[2]
      if (!sub) {
        const view = q.get('view') || 'overview', ns = q.get('ns'), kind = q.get('kind') || 'Pod', name = q.get('name') || ''
        const fresh = c.made && freshView(c, view)
        if (fresh) return ok(fresh)
        switch (view) {
          case 'overview': return ok(overview(c))
          case 'topology': return ok(topology(c))
          case 'apps': return ok({ apps: appViews(c, ns) })
          case 'graph': return ns ? ok(graph(c, ns)) : json({ error: 'ns required' }, 400)
          case 'namespaces': return ok(namespaces(c))
          case 'members': return ok(members(ns || 'default'))
          case 'kinds': return ok(kinds())
          case 'list': return ok(listKind(c, kind, ns))
          case 'object': return ok(objectOf(c, kind, ns, name))
          case 'history': return ok(history(c, ns || '', name))
          case 'metrics': return ok(metrics(c, ns, q.get('range') || '1h'))
          case 'security': return ok(security(c))
          case 'rbac': return ok(rbac())
          case 'vulnerabilities': return ok(vulns(c))
          case 'certificates': return ok(certificates(c))
          case 'helm': {
            if (ns && name) { const d = helmDetail(c, ns, name); return d ? ok(d) : json({ error: 'release not found' }, 404) }
            return ok({ denied: c.readOnly, releases: c.readOnly ? [] : helmReleases(c) })
          }
          case 'gitops': return ok(gitops(c))
          case 'backups': return ok(backups(c))
          case 'costs': return ok(costs(c))
          case 'access': return ok(access(c))
          case 'events': return ok({ events: eventsOf(c) })
          default: return json({ error: 'unknown view' }, 404)
        }
      }
      const fresh = c.made && !q.get('options') && freshView(c, sub)
      if (fresh) return ok(fresh)
      switch (sub) {
        case 'placement': return ok(placement(c))
        case 'outages': return ok(outages(c))
        case 'vmbackup': return ok(vmbackup(c))
        case 'cis': return ok(cis(c))
        case 'policy': return ok(policy(c))
        case 'storage': return ok(q.get('options') ? storageOptions() : storage(c))
        case 'registry': return ok(registry(c))
        case 'apps': return ok(null)
        case 'accordion': return ok({ nodes: [], consoles: [], backups: null, alerts: null })
        case 'pod': {
          if (q.get('do') === 'logs') { const lines = podLogs(q.get('container')).split('\n'), n = Number(q.get('tail')) || 0; return ok({ text: (n ? lines.slice(-n) : lines).join('\n') }) }
          if (q.get('do') === 'files') return ok({ path: q.get('path') || '/', rows: [{ name: 'app', dir: true, link: '', size: 4096, mode: 'drwxr-xr-x', modified: ago(60 * 24 * 3) }, { name: 'config.yaml', dir: false, link: '', size: 1832, mode: '-rw-r--r--', modified: ago(60 * 26) }, { name: 'tmp', dir: true, link: '', size: 4096, mode: 'drwxrwxrwt', modified: ago(5) }] })
          return json({ error: en ? 'Not available in demo mode.' : '데모에서는 내려받을 수 없습니다.' }, 403)
        }
        default: return ok(null)
      }
    }
    case 'dashboard': {
      const t = q.get('trend')
      if (t) return ok(trend(q.get('range') || '1h', t))
      return ok(all().map(c => ({ id: c.id, name: c.name, readOnly: c.readOnly, state: dashState(c) })))
    }
    case 'apps': return ok(fleetApps())
    case 'search': return ok(search(q.get('q') || ''))
    case 'compare': {
      const a = byId(q.get('a') || ''), b = byId(q.get('b') || '')
      if (!a || !b) return json({ error: en ? 'Cluster not found' : '클러스터를 찾을 수 없습니다' }, 404)
      if (a === b) return json({ error: en ? 'Pick two different clusters' : '서로 다른 두 클러스터를 고르세요' }, 400)
      return ok(compare(a, b))
    }
    case 'builds': {
      if (rest.length === 1) return ok(q.get('connection') ? buildOptions() : [...builds(), ...made.map(m => buildOf(m))])
      const b = [...builds(), ...made.filter(m => !m.input.purpose && isDone(m)).map(m => buildOf(m))].find(x => x.id === rest[1])
      if (!b) return json({ error: 'build not found' }, 404)
      const c = byId(b.clusterId!)!
      if (q.get('snapshots')) return ok(c.made ? [] : snapshots())
      if (q.get('leaving')) return ok({ moves: 4, blocked: [], volumes: [], ready: true, lastWorker: workers(c).length <= 1 })
      if (q.get('download')) return json({ error: en ? 'Not available in demo mode.' : '데모에서는 내려받을 수 없습니다.' }, 403)
      return ok(care(c))
    }
    case 'bundles': return ok(bundles())
    case 'repos': return ok(repos())
    default: return null
  }
}
