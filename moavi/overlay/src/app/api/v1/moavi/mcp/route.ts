// MOAVI MCP 서버 — POST /api/v1/moavi/mcp  (Model Context Protocol, Streamable HTTP · 상태 없음 · JSON 응답)
//
//  외부 AI(Claude Desktop·Claude Code·Gemini CLI·Open WebUI·사내 에이전트 등)가 MOAVI 를 조회하는 입구
//   - 도구: AI 운영 도우미와 같은 조회 전용 도구(lib/moavi/ai/tools.ts) 중 scopes 가 있는 것만 — 제어·변경 도구 없음
//   - 보안 정책(엔진이 판단, 읽기는 lib/moavi/mcp/policy.ts): 서버 끄기, 접속 대역(기본 내부망만), 토큰별 허용 IP, 바꾸는 작업 끄기, 알림 메일
//   - 인증: MOAVI MCP 토큰만 (Authorization: Bearer mvt_…, 설정 > MCP 연동 > MOAVI MCP 서버에서 발급, 확인은 엔진 + lib/moavi/mcp/tokens.ts)
//     브라우저 로그인 세션은 받지 않음 (CSRF 방지). proxy 는 이 경로를 공개 API 로 두고(rebrand-moavi.py) 인증은 여기서
//   - 권한: 토큰을 발급한 관리자의 MOAVI 권한 + 토큰에 고른 조회 범위(도구마다 scopes 가 모두 있어야 목록에 보이고 호출됨)
//   - 감사: 도구 호출마다 감사 로그 (resourceType moavi_mcp, 토큰 이름) / 거절도 기록
//   - GET(서버 → 클라이언트 SSE 스트림)·DELETE(세션 종료)는 쓰지 않음 → 405 (MCP 규격상 허용)
//  지원 메서드: initialize · ping · tools/list · tools/call · notifications/* (일괄 요청 배열도 받음)
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/mcp/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { audit } from "@/lib/audit"
import { TOOLS, TOOL_MAP, toolResultText, type ToolDef } from "@/lib/moavi/ai/tools"
import { MCP_TOKEN_TENANT, verifyMcpTokenViaEngine, type McpToken } from "@/lib/moavi/mcp/tokens"
import { runAsMcpActor } from "@/lib/moavi/mcp/actor"
import { OP_SCOPES, requestIp } from "@/lib/moavi/mcp/policy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 120

const PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"]   // 앞이 최신
const MAX_BATCH = 20
const RESULT_MAX = 24_000

type RpcId = string | number | null
type Rpc = { jsonrpc?: string; id?: RpcId; method?: string; params?: any }

const ok = (id: RpcId, result: any) => ({ jsonrpc: "2.0", id, result })
const fail = (id: RpcId, code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } })

function instructions(en: boolean) {
  return en
    ? "MOAVI virtualization management (Proxmox VE based). Read-only tools: infrastructure summary, nodes, VMs, storage, backups, alerts, GPUs, server hardware (BMC). Call infra_summary first for an overview. Nothing can ever be deleted. With deploy:request you may file VM creation requests (deploy_options → deploy_plan → deploy_request); with deploy:run you may approve them (deploy_approve); with vm:operate you may start/stop/reboot, snapshot and migrate VMs. Every changing tool works in two steps: call without confirm to preview, show it to the user, and call again with confirm=true only after the user clearly approves."
    : "MOAVI 가상화 관리(Proxmox VE 기반) 조회 도구입니다. 인프라 요약·노드·가상서버·스토리지·백업·경보·GPU·서버 하드웨어(BMC). 전체 상태는 infra_summary 를 먼저 호출하세요. 삭제는 어떤 경우에도 할 수 없습니다. deploy:request 범위로 VM 생성 요청(deploy_options → deploy_plan → deploy_request), deploy:run 으로 승인·실행(deploy_approve), vm:operate 로 시작·종료·재시작·스냅숏·이동을 할 수 있습니다. 바꾸는 도구는 모두 두 단계: confirm 없이 불러 미리보기를 사용자에게 보여 주고, 사용자가 분명히 승인한 뒤에만 confirm=true 로 다시 호출하세요."
}

/** 토큰이 이 도구의 범위를 모두 가졌는지 — 보안 정책에서 '바꾸는 작업 허용'을 끄면 vm:operate·deploy:run 도구는 숨김 */
let opsOn = true
function allowed(t: ToolDef, tok: McpToken) {
  if (!opsOn && t.scopes?.some(s => OP_SCOPES.includes(s))) return false
  return !!t.scopes?.length && t.scopes.every(s => tok.scopes.includes(s))
}

function toolInfo(t: ToolDef, en: boolean) {
  return {
    name: t.name,
    title: t.label({}, en),
    description: t.description,
    inputSchema: t.parameters,
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  }
}

async function handle(msg: Rpc, tok: McpToken, en: boolean, version: string): Promise<any | null> {
  const id: RpcId = msg?.id ?? null
  const isNotification = msg?.id === undefined
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    return isNotification ? null : fail(id, -32600, "Invalid Request")
  }
  if (isNotification) return null   // notifications/initialized, notifications/cancelled … 응답 없음

  switch (msg.method) {
    case "initialize": {
      const asked = String(msg.params?.protocolVersion || "")
      return ok(id, {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "moavi", title: "MOAVI", version },
        instructions: instructions(en),
      })
    }
    case "ping":
      return ok(id, {})
    case "tools/list":
      return ok(id, { tools: TOOLS.filter(t => allowed(t, tok)).map(t => toolInfo(t, en)) })
    case "tools/call": {
      const name = String(msg.params?.name || "")
      const args = msg.params?.arguments && typeof msg.params.arguments === "object" ? msg.params.arguments : {}
      const tool = TOOL_MAP.get(name)
      if (!tool || !tool.scopes?.length) return fail(id, -32602, `Unknown tool: ${name}`)
      if (!allowed(tool, tok)) {
        return ok(id, { isError: true, content: [{ type: "text", text: en ? `This MCP token lacks the scope(s) ${tool.scopes.join(", ")} required by ${name}` : `이 MCP 토큰에는 ${name} 에 필요한 범위(${tool.scopes.join(", ")})가 없습니다` }] })
      }
      const actor = { userId: tok.createdBy, tenantId: MCP_TOKEN_TENANT, tokenId: tok.id }
      let result: any
      let failed = false
      try {
        result = await runAsMcpActor(actor, () => tool.run({ userId: actor.userId, tenantId: actor.tenantId, en, email: tok.createdByEmail, via: "mcp", viaName: tok.name }, args))
        failed = !!result?.error
      } catch (e: any) {
        failed = true
        result = { error: String(e?.message || e).slice(0, 300) }
      }
      await audit({
        action: "read",
        category: "system",
        resourceType: "moavi_mcp",
        resourceId: tok.id,
        resourceName: tok.name,
        userId: tok.createdBy,
        userEmail: tok.createdByEmail,
        status: failed ? "failure" : "success",
        details: { tool: name, arguments: JSON.stringify(args).slice(0, 300) },
      }).catch(() => {})
      return ok(id, { isError: failed, content: [{ type: "text", text: toolResultText(result, RESULT_MAX) }] })
    }
    default:
      return fail(id, -32601, `Method not found: ${msg.method}`)
  }
}

const lastDenyAudit = new Map<string, number>()

async function handlePost(req: Request) {
  // 1. MOAVI MCP 토큰
  // 실제 접속 IP — MOAVI nginx 의 X-Real-IP (클라이언트가 넣은 X-Forwarded-For 앞쪽 값은 믿지 않음)
  const ip = requestIp(req)
  //  토큰 저장·정책·요청 한도·알림은 MOAVI 엔진(engine-separation.md 5b-2), 발급자 확인은 여기 (lib/moavi/mcp/tokens.ts)
  //  JSON-RPC 처리와 도구 실행은 여기서 (도구가 발급자의 MOAVI 권한으로 조회 API 를 부름)
  const auth = await verifyMcpTokenViaEngine(req.headers.get("authorization"), ip)
  if (!auth.ok) {
    // 토큰이 확인된 뒤의 거절(발급자 권한 상실·요청 한도)만 기록 — 아무나 보내는 잘못된 토큰으로 감사 로그가 넘치지 않게
    //   요청 한도 초과는 토큰별 1분에 한 번만
    const key = `${auth.status}:${(req.headers.get("authorization") || "").slice(7, 20)}`
    const quiet = auth.status === 429 && Date.now() - (lastDenyAudit.get(key) || 0) < 60_000
    if (auth.status === 429 && !quiet) lastDenyAudit.set(key, Date.now())
    if (auth.status !== 401 && !quiet) await audit({
      action: "read", category: "system", resourceType: "moavi_mcp", status: "failure",
      errorMessage: auth.error, details: { httpStatus: auth.status },
    }).catch(() => {})
    const h: Record<string, string> = { "WWW-Authenticate": 'Bearer realm="moavi-mcp"' }
    if (auth.retryAfter) h["Retry-After"] = String(auth.retryAfter)
    return NextResponse.json({ error: auth.error }, { status: auth.status, headers: h })
  }
  const tok = auth.token!
  opsOn = auth.policy?.allowOps !== false

  // 2. DNS rebinding 방지: 브라우저 Origin 이 있으면 같은 호스트만
  const origin = req.headers.get("origin")
  if (origin) {
    let same = false
    try { same = new URL(origin).host === (req.headers.get("x-forwarded-host") || req.headers.get("host")) } catch {}
    if (!same) return NextResponse.json({ error: "Origin not allowed" }, { status: 403 })
  }

  // 3. JSON-RPC
  let body: any
  try {
    body = await req.json()
  } catch {
    return NextResponse.json(fail(null, -32700, "Parse error"), { status: 400 })
  }
  const en = /^en\b/i.test(req.headers.get("accept-language") || "")
  const version = ["", "dev"].includes(process.env.NEXT_PUBLIC_APP_VERSION || "") ? "dev" : String(process.env.NEXT_PUBLIC_APP_VERSION)
  const headersOut = { "RateLimit-Remaining": String(auth.remaining ?? 0) }

  if (Array.isArray(body)) {
    if (!body.length || body.length > MAX_BATCH) return NextResponse.json(fail(null, -32600, "Invalid Request"), { status: 400 })
    const out = (await Promise.all(body.map(m => handle(m, tok, en, version)))).filter(Boolean)
    return out.length ? NextResponse.json(out, { headers: headersOut }) : new Response(null, { status: 202, headers: headersOut })
  }
  const out = await handle(body, tok, en, version)
  return out ? NextResponse.json(out, { headers: headersOut }) : new Response(null, { status: 202, headers: headersOut })
}

const notAllowed = () => NextResponse.json({ error: "Method not allowed (POST only)" }, { status: 405, headers: { Allow: "POST" } })
export const GET = notAllowed
export const DELETE = withAudit({ category: "system", action: "ai.action", resourceType: "moavi_mcp" }, notAllowed)

export const POST = withAudit({ category: "system", action: "ai.action", resourceType: "moavi_mcp" }, handlePost)
