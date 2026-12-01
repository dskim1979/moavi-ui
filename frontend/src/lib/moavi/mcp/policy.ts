// MOAVI MCP 서버 보안 정책 — 읽기 전용 (settings 'moavi_mcp_policy', provider 테넌트)
//  저장·접속 대역 검사·알림은 MOAVI 엔진 (/moavi/ai/mcp-tokens · /moavi/mcp/auth). 여기는 frontend 가 쓰는 것만:
//  allowOps     바꾸는 작업 허용 — vm:operate·deploy:run 도구 (끄면 MCP·화면 AI 운영 도우미 모두에서 막힘, ai/opsTools.ts)
//  접속 IP: MOAVI nginx 가 넣는 X-Real-IP(실제 접속 주소). 없으면 X-Forwarded-For 의 마지막 값 — 클라이언트가 넣은 앞쪽 값은 믿지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/mcp/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { getSetting } from "@/lib/db/settings"

export const MCP_POLICY_KEY = "moavi_mcp_policy"
const TENANT = "default"

export type McpPolicy = { enabled: boolean; allowOps: boolean; allowedCidrs: string[]; require2fa: boolean; notify: boolean }

const DEFAULT_POLICY: McpPolicy = { enabled: true, allowOps: true, allowedCidrs: [], require2fa: false, notify: true }

/** 바꾸는 작업 범위 — 보안 정책의 allowOps 로 끔 */
export const OP_SCOPES = ["deploy:run", "vm:operate"]

let cache: { at: number; v: McpPolicy } | null = null

export async function getMcpPolicy(): Promise<McpPolicy> {
  if (cache && Date.now() - cache.at < 5_000) return cache.v
  const v = await getSetting<Partial<McpPolicy>>(MCP_POLICY_KEY, TENANT).catch(() => null)
  const p = { ...DEFAULT_POLICY, ...(v || {}) }
  p.allowedCidrs = Array.isArray(p.allowedCidrs) ? p.allowedCidrs : []
  cache = { at: Date.now(), v: p }
  return p
}

/** 요청의 실제 접속 IP (MOAVI nginx 의 X-Real-IP, 없으면 X-Forwarded-For 마지막 값) */
export function requestIp(req: Request): string | null {
  const real = (req.headers.get("x-real-ip") || "").trim()
  if (real) return real
  const xff = (req.headers.get("x-forwarded-for") || "").split(",").map(x => x.trim()).filter(Boolean)
  return xff.length ? xff[xff.length - 1] : null
}
