import { describe, expect, it } from "vitest"

import { loginErrorKey } from "./loginError"
import { IP_DENIED_MESSAGE } from "./national"

describe("로그인 오류 문구 (국가용 1.5.2)", () => {
  it("접속 허용 IP 만 따로, SSO 거절 4가지를 비롯해 나머지는 모두 같은 문구", () => {
    expect(loginErrorKey(IP_DENIED_MESSAGE)).toBe("auth.ipNotAllowed")
    for (const s of ["OidcLinkRefused", "OidcGroupRequired", "OidcEmailMissing", "AccessDenied", "Tenant disabled", "Account has no tenant, contact your administrator", "Invalid credentials", "Invalid LDAP credentials", "관리자에게 비밀번호를 알려 주세요", "constructor", "", null]) {
      expect(loginErrorKey(s)).toBe("auth.signInFailed")
    }
  })
})
