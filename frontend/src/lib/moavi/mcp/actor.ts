// MOAVI MCP 서버 — 도구를 실행하는 동안의 '누구 권한으로' 정보 (요청 범위 AsyncLocalStorage)
//  MCP 요청에는 로그인 세션이 없으므로, 토큰을 확인한 MCP 라우트가 발급자(userId)를 여기에 두고 도구를 실행
//  같은 요청 안에서 부르는 MOAVI 조회 API(하드웨어·GPU)가 세션 대신 이 값을 씀. 외부 요청이 설정할 방법은 없음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/mcp/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { AsyncLocalStorage } from "async_hooks"

import { hasPermission } from "@/lib/rbac"

export type McpActor = { userId: string; tenantId: string; tokenId: string }

const store = new AsyncLocalStorage<McpActor>()

export function runAsMcpActor<T>(actor: McpActor, fn: () => Promise<T>): Promise<T> {
  return store.run(actor, fn)
}

export function mcpActor(): McpActor | undefined {
  return store.getStore()
}

/** 발급자가 이 권한을 가졌는지 (전역 범위 또는 최고 관리자) */
export async function actorCan(actor: McpActor, permission: string): Promise<boolean> {
  return hasPermission({ userId: actor.userId, permission, tenantId: actor.tenantId }).catch(() => false)
}
