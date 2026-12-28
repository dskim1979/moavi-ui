import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db/prisma", () => ({ prisma: {} }))

function fakeDb(rows: number, done = false) {
  const sql: string[] = []
  return {
    sql,
    $executeRawUnsafe: vi.fn(async (q: string) => { sql.push(q); return 1 }),
    $queryRawUnsafe: vi.fn(async (q: string) => q.includes("moavi_once") ? (done ? [{}] : []) : Array.from({ length: rows }, () => ({}))),
  }
}

describe("ensureLockoutDefault", () => {
  it("turns the lockout on once for an install that had it off", async () => {
    vi.resetModules()
    const { ensureLockoutDefault } = await import("./lockoutDefault")
    const db = fakeDb(1)
    await ensureLockoutDefault(db)
    expect(db.sql.some(q => q.includes("SET login_max_failed_attempts = $1 WHERE login_max_failed_attempts = 0"))).toBe(true)
    expect(db.sql.some(q => q.startsWith("INSERT INTO moavi_once"))).toBe(true)
  })

  it("leaves a lockout the admin turned off afterwards alone", async () => {
    vi.resetModules()
    const { ensureLockoutDefault } = await import("./lockoutDefault")
    const db = fakeDb(1, true)
    await ensureLockoutDefault(db)
    expect(db.sql.some(q => q.startsWith("UPDATE"))).toBe(false)
  })

  it("tries again later when the policy row does not exist yet", async () => {
    vi.resetModules()
    const { ensureLockoutDefault } = await import("./lockoutDefault")
    const db = fakeDb(0)
    await ensureLockoutDefault(db)
    expect(db.sql.some(q => q.startsWith("UPDATE"))).toBe(false)
    const later = fakeDb(1)
    await ensureLockoutDefault(later)
    expect(later.sql.some(q => q.startsWith("UPDATE security_policies SET login_max_failed_attempts"))).toBe(true)
  })
})
