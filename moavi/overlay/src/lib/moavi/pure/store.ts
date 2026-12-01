// MOAVI — Pure Storage 어레이 등록 (설정 > MCP 연동 > Pure Storage)
//  · 저장: settings 'moavi_pure' (기본 테넌트) — 토큰은 encryptSecret 으로 암호화, 화면·API 로 돌려주지 않음
//  · 적용: fusion-mcp 컨테이너와 같이 쓰는 폴더(/app/data/fusion-mcp, 볼륨 moavi_fusion_mcp)에 요청 파일을 쓰면
//    컨테이너가 generate-config 로 접속을 확인하고 설정을 만들어 서버를 다시 띄움 (moavi/fusion-mcp/entrypoint.sh)
//    결과는 status·generate.log 로 받음 (로그 속 토큰은 가림)
//  · 처음 성공하면 MCP 연동에 'Pure Storage'(http://fusion-mcp:8080/mcp)를 등록하고 도구를 허용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/pure/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "crypto"
import { constants, promises as fs } from "fs"
import path from "path"

import { getSetting, setSetting } from "@/lib/db/settings"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"
import { bi } from "@/lib/moavi/i18n"
import { addMcpServer, listMcpServers, probeMcp, updateMcpServer } from "@/lib/moavi/ai/mcpStore"

const KEY = "moavi_pure"
const TENANT = "default"
const DIR = process.env.MOAVI_FUSION_DIR || path.join(process.cwd(), "data", "fusion-mcp")
export const FUSION_MCP_URL = "http://fusion-mcp:8080/mcp"
const APPLY_TIMEOUT_MS = 90_000
const MAX_ARRAYS = 50

export type PureArray = { id: string; type: "FA" | "FB"; host: string; tokenEnc: string; name?: string; apiVersion?: string }
export type PureState = {
  arrays: PureArray[]
  insecure: boolean
  applied?: { at: number; ok: boolean; error?: string; log?: string }
}
export type PureArrayPublic = Omit<PureArray, "tokenEnc"> & { hasToken: boolean }

export async function getPure(): Promise<PureState> {
  const v = (await getSetting<Partial<PureState>>(KEY, TENANT)) || {}
  return { arrays: Array.isArray(v.arrays) ? v.arrays : [], insecure: !!v.insecure, applied: v.applied }
}

export const purePublic = (s: PureState) => ({
  arrays: s.arrays.map(({ tokenEnc, ...rest }) => ({ ...rest, hasToken: !!tokenEnc })),
  insecure: s.insecure,
  applied: s.applied || null,
})

/** 컨테이너가 살아 있는지 (요청 폴더가 있고 쓸 수 있는지) */
export async function fusionAvailable(): Promise<boolean> {
  try {
    await fs.access(DIR, constants.W_OK)
    return true
  } catch {
    return false
  }
}

type Input = { arrays?: { id?: string; type?: string; host?: string; token?: string }[]; insecure?: boolean }

function normHost(h: string) {
  const v = h.trim().replace(/\/+$/, "")
  if (!v || v.length > 200 || /[\s,;"'`\\]/.test(v)) return null
  if (!/^(https:\/\/)?[A-Za-z0-9.\-:\[\]]+$/.test(v)) return null
  return v
}

function clean(input: Input, prev: PureState): PureState {
  const list = Array.isArray(input.arrays) ? input.arrays.slice(0, MAX_ARRAYS) : []
  const seen = new Set<string>()
  const arrays: PureArray[] = list.map(a => {
    const host = normHost(String(a.host || ""))
    if (!host) throw bi(`어레이 주소가 올바르지 않습니다: ${String(a.host || "").slice(0, 60)}`, `Invalid array address: ${String(a.host || "").slice(0, 60)}`)
    const type = a.type === "FB" ? "FB" : "FA"
    if (seen.has(`${type}|${host}`)) throw bi(`같은 어레이가 두 번 있습니다: ${host}`, `Duplicate array: ${host}`)
    seen.add(`${type}|${host}`)
    const old = a.id ? prev.arrays.find(x => x.id === a.id) : undefined
    const token = typeof a.token === "string" ? a.token.trim() : ""
    if (token && /[\r\n;]/.test(token)) throw bi("토큰에 줄바꿈이나 ; 를 넣을 수 없습니다", "The token cannot contain line breaks or ;")
    const tokenEnc = token ? encryptSecret(token) : old?.tokenEnc
    if (!tokenEnc) throw bi(`${host} 의 API 토큰을 입력하세요`, `Enter the API token for ${host}`)
    return { id: old?.id || crypto.randomUUID(), type, host, tokenEnc, name: old?.host === host ? old?.name : undefined, apiVersion: old?.host === host ? old?.apiVersion : undefined }
  })
  return { arrays, insecure: input.insecure ?? prev.insecure, applied: prev.applied }
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

async function readStatus(): Promise<{ id: string; ok: boolean } | null> {
  try {
    const t = await fs.readFile(path.join(DIR, "status"), "utf8")
    const m = Object.fromEntries(t.split("\n").filter(Boolean).map(l => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]))
    return { id: m.id || "", ok: m.ok === "1" }
  } catch {
    return null
  }
}

let busy = false

/** 저장하고 fusion-mcp 에 적용 — 결과를 기다림 */
export async function savePure(input: Input): Promise<PureState> {
  if (busy) throw bi("다른 적용 작업이 진행 중입니다. 잠시 후 다시 시도하세요", "Another apply is in progress. Try again shortly")
  busy = true
  try {
    const prev = await getPure()
    const next = clean(input, prev)
    if (!(await fusionAvailable())) {
      throw bi(
        "Pure Storage 연동 컨테이너(moavi-fusion-mcp)가 준비되지 않았습니다 — MOAVI 를 최신 버전으로 업그레이드한 뒤 다시 시도하세요",
        "The Pure Storage container (moavi-fusion-mcp) is not ready — upgrade MOAVI to the latest version and try again",
      )
    }

    // 요청: 1줄째 ID, 그다음 generate-config 인자 한 줄에 하나
    const id = crypto.randomUUID()
    const tokens: string[] = []
    const group = (type: "FA" | "FB") => next.arrays.filter(a => a.type === type).map(a => {
      const tok = decryptSecret(a.tokenEnc)
      tokens.push(tok)
      return `${a.host},${tok}`
    }).join(";")
    const args: string[] = []
    if (!next.arrays.length) args.push("--clear")
    else {
      const fa = group("FA")
      const fb = group("FB")
      if (fa) args.push("--FA", fa)
      if (fb) args.push("--FB", fb)
      if (next.insecure) args.push("--insecure")
    }
    const tmp = path.join(DIR, `request.${id}.tmp`)
    await fs.writeFile(tmp, [id, ...args].join("\n") + "\n", { mode: 0o600 })
    await fs.rename(tmp, path.join(DIR, "request.args"))

    // 결과 기다리기
    let st: { id: string; ok: boolean } | null = null
    for (const end = Date.now() + APPLY_TIMEOUT_MS; Date.now() < end;) {
      await sleep(1000)
      st = await readStatus()
      if (st?.id === id) break
      st = null
    }
    if (!st) {
      await fs.rm(path.join(DIR, "request.args"), { force: true }).catch(() => {})
      throw bi("Pure Storage 연동 컨테이너가 응답하지 않습니다 (docker ps 로 moavi-fusion-mcp 확인)", "The Pure Storage container did not respond (check moavi-fusion-mcp with docker ps)")
    }

    let log = ""
    try { log = await fs.readFile(path.join(DIR, "generate.log"), "utf8") } catch {}
    for (const t of tokens) if (t) log = log.split(t).join("****")
    log = log.replace(/\{[\s\S]*"mcpServers"[\s\S]*\}\s*$/, "").trim().slice(-4000) // 에이전트 설정 예시는 뺌

    if (st.ok && next.arrays.length) {
      // generate-config 는 FA 다음 FB 순서로 이름·API 버전을 출력
      const names = [...log.matchAll(/Resolved array name:\s*(.+)/g)].map(m => m[1].trim())
      const vers = [...log.matchAll(/Detected API version:\s*(.+)/g)].map(m => m[1].trim())
      const ordered = [...next.arrays.filter(a => a.type === "FA"), ...next.arrays.filter(a => a.type === "FB")]
      ordered.forEach((a, i) => { a.name = names[i] || a.name; a.apiVersion = vers[i] || a.apiVersion })
    }
    const errLine = st.ok ? undefined : (log.split("\n").reverse().find(l => /error|fail|invalid|refused|timeout|certificate|x509|401|403/i.test(l)) || log.split("\n").pop() || "").slice(0, 300)
    const saved: PureState = st.ok
      ? { ...next, applied: { at: Date.now(), ok: true, log } }
      : { ...prev, applied: { at: Date.now(), ok: false, error: errLine, log } } // 실패하면 이전 설정 유지 (컨테이너도 이전 설정 그대로)
    await setSetting(KEY, TENANT, saved)
    if (!st.ok) throw bi(`어레이 접속 확인에 실패했습니다: ${errLine}`, `Could not verify the arrays: ${errLine}`)

    if (next.arrays.length) await ensureMcpServer().catch(() => {})
    return saved
  } finally {
    busy = false
  }
}

/** MCP 연동에 Pure Storage 등록 (없을 때), 허용 도구가 비어 있으면 도구 목록으로 채움 */
async function ensureMcpServer() {
  let s = (await listMcpServers()).find(x => x.url.replace(/\/+$/, "") === FUSION_MCP_URL)
  if (!s) s = await addMcpServer({ name: "Pure Storage", url: FUSION_MCP_URL, enabled: true, adminOnly: true, allowedTools: [], description: "FlashArray · FlashBlade (Fusion MCP)" })
  if (s.allowedTools.length) return
  // 서버가 다시 뜨는 데 몇 초 걸림
  for (let i = 0; i < 10; i++) {
    await sleep(2000)
    try {
      const r = await probeMcp({}, s.id)
      if (r.tools?.length) {
        await updateMcpServer(s.id, { allowedTools: r.tools.map(t => t.name) })
        return
      }
    } catch {}
  }
}
