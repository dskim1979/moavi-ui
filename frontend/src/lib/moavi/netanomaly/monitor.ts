// MOAVI 네트워크 보안 > 트래픽 > 이상 탐지 — 서버가 5분마다 판정해 알림·메일 (화면을 열지 않아도)
//  같은 계산(anomalyModel.detectAnomalies) · 같은 기준(설정) · 같은 '정상으로 표시'(엔진 /sflow/acks)
//  알림: moavi_netanomaly_alerts — 새로 생기면 활성, 다음 판정에서 안 보이면 해결, 확인하면 엔진에 '정상으로 표시'(7일)
//  삭제: 목록에서 감추고 같은 이상은 24시간 다시 알리지 않음 (그 전에 이상이 멈추면 감춤도 끝 — 다시 생기면 새 알림)
//  해결: 이번 판정에서 sFlow 기록을 읽은 연결의 알림만 (읽지 못한 연결은 그대로 둠)
//  메일: 새 알림이 생긴 판정마다 한 통 (하드웨어 감시와 같은 메일 설정), 차단 권고를 함께
//  sFlow 는 테넌트를 모름 — 공급자 기준 (기존 sFlow 화면과 같음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/netanomaly/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from '@/lib/db/prisma'
import { orchestratorFetch } from '@/lib/orchestrator/client'
import { hasServerFeature } from '@/lib/auth/requireEnterprise'
import { Features } from '@/lib/license/features'
import { DEFAULT_RULES, DEFAULT_THRESHOLDS, NEW_LINKS_ID, WEEK_S, newPairAckId, parseRules, type Rules, detectAnomalies, parseThresholds, serviceNameOf, type Anomaly, type Pair, type Talker, type Thresholds } from '@/components/moavi/enterprise/network/traffic/anomalyModel'
import { adviceOf } from '@/components/moavi/enterprise/network/traffic/anomalyAdvice'

const db = prisma as any

export type AlertLevel = 'danger' | 'warn' | 'info'
export type NetAnomalySettings = {
  thresholds: Thresholds
  /** 탐지 정책 — 볼 이상 종류 · 주의 포트 · 예외 */
  rules: Rules
  alerts: { enabled: boolean; windowS: 3600 | 21600 | 86400; minLevel: AlertLevel; mail: boolean }
  updatedAt?: string; updatedBy?: string
}
export const DEFAULT_SETTINGS: NetAnomalySettings = {
  thresholds: DEFAULT_THRESHOLDS,
  rules: DEFAULT_RULES,
  alerts: { enabled: true, windowS: 3600, minLevel: 'warn', mail: true },
}
const WINDOWS = [3600, 21600, 86400]
const LEVEL_RANK: Record<AlertLevel, number> = { danger: 0, warn: 1, info: 2 }

export function parseSettings(v: unknown): NetAnomalySettings {
  const o = (v && typeof v === 'object' ? v : {}) as any
  const a = o.alerts ?? {}
  return {
    thresholds: parseThresholds(o.thresholds),
    rules: parseRules(o.rules),
    alerts: {
      enabled: a.enabled !== false,
      windowS: WINDOWS.includes(Number(a.windowS)) ? Number(a.windowS) as any : 3600,
      minLevel: ['danger', 'warn', 'info'].includes(a.minLevel) ? a.minLevel : 'warn',
      mail: a.mail !== false,
    },
    ...(o.updatedAt && { updatedAt: String(o.updatedAt) }), ...(o.updatedBy && { updatedBy: String(o.updatedBy) }),
  }
}

let ready: Promise<void> | null = null
function ensureTables(): Promise<void> {
  ready ??= (async () => {
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_netanomaly_settings (id int PRIMARY KEY, settings jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())`)
    await db.$executeRawUnsafe(`CREATE TABLE IF NOT EXISTS moavi_netanomaly_alerts (
      id text PRIMARY KEY, connection_id text NOT NULL, anomaly_id text NOT NULL, kind text NOT NULL, level text NOT NULL, vmid int,
      who text, message_ko text NOT NULL, message_en text NOT NULL, advice jsonb, status text NOT NULL DEFAULT 'active',
      first_seen timestamptz NOT NULL DEFAULT now(), last_seen timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz,
      acked_by text, acked_at timestamptz, mailed_at timestamptz)`)
    await db.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS moavi_netanomaly_alerts_status ON moavi_netanomaly_alerts (status)`)
    // 삭제한 알림을 다시 알리지 않는 기한 (status = 'deleted')
    await db.$executeRawUnsafe(`ALTER TABLE moavi_netanomaly_alerts ADD COLUMN IF NOT EXISTS suppressed_until timestamptz`)
  })().catch(e => { ready = null; throw e })
  return ready
}

export async function getSettings(): Promise<NetAnomalySettings> {
  await ensureTables()
  const r: any[] = await db.$queryRawUnsafe(`SELECT settings FROM moavi_netanomaly_settings WHERE id = 1`)
  return r[0] ? parseSettings(r[0].settings) : DEFAULT_SETTINGS
}

export async function saveSettings(input: unknown, by: string | null): Promise<NetAnomalySettings> {
  await ensureTables()
  // 보낸 칸만 바꿈 (예: 정책 없이 기준만 보내도 정책은 그대로)
  const cur = await getSettings()
  const o = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const merged = { thresholds: o.thresholds ?? cur.thresholds, rules: o.rules ?? cur.rules, alerts: o.alerts ?? cur.alerts }
  const s = { ...parseSettings(merged), updatedAt: new Date().toISOString(), ...(by && { updatedBy: by }) }
  await db.$executeRawUnsafe(`INSERT INTO moavi_netanomaly_settings (id, settings) VALUES (1, $1::jsonb) ON CONFLICT (id) DO UPDATE SET settings = $1::jsonb, updated_at = now()`, JSON.stringify(s))
  return s
}

export type NetAlert = {
  id: string; connectionId: string; anomalyId: string; kind: string; level: AlertLevel; vmid: number | null; who: string | null
  messageKo: string; messageEn: string; advice: { ko: any; en: any } | null; status: 'active' | 'acked' | 'resolved'
  firstSeen: string; lastSeen: string; resolvedAt: string | null; ackedBy: string | null; ackedAt: string | null
}
const row = (r: any): NetAlert => ({
  id: r.id, connectionId: r.connection_id, anomalyId: r.anomaly_id, kind: r.kind, level: r.level, vmid: r.vmid ?? null, who: r.who,
  messageKo: r.message_ko, messageEn: r.message_en, advice: r.advice ?? null, status: r.status,
  firstSeen: new Date(r.first_seen).toISOString(), lastSeen: new Date(r.last_seen).toISOString(),
  resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null, ackedBy: r.acked_by ?? null, ackedAt: r.acked_at ? new Date(r.acked_at).toISOString() : null,
})

/** 알림 화면용 — 활성·확인한 것 + 최근 하루 해결된 것 (삭제한 것은 빼고) */
export async function listAlerts(): Promise<NetAlert[]> {
  await ensureTables()
  const r: any[] = await db.$queryRawUnsafe(`SELECT * FROM moavi_netanomaly_alerts WHERE status IN ('active', 'acked') OR (status = 'resolved' AND resolved_at > now() - interval '1 day') ORDER BY last_seen DESC LIMIT 300`)
  return r.map(row)
}

/**
 * 확인 — 엔진에 '정상으로 표시'(기간 동안 다시 알리지 않음) + 알림 상태.
 * 엔진에 쓰지 못한 알림은 확인으로 바꾸지 않음 (다음 판정에서 다시 알리게 되므로): failed 에 남김
 */
export async function ackAlerts(ids: string[], by: string, days = 7): Promise<{ acked: number; failed: string[] }> {
  await ensureTables()
  let acked = 0
  const failed: string[] = []
  for (const id of ids) {
    const r: any[] = await db.$queryRawUnsafe(`SELECT connection_id, anomaly_id FROM moavi_netanomaly_alerts WHERE id = $1`, id)
    if (!r[0]) continue
    try {
      if (r[0].anomaly_id === NEW_LINKS_ID) {
        // MOAVI: 새 연결은 지금 보이는 연결마다 따로 표시 — 그 뒤 새로 생긴 연결은 다시 알림
        const now = (await detectFor(r[0].connection_id, await getSettings())).find(a => a.id === NEW_LINKS_ID)
        for (const k of now?.pairKeys ?? []) {
          const [src, dst, proto, port] = k.split('|')
          await orchestratorFetch('/sflow/acks', { method: 'PUT', body: { id: newPairAckId(k), connection_id: r[0].connection_id, note: `새 연결 — ${src} → ${dst} ${serviceNameOf(Number(port), proto)} (알림에서 확인)`, days, by } })
        }
      } else {
        await orchestratorFetch('/sflow/acks', { method: 'PUT', body: { id: r[0].anomaly_id, connection_id: r[0].connection_id, note: 'MOAVI alerts', days, by } })
      }
    } catch {
      failed.push(id)
      continue
    }
    await db.$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET status = 'acked', acked_by = $2, acked_at = now() WHERE id = $1`, id, by)
    acked++
  }
  return { acked, failed }
}

/** 같은 이상을 다시 알리지 않는 시간 (삭제한 뒤) */
export const DELETE_SUPPRESS_HOURS = 24

/** 삭제 — 목록에서 감추고, 같은 이상이 이어지는 동안 24시간은 다시 알리거나 메일을 보내지 않음 */
export async function deleteAlerts(ids: string[]): Promise<void> {
  await ensureTables()
  for (const id of ids) {
    await db.$executeRawUnsafe(
      `UPDATE moavi_netanomaly_alerts SET status = 'deleted', resolved_at = NULL, suppressed_until = now() + ($2::int * interval '1 hour') WHERE id = $1`,
      id, DELETE_SUPPRESS_HOURS)
  }
}

const size = (b: number) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1024 ** 2)} MB`)
const KIND: Record<string, { ko: string; en: string }> = {
  exfil: { ko: '유출 의심', en: 'Possible exfiltration' }, scan: { ko: '스캔 의심', en: 'Possible scan' }, risky: { ko: '주의 포트', en: 'Risky port' },
  spike: { ko: '급증', en: 'Spike' }, drop: { ko: '급감', en: 'Drop' }, new: { ko: '새 연결', en: 'New links' },
}
export function messageOf(a: Anomaly, ko: boolean): string {
  const k = KIND[a.kind]?.[ko ? 'ko' : 'en'] ?? a.kind
  const body = a.kind === 'exfil' ? (ko ? `${a.who} → 바깥 ${a.target} ${size(a.bytes ?? 0)}` : `${a.who} → outside ${a.target} ${size(a.bytes ?? 0)}`)
    : a.kind === 'scan' ? (ko ? `${a.who} · 대상 ${a.count}곳` : `${a.who} · ${a.count} targets`)
    : a.kind === 'risky' ? (ko ? `바깥 ${a.count}곳 → ${a.who} ${a.service}` : `${a.count} outside sources → ${a.who} ${a.service}`)
    : a.kind === 'spike' ? (ko ? `${a.who} 평소의 ${a.ratio === Infinity ? '여러' : Math.round(a.ratio ?? 0)}배 (${size(a.bytes ?? 0)})` : `${a.who} ${a.ratio === Infinity ? 'many' : Math.round(a.ratio ?? 0)}× usual (${size(a.bytes ?? 0)})`)
    : a.kind === 'drop' ? (ko ? `${a.who} 평소보다 크게 줄어듦` : `${a.who} dropped sharply`)
    : (ko ? `7일 동안 없던 연결 ${a.count}개` : `${a.count} links unseen for 7 days`)
  return `${k}: ${body}`
}

const asList = <T,>(d: unknown): T[] => (Array.isArray(d) ? d as T[] : Array.isArray((d as any)?.data) ? (d as any).data : [])

/** 한 연결의 판정 (엔진 sFlow 기록 · 그 연결의 '정상으로 표시' 를 뺌) */
async function detectFor(connId: string, s: NetAnomalySettings): Promise<Anomaly[]> {
  const q = (endpoint: string, n: string, w: number) => orchestratorFetch<unknown>(`/sflow/${endpoint}?${new URLSearchParams({ n, window: String(w), connection_id: connId })}`)
  const w = s.alerts.windowS
  const [tNow, tWeek, pNow, pWeek, acksConn, acksAll] = await Promise.all([
    q('top-talkers', '100', w), q('top-talkers', '100', WEEK_S), q('ip-pairs', '1000', w), q('ip-pairs', '1000', WEEK_S),
    orchestratorFetch<unknown>(`/sflow/acks?${new URLSearchParams({ connection_id: connId })}`).catch(() => []),
    orchestratorFetch<unknown>(`/sflow/acks?${new URLSearchParams({ connection_id: '' })}`).catch(() => []),
  ])
  const acked = new Set([...asList<any>(acksConn), ...asList<any>(acksAll)].map(a => a.id))
  const found = detectAnomalies({
    talkersNow: asList<Talker>(tNow), talkersWeek: asList<Talker>(tWeek), pairsNow: asList<Pair>(pNow), pairsWeek: asList<Pair>(pWeek),
    windowS: w, service: serviceNameOf, thresholds: s.thresholds, rules: s.rules, acked,
  })
  return found.filter(a => !acked.has(a.id) && LEVEL_RANK[a.level] <= LEVEL_RANK[s.alerts.minLevel])
}

/** 한 번 판정 — 새 알림 수 */
export async function runNetAnomalyCheck(): Promise<{ checked: number; created: number; resolved: number } | null> {
  if (!(await hasServerFeature(Features.SFLOW_MONITORING).catch(() => false))) return null
  const s = await getSettings()
  if (!s.alerts.enabled) return null
  await ensureTables()
  const conns: any[] = await db.connection.findMany({ where: { type: 'pve' }, select: { id: true, name: true } })
  const seen = new Set<string>()
  const fresh: Array<{ a: Anomaly; conn: string; id: string }> = []
  // 이번에 sFlow 기록을 읽어 판정한 연결 — 해결은 이 연결의 알림만
  const checkedIds = new Set<string>()
  for (const c of conns) {
    let found: Anomaly[]
    try { found = await detectFor(c.id, s) } catch { continue } // 엔진·sFlow 가 없으면 그 연결은 판단하지 않음 (해결로 바꾸지도 않음)
    checkedIds.add(c.id)
    for (const a of found) {
      const id = `${c.id}:${a.id}`
      seen.add(id)
      const adv = { ko: adviceOf(a, true), en: adviceOf(a, false) }
      const prev: any[] = await db.$queryRawUnsafe(`SELECT status, suppressed_until FROM moavi_netanomaly_alerts WHERE id = $1`, id)
      const suppressed = prev[0]?.status === 'deleted' && prev[0].suppressed_until && new Date(prev[0].suppressed_until).getTime() > Date.now()
      if (suppressed) {
        // 삭제한 알림: 기한까지는 감춘 채로 (다시 알리지 않음, 메일도 없음)
        await db.$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET last_seen = now() WHERE id = $1`, id)
      } else if (!prev[0] || prev[0].status === 'resolved' || prev[0].status === 'deleted') {
        await db.$executeRawUnsafe(
          `INSERT INTO moavi_netanomaly_alerts (id, connection_id, anomaly_id, kind, level, vmid, who, message_ko, message_en, advice, status, first_seen, last_seen, resolved_at, acked_by, acked_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, 'active', now(), now(), NULL, NULL, NULL)
           ON CONFLICT (id) DO UPDATE SET level = $5, message_ko = $8, message_en = $9, advice = $10::jsonb, status = 'active', first_seen = now(), last_seen = now(), resolved_at = NULL, acked_by = NULL, acked_at = NULL, mailed_at = NULL, suppressed_until = NULL`,
          id, c.id, a.id, a.kind, a.level, a.vmid ?? null, a.who, messageOf(a, true), messageOf(a, false), JSON.stringify(adv))
        fresh.push({ a, conn: c.name, id })
      } else {
        await db.$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET level = $2, message_ko = $3, message_en = $4, advice = $5::jsonb, last_seen = now() WHERE id = $1`,
          id, a.level, messageOf(a, true), messageOf(a, false), JSON.stringify(adv))
      }
    }
  }
  // 이번에 판정한 연결에서 안 보이는 활성 알림은 해결 (읽지 못한 연결의 알림은 그대로)
  const open: any[] = await db.$queryRawUnsafe(`SELECT id, connection_id, status FROM moavi_netanomaly_alerts WHERE status IN ('active', 'acked', 'deleted')`)
  let resolved = 0
  for (const o of open) {
    if (!checkedIds.has(o.connection_id) || seen.has(o.id)) continue
    if (o.status === 'deleted') {
      // 삭제한 이상이 멈춤: 감춤도 끝 (다시 생기면 새 알림)
      await db.$executeRawUnsafe(`DELETE FROM moavi_netanomaly_alerts WHERE id = $1`, o.id)
      continue
    }
    await db.$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET status = 'resolved', resolved_at = now() WHERE id = $1`, o.id)
    resolved++
  }
  if (fresh.length && s.alerts.mail) await mailNew(fresh).catch(e => console.error('[netanomaly] mail failed:', e?.message || e))
  return { checked: checkedIds.size, created: fresh.length, resolved }
}

/** 메일 HTML 에 넣는 글 — VM 이름·주소·권고는 밖에서 온 글이라 그대로 넣지 않음 */
export const escapeHtml = (v: unknown) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

async function mailNew(fresh: Array<{ a: Anomaly; conn: string; id: string }>) {
  const { readMailSettings, sendMoaviMail } = await import('@/lib/moavi/mail/smtp')
  const mail = await readMailSettings()
  if (!mail.available || !mail.enabled || !mail.smtp || !mail.recipients.length) return
  const danger = fresh.some(f => f.a.level === 'danger')
  const subject = `[MOAVI] ${danger ? '위험' : '주의'} — 이상 트래픽 ${fresh.length}건`
  const rows = fresh.map(f => {
    const adv = adviceOf(f.a, true)
    return `<tr><td>${escapeHtml(f.conn)}</td><td>${escapeHtml(messageOf(f.a, true))}</td><td><b>${escapeHtml(adv.title)}</b><br>${adv.reasons.map(escapeHtml).join('<br>')}</td></tr>`
  }).join('')
  const html = `<p>네트워크 보안 이상 탐지에서 새로 찾은 것입니다. 각 줄의 권고를 확인하세요.</p><table border="1" cellpadding="4" cellspacing="0"><tr><th>클러스터</th><th>내용</th><th>권고</th></tr>${rows}</table><p>MOAVI 네트워크 보안 &gt; 트래픽 &gt; 이상 탐지에서 막기 · 정상으로 표시를 할 수 있습니다.</p>`
  const text = fresh.map(f => `${f.conn} · ${messageOf(f.a, true)} → ${adviceOf(f.a, true).title}`).join('\n')
  await sendMoaviMail(subject, html, text)
  await db.$executeRawUnsafe(`UPDATE moavi_netanomaly_alerts SET mailed_at = now() WHERE id = ANY($1::text[])`, fresh.map(f => f.id))
}

const G = globalThis as unknown as { __moaviNetAnomalyTimer?: ReturnType<typeof setInterval> }
/** 부팅 때 — 5분마다 (첫 판정은 2분 뒤, 엔진이 뜰 시간) */
export function startNetAnomalyMonitor(): void {
  if (G.__moaviNetAnomalyTimer) return
  let busy = false
  const tick = () => {
    if (busy) return
    busy = true
    void runNetAnomalyCheck().catch(e => console.error('[netanomaly] check failed:', e?.message || e)).finally(() => { busy = false })
  }
  setTimeout(tick, 120_000).unref?.()
  G.__moaviNetAnomalyTimer = setInterval(tick, 5 * 60_000)
  G.__moaviNetAnomalyTimer.unref?.()
}
