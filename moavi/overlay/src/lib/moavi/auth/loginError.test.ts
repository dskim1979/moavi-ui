import { describe, expect, it } from "vitest"

import { loginErrorKey } from "./loginError"
import { IP_DENIED_MESSAGE } from "./national"

describe("로그인 오류 문구 (국가용 1.5.2)", () => {
  it("정해 둔 코드와 접속 허용 IP 만 따로, 나머지는 모두 같은 문구", () => {
    expect(loginErrorKey("OidcEmailMissing")).toBe("auth.oidcEmailMissing")
    expect(loginErrorKey("AccessDenied")).toBe("auth.accessDenied")
    expect(loginErrorKey(IP_DENIED_MESSAGE)).toBe("auth.ipNotAllowed")
    for (const s of ["Tenant disabled", "Account has no tenant, contact your administrator", "Invalid credentials", "Invalid LDAP credentials", "관리자에게 비밀번호를 알려 주세요", "constructor", "", null]) {
      expect(loginErrorKey(s)).toBe("auth.signInFailed")
    }
  })
})
