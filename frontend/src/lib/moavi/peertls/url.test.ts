// 국가용 ③ — 웹훅·AI·연결 주소는 https 만 (같은 서버 안 http 만 AI 예외)
import { describe, expect, it } from "vitest"

import { plaintextUrlInObject, plaintextUrlRefusal } from "./url"

describe("plaintextUrlRefusal", () => {
  it("https 는 통과, http 는 거절", () => {
    expect(plaintextUrlRefusal("https://hooks.example/x")).toBeNull()
    expect(plaintextUrlRefusal("http://hooks.example/x")).toMatch(/https/)
  })
  it("AI 는 같은 서버 안(127.0.0.1·localhost·::1) http 만 허용", () => {
    for (const u of ["http://127.0.0.1:11434", "http://localhost:11434", "http://[::1]:11434"]) expect(plaintextUrlRefusal(u, { allowLoopback: true })).toBeNull()
    expect(plaintextUrlRefusal("http://10.0.0.5:11434", { allowLoopback: true })).toMatch(/https/)
    expect(plaintextUrlRefusal("http://127.0.0.1:11434")).toMatch(/https/)
  })
  it("주소가 아니거나 비면 이 검사는 넘어감", () => {
    expect(plaintextUrlRefusal("")).toBeNull()
    expect(plaintextUrlRefusal(undefined)).toBeNull()
  })
})

describe("plaintextUrlInObject", () => {
  it("알림 채널 설정 안 어디든 http 주소 칸이 있으면 거절", () => {
    expect(plaintextUrlInObject({ type: "webhook", config: { url: "http://x/y" } })).toMatch(/https/)
    expect(plaintextUrlInObject({ type: "slack", webhook_url: "http://hooks/1" })).toMatch(/https/)
    expect(plaintextUrlInObject({ type: "webhook", config: { url: "https://x/y", headers: { a: "http://not-a-url-field" } } })).toBeNull()
    expect(plaintextUrlInObject({ type: "email", name: "메일" })).toBeNull()
  })
})
