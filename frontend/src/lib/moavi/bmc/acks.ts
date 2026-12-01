// MOAVI 하드웨어(BMC) 경보 '확인'·'삭제' 기록 (settings 'moavi_bmc_acks', provider 테넌트)
//  확인 = 누가·언제 봤는지 남김 (경보는 그대로 — 하드웨어가 정상으로 돌아오면 감시가 자동으로 해결)
//  삭제 = 이번 발생을 목록(종 메뉴·경보 화면·알림음)에서 지움 — 하드웨어 상태 화면과 감시 기록에는 남고, 다시 생기면 새 경보로 나타남
//  경보 한 건(id)의 '발생 시각(since)'에 묶음 → 복구됐다가 다시 생기면(since 가 바뀜) 확인·삭제가 풀림
//  감시 상태(monitor.ts)와 따로 저장 — 감시가 도는 중에 확인해도 서로 덮어쓰지 않음
//  쓰는 곳: 종 메뉴·알림음·모니터링 > 경보 화면 (api/v1/moavi/hardware/alerts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSetting, setSetting } from "@/lib/db/settings"

import { BMC_TENANT } from "./store"

const KEY = "moavi_bmc_acks"

export type BmcAck = { by: string; at: string; since: string; deletedBy?: string; deletedAt?: string }

export async function getBmcAcks(): Promise<Record<string, BmcAck>> {
  const v = await getSetting<{ acks?: Record<string, BmcAck> }>(KEY, BMC_TENANT).catch(() => null)
  return v?.acks && typeof v.acks === "object" ? v.acks : {}
}

/** 지금 경보(id → since) 기준으로 유효한 기록만 */
export function validAck(acks: Record<string, BmcAck>, id: string, since: string): BmcAck | null {
  const a = acks[id]
  return a && a.since === since ? a : null
}

/** 확인(mode 'ack') 또는 삭제(mode 'delete') 기록 — current: 지금 있는 경보 전체(정리용). 삭제는 확인도 함께 남김
 *  돌려줌: 새로 기록한 id */
export async function ackBmcAlerts(current: { id: string; since: string }[], ids: string[], by: string, mode: "ack" | "delete" = "ack") {
  const acks = await getBmcAcks()
  const now = new Date().toISOString()
  const want = new Set(ids)
  const next: Record<string, BmcAck> = {}
  const done: string[] = []
  for (const c of current) {
    const keep = validAck(acks, c.id, c.since)
    if (want.has(c.id)) {
      const rec: BmcAck = keep ? { ...keep } : { by, at: now, since: c.since }
      if (mode === "delete" && !rec.deletedAt) { rec.deletedBy = by; rec.deletedAt = now }
      if (!keep || (mode === "delete" && !keep.deletedAt)) done.push(c.id)
      next[c.id] = rec
    } else if (keep) next[c.id] = keep   // 없어진(복구된) 경보의 기록은 버림
  }
  await setSetting(KEY, BMC_TENANT, { acks: next })
  return done
}
