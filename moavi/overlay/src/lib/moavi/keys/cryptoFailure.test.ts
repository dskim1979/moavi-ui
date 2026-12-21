// 암호 연산·키 생성 실패 → 감사 기록 (국가용 7.1.1)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const audit = vi.hoisted(() => vi.fn(async (_e: any) => "id"))
vi.mock("@/lib/audit", () => ({ audit }))

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { startCryptoFailureAudit } from "./cryptoAudit"
import { noteCryptoFailure, setCryptoFailureSink, type CryptoFailure } from "./cryptoFailure"

const NAMES = ["APP_SECRET", "MOAVI_DEK_SEALED", "MOAVI_KEK_SOURCE"]
let saved: Record<string, string | undefined>

beforeEach(() => {
  saved = Object.fromEntries(NAMES.map(n => [n, process.env[n]]))
  NAMES.forEach(n => delete process.env[n])
  delete (globalThis as any).__moaviKeyring
  delete (globalThis as any).__moaviCryptoFailures
  audit.mockClear()
})
afterEach(() => {
  NAMES.forEach(n => (saved[n] === undefined ? delete process.env[n] : (process.env[n] = saved[n])))
  delete (globalThis as any).__moaviKeyring
  delete (globalThis as any).__moaviCryptoFailures
})

describe("암호 실패 감사기록", () => {
  it("맞는 키가 없으면 여러 번이어도 한 번만 기록, 원래 오류는 그대로, 값은 넣지 않음", () => {
    process.env.APP_SECRET = "one"
    const sealed = encryptSecret("top-secret")
    process.env.APP_SECRET = "two"
    startCryptoFailureAudit()
    for (let i = 0; i < 3; i++) expect(() => decryptSecret(sealed)).toThrow()
    expect(audit).toHaveBeenCalledTimes(1)
    expect(audit.mock.calls[0][0]).toMatchObject({ action: "crypto_failure", status: "failure", resourceId: "decrypt", userEmail: "system:crypto" })
    expect(JSON.stringify(audit.mock.calls)).not.toContain("top-secret")
  })

  it("저장 형식이 아닌 값은 암호 실패가 아님", () => {
    process.env.APP_SECRET = "one"
    startCryptoFailureAudit()
    expect(() => decryptSecret("plain")).toThrow("Invalid secret payload")
    expect(audit).not.toHaveBeenCalled()
  })

  it("KEK 를 못 읽으면 기록 — 시작 훅 전에 생긴 것도 나중에 넘김", () => {
    process.env.MOAVI_KEK_SOURCE = "file:/nonexistent/kek"
    process.env.MOAVI_DEK_SEALED = "mk1.a.b.c"
    expect(() => encryptSecret("x")).toThrow(/KEK/)
    startCryptoFailureAudit()
    expect(audit.mock.calls.map(c => c[0].resourceId)).toEqual(["key_load", "encrypt"])
  })

  it("10분 안의 되풀이는 다음 기록에 횟수로", () => {
    const got: CryptoFailure[] = []

    setCryptoFailureSink(f => got.push(f))
    noteCryptoFailure("tls_private_key", new Error("x"), "key_generation_failure", 1000)
    noteCryptoFailure("tls_private_key", new Error("x"), "key_generation_failure", 2000)
    noteCryptoFailure("tls_private_key", new Error("x"), "key_generation_failure", 1000 + 10 * 60_000)
    expect(got.map(f => f.repeated)).toEqual([0, 1])
  })
})
