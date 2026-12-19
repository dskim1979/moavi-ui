// MOAVI: 복제 예약 — 시간대·요일·N시간마다
import { describe, expect, it } from "vitest"

import { describeReplicaSchedule, nextReplicaRun, parseReplicaSchedule, replicaResumeWaitMs } from "./replica-schedule"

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

  it("runs every N hours on the clock (00·04·08… Seoul), not N hours after the last sync", () => {
    const e = parseReplicaSchedule({ kind: "every", hours: 4, tz: "Asia/Seoul" })!
    // 10:49 KST (01:49 UTC) → 12:00 KST (03:00 UTC), whatever the last sync
    expect(new Date(nextReplicaRun(e, Date.UTC(2026, 11, 19, 1, 49), Date.UTC(2026, 11, 19, 1, 49))).toISOString()).toBe("2026-12-19T03:00:00.000Z")
    // 22:30 KST → next day 00:00 KST
    expect(new Date(nextReplicaRun(e, Date.UTC(2026, 11, 19, 13, 30))).toISOString()).toBe("2026-12-19T15:00:00.000Z")
    // an old job without a time zone counts in Seoul time
    expect(nextReplicaRun(parseReplicaSchedule({ kind: "every", hours: 4 })!, Date.UTC(2026, 11, 19, 1, 49))).toBe(Date.UTC(2026, 11, 19, 3, 0))
  })

  it("after a restart waits for the next slot, or catches up once when a slot was missed", () => {
    const e = parseReplicaSchedule({ kind: "every", hours: 4, tz: "Asia/Seoul" })!
    const last = Date.UTC(2026, 11, 18, 22, 0)     // 07:00 KST
    // restart at 09:43 KST: 08:00 slot missed → run now
    expect(replicaResumeWaitMs(e, last, Date.UTC(2026, 11, 19, 0, 43))).toBe(0)
    // last at 08:00 KST, restart at 10:26 KST → wait until 12:00 KST
    expect(replicaResumeWaitMs(e, Date.UTC(2026, 11, 18, 23, 0), Date.UTC(2026, 11, 19, 1, 26))).toBe(Date.UTC(2026, 11, 19, 3, 0) - Date.UTC(2026, 11, 19, 1, 26))
    // no sync yet → at once
    expect(replicaResumeWaitMs(e, null, Date.UTC(2026, 11, 19, 1, 26))).toBe(0)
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
