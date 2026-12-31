import { NextResponse } from "next/server"
import { cookies } from "next/headers"

import { getSessionPrisma, getCurrentTenantId } from "@/lib/tenant"
import { checkPermission, getCurrentRbacInfraScope, PERMISSIONS } from "@/lib/rbac"
import { requireFeature } from "@/lib/auth/requireEnterprise"
import { Features } from "@/lib/license/features"
import { getDateLocale } from "@/lib/i18n/date"
import { locales } from "@/i18n/config"
import { getResourcesOverview } from "@/lib/resources/overviewBuilder"
import { capacityReportHtml, type ReportTranslator } from "@/lib/resources/capacityReportHtml"
import { sanitizeFilename } from "@/lib/compliance/report/escapeHtml"
import { resolveReportBranding } from "@/lib/reporting/reportBranding"
import { renderPdf } from "@/lib/reporting/weasyprintClient"
import { safeLog } from "@/lib/log/sanitize"
import { calculateImprovedPredictions } from "@/app/(dashboard)/infrastructure/resources/algorithms/improvedPrediction"
import { calculateHealthScoreWithDetails } from "@/app/(dashboard)/infrastructure/resources/algorithms/healthScore"
import { buildActionItems, computeClusterRunway, type ActionItem } from "@/app/(dashboard)/infrastructure/resources/algorithms/capacityPlanning"
import { getServerSession } from "next-auth"
import { authOptions } from "@/lib/auth/config"
import { MOAVI_VERSION } from "@/lib/moavi/version"
import { judge as judgeRightsizing } from "@/lib/moavi/rightsizing/server"
import { overprovisioningFromPolicy, policyLine, usageColLabel } from "@/lib/moavi/rightsizing/model"
import { DEFAULT_HISTORY_WINDOW_DAYS } from "@/app/(dashboard)/infrastructure/resources/algorithms/historyWindow"

export const runtime = "nodejs"

type Locale = (typeof locales)[number]

// `base` is the branch of `resources` the keys start from (the report's own words, or
// the page's, for the "to handle" sentences).
async function reportTranslator(locale: Locale, base: 'report' | 'cockpit' = 'report'): Promise<ReportTranslator> {
  const messages = (await import(`@/messages/${locale}.json`)).default as any
  const fallback = locale === 'en' ? messages : (await import('@/messages/en.json')).default as any
  const lookup = (bag: any, key: string) => key.split('.').reduce((node, part) => node?.[part], bag?.resources?.[base])

  return (key, params) => {
    const template = lookup(messages, key) ?? lookup(fallback, key) ?? key

    return String(template).replace(/\{(\w+)\}/g, (_m, name) => (params && name in params ? String(params[name]) : `{${name}}`))
  }
}

/**
 * GET /api/v1/resources/report?connectionId=
 *
 * PDF capacity report of the scope shown on the resources page. It is drawn from
 * the overview snapshot (same 60 s cache), so it adds no Proxmox call when the
 * page was just loaded.
 */
export async function GET(request: Request) {
  try {
    const featureDenied = await requireFeature(Features.GREEN_METRICS)
    if (featureDenied) return featureDenied

    const denied = await checkPermission(PERMISSIONS.CONNECTION_VIEW)
    if (denied) return denied

    const prisma = await getSessionPrisma()
    const tenantId = await getCurrentTenantId()
    const cookieStore = await cookies()
    const cookieLocale = cookieStore.get('NEXT_LOCALE')?.value
    const locale: Locale = locales.includes(cookieLocale as Locale) ? cookieLocale as Locale : 'en'
    const dateLocale = getDateLocale(locale)
    const { searchParams } = new URL(request.url)
    const filterConnectionId = searchParams.get('connectionId') || undefined

    const rbacScope = await getCurrentRbacInfraScope(PERMISSIONS.CONNECTION_VIEW)
    const { data } = await getResourcesOverview({ prisma, tenantId, filterConnectionId, dateLocale, rbacScope })
    // MOAVI: 줄일 수 있는 VM 은 리소스 화면과 같은 판단 정책으로 (사용 기록의 평균·p95·최대, 없으면 지금 사용률)
    let policyBasis: string | undefined
    let useLabel: string | undefined
    // 개요 결과는 60초 캐시를 같이 쓰므로 고치지 않고 따로
    let overprovisioning = data.overprovisioning ?? null
    try {
      const rs = await judgeRightsizing(request, locale === 'en', undefined, filterConnectionId)
      if (!(rs instanceof Response) && overprovisioning) {
        overprovisioning = overprovisioningFromPolicy(overprovisioning, rs.results)
        policyBasis = policyLine(rs.policy, rs.mode, locale === 'en')
        useLabel = usageColLabel(rs.policy, rs.mode, locale === 'en')
      }
    } catch { /* 판단 실패 시 이전 계산 그대로 */ }
    const t = await reportTranslator(locale)

    // The connection filter only ever matches the connections of the tenant the caller may see.
    const scopeName = filterConnectionId
      ? data.connections?.find((c: { id: string }) => c.id === filterConnectionId)?.name
      : t('allClusters')
    if (!scopeName) return NextResponse.json({ error: 'connection not found' }, { status: 404 })

    const trends = (data.trends ?? []).slice(-DEFAULT_HISTORY_WINDOW_DAYS)
    const { projectedTrends, alerts } = calculateImprovedPredictions(data.kpis, trends, data.thresholds, undefined, dateLocale)
    const healthScore = calculateHealthScoreWithDetails(data.kpis, alerts, data.thresholds).score
    const runways = (data.clusters ?? []).map((cluster: any) => computeClusterRunway(cluster, data.thresholds, DEFAULT_HISTORY_WINDOW_DAYS))
    const clusters = (data.clusters ?? []).map((cluster: any, i: number) => {
      const { soonest } = runways[i]

      return { ...cluster, runwayDays: soonest?.daysToThreshold ?? null, runwayResource: soonest?.resource ?? null }
    })

    // MOAVI: the "to handle" list of the page, in words, with what to do about each.
    const tc = await reportTranslator(locale, 'cockpit')
    const actionItems: ActionItem[] = buildActionItems({
      clusters: data.clusters ?? [], runways, nodes: data.nodes ?? [], pools: data.storagePools ?? [], stopped: data.stoppedAllocation ?? null, thresholds: data.thresholds,
    })
    const actions = actionItems.map(item => {
      const params = { ...item.params }
      if (item.kind === 'runway' && typeof params.resource === 'string') params.resource = tc(`resource.${params.resource}`)
      const target = String(item.params.node ?? item.params.pool ?? item.params.cluster ?? scopeName)

      return { severity: item.severity, target, text: tc(`actions.${item.kind}`, params), todo: t(`todo.${item.kind}`) }
    })

    const session = await getServerSession(authOptions).catch(() => null)
    const author = (session?.user as { name?: string; email?: string } | undefined)?.name || (session?.user as { email?: string } | undefined)?.email || ''
    const day = (iso?: string) => (iso ? iso.slice(0, 10) : '')
    const first = trends[0]?.d
    const last = trends.at(-1)?.d
    const period = first && last ? { start: day(first), end: day(last), days: trends.length } : null

    const { brandColor, logoDataUri, appName } = await resolveReportBranding()
    // MOAVI: 작성 시각은 서버 시간대로 (컨테이너는 UTC 라 그대로 두면 9시간 어긋남 — 화면과 같은 시간대 설정)
    const reportTz = process.env.MOAVI_TZ || process.env.TZ || 'Asia/Seoul'
    const generatedAt = new Date().toLocaleString(dateLocale, { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: reportTz })

    const html = capacityReportHtml({
      scope: scopeName,
      scopeClusters: filterConnectionId ? undefined : (data.connections ?? []).map((c: { name: string }) => c.name),
      generatedAt,
      author,
      productVersion: MOAVI_VERSION,
      period,
      brandColor,
      logoDataUri,
      appName,
      healthScore,
      kpis: {
        cpuPct: data.kpis.cpu.used,
        ramPct: data.kpis.ram.used,
        storageUsed: data.kpis.storage.used,
        storageTotal: data.kpis.storage.total,
        vmsRunning: data.kpis.vms.running,
        vmsTotal: data.kpis.vms.total,
      },
      overprovisioning,
      policyBasis,
      useLabel,
      largestStopped: data.largestStopped ?? [],
      trends: projectedTrends,
      actions,
      alerts,
      clusters,
      nodes: data.nodes ?? [],
      pools: data.storagePools ?? [],
      stopped: data.stoppedAllocation ?? { count: 0, vcpu: 0, ramBytes: 0, diskBytes: 0 },
      thresholds: data.thresholds,
    }, t)

    const out = await renderPdf(html)
    if (!out.ok || !out.pdf) {
      return NextResponse.json({ error: out.error || 'PDF generation failed' }, { status: 503 })
    }

    // A header value must stay ASCII: a cluster named "Datacenter Île-de-France" would throw.
    const filename = sanitizeFilename(`capacity-${scopeName}-${new Date().toLocaleDateString('sv-SE', { timeZone: reportTz })}`).replace(/[^\x20-\x7E]/g, '') + '.pdf'

    return new NextResponse(new Uint8Array(out.pdf), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    })
  } catch (e: any) {
    console.error('[resources/report] Error:', safeLog(e?.message))

    return NextResponse.json({ error: 'Internal server error' }, { status: 500 })
  }
}
