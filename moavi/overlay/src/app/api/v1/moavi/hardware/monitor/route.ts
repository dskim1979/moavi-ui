// MOAVI 하드웨어(BMC) 감시·알림 API — 설정 > 하드웨어(BMC) > '하드웨어 감시·알림'
//  GET                     설정(SMTP 비밀번호 제외) + 상태(서버별 이상·최근 기록·마지막 메일) + 메일 설정 요약(설정 > 알림)
//  PUT                     설정 저장
//  POST ?action=run        지금 감시 (끝날 때까지 기다림)
//  POST ?action=test-mail  시험 메일
//  설정 관리 권한(관리자) + provider 테넌트만 — BMC 등록과 같은 범위
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/hardware/monitor/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { NextResponse } from "next/server"

import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { BMC_TENANT, listServers } from "@/lib/moavi/bmc/store"
import {
  getMonitorConfig, getMonitorState, mailSettingsFor, publicConfig, runBmcMonitor, saveMonitorConfig, sendTestMail,
} from "@/lib/moavi/bmc/monitor"
import { biText, errText, pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

async function guard(en: boolean) {
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== BMC_TENANT) {
    return NextResponse.json({ error: pick(en)("기본 테넌트에서만 설정할 수 있습니다", "Only available in the default tenant") }, { status: 403 })
  }
  return null
}

/** 화면용 상태 — 요청 언어로 문구를 고르고, 지금 등록된 서버만 */
async function view(en: boolean) {
  const [config, state, servers] = await Promise.all([getMonitorConfig(), getMonitorState(), listServers()])
  const mail = await mailSettingsFor(config)
  const ids = new Set(servers.map(s => s.id))
  return {
    config: publicConfig(config),
    state: {
      running: !!state.running,
      lastRunAt: state.lastRunAt || null,
      lastMs: state.lastMs || null,
      lastMail: state.lastMail || null,
      servers: servers.map(s => {
        const x = state.servers[s.id]
        return {
          id: s.id,
          name: s.name,
          node: s.node || null,
          checkedAt: x?.checkedAt || null,
          reachable: x ? x.reachable : null,
          health: x?.health || null,
          error: biText(x?.error, en),
          alarms: Object.values(x?.active || {}).map(a => ({ key: a.key, severity: a.severity, text: biText(a.text, en), since: a.since, notifiedAt: a.notifiedAt || null })),
          log: x?.log || [],
        }
      }),
      events: state.events.filter(e => ids.has(e.serverId) && e.kind !== "merged").slice(0, 50).map(e => ({ ...e, text: biText(e.text, en) })),
    },
    mail: {
      available: mail.available,
      enabled: mail.enabled,
      host: mail.smtp?.host || "",
      from: mail.smtp?.from || "",
      defaultRecipients: mail.recipients,
      passwordHidden: mail.passwordHidden,
      needsPassword: !!mail.smtp?.user && !mail.smtp?.password,
    },
  }
}

export async function GET(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const g = await guard(en)
    if (g) return g
    return NextResponse.json(await view(en))
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 500 })
  }
}

async function handlePut(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const g = await guard(en)
    if (g) return g
    const body = await req.json().catch(() => ({}))
    await saveMonitorConfig(body || {})
    return NextResponse.json(await view(en))
  } catch (e: any) {
    return NextResponse.json({ error: errText(e, en) }, { status: 400 })
  }
}

async function handlePost(req: Request) {
  const en = requestIsEnglish(req)
  try {
    const g = await guard(en)
    if (g) return g
    const action = new URL(req.url).searchParams.get("action")
    if (action === "run") {
      await runBmcMonitor()
      return NextResponse.json(await view(en))
    }
    if (action === "test-mail") {
      const r = await sendTestMail()
      return NextResponse.json({ ok: true, to: r.to })
    }
    return NextResponse.json({ error: "unknown action" }, { status: 400 })
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: errText(e, en) }, { status: 400 })
  }
}

export const PUT = withAudit({ category: "settings", resourceType: "moavi_hardware_monitor" }, handlePut)

export const POST = withAudit({ category: "settings", resourceType: "moavi_hardware_monitor" }, handlePost)
