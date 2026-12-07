// MOAVI 다른 하이퍼바이저(vCenter·Hyper-V·Nutanix·XCP-ng) 경보 '확인'·'삭제' 기록 (settings 'moavi_hv_alarm_acks', 테넌트마다)
//  확인 = 누가·언제 봤는지 MOAVI 에 남김 — 관리 서버(vCenter·Prism·XO·SCVMM)의 경보는 건드리지 않음 (읽기 전용 연결)
//  삭제 = 이번 발생을 MOAVI 경보 화면에서 지움 — 트리·호스트 화면에는 남고, 다시 생기면(발생 시각이 바뀌면) 새 경보로 나타남
//  되돌리기: 확인 취소(unack) · 삭제 되돌리기(restore)
//  경보 한 건(id)의 '발생 시각(since)'에 묶음. 90일 지난 기록은 저장할 때 버림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/hv/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSetting, setSetting } from "@/lib/db/settings"

const KEY = "moavi_hv_alarm_acks"
const KEEP_MS = 90 * 24 * 3600 * 1000

export type HvAlarmAck = { since: string; by?: string; at?: string; deletedBy?: string; deletedAt?: string }
export type HvAlarmAction = "ack" | "unack" | "delete" | "restore"
export const HV_ALARM_ACTIONS: HvAlarmAction[] = ["ack", "unack", "delete", "restore"]

export async function getHvAlarmAcks(tenantId: string): Promise<Record<string, HvAlarmAck>> {
  const v = await getSetting<{ acks?: Record<string, HvAlarmAck> }>(KEY, tenantId).catch(() => null)
  return v?.acks && typeof v.acks === "object" ? v.acks : {}
}

/** 지금 경보(id, since) 기준으로 유효한 기록만 */
export function validHvAck(acks: Record<string, HvAlarmAck>, id: string, since: string): HvAlarmAck | null {
  const a = acks[id]
  return a && a.since === since && (a.at || a.deletedAt) ? a : null
}

/** 기록 바꾸기 — 돌려줌: 실제로 바뀐 id (감사 기록용) */
export function applyHvAlarmAction(acks: Record<string, HvAlarmAck>, items: { id: string; since: string }[], action: HvAlarmAction, by: string, now = new Date()) {
  const next: Record<string, HvAlarmAck> = {}
  const cut = now.getTime() - KEEP_MS
  for (const [id, a] of Object.entries(acks)) {
    const t = Date.parse(a.deletedAt || a.at || "")
    if (Number.isFinite(t) && t >= cut) next[id] = a
  }
  const iso = now.toISOString()
  const done: string[] = []
  for (const { id, since } of items) {
    const cur = validHvAck(next, id, since)
    const rec: HvAlarmAck = cur ? { ...cur } : { since }
    if (action === "ack") { if (rec.at) continue; rec.by = by; rec.at = iso }
    else if (action === "unack") { if (!rec.at) continue; delete rec.by; delete rec.at }
    else if (action === "delete") { if (rec.deletedAt) continue; rec.deletedBy = by; rec.deletedAt = iso; if (!rec.at) { rec.by = by; rec.at = iso } }
    else { if (!rec.deletedAt) continue; delete rec.deletedBy; delete rec.deletedAt }
    if (rec.at || rec.deletedAt) next[id] = rec
    else delete next[id]
    done.push(id)
  }
  return { acks: next, done }
}

export async function saveHvAlarmAction(tenantId: string, items: { id: string; since: string }[], action: HvAlarmAction, by: string) {
  const r = applyHvAlarmAction(await getHvAlarmAcks(tenantId), items, action, by)
  if (r.done.length) await setSetting(KEY, tenantId, { acks: r.acks })
  return r.done
}
