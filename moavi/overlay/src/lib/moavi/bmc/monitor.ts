// MOAVI 하드웨어(BMC) 감시 — 등록한 BMC 를 정해진 주기로 조회해 이상이 생기면 알리고, 정상으로 돌아오면 복구 처리
//  · 화면: 설정 > 하드웨어(BMC) > '하드웨어 감시' (components/moavi/BmcMonitorCard.tsx), 메일은 설정 > 알림 > '하드웨어(BMC) 알림'
//  · 설정(settings 'moavi_bmc_monitor'): 켜기, 주기, 응답 없음 판단 횟수 (설정 > 하드웨어(BMC)),
//    메일(켜기·등급·다시 알림·복구 알림·언어 — 설정 > 알림 의 '하드웨어(BMC) 알림' 구역, components/moavi/MoaviBmcMailSettings.tsx)
//  · 상태(settings 'moavi_bmc_monitor_state'): 서버별 현재 이상 항목(발생 시각·메일 보낸 시각), 최근 발생·복구 기록, 마지막 메일 결과
//  · 알림이 보이는 곳
//     - 대시보드 알림 목록·알림 수 (api/v1/dashboard 에 합침 — 출처 'BMC', 음소거(silence) 그대로 적용)
//     - 상단 알림(종) 목록·숫자 (api/v1/moavi/hardware/alerts → components/moavi/MoaviBmcNotifItem.jsx)
//     - 메일: 설정 > 알림 의 SMTP·기본 받는 사람으로 MOAVI 가 직접 보냄 (lib/moavi/mail/smtp.ts) — 새 이상·등급 상승·복구, 계속되면 다시 알림
//     - 운영 현황 보고서의 '하드웨어 상태 (BMC)'·종합 판정 (lib/moavi/reports)
//  · 이상 판단: Redfish 의 종합·CPU·메모리·온도(임계값 포함)·팬·전원공급장치·저장 장치(디스크·RAID) 상태 (lib/moavi/bmc/redfish.ts alarms)
//    + 이전 상태와 비교하는 항목: 연결됐던 NIC 끊김, BMC 이벤트 로그 새 경고·위험 기록 (24시간 표시, 복구 메일 없음) — tracked.ts
//    BMC 가 연속 N번 응답하지 않으면 '응답 없음'(위험) — 한 번 끊긴 것은 기존 상태 유지
//  · 스케줄: 서버 시작 때 startMoaviBmcMonitor()(instrumentation) → 1분마다 주기가 됐는지 확인
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"
import { getSetting, setSetting } from "@/lib/db/settings"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { generateFingerprint } from "@/lib/alerts/fingerprint"
import { loadActiveSilenceFingerprints } from "@/lib/alerts/silenceFilter"
import { readMailSettings, sendMail, type MailSettings } from "@/lib/moavi/mail/smtp"
import { biText, type Bi } from "@/lib/moavi/i18n"

import type { HwAlarm } from "./redfish"
import { CONCURRENCY, mapLimited, statusOf, warmUp } from "./status"
import { matchNode, nodeIdentities } from "./match"
import { BMC_TENANT, listServers, updateServer, type BmcServer } from "./store"
import { trackedAlarms, type TrackedState } from "./tracked"
import { listUps } from "@/lib/moavi/ups/store"
import { upsStatusOf } from "@/lib/moavi/ups/status"
import { allNodeDisks, getDiskConfig } from "@/lib/moavi/disks/status"
import { growAlarms, type GrowBase } from "@/lib/moavi/disks/smart"

const CONFIG_KEY = "moavi_bmc_monitor"
const STATE_KEY = "moavi_bmc_monitor_state"
const TICK_MS = 60_000
const MAX_EVENTS = 1000 // 월간 보고서에 쓸 만큼 (발생·등급 상승·복구)
const STALE_RUN_MS = 15 * 60_000

export const INTERVALS = [1, 5, 10, 30, 60]
export const REMIND_HOURS = [0, 6, 12, 24]

export type MonitorConfig = {
  enabled: boolean
  intervalMinutes: number
  failThreshold: number // 연속 몇 번 응답이 없으면 '응답 없음'
  email: boolean
  emailMinSeverity: "warning" | "critical"
  remindHours: number // 이상이 계속되면 몇 시간마다 다시 알림 (0 = 안 함)
  notifyRecovery: boolean
  locale: "ko" | "en"
  smtpPasswordEnc?: string // 백엔드가 SMTP 비밀번호를 가려서 줄 때만 (암호화 저장, 화면으로 내보내지 않음)
}

export type ActiveAlarm = { key: string; severity: HwAlarm["severity"]; text: Bi; since: number; notifiedAt?: number; notifiedSeverity?: string }
export type ServerState = {
  name: string
  host: string
  connId?: string | null
  node?: string | null
  checkedAt: number
  reachable: boolean
  fails: number
  health?: string
  error?: Bi | null
  active: Record<string, ActiveAlarm>
  log?: string[] // BMC 이벤트 로그 최근 경고·위험
  tracked?: TrackedState // 연결됐던 NIC·본 이벤트 로그 기록 (tracked.ts)
  kind?: "ups" | "disk" // UPS(SNMP)·노드 디스크(SMART, lib/moavi/disks) — 없으면 서버 BMC
  diskBase?: GrowBase // 디스크: 증가 감시 항목의 처음 값 (smart.ts growAlarms)
}
// merged: 요약 항목(종합·CPU·메모리)이 원인 항목으로 대체돼 닫힘 — 복구가 아니므로 메일·화면 기록에 쓰지 않고, 보고서에서 그 항목을 뺌
export type MonitorEvent = { at: number; serverId: string; name: string; key: string; kind: "new" | "escalated" | "recovered" | "merged"; severity: HwAlarm["severity"]; text: Bi }
export type MailResult = { at: number; ok: boolean; count: number; to: number; error?: string }
export type MonitorState = {
  running?: boolean
  startedAt?: number
  lastRunAt?: number
  firstRunAt?: number // 감시를 처음 돌린 시각 — 보고서가 '기록이 있는 기간'을 판단
  lastMs?: number
  servers: Record<string, ServerState>
  events: MonitorEvent[]
  lastMail?: MailResult
}

const DEFAULT_CONFIG: MonitorConfig = {
  enabled: true, intervalMinutes: 5, failThreshold: 2, email: true, emailMinSeverity: "warning",
  remindHours: 24, notifyRecovery: true, locale: "ko",
}
const RANK = { warning: 1, critical: 2 } as const

export async function getMonitorConfig(): Promise<MonitorConfig> {
  const v = (await getSetting<Partial<MonitorConfig>>(CONFIG_KEY, BMC_TENANT)) || {}
  const rest: any = { ...v }
  delete rest.recipients // 예전 버전의 별도 받는 사람 — 이제 설정 > 알림 의 기본 받는 사람만 씀
  return { ...DEFAULT_CONFIG, ...rest }
}

/** 화면으로 내보내는 설정 (SMTP 비밀번호 제외) */
export function publicConfig(c: MonitorConfig) {
  const { smtpPasswordEnc, ...rest } = c
  return { ...rest, hasSmtpPassword: !!smtpPasswordEnc }
}

export async function saveMonitorConfig(input: Partial<MonitorConfig> & { smtpPassword?: string | null }): Promise<MonitorConfig> {
  const prev = await getMonitorConfig()
  let smtpPasswordEnc = prev.smtpPasswordEnc
  if (input.smtpPassword === null) smtpPasswordEnc = undefined
  else if (typeof input.smtpPassword === "string" && input.smtpPassword) smtpPasswordEnc = encryptSecret(input.smtpPassword)
  const next: MonitorConfig = {
    enabled: input.enabled ?? prev.enabled,
    intervalMinutes: INTERVALS.includes(Number(input.intervalMinutes)) ? Number(input.intervalMinutes) : prev.intervalMinutes,
    failThreshold: Math.min(10, Math.max(1, Math.round(Number(input.failThreshold ?? prev.failThreshold)) || 2)),
    email: input.email ?? prev.email,
    emailMinSeverity: input.emailMinSeverity === "critical" ? "critical" : input.emailMinSeverity === "warning" ? "warning" : prev.emailMinSeverity,
    remindHours: REMIND_HOURS.includes(Number(input.remindHours)) ? Number(input.remindHours) : prev.remindHours,
    notifyRecovery: input.notifyRecovery ?? prev.notifyRecovery,
    locale: input.locale === "en" ? "en" : input.locale === "ko" ? "ko" : prev.locale,
    ...(smtpPasswordEnc ? { smtpPasswordEnc } : {}),
  }
  await setSetting(CONFIG_KEY, BMC_TENANT, next)
  return next
}

async function readState(): Promise<MonitorState> {
  const v = (await getSetting<Partial<MonitorState>>(STATE_KEY, BMC_TENANT)) || {}
  return { ...v, servers: v.servers && typeof v.servers === "object" ? v.servers : {}, events: Array.isArray(v.events) ? v.events : [] }
}

export async function getMonitorState(): Promise<MonitorState & { enabled: boolean }> {
  const [c, s] = await Promise.all([getMonitorConfig(), readState()])
  return { ...s, enabled: c.enabled }
}

async function saveState(s: MonitorState) {
  await setSetting(STATE_KEY, BMC_TENANT, s)
}

export async function mailSettingsFor(c: MonitorConfig): Promise<MailSettings> {
  let override: string | null = null
  try { override = c.smtpPasswordEnc ? decryptSecret(c.smtpPasswordEnc) : null } catch {}
  return readMailSettings(override)
}

// ---------- 대시보드 알림 모양 (음소거 지문과 맞춰야 함) ----------

/** 이상 항목 하나 → 대시보드 알림 (출처 BMC) */
function toDashboardAlert(id: string, s: ServerState, a: ActiveAlarm, en: boolean) {
  const linked = !!(s.connId && s.node)
  const text = biText(a.text, en)
  return {
    severity: a.severity === "critical" ? "crit" : "warn",
    message: `[${s.kind === "ups" ? "UPS" : s.kind === "disk" ? "DISK" : "BMC"}] ${s.name}: ${text}`,
    source: s.name,
    sourceType: s.kind || "bmc",
    entityType: linked ? "node" : "server",
    entityId: linked ? s.node! : `${s.kind || "bmc"}:${id}`,
    entityName: linked ? s.node! : s.name,
    connId: linked ? s.connId : undefined,
    metric: `hw:${a.key}`.slice(0, 120),
    time: new Date(a.since).toISOString(),
    bmcId: id,
  }
}

const fingerprintOf = (x: ReturnType<typeof toDashboardAlert>) =>
  generateFingerprint({ source: x.source, severity: x.severity, entityType: x.entityType, entityId: x.entityId, metric: x.metric })

/**
 * 대시보드 알림 목록에 합칠 BMC 이상 항목 (provider 테넌트)
 * includeUnlinked=false 면 노드와 연결된 BMC 만 (노드 권한으로 거르는 사용자용)
 */
export async function moaviBmcDashboardAlerts(en: boolean, includeUnlinked = true) {
  const c = await getMonitorConfig()
  if (!c.enabled) return []
  const st = await readState()
  // 이름·연결 노드는 지금의 등록 정보로 (감시가 마지막으로 돈 때 값이 아니라 — 등록을 고치면 알림 링크도 바로 바뀜)
  const reg = new Map<string, { name: string; connId?: string | null; node?: string | null }>([
    ...(await listServers()).map(s => [s.id, s] as const),
    ...(await listUps()).map(u => [u.id, { name: u.name, connId: null, node: null }] as const),
  ])
  const out: ReturnType<typeof toDashboardAlert>[] = []
  for (const [id, old] of Object.entries(st.servers)) {
    // 디스크(kind 'disk')는 등록이 아니라 노드 단위 — 감시가 남긴 값 그대로 (없어진 노드는 감시가 정리)
    const r = reg.get(id) || (old.kind === "disk" ? { name: old.name, connId: old.connId, node: old.node } : undefined)
    if (!r) continue
    const s = { ...old, name: r.name, connId: r.connId || null, node: r.node || null }
    if (!includeUnlinked && !(s.connId && s.node)) continue
    for (const a of Object.values(s.active || {})) out.push(toDashboardAlert(id, s, a, en))
  }
  return out
}

// ---------- 보고서: 기간 중 이상 ----------

export type Incident = { key: string; severity: HwAlarm["severity"]; text: Bi; at: number; count: number; recoveredAt: number | null; carried: boolean }

/**
 * 서버 하나의 보고 기간 [fromMs, toMs) 중 하드웨어 이상 — 운영 현황 보고서 (lib/moavi/reports)
 *  · 항목(key)별로 묶음: 기간 안에 생긴 것 + 기간 전에 생겨 기간 시작 때까지 복구되지 않은 것(carried)
 *  · 같은 항목이 복구 전 다시 기록되면(등급 상승) 횟수·가장 나쁜 등급으로, 복구 뒤 다시 생기면 새 항목
 *  · recoveredAt: 복구 시각 (기간 뒤여도 채움 — 보고서가 기간 끝과 비교해 '기간 말 미복구' 판단), 아직이면 null
 */
export function incidentsInPeriod(events: MonitorEvent[], serverId: string, fromMs: number, toMs: number): Incident[] {
  const evs = events.filter(e => e.serverId === serverId).sort((p, q) => p.at - q.at)
  const done: Incident[] = []
  const cur = new Map<string, Incident>() // 지금 열려 있는(복구 전) 항목
  const before = new Map<string, Incident>() // 기간 시작 전에 생겨 아직 열려 있는 항목
  for (const e of evs) {
    if (e.at >= toMs) break
    if (e.kind === "merged") {
      // 원인 항목으로 대체된 요약 — 보고서에서 뺌 (원인 항목이 따로 있음)
      cur.delete(e.key)
      before.delete(e.key)
      continue
    }
    if (e.kind === "recovered") {
      // 기간 안의 복구: 열려 있던 항목(기간 전부터 이어진 것 포함)을 복구로 마감. 기간 전 복구는 그냥 닫음
      const it = cur.get(e.key) || (e.at >= fromMs ? before.get(e.key) : undefined)
      if (it) { it.recoveredAt = e.at; done.push(it) }
      cur.delete(e.key)
      before.delete(e.key)
      continue
    }
    if (e.at < fromMs) {
      const o = before.get(e.key)
      if (o) { if (RANK[e.severity] > RANK[o.severity]) { o.severity = e.severity; o.text = e.text } }
      else before.set(e.key, { key: e.key, severity: e.severity, text: e.text, at: e.at, count: 0, recoveredAt: null, carried: true })
      continue
    }
    const it = cur.get(e.key) || before.get(e.key)
    if (it) {
      if (e.kind === "new") it.count++ // 등급 상승은 횟수로 세지 않음
      if (RANK[e.severity] > RANK[it.severity]) { it.severity = e.severity; it.text = e.text }
      if (!cur.has(e.key)) { cur.set(e.key, it); before.delete(e.key) }
    } else {
      cur.set(e.key, { key: e.key, severity: e.severity, text: e.text, at: e.at, count: 1, recoveredAt: null, carried: false })
    }
  }
  for (const [k, o] of before) if (!cur.has(k)) cur.set(k, o)
  // 기간 뒤 복구 시각
  for (const it of cur.values()) {
    const r = evs.find(e => e.kind === "recovered" && e.key === it.key && e.at > it.at && e.at >= toMs)
    if (r) it.recoveredAt = r.at
    done.push(it)
  }
  return done.sort((p, q) => p.at - q.at)
}

// ---------- 실행 ----------

function unreachableAlarm(err: Bi | null | undefined, fails: number, kind?: "ups" | "disk"): HwAlarm {
  if (kind === "ups") {
    return { key: "unreachable", severity: "critical", text: { ko: `UPS 응답 없음 (연속 ${fails}회) — ${err?.ko || "원인 미상"}`, en: `UPS not responding (${fails} times in a row) — ${err?.en || "unknown cause"}` } }
  }
  // 응답은 하지만 라이선스·권한·인증으로 거부한 경우는 '응답 없음'이 아니라 '조회 거부'로
  if (/^(BMC license|Insufficient BMC privilege|BMC authentication|The BMC denied|The BMC account is locked|BMC password change)/.test(err?.en || "")) {
    return { key: "unreachable", severity: "critical", text: { ko: `BMC 조회 거부 — ${err!.ko}`, en: `BMC access denied — ${err!.en}` } }
  }
  return {
    key: "unreachable",
    severity: "critical",
    text: { ko: `BMC 응답 없음 (연속 ${fails}회) — ${err?.ko || "원인 미상"}`, en: `BMC not responding (${fails} times in a row) — ${err?.en || "unknown cause"}` },
  }
}

let inFlight: Promise<MonitorState> | null = null

/**
 * 연결 노드 바로잡기 — 등록에 저장된 연결이 지워졌거나(클러스터 연결을 지웠다 다시 등록하면 ID 가 바뀜) 연결 노드가 비어 있으면
 * 노드 자동 연결(lib/moavi/bmc/match.ts — 노드에서 UUID·일련번호·BMC IP 확인)로 다시 맞춰 저장. 찾지 못하면 그대로 둠
 */
async function healLinks(servers: BmcServer[], results: { status: any }[]) {
  try {
    const conns = new Set((await prisma.connection.findMany({ select: { id: true } })).map((c: any) => c.id))
    const need = servers.map((s, i) => ({ s, st: results[i].status })).filter(x => x.st && (!x.s.connId || !x.s.node || !conns.has(x.s.connId)))
    if (!need.length) return
    const ids = await nodeIdentities()
    for (const { s, st } of need) {
      const m = matchNode(ids, { host: s.host, uuid: st.uuid, serial: st.serial })
      if (!m || (m.connId === s.connId && m.node === s.node)) continue
      await updateServer(s.id, { connId: m.connId, node: m.node })
      s.connId = m.connId
      s.node = m.node
      console.log(`[moavi] BMC ${s.name}: linked node fixed automatically → ${m.connName} / ${m.node} (${m.by})`)
    }
  } catch (e) {
    console.error("[moavi] BMC link check failed:", e)
  }
}

/** 감시 한 번 실행 (이미 진행 중이면 그 결과를 기다림) */
export function runBmcMonitor(): Promise<MonitorState> {
  if (!inFlight) inFlight = doRun().finally(() => { inFlight = null })
  return inFlight
}

async function doRun(): Promise<MonitorState> {
  const started = Date.now()
  const config = await getMonitorConfig()
  const prev = await readState()
  await saveState({ ...prev, running: true, startedAt: started })

  const servers = await listServers()
  // 위젯이 방금 읽은 결과는 그대로 씀 (주기의 절반 또는 60초 중 짧은 것)
  const maxAge = Math.min(60_000, (config.intervalMinutes * 60_000) / 2)
  const results = await mapLimited(servers, CONCURRENCY, s => statusOf(s, maxAge))
  await healLinks(servers, results)
  // UPS (SNMP) — 같은 감시·알림·메일 흐름으로 (kind 'ups', 노드 연결 없음)
  const upsList = await listUps()
  const upsResults = await mapLimited(upsList, CONCURRENCY, u => upsStatusOf(u, maxAge))

  type Target = { id: string; name: string; host: string; connId?: string | null; node?: string | null; kind?: "ups" | "disk" }
  type Result = { at: number; status: { health?: string; alarms?: HwAlarm[]; log?: string[]; nics?: any; sel?: any; disks?: any[] } | null; error: Bi | null }
  const targets: { srv: Target; r: Result }[] = [
    ...servers.map((s, i) => ({ srv: s as Target, r: results[i] as Result })),
    ...upsList.map((u, i) => ({ srv: { id: u.id, name: u.name, host: u.host, kind: "ups" as const }, r: upsResults[i] as Result })),
  ]
  // 노드 디스크 수명·SMART (Proxmox 노드 API, 15분 캐시) — 켜져 있을 때만. 끄면 기존 디스크 항목은 조용히 정리(복구 메일 없음)
  if ((await getDiskConfig()).enabled) {
    const nodes = await allNodeDisks().catch(() => [])
    const seen = new Set<string>()
    for (const n of nodes) {
      const id = `disk:${n.connId}:${n.node}`
      seen.add(id)
      const alarms = (n.disks || []).flatMap(d => d.alarms)
      targets.push({
        srv: { id, name: n.node, host: n.connName, connId: n.connId, node: n.node, kind: "disk" },
        r: { at: n.at, status: n.disks ? { health: alarms.some(a => a.severity === "critical") ? "Critical" : alarms.length ? "Warning" : "OK", alarms, disks: n.disks } : null, error: n.error },
      })
    }
    // 이번에 읽지 못한 노드(꺼짐·연결 오류) — 연결이 남아 있으면 마지막 상태 유지, 연결이 지워졌으면 정리
    const conns = new Set((await prisma.connection.findMany({ select: { id: true } }).catch(() => [])).map((c: any) => c.id))
    for (const [id, o] of Object.entries(prev.servers)) {
      if (o.kind !== "disk" || seen.has(id) || !o.connId || !conns.has(o.connId)) continue
      targets.push({ srv: { id, name: o.name, host: o.host, connId: o.connId, node: o.node, kind: "disk" }, r: { at: o.checkedAt, status: null, error: o.error || null } })
    }
  }

  const now = Date.now()
  const events: MonitorEvent[] = []
  const nextServers: Record<string, ServerState> = {}

  targets.forEach(({ srv, r }) => {
    const old = prev.servers[srv.id]
    const oldActive = old?.active || {}
    const fails = r.status ? 0 : (old?.fails || 0) + 1

    // 응답이 없으면 마지막으로 알던 이상 항목은 그대로 두고(복구로 보지 않음), N번 이상이면 '응답 없음'을 더함
    const known = Object.values(oldActive).filter(a => a.key !== "unreachable").map(a => ({ key: a.key, severity: a.severity, text: a.text }))
    let current: HwAlarm[]
    let tracked = old?.tracked
    let diskBase = old?.diskBase
    if (r.status && srv.kind === "ups") current = r.status.alarms || []
    else if (r.status && srv.kind === "disk") {
      const gr = growAlarms(r.status.disks || [], old?.diskBase)
      diskBase = gr.base
      current = [...(r.status.alarms || []), ...gr.alarms]
    }
    else if (srv.kind === "disk") current = Object.values(oldActive).map(a => ({ key: a.key, severity: a.severity, text: a.text })) // 노드를 못 읽음 — 노드 장애는 다른 알림이 담당, 기존 상태 유지
    else if (r.status) {
      const tr = trackedAlarms(r.status.nics, r.status.sel, old?.tracked, now)
      tracked = tr.state
      current = [...(r.status.alarms || []), ...tr.alarms.filter(a => !(r.status!.alarms || []).some(x => x.key === a.key))]
    }
    else if (fails >= config.failThreshold) current = [...known, unreachableAlarm(r.error, fails, srv.kind)]
    else current = Object.values(oldActive).map(a => ({ key: a.key, severity: a.severity, text: a.text })) // 잠깐 끊긴 것 — 기존 상태 유지

    const active: Record<string, ActiveAlarm> = {}
    for (const a of current) {
      const o = oldActive[a.key]
      if (!o) {
        active[a.key] = { key: a.key, severity: a.severity, text: a.text, since: now }
        events.push({ at: now, serverId: srv.id, name: srv.name, key: a.key, kind: "new", severity: a.severity, text: a.text })
      } else {
        active[a.key] = { ...o, severity: a.severity, text: a.text }
        if (RANK[a.severity] > RANK[o.severity]) {
          events.push({ at: now, serverId: srv.id, name: srv.name, key: a.key, kind: "escalated", severity: a.severity, text: a.text })
        }
      }
    }
    for (const o of Object.values(oldActive)) {
      if (!active[o.key]) {
        // 요약 항목(종합·CPU·메모리)이 원인 항목으로 바뀌어 빠진 것은 복구가 아님 — 서버가 아직 정상이 아니면 조용히 정리
        if (["system", "cpu", "memory"].includes(o.key) && r.status && r.status.health !== "OK" && current.length) {
          events.push({ at: now, serverId: srv.id, name: srv.name, key: o.key, kind: "merged", severity: o.severity, text: o.text })
          continue
        }
        events.push({ at: now, serverId: srv.id, name: srv.name, key: o.key, kind: "recovered", severity: o.severity, text: o.text })
      }
    }

    nextServers[srv.id] = {
      name: srv.name,
      host: srv.host,
      connId: srv.connId || null,
      node: srv.node || null,
      checkedAt: r.at,
      reachable: !!r.status,
      fails,
      health: r.status?.health,
      error: r.error,
      active,
      log: r.status ? r.status.log || [] : old?.log || [], // 응답이 없으면 마지막으로 읽은 것 유지
      ...(tracked ? { tracked } : {}),
      ...(diskBase && Object.keys(diskBase).length ? { diskBase } : {}),
      ...(srv.kind ? { kind: srv.kind } : {}),
    }
  })

  // ---------- 메일 ----------
  //  하드웨어·UPS·디스크 화면은 모든 판 무료, 이상을 메일로 알리는 것은 스탠다드부터 (MOAVI 라이선스 기능 alerts — moavi/docs/licensing.md)
  let lastMail = prev.lastMail
  const mailLicensed = await (await import("@/lib/auth/requireEnterprise")).hasServerFeature("alerts").catch(() => false)
  if (config.enabled && config.email && mailLicensed) {
    const items = await mailItems(config, prev, nextServers, events, now)
    if (items.length) {
      const mail = await mailSettingsFor(config)
      const to = mail.recipients
      try {
        if (!mail.available) throw new Error(config.locale === "en" ? "Could not read the notification settings (backend)" : "알림 설정(백엔드)을 읽지 못했습니다")
        if (!mail.enabled) throw new Error(config.locale === "en" ? "Email notifications are off (Settings > Notifications)" : "메일 알림이 꺼져 있습니다 (설정 > 알림)")
        const { subject, html, text } = renderMail(config.locale === "en", items)
        await sendMail(mail.smtp!, to, subject, html, text)
        for (const it of items) {
          const a = nextServers[it.serverId]?.active[it.key]
          if (a && it.kind !== "recovered") { a.notifiedAt = now; a.notifiedSeverity = a.severity }
        }
        lastMail = { at: now, ok: true, count: items.length, to: to.length }
      } catch (e: any) {
        const msg = e && typeof e.ko === "string" ? (config.locale === "en" ? e.en : e.ko) : String(e?.message || e)
        lastMail = { at: now, ok: false, count: items.length, to: to.length, error: msg.slice(0, 300) }
        console.error("[moavi] BMC alert mail failed:", msg)
      }
    }
  }

  const latest = await readState()
  const state: MonitorState = {
    running: false,
    lastRunAt: started,
    // 이전 버전 상태에는 없으므로 가장 오래된 기록 시각으로 채움
    firstRunAt: latest.firstRunAt || Math.min(started, ...latest.events.map(e => e.at)),
    lastMs: Date.now() - started,
    servers: nextServers,
    events: [...events, ...latest.events].slice(0, MAX_EVENTS),
    lastMail,
  }
  await saveState(state)
  return state
}

type MailItem = { serverId: string; name: string; node?: string | null; key: string; kind: "new" | "escalated" | "recovered" | "reminder"; severity: HwAlarm["severity"]; text: Bi; since: number }

/** 이번에 메일로 보낼 항목: 아직 알리지 않은 이상(등급 이상), 등급 상승, 복구(알렸던 것만), 다시 알림 — 음소거한 항목 제외 */
async function mailItems(c: MonitorConfig, prev: MonitorState, servers: Record<string, ServerState>, events: MonitorEvent[], now: number): Promise<MailItem[]> {
  const min = RANK[c.emailMinSeverity]
  const silenced = await loadActiveSilenceFingerprints(prisma as any)
  const muted = (id: string, s: ServerState, a: ActiveAlarm) => silenced.has(fingerprintOf(toDashboardAlert(id, s, a, false)))
  const items: MailItem[] = []

  for (const [id, s] of Object.entries(servers)) {
    for (const a of Object.values(s.active)) {
      if (RANK[a.severity] < min || muted(id, s, a)) continue
      const base = { serverId: id, name: s.name, node: s.node, key: a.key, severity: a.severity, text: a.text, since: a.since }
      if (!a.notifiedAt) items.push({ ...base, kind: "new" })
      else if (RANK[a.severity] > RANK[(a.notifiedSeverity as HwAlarm["severity"]) || "warning"]) items.push({ ...base, kind: "escalated" })
      else if (c.remindHours > 0 && now - a.notifiedAt >= c.remindHours * 3600_000) items.push({ ...base, kind: "reminder" })
    }
  }
  if (c.notifyRecovery) {
    for (const e of events) {
      if (e.kind !== "recovered") continue
      if (e.key.startsWith("sel:")) continue // 이벤트 로그 기록은 24시간 뒤 목록에서 빠질 뿐 — 복구가 아님
      const was = prev.servers[e.serverId]?.active?.[e.key]
      if (!was?.notifiedAt) continue // 알리지 않았던 것은 복구도 알리지 않음
      items.push({ serverId: e.serverId, name: e.name, node: servers[e.serverId]?.node, key: e.key, kind: "recovered", severity: e.severity, text: e.text, since: was.since })
    }
  }
  return items
}

const HTML_ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
const escHtml = (s: string) => String(s ?? "").replace(/[&<>"']/g, ch => HTML_ESC[ch])

function fmtTime(ms: number, en: boolean) {
  return new Date(ms).toLocaleString(en ? "en-GB" : "ko-KR", { timeZone: "Asia/Seoul", hour12: false }) + (en ? " KST" : "")
}

function renderMail(en: boolean, items: MailItem[]) {
  const t = (ko: string, e: string) => (en ? e : ko)
  const kindLabel = (it: MailItem) =>
    it.kind === "recovered" ? t("복구", "Recovered")
      : it.kind === "reminder" ? t("계속", "Ongoing")
      : it.kind === "escalated" ? t("등급 상승", "Escalated")
      : t("발생", "New")
  const sevLabel = (it: MailItem) => (it.kind === "recovered" ? t("정상", "OK") : it.severity === "critical" ? t("위험", "Critical") : t("주의", "Warning"))
  const color = (it: MailItem) => (it.kind === "recovered" ? "#2e7d32" : it.severity === "critical" ? "#c62828" : "#ef6c00")

  const problems = items.filter(i => i.kind === "new" || i.kind === "escalated")
  const ongoing = items.filter(i => i.kind === "reminder").length
  const recovered = items.filter(i => i.kind === "recovered").length
  const crit = problems.filter(i => i.severity === "critical").length
  const parts = [
    problems.length ? t(`이상 ${problems.length}건${crit ? `(위험 ${crit})` : ""}`, `${problems.length} issue(s)${crit ? ` (${crit} critical)` : ""}`) : "",
    ongoing ? t(`계속 ${ongoing}건`, `${ongoing} ongoing`) : "",
    recovered ? t(`복구 ${recovered}건`, `${recovered} recovered`) : "",
  ].filter(Boolean)
  const subject = `[MOAVI] ${t("하드웨어(BMC)", "Hardware (BMC)")} ${parts.join(" · ")}`

  const url = (process.env.NEXTAUTH_URL || "").replace(/\/$/, "")
  const rows = items.map(it => `<tr>
<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb"><b style="color:${color(it)}">${escHtml(sevLabel(it))}</b></td>
<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escHtml(kindLabel(it))}</td>
<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escHtml(it.name)}${it.node ? `<br><span style="color:#6b7280">${escHtml(t("노드", "node"))} ${escHtml(it.node)}</span>` : ""}</td>
<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb">${escHtml(en ? it.text.en : it.text.ko)}</td>
<td style="padding:6px 10px;border-bottom:1px solid #e5e7eb;white-space:nowrap">${escHtml(fmtTime(it.since, en))}</td>
</tr>`).join("\n")
  const html = `<div style="font-family:'Malgun Gothic',Segoe UI,Arial,sans-serif;font-size:14px;color:#111827">
<p><b>MOAVI ${escHtml(t("하드웨어(BMC) 감시", "hardware (BMC) monitoring"))}</b> — ${escHtml(parts.join(" · "))}</p>
<table style="border-collapse:collapse;min-width:560px">
<thead><tr style="background:#1b2f5b;color:#fff">
<th style="padding:6px 10px;text-align:left">${escHtml(t("상태", "Status"))}</th>
<th style="padding:6px 10px;text-align:left">${escHtml(t("구분", "Type"))}</th>
<th style="padding:6px 10px;text-align:left">${escHtml(t("서버", "Server"))}</th>
<th style="padding:6px 10px;text-align:left">${escHtml(t("내용", "Detail"))}</th>
<th style="padding:6px 10px;text-align:left">${escHtml(t("발생 시각", "Since"))}</th>
</tr></thead>
<tbody>${rows}</tbody></table>
<p style="color:#6b7280;font-size:12px">${escHtml(t("서버 관리 포트(BMC)·UPS·노드 디스크(SMART) 상태를 MOAVI 가 주기적으로 확인한 결과입니다. 알림 설정: 설정 > 하드웨어(BMC).", "MOAVI checks the server management ports (BMC), UPSs and node disks (SMART) on a schedule. Settings: Settings > Hardware (BMC)."))}${url ? `<br><a href="${escHtml(url)}">${escHtml(url)}</a>` : ""}</p>
</div>`
  const text = [
    `MOAVI ${t("하드웨어(BMC) 감시", "hardware (BMC) monitoring")} — ${parts.join(" · ")}`,
    "",
    ...items.map(it => `[${sevLabel(it)}/${kindLabel(it)}] ${it.name}${it.node ? ` (${it.node})` : ""}: ${en ? it.text.en : it.text.ko} — ${fmtTime(it.since, en)}`),
    "",
    url,
  ].join("\n")
  return { subject, html, text }
}

/** 시험 메일 (화면의 '시험 메일 보내기') */
export async function sendTestMail(): Promise<{ to: number }> {
  const c = await getMonitorConfig()
  const en = c.locale === "en"
  const mail = await mailSettingsFor(c)
  if (!mail.available) throw new Error(en ? "Could not read the notification settings (backend)" : "알림 설정(백엔드)을 읽지 못했습니다")
  if (!mail.smtp) throw new Error(en ? "No SMTP server is configured (Settings > Notifications)" : "SMTP 서버가 설정되지 않았습니다 (설정 > 알림)")
  const to = mail.recipients
  const now = Date.now()
  const { html, text } = renderMail(en, [{
    serverId: "test", name: en ? "Test server" : "시험 서버", key: "test", kind: "new", severity: "warning",
    text: { ko: "시험 메일입니다 — 하드웨어 이상이 생기면 이런 형식으로 알립니다", en: "This is a test — hardware alerts will look like this" }, since: now,
  }])
  await sendMail(mail.smtp, to, `[MOAVI] ${en ? "Hardware (BMC) alert mail test" : "하드웨어(BMC) 알림 메일 시험"}`, html, text)
  return { to: to.length }
}

/** 서버 시작 때 한 번 — 1분마다 주기가 됐으면 감시 실행 */
export function startMoaviBmcMonitor() {
  const g = globalThis as any
  if (g.__moaviBmcMonitor) return
  g.__moaviBmcMonitor = setInterval(async () => {
    try {
      const config = await getMonitorConfig()
      if (!config.enabled) return
      const state = await readState()
      const now = Date.now()
      if (state.running && state.startedAt && now - state.startedAt < STALE_RUN_MS) return
      if (state.lastRunAt && now - state.lastRunAt < config.intervalMinutes * 60_000 - 5_000) return
      if (!(await listServers()).length && !(await listUps()).length && !(await getDiskConfig()).enabled) return
      await runBmcMonitor()
    } catch (e) {
      console.error("[moavi] BMC monitor failed:", e)
    }
  }, TICK_MS)
  g.__moaviBmcMonitor.unref?.()
  // 서버를 막 시작하면 저장값이 없어 첫 화면이 BMC 응답을 기다림 → 잠시 뒤 미리 읽어 둠
  const warm = setTimeout(() => { listServers().then(warmUp).catch(() => {}) }, 15_000)
  warm.unref?.()
}
