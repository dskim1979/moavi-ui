// MOAVI 키 관리 (국가용 8.2.1·8.3.1·8.4.1) — 화면과 엔진(moavi-backend engine/src/core/keyring.ts)이 같은 형식
//
//  키 계층
//   최종 KEK  : 설치할 때 만든 난수 32바이트. 서버의 /opt/moavi/keys/kek (root:1990, 0440) — 컨테이너에는 /run/moavi/kek 읽기 전용
//               .env·백업에 들어가지 않음. 어디서 읽을지는 MOAVI_KEK_SOURCE (기본 file:/run/moavi/kek)
//               — 나중에 외부 KMS·HSM 을 붙일 때는 kekSource() 에 방식만 더하면 됨
//   봉인 값   : .env 에는 KEK 로 잠근 값만 (…_SEALED). 형식 mk1.<IV>.<태그>.<암호문>, AES-256-GCM, AAD = 값 이름
//     MOAVI_DEK_SEALED            데이터 암호화 키(DEK) 32바이트. 쉼표로 여러 개면 첫 번째가 현재 키, 나머지는 풀기만(교체 중)
//     APP_SECRET_SEALED           내부 MAC 루트 값 (API 토큰 pepper, 설정 백업 지문, AI 실행 카드 서명 — HKDF/HMAC)
//     NEXTAUTH_SECRET_SEALED      로그인 세션 서명 키
//     ORCHESTRATOR_API_KEY_SEALED 화면 ↔ 엔진 내부 API 키
//   DB 의 연동 비밀값(Proxmox 토큰·BMC·LDAP·SMTP 비밀번호 등)은 DEK 로 AES-256-GCM (형식 IV.태그.암호문 — 예전과 같음)
//
//  예전 설치(…_SEALED 없이 평문 APP_SECRET)도 그대로 동작 — 이때 데이터 키는 예전처럼 SHA-256(APP_SECRET)
//  DEK 가 생기면 예전 키로 잠긴 값은 시작할 때 다시 암호화하고(reencrypt.ts) 그 뒤 예전 키는 쓰지 않음
//
//  푼 값은 프로세스 메모리(globalThis)에만 둠. 환경변수에는 봉인 값만(평문이 함께 있으면 평문은 지움). KEK 는 다 풀고 나면 덮어써 지움
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"

import { noteCryptoFailure } from "./cryptoFailure"

export const SEALED_NAMES = ["APP_SECRET", "NEXTAUTH_SECRET", "ORCHESTRATOR_API_KEY"] as const
export type SecretName = (typeof SEALED_NAMES)[number]
const DEK_ENV = "MOAVI_DEK_SEALED"
const SEAL_PREFIX = "mk1."
const DEFAULT_KEK_SOURCE = "file:/run/moavi/kek"

interface KeyringState {
  sig: string
  secrets: Map<string, string>
  /** 데이터 키 — 첫 번째가 현재 키 */
  dek: Buffer[]
  /** 예전 데이터 키 SHA-256(APP_SECRET). DEK 가 없는 예전 설치는 이것이 현재 키 */
  legacy: Buffer | null
  sealed: boolean
}

const G = globalThis as any

/** 키 버퍼 덮어쓰기 3회 (0x00 → 0xFF → 난수) — 국가용 8.4.1 */
export function wipe(buf: Buffer | null | undefined) {
  if (!buf || !buf.length) return
  buf.fill(0)
  buf.fill(0xff)
  randomBytes(buf.length).copy(buf)
}

function isTest() {
  return process.env.VITEST === "true" || process.env.NODE_ENV === "test"
}

function isBuildPhase() {
  return process.env.NEXT_PHASE === "phase-production-build"
}

/** KEK 읽기. 방식은 MOAVI_KEK_SOURCE — 지금은 file: 만 (외부 KMS·HSM 은 여기에 더함) */
export function readKek(source = process.env.MOAVI_KEK_SOURCE || DEFAULT_KEK_SOURCE): Buffer {
  const at = source.indexOf(":")
  const kind = at > 0 ? source.slice(0, at) : ""
  const where = at > 0 ? source.slice(at + 1) : source

  if (kind !== "file") throw new Error(`MOAVI_KEK_SOURCE 방식을 알 수 없습니다: ${kind || source} (지원: file:)`)
  let raw: string

  try {
    raw = readFileSync(where, "utf8").trim()
  } catch (e: any) {
    throw new Error(`최종 키(KEK)를 읽지 못했습니다 (${where}): ${e?.code || e?.message}`)
  }
  const kek = Buffer.from(raw, "hex")

  raw = ""
  if (kek.length !== 32) {
    wipe(kek)
    throw new Error(`최종 키(KEK) 형식이 맞지 않습니다 (${where}: 16진수 64자여야 함)`)
  }

  return kek
}

export function sealValue(plain: Buffer | string, kek: Buffer, name: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", kek, iv)

  c.setAAD(Buffer.from(name, "utf8"))
  const data = Buffer.concat([c.update(typeof plain === "string" ? Buffer.from(plain, "utf8") : plain), c.final()])

  return SEAL_PREFIX + [iv, c.getAuthTag(), data].map(b => b.toString("base64")).join(".")
}

export function unsealValue(sealed: string, kek: Buffer, name: string): Buffer {
  if (!sealed.startsWith(SEAL_PREFIX)) throw new Error(`${name}: 봉인 형식이 아닙니다`)
  const parts = sealed.slice(SEAL_PREFIX.length).split(".")

  if (parts.length !== 3 || parts.some(p => !p)) throw new Error(`${name}: 봉인 형식이 아닙니다`)
  const [iv, tag, data] = parts.map(p => Buffer.from(p, "base64"))
  // MOAVI: 잘린 GCM 태그 거부 — 짧은 태그는 앞 몇 바이트만 확인됨
  if (tag.length !== 16) throw new Error(`${name}: 봉인 형식이 아닙니다`)
  const d = createDecipheriv("aes-256-gcm", kek, iv, { authTagLength: 16 })

  d.setAAD(Buffer.from(name, "utf8"))
  d.setAuthTag(tag)

  try {
    return Buffer.concat([d.update(data), d.final()])
  } catch {
    throw new Error(`${name}: 최종 키(KEK)로 풀리지 않습니다 — 키 파일이 이 설치의 것인지 확인하세요`)
  }
}

function envSig(): string {
  const keys = [DEK_ENV, ...SEALED_NAMES.flatMap(n => [n, `${n}_SEALED`]), "MOAVI_KEK_SOURCE"]

  return keys.map(k => `${k}=${process.env[k] ?? ""}`).join("\n")
}

function hasAnyEnv(): boolean {
  return [DEK_ENV, ...SEALED_NAMES.flatMap(n => [n, `${n}_SEALED`])].some(k => !!process.env[k])
}

function load(): KeyringState {
  try {
    return loadKeys()
  } catch (e) {
    noteCryptoFailure("key_load", e) // KEK 를 못 읽거나 봉인 값이 풀리지 않음 (국가용 7.1.1)
    throw e
  }
}

function loadKeys(): KeyringState {
  const sig = envSig()
  const prev: KeyringState | undefined = G.__moaviKeyring

  if (prev && prev.sig === sig) return prev

  const needsKek = !!process.env[DEK_ENV] || SEALED_NAMES.some(n => !!process.env[`${n}_SEALED`])
  const kek = needsKek ? readKek() : null
  const secrets = new Map<string, string>()
  const dek: Buffer[] = []

  try {
    for (const n of SEALED_NAMES) {
      const sealed = process.env[`${n}_SEALED`]

      if (sealed) {
        const b = unsealValue(sealed, kek!, n)

        secrets.set(n, b.toString("utf8"))
        wipe(b)
      } else if (process.env[n]) {
        secrets.set(n, process.env[n] as string)
      }
    }
    for (const s of (process.env[DEK_ENV] || "").split(",").map(x => x.trim()).filter(Boolean)) {
      const k = unsealValue(s, kek!, DEK_ENV)

      if (k.length !== 32) throw new Error(`${DEK_ENV}: 데이터 키 길이가 맞지 않습니다`)
      dek.push(k)
    }
  } finally {
    wipe(kek)
  }

  const app = secrets.get("APP_SECRET")
  const legacy = app ? createHash("sha256").update(app).digest() : null

  if (prev) {
    prev.dek.forEach(wipe)
    wipe(prev.legacy)
  }

  const state: KeyringState = { sig, secrets, dek, legacy, sealed: needsKek }

  G.__moaviKeyring = state

  if (!isTest()) {
    // 봉인 값이 있는데 평문도 남아 있으면 평문은 환경변수에서 지움 (봉인 값은 KEK 없이는 쓸모없어 둠 — 다른 스레드가 다시 풀 수 있게)
    let removed = false

    for (const n of SEALED_NAMES) {
      if (process.env[`${n}_SEALED`] && process.env[n]) {
        delete process.env[n]
        removed = true
      }
    }
    if (removed) state.sig = envSig()
    if (!needsKek && secrets.size) console.warn("[keyring] 내부 비밀값이 평문 환경변수에 있습니다 — 설치 스크립트를 다시 실행하면 봉인됩니다")
  }

  return state
}

/** 내부 비밀값. 없으면 오류 (하드코딩 대체값 없음). 빌드 중(next build)에는 그때만 쓰는 난수 */
export function moaviSecret(name: SecretName): string {
  if (isBuildPhase() && !hasAnyEnv() && !G.__moaviKeyring) {
    G.__moaviBuildSecret ??= randomBytes(32).toString("hex")

    return G.__moaviBuildSecret
  }
  const v = load().secrets.get(name)

  if (!v) throw new Error(`${name} 가 없습니다 (.env 의 ${name}_SEALED 또는 ${name})`)

  return v
}

/** 있으면 값, 없으면 빈 문자열 (선택 값 — 예: 엔진 API 키가 없는 커뮤니티 설치) */
export function moaviSecretOptional(name: SecretName): string {
  if (isBuildPhase() && !hasAnyEnv() && !G.__moaviKeyring) return ""

  return load().secrets.get(name) || ""
}

function legacyRetired(): boolean {
  return G.__moaviLegacyDataKeyRetired === true
}

/** 예전 키로 잠긴 값을 모두 다시 암호화한 뒤 부름 — 그 뒤로는 예전 키로 풀지 않음 */
export function retireLegacyDataKey(retired = true) {
  G.__moaviLegacyDataKeyRetired = retired
}

/** 새로 잠글 때 쓰는 데이터 키 */
export function activeDataKey(): Buffer {
  const s = load()

  if (s.dek.length) return s.dek[0]
  if (s.legacy) return s.legacy
  throw new Error("데이터 암호화 키가 없습니다 (.env 의 MOAVI_DEK_SEALED 또는 APP_SECRET)")
}

/** 풀 때 차례로 시도할 키 — GCM 인증 태그가 맞는 키가 그 값의 키 */
export function dataKeysForDecrypt(): Buffer[] {
  const s = load()
  const keys = [...s.dek]

  if (s.legacy && (!s.dek.length || !legacyRetired())) keys.push(s.legacy)

  return keys
}

/** DEK 가 있고 예전 키(SHA-256(APP_SECRET))도 있으면 다시 암호화할 대상이 있을 수 있음 */
export function legacyDataKeyForMigration(): Buffer | null {
  const s = load()

  return s.dek.length && s.legacy ? s.legacy : null
}

/** 새 키로 옮겨야 할 예전 데이터 키: 교체 전 DEK(두 번째부터) + 예전 키 SHA-256(APP_SECRET). DEK 가 없으면 없음 */
export function previousDataKeys(): Buffer[] {
  const s = load()

  if (!s.dek.length) return []

  return [...s.dek.slice(1), ...(s.legacy ? [s.legacy] : [])]
}

export function keyringStatus() {
  const s = load()

  return {
    sealed: s.sealed,
    dataKeys: s.dek.length,
    legacyDataKey: !!s.legacy && (!s.dek.length || !legacyRetired()),
    kekSource: (process.env.MOAVI_KEK_SOURCE || DEFAULT_KEK_SOURCE).replace(/:.*/, ""),
  }
}
