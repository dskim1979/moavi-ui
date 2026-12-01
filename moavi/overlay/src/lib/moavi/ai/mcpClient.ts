// MOAVI — 외부 MCP 서버 연동 (클라이언트)
//  JSON-RPC 2.0 으로 initialize → tools/list → tools/call. 전송 방식은 서버에 맞춰 자동 선택
//   · Streamable HTTP (현재 표준): POST 한 번에 응답(JSON 또는 SSE)
//   · HTTP+SSE (이전 방식, 예: Pure Storage fusion-mcp-server --http): GET 으로 SSE 스트림을 열고 'endpoint' 이벤트로
//     받은 주소에 POST, 응답은 스트림의 'message' 이벤트로 옴. Streamable 요청이 400·404·405 로 거절되면 이 방식으로 다시 시도
//  다 쓴 세션은 close() — SSE 스트림을 닫음
//  등록·허용 도구·토큰은 설정 > MCP 연동 (lib/moavi/ai/mcpStore.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ai/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { validateAIUrl } from "@/lib/ai/url-guard"
import { bi } from "@/lib/moavi/i18n"

const PROTOCOL_VERSION = "2025-06-18"
const SSE_PROTOCOL_VERSION = "2024-11-05"
const TIMEOUT_MS = 20_000
const TOOL_TIMEOUT_MS = 120_000 // 스토리지 성능 조회처럼 오래 걸리는 도구

export type McpTarget = { url: string; headerName?: string; token?: string }
export type McpTool = { name: string; description?: string; inputSchema?: any; annotations?: any }

/**
 * AI 에 주지 않는 도구 — 'AI 에 삭제 도구를 주지 않는다' 원칙 (관리자가 허용 목록에 넣어도 막음)
 *  · 서버가 파괴적이라고 표시한 도구 (annotations.destructiveHint === true — 예: NetApp ONTAP MCP 의 delete_* · modify_*)
 *  · 이름이 삭제·제거 계열로 시작하거나 끝나는 도구 (표시를 달지 않는 서버 대비)
 *  표시가 없는 도구를 모두 막지는 않음 (MCP 기본값은 파괴적이지만, 그러면 조회 도구까지 대부분 막힘)
 */
const DESTRUCTIVE_NAME = /^(delete|remove|destroy|drop|purge|wipe|erase|truncate|format|unmap|detach)(?:[_\-.]|$)|[_\-.](delete|remove|destroy|drop|purge|wipe|erase)$/i
export function isBlockedTool(t: Pick<McpTool, "name" | "annotations">): boolean {
  return t.annotations?.destructiveHint === true || DESTRUCTIVE_NAME.test(String(t.name || ""))
}

let seq = 1

/** SSE 본문에서 해당 id 의 JSON-RPC 응답을 찾음 */
function fromSse(text: string, id: number): any {
  let found: any = null
  for (const block of text.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter(l => l.startsWith("data:")).map(l => l.slice(5).trim()).join("\n")
    if (!data) continue
    try {
      const msg = JSON.parse(data)
      if (msg?.id === id) found = msg
    } catch {}
  }
  return found
}

/** HTTP 상태를 가진 오류 — Streamable 거절(400·404·405)이면 이전 SSE 방식으로 다시 시도 */
class HttpError extends Error {
  constructor(public status: number, public biErr: Error) { super(biErr.message) }
}

type Pending = { resolve: (m: any) => void; reject: (e: any) => void; timer: ReturnType<typeof setTimeout> }

export class McpSession {
  private sessionId: string | null = null
  private url = ""
  private mode: "streamable" | "sse" = "streamable"
  // SSE 방식 상태
  private endpoint = ""
  private abort: AbortController | null = null
  private pending = new Map<number, Pending>()

  constructor(private t: McpTarget) {}

  private authHeaders(): Record<string, string> {
    const h: Record<string, string> = {}
    if (this.t.token) {
      const name = (this.t.headerName || "Authorization").trim()
      h[name] = name.toLowerCase() === "authorization" && !/^(bearer|basic|token)\s/i.test(this.t.token) ? `Bearer ${this.t.token}` : this.t.token
    }
    return h
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...this.authHeaders() }
    if (this.sessionId) h["Mcp-Session-Id"] = this.sessionId
    if (this.sessionId !== null) h["MCP-Protocol-Version"] = PROTOCOL_VERSION
    return h
  }

  private body(method: string, params: any, id: number | undefined) {
    return JSON.stringify({ jsonrpc: "2.0", ...(id === undefined ? {} : { id }), method, ...(params ? { params } : {}) })
  }

  private result(msg: any) {
    if (!msg) throw bi("MCP 응답을 해석하지 못했습니다", "Could not parse the MCP response")
    if (msg.error) { const m = msg.error.message || JSON.stringify(msg.error); throw bi(`MCP 오류: ${m}`, `MCP error: ${m}`) }
    return msg.result
  }

  private rpc(method: string, params?: any, notify = false, timeoutMs = TIMEOUT_MS): Promise<any> {
    return this.mode === "sse" ? this.rpcSse(method, params, notify, timeoutMs) : this.rpcStreamable(method, params, notify, timeoutMs)
  }

  // ── Streamable HTTP ──────────────────────────────────────────────
  private async rpcStreamable(method: string, params: any, notify: boolean, timeoutMs: number): Promise<any> {
    if (!this.url) this.url = await validateAIUrl(this.t.url)
    const id = notify ? undefined : seq++
    const res = await fetch(this.url, {
      method: "POST",
      headers: this.headers(),
      body: this.body(method, params, id),
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    })
    const sid = res.headers.get("mcp-session-id")
    if (sid) this.sessionId = sid
    if (notify) return null
    if (res.status === 401 || res.status === 403) throw bi("MCP 서버 인증 실패 (토큰 확인)", "MCP server authentication failed (check the token)")
    if (!res.ok) throw new HttpError(res.status, bi(`MCP 서버 응답 오류 ${res.status}`, `MCP server error ${res.status}`))
    const text = await res.text()
    return this.result((res.headers.get("content-type") || "").includes("text/event-stream") ? fromSse(text, id!) : JSON.parse(text))
  }

  // ── HTTP+SSE (이전 방식) ──────────────────────────────────────────
  private async openSse(): Promise<void> {
    if (!this.url) this.url = await validateAIUrl(this.t.url)
    this.abort = new AbortController()
    const res = await fetch(this.url, {
      method: "GET",
      headers: { Accept: "text/event-stream", ...this.authHeaders() },
      redirect: "manual",
      signal: this.abort.signal,
    })
    if (res.status === 401 || res.status === 403) throw bi("MCP 서버 인증 실패 (토큰 확인)", "MCP server authentication failed (check the token)")
    if (!res.ok || !res.body) throw bi(`MCP 서버 응답 오류 ${res.status}`, `MCP server error ${res.status}`)

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let gotEndpoint: (() => void) | null = null
    const endpointReady = new Promise<void>((resolve, reject) => {
      gotEndpoint = resolve
      setTimeout(() => reject(bi("MCP 서버가 SSE 연결 주소를 보내지 않았습니다", "The MCP server did not send an SSE endpoint")), TIMEOUT_MS)
    })

    const onEvent = (event: string, data: string) => {
      if (event === "endpoint") {
        const ep = new URL(data, this.url)
        // 같은 서버로만 보냄 (다른 주소로 유도되는 것을 막음)
        if (ep.origin !== new URL(this.url).origin) return
        this.endpoint = ep.toString()
        gotEndpoint?.()
        return
      }
      let msg: any
      try { msg = JSON.parse(data) } catch { return }
      const p = typeof msg?.id === "number" ? this.pending.get(msg.id) : undefined
      if (p) {
        clearTimeout(p.timer)
        this.pending.delete(msg.id)
        p.resolve(msg)
      }
    }

    // 스트림 읽기 (세션이 끝날 때까지 백그라운드)
    ;(async () => {
      let buf = ""
      try {
        for (;;) {
          const { value, done } = await reader.read()
          if (done) break
          buf += decoder.decode(value, { stream: true })
          let m: RegExpExecArray | null
          while ((m = /\r?\n\r?\n/.exec(buf))) {
            const block = buf.slice(0, m.index)
            buf = buf.slice(m.index + m[0].length)
            let event = "message"
            const data: string[] = []
            for (const line of block.split(/\r?\n/)) {
              if (line.startsWith("event:")) event = line.slice(6).trim()
              else if (line.startsWith("data:")) data.push(line.slice(5).replace(/^ /, ""))
            }
            if (data.length) onEvent(event, data.join("\n"))
          }
        }
      } catch {}
      const err = bi("MCP 서버와의 SSE 연결이 끊어졌습니다", "The SSE connection to the MCP server was closed")
      this.pending.forEach(p => { clearTimeout(p.timer); p.reject(err) })
      this.pending.clear()
    })()

    await endpointReady
  }

  private async rpcSse(method: string, params: any, notify: boolean, timeoutMs: number): Promise<any> {
    if (!this.endpoint) await this.openSse()
    const id = notify ? undefined : seq++
    const answer = notify ? null : new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id!)
        reject(bi("MCP 서버 응답 시간 초과", "The MCP server timed out"))
      }, timeoutMs)
      this.pending.set(id!, { resolve, reject, timer })
    })
    const res = await fetch(this.endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...this.authHeaders() },
      body: this.body(method, params, id),
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (!res.ok) {
      if (id !== undefined) { clearTimeout(this.pending.get(id)?.timer); this.pending.delete(id) }
      if (res.status === 401 || res.status === 403) throw bi("MCP 서버 인증 실패 (토큰 확인)", "MCP server authentication failed (check the token)")
      throw bi(`MCP 서버 응답 오류 ${res.status}`, `MCP server error ${res.status}`)
    }
    await res.body?.cancel().catch(() => {})
    if (notify) return null
    return this.result(await answer)
  }

  // ── 공통 ────────────────────────────────────────────────────────
  async init() {
    const initParams = (v: string) => ({ protocolVersion: v, capabilities: {}, clientInfo: { name: "MOAVI", version: "1.0" } })
    let r: any
    try {
      r = await this.rpc("initialize", initParams(PROTOCOL_VERSION))
    } catch (e: any) {
      if (!(e instanceof HttpError) || ![400, 404, 405].includes(e.status)) throw e instanceof HttpError ? e.biErr : e
      // Streamable HTTP 를 받지 않는 서버 → 이전 HTTP+SSE 방식
      this.mode = "sse"
      r = await this.rpc("initialize", initParams(SSE_PROTOCOL_VERSION))
    }
    if (this.sessionId === null) this.sessionId = "" // 세션 없는 서버: 이후 버전 헤더만 보냄
    await this.rpc("notifications/initialized", undefined, true).catch(() => {})
    return { serverName: r?.serverInfo?.name as string | undefined, serverVersion: r?.serverInfo?.version as string | undefined, transport: this.mode }
  }

  async listTools(): Promise<McpTool[]> {
    const tools: McpTool[] = []
    let cursor: string | undefined
    for (let i = 0; i < 10; i++) {
      const r = await this.call("tools/list", cursor ? { cursor } : {})
      tools.push(...(r?.tools || []))
      cursor = r?.nextCursor
      if (!cursor) break
    }
    return tools
  }

  async callTool(name: string, args: any): Promise<{ text: string; isError: boolean }> {
    const r = await this.call("tools/call", { name, arguments: args || {} }, TOOL_TIMEOUT_MS)
    const parts = (r?.content || []).map((c: any) =>
      c?.type === "text" ? c.text
        : c?.type === "resource" ? (c.resource?.text || `[resource ${c.resource?.uri || ""}]`)
          : `[${c?.type || "content"}]`)
    if (r?.structuredContent && !parts.length) parts.push(JSON.stringify(r.structuredContent))
    return { text: parts.join("\n"), isError: !!r?.isError }
  }

  /** HttpError 를 화면용 오류로 바꿔 던짐 */
  private async call(method: string, params: any, timeoutMs = TIMEOUT_MS) {
    try {
      return await this.rpc(method, params, false, timeoutMs)
    } catch (e: any) {
      throw e instanceof HttpError ? e.biErr : e
    }
  }

  /** SSE 스트림 닫기 (Streamable 방식은 할 일 없음) */
  close() {
    this.abort?.abort()
    this.abort = null
    this.endpoint = ""
  }
}
