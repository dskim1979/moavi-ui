// MOAVI 데모 — 리소스 화면의 자원 절감 자료와 'PDF 보고서'
//
//  절감 숫자는 데모 VM 목록에서 제품과 같은 여유(메모리 +20%, CPU +30%)로 계산해 카드·표·PDF 가 서로 맞게 함.
//  PDF 는 견본 파일이 아니라 제품과 같은 양식(capacityReportHtml)을 데모의 weasyprint 로 그 자리에서 만듦.
//  api/v1/resources/report/route.ts 를 고치면 resourceReport() 도 함께 볼 것.

import { NextResponse } from 'next/server'

import { capacityReportHtml, type ReportTranslator } from '@/lib/resources/capacityReportHtml'
import { calculateImprovedPredictions } from '@/app/(dashboard)/infrastructure/resources/algorithms/improvedPrediction'
import { calculateHealthScoreWithDetails } from '@/app/(dashboard)/infrastructure/resources/algorithms/healthScore'
import { buildActionItems, computeClusterRunway } from '@/app/(dashboard)/infrastructure/resources/algorithms/capacityPlanning'
import { CPU_MARGIN, RAM_MARGIN } from '@/app/(dashboard)/infrastructure/resources/algorithms/rightsizing'
import { DEFAULT_HISTORY_WINDOW_DAYS } from '@/app/(dashboard)/infrastructure/resources/algorithms/historyWindow'
import { MOAVI_VERSION } from '@/lib/moavi/version'

const GiB = 1024 ** 3
const round = (v: number, digits = 1) => Math.round(v * 10 ** digits) / 10 ** digits

export function resourceSavings(conn: string, connName: string, vms: any[], nodes: any[]) {
  const guests = vms.filter(v => !v.template)
  const running = guests.filter(v => v.status === 'running')
  const id = (v: any) => `${conn}:${v.type}:${v.node}:${v.vmid}`
  const sum = (list: any[], pick: (x: any) => number) => list.reduce((a, x) => a + (pick(x) || 0), 0)
  const totals = (list: any[]) => ({
    cpu: sum(list, v => v.maxcpu), cpuUsed: sum(list, v => (v.cpu || 0) * (v.maxcpu || 0)),
    ram: sum(list, v => v.maxmem) / GiB, ramUsed: sum(list, v => v.mem) / GiB,
  })
  const all = totals(running)
  const physCpu = sum(nodes, n => n.maxcpu)
  const physRam = sum(nodes, n => n.maxmem) / GiB
  const candidates = running.map(v => {
    const cpu = v.maxcpu || 0
    const ram = Math.round((v.maxmem || 0) / GiB)
    const recommendedCpu = Math.min(cpu, Math.max(1, Math.ceil((v.cpu || 0) * cpu * CPU_MARGIN)))
    const recommendedRamGB = Math.min(ram, Math.max(1, Math.ceil(((v.mem || 0) / GiB) * RAM_MARGIN)))

    return {
      id: id(v), vmid: String(v.vmid), name: v.name, node: v.node, connName,
      cpuAllocated: cpu, cpuUsedPct: round((v.cpu || 0) * 100), ramAllocatedGB: ram, ramUsedPct: v.maxmem ? round(((v.mem || 0) / v.maxmem) * 100) : 0,
      recommendedCpu, recommendedRamGB, potentialSavings: { cpu: cpu - recommendedCpu, ramGB: ram - recommendedRamGB },
    }
  })
  // 제품의 목록 기준: 메모리 2 GB 또는 vCPU 2개 이상 줄일 수 있는 VM
  const savings = candidates.filter(v => v.potentialSavings.ramGB >= 2 || v.potentialSavings.cpu >= 2)

  return {
    overprovisioning: {
      cpu: { allocated: all.cpu, used: round(all.cpuUsed), physical: physCpu, ratio: round(all.cpu / (physCpu || 1), 2), efficiency: round((all.cpuUsed / (all.cpu || 1)) * 100) },
      ram: { allocated: Math.round(all.ram), used: Math.round(all.ramUsed), physical: Math.round(physRam), ratio: round(all.ram / (physRam || 1), 2), efficiency: round((all.ramUsed / (all.ram || 1)) * 100) },
      perNode: nodes.map(n => {
        const own = totals(running.filter(v => v.node === n.node))
        const ram = (n.maxmem || 0) / GiB

        return {
          name: n.node, connectionId: conn,
          cpuRatio: round(own.cpu / (n.maxcpu || 1), 2), ramRatio: round(own.ram / (ram || 1), 2),
          cpuAllocated: own.cpu, cpuPhysical: n.maxcpu || 0, ramAllocated: Math.round(own.ram), ramPhysical: Math.round(ram),
        }
      }),
      // 카드·PDF 의 회수 가능량: 제품처럼 켜진 VM 마다 줄일 양을 더한 합
      recoverable: {
        ramGB: sum(candidates, v => v.potentialSavings.ramGB), cpu: sum(candidates, v => v.potentialSavings.cpu),
        vms: candidates.filter(v => v.potentialSavings.ramGB > 0 || v.potentialSavings.cpu > 0).length,
      },
      topOverprovisioned: savings
        .sort((a, b) => b.potentialSavings.ramGB - a.potentialSavings.ramGB || b.potentialSavings.cpu - a.potentialSavings.cpu)
        .slice(0, 10),
    },
    largestStopped: guests.filter(v => v.status === 'stopped')
      .sort((a, b) => (b.maxmem || 0) - (a.maxmem || 0)).slice(0, 10)
      .map(v => ({ id: id(v), name: v.name, node: v.node, connName, vcpu: v.maxcpu || 0, ramBytes: v.maxmem || 0 })),
  }
}

async function translator(en: boolean, base: 'report' | 'cockpit'): Promise<ReportTranslator> {
  const fallback = (await import('@/messages/en.json')).default as any
  const messages = en ? fallback : (await import('@/messages/ko.json')).default as any
  const lookup = (bag: any, key: string) => key.split('.').reduce((node, part) => node?.[part], bag?.resources?.[base])

  return (key, params) => String(lookup(messages, key) ?? lookup(fallback, key) ?? key)
    .replace(/\{(\w+)\}/g, (_m, name) => (params && name in params ? String(params[name]) : `{${name}}`))
}

async function logo(): Promise<string> {
  try {
    const { readFile } = await import('node:fs/promises')
    const { join } = await import('node:path')

    return `data:image/png;base64,${(await readFile(join(process.cwd(), 'public', 'images', 'proxcenter.png'))).toString('base64')}`
  } catch {
    return ''
  }
}

export async function resourceReportHtml(data: any, en: boolean, connectionId?: string): Promise<string | null> {
  const t = await translator(en, 'report')
  const tc = await translator(en, 'cockpit')
  const dateLocale = en ? 'en-US' : 'ko-KR'
  const scope = connectionId ? data.connections?.find((c: any) => c.id === connectionId)?.name : t('allClusters')
  if (!scope) return null

  const trends = (data.trends ?? []).slice(-DEFAULT_HISTORY_WINDOW_DAYS)
  const { projectedTrends, alerts } = calculateImprovedPredictions(data.kpis, trends, data.thresholds, undefined, dateLocale)
  const runways = (data.clusters ?? []).map((c: any) => computeClusterRunway(c, data.thresholds, DEFAULT_HISTORY_WINDOW_DAYS))
  const stopped = data.stoppedAllocation ?? null
  const actions = buildActionItems({
    clusters: data.clusters ?? [], runways, nodes: data.nodes ?? [], pools: data.storagePools ?? [], stopped, thresholds: data.thresholds,
  }).map(item => {
    const params = { ...item.params }
    if (item.kind === 'runway' && typeof params.resource === 'string') params.resource = tc(`resource.${params.resource}`)

    return { severity: item.severity, target: String(item.params.node ?? item.params.pool ?? item.params.cluster ?? scope), text: tc(`actions.${item.kind}`, params), todo: t(`todo.${item.kind}`) }
  })
  const day = (at?: string) => (at ? String(at).slice(0, 10) : '')
  const first = day(trends[0]?.d ?? trends[0]?.t)
  const last = day(trends.at(-1)?.d ?? trends.at(-1)?.t)

  return capacityReportHtml({
    scope,
    scopeClusters: connectionId ? undefined : (data.connections ?? []).map((c: any) => c.name),
    generatedAt: new Date().toLocaleString(dateLocale, { timeZone: 'Asia/Seoul', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
    author: en ? 'Demo user' : '데모 사용자',
    productVersion: MOAVI_VERSION,
    period: first && last ? { start: first, end: last, days: trends.length } : null,
    brandColor: '#E57000',
    logoDataUri: await logo(),
    appName: '',
    healthScore: calculateHealthScoreWithDetails(data.kpis, alerts, data.thresholds).score,
    kpis: {
      cpuPct: data.kpis.cpu.used, ramPct: data.kpis.ram.used, storageUsed: data.kpis.storage.used, storageTotal: data.kpis.storage.total,
      vmsRunning: data.kpis.vms.running, vmsTotal: data.kpis.vms.total,
    },
    overprovisioning: data.overprovisioning ?? null,
    // 판단 정책(데모는 표준) — 제품 보고서처럼 정책 설명과 사용률 열 이름
    policyBasis: data.policyBasis,
    useLabel: data.useLabel,
    largestStopped: data.largestStopped ?? [],
    trends: projectedTrends,
    actions,
    alerts,
    clusters: (data.clusters ?? []).map((c: any, i: number) => ({ ...c, runwayDays: runways[i].soonest?.daysToThreshold ?? null, runwayResource: runways[i].soonest?.resource ?? null })),
    nodes: data.nodes ?? [],
    pools: data.storagePools ?? [],
    stopped: stopped ?? { count: 0, vcpu: 0, ramBytes: 0, diskBytes: 0 },
    thresholds: data.thresholds,
  }, t)
}

export async function resourceReport(req: Request, data: any, en: boolean): Promise<Response> {
  const headers = { 'x-demo-mode': 'true', 'Cache-Control': 'no-store' }
  const html = await resourceReportHtml(data, en, new URL(req.url).searchParams.get('connectionId') || undefined)
  if (!html) return NextResponse.json({ error: 'connection not found' }, { status: 404, headers })
  const { renderPdf } = await import('@/lib/reporting/weasyprintClient')
  const out = await renderPdf(html)
  if (!out.ok || !out.pdf) return NextResponse.json({ error: out.error || 'PDF generation failed' }, { status: 503, headers })

  return new NextResponse(new Uint8Array(out.pdf), {
    headers: { ...headers, 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="capacity-demo-${new Date().toISOString().slice(0, 10)}.pdf"` },
  })
}
