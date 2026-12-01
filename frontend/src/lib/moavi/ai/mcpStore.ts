// MOAVI — 외부 MCP 서버 등록 정보 (settings 'moavi_mcp_servers', provider 테넌트)
//  토큰은 encryptSecret 으로 암호화 저장, 화면·API 로 돌려주지 않음
//  allowedTools: 관리자가 허용한 도구만 AI 에 제공 (빈 목록이면 아무것도 제공하지 않음)
//  adminOnly: true 면 설정 관리 권한이 있는 사용자의 대화에서만 사용 (외부 데이터는 MOAVI 권한 필터가 적용되지 않으므로 기본 true)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ai/ 로 복사합니다. 수정은 moavi/overlay 에서.

import crypto from "crypto"

import { getSetting, setSetting } from "@/lib/db/settings"
import { decryptSecret, encryptSecret } from "@/lib/crypto/secret"

import { isBlockedTool, McpSession, type McpTool } from "./mcpClient"
import { bi } from "@/lib/moavi/i18n"

export const MCP_SETTING_KEY = "moavi_mcp_servers"
export const MCP_TENANT = "default"
const MAX_SERVERS = 30
const TOOLS_CACHE_MS = 5 * 60_000

export type McpServer = {
  id: string
  name: string
  url: string
  headerName: string
  tokenEnc: string | null
  enabled: boolean
  adminOnly: boolean
  allowedTools: string[]
  description?: string
}

export type McpServerPublic = Omit<McpServer, "tokenEnc"> & { hasToken: boolean }

export async function listMcpServers(): Promise<McpServer[]> {
  const v = await getSetting<{ servers?: McpServer[] }>(MCP_SETTING_KEY, MCP_TENANT)
  return Array.isArray(v?.servers) ? v!.servers! : []
}

async function save(servers: McpServer[]) {
  await setSetting(MCP_SETTING_KEY, MCP_TENANT, { servers })
  toolCache.clear()
}

export const mcpPublic = (s: McpServer): McpServerPublic => {
  const { tokenEnc, ...rest } = s
  return { ...rest, hasToken: !!tokenEnc }
}

export function mcpSession(s: Pick<McpServer, "url" | "headerName" | "tokenEnc">) {
  return new McpSession({ url: s.url, headerName: s.headerName, token: s.tokenEnc ? decryptSecret(s.tokenEnc) : undefined })
}

type Input = Partial<Omit<McpServer, "id" | "tokenEnc">> & { token?: string; clearToken?: boolean }

function clean(input: Input, prev?: McpServer): Omit<McpServer, "id"> {
  const name = String(input.name ?? prev?.name ?? "").trim().slice(0, 60)
  const url = String(input.url ?? prev?.url ?? "").trim()
  if (!name) throw bi("이름을 입력하세요", "Enter a name")
  if (!/^https?:\/\/[^\s]+$/i.test(url)) throw bi("MCP 서버 주소는 http(s):// 로 시작해야 합니다", "The MCP server URL must start with http(s)://")
  const headerName = String(input.headerName ?? prev?.headerName ?? "Authorization").trim() || "Authorization"
  if (!/^[A-Za-z0-9-]{1,60}$/.test(headerName)) throw bi("인증 헤더 이름이 올바르지 않습니다", "Invalid auth header name")
  const token = typeof input.token === "string" && input.token !== "" ? input.token : null
  return {
    name,
    url,
    headerName,
    tokenEnc: input.clearToken ? null : token ? encryptSecret(token) : prev?.tokenEnc ?? null,
    enabled: input.enabled ?? prev?.enabled ?? true,
    adminOnly: input.adminOnly ?? prev?.adminOnly ?? true,
    allowedTools: Array.isArray(input.allowedTools) ? input.allowedTools.map(String).slice(0, 200) : prev?.allowedTools ?? [],
    description: String(input.description ?? prev?.description ?? "").slice(0, 200),
  }
}

export async function addMcpServer(input: Input) {
  const servers = await listMcpServers()
  if (servers.length >= MAX_SERVERS) throw bi(`최대 ${MAX_SERVERS}개까지 등록할 수 있습니다`, `Up to ${MAX_SERVERS} servers can be registered`)
  const s: McpServer = { id: crypto.randomUUID(), ...clean(input) }
  await save([...servers, s])
  return s
}

export async function updateMcpServer(id: string, input: Input) {
  const servers = await listMcpServers()
  const i = servers.findIndex(x => x.id === id)
  if (i < 0) throw bi("등록 정보를 찾지 못했습니다", "Registration not found")
  servers[i] = { id, ...clean(input, servers[i]) }
  await save(servers)
  return servers[i]
}

export async function removeMcpServer(id: string) {
  await save((await listMcpServers()).filter(x => x.id !== id))
}

/** 연결 시험: 입력값(토큰을 비워 두면 기존 값)으로 도구 목록 조회 */
export async function probeMcp(input: Input, id?: string) {
  const prev = id ? (await listMcpServers()).find(x => x.id === id) : undefined
  const c = clean({ name: input.name || "test", ...input }, prev)
  const sess = mcpSession(c)
  try {
    const info = await sess.init()
    const tools = await sess.listTools()
    return { ...info, tools: tools.map(t => ({ name: t.name, description: (t.description || "").slice(0, 300), readOnly: t.annotations?.readOnlyHint === true, blocked: isBlockedTool(t) })) }
  } finally {
    sess.close()
  }
}

// ---------- AI 에 제공할 외부 도구 목록 (캐시) ----------
const toolCache = new Map<string, { at: number; tools: McpTool[] }>()

export async function serverTools(s: McpServer): Promise<McpTool[]> {
  const hit = toolCache.get(s.id)
  if (hit && Date.now() - hit.at < TOOLS_CACHE_MS) return hit.tools
  const sess = mcpSession(s)
  try {
    await sess.init()
    // 허용 목록에 있어도 삭제 계열은 빼고 줌 (예전에 허용해 둔 것 포함)
    const tools = (await sess.listTools()).filter(t => s.allowedTools.includes(t.name) && !isBlockedTool(t))
    toolCache.set(s.id, { at: Date.now(), tools })
    return tools
  } finally {
    sess.close()
  }
}
