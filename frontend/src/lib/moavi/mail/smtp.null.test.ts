// MOAVI: 화면 서버의 알림 메일은 엔진(POST /notifications/mail)이 보냄 — 화면 서버는 SMTP 비밀번호를 쓰지 않음
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const calls = vi.hoisted(() => ({ list: [] as any[], settings: {} as any }))

vi.mock("@/lib/orchestrator", () => ({
  orchestratorFetch: vi.fn(async (path: string, opts: any = {}) => {
    calls.list.push({ path, ...opts })
    if (path === "/notifications/settings") return calls.settings
    if (path === "/notifications/mail") return { sent: 2 }
    throw new Error("unexpected " + path)
  }),
}))

import { readMailSettings, sendMoaviMail } from "./smtp"

describe("MOAVI alert mail goes through the engine", () => {
  const prev = process.env.ORCHESTRATOR_URL
  beforeEach(() => { process.env.ORCHESTRATOR_URL = "http://engine"; calls.list = [] })
  afterEach(() => { process.env.ORCHESTRATOR_URL = prev })

  it("posts subject, html and text only (no recipients, no password)", async () => {
    expect(await sendMoaviMail("[MOAVI] s", "<p>h</p>", "t")).toBe(2)
    expect(calls.list).toEqual([expect.objectContaining({ path: "/notifications/mail", method: "POST", body: { subject: "[MOAVI] s", html: "<p>h</p>", text: "t" } })])
  })

  it("reads the mail status without the masked password", async () => {
    calls.settings = { email: { enabled: true, smtp_host: "mail", smtp_user: "u", smtp_password: "********", default_recipients: ["a@b.kr, c@d.kr"] } }
    const m = await readMailSettings()
    expect(m).toMatchObject({ available: true, enabled: true, recipients: ["a@b.kr", "c@d.kr"] })
    expect(m.smtp?.password).toBe("")
    expect(m.smtp?.fromName).toBe("MOAVI")
  })

  it("explains when the engine is not configured", async () => {
    delete process.env.ORCHESTRATOR_URL
    const err: any = await sendMoaviMail("s", "h", "t").catch(e => e)
    expect(err.ko).toMatch(/알림 설정\(엔진\)/)
    expect((await readMailSettings()).available).toBe(false)
  })
})
