// MOAVI 하드웨어 감시 — 이전 상태와 비교해야 하는 이상 항목 (NIC 링크 끊김 · BMC 이벤트 로그 새 기록)
//  readHardware(redfish.ts)는 한 번 읽은 결과만 알기 때문에, 감시(monitor.ts)가 서버별 기억과 함께 여기서 판단
//  · NIC: 한 번이라도 연결(LinkUp)된 적이 있는 포트가 끊기면 '주의'. 처음부터 꽂지 않은 포트는 알리지 않음
//         (일부러 뺀 포트는 경보를 '삭제'하면 목록에서 사라짐 — 다시 연결되면 기억도 그대로)
//  · 이벤트 로그: 감시가 처음 본 뒤에 새로 생긴 경고·위험 기록을 24시간 동안 이상 항목으로 둠
//         (처음 감시할 때 이미 있던 기록은 기준으로만 기억 — 지난 기록으로 알림이 쏟아지지 않게)
//         BMC 시각이 틀려도 되도록 기록 시각이 아니라 'MOAVI 가 처음 본 시각' 기준
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/bmc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { HwAlarm, HwNic, HwSelEntry } from "./redfish"

export const SEL_ALERT_MS = 24 * 3600_000
const MAX_SEL_SEEN = 300
const MAX_NIC_SEEN = 64

export type SelOpen = { severity: HwAlarm["severity"]; text: HwAlarm["text"]; until: number }
export type TrackedState = { nicUp?: string[]; selSeen?: string[]; selOpen?: Record<string, SelOpen> }

/** 이번 결과 + 이전 기억 → 더할 이상 항목과 새 기억 */
export function trackedAlarms(nics: HwNic[] | undefined, sel: HwSelEntry[] | undefined, prev: TrackedState | undefined, now: number): { alarms: HwAlarm[]; state: TrackedState } {
  const alarms: HwAlarm[] = []

  // NIC
  const up = new Set(prev?.nicUp || [])
  for (const n of nics || []) {
    if (n.link === "up") up.add(n.id)
    else if (n.link === "down" && up.has(n.id)) {
      alarms.push({ key: `nic:${n.id}`, severity: "warning", text: { ko: `NIC ${n.name} 링크 끊김`, en: `NIC ${n.name} link down` } })
    }
  }

  // 이벤트 로그 — 기준(selSeen)이 없으면 이번 것을 기준으로만 기억
  const firstLook = !prev?.selSeen
  const seen = new Set(prev?.selSeen || [])
  const open: Record<string, SelOpen> = {}
  for (const [k, o] of Object.entries(prev?.selOpen || {})) if (o.until > now) open[k] = o
  for (const e of sel || []) {
    if (seen.has(e.key)) continue
    seen.add(e.key)
    if (firstLook) continue
    open[e.key] = {
      severity: e.severity,
      text: { ko: `BMC 이벤트 로그: ${e.text} (${e.at})`, en: `BMC event log: ${e.text} (${e.at})` },
      until: now + SEL_ALERT_MS,
    }
  }
  for (const [k, o] of Object.entries(open)) alarms.push({ key: `sel:${k}`, severity: o.severity, text: o.text })

  return {
    alarms,
    state: { nicUp: [...up].slice(-MAX_NIC_SEEN), selSeen: [...seen].slice(-MAX_SEL_SEEN), selOpen: open },
  }
}
