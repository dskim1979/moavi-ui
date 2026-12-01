// MOAVI 지원 번들 — POST /api/v1/moavi/support-bundle → ZIP 내려받기 (설정 > 지원 번들)
//  문제가 생겼을 때 매커스 기술 지원이 분석할 정보를 한 파일로 — 벤더 지원 번들(support bundle)과 같은 용도
//  넣는 것 (비밀값은 모두 가림 — lib/moavi/support/redact.ts):
//   manifest.json      버전·서버·런타임·환경(값이 아니라 설정 여부)·만든 사람·시각
//   connections.json   연결 목록 (주소·유형·Ceph·SSH 설정 — 토큰·비밀번호 제외)
//   diagnostics/*.json 연결별 진단 (네트워크·인증·버전·클러스터·스토리지·SSH — 기존 연결 진단과 같음, 선택)
//   proxmox/<연결>/nodes/<노드>-ssh.txt  SSH 가능한 노드만 — 이전 도구(sshpass·virt-v2v 등) 설치 여부·vGPU 준비 로그·최근 24시간 오류 저널·실패한 서비스
//   proxmox/<연결>/    Proxmox VE 클러스터·구성(corosync·HA·복제·백업·백업 누락)·VM 목록·Ceph·실패 작업, 노드별 상태·디스크(SMART)·ZFS·LVM thin·성능 추이·서비스·저장소·업데이트·시스템 로그·pvereport(선택)
//   pbs/<연결>/        PBS 버전·데이터스토어·동기화·검증·정리·테이프·구독·실패 작업·시스템 로그(선택)  — lib/moavi/support/proxmox.ts
//   orchestrator.json  백엔드 상태·알림 설정(비밀번호 가림)
//   hardware.json      BMC 등록(비밀번호 제외)·감시 설정·상태·최근 기록·조회 캐시 오류
//   migrations.json    VM 이전(마이그레이션) 작업 최근 30건 — 단계·오류·진행 로그 (ESXi 등 비밀번호 가림)
//   jobs.json          작업 센터(롤링 업데이트·DRS·외부 이전·Site Recovery)·롤링 업데이트 상세·DRS·복제 상태·템플릿 배포
//   notifications.json 알림 발송 이력·보고서 생성 이력·경보 규칙 발생 기록
//   auth-ssh.json      LDAP·OIDC 설정(비밀값 가림)·SSH 호스트 키 지문
//   integrations.json  MCP 서버·AI 정기 점검(엔진에서)·Pure Storage (토큰 제외), AI 설정(키 가림)
//   settings.json      설정 표 전체 (비밀값 가림, 큰 값은 크기만)
//   alerts.json        활성·최근 경보 200건
//   audit.json         감사 로그 최근 500건 (선택 — 사용자·IP 포함)
//   logs/frontend*.log 웹 서버 최근 로그 (lib/moavi/support/logRing.ts)
//  권한: 설정 관리(관리자) + provider 테넌트. 만들면 감사 로그에 남김
//  컨테이너 전체 로그·서버 상태는 서버에서 'sudo moavi-support' (설치 스크립트가 설치)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/api/v1/moavi/support-bundle/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { withAudit } from "@/lib/audit/withAudit"
import { createHash } from "crypto"
import os from "os"

import { NextRequest, NextResponse } from "next/server"

import { getServerSession } from "next-auth"

import { authOptions } from "@/lib/auth/config"
import { audit } from "@/lib/audit"
import { prisma } from "@/lib/db/prisma"
import { getSetting } from "@/lib/db/settings"
import { checkPermission, PERMISSIONS } from "@/lib/rbac"
import { getCurrentTenantId } from "@/lib/tenant"
import { APP_VERSION } from "@/config/version"
import { zip } from "@/lib/moavi/support/zip"
import { redact } from "@/lib/moavi/support/redact"
import { logRingSnapshot } from "@/lib/moavi/support/logRing"
import { collectPbs, collectPve } from "@/lib/moavi/support/proxmox"
import { listServers, toPublic } from "@/lib/moavi/bmc/store"
import { getMonitorConfig, getMonitorState, publicConfig } from "@/lib/moavi/bmc/monitor"
import { listMcpServers, mcpPublic } from "@/lib/moavi/ai/mcpStore"
import { engineCall } from "@/lib/moavi/engineProxy"
import { getPure, purePublic } from "@/lib/moavi/pure/store"
import { pick, requestIsEnglish } from "@/lib/moavi/i18n"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 900 // 7일치 저널은 노드마다 1~3분

const MAX_VALUE = 20_000 // 설정 값이 이보다 크면(이미지 등) 크기만
const MAX_RANGE_MS = 7 * 86_400_000 // 수집 기간은 최대 7일
const DEFAULT_RANGE_MS = 86_400_000 // 기간을 안 주면 최근 24시간

/** 수집 기간 (body.from·body.to = ISO 시각). 끝은 지금 이후로 못 가고, 7일을 넘으면 시작을 당김 */
function parseRange(body: any) {
  const now = Date.now()
  let to = Date.parse(body?.to || "")
  if (!Number.isFinite(to) || to > now) to = now
  let from = Date.parse(body?.from || "")
  if (!Number.isFinite(from) || from >= to) from = to - DEFAULT_RANGE_MS
  const clamped = to - from > MAX_RANGE_MS
  if (clamped) from = to - MAX_RANGE_MS
  return { from, to, clamped }
}

const json = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2), "utf-8")
const safe = async <T,>(f: () => Promise<T>): Promise<T | { error: string }> => {
  try {
    return await f()
  } catch (e: any) {
    return { error: String(e?.message || e).slice(0, 500) }
  }
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length)
  let i = 0
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx])
    }
  }))
  return out
}

async function handlePost(req: Request) {
  const t = pick(requestIsEnglish(req))
  const denied = await checkPermission(PERMISSIONS.ADMIN_SETTINGS)
  if (denied) return denied
  if ((await getCurrentTenantId()) !== "default") {
    return NextResponse.json({ error: t("기본(provider) 테넌트에서만 만들 수 있습니다", "Only available in the default (provider) tenant") }, { status: 403 })
  }
  const session = await getServerSession(authOptions)
  const body = await req.json().catch(() => ({}))
  const withDiagnostics = body?.diagnostics !== false
  const includeAudit = body?.audit === true
  const withProxmox = body?.proxmox !== false
  const syslogLines = body?.syslog === false ? 0 : 5000 // journal 이 없는 오래된 서버에서만 쓰는 최근 줄 수
  const range = parseRange(body)
  const inRange = (d: any) => { const t = new Date(d).getTime(); return t >= range.from && t <= range.to }
  const withReport = body?.report !== false
  const started = Date.now()
  const files: { name: string; data: Buffer }[] = []

  // 기본 정보
  const mem = process.memoryUsage()
  files.push({
    name: "manifest.json",
    data: json({
      product: "MOAVI",
      bundleFormat: 2, // 분석 도구가 읽는 형식 판 (lib/moavi/support/proxmox.ts)
      version: APP_VERSION,
      generatedAt: new Date().toISOString(),
      generatedBy: session?.user?.email || session?.user?.name || null,
      host: { hostname: os.hostname(), platform: `${os.type()} ${os.release()} ${os.arch()}`, cpus: os.cpus().length, totalMemGB: +(os.totalmem() / 2 ** 30).toFixed(1), freeMemGB: +(os.freemem() / 2 ** 30).toFixed(1), loadavg: os.loadavg(), uptimeSec: Math.round(os.uptime()) },
      runtime: { node: process.version, uptimeSec: Math.round(process.uptime()), rssMB: Math.round(mem.rss / 2 ** 20), heapUsedMB: Math.round(mem.heapUsed / 2 ** 20), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, tzOffsetMin: -new Date().getTimezoneOffset() },
      // 환경 변수는 값이 아니라 설정 여부만 (주소처럼 민감하지 않은 몇 가지는 값)
      env: {
        NODE_ENV: process.env.NODE_ENV,
        ORCHESTRATOR_URL: process.env.ORCHESTRATOR_URL ? "set" : "unset",
        NEXTAUTH_URL: process.env.NEXTAUTH_URL || null,
        PROXCENTER_OFFLINE: process.env.PROXCENTER_OFFLINE || null,
        TEMPLATE_CATALOG_AUTO_UPDATE: process.env.TEMPLATE_CATALOG_AUTO_UPDATE || null,
        SESSION_IDLE_TIMEOUT: process.env.SESSION_IDLE_TIMEOUT || null,
        names: Object.keys(process.env).filter(k => /^(MOAVI|PROXCENTER|ORCHESTRATOR|NEXT|SESSION|TEMPLATE|DATABASE|APP_|NODE_)/.test(k)).sort(),
      },
      options: { diagnostics: withDiagnostics, audit: includeAudit, proxmox: withProxmox, syslog: syslogLines > 0, report: withReport },
      range: { from: new Date(range.from).toISOString(), to: new Date(range.to).toISOString(), clamped: range.clamped }, // 로그·작업·기록을 이 기간으로 (최대 7일)
    }),
  })

  // 연결
  const conns = await prisma.connection.findMany({
    select: { id: true, name: true, type: true, baseUrl: true, insecureTLS: true, hasCeph: true, sshEnabled: true, sshPort: true, sshUser: true, sshAuthMethod: true, tenantId: true },
    orderBy: { name: "asc" },
  }).catch(() => [] as any[])
  files.push({ name: "connections.json", data: json(redact(conns)) })

  // 연결별 진단 (기존 '연결 진단' API 를 그대로 — 같은 권한·같은 결과)
  if (withDiagnostics && conns.length) {
    const { GET } = await import("@/app/api/v1/connections/[id]/diagnostics/route")
    await mapLimited(conns, 4, async (c: any) => {
      const r = await safe(async () => {
        const res = await GET(new Request(`http://localhost/api/v1/connections/${c.id}/diagnostics`), { params: Promise.resolve({ id: c.id }) } as any)
        return res.json()
      })
      const name = `${c.type}-${String(c.name || c.id).replace(/[^A-Za-z0-9가-힣._-]+/g, "_")}`.slice(0, 80)
      files.push({ name: `diagnostics/${name}.json`, data: json(redact(r)) })
    })
  }

  // Proxmox VE · PBS 상태와 로그 (연결마다, API 로 읽기만)
  if (withProxmox && conns.length) {
    await mapLimited(conns.filter((c: any) => c.type === "pve" || c.type === "pbs"), 3, async (c: any) => {
      const got = c.type === "pve" ? await collectPve(c, { syslogLines, report: withReport, range }) : await collectPbs(c, { syslogLines, report: withReport, range })
      files.push(...got)
    })
  }

  // 백엔드
  files.push({
    name: "orchestrator.json",
    data: json(redact({
      configured: !!process.env.ORCHESTRATOR_URL,
      health: await safe(async () => (await import("@/lib/orchestrator")).orchestratorFetch("/health")),
      notifications: await safe(async () => (await import("@/lib/orchestrator")).orchestratorFetch("/notifications/settings")),
    })),
  })

  // 하드웨어(BMC)
  const bmcCache = (globalThis as any).__moaviBmcCache as Map<string, any> | undefined
  files.push({
    name: "hardware.json",
    data: json(redact({
      servers: await safe(async () => (await listServers()).map(toPublic)),
      monitorConfig: await safe(async () => publicConfig(await getMonitorConfig())),
      monitorState: await safe(async () => {
        const s = await getMonitorState()
        return { ...s, events: s.events.filter((e: any) => inRange(e.at)).slice(0, 2000) }
      }),
      // 조회 캐시: 서버별 마지막 조회 시각·오류·종합 상태 (센서 값은 감시 상태에 있음)
      cache: bmcCache ? [...bmcCache.entries()].map(([id, e]) => ({ id, at: new Date(e.at).toISOString(), health: e.status?.health ?? null, vendor: e.status?.vendor ?? null, model: e.status?.model ?? null, bmcFirmware: e.status?.bmcFirmware ?? null, error: e.error })) : null,
    })),
  })

  // VM 이전(마이그레이션) 작업 — 최근 30건의 단계·오류·진행 로그 (ESXi·Hyper-V·Nutanix → Proxmox)
  //  원본·대상 연결은 이름으로 풀고, 지금 없는 연결이면 connectionMissing 으로 표시 (화면의 'Deleted connection' 원인 확인용)
  const connName = new Map<string, string>(conns.map((c: any): [string, string] => [c.id, `${c.name} (${c.type})`]))
  files.push({
    name: "migrations.json",
    data: json(redact(await safe(async () => {
      // 기간과 겹치는 작업 (기간 안에 시작했거나, 기간 전에 시작해 기간 중에 진행·종료)
      const rows = await prisma.migrationJob.findMany({
        where: { createdAt: { lte: new Date(range.to) }, OR: [{ createdAt: { gte: new Date(range.from) } }, { completedAt: null }, { completedAt: { gte: new Date(range.from) } }] },
        orderBy: { createdAt: "desc" }, take: 100,
      })
      return rows.map((j: any) => {
        const logs = Array.isArray(j.logs) ? j.logs : []
        return {
          id: j.id, tenantId: j.tenantId, status: j.status, currentStep: j.currentStep, progress: j.progress, error: j.error,
          source: { connectionId: j.sourceConnectionId, connection: connName.get(j.sourceConnectionId) ?? null, connectionMissing: !connName.has(j.sourceConnectionId), vmId: j.sourceVmId, vmName: j.sourceVmName, host: j.sourceHost },
          target: { connectionId: j.targetConnectionId, connection: connName.get(j.targetConnectionId) ?? null, connectionMissing: !connName.has(j.targetConnectionId), node: j.targetNode, storage: j.targetStorage, vmid: j.targetVmid },
          disks: { total: j.totalDisks, current: j.currentDisk, bytesTransferred: j.bytesTransferred?.toString() ?? null, totalBytes: j.totalBytes?.toString() ?? null, speed: j.transferSpeed },
          config: j.config, // 비밀번호 키는 redact 가 가림
          createdAt: j.createdAt, startedAt: j.startedAt, completedAt: j.completedAt, createdBy: j.createdBy,
          logCount: logs.length,
          logs: logs.length > 400 ? [...logs.slice(0, 50), { msg: `… ${logs.length - 400} lines omitted`, level: "info" }, ...logs.slice(-350)] : logs,
        }
      })
    }))),
  })

  // 작업 센터 — 롤링 업데이트·DRS 이전·외부 하이퍼바이저 이전·Site Recovery 복제·계획 실행 (화면 '작업' 과 같은 API)
  //  + 롤링 업데이트 상세(노드별 단계·로그), DRS·복제 엔진 상태, 알림 발송 이력, 보고서 생성 이력
  const callGet = async (mod: Promise<any>, url: string) => {
    const { GET } = await mod
    const res: Response = await GET(new NextRequest(`http://localhost${url}`))
    const body = await res.json().catch(() => null)
    return res.ok ? body : { error: `HTTP ${res.status}`, body }
  }
  files.push({
    name: "jobs.json",
    data: json(redact({
      taskCenter: await safe(() => callGet(import("@/app/api/v1/orchestrator/jobs/route"), "/api/v1/orchestrator/jobs")),
      rollingUpdates: await safe(() => callGet(import("@/app/api/v1/orchestrator/rolling-updates/route"), "/api/v1/orchestrator/rolling-updates")),
      drsStatus: await safe(() => callGet(import("@/app/api/v1/orchestrator/drs/status/route"), "/api/v1/orchestrator/drs/status")),
      replicationStatus: await safe(() => callGet(import("@/app/api/v1/orchestrator/replication/status/route"), "/api/v1/orchestrator/replication/status")),
      deployments: await safe(() => prisma.deployment.findMany({ orderBy: { createdAt: "desc" }, take: 30 })),
    })),
  })
  files.push({
    name: "notifications.json",
    data: json(redact({
      history: await safe(() => callGet(import("@/app/api/v1/orchestrator/notifications/history/route"), "/api/v1/orchestrator/notifications/history?limit=500")),
      reports: await safe(() => callGet(import("@/app/api/v1/orchestrator/reports/route"), "/api/v1/orchestrator/reports?limit=50")),
      alertInstances: await safe(() => prisma.alertInstance.findMany({ where: { triggeredAt: { lte: new Date(range.to) }, OR: [{ triggeredAt: { gte: new Date(range.from) } }, { resolvedAt: null }, { resolvedAt: { gte: new Date(range.from) } }] }, orderBy: { triggeredAt: "desc" }, take: 1000 })),
    })),
  })

  // 인증·SSH — LDAP·OIDC 설정(비밀값 가림), SSH 호스트 키 고정 목록(지문만 — 노드 재설치 후 '호스트 키 불일치' 확인용)
  files.push({
    name: "auth-ssh.json",
    data: json(redact({
      ldap: await safe(() => prisma.ldapConfig.findMany()),
      oidc: await safe(() => prisma.oidcConfig.findMany()),
      sshHostKeys: await safe(async () => (await prisma.sshHostKey.findMany({ orderBy: { host: "asc" } })).map((k: any) => ({
        host: k.host, keyType: k.keyType, fingerprint: "SHA256:" + createHash("sha256").update(Buffer.from(k.keyData)).digest("base64").replace(/=+$/, ""),
        firstSeenAt: k.firstSeenAt, lastUsedAt: k.lastUsedAt,
      }))),
    })),
  })

  // 연동 (MCP·AI·Pure Storage)
  files.push({
    name: "integrations.json",
    data: json(redact({
      mcpServers: await safe(async () => (await listMcpServers()).map(mcpPublic)),
      // AI 정기 점검은 MOAVI 엔진 — 엔진이 없거나 거절하면 오류만 적고 계속 (라이선스 없음 등)
      aiChecks: await safe(() => engineCall("GET", "/moavi/ai/checks", undefined, { en: false })),
      ai: await safe(() => getSetting<any>("ai", "default")),
      pureStorage: await safe(async () => purePublic(await getPure())),
    })),
  })

  // 설정 표 (비밀값 가림, 큰 값은 크기만)
  files.push({
    name: "settings.json",
    data: json(await safe(async () => {
      const rows = await prisma.setting.findMany({ orderBy: [{ tenantId: "asc" }, { key: "asc" }] })
      return rows.map((r: any) => {
        const size = JSON.stringify(r.value ?? null).length
        return { key: r.key, tenantId: r.tenantId, updatedAt: r.updatedAt, value: size > MAX_VALUE ? `(${size} bytes — omitted)` : redact(r.value) }
      })
    })),
  })

  // 경보
  files.push({
    name: "alerts.json",
    data: json(redact(await safe(() => prisma.alert.findMany({ where: { lastSeenAt: { gte: new Date(range.from) } }, orderBy: { lastSeenAt: "desc" }, take: 1000 })))),
  })

  // 감사 로그 (선택)
  if (includeAudit) {
    files.push({
      name: "audit.json",
      data: json(redact(await safe(() => prisma.auditLog.findMany({ where: { timestamp: { gte: new Date(range.from), lte: new Date(range.to) } }, orderBy: { timestamp: "desc" }, take: 5000 })))),
    })
  }

  // 웹 서버 로그
  const logs = logRingSnapshot()
  // 줄 앞 ISO 시각으로 기간만 (메모리 보관분이라 재시작 전·오래된 줄은 없음 — 서버 번들의 컨테이너 로그로 보완)
  const keep = (l: string) => { const t = Date.parse(l.slice(0, 24)); return !Number.isFinite(t) || (t >= range.from && t <= range.to) }
  logs.all = logs.all.filter(keep)
  logs.problems = logs.problems.filter(keep)
  files.push({ name: "logs/frontend-recent.log", data: Buffer.from(logs.all.join("\n") + "\n", "utf-8") })
  files.push({ name: "logs/frontend-warnings-errors.log", data: Buffer.from(logs.problems.join("\n") + "\n", "utf-8") })

  files.push({
    name: "README.txt",
    data: Buffer.from([
      "MOAVI 지원 번들 / MOAVI support bundle",
      `생성 ${new Date().toISOString()} · MOAVI ${APP_VERSION} · ${Math.round((Date.now() - started) / 1000)}s`,
      `수집 기간 / Range: ${new Date(range.from).toISOString()} ~ ${new Date(range.to).toISOString()}${range.clamped ? " (최대 7일로 줄임 / clamped to 7 days)" : ""}`,
      "",
      "비밀번호·토큰·키 등 비밀값은 '***' 로 가렸습니다. 보내기 전에 내용을 확인할 수 있습니다.",
      "컨테이너 전체 로그와 서버 상태는 MOAVI 서버에서 'sudo moavi-support' 로 따로 모읍니다.",
      "보낼 곳: support@makussystems.co.kr",
      "",
      "Secrets (passwords, tokens, keys) are masked as '***'. Review the contents before sending.",
      "Collect container logs and server state on the MOAVI server with 'sudo moavi-support'.",
    ].join("\n") + "\n", "utf-8"),
  })

  await audit({ action: "export", category: "settings", resourceType: "moavi_support_bundle", resourceName: "support bundle", details: { diagnostics: withDiagnostics, audit: includeAudit, files: files.length, from: new Date(range.from).toISOString(), to: new Date(range.to).toISOString() } }).catch(() => {})

  const stamp = new Date(Date.now() + 9 * 3600_000).toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-")
  const data = zip(files.sort((a, b) => a.name.localeCompare(b.name)))
  return new NextResponse(new Uint8Array(data), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="moavi-support-${os.hostname().replace(/[^A-Za-z0-9-]/g, "")}-${stamp}.zip"`,
      "Cache-Control": "no-store",
    },
  })
}

export const POST = withAudit({ category: "settings", action: "export", resourceType: "moavi_support_bundle" }, handlePost)
