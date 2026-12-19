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

/** 국가용 ③ — BMC 주소의 인증서 확인 관문 (lib/moavi/peertls/gate.ts, 409 TLS_UNTRUSTED 면 화면이 지문을 보여 줌) */
async function bmcTlsGate(req: Request, body: any): Promise<Response | null> {
  const host = String(body?.host || "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "")
  if (!host) return null
  const { connectionTlsGate } = await import("@/lib/moavi/peertls/gate")
  // '인증서 검증 안 함'(기본 켜짐)이면 예전처럼 바로 — 안에서 처음 본 인증서를 자동 고정 + 확인 필요 알림
  return connectionTlsGate({ url: `https://${host}`, type: "bmc", fingerprint: body?.tlsFingerprint, label: String(body?.name || "") || `BMC ${host}`, en: requestIsEnglish(req), insecure: body?.insecureTLS !== false })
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
  // 국가용 ③ — BMC 인증서: 공인·등록 CA 가 아니면 지문을 확인받아 고정 (시험·저장 모두, 자동 연결은 제외)
  if (action !== "automatch") {
    const gate = await bmcTlsGate(req, body)
    if (gate) {
      if (action === "test" || action === "diagnose") {
        const j = await gate.json()
        return NextResponse.json({ ok: false, ...j }, { status: 200 })
      }
      return gate
    }
  }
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
        : /certificate|self.signed|CERT|TLS_UNTRUSTED|인증서/i.test(String(e?.cause?.code || e?.code || e?.message)) ? t("BMC 인증서를 신뢰할 수 없습니다 — 설정 > 접속 · 인증서 > 서버 인증서에서 확인하세요", "The BMC certificate is not trusted — review it in Settings > Access & certificates > Server certificates")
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
    const body = await req.json().catch(() => ({}))
    if (body?.host !== undefined) { // 국가용 ③ 주소가 바뀌면 인증서 다시 확인
      const gate = await bmcTlsGate(req, body)
      if (gate) return gate
    }
    const s = await updateServer(id, body)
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
  // 국가용 ③ — 이 BMC 주소의 고정 인증서도 지움 (다시 등록하면 다시 확인)
  if (s) await (async () => {
    const { removePin, targetOfUrl } = await import("@/lib/moavi/peertls/trust")
    const { sessionEmail } = await import("@/lib/moavi/peertls/gate")
    const t = targetOfUrl(`https://${s.host.replace(/^https?:\/\//i, "")}`, 443)
    await removePin(t.host, t.port, (await sessionEmail()) || "unknown")
  })().catch(() => {})
  if (s) await audit({ action: "delete", category: "settings", resourceType: "moavi_bmc", resourceId: id, resourceName: s.name })
  return NextResponse.json({ ok: true })
}

export const POST = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handlePost)

export const PUT = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handlePut)

export const DELETE = withAudit({ category: "nodes", resourceType: "moavi_bmc_server" }, handleDelete)
