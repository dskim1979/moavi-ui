// MOAVI 백업 콘솔 — 공통 규칙 (켜짐 여부 · 작업·실행 자료를 한 모양으로 정리)
//  화면: components/moavi/backup/* · 연결: moavi/scripts/rebrand-moavi.py 의 백업 콘솔 patch()
//  모든 빌드에서 켬. 문제가 있으면 MOAVI_BACKUP_CONSOLE 를 false 로 바꾸면 기존 화면 그대로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

export const MOAVI_BACKUP_CONSOLE: boolean = true

export type ConsoleStatus = 'ok' | 'warning' | 'failed' | 'running'
export type ConsoleJobType = 'backup' | 'sync' | 'verify' | 'prune' | 'gc' | 'tape'

export interface ConsoleSession {
  key: string
  source: 'pve' | 'pbs'
  connId: string
  connName: string
  jobKey: string | null
  name: string
  type: ConsoleJobType
  manual: boolean
  start: number
  end: number | null
  durationSec: number | null
  status: ConsoleStatus
  failed: number | null
  total: number | null
  reason: string
  run?: any
  upid?: string
}

export interface ConsoleJob {
  key: string
  source: 'pve' | 'pbs'
  connId: string
  connName: string
  id: string
  name: string
  type: ConsoleJobType
  enabled: boolean
  schedule: string
  target: string
  running: boolean
  lastStatus: ConsoleStatus | null
  lastAt: number | null
  lastReason: string
  nextRun: number | null
  raw: any
}

/** PVE 실행 상태 → 콘솔 상태. 뒤처리 실패(post_step_failed)는 백업 자체는 성공이라 경고 */
export function pveRunStatus(status: string): ConsoleStatus {
  if (status === 'ok') return 'ok'
  if (status === 'running') return 'running'
  if (status === 'warning' || status === 'post_step_failed') return 'warning'

  return 'failed'
}

/** PBS 작업·태스크 상태 문자열 → 콘솔 상태 (없으면 null) */
export function pbsTaskStatus(state: unknown): ConsoleStatus | null {
  if (typeof state !== 'string' || !state) return null
  if (state === 'OK' || state === 'ok') return 'ok'
  if (/^running$/i.test(state)) return 'running'
  if (/^warn/i.test(state)) return 'warning'

  return 'failed'
}

const PBS_WORKER_TYPE: Record<string, ConsoleJobType> = {
  syncjob: 'sync',
  verificationjob: 'verify',
  verify: 'verify',
  prunejob: 'prune',
  prune: 'prune',
  garbage_collection: 'gc',
  'tape-backup-job': 'tape',
  'tape-backup': 'tape',
}

const toEpoch = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v !== 'string' || !v) return null
  const ms = Date.parse(v)

  return Number.isNaN(ms) ? null : Math.floor(ms / 1000)
}

export function pveJobRow(conn: { id: string; name?: string; host?: string }, job: any, runsEntry: any): ConsoleJob {
  const last = runsEntry?.lastRun ?? null
  const lastStatus = last ? pveRunStatus(last.status) : null

  return {
    key: `pve:${conn.id}:${job.id}`,
    source: 'pve',
    connId: conn.id,
    connName: conn.name || conn.host || conn.id,
    id: job.id,
    name: job.comment || job.id,
    type: 'backup',
    enabled: !!job.enabled,
    schedule: job.schedule || '',
    target: job.storage || '',
    running: lastStatus === 'running',
    lastStatus,
    lastAt: last ? (last.end ?? last.start) : null,
    lastReason: last?.statusDetail?.reason || '',
    nextRun: job.enabled && job.nextRun ? job.nextRun : null,
    raw: job,
  }
}

export function pbsJobRow(conn: { id: string; name?: string; host?: string }, job: any, runningIds: Set<string>): ConsoleJob {
  const lastStatus = pbsTaskStatus(job.lastRunState)
  const running = lastStatus === 'running' || runningIds.has(`${job.type}:${job.id}`)

  return {
    key: `pbs:${conn.id}:${job.type}:${job.id}`,
    source: 'pbs',
    connId: conn.id,
    connName: conn.name || conn.host || conn.id,
    id: job.id,
    name: job.comment || job.id,
    type: job.type,
    enabled: job.enabled !== false,
    schedule: job.schedule || '',
    target: job.store || job.datastore || '',
    running,
    lastStatus: lastStatus === 'running' ? null : lastStatus,
    lastAt: toEpoch(job.lastRunEndtime),
    lastReason: lastStatus === 'failed' || lastStatus === 'warning' ? String(job.lastRunState) : '',
    nextRun: toEpoch(job.nextRun),
    raw: job,
  }
}

export function pveRunSession(conn: { id: string; name?: string; host?: string }, run: any, job: { key: string; name: string } | null, manualName: string): ConsoleSession {
  return {
    key: `pve:${conn.id}:${run.id}`,
    source: 'pve',
    connId: conn.id,
    connName: conn.name || conn.host || conn.id,
    jobKey: job?.key ?? null,
    name: job?.name ?? manualName,
    type: 'backup',
    manual: !job,
    start: run.start,
    end: run.end ?? null,
    durationSec: run.durationSec ?? null,
    status: pveRunStatus(run.status),
    failed: run.statusDetail?.failed ?? null,
    total: run.statusDetail?.total ?? null,
    reason: run.statusDetail?.reason || '',
    run,
  }
}

/** PBS 태스크 중 작업과 관련된 것만 (VM 백업 태스크·로그 정리 등은 null) */
export function pbsTaskSession(conn: { id: string; name?: string; host?: string }, task: any, jobs: ConsoleJob[]): ConsoleSession | null {
  const type = PBS_WORKER_TYPE[task.worker_type]

  if (!type) return null
  const workerId = String(task.worker_id || '')
  const parts = workerId.split(':')
  const job = jobs.find(j => j.type === type && (j.id === parts[parts.length - 1] || j.id === workerId || j.id === `gc-${workerId}`))
  const status: ConsoleStatus = task.endtime ? (pbsTaskStatus(task.status) ?? 'ok') : 'running'

  return {
    key: `pbs:${conn.id}:${task.upid}`,
    source: 'pbs',
    connId: conn.id,
    connName: conn.name || conn.host || conn.id,
    jobKey: job?.key ?? null,
    name: job?.name ?? (workerId || type),
    type,
    manual: false,
    start: task.starttime,
    end: task.endtime ?? null,
    durationSec: task.endtime ? task.endtime - task.starttime : null,
    status,
    failed: null,
    total: null,
    reason: status === 'failed' || status === 'warning' ? String(task.status || '') : '',
    upid: task.upid,
  }
}

/** PVE prune-backups (문자열·객체) → 마법사 입력값 */
export function parsePrune(prune: unknown, maxfiles?: unknown): Record<'keepLast' | 'keepHourly' | 'keepDaily' | 'keepWeekly' | 'keepMonthly' | 'keepYearly', string> {
  const out = { keepLast: '', keepHourly: '', keepDaily: '', keepWeekly: '', keepMonthly: '', keepYearly: '' }
  const read = (name: string): unknown => {
    if (typeof prune === 'string') return new RegExp(`keep-${name}=(\\d+)`).exec(prune)?.[1]
    if (prune && typeof prune === 'object') return (prune as Record<string, unknown>)[`keep-${name}`]

    return undefined
  }
  const put = (field: keyof typeof out, name: string) => {
    const v = read(name)

    if (v !== undefined && v !== null && String(v) !== '') out[field] = String(v)
  }

  put('keepLast', 'last')
  put('keepHourly', 'hourly')
  put('keepDaily', 'daily')
  put('keepWeekly', 'weekly')
  put('keepMonthly', 'monthly')
  put('keepYearly', 'yearly')
  if (!out.keepLast && typeof maxfiles === 'number' && maxfiles > 0 && Object.values(out).every(v => !v)) out.keepLast = String(maxfiles)

  return out
}

/** 목록 API 의 정리된 작업 → lib/backups/coverage 가 읽는 PVE 원래 모양 */
export function toCoverageJob(job: any) {
  return {
    id: job.id,
    enabled: job.enabled ? 1 : 0,
    node: job.node || undefined,
    pool: job.pool || undefined,
    vmid: job.selectionMode === 'include' ? (job.vmids || []).join(',') : undefined,
    all: job.selectionMode === 'all' || job.selectionMode === 'exclude' ? 1 : 0,
    exclude: (job.excludedVmids || []).join(','),
  }
}

const KEEP_FIELDS = ['keepLast', 'keepHourly', 'keepDaily', 'keepWeekly', 'keepMonthly', 'keepYearly']

/** 작업 마법사 입력 → POST·PUT /backup-jobs 본문. 서버는 'exclude' 를 따로 받지 않음: 제외는 all + excludedVmids */
export function buildJobBody(form: any) {
  const body: Record<string, unknown> = {
    enabled: form.enabled,
    storage: form.storage,
    schedule: form.schedule,
    node: form.node,
    mode: form.mode,
    compress: form.compress,
    selectionMode: form.selectionMode === 'exclude' ? 'all' : form.selectionMode,
    pool: form.selectionMode === 'pool' ? form.pool : '',
    vmids: form.selectionMode === 'include' ? form.vmids : [],
    excludedVmids: form.selectionMode === 'exclude' ? form.excludedVmids : [],
    comment: String(form.comment || '').trim(),
    mailto: form.mailto,
    mailnotification: form.mailnotification,
  }

  for (const field of KEEP_FIELDS) if (Number(form[field]) > 0) body[field] = Number(form[field])

  return body
}

/** 복구 마법사 입력 → POST /nodes/:node/restore 본문 (RestoreVmDialog 와 같은 규칙) */
export function buildRestoreBody(input: { pbsId: string; point: any; vmid: number; guestType: 'qemu' | 'lxc'; targetExists: boolean; storage?: string; bwlimit?: string; unique?: boolean; start?: boolean; live?: boolean; name?: string; restoreTags?: boolean }) {
  const { pbsId, point, vmid, guestType, targetExists, storage, bwlimit, unique, start, live, name, restoreTags = true } = input
  const body: Record<string, unknown> = {
    vmid,
    type: guestType,
    pbsBackup: {
      pbsId,
      datastore: point.datastore,
      namespace: point.namespace || '',
      backupPath: `backup/${point.backupType}/${point.backupId}/${point.backupTimeIso}`,
    },
  }

  if (targetExists) body.force = true
  if (storage) body.storage = storage
  if (bwlimit) body.bwlimit = Number.parseInt(bwlimit, 10)
  if (unique) body.unique = true
  if (start) body.start = true
  if (live && guestType === 'qemu') body.live = true
  if (name) body.name = name
  if (!restoreTags) body.restoreTags = false

  return body
}

export type FlowState = 'running' | 'ok' | 'warning' | 'failed' | 'off'
export type FlowKind = 'backup' | 'replication' | 'tape'
export interface FlowNode { id: string; kind: 'cluster' | 'datastore' | 'external' | 'tape'; col: number; title: string; sub: string }
export interface FlowEdge { id: string; from: string; to: string; kind: FlowKind; state: FlowState; jobs: string[]; nextRun: number | null }

const STATE_RANK: Record<FlowState, number> = { running: 4, failed: 3, warning: 2, ok: 1, off: 0 }

function jobFlowState(job: ConsoleJob): FlowState {
  if (job.running) return 'running'
  if (!job.enabled) return 'off'
  if (job.lastStatus === 'failed' || job.lastStatus === 'warning') return job.lastStatus

  return 'ok'
}

const hostOf = (url: unknown): string => {
  try {
    return new URL(String(url)).hostname
  } catch {
    return ''
  }
}

/**
 * 백업 데이터 흐름: 클러스터 → 데이터스토어 → 복제본 → 테이프. 실제 작업에서만 만듦 (작업이 없으면 선도 없음)
 *  pbs: [{ conn, datastores: 이름[], remotes: [{ name, host }] }], pveStorages: { connId: [{ id, datastore }] }
 *  복제 = PBS 동기화 작업. 기본은 pull(remote → store), sync-direction=push 면 반대
 */
export function buildBackupFlow(input: { jobs: ConsoleJob[]; pbs: any[]; pveStorages: Record<string, any[]> }) {
  const { jobs, pbs, pveStorages } = input
  const nodes = new Map<string, FlowNode>()
  const edges = new Map<string, FlowEdge>()
  const pbsName = (c: any) => c.name || c.host || c.id
  const addNode = (n: FlowNode) => {
    const had = nodes.get(n.id)

    if (!had) nodes.set(n.id, n)
    else if (n.col > had.col) had.col = n.col

    return n.id
  }
  const dsNode = (entry: any, store: string, col: number) => addNode({ id: `ds:${entry.conn.id}:${store}`, kind: 'datastore', col, title: store, sub: pbsName(entry.conn) })
  const findStore = (store: string) => {
    const hits = pbs.filter(e => (e.datastores || []).includes(store))

    return hits.length === 1 ? hits[0] : null
  }
  const addEdge = (from: string, to: string, kind: FlowKind, job: ConsoleJob) => {
    const id = `${from}>${to}`
    const state = jobFlowState(job)
    const had = edges.get(id)

    if (!had) {
      edges.set(id, { id, from, to, kind, state, jobs: [job.name], nextRun: job.nextRun })

      return
    }
    had.jobs.push(job.name)
    if (STATE_RANK[state] > STATE_RANK[had.state]) had.state = state
    if (job.nextRun && (!had.nextRun || job.nextRun < had.nextRun)) had.nextRun = job.nextRun
  }

  for (const job of jobs) {
    if (job.type === 'backup') {
      const cluster = addNode({ id: `pve:${job.connId}`, kind: 'cluster', col: 0, title: job.connName, sub: 'PVE' })
      const storage = (pveStorages[job.connId] || []).find(st => st.id === job.target)
      const entry = storage?.datastore ? findStore(storage.datastore) : null
      const to = entry
        ? dsNode(entry, storage.datastore, 1)
        : addNode({ id: `st:${job.connId}:${job.target}`, kind: 'external', col: 1, title: job.target, sub: 'PBS' })

      addEdge(cluster, to, 'backup', job)
    } else if (job.type === 'sync') {
      const local = pbs.find(e => e.conn.id === job.connId)

      if (!local) continue
      const remoteName = job.raw.remote
      const remoteStore = job.raw.remoteStore
      const remote = (local.remotes || []).find((r: any) => r.name === remoteName)
      const byHost = remote?.host ? pbs.find(e => hostOf(e.conn.baseUrl) === remote.host && (e.datastores || []).includes(remoteStore)) : null
      const other = byHost || findStore(remoteStore)
      const push = job.raw._raw?.['sync-direction'] === 'push'
      const remoteId = other && other.conn.id !== job.connId
        ? dsNode(other, remoteStore, push ? 2 : 1)
        : addNode({ id: `ext:${remoteName}:${remoteStore}`, kind: 'external', col: push ? 2 : 1, title: remoteStore || remoteName, sub: remoteName || '' })
      const localId = dsNode(local, job.target, push ? 1 : 2)

      if (push) addEdge(localId, remoteId, 'replication', job)
      else addEdge(remoteId, localId, 'replication', job)
    } else if (job.type === 'tape') {
      const local = pbs.find(e => e.conn.id === job.connId)

      if (!local) continue
      const from = dsNode(local, job.target, 1)
      const to = addNode({ id: `tape:${job.connId}:${job.raw.pool || job.id}`, kind: 'tape', col: 3, title: job.raw.pool || job.id, sub: job.raw.drive || '' })

      addEdge(from, to, 'tape', job)
    }
  }

  return { nodes: Array.from(nodes.values()), edges: Array.from(edges.values()) }
}

/** 테이프 드라이브가 동작 중인지: PBS 가 알려 준 활동, 또는 그 드라이브를 쓰는 테이프 작업 실행 */
export function driveActivity(drive: any, jobs: ConsoleJob[], connId: string): string | null {
  const activity = drive?.activity

  if (activity && activity !== 'no-activity') return String(activity)
  if (drive?.state) return String(drive.state)
  if (jobs.some(j => j.type === 'tape' && j.connId === connId && j.running && j.raw?.drive === drive?.name)) return 'writing'

  return null
}

/** 일별 실행 결과 (오래된 날부터) */
export function dailyResults(sessions: ConsoleSession[], days: number, now: Date) {
  const out: { key: string; date: Date; ok: number; warning: number; failed: number }[] = []

  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i)

    out.push({ key: `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`, date: d, ok: 0, warning: 0, failed: 0 })
  }
  const byKey = new Map(out.map(d => [d.key, d]))

  for (const s of sessions) {
    if (s.status === 'running') continue
    const t = new Date(s.start * 1000)
    const day = byKey.get(`${t.getFullYear()}-${t.getMonth()}-${t.getDate()}`)

    if (day) day[s.status]++
  }

  return out
}

/** 최근 24시간 집계 (실행 중은 따로) */
export function last24hCounts(sessions: ConsoleSession[], now: number) {
  const out = { ok: 0, warning: 0, failed: 0, running: 0 }

  for (const s of sessions) {
    if (s.status === 'running') out.running++
    else if (s.start >= now - 86400) out[s.status]++
  }

  return out
}

/** 대시보드 맨 위 전체 상태: 실패·저장소 95% 이상은 위험, 경고·미보호·저장소 85% 이상은 주의 */
export function overallHealth(input: { counts: { failed: number; warning: number }; uncovered: number; usages: number[] }) {
  const { counts, uncovered, usages } = input
  const fullCritical = usages.filter(u => u >= 95).length
  const fullWarning = usages.filter(u => u >= 85 && u < 95).length
  let level: 'ok' | 'warning' | 'critical' = 'ok'

  if (counts.warning > 0 || uncovered > 0 || fullWarning > 0) level = 'warning'
  if (counts.failed > 0 || fullCritical > 0) level = 'critical'

  return { level, failed: counts.failed, warning: counts.warning, uncovered, fullStores: fullCritical + fullWarning }
}

/** 다음 실행 예정: 활성 작업 중 일정이 있는 것, 가까운 순 */
export function upcomingRuns(jobs: ConsoleJob[], limit: number) {
  return jobs
    .filter(j => j.enabled && j.nextRun)
    .sort((a, b) => Number(a.nextRun) - Number(b.nextRun))
    .slice(0, limit)
}

/** 흐름도 열 위치: 상자 크기는 고정, 화면 폭이 늘면 열 간격만 늘어남. 쓰는 열만 자리를 차지 */
export function flowColumns(cols: number[], width: number, nodeWidth: number, pad = 8) {
  const used = Array.from(new Set(cols)).sort((a, b) => a - b)
  const step = used.length > 1 ? (width - pad * 2 - nodeWidth) / (used.length - 1) : 0

  return new Map(used.map((col, i) => [col, pad + i * step]))
}

export interface StoreEfficiency { factor: number; original: number; disk: number }

/** 데이터 절감 배수: 원본 크기 ÷ 디스크 사용량 (PBS 화면과 같은 계산, 압축 포함, 마지막 GC 기준). GC 전이면 null */
export function storeEfficiency(gc: any): StoreEfficiency | null {
  const original = Number(gc?.['index-data-bytes'] || 0)
  const disk = Number(gc?.['disk-bytes'] || 0)

  return original > 0 && disk > 0 ? { factor: original / disk, original, disk } : null
}

/** 여러 데이터스토어를 합친 절감 배수 (GC 자료가 있는 곳만) */
export function combinedEfficiency(rows: Array<{ gcStatus?: any }>): StoreEfficiency | null {
  const known = rows.map(r => storeEfficiency(r.gcStatus)).filter((e): e is StoreEfficiency => !!e)
  const original = known.reduce((n, e) => n + e.original, 0)
  const disk = known.reduce((n, e) => n + e.disk, 0)

  return disk > 0 ? { factor: original / disk, original, disk } : null
}

/** 따로 읽은 대시보드 자료를 서버별 한 줄로. 저장소가 오기 전에는 빈 목록, 복구 지점 수가 오기 전(또는 못 읽음)에는 points 가 null.
 *  details(데이터스토어 상세: 절감 배수·GC·백업 대상 수)는 PBS 가 저장소를 훑어야 해서 느림 → 용량(stores)을 먼저 그리고, 오면 같은 이름 행에 덮어씀 */
export function mergeOverview<C extends { id: string }>(
  conns: C[],
  parts: {
    stores?: Record<string, any[] | null>
    details?: Record<string, any[] | null>
    points?: Record<string, number | null>
    devices?: Record<string, Record<string, any[] | null> | null>
  },
) {
  if (!parts.stores) return []

  return conns.map(conn => {
    const detailByName = new Map((parts.details?.[conn.id] || []).map((d: any) => [d.name, d]))
    const rows = (parts.stores?.[conn.id] || []).map((d: any) => (detailByName.has(d.name) ? { ...d, ...detailByName.get(d.name) } : d))
    const devices = parts.devices?.[conn.id]

    return {
      conn,
      datastoreRows: rows,
      datastores: rows.map((d: any) => d.name),
      points: parts.points?.[conn.id] ?? null,
      remotes: devices?.remotes || [],
      drives: devices?.drives || [],
      changers: devices?.changers || [],
      media: devices?.media || [],
    }
  })
}

/** 서버들의 복구 지점 합계. 아직 아무 서버도 값을 모르면 null (0 으로 보이지 않게) */
export function totalPoints(overview: Array<{ points: number | null }>): number | null {
  const known = overview.filter(e => e.points !== null)

  return known.length ? known.reduce((n, e) => n + (e.points as number), 0) : null
}

const backupKey = (connId: string, store: string, ns: string, type: string, id: string) => JSON.stringify([connId, store, ns || '', type, String(id)])

/** PBS 복구 지점 목록 → 게스트별 최신 복구 지점 */
export function addLatestBackups(index: Map<string, { size: number; time: number }>, connId: string, backups: any[]) {
  for (const b of backups) {
    const key = backupKey(connId, b.datastore, b.namespace, b.backupType, b.backupId)
    const had = index.get(key)

    if (!had || Number(b.backupTime) > had.time) index.set(key, { size: Number(b.size || 0), time: Number(b.backupTime) })
  }

  return index
}

/** 보호된 VM 의 최신 백업: 작업이 쓰는 저장소 → PBS·데이터스토어·네임스페이스로 찾음. VMID 는 클러스터끼리 겹칠 수 있어 이름이 하나로 정해질 때만 */
export function vmLatestBackup(
  vm: { connId: string; vmid: string | number; type?: string; jobIds: string[] },
  jobsByKey: Map<string, Pick<ConsoleJob, 'target'>>,
  pveStorages: Record<string, Array<{ id: string; datastore?: string; namespace?: string }>>,
  overview: Array<{ conn: { id: string }; datastoreRows: Array<{ name: string; gcStatus?: any }> }>,
  index: Map<string, { size: number; time: number }>,
) {
  let best: { size: number; time: number; efficiency: StoreEfficiency | null } | null = null

  for (const jobId of vm.jobIds) {
    const target = jobsByKey.get(`pve:${vm.connId}:${jobId}`)?.target
    const storage = (pveStorages[vm.connId] || []).find(s => s.id === target)
    const servers = storage?.datastore ? overview.filter(e => e.datastoreRows.some(d => d.name === storage.datastore)) : []

    if (servers.length !== 1 || !storage?.datastore) continue
    const hit = index.get(backupKey(servers[0].conn.id, storage.datastore, storage.namespace || '', vm.type === 'lxc' ? 'ct' : 'vm', String(vm.vmid)))

    if (hit && (!best || hit.time > best.time)) {
      best = { ...hit, efficiency: storeEfficiency(servers[0].datastoreRows.find(d => d.name === storage.datastore)?.gcStatus) }
    }
  }

  return best
}

export interface ScheduleDescription { key: string; vars?: Record<string, string | number>; days?: string[] }

const WEEK = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

function scheduleDays(text: string): string[] | null {
  const picked = new Set<number>()

  for (const part of text.split(',')) {
    const range = /^([a-z]{3})(?:\.\.([a-z]{3}))?$/.exec(part)

    if (!range) return null
    const from = WEEK.indexOf(range[1])
    const to = range[2] ? WEEK.indexOf(range[2]) : from

    if (from < 0 || to < from) return null
    for (let i = from; i <= to; i++) picked.add(i)
  }

  return [...picked].sort((a, b) => a - b).map(i => WEEK[i])
}

function scheduleTime(text: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(text)

  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null

  return `${m[1].padStart(2, '0')}:${m[2]}`
}

function scheduleOnDays(days: string[], time: string): ScheduleDescription {
  const list = days.join(',')

  if (days.length === 7) return { key: 'sch_daily', vars: { time } }
  if (list === 'mon,tue,wed,thu,fri') return { key: 'sch_weekdays', vars: { time } }
  if (list === 'sat,sun') return { key: 'sch_weekend', vars: { time } }

  return { key: 'sch_days', vars: { time }, days }
}

const SCHEDULE_NAMES: Record<string, ScheduleDescription> = {
  minutely: { key: 'sch_minutely' },
  hourly: { key: 'sch_hourly' },
  daily: { key: 'sch_daily', vars: { time: '00:00' } },
  weekly: { key: 'sch_days', vars: { time: '00:00' }, days: ['mon'] },
  monthly: { key: 'sch_monthly', vars: { day: 1, time: '00:00' } },
  quarterly: { key: 'sch_quarterly' },
  yearly: { key: 'sch_yearly' },
  annually: { key: 'sch_yearly' },
}

/** PVE·PBS 일정 표현식을 화면 문구 재료로. 뜻을 확실히 알 수 없는 값은 null (원래 값을 그대로 보여 줌) */
export function describeSchedule(expr: string | null | undefined): ScheduleDescription | null {
  const s = String(expr || '').trim().toLowerCase()

  if (!s) return null
  if (SCHEDULE_NAMES[s]) return SCHEDULE_NAMES[s]
  const parts = s.split(/\s+/)

  if (parts.length > 2) return null
  const [head, tail] = parts

  if (tail) {
    const time = scheduleTime(tail)

    if (!time) return null
    if (head === 'daily') return { key: 'sch_daily', vars: { time } }
    const monthDay = /^\*-\*-(\d{1,2})$/.exec(head)

    if (monthDay) return Number(monthDay[1]) >= 1 && Number(monthDay[1]) <= 31 ? { key: 'sch_monthly', vars: { day: Number(monthDay[1]), time } } : null
    const days = scheduleDays(head)

    return days ? scheduleOnDays(days, time) : null
  }

  const time = scheduleTime(head)

  if (time) return { key: 'sch_daily', vars: { time } }
  const everyMinutes = /^\*\/(\d+)$/.exec(head)

  if (everyMinutes) return { key: 'sch_everyMin', vars: { n: Number(everyMinutes[1]) } }
  const everyHours = /^(?:\*|0)\/(\d+):00$/.exec(head)

  if (everyHours) return { key: 'sch_everyHour', vars: { n: Number(everyHours[1]) } }
  const hourly = /^\*:(\d{2})$/.exec(head)

  if (hourly) return hourly[1] === '00' ? { key: 'sch_hourly' } : { key: 'sch_hourlyAt', vars: { minute: hourly[1] } }
  const monthDay = /^\*-\*-(\d{1,2})$/.exec(head)

  if (monthDay) return Number(monthDay[1]) >= 1 && Number(monthDay[1]) <= 31 ? { key: 'sch_monthly', vars: { day: Number(monthDay[1]), time: '00:00' } } : null
  const days = scheduleDays(head)

  return days ? scheduleOnDays(days, '00:00') : null
}

/** 작업에 저장된 보존 규칙: [이름, 값] 목록. 규칙이 없으면 null (보존 정리·백업은 keep-*, 검증은 재검증 주기) */
export function jobRetention(job: Pick<ConsoleJob, 'type' | 'raw'>): Array<[string, number]> | null {
  const raw = job.raw || {}
  let values: Record<string, unknown> | null = null

  if (job.type === 'backup') values = parsePrune(raw.pruneBackups, raw.maxfiles)
  else if (job.type === 'prune') values = raw
  else if (job.type === 'verify') return Number(raw.outdatedAfter) > 0 ? [['outdated', Number(raw.outdatedAfter)]] : null
  if (!values) return null
  const names: Array<[string, string]> = [['last', 'keepLast'], ['hourly', 'keepHourly'], ['daily', 'keepDaily'], ['weekly', 'keepWeekly'], ['monthly', 'keepMonthly'], ['yearly', 'keepYearly']]
  const out = names.map(([name, field]): [string, number] => [name, Number(values![field] || 0)]).filter(([, n]) => n > 0)

  return out.length ? out : null
}
