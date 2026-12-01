// MOAVI UPS 등록 관리 — /api/v1/moavi/ups/devices
//   GET                 목록 (커뮤니티 문자열 제외)
//   POST                등록            (본문 name, host, port?, community, location?)
//   POST ?action=test   연결 시험       (저장하지 않음, id 를 주면 비워 둔 커뮤니티는 기존 값 사용)
//   PUT ?id=            수정 (커뮤니티를 비워 두면 유지)
//   DELETE ?id=         삭제
//  권한: provider 테넌트의 설정 관리 권한. 조회 전용(SNMP GET) — UPS 설정을 바꾸지 않음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/ups/devices/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { audit } from "@/lib/audit"
import { readUps } from "@/lib/moavi/ups/read"
import { addUps, listUps, removeUps, UPS_TENANT, updateUps, upsPublic, upsTargetFromInput } from "@/lib/moavi/ups/store"
import { upsErrorText } from "@/lib/moavi/ups/status"
import { biText, errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== UPS_TENANT) {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t("UPS 관리는 기본(provider) 테넌트에서만 할 수 있습니다", "UPS management is only available in the default (provider) tenant") }, { status: 403 })
  }
  return null
}

const bad = (e: any, req: Request) => NextResponse.json({ error: errText(e, requestIsEnglish(req)) }, { status: 400 })

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return NextResponse.json({ devices: (await listUps()).map(upsPublic) })
}

async function handlePost(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const body = await req.json().catch(() => ({}))
  const en = requestIsEnglish(req)
  if (req.nextUrl.searchParams.get("action") === "test") {
    try {
      const st = await readUps(await upsTargetFromInput(body, body?.id || undefined))
      return NextResponse.json({ ok: true, mib: st.mib, vendor: st.vendor, model: st.model, name: st.name, health: st.health, source: st.source, chargePct: st.chargePct, issues: st.issues.map(x => biText(x, en)) })
    } catch (e: any) {
      return NextResponse.json({ ok: false, error: biText(upsErrorText(e), en) }, { status: 200 })
    }
  }
  try {
    const d = await addUps(body)
    await audit({ action: "create", category: "settings", resourceType: "moavi_ups", resourceId: d.id, resourceName: d.name, details: { host: d.host, port: d.port } })
    return NextResponse.json({ device: upsPublic(d) }, { status: 201 })
  } catch (e: any) {
    return bad(e, req)
  }
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get("id") || ""
  try {
    const d = await updateUps(id, await req.json().catch(() => ({})))
    await audit({ action: "update", category: "settings", resourceType: "moavi_ups", resourceId: d.id, resourceName: d.name, details: { host: d.host, port: d.port } })
    return NextResponse.json({ device: upsPublic(d) })
  } catch (e: any) {
    return bad(e, req)
  }
}

async function handleDelete(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get("id") || ""
  const d = (await listUps()).find(x => x.id === id)
  await removeUps(id)
  if (d) await audit({ action: "delete", category: "settings", resourceType: "moavi_ups", resourceId: id, resourceName: d.name })
  return NextResponse.json({ ok: true })
}

export const POST = withAudit({ category: "settings", resourceType: "moavi_ups" }, handlePost)

export const PUT = withAudit({ category: "settings", resourceType: "moavi_ups" }, handlePut)

export const DELETE = withAudit({ category: "settings", resourceType: "moavi_ups" }, handleDelete)
