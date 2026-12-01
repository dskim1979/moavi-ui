// MOAVI GPU 모니터링 API — GET /api/v1/moavi/gpu
//
//  탐지(각 노드 /hardware/pci)·할당(VM hostpciN 대조)·사용률(게스트 에이전트 nvidia-smi) 수집과 조립은 MOAVI 엔진이 함
//  (moavi/docs/engine-separation.md 5b-1). 여기서는 로그인·연결 범위·노드/VM 조회 권한만 판단해 넘김
//   ?fresh=1 이면 캐시를 건너뜀 (GPU 관리 화면에서 할당·해제 직후) — 쿼리는 엔진에 그대로 전달
//  사용률이 없는 사유(metricsNote)는 화면 언어(NEXT_LOCALE)에 맞춰 엔진이 한국어/영문으로 돌려줌
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/gpu/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { getPrincipal } from "@/lib/auth/principal"
import { requireFeature } from "@/lib/auth/requireEnterprise"
import { MOAVI_ENTERPRISE_FEATURE } from "@/lib/moavi/edition"
import { mcpActor } from "@/lib/moavi/mcp/actor"
import { filterNodesByPermission, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { errText, requestIsEnglish } from "@/lib/moavi/i18n"
import { allowedConnections, connMeta } from "@/lib/moavi/scope"
import { engineJson, engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const en = requestIsEnglish(req)   // 사유·오류 문구 언어 (화면 언어)
  try {
    // 로그인 세션, 또는 MOAVI MCP 서버가 같은 요청 안에서 부를 때 토큰 발급자 (lib/moavi/mcp/actor)
    const actor = mcpActor()
    const who = actor ? null : await getPrincipal()
    const session = who?.ok ? who.principal : undefined
    const principal = actor ? actor.userId : session
    if (!principal) return NextResponse.json({ error: "Not authenticated" }, { status: 401 })
    // Enterprise 전용 (AI 도구 gpu_status·MCP 도 이 함수를 거침) — lib/moavi/edition.ts
    const unlicensed = await requireFeature(MOAVI_ENTERPRISE_FEATURE)
    if (unlicensed) return unlicensed

    const tenantId = actor ? actor.tenantId : session!.tenantId
    const fresh = new URL(req.url).searchParams.get("fresh") === "1"   // 할당·해제 직후 화면 갱신용

    // 연결 범위: 대시보드 API와 같은 규칙 (provider 전체 / msp 소유 / iaas vDC) → RBAC 범위 (lib/moavi/scope.ts)
    const connections = (await allowedConnections(tenantId)).map(connMeta)

    // 노드·VM 권한이 수집한 데이터에 달려 있어 두 번 — 후보(노드·VM)를 엔진에 묻고, RBAC 로 거른 목록을 넘김
    const sc = await engineJson<{ nodes?: { connId: string; node: string }[]; vms?: { connId: string; node: string; type: string; vmid: string }[] }>(
      "POST", "/moavi/gpu/scope", { connections, fresh },
    )
    const allowedNodes = (await filterNodesByPermission(principal, sc?.nodes || [], PERMISSIONS.NODE_VIEW, tenantId)).map(n => `${n.connId}/${n.node}`)
    const allowedVms = (await filterVmsByPermission(principal, sc?.vms || [], PERMISSIONS.VM_VIEW, tenantId)).map(v => `${v.connId}/${v.vmid}`)
    return engineRelay(req, "/moavi/gpu", { en, tenantId, connections, allowedNodes, allowedVms })
  } catch (e: any) {
    // 엔진이 없으면 503 (ENGINE_UNAVAILABLE)
    return NextResponse.json({ error: errText(e, en), ...(e?.code ? { code: e.code } : {}) }, { status: e?.status === 503 ? 503 : 500 })
  }
}
