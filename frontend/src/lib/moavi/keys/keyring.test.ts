import { execFileSync } from "node:child_process"
import { createHash, randomBytes } from "node:crypto"
import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import {
  activeDataKey,
  dataKeysForDecrypt,
  keyringStatus,
  legacyDataKeyForMigration,
  moaviSecret,
  previousDataKeys,
  moaviSecretOptional,
  retireLegacyDataKey,
  sealValue,
  unsealValue,
  wipe,
} from "./keyring"
import { CT_RE_SRC, dekFingerprint, rewrapText, seal, tryOpen } from "./reencrypt"

const NAMES = ["APP_SECRET", "NEXTAUTH_SECRET", "ORCHESTRATOR_API_KEY", "MOAVI_DEK_SEALED", "MOAVI_KEK_SOURCE",
  "APP_SECRET_SEALED", "NEXTAUTH_SECRET_SEALED", "ORCHESTRATOR_API_KEY_SEALED"]
let saved: Record<string, string | undefined>
let dir: string
let kek: Buffer

function kekFile(k: Buffer, name = "kek") {
  const f = join(dir, name)

  writeFileSync(f, k.toString("hex") + "\n")

  return f
}

beforeEach(() => {
  saved = Object.fromEntries(NAMES.map(n => [n, process.env[n]]))
  NAMES.forEach(n => delete process.env[n])
  delete (globalThis as any).__moaviKeyring
  retireLegacyDataKey(false)
  dir = mkdtempSync(join(tmpdir(), "moavi-kek-"))
  kek = randomBytes(32)
  process.env.MOAVI_KEK_SOURCE = `file:${kekFile(kek)}`
})

afterEach(() => {
  NAMES.forEach(n => (saved[n] === undefined ? delete process.env[n] : (process.env[n] = saved[n])))
  delete (globalThis as any).__moaviKeyring
  retireLegacyDataKey(false)
})

describe("봉인 (KEK)", () => {
  it("봉인한 값을 같은 이름으로만 풀 수 있음 (AAD)", () => {
    const s = sealValue("비밀", kek, "APP_SECRET")

    expect(s.startsWith("mk1.")).toBe(true)
    expect(unsealValue(s, kek, "APP_SECRET").toString()).toBe("비밀")
    expect(() => unsealValue(s, kek, "NEXTAUTH_SECRET")).toThrow(/풀리지 않습니다/)
    expect(() => unsealValue(s, randomBytes(32), "APP_SECRET")).toThrow(/풀리지 않습니다/)
  })

  it("잘린 GCM 태그는 거부", () => {
    const [iv, tag, data] = sealValue("비밀", kek, "APP_SECRET").slice(4).split(".")
    const short = "mk1." + [iv, Buffer.from(tag, "base64").subarray(0, 4).toString("base64"), data].join(".")

    expect(() => unsealValue(short, kek, "APP_SECRET")).toThrow(/봉인 형식이 아닙니다/)
  })

  it("wipe 는 버퍼 내용을 바꿈", () => {
    const b = Buffer.alloc(32, 7)

    wipe(b)
    expect(b.equals(Buffer.alloc(32, 7))).toBe(false)
  })
})

describe("봉인 설치", () => {
  it("봉인 값을 풀어 쓰고, 데이터 키는 DEK", () => {
    const dek = randomBytes(32)

    process.env.APP_SECRET_SEALED = sealValue("app-root", kek, "APP_SECRET")
    process.env.NEXTAUTH_SECRET_SEALED = sealValue("nextauth", kek, "NEXTAUTH_SECRET")
    process.env.MOAVI_DEK_SEALED = sealValue(dek, kek, "MOAVI_DEK_SEALED")

    expect(moaviSecret("APP_SECRET")).toBe("app-root")
    expect(moaviSecret("NEXTAUTH_SECRET")).toBe("nextauth")
    expect(moaviSecretOptional("ORCHESTRATOR_API_KEY")).toBe("")
    expect(() => moaviSecret("ORCHESTRATOR_API_KEY")).toThrow(/ORCHESTRATOR_API_KEY/)
    expect(activeDataKey().equals(dek)).toBe(true)
    expect(keyringStatus()).toMatchObject({ sealed: true, dataKeys: 1, legacyDataKey: true, kekSource: "file" })
  })

  it("예전 키로 잠긴 값도 풀리다가, 은퇴시키면 풀리지 않음", () => {
    process.env.APP_SECRET = "old-root"
    const legacyCt = encryptSecret("pve-token")

    process.env.APP_SECRET_SEALED = sealValue("old-root", kek, "APP_SECRET")
    process.env.MOAVI_DEK_SEALED = sealValue(randomBytes(32), kek, "MOAVI_DEK_SEALED")
    delete process.env.APP_SECRET

    expect(legacyDataKeyForMigration()?.equals(createHash("sha256").update("old-root").digest())).toBe(true)
    expect(decryptSecret(legacyCt)).toBe("pve-token")
    const fresh = encryptSecret("new-value")

    expect(tryOpen(fresh, legacyDataKeyForMigration()!)).toBeNull()
    retireLegacyDataKey(true)
    expect(dataKeysForDecrypt()).toHaveLength(1)
    expect(() => decryptSecret(legacyCt)).toThrow()
    expect(decryptSecret(fresh)).toBe("new-value")
  })

  it("교체 중: 두 번째 DEK 로 잠긴 값도 풀고, 새로 잠글 때는 첫 번째", () => {
    const d1 = randomBytes(32)
    const d2 = randomBytes(32)

    process.env.MOAVI_DEK_SEALED = sealValue(d2, kek, "MOAVI_DEK_SEALED")
    const old = encryptSecret("x")

    process.env.MOAVI_DEK_SEALED = [sealValue(d1, kek, "MOAVI_DEK_SEALED"), sealValue(d2, kek, "MOAVI_DEK_SEALED")].join(",")
    expect(decryptSecret(old)).toBe("x")
    expect(activeDataKey().equals(d1)).toBe(true)
  })

  it("DEK 교체 중: 옮겨야 할 키는 교체 전 DEK 와 예전 키", () => {
    const d1 = randomBytes(32)
    const d2 = randomBytes(32)

    process.env.APP_SECRET_SEALED = sealValue("root", kek, "APP_SECRET")
    process.env.MOAVI_DEK_SEALED = [sealValue(d1, kek, "MOAVI_DEK_SEALED"), sealValue(d2, kek, "MOAVI_DEK_SEALED")].join(",")
    const prev = previousDataKeys()

    expect(prev).toHaveLength(2)
    expect(prev[0].equals(d2)).toBe(true)
    expect(prev[1].equals(createHash("sha256").update("root").digest())).toBe(true)
    const ct = seal("v", d2)
    const { out, n } = rewrapText(ct, prev, d1, true)

    expect(n).toBe(1)
    expect(tryOpen(out, d1)).toBe("v")
  })

  it("KEK 파일이 다르면 기동 실패 (값을 추측해 쓰지 않음)", () => {
    process.env.APP_SECRET_SEALED = sealValue("a", kek, "APP_SECRET")
    process.env.MOAVI_KEK_SOURCE = `file:${kekFile(randomBytes(32), "other")}`
    expect(() => moaviSecret("APP_SECRET")).toThrow(/KEK/)
  })

  it("KEK 파일이 없거나 방식이 다르면 오류", () => {
    process.env.APP_SECRET_SEALED = sealValue("a", kek, "APP_SECRET")
    process.env.MOAVI_KEK_SOURCE = `file:${join(dir, "none")}`
    expect(() => moaviSecret("APP_SECRET")).toThrow(/읽지 못했습니다/)
    process.env.MOAVI_KEK_SOURCE = "kms:alias/moavi"
    expect(() => moaviSecret("APP_SECRET")).toThrow(/방식을 알 수 없습니다/)
  })
})

describe("예전 설치 (평문 APP_SECRET)", () => {
  it("데이터 키는 예전처럼 SHA-256(APP_SECRET) — 기존 값이 그대로 풀림", () => {
    process.env.APP_SECRET = "legacy-only"
    expect(activeDataKey().equals(createHash("sha256").update("legacy-only").digest())).toBe(true)
    expect(legacyDataKeyForMigration()).toBeNull()
    expect(keyringStatus().sealed).toBe(false)
  })

  it("비밀값이 없으면 오류 (하드코딩 대체값 없음)", () => {
    expect(() => moaviSecret("NEXTAUTH_SECRET")).toThrow()
    expect(() => activeDataKey()).toThrow()
  })
})

describe("설치 스크립트의 봉인 도구와 같은 형식", () => {
  const tool = join(process.cwd(), "scripts/moavi-keytool.mjs")

  it("seal·new-dek·check·reseal", () => {
    const env = { ...process.env }
    const sealed = execFileSync("node", [tool, "seal", "APP_SECRET"], { input: "root-value\n", env }).toString().trim()

    expect(unsealValue(sealed, kek, "APP_SECRET").toString()).toBe("root-value")
    const dek = execFileSync("node", [tool, "new-dek"], { env }).toString().trim()

    expect(unsealValue(dek, kek, "MOAVI_DEK_SEALED")).toHaveLength(32)
    expect(execFileSync("node", [tool, "check"], { env: { ...env, APP_SECRET_SEALED: sealed, MOAVI_DEK_SEALED: dek } }).toString()).toBe("ok 2\n")
    const fp = execFileSync("node", [tool, "dek-fingerprint"], { env: { ...env, MOAVI_DEK_SEALED: dek } }).toString().trim()

    expect(fp).toBe(dekFingerprint(unsealValue(dek, kek, "MOAVI_DEK_SEALED")))

    // KEK 교체: 옛 KEK 로 풀어 새 KEK 로
    const oldFile = kekFile(kek, "old")
    const kek2 = randomBytes(32)
    const env2 = { ...env, MOAVI_KEK_SOURCE: `file:${kekFile(kek2, "new")}` }
    const out = execFileSync("node", [tool, "reseal", oldFile], { input: `APP_SECRET_SEALED=${sealed}\nMOAVI_DEK_SEALED=${dek}\nOTHER=1\n`, env: env2 }).toString()
    const lines = Object.fromEntries(out.trim().split("\n").map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]))

    expect(Object.keys(lines)).toEqual(["APP_SECRET_SEALED", "MOAVI_DEK_SEALED"])
    expect(unsealValue(lines.APP_SECRET_SEALED, kek2, "APP_SECRET").toString()).toBe("root-value")
    expect(unsealValue(lines.MOAVI_DEK_SEALED, kek2, "MOAVI_DEK_SEALED").equals(unsealValue(dek, kek, "MOAVI_DEK_SEALED"))).toBe(true)
  })

  it("빈 값은 봉인하지 않음", () => {
    expect(() => execFileSync("node", [tool, "seal", "APP_SECRET"], { input: "\n", env: process.env, stdio: "pipe" })).toThrow()
  })
})

describe("다시 암호화 (rewrapText)", () => {
  const oldKey = randomBytes(32)
  const newKey = randomBytes(32)

  it("열 전체가 예전 암호문이면 새 키로", () => {
    const ct = seal("secret", oldKey)

    expect(new RegExp(`^${CT_RE_SRC}$`).test(ct)).toBe(true)
    const { out, n } = rewrapText(ct, oldKey, newKey, true)

    expect(n).toBe(1)
    expect(tryOpen(out, newKey)).toBe("secret")
    expect(tryOpen(out, oldKey)).toBeNull()
  })

  it("다른 키의 암호문·모양만 비슷한 문자열은 그대로", () => {
    const other = seal("x", randomBytes(32))

    expect(rewrapText(other, oldKey, newKey, true)).toEqual({ out: other, n: 0 })
    const fake = `${"A".repeat(16)}.${"B".repeat(22)}==.QUJD`

    expect(rewrapText(fake, oldKey, newKey, true)).toEqual({ out: fake, n: 0 })
    expect(rewrapText("plain text", oldKey, newKey, false)).toEqual({ out: "plain text", n: 0 })
  })

  it("JSON 안의 값(enc: 접두어 포함)도 찾아 바꾸고 나머지는 그대로", () => {
    const a = seal("one", oldKey)
    const b = seal("two", oldKey)
    const keep = seal("three", randomBytes(32))
    const json = JSON.stringify({ smtp: { password: `enc:${a}` }, list: [b, keep], name: "MOAVI" })
    const { out, n } = rewrapText(json, oldKey, newKey, false)
    const o = JSON.parse(out)

    expect(n).toBe(2)
    expect(tryOpen(o.smtp.password.slice(4), newKey)).toBe("one")
    expect(tryOpen(o.list[0], newKey)).toBe("two")
    expect(o.list[1]).toBe(keep)
    expect(o.name).toBe("MOAVI")
  })
})
