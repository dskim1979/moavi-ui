// MOAVI: 하드웨어 감시의 NIC 끊김·이벤트 로그 새 기록 판단
import { describe, expect, it } from "vitest"

import { SEL_ALERT_MS, trackedAlarms } from "./tracked"

const nic = (id: string, link: "up" | "down" | "unknown") => ({ id, name: id, link, speedMbps: null, mac: "" })
const sel = (key: string, severity: "warning" | "critical" = "critical") => ({ key, severity, at: "2026-11-16 09:00", text: `event ${key}` })

describe("NIC links", () => {
  it("does not alert ports that were never connected", () => {
    expect(trackedAlarms([nic("p1", "down"), nic("p2", "down")], [], undefined, 0).alarms).toEqual([])
  })

  it("alerts a port that was up and went down, and clears when it comes back", () => {
    const a = trackedAlarms([nic("p1", "up"), nic("p2", "down")], [], undefined, 0)
    const b = trackedAlarms([nic("p1", "down"), nic("p2", "down")], [], a.state, 1)
    expect(b.alarms.map(x => x.key)).toEqual(["nic:p1"])
    expect(b.alarms[0].severity).toBe("warning")
    expect(trackedAlarms([nic("p1", "up")], [], b.state, 2).alarms).toEqual([])
  })

  it("ignores an unknown link state", () => {
    const a = trackedAlarms([nic("p1", "up")], [], undefined, 0)
    expect(trackedAlarms([nic("p1", "unknown")], [], a.state, 1).alarms).toEqual([])
  })
})

describe("BMC event log", () => {
  it("takes the first look as the baseline without alerting old records", () => {
    const a = trackedAlarms([], [sel("1"), sel("2")], undefined, 0)
    expect(a.alarms).toEqual([])
    expect(a.state.selSeen).toEqual(["1", "2"])
  })

  it("alerts a new record for 24 hours, once", () => {
    const base = trackedAlarms([], [sel("1")], undefined, 0).state
    const t = 1000
    const b = trackedAlarms([], [sel("2", "warning"), sel("1")], base, t)
    expect(b.alarms.map(x => [x.key, x.severity])).toEqual([["sel:2", "warning"]])
    expect(b.alarms[0].text.ko).toContain("event 2")
    // 다음 확인에도 그대로 (새로 생긴 것이 아니지만 24시간 동안 표시)
    const c = trackedAlarms([], [sel("2", "warning"), sel("1")], b.state, t + 60_000)
    expect(c.alarms.map(x => x.key)).toEqual(["sel:2"])
    // 24시간 뒤 빠짐, 다시 생기지 않음
    const d = trackedAlarms([], [sel("2", "warning"), sel("1")], c.state, t + SEL_ALERT_MS + 1)
    expect(d.alarms).toEqual([])
  })

  it("keeps alerting from memory when the log could not be read", () => {
    const base = trackedAlarms([], [sel("1")], undefined, 0).state
    const b = trackedAlarms([], [sel("2"), sel("1")], base, 10)
    expect(trackedAlarms([], [], b.state, 20).alarms.map(x => x.key)).toEqual(["sel:2"])
  })
})
