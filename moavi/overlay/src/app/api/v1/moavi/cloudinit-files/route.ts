// MOAVI 초기 설정 파일 목록 — GET /api/v1/moavi/cloudinit-files?connectionId=…&node=…
//  Proxmox 스니펫 저장소에 관리자가 올려 둔 cloud-init 파일 이름만 돌려줌 (내용은 주지 않음). 관리(provider) 테넌트만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/cloudinit-files/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { NextResponse } from "next/server"

import { getConnectionById } from "@/lib/connections/getConnection"
import { listInitFiles } from "@/lib/moavi/cloudInitFile"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { requireProviderTenant } from "@/lib/tenant"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

export async function GET(req: Request) {
  const refused = await requireProviderTenant()
  if (refused) return refused

  const { searchParams } = new URL(req.url)
  const connectionId = searchParams.get("connectionId") || ""
  const node = searchParams.get("node") || ""
  if (!connectionId || !/^[A-Za-z0-9][A-Za-z0-9-]{0,62}$/.test(node)) {
    return NextResponse.json({ error: "connectionId and node are required" }, { status: 400 })
  }

  const denied = await checkPermission(PERMISSIONS.STORAGE_VIEW, "connection", connectionId)
  if (denied) return denied

  try {
    return NextResponse.json({ data: await listInitFiles(await getConnectionById(connectionId), node) })
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Failed to list cloud-init files" }, { status: 502 })
  }
}
