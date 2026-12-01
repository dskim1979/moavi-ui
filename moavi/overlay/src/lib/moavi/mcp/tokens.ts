// MOAVI MCP 서버 접속 토큰 확인 — 저장·발급·폐기·정책·요청 한도·알림은 MOAVI 엔진 (/moavi/ai/mcp-tokens · /moavi/mcp/auth)
//  - 형식: mvt_<앞 8자>_<비밀 40자> (엔진이 발급, 저장은 SHA-256 해시와 앞 8자만)
//  - 권한: 발급한 관리자의 MOAVI 권한 그대로(노드·VM 조회 권한 필터) + 토큰에 고른 조회 범위(scopes)
//    발급자가 비활성·삭제되거나 설정 관리 권한을 잃으면 토큰도 즉시 거절 — 사용자 표·RBAC 가 frontend 에 있어 여기서 판단
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/mcp/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { prisma } from "@/lib/db/prisma"
import { hasPermission, PERMISSIONS } from "@/lib/rbac"

import type { McpPolicy } from "./policy"

export const MCP_TOKEN_TENANT = "default"

/** 토큰 형식 — Authorization: Bearer mvt_<앞 8자>_<비밀> */
export const MCP_TOKEN_PREFIX = "mvt_"
export const MCP_TOKEN_PATTERN = /^Bearer\s+(mvt_([A-Za-z0-9_-]{8})_[A-Za-z0-9_-]{20,})$/

/** 토큰 조회 범위 → 쓸 수 있는 도구 (lib/moavi/ai/tools.ts 의 scopes 와 같은 이름) */
//  deploy:request — VM 생성 '요청'만 / deploy:run — 배포 요청 승인·실행 / vm:operate — VM 시작·종료·재시작·스냅숏 만들기·이동
export const MCP_SCOPES = ["nodes:read", "vms:read", "storage:read", "backups:read", "alerts:read", "deploy:request", "deploy:run", "vm:operate"] as const

export type McpToken = {
  id: string
  name: string
  prefix: string
  scopes: string[]
  createdAt: string
  createdBy: string        // 발급자 userId — 도구는 이 사용자의 권한으로 실행
  createdByEmail?: string
  expiresAt?: string | null
  lastUsedAt?: string | null
  lastUsedIp?: string | null
  allowedIps?: string[]
}

// 평평한 타입: 프로젝트 tsconfig 가 strict:false 라 ok 로 갈라 놓은 유니언 타입이 좁혀지지 않음 (원 코드 lib/auth/principal.ts 와 같은 이유)
export type McpAuth = { ok: boolean; token?: McpToken; remaining?: number; status?: number; error?: string; retryAfter?: number; policy?: McpPolicy }

/** 발급자: 아직 있고, 켜져 있고, 설정 관리 권한이 있어야 함 (통과면 null) */
export async function issuerDenied(t: Pick<McpToken, "createdBy">): Promise<McpAuth | null> {
  const user = await prisma.user.findUnique({ where: { id: t.createdBy }, select: { id: true, enabled: true } }).catch(() => null)
  if (!user || user.enabled === false) return { ok: false, status: 403, error: "The administrator who issued this token is disabled or deleted" }
  if (!(await hasPermission({ userId: t.createdBy, permission: PERMISSIONS.ADMIN_SETTINGS, tenantId: MCP_TOKEN_TENANT }).catch(() => false))) {
    return { ok: false, status: 403, error: "The administrator who issued this token no longer has settings permission" }
  }
  return null
}

/**
 * Authorization: Bearer mvt_… 확인 (moavi/docs/engine-separation.md 5b-2):
 *  1) 엔진: 정책·접속 대역·해시·만료·토큰별 허용 IP (/moavi/mcp/auth)  2) 여기: 발급자 상태(사용자 표·RBAC)
 *  3) 엔진: 요청 한도·마지막 사용·처음 보는 IP 알림 (/moavi/mcp/auth/admit)
 *  엔진이 거절하거나(라이선스 등) 닿지 않으면 그 상태(403) 또는 503 으로 거절
 */
export async function verifyMcpTokenViaEngine(authorization: string | null, ip?: string | null): Promise<McpAuth> {
  const call = async (path: string, body: unknown): Promise<McpAuth> => {
    try {
      const { engineFetch } = await import("@/lib/moavi/engineProxy")
      const res = await engineFetch("POST", path, body, 30_000)
      const j: any = await res.json().catch(() => null)
      if (!res.ok) return { ok: false, status: res.status === 403 ? 403 : 503, error: String(j?.error || `MOAVI engine ${res.status}`) }
      return j || { ok: false, status: 503, error: "MOAVI engine returned no answer" }
    } catch {
      return { ok: false, status: 503, error: "MOAVI engine unavailable" }
    }
  }
  const first = await call("/moavi/mcp/auth", { authorization, ip: ip || null })
  if (!first.ok || !first.token) return first
  const denied = await issuerDenied(first.token)
  if (denied) return denied
  const second = await call("/moavi/mcp/auth/admit", { tokenId: first.token.id, ip: ip || null })
  if (!second.ok) return second
  return { ok: true, token: first.token, remaining: second.remaining, policy: first.policy }
}
