// MOAVI: 이메일이 없는 SSO 계정 — 계속 거절하되 까닭을 로그인 화면과 감사 로그에 남긴다
import { readFileSync } from "fs"
import { join } from "path"

import { beforeEach, describe, expect, it, vi } from "vitest"

const { auditMock, getOidcConfig } = vi.hoisted(() => ({ auditMock: vi.fn(), getOidcConfig: vi.fn() }))

vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    user: { findFirst: vi.fn(), findUnique: vi.fn(), update: vi.fn(), create: vi.fn() },
    tenant: { findUnique: vi.fn().mockResolvedValue({ enabled: true }) },
  },
}))
vi.mock("@/lib/audit", () => ({ audit: auditMock }))
vi.mock("@/lib/auth/oidc", async () => ({
  ...(await vi.importActual<typeof import("./oidc")>("./oidc")),
  getOidcConfig,
}))

import { prisma } from "@/lib/db/prisma"

import { authOptions } from "./config"
import { signInWithTenantConnection } from "./tenantOidcSignIn"

const config = { enabled: true, claimEmail: "email", claimName: "name", claimGroups: "groups", autoProvision: true }

describe("SSO identity without an e-mail address", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getOidcConfig.mockResolvedValue(config)
  })

  const refusedAs = (login: string, connection: string) =>
    expect(auditMock).toHaveBeenCalledWith(expect.objectContaining({
      action: "login_failed",
      userEmail: login,
      status: "failure",
      details: { reason: "no_email", provider: "oidc", connection },
    }))

  it("is refused with its own code on the provider connection, and no account is read or created", async () => {
    const res = await (authOptions.callbacks as any).signIn({
      user: { id: "s" }, account: { provider: "oidc" }, profile: { sub: "s", preferred_username: "admin" },
    })

    expect(res).toBe("/login?error=OidcEmailMissing")
    refusedAs("admin", "default")
    expect(prisma.user.findFirst).not.toHaveBeenCalled()
    expect(prisma.user.create).not.toHaveBeenCalled()
  })

  it("is refused the same way on a tenant connection", async () => {
    vi.mocked(prisma.tenant.findUnique).mockResolvedValue({ enabled: true } as any)
    const res = await signInWithTenantConnection({ user: {} as any, profile: { sub: "s-1" }, config: { ...config, tenantId: "t1" } as any })

    expect(res).toBe("/login?error=OidcEmailMissing")
    refusedAs("s-1", "t1")
    expect(prisma.user.create).not.toHaveBeenCalled()
  })

  it.each(["ko", "en", "de", "fr", "es", "zh-CN"])("has both login messages in %s", lang => {
    const { auth } = JSON.parse(readFileSync(join(process.cwd(), `src/messages/${lang}.json`), "utf8"))

    expect(auth.oidcEmailMissing).toBeTruthy()
    expect(auth.accessDenied).toBeTruthy()
  })
})
