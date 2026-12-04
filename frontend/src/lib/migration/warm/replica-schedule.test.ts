// MOAVI: 복제 예약 — 시간대·요일·N시간마다
import { describe, expect, it } from "vitest"

import { describeReplicaSchedule, nextReplicaRun, parseReplicaSchedule } from "./replica-schedule"

describe("replica schedule", () => {
  it("runs daily at 02:00 Seoul time even on a UTC server", () => {
    const s = parseReplicaSchedule({ kind: "daily", times: ["02:00"], tz: "Asia/Seoul" })!
    // 2026-12-04 10:00 KST = 01:00 UTC → 다음은 12-05 02:00 KST = 12-04 17:00 UTC
    expect(new Date(nextReplicaRun(s, Date.UTC(2026, 11, 4, 1, 0))).toISOString()).toBe("2026-12-04T17:00:00.000Z")
  })

  it("picks the next of several daily times and the next chosen weekday", () => {
    const d = parseReplicaSchedule({ kind: "daily", times: ["13:00", "01:00"], tz: "Asia/Seoul" })!
    expect(new Date(nextReplicaRun(d, Date.UTC(2026, 11, 4, 1, 0))).toISOString()).toBe("2026-12-04T04:00:00.000Z")
    // 2026-12-04 은 금요일 → 다음 월요일 03:00 KST
    const w = parseReplicaSchedule({ kind: "weekly", days: [1], time: "03:00", tz: "Asia/Seoul" })!
    expect(new Date(nextReplicaRun(w, Date.UTC(2026, 11, 4, 1, 0))).toISOString()).toBe("2026-12-06T18:00:00.000Z")
  })

  it("counts every N hours from the last sync", () => {
    const e = parseReplicaSchedule({ kind: "every", hours: 4 })!
    expect(nextReplicaRun(e, 1_000_000, 0)).toBe(4 * 3_600_000)
  })

  it("refuses a broken schedule and describes a good one", () => {
    expect(parseReplicaSchedule({ kind: "daily", times: ["25:00"], tz: "Asia/Seoul" })).toBeNull()
    expect(parseReplicaSchedule({ kind: "daily", times: ["02:00"], tz: "Mars/Base" })).toBeNull()
    expect(describeReplicaSchedule({ kind: "weekly", days: [1, 4], time: "01:30", tz: "Asia/Seoul" })).toBe("매주 월·목 01:30")
  })
})

import { isResumableReplica, isWaitingReplica } from "./replica-state"

describe("replica waiting for its first scheduled time", () => {
  it("is resumed after a restart even before any copy", () => {
    const c = { replica: true, replicaStartAt: "2026-12-05T17:00:00Z" }
    expect(isWaitingReplica(c)).toBe(true)
    expect(isResumableReplica(c)).toBe(true)
    expect(isWaitingReplica({ replica: true })).toBe(false)
  })
})
