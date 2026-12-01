// MOAVI 하드웨어(BMC) 등록 관리 — /api/v1/moavi/hardware/servers
//   GET                 목록 (비밀번호 제외)
//   POST                등록            (본문 name, host, username, password, insecureTLS, connId?, node?)
//   POST ?action=test   연결 시험       (저장하지 않음, id 를 주면 비워 둔 비밀번호는 기존 값 사용)
//                       + 노드 자동 연결 후보 match (lib/moavi/bmc/match.ts — 노드에서 UUID·일련번호·BMC IP 를 SSH 로 확인)
//   POST ?action=diagnose  Redfish 진단 — 이 BMC 가 저장 장치·NIC·로그를 어디에 두는지 (조회만, 저장하지 않음)
//   POST ?action=automatch  등록된 모든 BMC 의 연결 노드를 자동으로 맞춰 저장 (찾은 것만 바꿈)
//   PUT ?id=            수정 (비밀번호를 비워 두면 유지)
//   DELETE ?id=         삭제
//  권한: provider 테넌트의 설정 관리 권한
//  오류 문구: 화면 언어(NEXT_LOCALE)가 English 면 영문
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hardware/servers/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextRequest, NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { audit } from "@/lib/audit"
import { diagnoseRedfish, readHardware } from "@/lib/moavi/bmc/redfish"
import { matchNode, nodeIdentities } from "@/lib/moavi/bmc/match"
import { statusOf } from "@/lib/moavi/bmc/status"
import { addServer, BMC_TENANT, listServers, removeServer, targetFromInput, toPublic, updateServer } from "@/lib/moavi/bmc/store"
import { biText, errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(req: Request) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== BMC_TENANT) {
    const t = pick(requestIsEnglish(req))
    return NextResponse.json({ error: t("하드웨어(BMC) 관리는 기본(provider) 테넌트에서만 할 수 있습니다", "Hardware (BMC) management is only available in the default (provider) tenant") }, { status: 403 })
  }
  return null
}

const bad = (e: any, req: Request) => NextResponse.json({ error: errText(e, requestIsEnglish(req)) }, { status: 400 })

export async function GET(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  return NextResponse.json({ servers: (await listServers()).map(toPublic) })
}

async function handlePost(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const body = await req.json().catch(() => ({}))
  const action = req.nextUrl.searchParams.get("action")
  try {
    if (action === "diagnose") {
      const en = requestIsEnglish(req)
      const d = await diagnoseRedfish(await targetFromInput(body, body?.id || undefined))
      return NextResponse.json({ ok: true, ...d, rows: d.rows.map(r => ({ ...r, label: biText(r.label, en) })) })
    }
    if (action === "test") {
      const hw = await readHardware(await targetFromInput(body, body?.id || undefined))
      const ids = await nodeIdentities(!!body?.refreshNodes).catch(() => [])
      const match = matchNode(ids, { host: String(body?.host || ""), uuid: hw.uuid, serial: hw.serial })
      return NextResponse.json({
        ok: true, vendor: hw.vendor, manufacturer: hw.manufacturer, model: hw.model, serial: hw.serial, health: hw.health,
        match, nodes: { total: ids.length, ssh: ids.filter(x => x.ssh).length },
      })
    }
    if (action === "automatch") {
      const ids = await nodeIdentities(true)
      const results = []
      for (const s of await listServers()) {
        const st = await statusOf(s, 0)
        const m = st.status ? matchNode(ids, { host: s.host, uuid: st.status.uuid, serial: st.status.serial }) : null
        const changed = !!m && (m.connId !== s.connId || m.node !== s.node)
        if (changed) {
          await updateServer(s.id, { connId: m!.connId, node: m!.node })
          await audit({ action: "update", category: "settings", resourceType: "moavi_bmc", resourceId: s.id, resourceName: s.name, details: { autoMatch: m!.by, connId: m!.connId, node: m!.node } })
        }
        results.push({ id: s.id, name: s.name, match: m, changed, reachable: !!st.status })
      }
      return NextResponse.json({ ok: true, results, nodes: { total: ids.length, ssh: ids.filter(x => x.ssh).length } })
    }
    const s = await addServer(body)
    await audit({ action: "create", category: "settings", resourceType: "moavi_bmc", resourceId: s.id, resourceName: s.name, details: { host: s.host, username: s.username } })
    return NextResponse.json({ server: toPublic(s) }, { status: 201 })
  } catch (e: any) {
    if (action === "test" || action === "diagnose") {
      const t = pick(requestIsEnglish(req))
      const msg = e?.name === "TimeoutError" ? t("BMC 응답 시간 초과 (주소·방화벽 443 확인)", "BMC timed out (check the address and firewall port 443)")
        : e?.cause?.code === "ECONNREFUSED" ? t("BMC 연결 거부 (주소·포트 확인)", "BMC refused the connection (check the address and port)")
        : /certificate|self.signed|CERT/i.test(String(e?.cause?.code || e?.message)) ? t("BMC 인증서 검증 실패 — '인증서 검증 안 함'을 켜거나 신뢰할 수 있는 인증서를 설치하세요", "BMC certificate check failed — turn on 'Skip certificate check' or install a trusted certificate")
        : errText(e, requestIsEnglish(req))
      return NextResponse.json({ ok: false, error: msg }, { status: 200 })
    }
    return bad(e, req)
  }
}

async function handlePut(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get("id") || ""
  try {
    const s = await updateServer(id, await req.json().catch(() => ({})))
    await audit({ action: "update", category: "settings", resourceType: "moavi_bmc", resourceId: s.id, resourceName: s.name, details: { host: s.host, username: s.username } })
    return NextResponse.json({ server: toPublic(s) })
  } catch (e: any) {
    return bad(e, req)
  }
}

async function handleDelete(req: NextRequest) {
  const denied = await guard(req)
  if (denied) return denied
  const id = req.nextUrl.searchParams.get("id") || ""
  const s = (await listServers()).find(x => x.id === id)
  await removeServer(id)
  if (s) await audit({ action: "delete", category: "settings", resourceType: "moavi_bmc", resourceId: id, resourceName: s.name })
  return NextResponse.json({ ok: true })
}

export const POST = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handlePost)

export const PUT = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handlePut)

export const DELETE = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handleDelete)
