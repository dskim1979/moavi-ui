// MOAVI: 감사기록 저장 공간 감시·대응 (국가용 7.4.1 정의된 용량 도달 시 통보, 7.5.1 저장 용량 포화 시 대응)
//
//  ① 5분마다 데이터 디스크 사용률(이 컨테이너의 / — Docker 데이터 디스크, DB 볼륨과 같은 디스크)
//     80% 이상 경고, 90% 이상 심각 → 알림 종(보안, 확인할 때까지) + 메일(설정 > 알림) + 감사 storage_threshold
//     내려가면 감사 storage_recovered
//  ② 95% 이상이면 가장 오래된 감사기록부터 지움(한 번에 최대 5만 건) → 감사 audit_rotated (지운 건수·기간)
//     보관 기간(설정 > 보안 정책 > 감사 정책)과 별도인 마지막 안전장치. HA 여러 대면 DB 잠금으로 한 대만
//  ③ 감사기록 저장 실패 → 메모리에 잠시 보관(최대 5000건) 후 1분마다 다시 저장, 처음 실패 때 통보(10분에 한 번)
//     → 감사 audit_write_retry (몇 건을 다시 저장했는지)
//
//  상태는 globalThis 에 둠 — 시작 훅(instrumentation)과 API 경로가 모듈을 따로 가져도 같은 값을 봄
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/audit/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"

export const STORAGE_WARN_PCT = 80
export const STORAGE_CRIT_PCT = 90
export const STORAGE_ROTATE_PCT = 95
const CHECK_MS = 5 * 60_000
const RETRY_MS = 60_000
const QUEUE_MAX = 5000
const ROTATE_MAX_ROWS = 50_000
const NOTIFY_EVERY_MS = 10 * 60_000
const ROTATE_LOCK = 0x6d6f6176 // 'moav' — pg_try_advisory_lock 키

type Level = "ok" | "warn" | "crit"
type State = {
  level: Level
  pct: number | null
  since: string | null       // 지금 단계에 들어선 시각
  checkedAt: string | null
  queue: any[]
  dropped: number
  lastFailNotify: number
  started: boolean
  retryTimer: ReturnType<typeof setInterval> | null
}

function st(): State {
  const g = globalThis as any
  if (!g.__moaviAuditStorage) {
    g.__moaviAuditStorage = { level: "ok", pct: null, since: null, checkedAt: null, queue: [], dropped: 0, lastFailNotify: 0, started: false, retryTimer: null } as State
  }
  return g.__moaviAuditStorage
}

export function levelOf(pct: number): Level {
  return pct >= STORAGE_CRIT_PCT ? "crit" : pct >= STORAGE_WARN_PCT ? "warn" : "ok"
}

/** 디스크 사용률(%) — 못 읽으면 null */
export async function diskUsagePct(path = "/"): Promise<number | null> {
  try {
    const { statfs } = await import("node:fs/promises")
    const s: any = await statfs(path)
    const total = Number(s.blocks) * Number(s.bsize)
    const avail = Number(s.bavail) * Number(s.bsize)
    const free = Number(s.bfree) * Number(s.bsize)
    if (!(total > 0)) return null
    // df 와 같은 계산: 사용 / (사용 + 일반 사용자가 쓸 수 있는 빈 공간)
    const used = total - free
    return Math.round((used / (used + avail)) * 1000) / 10
  } catch {
    return null
  }
}

async function auditSafe(entry: any) {
  try {
    const { audit } = await import("@/lib/audit")
    await audit({ category: "system", status: "success", userEmail: "system:storage-monitor", tenantId: "default", ...entry })
  } catch {}
}

async function mail(subject: string, body: string) {
  try {
    const { readMailSettings, sendMail } = await import("@/lib/moavi/mail/smtp")
    const m: any = await readMailSettings()
    if (m.available && m.enabled && m.smtp && m.recipients.length) {
      const html = `<div style="font-family:sans-serif;font-size:14px">${body.split("\n").map((l) => `<p>${l.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" } as any)[c])}</p>`).join("")}</div>`
      await sendMail(m.smtp, m.recipients, subject, html, body)
      return "sent"
    }
    return "not_configured"
  } catch {
    return "failed"
  }
}

/** 한 번 점검 (5분마다 + 시험용) */
export async function checkStorage(now = new Date()): Promise<void> {
  const s = st()
  const pct = await diskUsagePct()
  s.checkedAt = now.toISOString()
  if (pct === null) return
  s.pct = pct
  const level = levelOf(pct)
  if (level !== s.level) {
    const prev = s.level
    s.level = level
    s.since = level === "ok" ? null : now.toISOString()
    if (level === "ok") {
      await auditSafe({ action: "storage_recovered", resourceType: "storage", resourceId: "data-disk", resourceName: "data disk", details: { pct, from: prev } })
    } else {
      const crit = level === "crit"
      const subject = `[MOAVI] 저장 공간 ${crit ? "심각" : "경고"} — 데이터 디스크 ${pct}% 사용`
      const body = `MOAVI 서버의 데이터 디스크 사용률이 ${pct}% 입니다 (경고 ${STORAGE_WARN_PCT}%, 심각 ${STORAGE_CRIT_PCT}%).\n`
        + `${STORAGE_ROTATE_PCT}% 에 이르면 가장 오래된 감사기록부터 지웁니다. 디스크를 늘리거나 감사 로그 보관 기간을 줄이세요.\n`
        + `확인: 설정 > 보안 정책 > 감사 정책, 서버 df -h`
      const mailResult = await mail(subject, body)
      await auditSafe({
        action: "storage_threshold", status: crit ? "failure" : "warning",
        resourceType: "storage", resourceId: "data-disk", resourceName: "data disk",
        details: { pct, level, warnPct: STORAGE_WARN_PCT, critPct: STORAGE_CRIT_PCT, bell: "raised", mail: mailResult },
      })
    }
  }
  if (pct >= STORAGE_ROTATE_PCT) await rotateOldest(pct)
}

/** 95% 이상 — 가장 오래된 감사기록부터 지움 (한 대만) */
async function rotateOldest(pct: number): Promise<void> {
  try {
    await prisma.$transaction(async (tx: any) => {
      const got: any[] = await tx.$queryRawUnsafe(`SELECT pg_try_advisory_xact_lock(${ROTATE_LOCK}) AS ok`)
      if (!got?.[0]?.ok) return
      const rows: any[] = await tx.$queryRawUnsafe(
        `SELECT min(timestamp) AS oldest, max(timestamp) AS newest, count(*)::int AS n FROM (SELECT timestamp FROM audit_logs ORDER BY timestamp ASC LIMIT ${ROTATE_MAX_ROWS}) t`)
      const n = Number(rows?.[0]?.n || 0)
      if (!n) return
      const newest = rows[0].newest
      const deleted = await tx.auditLog.deleteMany({ where: { timestamp: { lte: newest } } })
      await auditSafe({
        action: "audit_rotated", status: "warning", resourceType: "audit_log", resourceId: "audit_logs", resourceName: "audit log",
        details: { reason: `disk ${pct}% >= ${STORAGE_ROTATE_PCT}%`, deleted: deleted.count, oldest: new Date(rows[0].oldest).toISOString(), newest: new Date(newest).toISOString() },
      })
      console.warn(`[moavi-storage] 디스크 ${pct}% — 오래된 감사기록 ${deleted.count}건 삭제 (~${new Date(newest).toISOString()})`)
    }, { timeout: 120_000 })
  } catch (e: any) {
    console.error("[moavi-storage] 감사기록 회전 실패:", e?.message ?? e)
  }
}

/** 감사기록 저장 실패 — 잠시 보관했다가 다시 저장 (lib/audit/index.ts 에서 부름) */
export function queueFailedAudit(row: any, err: unknown): void {
  const s = st()
  if (s.queue.length >= QUEUE_MAX) { s.queue.shift(); s.dropped++ }
  s.queue.push(row)
  console.error("[moavi-audit] 감사기록 저장 실패 — 다시 저장 대기:", (err as any)?.message ?? err)
  if (!s.retryTimer) {
    s.retryTimer = setInterval(() => { void flushQueue() }, RETRY_MS)
    ;(s.retryTimer as any).unref?.()
  }
  if (Date.now() - s.lastFailNotify > NOTIFY_EVERY_MS) {
    s.lastFailNotify = Date.now()
    void mail("[MOAVI] 감사기록 저장 실패",
      `감사기록을 DB 에 저장하지 못해 잠시 보관 중입니다 (1분마다 다시 저장, 최대 ${QUEUE_MAX}건).\n`
      + `원인: ${String((err as any)?.message ?? err).slice(0, 300)}\nDB 상태와 디스크 공간을 확인하세요.`)
  }
}

export async function flushQueue(): Promise<number> {
  const s = st()
  if (!s.queue.length) return 0
  const batch = s.queue.splice(0, 500)
  try {
    const r = await prisma.auditLog.createMany({ data: batch, skipDuplicates: true })
    const dropped = s.dropped
    s.dropped = 0
    if (!s.queue.length && s.retryTimer) { clearInterval(s.retryTimer); s.retryTimer = null }
    await auditSafe({ action: "audit_write_retry", resourceType: "audit_log", resourceId: "audit_logs", details: { saved: r.count, dropped } })
    return r.count
  } catch {
    s.queue.unshift(...batch)
    return 0
  }
}

/** 알림 종에 보일 저장 공간 경보 (경고·심각일 때) */
export function storageAlerts(en = false): any[] {
  const s = st()
  const out: any[] = []
  if (s.level !== "ok" && s.pct !== null) {
    const crit = s.level === "crit"
    out.push({
      bmcId: "storage", metric: `disk-${s.level}`, severity: crit ? "crit" : "warn",
      message: en
        ? `[Storage] Data disk ${s.pct}% used (warn ${STORAGE_WARN_PCT}%, critical ${STORAGE_CRIT_PCT}%) — oldest audit records are deleted from ${STORAGE_ROTATE_PCT}%`
        : `[저장 공간] 데이터 디스크 ${s.pct}% 사용 (경고 ${STORAGE_WARN_PCT}%, 심각 ${STORAGE_CRIT_PCT}%) — ${STORAGE_ROTATE_PCT}% 부터 오래된 감사기록 삭제`,
      source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: "data-disk",
      time: s.since || new Date().toISOString(),
    })
  }
  if (s.queue.length) {
    out.push({
      bmcId: "storage", metric: "audit-queue", severity: "crit",
      message: en ? `[Audit] ${s.queue.length} audit records could not be saved — retrying every minute` : `[감사] 감사기록 ${s.queue.length}건 저장 실패 — 1분마다 다시 저장 중`,
      source: en ? "Security" : "보안", sourceType: "security", entityType: "security", entityId: "audit-log",
      time: new Date(s.lastFailNotify || Date.now()).toISOString(),
    })
  }
  return out
}

export function storageState() {
  const s = st()
  return { level: s.level, pct: s.pct, since: s.since, checkedAt: s.checkedAt, queued: s.queue.length }
}

/** 시작 훅에서 한 번 */
export function startMoaviStorageMonitor(): void {
  const s = st()
  if (s.started) return
  s.started = true
  setTimeout(() => { void checkStorage() }, 30_000).unref?.()
  setInterval(() => { void checkStorage() }, CHECK_MS).unref?.()
}
