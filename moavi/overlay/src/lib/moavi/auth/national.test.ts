import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))
vi.mock("@/lib/compliance/policies", () => ({ getSecurityPolicies: vi.fn() }))
vi.mock("@/lib/auth/password", () => ({ verifyPassword: vi.fn() }))
vi.mock("@/lib/net/clientIp", () => ({ getTrustedProxies: vi.fn(async () => 1), resolveClientIp: vi.fn() }))

import { checkPasswordComposition, clampNationalPolicy, nationalPolicyError, normalizeIp, passwordProblemText, policyChanges, validateAccessIps } from "./national"

const codes = (pw: string, ids: string[] = [], policy: any = null) => checkPasswordComposition(pw, ids, policy).map((p) => p.code)

describe("국가용 비밀번호 조합", () => {
  it("9자·4종류를 만족하면 통과", () => {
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

  it("4종류 중 하나라도 빠지면 거절", () => {
    expect(codes("moavimoavi2026")).toContain("classes")
    expect(codes("Moavimoavi2026")).toContain("classes")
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

  it("모든 주소를 뜻하는 값은 거절", () => {
    expect(validateAccessIps([{ ip: "0.0.0.0", note: "" }])).not.toBeNull()
    expect(validateAccessIps([{ ip: "::", note: "" }])).not.toBeNull()
    expect(validateAccessIps([{ ip: "255.255.255.255", note: "" }])).not.toBeNull()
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

describe("보안 정책 범위 (국가용 2.1.1)", () => {
  it("범위 안이면 통과, 없는 항목은 보지 않음", () => {
    expect(nationalPolicyError({ session_timeout_minutes: 10, login_max_failed_attempts: 5, password_min_length: 9 })).toBeNull()
    expect(nationalPolicyError({ audit_retention_days: 45 })).toBeNull()
  })

  it("0·범위 밖·소수·문자열·조합 끄기는 거절", () => {
    expect(nationalPolicyError({ session_timeout_minutes: 0 })).toContain("1~10")
    expect(nationalPolicyError({ login_max_failed_attempts: 6 })).not.toBeNull()
    expect(nationalPolicyError({ login_lockout_duration_minutes: 4 })).not.toBeNull()
    expect(nationalPolicyError({ password_min_length: 8 })).not.toBeNull()
    expect(nationalPolicyError({ session_max_concurrent: 1.5 })).not.toBeNull()
    expect(nationalPolicyError({ session_timeout_minutes: "5" })).not.toBeNull()
    expect(nationalPolicyError({ password_require_special: false })).toContain("끌 수 없음")
    expect(nationalPolicyError({ session_timeout_minutes: 0 }, true)).toContain("1–10")
  })

  it("기존 값 이전: 0 은 기본값, 너무 크면 최댓값, 범위 안은 그대로", () => {
    const out = clampNationalPolicy({
      password_min_length: 12, password_require_uppercase: true, password_require_lowercase: true,
      password_require_numbers: false, password_require_special: true,
      session_timeout_minutes: 0, session_max_concurrent: 0, login_max_failed_attempts: 10, login_lockout_duration_minutes: 30,
    })
    expect(out).toEqual({ password_require_numbers: true, session_timeout_minutes: 10, session_max_concurrent: 1, login_max_failed_attempts: 5 })
  })

  it("감사에는 바뀐 항목의 전·후 값만", () => {
    expect(policyChanges({ session_timeout_minutes: 10, login_max_failed_attempts: 5 }, { session_timeout_minutes: 5, login_max_failed_attempts: 5, updated_at: "x" }))
      .toEqual({ session_timeout_minutes: { before: 10, after: 5 } })
  })
})

describe("로그인 IP 읽기", () => {
  it("Headers 를 바로 받아도, req.headers(객체·Headers)로 받아도 같은 IP", async () => {
    const { clientIpOf } = await import("./national")
    const { resolveClientIp } = await import("@/lib/net/clientIp") as any
    resolveClientIp.mockImplementation((xff: string) => xff.split(",").pop()!.trim())
    const h = new Headers({ "x-forwarded-for": "1.2.3.4, 192.168.0.20" })
    expect(await clientIpOf(h)).toBe("192.168.0.20")
    expect(await clientIpOf({ headers: h })).toBe("192.168.0.20")
    expect(await clientIpOf({ headers: { "x-forwarded-for": "192.168.0.20" } })).toBe("192.168.0.20")
    expect(await clientIpOf(new Headers({ "x-moavi-peer": "::ffff:10.0.0.5" }))).toBe("10.0.0.5")
  })
})
