import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))

import { auditOrderBy, combineConditions, textParam } from "./query"
import { levelOf } from "./storage"

describe("감사기록 검색 (국가용 7.2.2)", () => {
  it("조건 결합: 모든 조건 AND, 하나라도 OR, 하나뿐이면 그대로", () => {
    const a = { status: "failure" }, b = { ipAddress: { contains: "10." } }
    expect(combineConditions([], "all")).toBeNull()
    expect(combineConditions([a], "any")).toEqual(a)
    expect(combineConditions([a, b], "all")).toEqual({ AND: [a, b] })
    expect(combineConditions([a, b], "any")).toEqual({ OR: [a, b] })
    expect(combineConditions([a, b], undefined)).toEqual({ AND: [a, b] })
  })

  it("정렬: 허용한 열만, 나머지는 시각 내림차순", () => {
    expect(auditOrderBy(null, null)).toEqual([{ timestamp: "desc" }])
    expect(auditOrderBy("timestamp", "asc")).toEqual([{ timestamp: "asc" }])
    expect(auditOrderBy("user_email", "asc")).toEqual([{ userEmail: "asc" }, { timestamp: "desc" }])
    expect(auditOrderBy("ip_address", "x")).toEqual([{ ipAddress: "desc" }, { timestamp: "desc" }])
    expect(auditOrderBy("details", "asc")).toEqual([{ timestamp: "asc" }])
    expect(auditOrderBy("__proto__", "asc")).toEqual([{ timestamp: "asc" }])
  })

  it("글자 조건: 빈 값·너무 긴 값은 무시", () => {
    expect(textParam("  admin ")).toBe("admin")
    expect(textParam("")).toBeUndefined()
    expect(textParam(null)).toBeUndefined()
    expect(textParam("x".repeat(201))).toBeUndefined()
  })
})

describe("저장 공간 단계 (국가용 7.4.1)", () => {
  it("80% 경고, 90% 심각", () => {
    expect(levelOf(79.9)).toBe("ok")
    expect(levelOf(80)).toBe("warn")
    expect(levelOf(89.9)).toBe("warn")
    expect(levelOf(90)).toBe("crit")
  })
})
