'use client'

// MOAVI: 하드웨어(BMC) 경보 확인·삭제 — 서버에 '누가·언제' 기록 (api/v1/moavi/hardware/alerts?action=ack|delete)
//  종 메뉴·알림음·모니터링 > 경보 화면이 함께 씀. 기록 뒤 종 메뉴·경보 화면 목록(SWR 키 두 개)을 바로 새로 고침
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { mutate } from 'swr'

export const BMC_ALERTS_URL = '/api/v1/moavi/hardware/alerts'
export const BMC_ALERTS_PAGE_URL = `${BMC_ALERTS_URL}?view=page`

export const isBmcAlertId = id => String(id || '').startsWith('bmc-')

async function post(action, ids) {
  const list = (ids || []).map(String).filter(isBmcAlertId)
  if (!list.length) return true
  try {
    const res = await fetch(`${BMC_ALERTS_URL}?action=${action}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: list }) })
    await Promise.all([mutate(BMC_ALERTS_URL), mutate(BMC_ALERTS_PAGE_URL)])
    return res.ok
  } catch {
    return false
  }
}

/** ids 중 BMC 경보만 확인 — 성공하면 true */
export const ackBmcAlerts = ids => post('ack', ids)

/** ids 중 BMC 경보만 삭제 (이번 발생을 목록에서 지움 — 다시 생기면 새 경보) */
export const deleteBmcAlerts = ids => post('delete', ids)

/** 종 메뉴·경보 화면 BMC 목록 새로 고침 (음소거 뒤 등) */
export const refreshBmcAlerts = () => Promise.all([mutate(BMC_ALERTS_URL), mutate(BMC_ALERTS_PAGE_URL)])

/** '확인함 · 누구 · 언제' 한 줄 */
export function ackText(ack, en) {
  if (!ack) return ''
  const when = ack.at ? new Date(ack.at).toLocaleString(en ? 'en-US' : 'ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  return `${en ? 'Acknowledged' : '확인함'} · ${ack.by || ''}${when ? ` · ${when}` : ''}`
}
