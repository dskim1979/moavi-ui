// MOAVI 사이트 복구 · 다른 하이퍼바이저 보호 — 저장 (보호 그룹 · 테스트 VM · DR 훈련)
//  표는 처음 쓸 때 만듦 (CREATE TABLE IF NOT EXISTS) — 테넌트마다 tenant_id 로 나눔
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/dr/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { randomUUID } from 'node:crypto'

import { prisma } from '@/lib/db/prisma'

import { parseReplicaSchedule, type ReplicaSchedule } from '@/lib/migration/warm/replica-schedule'

import type { DrillSchedule } from './schedule'
import type { GuestIdentity, TestNetwork } from './guest-identity'
import type { CloneLeftover, CloneMethod } from './clone'

const db = prisma as any

import { parsePointPolicy, type PointPolicy } from '@/lib/migration/warm/recovery-points'
import { parseCopyRateLimit, type CopyRateLimit } from '@/lib/migration/warm/copy-rate'
import { parseNetworkMap } from '@/lib/migration/target-overrides'

export type GroupMember = { jobId: string; delaySec: number; identity?: GuestIdentity | null }
export type DrillSettings = {
  enabled: boolean
  schedule: DrillSchedule | null
  network: TestNetwork
  /** 훈련이 끝난 뒤 VM 을 남겨 둘 분 (0 = 바로 지움) */
  keepMinutes: number
  /** VM 마다 부팅을 기다릴 분 */
  bootTimeoutMin: number
  /** 훈련 VM 에 바꿔 넣을 IP·호스트 이름 (멤버의 identity) 을 쓸지 */
  useIdentity: boolean
}
/** 보호 그룹 정책 — 그룹의 모든 VM 에 같이 쓰는 값 */
export type GroupPolicy = {
  /** 복제 주기 — 저장하면 그룹의 모든 VM 복제에 적용 (null = VM 마다 따로) */
  replicaSchedule: ReplicaSchedule | null
  /** 복구 시점 목표(분) — 마지막 복제가 이보다 오래되면 '늦음' (null = 복제 주기 + 1시간) */
  rpoTargetMin: number | null
  /** DR 훈련 결과 메일 */
  mail: 'fail' | 'always' | 'off'
  /** 복구 지점 — 그룹의 모든 VM 복제에 적용 (null = 마지막 복제본만) */
  points?: PointPolicy | null
  /** 앱 일관성 스냅샷 (VMware Tools quiesce) */
  quiesce?: boolean
  /** 복제 대역폭 (VM 마다, 업무 시간 따로 가능) — null = 제한 없음 */
  copyRateLimit?: CopyRateLimit | null
  /** RPO 목표를 넘으면 메일 (기본 켬) */
  rpoMail?: boolean
  /** 장애 전환 때 원본 포트그룹 → 복구 사이트 브리지 (그룹 VM 복제의 networkMap 으로 적용) */
  networkMap?: Array<{ source: string; bridge: string; vlanTag?: number }> | null
  /** 복구 사이트 IP 규칙 — 화면이 VM 별 IP 를 채울 때 씀 (예: 10.10.30. → 10.20.30.) */
  ipRules?: Array<{ from: string; to: string; gateway?: string | null; dns?: string[] }> | null
}
export const DEFAULT_POLICY: GroupPolicy = { replicaSchedule: null, rpoTargetMin: null, mail: 'fail' }
export function parseGroupPolicy(v: unknown): GroupPolicy {
  const o = (v && typeof v === 'object' ? v : {}) as any
  const rpo = Math.round(Number(o.rpoTargetMin))
  const points = parsePointPolicy(o.points)
  const copyRateLimit = parseCopyRateLimit(o.copyRateLimit)
  const nm = parseNetworkMap(o.networkMap)
  const networkMap = nm.ok ? nm.value : undefined
  const ipRules = parseIpRules(o.ipRules)
  return {
    replicaSchedule: parseReplicaSchedule(o.replicaSchedule),
    rpoTargetMin: Number.isFinite(rpo) && rpo >= 5 && rpo <= 7 * 1440 ? rpo : null,
    mail: ['fail', 'always', 'off'].includes(o.mail) ? o.mail : 'fail',
    // 새 항목은 정해졌을 때만 (예전 그룹의 정책 모양 그대로 — 감사 기록의 전·후 비교가 흔들리지 않게)
    ...(points && { points }),
    ...(o.quiesce === true && { quiesce: true }),
    ...(copyRateLimit?.mbps && { copyRateLimit }),
    ...(o.rpoMail === false && { rpoMail: false }),
    ...(networkMap?.length && { networkMap }),
    ...(ipRules && { ipRules }),
  }
}

const IP_PREFIX = /^(\d{1,3}\.){1,3}$/
const IPV4 = /^(\d{1,3}\.){3}\d{1,3}$/
/** IP 규칙 — 앞부분 바꾸기 ('10.10.30.' → '10.20.30.') */
export function parseIpRules(v: unknown): GroupPolicy['ipRules'] {
  if (!Array.isArray(v)) return null
  const out: NonNullable<GroupPolicy['ipRules']> = []
  for (const r of v.slice(0, 32)) {
    const from = String(r?.from ?? '').trim(), to = String(r?.to ?? '').trim()
    if (!IP_PREFIX.test(from) || !IP_PREFIX.test(to) || from.split('.').length !== to.split('.').length) continue
    const gateway = typeof r?.gateway === 'string' && IPV4.test(r.gateway) ? r.gateway : null
    const dns = Array.isArray(r?.dns) ? r.dns.filter((d: any) => typeof d === 'string' && IPV4.test(d)).slice(0, 3) : []
    out.push({ from, to, gateway, ...(dns.length && { dns }) })
  }
  return out.length ? out : null
}

/** IP 규칙을 주소 하나에 (맞는 규칙이 없으면 null) */
export function applyIpRules(address: string, rules: GroupPolicy['ipRules']): { address: string; gateway?: string | null; dns?: string[] } | null {
  for (const r of rules ?? []) if (address.startsWith(r.from)) return { address: r.to + address.slice(r.from.length), gateway: r.gateway, dns: r.dns }
  return null
}

export type DrGroup = {
  id: string; tenantId: string; name: string; members: GroupMember[]
  testNetwork: TestNetwork; testKeepHours: number | null; copyStorage: string | null
  policy: GroupPolicy
  drill: DrillSettings; nextDrillAt: string | null; createdAt: string; updatedAt: string
}
export type DrTestState = 'creating' | 'ready' | 'promoting' | 'promoted' | 'removing' | 'removed' | 'failed'
export type DrTest = {
  id: string; tenantId: string; jobId: string; groupId: string | null; drillId: string | null; kind: 'test' | 'drill'
  vmName: string; connectionId: string; node: string; vmid: number | null; state: DrTestState; phase: string | null; progress: number | null
  network: TestNetwork; identity: GuestIdentity | null; macs: string[]; method: CloneMethod | null; leftovers: CloneLeftover[]; volumes: string[]
  expiresAt: string | null; createdAt: string; createdBy: string | null; error: string | null; log: Array<{ at: string; level: string; msg: string }>
}
export type DrillResult = { jobId: string; vmName: string; testId: string | null; vmid: number | null; ok: boolean; bootSec: number | null; agent: boolean | null; note: string | null }
export type DrDrill = {
  id: string; tenantId: string; groupId: string; groupName: string; trigger: 'schedule' | 'manual'; state: 'running' | 'passed' | 'failed'
  startedAt: string; finishedAt: string | null; results: DrillResult[]; createdBy: string | null; error: string | null
}

export const DEFAULT_DRILL: DrillSettings = { enabled: false, schedule: null, network: { mode: 'down' }, keepMinutes: 0, bootTimeoutMin: 10, useIdentity: true }

let ready: Promise<void> | null = null
export function ensureDrTables(): Promise<void> {
  ready ??= (async () => {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_dr_groups (
      id text PRIMARY KEY, tenant_id text NOT NULL, name text NOT NULL, members jsonb NOT NULL DEFAULT '[]',
      test_network jsonb NOT NULL DEFAULT '{"mode":"down"}', test_keep_hours int, copy_storage text,
      drill jsonb NOT NULL DEFAULT '{}', next_drill_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`)
    await db.$executeRawUnsafe(`ALTER TABLE moavi_dr_groups ADD COLUMN IF NOT EXISTS policy jsonb NOT NULL DEFAULT '{}'`)
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_dr_tests (
      id text PRIMARY KEY, tenant_id text NOT NULL, job_id text NOT NULL, group_id text, drill_id text, kind text NOT NULL DEFAULT 'test',
      vm_name text NOT NULL, connection_id text NOT NULL, node text NOT NULL, vmid int, state text NOT NULL, phase text, progress real,
      network jsonb, identity jsonb, macs jsonb NOT NULL DEFAULT '[]', method text, leftovers jsonb NOT NULL DEFAULT '[]', volumes jsonb NOT NULL DEFAULT '[]',
      expires_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), created_by text, error text, log jsonb NOT NULL DEFAULT '[]')`)
    await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS moavi_dr_tests_state ON moavi_dr_tests (state)`)
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_dr_drills (
      id text PRIMARY KEY, tenant_id text NOT NULL, group_id text NOT NULL, group_name text NOT NULL, trigger text NOT NULL, state text NOT NULL,
      started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz, results jsonb NOT NULL DEFAULT '[]', created_by text, error text)`)
  })().catch(e => { ready = null; throw e })
  return ready
}

const iso = (v: any) => (v ? new Date(v).toISOString() : null)

function groupRow(r: any): DrGroup {
  return {
    id: r.id, tenantId: r.tenant_id, name: r.name, members: r.members ?? [], testNetwork: r.test_network ?? { mode: 'down' },
    testKeepHours: r.test_keep_hours ?? null, copyStorage: r.copy_storage ?? null, policy: parseGroupPolicy(r.policy), drill: { ...DEFAULT_DRILL, ...(r.drill ?? {}) },
    nextDrillAt: iso(r.next_drill_at), createdAt: iso(r.created_at)!, updatedAt: iso(r.updated_at)!,
  }
}
function testRow(r: any): DrTest {
  return {
    id: r.id, tenantId: r.tenant_id, jobId: r.job_id, groupId: r.group_id, drillId: r.drill_id, kind: r.kind, vmName: r.vm_name,
    connectionId: r.connection_id, node: r.node, vmid: r.vmid ?? null, state: r.state, phase: r.phase, progress: r.progress ?? null,
    network: r.network ?? { mode: 'down' }, identity: r.identity ?? null, macs: r.macs ?? [], method: r.method ?? null,
    leftovers: r.leftovers ?? [], volumes: r.volumes ?? [], expiresAt: iso(r.expires_at), createdAt: iso(r.created_at)!,
    createdBy: r.created_by, error: r.error, log: r.log ?? [],
  }
}
function drillRow(r: any): DrDrill {
  return {
    id: r.id, tenantId: r.tenant_id, groupId: r.group_id, groupName: r.group_name, trigger: r.trigger, state: r.state,
    startedAt: iso(r.started_at)!, finishedAt: iso(r.finished_at), results: r.results ?? [], createdBy: r.created_by, error: r.error,
  }
}

// ── 보호 그룹 ──
export async function listGroups(tenantId: string): Promise<DrGroup[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_groups WHERE tenant_id = $1 ORDER BY name`, tenantId)
  return rows.map(groupRow)
}
/** 모든 테넌트의 보호 그룹 (예약 확인 — RPO 경보) */
export async function allGroups(): Promise<DrGroup[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_groups ORDER BY name`)
  return rows.map(groupRow)
}
export async function getGroup(tenantId: string, id: string): Promise<DrGroup | null> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_groups WHERE tenant_id = $1 AND id = $2`, tenantId, id)
  return rows[0] ? groupRow(rows[0]) : null
}
export async function saveGroup(g: Omit<DrGroup, 'createdAt' | 'updatedAt' | 'id' | 'policy'> & { id?: string; policy?: GroupPolicy }): Promise<string> {
  await ensureDrTables()
  const id = g.id ?? randomUUID()
  await db.$executeRawUnsafe(
    `INSERT INTO moavi_dr_groups (id, tenant_id, name, members, test_network, test_keep_hours, copy_storage, drill, next_drill_at, policy)
     VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7, $8::jsonb, $9::timestamptz, $10::jsonb)
     ON CONFLICT (id) DO UPDATE SET name = $3, members = $4::jsonb, test_network = $5::jsonb, test_keep_hours = $6, copy_storage = $7,
       drill = $8::jsonb, next_drill_at = $9::timestamptz, policy = $10::jsonb, updated_at = now() WHERE moavi_dr_groups.tenant_id = $2`,
    id, g.tenantId, g.name, JSON.stringify(g.members), JSON.stringify(g.testNetwork), g.testKeepHours, g.copyStorage, JSON.stringify(g.drill), g.nextDrillAt,
    JSON.stringify(g.policy ?? DEFAULT_POLICY),
  )
  return id
}
export async function deleteGroup(tenantId: string, id: string): Promise<void> {
  await ensureDrTables()
  await db.$executeRawUnsafe(`DELETE FROM moavi_dr_groups WHERE tenant_id = $1 AND id = $2`, tenantId, id)
}
/** 예약 훈련 시각이 된 그룹 (모든 테넌트) */
export async function dueDrillGroups(now: Date): Promise<DrGroup[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_groups WHERE next_drill_at IS NOT NULL AND next_drill_at <= $1::timestamptz`, now.toISOString())
  return rows.map(groupRow).filter(g => g.drill.enabled)
}
export async function setNextDrill(id: string, at: string | null): Promise<void> {
  await db.$executeRawUnsafe(`UPDATE moavi_dr_groups SET next_drill_at = $2::timestamptz WHERE id = $1`, id, at)
}

// ── 테스트 VM ──
export async function insertTest(t: Pick<DrTest, 'tenantId' | 'jobId' | 'groupId' | 'drillId' | 'kind' | 'vmName' | 'connectionId' | 'node' | 'network' | 'identity' | 'expiresAt' | 'createdBy'>): Promise<string> {
  await ensureDrTables()
  const id = randomUUID()
  await db.$executeRawUnsafe(
    `INSERT INTO moavi_dr_tests (id, tenant_id, job_id, group_id, drill_id, kind, vm_name, connection_id, node, state, phase, network, identity, expires_at, created_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'creating', 'queued', $10::jsonb, $11::jsonb, $12::timestamptz, $13)`,
    id, t.tenantId, t.jobId, t.groupId, t.drillId, t.kind, t.vmName, t.connectionId, t.node, JSON.stringify(t.network), t.identity ? JSON.stringify(t.identity) : null, t.expiresAt, t.createdBy,
  )
  return id
}
const TEST_COLS: Record<string, string> = {
  state: 'state', phase: 'phase', progress: 'progress', vmid: 'vmid', node: 'node', error: 'error', method: 'method', vmName: 'vm_name',
  macs: 'macs', leftovers: 'leftovers', volumes: 'volumes', expiresAt: 'expires_at', network: 'network',
}
const JSON_COLS = new Set(['macs', 'leftovers', 'volumes', 'network'])
export async function updateTest(id: string, patch: Partial<DrTest>): Promise<void> {
  const sets: string[] = [], vals: any[] = [id]
  for (const [k, v] of Object.entries(patch)) {
    const col = TEST_COLS[k]
    if (!col) continue
    vals.push(JSON_COLS.has(k) ? JSON.stringify(v) : v)
    sets.push(`${col} = $${vals.length}${JSON_COLS.has(k) ? '::jsonb' : k === 'expiresAt' ? '::timestamptz' : ''}`)
  }
  if (sets.length) await db.$executeRawUnsafe(`UPDATE moavi_dr_tests SET ${sets.join(', ')} WHERE id = $1`, ...vals)
}
export async function appendTestLog(id: string, msg: string, level = 'info'): Promise<void> {
  const entry = JSON.stringify([{ at: new Date().toISOString(), level, msg }])
  // 최근 200줄만
  await db.$executeRawUnsafe(
    `UPDATE moavi_dr_tests SET log = (SELECT COALESCE(jsonb_agg(e), '[]'::jsonb) FROM (SELECT e FROM jsonb_array_elements(log || $2::jsonb) e OFFSET GREATEST(jsonb_array_length(log) + 1 - 200, 0)) x) WHERE id = $1`,
    id, entry,
  ).catch(() => {})
}
export async function getTest(tenantId: string | null, id: string): Promise<DrTest | null> {
  await ensureDrTables()
  const rows: any[] = tenantId
    ? await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE tenant_id = $1 AND id = $2`, tenantId, id)
    : await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE id = $1`, id)
  return rows[0] ? testRow(rows[0]) : null
}
/** 화면용: 살아 있는 것 + 최근 끝난 것 */
export async function listTests(tenantId: string): Promise<DrTest[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(
    `SELECT * FROM moavi_dr_tests WHERE tenant_id = $1 AND (state NOT IN ('removed') OR created_at > now() - interval '3 days') ORDER BY created_at DESC LIMIT 200`, tenantId)
  return rows.map(testRow)
}
export async function testsOfJob(jobId: string): Promise<DrTest[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE job_id = $1 AND state NOT IN ('removed', 'promoted')`, jobId)
  return rows.map(testRow)
}
export async function testsOfDrill(drillId: string): Promise<DrTest[]> {
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE drill_id = $1`, drillId)
  return rows.map(testRow)
}
/** 자동 삭제 시각이 지난 것 (모든 테넌트) */
export async function expiredTests(now: Date): Promise<DrTest[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE state IN ('ready', 'failed') AND expires_at IS NOT NULL AND expires_at <= $1::timestamptz`, now.toISOString())
  return rows.map(testRow)
}
/** 재시작으로 끊긴 것 — 만들던 중·지우던 중 */
export async function interruptedTests(): Promise<DrTest[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_tests WHERE state IN ('creating', 'removing', 'promoting')`)
  return rows.map(testRow)
}

// ── DR 훈련 ──
export async function insertDrill(d: Pick<DrDrill, 'tenantId' | 'groupId' | 'groupName' | 'trigger' | 'createdBy'>): Promise<string> {
  await ensureDrTables()
  const id = randomUUID()
  await db.$executeRawUnsafe(`INSERT INTO moavi_dr_drills (id, tenant_id, group_id, group_name, trigger, state, created_by) VALUES ($1, $2, $3, $4, $5, 'running', $6)`,
    id, d.tenantId, d.groupId, d.groupName, d.trigger, d.createdBy)
  return id
}
export async function finishDrill(id: string, state: 'passed' | 'failed', results: DrillResult[], error: string | null): Promise<void> {
  await db.$executeRawUnsafe(`UPDATE moavi_dr_drills SET state = $2, results = $3::jsonb, error = $4, finished_at = now() WHERE id = $1`, id, state, JSON.stringify(results), error)
}
export async function updateDrillResults(id: string, results: DrillResult[]): Promise<void> {
  await db.$executeRawUnsafe(`UPDATE moavi_dr_drills SET results = $2::jsonb WHERE id = $1`, id, JSON.stringify(results))
}
export async function listDrills(tenantId: string, limit = 50): Promise<DrDrill[]> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_drills WHERE tenant_id = $1 ORDER BY started_at DESC LIMIT $2`, tenantId, limit)
  return rows.map(drillRow)
}
export async function getDrill(tenantId: string, id: string): Promise<DrDrill | null> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_drills WHERE tenant_id = $1 AND id = $2`, tenantId, id)
  return rows[0] ? drillRow(rows[0]) : null
}
export async function runningDrillOf(groupId: string): Promise<DrDrill | null> {
  await ensureDrTables()
  const rows: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_dr_drills WHERE group_id = $1 AND state = 'running' LIMIT 1`, groupId)
  return rows[0] ? drillRow(rows[0]) : null
}
/** 재시작으로 끊긴 훈련은 실패로 */
export async function failInterruptedDrills(): Promise<number> {
  await ensureDrTables()
  return db.$executeRawUnsafe(`UPDATE moavi_dr_drills SET state = 'failed', error = 'MOAVI restarted during the drill', finished_at = now() WHERE state = 'running'`)
}
