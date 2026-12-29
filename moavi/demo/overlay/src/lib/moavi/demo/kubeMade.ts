// MOAVI 데모 — '새로 만들기'·'아코디언용 서버 준비' 를 끝까지 해 볼 수 있게 (실제로 만들어지는 것은 없음)
//  - 방문자마다 따로: 쿠키의 임의 번호로 나누고 서버 메모리에만 둠 (2시간 뒤 또는 데모를 다시 시작하면 사라짐)
//  - 진행은 시작한 때부터 지난 시간으로 계산. 입력 검사는 실제 경로와 같은 규칙 (build/plan.ts)
//  - 공개키·이미지 저장소 비밀번호·앱 설정값은 보관하지 않음
import { CATALOG } from '@/lib/moavi/kube/helm/catalog'
import { buildInput, type BuildInput } from '@/lib/moavi/kube/build/plan'

const COOKIE = 'moavi_demo_kube'
const KEEP_MS = 2 * 3_600_000
const MAX_EACH = 5
const MAX_VISITORS = 500

type Input = Omit<BuildInput, 'sshKey'>
export type Made = { id: string; clusterId: string; input: Input; charts: string[]; at: number }
type Store = Map<string, Made[]>
const store: Store = ((globalThis as any).__moaviDemoKubeMade ??= new Map())

/** 단계마다 걸리는 시간(초) */
const PACE: [string, number][] = [['image', 4], ['vms', 7], ['boot', 7], ['first', 8], ['servers', 7], ['workers', 7], ['ready', 4], ['register', 3]]
const paceOf = (v: Input) => PACE.slice(0, v.purpose ? 3 : undefined).filter(([s]) => (s !== 'servers' || v.nodes.filter(n => n.role === 'server').length > 1) && (s !== 'workers' || v.nodes.some(n => n.role === 'worker')))
const totalMs = (m: Made) => paceOf(m.input).reduce((s, [, sec]) => s + sec * 1000, 0)
export const isDone = (m: Made, now = Date.now()) => now - m.at >= totalMs(m)

function visitorOf(req: Request): string | null {
  return /(?:^|;\s*)moavi_demo_kube=([a-f0-9-]{36})(?:;|$)/.exec(req.headers.get('cookie') || '')?.[1] ?? null
}
/** 이 방문자가 만든 것 (오래된 것은 빼고) */
export function madeOf(req: Request): Made[] {
  const id = visitorOf(req)

  return (id ? store.get(id) ?? [] : []).filter(m => Date.now() - m.at < KEEP_MS)
}

/** 화면이 읽는 진행 기록 (BuildPublic 과 같은 모양) */
export function buildOf(m: Made, now = Date.now()) {
  const v = m.input, pace = paceOf(v), done = isDone(m, now)
  let left = now - m.at, at = 0
  const log: { at: string; step: string }[] = []
  let from = m.at
  for (let i = 0; i < pace.length; i++) {
    log.push({ at: new Date(from).toISOString(), step: pace[i][0] })
    at = i
    if (left < pace[i][1] * 1000) break
    left -= pace[i][1] * 1000
    from += pace[i][1] * 1000
  }
  const order = (s: string) => PACE.findIndex(([x]) => x === s)
  const now_ = order(pace[at][0])
  const stateOf = (n: Input['nodes'][number], first: boolean) => {
    const joins = order(first ? 'first' : n.role === 'server' ? 'servers' : 'workers')
    if (done || now_ > order('ready')) return 'ready'

    return now_ > joins ? 'joined' : now_ > order('boot') ? 'boot' : now_ > order('vms') ? 'vm' : 'wait'
  }
  const lead = v.nodes.find(n => n.role === 'server')

  return {
    id: m.id, input: v, status: done ? 'done' : 'running', step: pace[at][0], stalled: false, log,
    nodes: Object.fromEntries(v.nodes.map(n => [n.name, { state: stateOf(n, n === lead), ...(v.purpose && done ? { nic: 'eth0' } : {}) }])),
    ...(v.purpose ? {} : { version: versionOf(v) }), ...(done && !v.purpose ? { clusterId: m.clusterId } : {}),
    createdAt: new Date(m.at).toISOString(), startedAt: new Date(m.at).toISOString(),
  }
}
export const versionOf = (v: Input) => (v.version !== 'stable' ? v.version : v.distro === 'rke2' ? 'v1.31.4+rke2r1' : 'v1.31.4+k3s1')
/** 함께 고른 앱 */
export const chartsOf = (m: Made) => CATALOG.filter(a => m.charts.includes(a.chart))

type Reply = { status: number; body: any; cookie?: string }
/** 만들기 시작. taken: 데모에 이미 있는 이름과 VM 번호 */
export function startMade(req: Request, sent: any, taken: { names: string[]; vmids: number[] }): Reply {
  const bad = (status: number, error: string, code?: string): Reply => ({ status, body: { error, ...(code ? { code } : {}) } })
  const parsed = buildInput.safeParse(sent)
  if (!parsed.success) {
    const own = parsed.error.issues.find(i => i.code === 'custom' && !i.path.length)

    return bad(400, 'Invalid value', own && `build.${own.message}`)
  }
  const { sshKey: _key, ...v } = parsed.data
  const mine = madeOf(req)
  if (taken.names.includes(v.name) || mine.some(m => m.input.name === v.name)) return bad(409, 'A cluster with this name exists', 'build.name')
  const used = new Set([...taken.vmids, ...mine.flatMap(m => m.input.nodes.map(n => n.vmid))])
  if (v.nodes.some(n => used.has(n.vmid))) return bad(409, 'VM ID in use', 'build.vmidUsed')
  const visitor = visitorOf(req) ?? crypto.randomUUID()
  const id = crypto.randomUUID()
  const m: Made = { id: `demo-made-${id}`, clusterId: `demo-k8s-${id}`, input: v, charts: Array.isArray(sent?.apps) ? sent.apps.slice(0, 30).map((a: any) => String(a?.chart)) : v.velero ? ['velero'] : [], at: Date.now() }
  store.delete(visitor) // 다시 넣어 가장 최근으로
  store.set(visitor, [...mine, m].slice(-MAX_EACH))
  while (store.size > MAX_VISITORS) store.delete(store.keys().next().value!)

  return { status: 201, body: { data: buildOf(m) }, cookie: `${COOKIE}=${visitor}; Path=/api/v1/moavi/kube; Max-Age=${KEEP_MS / 1000}; HttpOnly; SameSite=Lax` }
}
/** 기록 지우기·클러스터 빼기. 이 방문자가 만든 것이 아니면 false */
export function dropMade(req: Request, id: string): boolean {
  const visitor = visitorOf(req), mine = madeOf(req)
  if (!visitor || !mine.some(m => m.id === id || m.clusterId === id)) return false
  store.set(visitor, mine.filter(m => m.id !== id && m.clusterId !== id))

  return true
}
