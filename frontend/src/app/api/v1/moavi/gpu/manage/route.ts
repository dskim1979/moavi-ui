// MOAVI GPU 관리 API — /api/v1/moavi/gpu/manage (패스스루·vGPU 할당과 해제)
//
//   GET    ?connId&node&pciId   vGPU 프로필(남은 수)·이 GPU 를 가리키는 매핑·할당 대상 VM 목록
//   POST   { connId, node, pciId, vmid, mode: "passthrough" | "vgpu", profile? }   할당
//   DELETE ?connId&node&vmid&slot                                                  해제 (GPU 를 가리키는 hostpciN 만)
//
//  - PVE 조회·리소스 매핑·VM 설정 변경·감사는 MOAVI 엔진이 함 (moavi/docs/engine-separation.md 5b-1)
//  - 여기서는 권한만: 대상 VM 의 vm.config.hardware, 매핑 생성은 연결 관리, 기본(provider) 테넌트만
//  - 메시지 언어: 화면 언어(NEXT_LOCALE)가 English 면 영문
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/gpu/manage/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { requireFeature } from "@/lib/auth/requireEnterprise"
import { MOAVI_ENTERPRISE_FEATURE } from "@/lib/moavi/edition"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { buildVmResourceId, checkPermission, checkPermissions, filterVmsByPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"
import { engineJson, engineRelay } from "@/lib/moavi/engineProxy"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

const PROVIDER_TENANT = "default"

const bad = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status })
type Tr = ReturnType<typeof pick>
// 엔진이 없으면 503 (ENGINE_UNAVAILABLE), 그 밖에는 500
const fail = (e: any, en: boolean) => NextResponse.json({ error: errText(e, en), ...(e?.code ? { code: e.code } : {}) }, { status: e?.status === 503 ? 503 : 500 })

async function providerOnly(t: Tr) {
  if ((await getCurrentTenantId()) !== PROVIDER_TENANT) {
    return bad(t("GPU 할당은 기본(provider) 테넌트에서만 할 수 있습니다", "GPU assignment is only available in the default (provider) tenant"), 403)
  }
  return null
}

// ---------------------------------------------------------------- 조회
export async function GET(req: NextRequest) {
  const en = requestIsEnglish(req)
  const t = pick(en)
  const unlicensed = await requireFeature(MOAVI_ENTERPRISE_FEATURE)   // Enterprise 전용
  if (unlicensed) return unlicensed
  try {
    const q = req.nextUrl.searchParams
    const connId = q.get("connId") || ""
    const node = q.get("node") || ""
    const pciId = q.get("pciId") || ""
    if (!connId || !node || !pciId) return bad(t("connId, node, pciId 가 필요합니다", "connId, node and pciId are required"))

    const denied = await checkPermission(PERMISSIONS.NODE_VIEW, "node", `${connId}:${node}`)
    if (denied) return denied
    const session = await getServerSession(authOptions)
    const userId = (session as any)?.user?.id
    const tenantId = (session as any)?.user?.tenantId || PROVIDER_TENANT

    // 할당 대상 VM 은 VM 권한으로 거르므로 후보를 먼저 묻고 거른 vmid 목록을 넘김 (헤더 크기 때문에 vmid 만, 사용자를 모르면 null = 거르지 않음)
    let allowedVms: string[] | null = null
    if (userId) {
      const sc = await engineJson<{ vms?: { connId: string; node: string; type: string; vmid: string }[] }>(
        "GET", `/moavi/gpu/manage/vms?connId=${encodeURIComponent(connId)}&node=${encodeURIComponent(node)}`,
      )
      allowedVms = (await filterVmsByPermission(userId, sc?.vms || [], PERMISSIONS.VM_CONFIG_HARDWARE, tenantId)).map(v => String(v.vmid))
    }
    return engineRelay(req, "/moavi/gpu/manage", {
      en,
      allowedVms,
      canManageMappings: !(await checkPermission(PERMISSIONS.CONNECTION_MANAGE, "connection", connId)),
      provider: (await getCurrentTenantId()) === PROVIDER_TENANT,
    })
  } catch (e: any) {
    return fail(e, en)
  }
}

// ---------------------------------------------------------------- 할당
async function handlePost(req: NextRequest) {
  const en = requestIsEnglish(req)
  const t = pick(en)
  const unlicensed = await requireFeature(MOAVI_ENTERPRISE_FEATURE)   // Enterprise 전용
  if (unlicensed) return unlicensed
  try {
    // 입력·테넌트·VM 권한을 확인한 뒤 엔진으로 (본문은 복사본에서 읽음 — 원래 본문은 엔진에 그대로 넘김)
    //  매핑을 만들 권한(연결 관리)도 여기서 판단해 넘김
    const b = await req.clone().json().catch(() => null)
    const connId = String(b?.connId || "")
    const node = String(b?.node || "")
    const vmid = Number(b?.vmid)
    if (!connId || !node || !String(b?.pciId || "") || !Number.isInteger(vmid) || vmid <= 0) return bad(t("connId, node, pciId, vmid, mode 가 필요합니다", "connId, node, pciId, vmid and mode are required"))
    const notProvider = await providerOnly(t)
    if (notProvider) return notProvider
    const denied = await checkPermissions([PERMISSIONS.VM_VIEW, PERMISSIONS.VM_CONFIG_HARDWARE], "vm", buildVmResourceId(connId, node, "qemu", String(vmid)))
    if (denied) return denied
    return engineRelay(req, "/moavi/gpu/manage", {
      en,
      canManageMappings: !(await checkPermission(PERMISSIONS.CONNECTION_MANAGE, "connection", connId)),
    })
  } catch (e: any) {
    return fail(e, en)
  }
}

// ---------------------------------------------------------------- 해제
async function handleDelete(req: NextRequest) {
  const en = requestIsEnglish(req)
  const t = pick(en)
  const unlicensed = await requireFeature(MOAVI_ENTERPRISE_FEATURE)   // Enterprise 전용
  if (unlicensed) return unlicensed
  try {
    const q = req.nextUrl.searchParams
    const connId = q.get("connId") || ""
    const node = q.get("node") || ""
    const vmid = Number(q.get("vmid"))
    const slot = q.get("slot") || ""
    if (!connId || !node || !Number.isInteger(vmid) || vmid <= 0 || !/^hostpci\d+$/.test(slot)) return bad(t("connId, node, vmid, slot 이 필요합니다", "connId, node, vmid and slot are required"))

    const notProvider = await providerOnly(t)
    if (notProvider) return notProvider
    const denied = await checkPermissions([PERMISSIONS.VM_VIEW, PERMISSIONS.VM_CONFIG_HARDWARE], "vm", buildVmResourceId(connId, node, "qemu", String(vmid)))
    if (denied) return denied
    return engineRelay(req, "/moavi/gpu/manage", { en })
  } catch (e: any) {
    return fail(e, en)
  }
}

export const POST = withAudit({ category: "nodes", resourceType: "moavi_gpu" }, handlePost)

export const DELETE = withAudit({ category: "nodes", resourceType: "moavi_gpu" }, handleDelete)
