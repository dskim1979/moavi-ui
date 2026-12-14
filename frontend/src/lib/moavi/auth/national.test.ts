import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/compliance/policies", () => ({ getSecurityPolicies: vi.fn() }))
vi.mock("@/lib/auth/password", () => ({ verifyPassword: vi.fn() }))
vi.mock("@/lib/net/clientIp", () => ({ getTrustedProxies: vi.fn(async () => 1), resolveClientIp: vi.fn() }))

import { checkPasswordComposition, normalizeIp, passwordProblemText, validateAccessIps } from "./national"

const codes = (pw: string, ids: string[] = [], policy: any = null) => checkPasswordComposition(pw, ids, policy).map((p) => p.code)

describe("국가용 비밀번호 조합", () => {
  it("9자·3종류를 만족하면 통과", () => {
    expect(codes("Moavi#2026x")).toEqual([])
    expect(codes("blue!Tiger7")).toEqual([])
  })

  it("보안 정책이 더 낮아도 9자 바닥값", () => {
    expect(codes("Ab#9zXq1", [], { password_min_length: 6 })).toContain("min_length")
  })

  it("보안 정책이 더 길면 그 길이", () => {
    const p = checkPasswordComposition("Moavi#2026x", [], { password_min_length: 12 } as any)
    expect(p).toEqual([{ code: "min_length", min: 12 }])
  })

  it("종류가 2개뿐이면 거절", () => {
    expect(codes("moavimoavi2026")).toContain("classes")
  })

  it("정책이 요구하는 종류가 없으면 거절", () => {
    expect(codes("moavi#2026x", [], { password_require_uppercase: true })).toContain("require_uppercase")
  })

  it("아이디(이메일 앞부분)가 들어 있으면 거절", () => {
    expect(codes("Kimds#2026x", ["kimds@example.go.kr"])).toContain("same_as_id")
  })

  it("같은 문자 3번 연속이면 거절", () => {
    expect(codes("Moavi#aaa26x")).toContain("repeated")
  })

  it("숫자·알파벳·키보드 순서 4자 이상이면 거절 (역순 포함)", () => {
    expect(codes("Xy#1234zzQ")).toContain("sequence")
    expect(codes("Tq!abcdMz9")).toContain("sequence")
    expect(codes("Qwer#9Lm2k")).toContain("sequence")
    expect(codes("Mz!4321kLp")).toContain("sequence")
  })

  it("문구는 한국어·영어", () => {
    expect(passwordProblemText([{ code: "min_length", min: 9 }])).toContain("9자 이상")
    expect(passwordProblemText([{ code: "reused" }], true)).toContain("last 3 passwords")
  })
})

describe("접속 허용 IP", () => {
  it("단일 IP 만 받음", () => {
    expect(validateAccessIps([{ ip: "10.0.0.10", note: "" }, { ip: "fd00::1", note: "" }])).toBeNull()
    expect(validateAccessIps([{ ip: "10.0.0.0/24", note: "" }])).toContain("IP 주소 하나만")
    expect(validateAccessIps([{ ip: "10.0.0.*", note: "" }])).not.toBeNull()
  })

  it("최대 개수", () => {
    const many = Array.from({ length: 21 }, (_, i) => ({ ip: `10.0.0.${i + 1}`, note: "" }))
    expect(validateAccessIps(many)).toContain("최대 20개")
  })

  it("IPv4 매핑 IPv6 는 IPv4 로 맞춤", () => {
    expect(normalizeIp("::ffff:192.168.0.151")).toBe("192.168.0.151")
    expect(normalizeIp("FD00::1")).toBe("fd00::1")
    expect(normalizeIp("nope")).toBeNull()
  })
})
