// MOAVI: 설정 > 알림 에 SMTP 서버가 없을 때(smtp: null) 메일 보내기가 null 오류 대신 안내를 던지는지
import { describe, expect, it } from "vitest"

import { sendMail } from "./smtp"

describe("sendMail without SMTP settings", () => {
  it.each([null, undefined])("rejects %s with the settings hint instead of a null error", async c => {
    const err: any = await sendMail(c, ["ops@example.com"], "s", "<p>h</p>", "t").catch(e => e)

    expect(err).toBeTruthy()
    expect(String(err.message ?? "")).not.toMatch(/Cannot read properties/)
    expect(err.ko).toMatch(/SMTP 서버가 설정되지 않았습니다/)
    expect(err.en).toMatch(/No SMTP server/)
  })
})
