// MOAVI 키 관리 — 예전 데이터 키(SHA-256(APP_SECRET))로 잠긴 DB 의 비밀값을 DEK 로 다시 암호화 (국가용 3.2.1·8.3.1)
//
//  어느 열에 비밀값이 있는지 목록을 두지 않고 DB 전체(현재 스키마의 text·varchar·json·jsonb 열)에서
//  'IV(16자).태그(22자==).암호문' 모양을 찾아 예전 키로 풀어 봄 — GCM 인증 태그가 맞아야만 우리 값이므로
//  다른 문자열을 잘못 바꾸는 일이 없음. JSON 안에 든 값('enc:' 접두어 등)도 같은 방식
//  행은 ctid 로 찾고, 그 사이 값이 바뀐 행은 건너뜀(앱이 이미 DEK 로 다시 저장한 것)
//  다 끝나고 남은 것이 없으면 moavi_key_state 에 현재 DEK 지문을 적고 예전 키를 은퇴시킴 — 엔진도 이 표를 봄
//  예전 DB 백업을 되살리면 표의 지문이 없어지므로 다음 시작 때 다시 돔
//  DEK 교체(moavi-keys rotate-dek)도 같은 길: 새 DEK 가 맨 앞, 교체 전 DEK 가 뒤 → 교체 전 DEK 로 잠긴 값을 새 DEK 로
//  끝나면 표에 새 DEK 지문 → moavi-keys 가 .env 에서 교체 전 DEK 를 뺌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/keys/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"

import { prisma } from "@/lib/db/prisma"
import { activeDataKey, previousDataKeys, retireLegacyDataKey } from "./keyring"

export const CT_RE_SRC = "[A-Za-z0-9+/]{16}\\.[A-Za-z0-9+/]{22}==\\.[A-Za-z0-9+/]*={0,2}"
const STATE_NAME = "legacy_data_key_reencrypted"
const SKIP_TABLES = new Set(["_prisma_migrations"])

export function tryOpen(ct: string, key: Buffer): string | null {
  const parts = ct.split(".")

  if (parts.length !== 3 || !parts[2]) return null
  try {
    const [iv, tag, data] = parts.map(p => Buffer.from(p, "base64"))

    if (iv.length !== 12 || tag.length !== 16) return null
    const d = createDecipheriv("aes-256-gcm", key, iv)

    d.setAuthTag(tag)

    return Buffer.concat([d.update(data), d.final()]).toString("utf8")
  } catch {
    return null
  }
}

export function seal(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", key, iv)
  const data = Buffer.concat([c.update(plain, "utf8"), c.final()])

  return [iv, c.getAuthTag(), data].map(b => b.toString("base64")).join(".")
}

/** 문자열 안의 예전 키 암호문을 모두 새 키로 바꿈. 바뀐 개수와 결과 */
export function rewrapText(text: string, oldKeys: Buffer | Buffer[], newKey: Buffer, anchored: boolean): { out: string; n: number } {
  let n = 0
  const olds = Array.isArray(oldKeys) ? oldKeys : [oldKeys]
  const openAny = (ct: string) => {
    for (const k of olds) {
      const p = tryOpen(ct, k)

      if (p !== null) return p
    }

    return null
  }

  if (anchored) {
    if (!new RegExp(`^${CT_RE_SRC}$`).test(text)) return { out: text, n }
    const p = openAny(text)

    return p === null ? { out: text, n } : { out: seal(p, newKey), n: 1 }
  }

  const out = text.replace(new RegExp(`(?<![A-Za-z0-9+/=.])${CT_RE_SRC}(?![A-Za-z0-9+/=.])`, "g"), m => {
    const p = openAny(m)

    if (p === null) return m
    n++

    return seal(p, newKey)
  })

  return { out, n }
}

export function dekFingerprint(dek: Buffer): string {
  return createHash("sha256").update(dek).digest("hex").slice(0, 16)
}

const q = (id: string) => `"${id.replace(/"/g, '""')}"`

async function ensureStateTable() {
  try {
    await prisma.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS moavi_key_state (name TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`,
    )
  } catch (e: any) {
    if (!["23505", "42P07"].includes(e?.code) && !/already exists|23505|42P07/.test(String(e?.message))) throw e
  }
}

async function pass(db: any, oldKey: Buffer[], newKey: Buffer, dryRun: boolean): Promise<{ found: number; changed: number; tables: Record<string, number> }> {
  const cols: { table_name: string; column_name: string; data_type: string }[] = await db.$queryRawUnsafe(
    `SELECT c.table_name, c.column_name, c.data_type FROM information_schema.columns c
       JOIN information_schema.tables t ON t.table_schema = c.table_schema AND t.table_name = c.table_name AND t.table_type = 'BASE TABLE'
      WHERE c.table_schema = current_schema() AND c.data_type IN ('text', 'character varying', 'json', 'jsonb')`,
  )
  let found = 0
  let changed = 0
  const tables: Record<string, number> = {}

  for (const c of cols) {
    if (SKIP_TABLES.has(c.table_name)) continue
    const json = c.data_type === "json" || c.data_type === "jsonb"
    const col = q(c.column_name)
    const where = json ? `${col}::text ~ $1` : `${col} ~ $1`
    const re = json ? CT_RE_SRC : `^${CT_RE_SRC}$`
    const rows: { id: string; v: string }[] = await db.$queryRawUnsafe(
      `SELECT ctid::text AS id, ${col}::text AS v FROM ${q(c.table_name)} WHERE ${where}`,
      re,
    )

    for (const r of rows) {
      const { out, n } = rewrapText(r.v, oldKey, newKey, !json)

      if (!n) continue
      found += n
      if (dryRun) continue
      const cast = json ? `::${c.data_type}` : ""
      const upd = await db.$executeRawUnsafe(
        `UPDATE ${q(c.table_name)} SET ${col} = $1${cast} WHERE ctid = $2::tid AND ${col}::text = $3`,
        out,
        r.id,
        r.v,
      )

      if (upd) {
        changed += n
        tables[`${c.table_name}.${c.column_name}`] = (tables[`${c.table_name}.${c.column_name}`] || 0) + n
      }
    }
  }

  return { found, changed, tables }
}

async function auditSafe(entry: any) {
  try {
    const { audit } = await import("@/lib/audit")

    await audit({ category: "system", status: "success", userEmail: "system:keyring", tenantId: "default", resourceType: "key", resourceId: "data-key", resourceName: "data encryption key", ...entry })
  } catch {}
}

/** 시작할 때 한 번. 할 일이 없으면 바로 끝. 실패해도 예전 키를 은퇴시키지 않을 뿐 서비스는 계속 */
export async function reencryptLegacySecrets(): Promise<void> {
  const oldKey = previousDataKeys()

  if (!oldKey.length) return
  const newKey = activeDataKey()
  const fp = dekFingerprint(newKey)

  await ensureStateTable()
  const done: { value: string }[] = await prisma.$queryRawUnsafe(`SELECT value FROM moavi_key_state WHERE name = $1`, STATE_NAME)

  if (done[0]?.value === fp) {
    retireLegacyDataKey(true)

    return
  }

  // 화면 컨테이너가 둘(HA)이어도 한 곳만 — 트랜잭션 잠금(연결 풀에서도 풀림이 확실)
  const r = await prisma.$transaction(
    async (tx: any) => {
      const lock: { ok: boolean }[] = await tx.$queryRawUnsafe(`SELECT pg_try_advisory_xact_lock(hashtext('moavi_key_reencrypt')) AS ok`)

      if (!lock[0]?.ok) return null
      const first = await pass(tx, oldKey, newKey, false)
      const left = await pass(tx, oldKey, newKey, true)

      if (left.found === 0) {
        await tx.$executeRawUnsafe(
          `INSERT INTO moavi_key_state (name, value, updated_at) VALUES ($1, $2, now())
             ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
          STATE_NAME,
          fp,
        )
      }

      return { first, left }
    },
    { timeout: 15 * 60_000, maxWait: 30_000 },
  )

  if (!r) return
  if (r.left.found === 0) {
    retireLegacyDataKey(true)
    await auditSafe({ action: "key_reencrypted", details: { changed: r.first.changed, columns: r.first.tables, legacyKeyRetired: true } })
    console.log(`[keyring] 예전 키로 잠긴 비밀값 ${r.first.changed}개를 새 데이터 키로 다시 암호화했습니다`)
  } else {
    await auditSafe({ action: "key_reencrypted", status: "warning", details: { changed: r.first.changed, left: r.left.found, legacyKeyRetired: false } })
    console.warn(`[keyring] 다시 암호화하지 못한 값 ${r.left.found}개 — 다음 시작 때 다시 시도합니다`)
  }
}

/** 시작 때 한 번, 예전 키가 남아 있으면 10분마다 다시 (다른 화면 컨테이너가 끝냈는지도 이것으로 앎) */
export function startKeyringMaintenance(): void {
  const G = globalThis as any

  if (G.__moaviKeyringMaint) return
  const run = async () => {
    try {
      if (!previousDataKeys().length || G.__moaviLegacyDataKeyRetired === true) {
        clearInterval(G.__moaviKeyringMaint)

        return
      }
      await reencryptLegacySecrets()
    } catch (e: any) {
      console.error("[keyring] 다시 암호화 실패 (다음에 다시 시도):", e?.message || e)
    }
  }

  G.__moaviKeyringMaint = setInterval(run, 10 * 60_000)
  G.__moaviKeyringMaint.unref?.()
  void run()
}
