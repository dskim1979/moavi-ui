#!/usr/bin/env node
// MOAVI 키 도구 — 설치 스크립트가 화면 컨테이너 안에서 부름 (국가용 8.3.1)
//  형식은 src/lib/moavi/keys/keyring.ts 와 같음: mk1.<IV>.<태그>.<암호문> (AES-256-GCM, AAD = 값 이름)
//  KEK 는 MOAVI_KEK_SOURCE (기본 file:/run/moavi/kek)
//
//  seal <이름>            표준입력의 평문을 봉인해 출력
//  new-dek                새 데이터 키(32바이트 난수)를 봉인해 출력
//  reseal <옛 KEK 파일>   표준입력의 '이름=봉인값' 줄들을 옛 KEK 로 풀어 지금 KEK 로 다시 봉인 (KEK 교체)
//  check                  환경변수의 봉인 값이 모두 풀리는지 확인 (값은 출력하지 않음)
//  dek-fingerprint        현재 데이터 키(MOAVI_DEK_SEALED 첫 번째)의 지문 — 화면이 다시 암호화를 끝내면 moavi_key_state 에 같은 값
// moavi/scripts/rebrand-moavi.py 가 frontend/scripts/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto"
import { readFileSync } from "node:fs"

const PREFIX = "mk1."
const NAMES = ["APP_SECRET", "NEXTAUTH_SECRET", "ORCHESTRATOR_API_KEY"]

function wipe(b) {
  if (!b) return
  b.fill(0)
  b.fill(0xff)
  randomBytes(b.length).copy(b)
}

function readKekFile(path) {
  const k = Buffer.from(readFileSync(path, "utf8").trim(), "hex")

  if (k.length !== 32) throw new Error(`KEK 형식이 맞지 않습니다: ${path}`)

  return k
}

function readKek() {
  const src = process.env.MOAVI_KEK_SOURCE || "file:/run/moavi/kek"

  if (!src.startsWith("file:")) throw new Error(`MOAVI_KEK_SOURCE 방식을 알 수 없습니다: ${src}`)

  return readKekFile(src.slice(5))
}

function seal(plain, kek, name) {
  const iv = randomBytes(12)
  const c = createCipheriv("aes-256-gcm", kek, iv)

  c.setAAD(Buffer.from(name, "utf8"))
  const data = Buffer.concat([c.update(plain), c.final()])

  return PREFIX + [iv, c.getAuthTag(), data].map(b => b.toString("base64")).join(".")
}

function unseal(s, kek, name) {
  if (!s.startsWith(PREFIX)) throw new Error(`${name}: 봉인 형식이 아닙니다`)
  const [iv, tag, data] = s.slice(PREFIX.length).split(".").map(p => Buffer.from(p, "base64"))
  const d = createDecipheriv("aes-256-gcm", kek, iv)

  d.setAAD(Buffer.from(name, "utf8"))
  d.setAuthTag(tag)

  return Buffer.concat([d.update(data), d.final()])
}

function stdin() {
  return readFileSync(0)
}

const [cmd, arg] = process.argv.slice(2)

try {
  if (cmd === "seal") {
    if (!arg) throw new Error("이름이 필요합니다")
    const kek = readKek()
    let raw = stdin()
    // 끝의 줄바꿈 하나만 뗌
    if (raw.length && raw[raw.length - 1] === 0x0a) raw = raw.subarray(0, raw.length - 1)
    if (!raw.length) throw new Error(`${arg}: 값이 비어 있습니다`)
    process.stdout.write(seal(raw, kek, arg) + "\n")
    wipe(raw)
    wipe(kek)
  } else if (cmd === "new-dek") {
    const kek = readKek()
    const dek = randomBytes(32)

    process.stdout.write(seal(dek, kek, "MOAVI_DEK_SEALED") + "\n")
    wipe(dek)
    wipe(kek)
  } else if (cmd === "reseal") {
    if (!arg) throw new Error("옛 KEK 파일이 필요합니다")
    const oldKek = readKekFile(arg)
    const kek = readKek()
    const out = []

    for (const line of stdin().toString("utf8").split("\n")) {
      const m = line.match(/^([A-Z_]+)_SEALED=(.+)$/)

      if (!m) continue
      const name = m[1] === "MOAVI_DEK" ? "MOAVI_DEK_SEALED" : m[1]
      const vals = m[1] === "MOAVI_DEK" ? m[2].split(",") : [m[2]]
      const resealed = vals.map(v => {
        const p = unseal(v.trim(), oldKek, name)
        const r = seal(p, kek, name)

        wipe(p)

        return r
      })

      out.push(`${m[1]}_SEALED=${resealed.join(",")}`)
    }
    wipe(oldKek)
    wipe(kek)
    process.stdout.write(out.join("\n") + "\n")
  } else if (cmd === "check") {
    const kek = readKek()
    let n = 0

    for (const name of NAMES) {
      const v = process.env[`${name}_SEALED`]

      if (!v) continue
      wipe(unseal(v, kek, name))
      n++
    }
    for (const v of (process.env.MOAVI_DEK_SEALED || "").split(",").filter(Boolean)) {
      const d = unseal(v.trim(), kek, "MOAVI_DEK_SEALED")

      if (d.length !== 32) throw new Error("데이터 키 길이가 맞지 않습니다")
      wipe(d)
      n++
    }
    wipe(kek)
    process.stdout.write(`ok ${n}\n`)
  } else if (cmd === "dek-fingerprint") {
    const kek = readKek()
    const first = (process.env.MOAVI_DEK_SEALED || "").split(",")[0]

    if (!first) throw new Error("MOAVI_DEK_SEALED 가 없습니다")
    const d = unseal(first.trim(), kek, "MOAVI_DEK_SEALED")

    process.stdout.write(createHash("sha256").update(d).digest("hex").slice(0, 16) + "\n")
    wipe(d)
    wipe(kek)
  } else {
    process.stderr.write("사용법: moavi-keytool.mjs seal <이름> | new-dek | reseal <옛 KEK 파일> | check | dek-fingerprint\n")
    process.exit(2)
  }
} catch (e) {
  process.stderr.write(`moavi-keytool: ${e?.message || e}\n`)
  process.exit(1)
}
