import { escapeHtml } from '@/lib/compliance/report/escapeHtml'

import type { ClusterCapacity, NodeCapacity, StoppedAllocation, StoragePoolCapacity, Thresholds } from './capacity'

export type ReportTranslator = (key: string, params?: Record<string, string | number>) => string

export type ReportAlert = {
  resource: 'cpu' | 'ram' | 'storage'
  currentValue: number
  predictedValue?: number
  daysToThreshold: number | null
  threshold: number
  trendType?: string
}

/** Running guest that could give back memory or vCPUs (overview `topOverprovisioned`). */
export type ReportRightsize = {
  name: string
  node: string
  connName?: string
  cpuAllocated: number
  ramAllocatedGB: number
  ramUsedPct: number
  recommendedCpu: number
  recommendedRamGB: number
  potentialSavings: { cpu: number; ramGB: number }
}

export type ReportStoppedGuest = { name: string; node: string; connName?: string; vcpu: number; ramBytes: number }

/** One "to handle" item, already put in words by the caller. */
export type ReportAction = { severity: 'critical' | 'warning' | 'info'; target: string; text: string; todo: string }

export type ReportTrendPoint = {
  cpu?: number
  ram?: number
  storage?: number
  cpuProjection?: number
  ramProjection?: number
  storageProjection?: number
}

export type CapacityReportInput = {
  /** MOAVI: 줄일 수 있는 VM 의 판단 정책 한 줄 — 있으면 '작성 기준'의 고정 계산식 대신 */
  policyBasis?: string
  /** MOAVI: 사용률 열 이름 — 판단 정책의 판단 값(p95 등). 없으면 기본 이름 */
  useLabel?: string
  scope: string
  /** Clusters of the scope, listed under it. */
  scopeClusters?: string[]
  generatedAt: string
  author?: string
  productVersion?: string
  period?: { start: string; end: string; days: number } | null
  brandColor: string
  logoDataUri: string
  appName: string
  healthScore: number
  kpis: {
    cpuPct: number
    ramPct: number
    storageUsed: number
    storageTotal: number
    vmsRunning: number
    vmsTotal: number
  }
  overprovisioning?: {
    cpu: { allocated: number; used: number; physical: number }
    ram: { allocated: number; used: number; physical: number }
    perNode: { name: string; connectionId?: string; ramRatio: number }[]
    topOverprovisioned: ReportRightsize[]
    /** Sum of the per-VM savings over every running VM (the page shows the same). */
    recoverable?: { ramGB: number; cpu: number; vms: number }
  } | null
  largestStopped?: ReportStoppedGuest[]
  /** History then the 30 projected days, as the page chart draws them. */
  trends?: ReportTrendPoint[]
  actions?: ReportAction[]
  alerts: ReportAlert[]
  clusters: Array<ClusterCapacity & { runwayDays: number | null; runwayResource: string | null }>
  nodes: NodeCapacity[]
  pools: StoragePoolCapacity[]
  stopped: StoppedAllocation
  thresholds: Thresholds
}

const GiB = 1024 ** 3
const PROJECTION_DAYS = 30

export function formatBytes(bytes: number): string {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))

  return `${Number.parseFloat((bytes / 1024 ** i).toFixed(1))} ${units[i]}`
}

const pct = (value: number) => `${Math.round(value)}%`
const num = (value: number) => Math.round(value).toLocaleString('en-US')

function level(value: number, warning: number, critical: number): 'crit' | 'warn' | 'ok' {
  if (value >= critical) return 'crit'
  if (value >= warning) return 'warn'
  return 'ok'
}

/** Inline SVG of the history and the projection, drawn for WeasyPrint (no script). */
function trendSvg(points: ReportTrendPoint[], warning: number): string {
  if (points.length < 2) return ''
  const W = 640, H = 170, pl = 34, pr = 8, pt = 8, pb = 20
  const X = (i: number) => pl + (i / (points.length - 1)) * (W - pl - pr)
  const Y = (v: number) => pt + (1 - Math.min(100, Math.max(0, v)) / 100) * (H - pt - pb)
  const histEnd = Math.max(0, points.length - PROJECTION_DAYS - 1)
  const line = (key: keyof ReportTrendPoint, color: string, dashed: boolean) => {
    const coords = points
      .map((p, i) => (typeof p[key] === 'number' && Number.isFinite(p[key]) ? `${X(i).toFixed(1)},${Y(p[key] as number).toFixed(1)}` : null))
      .filter(Boolean)
    if (coords.length < 2) return ''

    return `<polyline fill="none" stroke="${color}" stroke-width="1.6"${dashed ? ' stroke-dasharray="4 3"' : ''} points="${coords.join(' ')}"/>`
  }

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%">`
  for (const v of [0, 25, 50, 75, 100]) {
    svg += `<line x1="${pl}" x2="${W - pr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#eef1f5"/><text x="${pl - 5}" y="${Y(v) + 3}" font-size="9" text-anchor="end" fill="#6b7280">${v}%</text>`
  }
  svg += `<rect x="${X(histEnd)}" y="${pt}" width="${W - pr - X(histEnd)}" height="${H - pt - pb}" fill="#f6f8fc"/>`
  svg += `<line x1="${pl}" x2="${W - pr}" y1="${Y(warning)}" y2="${Y(warning)}" stroke="#b91c1c" stroke-dasharray="4 3"/>`
  svg += line('ram', '#7c4dff', false) + line('ramProjection', '#7c4dff', true)
  svg += line('cpu', '#0891b2', false) + line('cpuProjection', '#0891b2', true)
  svg += line('storage', '#ea7a1a', false) + line('storageProjection', '#ea7a1a', true)

  return `${svg}</svg>`
}

// A self-contained page for the WeasyPrint sidecar (no external resource: it runs
// with base_url=None). Every value coming from Proxmox or the database is escaped.
// MOAVI: laid out as a report (document details, sign-off box, conclusions first,
// savings, forecast, actions, appendices), not as a dump of the page tables.
export function capacityReportHtml(input: CapacityReportInput, t: ReportTranslator): string {
  const e = (value: string | number) => escapeHtml(String(value))
  const { thresholds: th } = input
  const days = (value: number | null) => (value === null ? t('beyondHorizon') : t('days', { days: value }))
  const resource = (r: string) => t(`resource.${r}`)
  const title = t('title')
  const over = input.overprovisioning ?? null
  // MOAVI: the sum of the per-VM savings, so the figure matches the list of VMs
  // (one sum over the estate let busy VMs hide what idle ones waste).
  const listed = over?.topOverprovisioned ?? []
  const ramFree = over ? Math.round(over.recoverable?.ramGB ?? listed.reduce((s, vm) => s + vm.potentialSavings.ramGB, 0)) : null
  const cpuFree = over ? (over.recoverable?.cpu ?? listed.reduce((s, vm) => s + vm.potentialSavings.cpu, 0)) : null
  const ramRatio = over && over.ram.physical > 0 ? over.ram.allocated / over.ram.physical : null
  const ramRatioAfter = over && ramFree !== null && over.ram.physical > 0 ? Math.max(0, over.ram.allocated - ramFree) / over.ram.physical : null
  const cpuRatio = over && over.cpu.physical > 0 ? over.cpu.allocated / over.cpu.physical : null
  const share = (part: number, whole: number) => (whole > 0 ? Math.min(100, (part / whole) * 100) : 0)
  const ratio = (value: number | null, digits = 2) => (value === null ? '-' : `${value.toFixed(digits)} : 1`)
  const stoppedGiB = Math.round(input.stopped.ramBytes / GiB)
  const actions = input.actions ?? []
  const counts = { critical: 0, warning: 0, info: 0 }
  for (const a of actions) counts[a.severity]++
  const vms = (over?.topOverprovisioned ?? [])
  const sumRam = vms.reduce((s, vm) => s + vm.potentialSavings.ramGB, 0)
  const sumCpu = vms.reduce((s, vm) => s + vm.potentialSavings.cpu, 0)
  const where = (conn: string | undefined, node: string) => (conn ? `${conn} · ${node}` : node)

  // --- 1. conclusions, from the figures only
  const conclusions: string[] = []
  if (over && ramFree !== null) {
    conclusions.push(t('c.ram', { allocated: num(over.ram.allocated), used: num(over.ram.used), free: num(ramFree) }))
  }
  if (cpuFree !== null) conclusions.push(t('c.cpu', { vcpu: num(cpuFree), count: input.stopped.count, ram: stoppedGiB }))
  const urgent = actions.filter(a => a.severity === 'critical').slice(0, 2).map(a => a.text)
  if (urgent.length) conclusions.push(t('c.urgent', { items: urgent.join(' / ') }))
  conclusions.push(t('c.score', { score: input.healthScore, critical: counts.critical, warning: counts.warning, info: counts.info }))

  const fig = (label: string, value: string, unit: string, note: string, key = false) => `
    <td class="fig${key ? ' key' : ''}"><div class="l">${e(label)}</div><div class="v">${e(value)}<small>${e(unit)}</small></div><div class="s">${e(note)}</div></td>`

  const bar = (usedPct: number, dark: string, light: string) => `<table class="bar"><tr><td style="width:${usedPct.toFixed(1)}%;background:${dark}"></td><td style="background:${light}"></td></tr></table>`

  const vmRows = vms.map(vm => `
    <tr>
      <td>${e(vm.name)}</td><td>${e(where(vm.connName, vm.node))}</td>
      <td class="r">${e(`${num(vm.ramAllocatedGB)} GB`)}</td><td class="r">${e(pct(vm.ramUsedPct))}</td><td class="r">${e(`${num(vm.recommendedRamGB)} GB`)}</td>
      <td class="r cut">${e(vm.potentialSavings.ramGB > 0 ? `−${num(vm.potentialSavings.ramGB)} GB` : '—')}</td>
      <td class="r">${e(vm.cpuAllocated)}</td><td class="r">${e(vm.recommendedCpu)}</td><td class="r">${e(vm.potentialSavings.cpu > 0 ? `−${vm.potentialSavings.cpu}` : '—')}</td>
    </tr>`).join('')

  const stoppedRows = (input.largestStopped ?? []).map(vm => `
    <tr><td>${e(vm.name)}</td><td>${e(where(vm.connName, vm.node))}</td><td class="r">${e(formatBytes(vm.ramBytes))}</td><td class="r">${e(vm.vcpu)}</td></tr>`).join('')

  const trendLabel = (type?: string) => (type ? t(`trend.${type}`) : '-')
  const alertRows = input.alerts.map(a => `
    <tr>
      <td>${e(resource(a.resource))}</td>
      <td class="r">${e(pct(a.currentValue))}</td>
      <td class="r">${e(typeof a.predictedValue === 'number' ? pct(a.predictedValue) : '-')}</td>
      <td class="r">${e(pct(a.threshold))}</td>
      <td class="r ${a.daysToThreshold !== null && a.daysToThreshold <= 30 ? 'crit' : a.daysToThreshold !== null && a.daysToThreshold <= 120 ? 'warn' : ''}">${e(days(a.daysToThreshold))}</td>
      <td>${e(trendLabel(a.trendType))}</td>
    </tr>`).join('')

  const sevClass = { critical: 'h', warning: 'm', info: 'l' } as const
  const actionRows = actions.map(a => `
    <tr><td><span class="sev ${sevClass[a.severity]}">${e(t(`severity.${a.severity}`))}</span></td><td>${e(a.target)}</td><td>${e(a.text)}</td><td>${e(a.todo)}</td></tr>`).join('')

  const n1Label = (c: CapacityReportInput['clusters'][number]) => {
    if (!c.nPlusOne.applicable) return t('notApplicable')

    return c.nPlusOne.ok ? t('n1Ok') : t('n1Ko')
  }
  const runwayLabel = (c: CapacityReportInput['clusters'][number]) => {
    if (!c.runwayResource) return days(null)

    return `${days(c.runwayDays)} (${resource(c.runwayResource)})`
  }

  const clusterRows = input.clusters.map(c => `
    <tr>
      <td><strong>${e(c.name)}</strong></td>
      <td class="r">${e(`${c.nodesOnline}/${c.nodesTotal}`)}</td>
      <td class="r ${level(c.cpu.usedPct, th.cpu.warning, th.cpu.critical)}">${e(pct(c.cpu.usedPct))}</td>
      <td class="r ${level(c.ram.usedPct, th.ram.warning, th.ram.critical)}">${e(pct(c.ram.usedPct))}</td>
      <td class="r ${level(c.storage.pct, th.storage.warning, th.storage.critical)}">${e(pct(c.storage.pct))}</td>
      <td class="r">${e(`${c.cpu.ratio.toFixed(1)} : 1`)}</td>
      <td class="${c.nPlusOne.ok === false ? 'crit' : c.nPlusOne.applicable ? 'ok' : ''}">${e(n1Label(c))}</td>
      <td class="r">${e(runwayLabel(c))}</td>
    </tr>`).join('')

  const poolRows = input.pools.map(p => `
    <tr>
      <td><strong>${e(p.name)}</strong></td>
      <td>${e(p.connectionName)}</td>
      <td>${e(p.node ?? t('shared'))}</td>
      <td class="r ${level(p.pct, th.storage.warning, th.storage.critical)}">${e(pct(p.pct))}</td>
      <td class="r">${e(`${formatBytes(p.used)} / ${p.unlimited ? '∞' : formatBytes(p.total)}`)}</td>
      <td class="r">${e(days(p.daysToThreshold))}</td>
    </tr>`).join('')

  const ramRatioOf = (n: NodeCapacity) => over?.perNode.find(p => p.name === n.node && (!p.connectionId || p.connectionId === n.connectionId))?.ramRatio
  const nodeRows = input.nodes.map(n => {
    const rr = ramRatioOf(n)

    return `
    <tr>
      <td>${e(n.connectionName)}</td>
      <td><strong>${e(n.node)}</strong>${n.online ? '' : ` <span class="crit">(${e(t('offline'))})</span>`}</td>
      <td class="r ${level(n.cpuPct, th.cpu.warning, th.cpu.critical)}">${e(n.online ? pct(n.cpuPct) : '-')}</td>
      <td class="r ${level(n.ramPct, th.ram.warning, th.ram.critical)}">${e(n.online ? pct(n.ramPct) : '-')}</td>
      <td class="r">${e(n.cores > 0 ? `${(n.vcpuAllocated / n.cores).toFixed(1)} : 1` : '-')}</td>
      <td class="r ${typeof rr === 'number' && rr > 1.3 ? 'crit' : ''}">${e(typeof rr === 'number' ? `${rr.toFixed(2)} : 1` : '-')}</td>
      <td class="r">${e(`${n.guestsRunning}/${n.guestsTotal}`)}</td>
    </tr>`
  }).join('')

  const scopeLine = input.scopeClusters?.length ? `${input.scope} (${input.scopeClusters.join(', ')})` : input.scope
  const footer = `${title} · ${input.scope} · ${input.generatedAt}`
  const section = (n: string, name: string) => `<h2><span class="n">${e(n)}</span>${e(name)}</h2>`
  const empty = (cols: number) => `<tr><td colspan="${cols}" class="muted">${e(t('none'))}</td></tr>`

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>${e(title)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm 18mm; @bottom-left { content: element(ft); } @bottom-right { content: counter(page) " / " counter(pages); font-size: 8pt; color: #6b7280; } }
  body { font-family: 'NanumGothic', 'Nanum Gothic', 'DejaVu Sans', sans-serif; font-size: 9pt; color: #1f2937; line-height: 1.5; } /* MOAVI: 보고서 가독성 */
  .ft { position: running(ft); font-size: 8pt; color: #6b7280; }
  table.head { width: 100%; border-collapse: collapse; border-bottom: 3px solid #0f1b33; }
  table.head td { vertical-align: top; padding: 0 0 8px; }
  .brand { font-weight: bold; color: #0f1b33; font-size: 10pt; }
  .brand img { height: 22px; vertical-align: middle; }
  h1 { font-size: 18pt; margin: 4px 0 2px; }
  .sub { color: #5b6576; font-size: 9pt; }
  table.sign { border-collapse: collapse; font-size: 8pt; text-align: center; margin-left: auto; }
  table.sign td, table.sign th { border: 1px solid #9ca3af; width: 16mm; }
  table.sign th { background: #f3f4f6; font-weight: normal; padding: 2px; }
  table.sign td { height: 13mm; }
  table.sign .v { width: 6mm; background: #f3f4f6; }
  table.meta { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 8.5pt; }
  table.meta th { background: #f3f4f6; text-align: left; width: 16%; padding: 4px 6px; border: 1px solid #d1d5db; font-weight: bold; }
  table.meta td { padding: 4px 6px; border: 1px solid #d1d5db; }
  h2 { font-size: 12pt; margin: 16px 0 6px; color: #0f1b33; page-break-after: avoid; }
  h2 .n { color: #1668e3; margin-right: 6px; }
  h3 { font-size: 9.5pt; margin: 10px 0 4px; page-break-after: avoid; }
  .concl { border: 1.5px solid #0f1b33; border-radius: 3px; padding: 6px 10px 6px 4px; background: #f8fafc; }
  .concl ol { margin: 0; padding-left: 20px; }
  .concl li { margin: 2px 0; }
  table.figs { width: 100%; border-collapse: separate; border-spacing: 6px 0; margin: 8px -6px 0; }
  td.fig { border: 1px solid #d1d5db; border-radius: 3px; padding: 6px 8px; width: 25%; vertical-align: top; }
  td.fig .l { font-size: 8pt; color: #5b6576; }
  td.fig .v { font-size: 15pt; font-weight: bold; line-height: 1.2; }
  td.fig .v small { font-size: 8pt; color: #5b6576; margin-left: 2px; }
  td.fig .s { font-size: 7.5pt; color: #5b6576; }
  td.fig.key { border: 2px solid #7c4dff; background: #f6f2ff; }
  td.fig.key .v { color: #5b2fd6; }
  table.two { width: 100%; border-collapse: collapse; }
  table.two > tbody > tr > td { width: 50%; vertical-align: top; padding-right: 10px; }
  table.bar { width: 100%; height: 12px; border-collapse: collapse; border: 1px solid #d1d5db; margin: 3px 0 2px; }
  table.bar td { padding: 0; height: 12px; }
  table.t { width: 100%; border-collapse: collapse; font-size: 8.5pt; margin-top: 2px; }
  table.t th { background: #eef1f6; border-top: 1.5px solid #0f1b33; border-bottom: 1px solid #9ca3af; padding: 4px 5px; text-align: left; }
  table.t td { border-bottom: 1px solid #e5e7eb; padding: 3px 5px; }
  table.t .r { text-align: right; }
  table.t tfoot td { font-weight: bold; border-top: 1.5px solid #0f1b33; background: #f8fafc; }
  tr { page-break-inside: avoid; }
  .cut { color: #5b2fd6; font-weight: bold; }
  .ok { color: #15803d; } .warn { color: #b45309; font-weight: bold; } .crit { color: #b91c1c; font-weight: bold; }
  .sev { padding: 0 5px; border-radius: 2px; font-size: 8pt; font-weight: bold; }
  .sev.h { background: #fdecec; color: #b91c1c; } .sev.m { background: #fff4e0; color: #b45309; } .sev.l { background: #eef1f5; color: #5b6576; }
  .small, .muted { color: #5b6576; font-size: 8pt; }
  .sw { display: inline-block; width: 7px; height: 7px; margin: 0 3px 0 8px; }
  ul.small { margin: 0; padding-left: 16px; }
</style></head>
<body>
  <div class="ft">${e(footer)}</div>

  <table class="head"><tr>
    <td>
      <div class="brand">${input.logoDataUri ? `<img src="${e(input.logoDataUri)}" alt=""> ` : ''}${e(input.appName)}</div>
      <h1>${e(title)}</h1>
      <div class="sub">${e(t('subtitle'))}</div>
    </td>
    <td style="width:62mm">
      <table class="sign"><tr><th class="v" rowspan="2">${e(t('sign.title'))}</th><th>${e(t('sign.author'))}</th><th>${e(t('sign.review'))}</th><th>${e(t('sign.approve'))}</th></tr><tr><td></td><td></td><td></td></tr></table>
    </td>
  </tr></table>

  <table class="meta">
    <tr><th>${e(t('meta.scope'))}</th><td>${e(scopeLine)}</td><th>${e(t('meta.date'))}</th><td>${e(input.generatedAt)}</td></tr>
    <tr><th>${e(t('meta.period'))}</th><td>${e(input.period ? t('meta.periodValue', { days: input.period.days, start: input.period.start, end: input.period.end }) : '-')}</td><th>${e(t('meta.system'))}</th><td>${e([input.appName, input.productVersion].filter(Boolean).join(' '))}</td></tr>
    <tr><th>${e(t('meta.author'))}</th><td>${e(input.author || '-')}</td><th>${e(t('meta.thresholds'))}</th><td>${e(t('meta.thresholdsValue', { cpuW: th.cpu.warning, cpuC: th.cpu.critical, ramW: th.ram.warning, ramC: th.ram.critical, stW: th.storage.warning, stC: th.storage.critical }))}</td></tr>
  </table>

  ${section('1.', t('summary'))}
  <div class="concl"><ol>${conclusions.map(c => `<li>${e(c)}</li>`).join('')}</ol></div>
  <table class="figs"><tr>
    ${fig(t('fig.ram'), ramFree === null ? '-' : num(ramFree), 'GB', over && over.ram.allocated > 0 && ramFree !== null ? t('fig.ramNote', { pct: Math.round(share(ramFree, over.ram.allocated)) }) : '', true)}
    ${fig(t('fig.cpu'), cpuFree === null ? '-' : num(cpuFree), 'vCPU', over ? t('fig.cpuNote', { allocated: num(over.cpu.allocated), used: num(over.cpu.used) }) : '')}
    ${fig(t('fig.stopped'), String(stoppedGiB), 'GB', t('fig.stoppedNote', { count: input.stopped.count, vcpu: input.stopped.vcpu }))}
    ${fig(t('fig.health'), String(input.healthScore), '/ 100', t('fig.healthNote', { running: input.kpis.vmsRunning, total: input.kpis.vmsTotal }))}
  </tr></table>

  ${section('2.', t('savings'))}
  <h3>${e(t('alloc'))}</h3>
  ${over ? `<table class="two"><tr>
    <td><strong>${e(t('memory'))}</strong> <span class="small">${e(t('allocRam', { physical: num(over.ram.physical), ratio: ratio(ramRatio) }))}</span>
      ${bar(share(over.ram.used, over.ram.allocated), '#5b2fd6', '#c9b6ff')}
      <div class="small"><span class="sw" style="background:#5b2fd6;margin-left:0"></span>${e(t('used', { value: `${num(over.ram.used)} GB` }))}<span class="sw" style="background:#c9b6ff"></span>${e(t('idle', { value: `${num(Math.max(0, over.ram.allocated - over.ram.used))} GB` }))}</div></td>
    <td><strong>CPU</strong> <span class="small">${e(t('allocCpu', { physical: num(over.cpu.physical), ratio: ratio(cpuRatio) }))}</span>
      ${bar(share(over.cpu.used, over.cpu.allocated), '#0e7490', '#a5e3ef')}
      <div class="small"><span class="sw" style="background:#0e7490;margin-left:0"></span>${e(t('used', { value: num(over.cpu.used) }))}<span class="sw" style="background:#a5e3ef"></span>${e(t('idle', { value: num(Math.max(0, over.cpu.allocated - over.cpu.used)) }))}</div></td>
  </tr></table>
  ${ramFree ? `<p class="small" style="margin:4px 0 0">${e(t('after', { before: ratio(ramRatio), after: ratio(ramRatioAfter) }))}</p>` : ''}` : `<p class="muted">${e(t('none'))}</p>`}

  <h3>${e(t('vmsTitle'))}</h3>
  <table class="t"><thead><tr><th>VM</th><th>${e(t('colWhere'))}</th><th class="r">${e(t('colRam'))}</th><th class="r">${e(input.useLabel || t('colUse'))}</th><th class="r">${e(t('colAdvised'))}</th><th class="r">${e(t('colRamCut'))}</th><th class="r">vCPU</th><th class="r">${e(t('colAdvised'))}</th><th class="r">${e(t('colCpuCut'))}</th></tr></thead>
  <tbody>${vmRows || empty(9)}</tbody>
  ${vms.length ? `<tfoot><tr><td colspan="5">${e(t('sumRow', { count: vms.length }))}</td><td class="r cut">${e(`−${num(sumRam)} GB`)}</td><td colspan="2"></td><td class="r">${e(`−${sumCpu}`)}</td></tr></tfoot>` : ''}</table>

  <h3>${e(t('stoppedTitle'))}</h3>
  <table class="t"><thead><tr><th>VM</th><th>${e(t('colWhere'))}</th><th class="r">${e(t('memory'))}</th><th class="r">vCPU</th></tr></thead>
  <tbody>${stoppedRows || empty(4)}</tbody></table>
  <p class="small">${e(t('stoppedNote'))}</p>

  ${section('3.', t('forecast'))}
  ${trendSvg(input.trends ?? [], th.ram.warning)}
  <div class="small" style="margin:2px 0 6px"><span class="sw" style="background:#7c4dff;margin-left:0"></span>${e(resource('ram'))}<span class="sw" style="background:#0891b2"></span>CPU<span class="sw" style="background:#ea7a1a"></span>${e(resource('storage'))} · ${e(t('chartNote'))}</div>
  <table class="t"><thead><tr><th>${e(t('colResource'))}</th><th class="r">${e(t('colCurrent'))}</th><th class="r">${e(t('colPredicted'))}</th><th class="r">${e(t('colThreshold'))}</th><th class="r">${e(t('colRunway'))}</th><th>${e(t('colTrend'))}</th></tr></thead>
  <tbody>${alertRows || empty(6)}</tbody></table>

  ${section('4.', t('actions'))}
  <table class="t"><thead><tr><th>${e(t('colSeverity'))}</th><th>${e(t('colTarget'))}</th><th>${e(t('colDetail'))}</th><th>${e(t('colTodo'))}</th></tr></thead>
  <tbody>${actionRows || empty(4)}</tbody></table>

  ${section(t('appendix', { letter: 'A' }), t('clusters'))}
  <table class="t"><thead><tr><th>${e(t('colCluster'))}</th><th class="r">${e(t('colNodes'))}</th><th class="r">CPU</th><th class="r">${e(resource('ram'))}</th><th class="r">${e(resource('storage'))}</th><th class="r">${e(t('colVcpuRatio'))}</th><th>N+1</th><th class="r">${e(t('colRunway'))}</th></tr></thead>
  <tbody>${clusterRows || empty(8)}</tbody></table>

  ${section(t('appendix', { letter: 'B' }), t('pools'))}
  <table class="t"><thead><tr><th>${e(t('colPool'))}</th><th>${e(t('colCluster'))}</th><th>${e(t('colScope'))}</th><th class="r">${e(t('colUsage'))}</th><th class="r">${e(t('colCapacity'))}</th><th class="r">${e(t('colRunway'))}</th></tr></thead>
  <tbody>${poolRows || empty(6)}</tbody></table>

  ${section(t('appendix', { letter: 'C' }), t('nodes'))}
  <table class="t"><thead><tr><th>${e(t('colCluster'))}</th><th>${e(t('colNode'))}</th><th class="r">CPU</th><th class="r">${e(resource('ram'))}</th><th class="r">${e(t('colVcpuRatio'))}</th><th class="r">${e(t('colRamRatio'))}</th><th class="r">${e(t('guests'))}</th></tr></thead>
  <tbody>${nodeRows || empty(7)}</tbody></table>

  ${section(t('appendix', { letter: 'D' }), t('basis'))}
  <ul class="small">
    ${input.policyBasis ? `<li>${e(input.policyBasis)}</li>` : `<li>${e(t('basis1'))}</li>
    <li>${e(t('basis2'))}</li>`}
    <li>${e(t('method', { cpuW: th.cpu.warning, cpuC: th.cpu.critical, ramW: th.ram.warning, ramC: th.ram.critical, stW: th.storage.warning, stC: th.storage.critical }))}</li>
  </ul>
</body></html>`
}
