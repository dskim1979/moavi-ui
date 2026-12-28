import crypto from "crypto"

import { noteCryptoFailure } from "@/lib/moavi/keys/cryptoFailure"
import { activeDataKey, dataKeysForDecrypt } from "@/lib/moavi/keys/keyring"

function getKey() {
  // MOAVI: KEK 로 봉인된 데이터 키(DEK) (국가용 8.3.1). 예전 설치는 SHA-256(APP_SECRET) — src/lib/moavi/keys/keyring.ts
  return activeDataKey()
}

/**
 * AES-256-GCM
 * Format: iv.tag.data (base64)
 */
export function encryptSecret(plain: string) {
  try {
    return sealWithDataKey(plain)
  } catch (e) {
    noteCryptoFailure("encrypt", e) // MOAVI: 감사 기록 (국가용 7.1.1)
    throw e
  }
}

function sealWithDataKey(plain: string) {
  const key = getKey()
  const iv = crypto.randomBytes(12) // recommended for GCM
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv)

  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()])
  const tag = cipher.getAuthTag()

  return `${iv.toString("base64")}.${tag.toString("base64")}.${enc.toString("base64")}`
}

export function decryptSecret(payload: string) {
  const [ivB64, tagB64, dataB64] = payload.split(".")

  if (!ivB64 || !tagB64 || !dataB64) throw new Error("Invalid secret payload")

  const iv = Buffer.from(ivB64, "base64")
  const tag = Buffer.from(tagB64, "base64")
  const data = Buffer.from(dataB64, "base64")
  // A truncated GCM tag would be checked on its first bytes only.
  if (tag.length !== 16) {
    const err = new Error("Invalid secret payload")
    noteCryptoFailure("decrypt", err) // MOAVI: 잘린 GCM 태그도 암호 연산 실패로 감사 기록
    throw err
  }
  // MOAVI: 현재 키 → 교체 중인 키 → (다시 암호화가 끝나기 전) 예전 키. GCM 인증 태그가 맞는 키가 그 값의 키
  let lastErr: unknown = new Error("No data encryption key")

  for (const key of dataKeysForDecrypt()) {
    try {
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 })

      decipher.setAuthTag(tag)

      return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8")
    } catch (e) {
      lastErr = e
    }
  }
  noteCryptoFailure("decrypt", lastErr) // MOAVI: 가진 키가 모두 맞지 않음 → 감사 기록 (국가용 7.1.1)
  throw lastErr
}
