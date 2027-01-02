// MOAVI 데모 — MOAVI 전용 API(하드웨어(BMC)·VM 상태 감시·GPU·AI·한국형 보고서·공유 스토리지 등)의 가짜 응답
//
//  데모 이미지(moavi-frontend:demo)에만 들어갑니다. 개발 소스(moavi/overlay)와 별개:
//    moavi/demo/apply-demo.py 가 CI 데모 빌드에서만 frontend/src/lib/moavi/demo/ 로 복사하고
//    lib/demo/demo-api.ts 의 demoResponse() 앞단에 이 함수를 끼웁니다.
//  자료는 기존 데모 클러스터(mock-data.json: 운영 클러스터 12노드·가상서버)에 맞춤
//  변경 요청(저장·실행·할당)은 '데모에서는 할 수 없음'으로 응답 — 보고서 만들기만 실제로 동작
//
//  최상위에서는 Edge 호환 모듈만 가져옴 (보고서 변환기는 요청 때 동적 import)

import { NextResponse } from 'next/server'
import { kubeDemoResponse } from './kubeDemo' // 쿠버네티스 화면 가짜 응답
import { hvDemoAddresses, hvDemoConns } from './hvDemo' // Hyper-V · Nutanix · XenServer 가짜 자료
import { guestNetworks } from './guestNet' // Proxmox VM 의 MAC·IP·네트워크
import { resourceReport, resourceSavings } from './resourceDemo' // 리소스 화면 절감 자료 · PDF 보고서
import { moavi12DemoResponse } from './moavi12Demo' // 1.2 화면(SDN 편집·컨테이너 이동·vMotion·cloud-init) 가짜 응답
import { demoRightsizing, rightsizingDemo } from './rightsizingDemo' // 리소스 › 줄일 수 있는 VM 판단 정책
import { overprovisioningFromPolicy, policyLine, usageColLabel } from '@/lib/moavi/rightsizing/model'

import mockDataJson from '@/lib/demo/mock-data.json'
import { DEFAULT_LAYOUT } from '@/components/dashboard/types'
import { EXTRA_MOCKS, demoResourcesOverview } from '@/lib/demo/demo-api' // 서로 가져오지만 요청 처리 때만 씀
import { EDITION_FEATURES } from '@/lib/license/features' // 판 전환: 스탠다드 기능 목록
import { basicForecastReading, buildForecastDigest, dataConfidence } from '@/lib/resources/forecastInsights'
import { basicPlan, buildPlanLevers } from '@/lib/resources/optimizationPlan'
import { calculateImprovedPredictions } from '@/app/(dashboard)/infrastructure/resources/algorithms/improvedPrediction'
import { calculateHealthScoreWithDetails } from '@/app/(dashboard)/infrastructure/resources/algorithms/healthScore'
import { computeClusterRunway } from '@/app/(dashboard)/infrastructure/resources/algorithms/capacityPlanning'
import { DEFAULT_HISTORY_WINDOW_DAYS } from '@/app/(dashboard)/infrastructure/resources/algorithms/historyWindow'

const MOCK: Record<string, any> = mockDataJson as any
const HDR = { 'x-demo-mode': 'true' }
const CONN = 'demo-pve-cluster-001'
const H = 3600_000
// 홈 첫 줄(숫자 카드) 아래에 데이터센터 지도를 넣고 나머지는 그만큼 내림
const MAP_H = 10
const DEMO_LAYOUT = [
  ...DEFAULT_LAYOUT.map(w => (w.y >= 4 ? { ...w, y: w.y + MAP_H } : w)),
  { id: 'map-1', type: 'moavi-map', x: 0, y: 4, w: 12, h: MAP_H },
]
const DAY = 24 * H

const json = (body: any, status = 200) => NextResponse.json(body, { status, headers: HDR })
const isEn = (req: Request) => /(?:^|;\s*)NEXT_LOCALE=en(?:;|$)/.test(req.headers.get('cookie') || '')
const pick = (en: boolean) => (ko: string, e: string) => (en ? e : ko)

// 0~1 사이 고정 난수 (같은 입력이면 같은 값 — 새로 고쳐도 화면이 바뀌지 않게)
function rnd(seed: number) {
  const x = Math.sin(seed * 9301 + 49297) * 233280
  return x - Math.floor(x)
}

function clusterName(id = CONN) {
  return (MOCK['/api/v1/connections']?.data || []).find((c: any) => c.id === id)?.name || 'Production Cluster'
}
function demoNodes(): any[] {
  const list = MOCK[`/api/v1/connections/${CONN}/nodes`]?.data || []
  return [...list].sort((a: any, b: any) => String(a.node).localeCompare(String(b.node)))
}
function demoVms(): any[] {
  return MOCK[`/api/v1/connections/${CONN}/resources`]?.data || []
}
// 리소스 화면의 두 클러스터(운영·재해복구) — 재해복구 쪽 자료는 기존 데모 처리(EXTRA_MOCKS)에 있음
const RESOURCE_CONNS = [CONN, 'demo-pve-dr-001']
function connVms(id: string): any[] {
  return MOCK[`/api/v1/connections/${id}/resources`]?.data || (EXTRA_MOCKS as any)[`GET:/api/v1/connections/${id}/resources`]?.data || []
}
function connNodes(id: string): any[] {
  const list = MOCK[`/api/v1/connections/${id}/nodes`]?.data || (EXTRA_MOCKS as any)[`GET:/api/v1/connections/${id}/nodes`]?.data || []
  return [...list].sort((a: any, b: any) => String(a.node).localeCompare(String(b.node)))
}

// ---------------------------------------------------------------- 하드웨어(BMC)
type Sev = 'warning' | 'critical'
type Bi = { ko: string; en: string }
// 이상이 있는 서버 (나머지는 정상)
const HW_ISSUES: Record<number, { health: 'Warning' | 'Critical'; key: string; sev: Sev; text: Bi; sinceH: number; log: string }> = {
  3: { health: 'Warning', key: 'fan:FAN4', sev: 'warning', text: { ko: '팬 FAN4 회전수 낮음 (2,100 RPM, 기준 3,000 RPM 이상)', en: 'Fan FAN4 speed low (2,100 RPM, expected ≥ 3,000 RPM)' }, sinceH: 5, log: '팬 FAN4 회전수 하한 경고' },
  6: { health: 'Critical', key: 'psu:PSU2', sev: 'critical', text: { ko: '전원공급장치 PSU2 이상 — 입력 전원 끊김 (이중화 상실)', en: 'Power supply PSU2 failed — input power lost (redundancy lost)' }, sinceH: 2, log: '전원공급장치 PSU2 입력 전원 끊김' },
}
const VENDORS = [
  { vendor: 'Dell', manufacturer: 'Dell Inc.', model: 'PowerEdge R760', bmcModel: 'iDRAC9', bmcFirmware: '7.10.30.00', bios: '2.3.5' },
  { vendor: 'HPE', manufacturer: 'HPE', model: 'ProLiant DL380 Gen11', bmcModel: 'iLO 6', bmcFirmware: '1.62', bios: 'U54 v2.30' },
  { vendor: 'Lenovo', manufacturer: 'Lenovo', model: 'ThinkSystem SR650 V3', bmcModel: 'XCC2', bmcFirmware: '3.10', bios: 'ESE122T' },
]

// BMC 를 등록한 서버: 운영 클러스터 노드 + DR 클러스터 노드(기존 데모의 pve-dr-01~04)
const DR_CONN = 'demo-pve-dr-001'
function hwNodes(): any[] {
  const prod = demoNodes().map((n: any) => ({ ...n, connId: CONN }))
  const drList = (MOCK[`/api/v1/connections/${DR_CONN}/nodes`]?.data || []).map((n: any) => n.node).filter(Boolean)
  const dr = (drList.length ? drList : ['pve-dr-01', 'pve-dr-02', 'pve-dr-03', 'pve-dr-04'])
    .map((node: string) => ({ node, maxmem: 256 * 1024 ** 3, connId: DR_CONN }))
  return [...prod, ...dr]
}

function hwServers(now: number) {
  return hwNodes().map((n: any, i: number) => {
    const v = VENDORS[i % VENDORS.length]
    const iss = HW_ISSUES[i]
    const t = (k: number) => Math.round(38 + rnd(i * 10 + k) * 22)
    const temps = [
      { name: 'CPU1 Temp', value: t(1), unit: '°C', health: 'OK', warn: 85, crit: 95 },
      { name: 'CPU2 Temp', value: t(2), unit: '°C', health: 'OK', warn: 85, crit: 95 },
      { name: 'Inlet Temp', value: Math.round(21 + rnd(i * 10 + 3) * 5), unit: '°C', health: 'OK', warn: 38, crit: 42 },
      { name: 'Exhaust Temp', value: Math.round(33 + rnd(i * 10 + 4) * 9), unit: '°C', health: 'OK', warn: 70, crit: 75 },
    ]
    const fans = [1, 2, 3, 4, 5, 6].map(f => {
      const low = iss?.key === `fan:FAN${f}`
      return { name: `FAN${f}`, value: low ? 2100 : Math.round(5200 + rnd(i * 20 + f) * 2400), unit: 'RPM', health: low ? 'Warning' : 'OK', warn: 3000, crit: 1500 }
    })
    const psuBad = iss?.key === 'psu:PSU2'
    const psus = [
      { name: 'PSU1', health: 'OK', watts: psuBad ? 612 : 318, present: true },
      { name: 'PSU2', health: psuBad ? 'Critical' : 'OK', watts: psuBad ? 0 : 302, present: true },
    ]
    const powerWatts = psus.reduce((a, p) => a + (p.watts || 0), 0)
    const at = (h: number) => new Date(now - h * H).toLocaleString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 16)
    const status = {
      vendor: v.vendor,
      bmcModel: v.bmcModel,
      bmcFirmware: v.bmcFirmware,
      manufacturer: v.manufacturer,
      model: v.model,
      serial: `KR${String(240100 + i * 37).padStart(8, '0')}`,
      uuid: `4c4c4544-0000-4000-8000-${String(100000000000 + i).slice(-12)}`,
      hostName: n.node,
      biosVersion: v.bios,
      powerState: 'On',
      health: iss?.health || 'OK',
      systemHealth: iss?.health || 'OK',
      cpu: { count: 2, model: 'Intel(R) Xeon(R) Gold 6430', health: 'OK' },
      memory: { totalGiB: Math.round((n.maxmem || 256 * 1024 ** 3) / 1024 ** 3), health: 'OK' },
      temps,
      fans,
      psus,
      powerWatts,
      issues: iss ? [iss.text] : [],
      alarms: iss ? [{ key: iss.key, severity: iss.sev, text: iss.text }] : [],
      log: iss ? [`${at(iss.sinceH)} ${iss.sev === 'critical' ? '[위험]' : '[경고]'} ${iss.log}`] : [],
      // 저장 장치·NIC 링크 (하드웨어 화면 시연용) — 3번째 노드는 업링크 하나를 꽂지 않은 상태
      storage: [
        { name: 'RAID Controller (PERC H755)', health: 'OK', drives: 6, bad: [] },
        { name: 'BOSS-N1 (Boot)', health: 'OK', drives: 2, bad: [] },
      ],
      nics: [1, 2, 3, 4].map(p => ({
        id: `NIC.${p}`, name: `NIC ${p}${p <= 2 ? ' (25GbE)' : ' (1GbE)'}`,
        link: (p === 4 || (i === 2 && p === 3) ? 'down' : 'up') as 'up' | 'down',
        speedMbps: p === 4 || (i === 2 && p === 3) ? null : p <= 2 ? 25000 : 1000, mac: '',
      })),
      sel: [],
    }
    return { id: `demo-bmc-${String(i + 1).padStart(2, '0')}`, name: `${n.node} (${v.bmcModel})`, host: `10.10.20.${11 + i}`, node: n.node, connId: n.connId, status, iss }
  })
}

function hwEvents(now: number) {
  const servers = hwServers(now)
  const ev: any[] = []
  for (const s of servers) {
    if (s.iss) ev.push({ at: now - s.iss.sinceH * H, serverId: s.id, name: s.name, key: s.iss.key, kind: 'new', severity: s.iss.sev, text: s.iss.text })
  }
  // 지난 기록 (발생 → 복구)
  const past = [
    { i: 1, key: 'temp:Inlet', sev: 'warning' as Sev, text: { ko: '흡기 온도 높음 (39°C, 경고 38°C)', en: 'Inlet temperature high (39°C, warning 38°C)' }, at: 9 * DAY + 3 * H, rec: 9 * DAY + H },
    { i: 8, key: 'mem:DIMM_B3', sev: 'warning' as Sev, text: { ko: '메모리 DIMM_B3 정정 가능 오류 증가', en: 'Memory DIMM_B3 correctable errors increasing' }, at: 17 * DAY, rec: 16 * DAY },
    { i: 10, key: 'reach', sev: 'critical' as Sev, text: { ko: 'BMC 응답 없음 (연속 3회)', en: 'BMC not responding (3 times in a row)' }, at: 23 * DAY + 2 * H, rec: 23 * DAY + H },
  ]
  for (const p of past) {
    const s = servers[p.i]
    if (!s) continue
    ev.push({ at: now - p.at, serverId: s.id, name: s.name, key: p.key, kind: 'new', severity: p.sev, text: p.text })
    ev.push({ at: now - p.rec, serverId: s.id, name: s.name, key: p.key, kind: 'recovered', severity: p.sev, text: p.text })
  }
  return { servers, events: ev.sort((a, b) => b.at - a.at) }
}

function hardwareList(en: boolean) {
  const now = Date.now()
  const { servers, events } = hwEvents(now)
  const rows = servers.map(s => ({
    id: s.id,
    name: s.name,
    host: s.host,
    node: s.node,
    connId: s.connId,
    status: { ...s.status, alarms: undefined, issues: s.status.issues.map(x => (en ? x.en : x.ko)) },
    error: null,
    checkedAt: new Date(now - 2 * 60_000).toISOString(),
  }))
  const count = (h: string) => rows.filter(r => r.status.health === h).length
  return {
    summary: { total: rows.length, ok: count('OK'), warning: count('Warning'), critical: count('Critical'), unreachable: 0, powerWatts: rows.reduce((a, r) => a + (r.status.powerWatts || 0), 0) },
    servers: rows,
    configured: true,
    canManage: true,
    monitor: { enabled: true, lastRunAt: now - 2 * 60_000 },
    events: events.map(e => ({ at: new Date(e.at).toISOString(), serverId: e.serverId, name: e.name, kind: e.kind, severity: e.severity, text: en ? e.text.en : e.text.ko })),
  }
}

function hardwareAlerts(en: boolean) {
  const now = Date.now()
  return {
    data: [...vmHealthAlerts(now, en).filter(a => a.severity === 'crit'), ...hwServers(now)
      .filter(s => s.iss)
      .sort((a, b) => (a.iss!.sev === b.iss!.sev ? 0 : a.iss!.sev === 'critical' ? -1 : 1))
      .map(s => ({
        id: `bmc-${s.id}-${s.iss!.key}`,
        severity: s.iss!.sev === 'critical' ? 'crit' : 'warn',
        message: s.iss!.text.ko,
        server: s.name,
        node: s.node,
        connId: s.connId,
        nodeOk: true,
        since: new Date(now - s.iss!.sinceH * H).toISOString(),
        ack: null,
        kind: 'bmc',
      })), ...demoUpsDiskAlerts(now, en), ...vmHealthAlerts(now, en).filter(a => a.severity !== 'crit')],
  }
}

function hardwareNode(url: URL, en: boolean) {
  const now = Date.now()
  const list = hwServers(now)
  const node = String(url.searchParams.get('node') || '').toLowerCase()
  // 연결 ID 까지 맞으면 그 서버, 아니면 노드 이름만으로 (데모 자료의 연결 ID 표기가 화면마다 다를 수 있음)
  const s = list.find(x => x.connId === url.searchParams.get('connId') && x.node.toLowerCase() === node) || list.find(x => x.node.toLowerCase() === node)
  if (!s) return { registered: false, canManage: true }
  const st = s.status
  return {
    registered: true,
    canManage: true,
    name: s.name,
    checkedAt: new Date(now - 2 * 60_000).toISOString(),
    error: null,
    health: st.health,
    vendor: st.vendor,
    model: `${st.manufacturer} ${st.model}`,
    serial: st.serial,
    bmcFirmware: st.bmcFirmware,
    biosVersion: st.biosVersion,
    powerState: st.powerState,
    summary: {
      maxTempC: Math.max(...st.temps.map(t => t.value)),
      fansOk: st.fans.filter(f => f.health === 'OK').length,
      fansTotal: st.fans.length,
      psuOk: st.psus.filter(p => p.health === 'OK').length,
      psuTotal: st.psus.length,
      watts: st.powerWatts,
    },
    issues: st.alarms.map(a => ({ severity: a.severity, text: en ? a.text.en : a.text.ko })),
    since: s.iss ? now - s.iss.sinceH * H : null,
    log: st.log,
  }
}

function hardwareMonitor(en: boolean) {
  const now = Date.now()
  const { servers, events } = hwEvents(now)
  return {
    config: { enabled: true, intervalMinutes: 5, failThreshold: 3, email: true, emailMinSeverity: 'warning', remindHours: 24, notifyRecovery: true, locale: en ? 'en' : 'ko', hasSmtpPassword: true },
    state: {
      running: false,
      lastRunAt: now - 2 * 60_000,
      lastMs: 4200,
      lastMail: null,
      servers: servers.map(s => ({
        id: s.id,
        name: s.name,
        node: s.node,
        checkedAt: now - 2 * 60_000,
        reachable: true,
        health: s.status.health,
        error: null,
        alarms: s.iss ? [{ key: s.iss.key, severity: s.iss.sev, text: en ? s.iss.text.en : s.iss.text.ko, since: now - s.iss.sinceH * H, notifiedAt: now - s.iss.sinceH * H + 60_000 }] : [],
        log: s.status.log,
      })),
      events: events.slice(0, 50).map(e => ({ ...e, text: en ? e.text.en : e.text.ko })),
    },
    mail: { available: true, enabled: true, host: 'smtp.demo.moavi.local', from: 'moavi@demo.moavi.local', defaultRecipients: ['infra@demo.moavi.local'], passwordHidden: true, needsPassword: false },
  }
}

// ---------------------------------------------------------------- VM 상태 감시
// 대시보드가 데모에서 꺼짐으로 보이는 VM(101·116)과 꺼진 224 에 이유(101 은 원인·근거 로그까지), 실행 중 몇 대에 응답 없음·의심·점검 중,
// 142 는 12분 전 노드 장애로 HA 가 다른 노드에서 다시 켬(예기치 않은 재시작)
const MIN = 60_000
type VhDemo = {
  vmid: number; state: string; ago: number; by?: string; task?: string; agent?: string; agentFails?: number; maintenance?: { by: string; ago: number; left: number; note: Bi }; watch?: boolean
  cause?: string; causeLine?: string; restartAgo?: number; restartFrom?: string
}
const VH: VhDemo[] = [
  { vmid: 101, state: 'unexpected-stop', ago: 47 * MIN, cause: 'oom',
    causeLine: 'Oct 26 13:33:02 pve-node-05 kernel: oom-kill:constraint=CONSTRAINT_NONE,nodemask=(null),cpuset=qemu.slice,mems_allowed=0-1,task_memcg=/qemu.slice/101.scope,task=kvm,pid=48211,uid=0' },
  { vmid: 116, state: 'admin-stop', ago: 3 * H, by: 'kim.ops@pve', task: 'qmshutdown' },
  { vmid: 224, state: 'admin-stop', ago: 12 * DAY, by: 'admin@pam', task: 'qmstop' },
  { vmid: 137, state: 'unresponsive', ago: 18 * MIN, agent: 'fail', agentFails: 6 },
  { vmid: 138, state: 'hang-suspect', ago: 7 * MIN, agent: 'none' },
  { vmid: 139, state: 'running', ago: 40 * DAY, maintenance: { by: 'lee.net@pve', ago: 35 * MIN, left: 3 * H + 25 * MIN, note: { ko: 'DNS 서버 OS 보안 패치', en: 'DNS server OS security patch' } } },
  { vmid: 159, state: 'running', ago: 9 * DAY, watch: false },
  { vmid: 142, state: 'running', ago: 12 * MIN, cause: 'node-failure', restartAgo: 12 * MIN, restartFrom: 'pve-node-03' },
]
const VH_ALERT: Record<string, { sev: 'crit' | 'warn'; ko: string; en: string }> = {
  'unexpected-stop': { sev: 'crit', ko: '관리자 작업 없이 꺼짐', en: 'stopped without an administrator action' },
  unresponsive: { sev: 'crit', ko: '응답 없음 (게스트 에이전트 연속 무응답)', en: 'not responding (guest agent silent)' },
  'hang-suspect': { sev: 'warn', ko: '응답 없음 의심 (몇 분째 디스크·네트워크 활동 없음, 게스트 에이전트 없음)', en: 'possibly hung (no disk or network activity for minutes, no guest agent)' },
}

function vmHealthRows(now: number, en: boolean) {
  const byId = new Map(demoVms().map((v: any) => [Number(v.vmid), v]))
  return VH.filter(d => byId.has(d.vmid)).map(d => {
    const v: any = byId.get(d.vmid)
    return {
      ...d, name: v.name, node: v.node, type: 'qemu', connId: CONN, cluster: clusterName(),
      since: now - d.ago,
      maintenance: d.maintenance ? { by: d.maintenance.by, at: now - d.maintenance.ago, until: now + d.maintenance.left, note: en ? d.maintenance.note.en : d.maintenance.note.ko } : undefined,
      restart: d.restartAgo ? { at: now - d.restartAgo, cause: d.cause, from: d.restartFrom, ha: true } : undefined,
    }
  })
}

function vmHealth(url: URL, en: boolean) {
  const now = Date.now()
  const rows = vmHealthRows(now, en)
  const vms: Record<string, any> = {}
  const all = url.searchParams.get('all') === '1'
  const out = (r: any) => ({
    state: r.state, since: r.since, by: r.by, task: r.task, agent: r.agent, ...(r.agentFails ? { agentFails: r.agentFails } : {}),
    ...(r.cause && !r.restart ? { cause: r.cause, causeLine: r.causeLine } : {}), ...(r.restart ? { restart: r.restart } : {}),
    ...(r.maintenance ? { maintenance: r.maintenance } : {}), ...(r.watch === false ? { watch: false } : {}),
    ...(all ? { name: r.name, node: r.node, type: r.type, vmid: r.vmid, connId: r.connId, cluster: r.cluster } : {}),
  })
  if (all) {
    for (const v of demoVms()) {
      if (v.template) continue
      vms[`${CONN}:${v.vmid}`] = out({ state: v.status === 'running' ? 'running' : 'stopped', since: now - 30 * DAY, name: v.name, node: v.node, type: 'qemu', vmid: v.vmid, connId: CONN, cluster: clusterName() })
    }
  }
  for (const r of rows) vms[`${CONN}:${r.vmid}`] = out(r)
  if (!all) return { vms, lastRunAt: now - 40_000 }
  const ev = (r: any, kind: string, ago: number, by?: string, x: any = {}) => ({ at: now - ago, key: `${CONN}:${r.vmid}`, name: r.name, vmid: r.vmid, node: r.node, cluster: r.cluster, kind, by, ...x })
  const R = (id: number) => rows.find(r => r.vmid === id)
  const events = [
    R(138) && ev(R(138), 'hang-suspect', 7 * MIN),
    R(142) && ev(R(142), 'unexpected-restart', 12 * MIN, undefined, { cause: 'node-failure', from: 'pve-node-03', ha: true }),
    R(137) && ev(R(137), 'unresponsive', 13 * MIN),
    R(137) && ev(R(137), 'hang-suspect', 18 * MIN),
    R(101) && ev(R(101), 'unexpected-stop', 47 * MIN, undefined, { cause: 'oom' }),
    R(116) && ev(R(116), 'admin-stop', 3 * H, 'kim.ops@pve'),
    R(101) && ev(R(101), 'started', 26 * H),
    R(101) && ev(R(101), 'admin-stop', 27 * H, 'kim.ops@pve'),
    R(137) && ev(R(137), 'recovered', 2 * DAY),
    R(137) && ev(R(137), 'hang-suspect', 2 * DAY + 6 * MIN),
  ].filter(Boolean)
  return { vms, events, lastRunAt: now - 40_000, suspectMinutes: 5, agentMinutes: 3, canSettings: true, canEdit: true, errors: 0 }
}

const VH_CAUSE: Record<string, Bi> = {
  oom: { ko: '호스트 메모리 부족으로 강제 종료', en: 'killed by the host for lack of memory (OOM)' },
  'node-failure': { ko: '노드 장애 — HA 가 다른 노드에서 다시 켬', en: 'node failure — HA restarted it on another node' },
}

function vmHealthAlerts(now: number, en: boolean) {
  const when = (ms: number) => new Date(ms).toLocaleString(en ? 'en-US' : 'ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
  const one = (r: any, metric: string, sev: 'crit' | 'warn', text: string, at: number) => ({
    id: `bmc-vmh-${CONN}-${r.vmid}-${metric}`,
    severity: sev,
    message: `[VM] ${r.name} (${r.vmid}): ${text} — ${when(at)}`,
    server: r.name,
    node: r.node,
    connId: CONN,
    nodeOk: true,
    since: new Date(at).toISOString(),
    ack: null,
    kind: 'vm',
    href: `/infrastructure/inventory?vmid=${r.vmid}&connId=${CONN}&node=${encodeURIComponent(r.node)}&type=qemu`,
  })
  const out: any[] = []
  for (const r of vmHealthRows(now, en)) {
    if (r.maintenance || r.watch === false) continue
    const a = VH_ALERT[r.state]
    const c = r.cause && VH_CAUSE[r.cause] ? (en ? VH_CAUSE[r.cause].en : VH_CAUSE[r.cause].ko) : ''
    if (a) out.push(one(r, `vm:${r.state}`, a.sev, (en ? a.en : a.ko) + (c && r.state === 'unexpected-stop' ? ` (${c})` : ''), r.since))
    else if (r.restart) out.push(one(r, 'vm:unexpected-restart', 'warn', `${en ? 'restarted without an administrator action' : '관리자 작업 없이 꺼졌다가 다시 켜짐'} (${c} ${r.restart.from} → ${r.node})`, r.restart.at))
  }
  return out
}

/** 대시보드 알림 목록·경보 숫자 위젯용 (apply-demo.py 가 demo-api.ts 의 demoDashboardAlerts 앞에 붙임) — 실제 설치의 GET /api/v1/dashboard 와 같은 모양 */
export function moaviDemoDashboardAlerts(): any[] {
  return hardwareAlerts(false).data.map((a: any) => ({
    severity: a.severity,
    message: a.kind === 'vm' ? a.message : `[BMC] ${a.server}: ${a.message}`,
    source: a.server,
    sourceType: a.kind === 'vm' ? 'vm' : 'bmc',
    entityType: 'node',
    entityId: a.node,
    entityName: a.node,
    connId: a.connId,
    metric: a.id,
    time: a.since,
  }))
}

// ---------------------------------------------------------------- GPU
function gpuList() {
  const nodes = demoNodes().map((n: any) => n.node)
  const vms = demoVms().filter((v: any) => !v.template)
  const vm = (i: number, slot = 'hostpci0') => {
    const v = vms[i % vms.length]
    return { vmid: v.vmid, name: v.name, status: v.status || 'running', slot }
  }
  const m = (s: number, total: number) => ({
    util: Math.round(35 + rnd(s) * 55),
    memUtil: Math.round(30 + rnd(s + 1) * 50),
    memUsedMiB: Math.round(total * (0.4 + rnd(s + 2) * 0.5)),
    memTotalMiB: total,
    tempC: Math.round(48 + rnd(s + 3) * 25),
    powerW: Math.round(120 + rnd(s + 4) * 180),
  })
  const cluster = clusterName()
  const base = (node: string, bus: string, model: string, extra: any) => ({
    connId: CONN, cluster, node, pciId: `0000:${bus}:00.0`, vendor: 'NVIDIA', model, iommuGroup: parseInt(bus, 16) % 60, mdev: false, vfs: 0,
    mode: null, vm: null, vgpus: [], metrics: null, metricsNote: null, ...extra,
  })
  const gpus = [
    base(nodes[4] || 'pve-node-05', '41', 'NVIDIA L40S', { mode: 'passthrough', vm: vm(3), metrics: m(11, 46068) }),
    base(nodes[4] || 'pve-node-05', 'c1', 'NVIDIA L40S', { mode: 'passthrough', vm: vm(4), metrics: m(21, 46068) }),
    base(nodes[5] || 'pve-node-06', '41', 'NVIDIA A16', {
      mdev: true, vfs: 16, mode: 'vgpu',
      vgpus: [5, 6, 7].map((k, j) => ({ ...vm(k, `hostpci${j}`), profile: 'NVIDIA A16-4Q', metrics: m(31 + j * 7, 4096), metricsNote: null })),
    }),
    base(nodes[5] || 'pve-node-06', 'c1', 'NVIDIA L4', {}),
  ]
  const utils = gpus.flatMap((g: any) => [g.metrics, ...g.vgpus.map((v: any) => v.metrics)]).map((x: any) => x?.util).filter((u: any) => typeof u === 'number')
  return {
    summary: {
      total: gpus.length,
      assigned: gpus.filter((g: any) => g.mode).length,
      idle: gpus.filter((g: any) => !g.mode).length,
      vgpuVms: gpus.reduce((s: number, g: any) => s + g.vgpus.length, 0),
      vgpuCapable: gpus.filter((g: any) => g.mdev).length,
      reporting: utils.length,
      avgUtil: utils.length ? Math.round(utils.reduce((s: number, u: number) => s + u, 0) / utils.length) : null,
      guestExec: true,
    },
    gpus,
    errors: [],
    updatedAt: new Date().toISOString(),
  }
}

// ---------------------------------------------------------------- AI
function aiChecks(en: boolean) {
  const t = pick(en)
  const now = Date.now()
  const last = {
    at: now - 3 * H,
    ok: true,
    status: 'warning',
    summary: t('외부 스토리지 2대 점검 — 용량 주의 1건, 복제 지연 1건 외 특이사항 없음', '2 external storage systems checked — 1 capacity caution and 1 replication delay, otherwise normal'),
    findings: [
      { severity: 'warning', system: 'Pure Storage', target: 'FlashArray-01 / vol-db-prod', item: 'capacity', message: t('볼륨 사용률 86% (경고 85%)', 'Volume usage 86% (warning 85%)'), action: t('불필요 스냅숏 정리 또는 용량 증설 검토', 'Remove unneeded snapshots or plan expansion') },
      { severity: 'warning', system: 'Pure Storage', target: 'FlashArray-02', item: 'replication', message: t('비동기 복제 지연 42분 (목표 30분)', 'Async replication lag 42 min (target 30 min)'), action: t('복제 회선 대역폭 확인', 'Check the replication link bandwidth') },
    ],
    servers: ['Pure Storage FlashArray'],
    ms: 18400,
  }
  const hist = [last, { ...last, at: now - 27 * H, status: 'ok', findings: [], summary: t('특이사항 없음', 'No issues found') }]
  return {
    config: { enabled: true, intervalMinutes: 1440, serverIds: ['demo-mcp-pure'], warnPct: 85, critPct: 95, extra: '', locale: en ? 'en' : 'ko' },
    state: { running: false, lastRunAt: last.at, last, history: hist },
  }
}

async function aiChat(req: Request, en: boolean) {
  const t = pick(en)
  let q = ''
  try {
    const body = await req.json()
    const msgs = Array.isArray(body?.messages) ? body.messages : []
    q = String(msgs[msgs.length - 1]?.content || '')
  } catch {}
  const hw = hardwareAlerts(en).data.filter((a: any) => a.kind === 'bmc')
  const step = (tool: string, label: string) => ({ tool, label, args: {}, ok: true, ms: 120 + Math.round(rnd(tool.length) * 300) })
  let answer: string
  let steps: any[]
  if (/하드웨어|BMC|팬|전원|hardware|fan|power/i.test(q)) {
    steps = [step('hardware_status', t('하드웨어(BMC) 상태 조회', 'Read hardware (BMC) status'))]
    answer = t(
      `하드웨어 이상은 **${hw.length}건**입니다.\n\n${hw.map(a => `- ${a.severity === 'crit' ? '🔴 위험' : '🟠 주의'} **${a.node}** — ${a.message}`).join('\n')}\n\n전원공급장치 이상은 이중화가 깨진 상태라 우선 교체를 권합니다.`,
      `There are **${hw.length}** hardware issues.\n\n${hw.map(a => `- ${a.severity === 'crit' ? '🔴 Critical' : '🟠 Caution'} **${a.node}** — ${a.message}`).join('\n')}\n\nThe power supply failure removes redundancy — replace it first.`,
    )
  } else if (/백업|backup/i.test(q)) {
    steps = [step('backup_jobs', t('백업 작업 결과 조회', 'Read backup job results'))]
    answer = t('최근 24시간 백업 **48건 중 47건 성공**, 1건 실패(VM 214 — 저장소 연결 시간 초과)입니다. 실패한 VM 은 다음 일정 전에 수동으로 다시 실행하세요.',
      'In the last 24 hours **47 of 48 backups succeeded**; 1 failed (VM 214 — storage connection timeout). Re-run it manually before the next schedule.')
  } else {
    steps = [step('cluster_summary', t('클러스터 현황 조회', 'Read cluster summary')), step('top_vms', t('자원 사용 상위 가상서버 조회', 'Read top virtual servers'))]
    answer = t(
      `**${clusterName()}** 은 노드 ${demoNodes().length}대가 모두 동작 중이며 CPU 평균 사용률은 약 32%, 메모리는 약 68% 입니다.\n\n주의할 점:\n- 하드웨어 이상 ${hw.length}건 (전원공급장치 1건 위험)\n- 메모리 사용률이 높은 노드가 2대 있어 DRS 권고를 확인해 보세요.\n\n> 데모 응답입니다. 실제 환경에서는 연결한 AI 모델이 클러스터 자료를 직접 조회해 답합니다.`,
      `**${clusterName()}** has all ${demoNodes().length} nodes online; average CPU is about 32% and memory about 68%.\n\nWatch out for:\n- ${hw.length} hardware issues (1 critical power supply)\n- 2 nodes with high memory usage — check the DRS recommendations.\n\n> Demo answer. In a real deployment the connected AI model queries the cluster directly.`,
    )
  }
  return json({ answer, steps, actions: [], model: t('MOAVI 데모 (가상 응답)', 'MOAVI demo (simulated)'), toolMode: 'native' })
}

// ---------------------------------------------------------------- 한국형 보고서
//  보고서 작성·변환(한글·워드·엑셀·PDF)은 MOAVI 엔진(비공개)에 있어 데모 이미지(화면만)에는 들어 있지 않음
//  → 견본 파일(moavi/demo/samples → public/demo-reports, apply-demo.py 가 복사)을 종류·양식·분량·언어에 맞춰 내려줌
//    견본은 moavi-backend 의 'demo-report-samples' 작업이 이 데모의 보고서 자료(format 'data')로 엔진에서 만든 것
//    (그 종류·양식·분량·언어의 견본이 없으면 같은 종류의 기본 견본 → 그래도 없으면 안내 문구)
function reportData(body: any, en: boolean) {
  const kst = (ymd: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''))
    return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) - 9 * H : null
  }
  const now = Date.now()
  const from = kst(body?.from) ?? now - 30 * DAY
  const to = (kst(body?.to) ?? now) + DAY
  const type = ['ops', 'resource', 'asset', 'sizing'].includes(body?.type) ? body.type : 'ops'
  const cluster = clusterName()
  const nodes = demoNodes().map((n: any, i: number) => {
    const cpuAvg = 12 + rnd(i + 1) * 45
    const memAvg = 45 + rnd(i + 31) * 35
    return {
      connId: CONN, cluster, node: n.node, status: n.status || 'online', cpuCores: n.maxcpu || 64, memTotal: n.maxmem || 0,
      cpuNow: (n.cpu || 0) * 100, memNow: n.maxmem ? (n.mem / n.maxmem) * 100 : null,
      cpuAvg, cpuMax: Math.min(99, cpuAvg + 15 + rnd(i + 61) * 30), memAvg, memMax: Math.min(97, memAvg + 5 + rnd(i + 91) * 12),
      uptime: n.uptime || 0, vms: demoVms().filter((v: any) => v.node === n.node).length,
    }
  })
  const vms = demoVms().map((r: any) => ({
    connId: CONN, cluster, node: r.node, vmid: Number(r.vmid), name: r.name, type: r.type, status: r.status,
    cpus: r.maxcpu || 2, mem: r.maxmem || 0, disk: r.maxdisk || 0, uptime: r.uptime || 0,
    tags: Array.isArray(r.tags) ? r.tags.join(', ') : String(r.tags || ''), template: !!r.template,
  }))
  const storages = (MOCK[`/api/v1/connections/${CONN}/storage`]?.data || []).filter((s: any) => s.total).map((s: any) => ({
    connId: CONN, cluster, node: s.node, name: s.storage, type: s.type || '-', scope: s.shared ? (en ? 'shared' : '공유') : s.node,
    total: s.total, used: s.used || 0, pct: s.total ? ((s.used || 0) / s.total) * 100 : null,
  }))
  const failures = [
    { connId: CONN, node: nodes[2]?.node, time: now - 2 * DAY, target: 'VM 214', status: 'job errors' },
  ]
  const { servers, events } = hwEvents(now)
  const incidents = (id: string) => {
    const evs = events.filter(e => e.serverId === id).sort((a, b) => a.at - b.at)
    const out: any[] = []
    for (const e of evs) {
      if (e.kind === 'new' && e.at < to) out.push({ key: e.key, severity: e.severity, text: e.text, at: e.at, carried: e.at < from, count: 1, recoveredAt: null })
      if (e.kind === 'recovered') {
        const it = out.find(x => x.key === e.key && x.recoveredAt === null)
        if (it) it.recoveredAt = e.at
      }
    }
    return out.filter(it => it.recoveredAt === null || it.recoveredAt >= from)
  }
  const ext = aiChecks(en).state.last
  return {
    type,
    generatedAt: now,
    period: { from, to: to - 1 },
    meta: {
      org: String(body?.meta?.org || '').slice(0, 60), dept: String(body?.meta?.dept || '').slice(0, 60),
      author: String(body?.meta?.author || '').slice(0, 40), contact: String(body?.meta?.contact || '').slice(0, 40),
      classification: String(body?.meta?.classification || '').slice(0, 20),
    },
    thresholds: { warn: 80, crit: 90 },
    clusters: [{ id: CONN, name: cluster, connName: cluster }],
    nodes,
    vms,
    storages: storages.sort((a: any, b: any) => (b.pct ?? 0) - (a.pct ?? 0)),
    backups: type === 'ops' ? { total: 1440, ok: 1431, warn: 8, fail: failures.length, failures } : null,
    externalChecks: type === 'ops' ? { at: ext.at, ok: ext.ok, status: ext.status, summary: ext.summary, servers: ext.servers, findings: ext.findings, error: null } : null,
    hardware: type === 'ops'
      ? {
          at: now - 2 * 60_000, live: to > now, covered: true, coveredFrom: now - 90 * DAY,
          servers: servers.map(s => ({
            name: s.name, node: s.node, checked: true, reachable: true, health: s.status.health,
            alarms: to > now && s.iss ? [{ severity: s.iss.sev, text: s.iss.text, since: now - s.iss.sinceH * H, key: s.iss.key }] : [],
            incidents: incidents(s.id),
          })),
        }
      : null,
    sizing: type === 'sizing' ? sizingDemo(body, from, to, nodes, vms, cluster) : null,
    errors: [],
    locale: en ? 'en' : 'ko',
    style: body?.style === 'corporate' ? 'corporate' : 'public',
    detail: body?.detail === 'brief' ? 'brief' : 'full',
  }
}


// 자원 사용·사이징 보고서 자료 (엔진 usage/sizing.ts 와 같은 모양) — 업무 시간에 몰리는 모양, 02시 백업
function sizingDemo(body: any, from: number, to: number, nodes: any[], vms: any[], cluster: string) {
  const GiB = 1024 ** 3
  const headroom = Number.isFinite(Number(body?.sizing?.headroom)) && body?.sizing?.headroom !== '' ? Math.min(200, Math.max(0, Number(body.sizing.headroom))) : 30
  const nPlus = Number.isFinite(Number(body?.sizing?.nPlus)) && body?.sizing?.nPlus !== '' ? Math.min(4, Math.max(0, Number(body.sizing.nPlus))) : 1
  const shape = (h: number) => (h >= 9 && h <= 18 ? 0.55 + 0.35 * Math.sin(((h - 9) / 9) * Math.PI) : h === 2 ? 0.5 : 0.18)
  const capCpu = nodes.reduce((a, n) => a + (n.cpuCores || 0), 0)
  const capMem = nodes.reduce((a, n) => a + (n.memTotal || 0), 0)
  const running = vms.filter(v => v.status === 'running' && !v.template)
  const st = (avg: number, p95: number, max: number) => ({ avg, p95, max })
  const vmRows = running.map((v, i) => {
    const busy = 0.08 + rnd(i + 7) * 0.55
    const cpu = st(v.cpus * busy * 0.45, Math.min(v.cpus, v.cpus * busy * 1.25), Math.min(v.cpus, v.cpus * Math.min(1, busy * 1.6 + 0.05)))
    const hostView = rnd(i + 17) < 0.15
    const mfrac = hostView ? 0.985 : 0.3 + rnd(i + 27) * 0.6
    const mem = st(v.mem * mfrac * 0.9, v.mem * mfrac, v.mem * Math.min(1, mfrac * 1.04))
    const io = 40 + rnd(i + 37) * 1800
    const h = 1 + headroom / 100
    const vcpu = Math.max(1, Math.ceil(cpu.p95 * h))
    const memGiB = Math.max(1, Math.ceil((mem.p95 * h) / GiB))
    const advice = {
      vcpu, memGiB,
      cpu: vcpu <= v.cpus / 2 && v.cpus > 1 ? 'down' : cpu.p95 >= 0.85 * v.cpus ? 'up' : 'keep',
      mem: hostView ? 'hostView' : memGiB * GiB <= v.mem / 2 && v.mem > 2 * GiB ? 'down' : mem.p95 >= 0.85 * v.mem ? 'up' : 'keep',
    }
    const minutes = Math.round((to - from) / 60_000)
    const over80 = cpu.max >= 0.8 * v.cpus && busy > 0.45 ? Math.round(minutes * (busy - 0.45) * 0.01) + 3 : 0
    return {
      connId: CONN, kind: 'vm', key: String(v.vmid), name: v.name, node: v.node, type: v.type, vtype: v.type, capCpu: v.cpus, capMem: v.mem,
      hours: Math.round((to - from) / H), firstAt: from, lastAt: to - H,
      exact: true, minutes, cpuOver80: over80, cpuOver90: Math.round(over80 * 0.2), memOver90: hostView ? minutes : 0,
      cpu: { ...cpu, p99: Math.min(v.cpus, cpu.p95 + (cpu.max - cpu.p95) * 0.6), maxAt: from + Math.floor(rnd(i + 57) * ((to - from) / DAY)) * DAY + (10 + Math.floor(rnd(i + 67) * 8)) * H + Math.floor(rnd(i + 77) * 60) * 60_000 },
      mem, disk: st(io * 6e3, io * 18e3, io * 40e3), net: st(io * 2e3, io * 7e3, io * 20e3),
      iops: v.type === 'lxc' ? st(null as any, null as any, null as any) : st(io * 0.35, io, io * 2.1), latMs: v.type === 'lxc' ? null : 0.6 + rnd(i + 47) * 3.5, advice,
    }
  }).sort((a, b) => (b.cpu.p95 ?? 0) - (a.cpu.p95 ?? 0))
  const sumP95 = vmRows.reduce((a, v) => a + v.cpu.p95, 0)
  // 데모는 업무 시간에 보유 코어의 80% 를 넘는 클러스터 (판단 지표에 주의·증설이 보이게) — VM 표에 없는 부하는 호스트·기타
  const peakCpu = Math.min(capCpu * 0.92, Math.max(sumP95 * 0.82 + capCpu * 0.04, capCpu * 0.83))
  const memPeak = Math.min(capMem * 0.9, vmRows.reduce((a, v) => a + v.mem.p95, 0) * 0.95 + nodes.length * 6 * GiB)
  const iopsPeak = vmRows.reduce((a, v) => a + (v.iops.p95 || 0), 0) * 0.7
  const profile = Array.from({ length: 24 }, (_, hour) => ({
    hour, cpuAvg: peakCpu * shape(hour) * 0.55, cpuP95: peakCpu * shape(hour) * 0.86, cpuMax: peakCpu * Math.min(1, shape(hour) * 1.05 + (hour === 10 ? 0.06 : 0)),
    memP95: memPeak * (0.82 + 0.15 * shape(hour)), iopsP95: iopsPeak * (hour === 2 ? 1 : shape(hour) * 0.8),
  }))
  // 기간 안의 화요일 10:35 (KST) — 동시 최대 시각
  let peakAt = from + 10 * H + 35 * 60_000
  for (let t = peakAt; t < to; t += DAY) if (new Date(t + 9 * H).getUTCDay() === 2) { peakAt = t; break }
  const perNodeCores = Math.max(...nodes.map(n => n.cpuCores || 0))
  const perNodeMemGiB = Math.round(Math.max(...nodes.map(n => n.memTotal || 0)) / GiB)
  const h = 1 + headroom / 100
  const needCores = Math.ceil(peakCpu * h), needMemGiB = Math.ceil((memPeak * h) / GiB)
  const nodesForLoad = Math.max(1, Math.ceil(needCores / perNodeCores), Math.ceil(needMemGiB / perNodeMemGiB))
  const diskPeak = iopsPeak * 16e3, netPeak = iopsPeak * 10e3
  const usage = {
    connId: CONN, kind: 'cluster', key: '', name: '', node: '', vtype: 'cluster', capCpu, capMem, hours: Math.round((to - from) / H), firstAt: from, lastAt: to - H,
    exact: true, minutes: Math.round((to - from) / 60_000), cpuOver80: 37, cpuOver90: 6, memOver90: 0,
    cpu: { ...st(peakCpu * 0.39, peakCpu * 0.76, peakCpu), p50: peakCpu * 0.31, p99: peakCpu * 0.88, maxAt: peakAt }, mem: { ...st(memPeak * 0.8, memPeak * 0.94, memPeak), p50: memPeak * 0.79 },
    disk: { ...st(diskPeak * 0.3, diskPeak * 0.7, diskPeak), p50: diskPeak * 0.2 }, net: { ...st(netPeak * 0.3, netPeak * 0.7, netPeak), p50: netPeak * 0.22 }, iops: st(iopsPeak * 0.33, iopsPeak * 0.72, iopsPeak), latMs: null,
  }
  return {
    headroom, nPlus, nodeCores: 0, nodeMemGiB: 0, firstAt: from, hasData: true,
    clusters: [{
      connId: CONN, name: cluster, usage, profile, capCpu, capMem,
      peak: { connId: CONN, cpuMax: peakCpu, cpuAt: peakAt, memMax: memPeak, memAt: peakAt + 20 * 60_000, iopsMax: iopsPeak, iopsAt: from + 2 * H + 10 * 60_000 },
      // 최대 부하 시점 상위 10 — 평일 오전·오후 업무 시간 (1시간 안에서는 하나)
      top: Array.from({ length: 10 }, (_, k) => {
        const dayN = Math.floor(rnd(k + 101) * Math.max(1, (to - from) / DAY - 1))
        const t = from + dayN * DAY + (10 + (k % 2 ? 4 : 0)) * H + Math.floor(rnd(k + 111) * 50) * 60_000
        const cpu = peakCpu * (1 - k * 0.025)
        return { t: k === 0 ? peakAt : t, cpu, mem: memPeak * (0.97 - k * 0.01), disk: diskPeak * (0.5 + rnd(k + 121) * 0.4), net: netPeak * (0.4 + rnd(k + 131) * 0.5) }
      }).sort((a, b) => b.cpu - a.cpu),
      // 최대 부하 시점 상위 3 에 부하를 만든 VM (그 1분의 CPU 코어)
      peakVms: [0, 1, 2].map(k => ({
        t: k === 0 ? peakAt : from + Math.floor(rnd(k + 101) * Math.max(1, (to - from) / DAY - 1)) * DAY + (10 + (k % 2 ? 4 : 0)) * H + Math.floor(rnd(k + 111) * 50) * 60_000,
        vms: vmRows.slice(0, 5).map((v, j) => ({ key: v.key, name: v.name, node: v.node, cpu: v.cpu.max * (0.95 - j * 0.03 - k * 0.04), mem: v.mem.max })),
      })),
      vcpuAlloc: running.reduce((a, v) => a + v.cpus, 0), memAlloc: running.reduce((a, v) => a + v.mem, 0),
      plan: {
        needCores, needMemGiB, perNodeCores, perNodeMemGiB, nodesForLoad, nodesNeeded: nodesForLoad + nPlus, nodesNow: nodes.length, enough: nodes.length >= nodesForLoad + nPlus,
        needIops: Math.ceil(iopsPeak * h), needDiskMBps: Math.ceil((diskPeak * h) / 1e6), needNetMbps: Math.ceil((netPeak * h * 8) / 1e6),
      },
    }],
    nodes: nodes.map((n, i) => {
      const share = (n.cpuCores || 0) / (capCpu || 1)
      return {
        connId: CONN, kind: 'node', key: n.node, name: n.node, node: n.node, vtype: 'node', capCpu: n.cpuCores, capMem: n.memTotal, hours: 0, firstAt: from, lastAt: to,
        exact: true, cpuOver80: 0, cpuOver90: 0, memOver90: 0,
        cpu: { ...st(peakCpu * share * (0.3 + rnd(i + 3) * 0.2), peakCpu * share * (0.65 + rnd(i + 5) * 0.2), peakCpu * share * (0.95 + rnd(i + 9) * 0.25)), p99: peakCpu * share * 0.9, maxAt: peakAt + Math.floor(rnd(i + 13) * 40) * 60_000 },
        mem: st(memPeak * share * 0.8, memPeak * share * 0.92, memPeak * share), disk: st(null as any, null as any, null as any), net: st(null as any, null as any, null as any), iops: st(null as any, null as any, null as any), latMs: null,
      }
    }),
    vms: vmRows,
    // 일별 원자료는 엔진처럼 엑셀에만 — 견본 만들기가 엑셀용으로 daily: true 를 따로 요청
    minutes: body?.daily === true
      ? [{
          connId: CONN, name: cluster,
          rows: Array.from({ length: Math.min(7 * 1440, Math.round((to - from) / 60_000)) }, (_, m) => {
            const t = from + m * 60_000
            const hk = new Date(t + 9 * H).getUTCHours()
            const wk = new Date(t + 9 * H).getUTCDay()
            const f = (wk === 0 || wk === 6 ? 0.4 : 1) * shape(hk) * (0.9 + rnd(m) * 0.2)
            return { t, cpu: peakCpu * Math.min(1, f), mem: memPeak * (0.8 + 0.15 * f), disk: diskPeak * f * 0.6, net: netPeak * f * 0.6 }
          }),
        }]
      : null,
    daily: body?.daily === true
      ? {
          truncated: false,
          rows: vmRows.slice(0, 40).flatMap((v, i) => Array.from({ length: Math.min(31, Math.max(1, Math.round((to - from) / DAY))) }, (_, d) => {
            const day = new Date(from + d * DAY + 9 * H).toISOString().slice(0, 10)
            const wk = new Date(from + d * DAY + 9 * H).getUTCDay()
            const f = wk === 0 || wk === 6 ? 0.35 : 0.8 + rnd(i * 31 + d) * 0.3
            return { connId: CONN, key: v.key, name: v.name, day, cpuAvg: v.cpu.avg * f, cpuP95: v.cpu.p95 * f, cpuMax: Math.min(v.capCpu, v.cpu.max * f * 1.1), memAvg: v.mem.avg, memMax: v.mem.max, iopsAvg: v.iops.avg ? v.iops.avg * f : null, iopsMax: v.iops.max ? v.iops.max * f : null, diskMax: v.disk.max * f, netMax: v.net.max * f }
          })),
        }
      : null,
  }
}

const SAMPLE_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  pdf: 'application/pdf',
  hwpx: 'application/hwp+zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
}

async function readSample(name: string): Promise<Uint8Array | null> {
  try {
    const { readFile } = await import('node:fs/promises')
    const { join } = await import('node:path')
    return new Uint8Array(await readFile(join(process.cwd(), 'public', 'demo-reports', name)))
  } catch {
    return null
  }
}

async function reports(req: Request) {
  let body: any = {}
  try { body = await req.json() } catch {}
  const en = (body?.locale || (isEn(req) ? 'en' : 'ko')) === 'en'
  // 견본 만들기용: 데모의 보고서 자료 그대로 (moavi-backend 의 demo-report-samples 작업이 읽음)
  if (body?.format === 'data') return json(reportData(body, en))
  const type = ['ops', 'resource', 'asset', 'sizing'].includes(body?.type) ? body.type : 'ops'
  const style = body?.style === 'corporate' ? 'corporate' : 'public'
  const detail = body?.detail === 'brief' ? 'brief' : 'full'
  const locale = en ? 'en' : 'ko'
  const ext = SAMPLE_TYPES[body?.format] ? String(body.format) : 'pdf'
  const names = [`${type}-${style}-${detail}-${locale}.${ext}`, `${type}-public-full-${locale}.${ext}`, `${type}-public-full-ko.${ext}`]
  for (const name of names) {
    const file = await readSample(name)
    if (!file) continue
    if (ext === 'html') return new NextResponse(file, { headers: { 'Content-Type': SAMPLE_TYPES.html, 'Cache-Control': 'no-store', ...HDR } })
    const title = en ? 'MOAVI sample report' : 'MOAVI 견본 보고서'
    return new NextResponse(file, {
      headers: {
        'Content-Type': SAMPLE_TYPES[ext], 'Cache-Control': 'no-store', ...HDR,
        'Content-Disposition': `attachment; filename="moavi-report.${ext}"; filename*=UTF-8''${encodeURIComponent(`${title}.${ext}`)}`,
      },
    })
  }
  return json({
    error: en
      ? 'Demo: no sample file for this choice. A real MOAVI installation produces the Korean report as Hangul (HWPX), Word, Excel and PDF.'
      : '데모: 이 선택의 견본 파일이 없습니다. 실제 MOAVI 설치에서는 한국형 보고서를 한글(HWPX)·워드·엑셀·PDF 로 만듭니다.',
    demo: true,
  }, 404)
}

// ---------------------------------------------------------------- 화면이 열릴 때 자동으로 보내는 요청 (변경 아님)
//  기존 데모는 POST 를 모두 '데모에서는 할 수 없음'(demo: true)으로 답해, 화면이 저절로 보내는 요청에도 경고 알림이 뜸
//  - 리소스: 화면을 열면 AI 분석을 자동 요청 → 예시 분석 결과
//  - DRS: 오래된 권고를 자동으로 정리(reject) → 조용히 성공 (자료는 그대로)
async function resourcesAnalyze(req: Request) {
  let body: any = {}
  try { body = await req.json() } catch {}
  const en = (body?.locale || (isEn(req) ? 'en' : 'ko')) === 'en'
  const t = pick(en)
  const top = (body?.topRamVms || [])[0]
  const recommendations = [
    { id: 'demo_rec_mem', type: 'prediction', severity: 'high',
      title: t('메모리 사용률 증가 추세 — 3주 안에 경고 수준 도달 예상', 'Memory usage trending up — warning level expected within 3 weeks'),
      description: t('노드 pve-node-05·07 의 메모리 사용률이 하루 평균 0.6%p 씩 늘고 있습니다. DRS 균형 조정을 켜거나 메모리 증설을 검토하세요.', 'Memory on pve-node-05 and 07 grows about 0.6 pt per day. Enable DRS balancing or plan a memory expansion.') },
    { id: 'demo_rec_over', type: 'overprovisioned', severity: 'medium',
      title: t('과할당 가상서버 8대', '8 over-provisioned virtual servers'),
      description: t(`할당 대비 실제 사용이 20% 미만인 가상서버가 8대 있습니다${top?.name ? ` (예: ${top.name})` : ''}. vCPU·메모리를 줄이면 자원을 돌려받을 수 있습니다.`, `8 virtual servers use under 20% of what they are allocated${top?.name ? ` (e.g. ${top.name})` : ''}. Right-sizing them frees capacity.`),
      savings: t('vCPU 24개 · 메모리 96 GB 회수 가능', 'Reclaim 24 vCPU · 96 GB memory') },
    { id: 'demo_rec_stopped', type: 'stopped', severity: 'low',
      title: t('30일 넘게 정지된 가상서버 5대', '5 virtual servers stopped for over 30 days'),
      description: t('장기간 정지된 가상서버의 디스크가 스토리지를 차지하고 있습니다. 백업 후 정리를 검토하세요.', 'Long-stopped virtual servers still occupy storage. Back them up and consider removing them.'),
      savings: t('스토리지 1.2 TB 확보 가능', 'Free 1.2 TB of storage') },
    { id: 'demo_rec_opt', type: 'optimization', severity: 'info',
      title: t('Ceph 풀 용량 여유 양호', 'Ceph pool capacity healthy'),
      description: t('현재 증가 속도라면 Ceph 풀은 6개월 이상 여유가 있습니다.', 'At the current growth rate the Ceph pool has more than 6 months of headroom.') },
  ]
  return json({
    data: {
      summary: t('전체 자원 효율은 양호하지만, 메모리 증가 추세와 과할당 가상서버 정리가 필요합니다. (데모 예시 분석)', 'Overall efficiency is good, but memory growth and over-provisioned virtual servers need attention. (demo sample analysis)'),
      recommendations,
      provider: 'openai',
    },
  })
}

// 리소스 화면 AI 해석 (v1.4.13): 기존 데모에 없어 { data: [] } 가 와 용량·AI 탭이 멈춤
//  실제 서비스와 같은 계산을 데모 overview 자료로 돌림 — 수치가 화면의 다른 카드와 같고, 설명 문구는 화면의 번역 문구
const READING_META = (en: boolean) => ({ provider: 'MOAVI', model: en ? 'demo sample' : '데모 예시', generatedAt: new Date().toISOString() })

// 리소스 화면 그린 IT 탭: 기존 데모 overview 에 green 이 없어 로딩 표시가 끝나지 않음
//  실제 overview 와 같은 계산식(overviewBuilder 의 calculateGreenMetrics) + 제품 기본 설정값(settings/green)
function greenMetrics(data: any) {
  // 제품 기본값과 같게: 국가 전력 배출계수 0.4173(2023년도), 서버당 기본 전력 150W
  const pue = 1.6, co2Factor = 0.4173, pricePerKwh = 180
  const cores = data.overprovisioning.cpu.physical
  const ramGb = data.overprovisioning.ram.physical
  const { cpu, vms, efficiency } = data.kpis
  const servers = Math.max(1, Math.ceil(cores / 64))
  const baseWatts = 0.375 * ramGb + 150 * servers
  const watts = (10 * cores * (cpu.used / 100) + baseWatts) * pue
  const maxWatts = (10 * cores + baseWatts) * pue
  const kw = watts / 1000
  const monthlyKwh = kw * 24 * 30
  const yearlyKwh = kw * 24 * 365
  const yearlyCo2 = yearlyKwh * co2Factor
  const round = (v: number, digits = 0) => Math.round(v * 10 ** digits) / 10 ** digits
  const stoppedRatio = vms.total > 0 ? (vms.total - vms.running) / vms.total : 0
  const score = 100
    - (cpu.used < 10 ? 20 : cpu.used < 20 ? 10 : cpu.used < 30 ? 5 : 0)
    - (stoppedRatio > 0.5 ? 15 : stoppedRatio > 0.3 ? 10 : stoppedRatio > 0.2 ? 5 : 0)
    + (efficiency > 70 ? 10 : efficiency > 50 ? 5 : 0)
    - 10 // PUE 1.6
  return {
    power: { current: round(watts), max: round(maxWatts), monthly: round(monthlyKwh), yearly: round(yearlyKwh) },
    co2: {
      hourly: round(kw * co2Factor, 3),
      daily: round(kw * 24 * co2Factor, 2),
      monthly: round(monthlyKwh * co2Factor, 1),
      yearly: round(yearlyCo2),
      factor: co2Factor,
      equivalentKmCar: round(yearlyCo2 / 0.193),
      equivalentTrees: round(yearlyCo2 / 25, 1),
    },
    cost: {
      hourly: round(kw * pricePerKwh, 2),
      daily: round(kw * 24 * pricePerKwh, 2),
      monthly: round(monthlyKwh * pricePerKwh),
      yearly: round(yearlyKwh * pricePerKwh),
      pricePerKwh,
      currency: 'KRW',
    },
    efficiency: { pue, vmPerKw: kw > 0 ? round(vms.running / kw, 1) : 0, score: Math.max(0, Math.min(100, score)) },
  }
}

// 기본 overview 에 데모 VM 목록으로 계산한 절감 자료를 얹음 (화면·예측·계획·PDF 가 같은 자료를 씀)
/** 여러 클러스터의 절감 자료를 하나로 — 합계는 더하고 비율은 합계로 다시 계산 */
function mergeSavings(parts: ReturnType<typeof resourceSavings>[]) {
  if (parts.length === 1) return parts[0]
  const r = (v: number, d = 1) => Math.round(v * 10 ** d) / 10 ** d
  const sum = (f: (p: ReturnType<typeof resourceSavings>) => number) => parts.reduce((a, p) => a + (f(p) || 0), 0)
  const cpu = { allocated: sum(p => p.overprovisioning.cpu.allocated), used: r(sum(p => p.overprovisioning.cpu.used)), physical: sum(p => p.overprovisioning.cpu.physical) }
  const ram = { allocated: sum(p => p.overprovisioning.ram.allocated), used: sum(p => p.overprovisioning.ram.used), physical: sum(p => p.overprovisioning.ram.physical) }
  const top = parts.flatMap(p => p.overprovisioning.topOverprovisioned)
  return {
    overprovisioning: {
      cpu: { ...cpu, ratio: r(cpu.allocated / (cpu.physical || 1), 2), efficiency: r((cpu.used / (cpu.allocated || 1)) * 100) },
      ram: { ...ram, ratio: r(ram.allocated / (ram.physical || 1), 2), efficiency: r((ram.used / (ram.allocated || 1)) * 100) },
      perNode: parts.flatMap(p => p.overprovisioning.perNode),
      recoverable: {
        ramGB: sum(p => p.overprovisioning.recoverable.ramGB), cpu: sum(p => p.overprovisioning.recoverable.cpu), vms: sum(p => p.overprovisioning.recoverable.vms),
      },
      topOverprovisioned: top
        .sort((a, b) => b.potentialSavings.ramGB - a.potentialSavings.ramGB || b.potentialSavings.cpu - a.potentialSavings.cpu)
        .slice(0, 10),
    },
    largestStopped: parts.flatMap(p => p.largestStopped).sort((a, b) => (b.ramBytes || 0) - (a.ramBytes || 0)).slice(0, 10),
  }
}

/** 리소스 개요 — 클러스터를 고르면(connectionId) 그 클러스터만, 아니면 두 클러스터 모두 */
function overviewData(en = false, connectionId?: string | null) {
  const data = demoResourcesOverview(connectionId || undefined).data as any
  const ids = RESOURCE_CONNS.filter(id => !connectionId || id === connectionId)
  const scope = ids.length ? ids : [CONN]
  const guests = scope.flatMap(id => connVms(id)).filter((v: any) => v.vmid && !v.template)
  const running = guests.filter((v: any) => v.status === 'running').length
  const trends = data.trends ?? []
  return {
    ...data,
    ...mergeSavings(scope.map(id => resourceSavings(id, clusterName(id), connVms(id), connNodes(id)))),
    kpis: { ...data.kpis, vms: { total: guests.length, running, stopped: guests.length - running } },
    // 기본 자료는 하루치 시각이라 날짜가 이틀뿐 → 점마다 하루씩 (오늘까지)
    trends: trends.map((p: any, i: number) => {
      // 제품(overviewBuilder)과 같은 모양: d 는 한국 날짜, t 는 화면에 쓰는 이름('12월 31일')
      const at = new Date(Date.now() + 9 * H - (trends.length - 1 - i) * DAY)
      return { ...p, d: at.toISOString().slice(0, 10), t: at.toLocaleDateString(en ? 'en-US' : 'ko-KR', { day: 'numeric', month: 'short', timeZone: 'UTC' }) }
    }),
    // 네트워크 추이도 같은 날짜 이름으로
    networkMetrics: data.networkMetrics ? {
      ...data.networkMetrics,
      trends: data.networkMetrics.trends.map((p: any) => ({ ...p, t: new Date(`${p.t}T00:00:00Z`).toLocaleDateString(en ? 'en-US' : 'ko-KR', { day: 'numeric', month: 'short', timeZone: 'UTC' }) })),
    } : null,
  }
}

const scopeOf = (req: Request) => new URL(req.url).searchParams.get('connectionId')

/** 보고서 자료 — 줄일 수 있는 VM 은 화면과 같은 판단 정책 결과로 (제품 보고서와 같음) */
function resourceReportData(en: boolean, connectionId?: string | null) {
  const data = overviewData(en, connectionId)
  const rs = demoRightsizing(RESOURCE_CONNS.map(id => ({ id, name: clusterName(id) })), connVms, connectionId)
  return {
    ...data,
    overprovisioning: data.overprovisioning ? overprovisioningFromPolicy(data.overprovisioning, rs.results) : data.overprovisioning,
    policyBasis: policyLine(rs.policy, rs.mode, en),
    useLabel: usageColLabel(rs.policy, rs.mode, en),
  }
}

function resourcesOverview(req: Request) {
  const data = overviewData(isEn(req), scopeOf(req))
  return json({ data: { ...data, green: greenMetrics(data), greenConfigured: true } })
}

function forecastInsights(req: Request) {
  const en = isEn(req)
  const data = overviewData(en, scopeOf(req))
  const windowDays = DEFAULT_HISTORY_WINDOW_DAYS
  const trends = data.trends ?? []
  const { alerts } = calculateImprovedPredictions(data.kpis, trends.slice(-windowDays), data.thresholds, undefined, en ? 'en-US' : 'ko-KR')
  const digest = buildForecastDigest({
    scope: en ? 'all clusters' : '전체 클러스터',
    thresholds: data.thresholds,
    windowDays,
    trends,
    kpis: data.kpis,
    alerts,
    healthScore: calculateHealthScoreWithDetails(data.kpis, alerts, data.thresholds).score,
    healthHistory: data.healthScoreHistory ?? [],
    clusters: (data.clusters ?? []).map((c: any) => ({ ...c, alerts: computeClusterRunway(c, data.thresholds, windowDays).alerts })),
    pools: data.storagePools ?? [],
    stopped: data.stoppedAllocation ?? null,
  } as any)
  const reading = basicForecastReading(digest)
  return json({
    data: {
      ...READING_META(en),
      summary: pick(en)(`용량 예측 항목 ${reading.outlook.length}건을 먼저 확인하세요. (데모 예시 분석)`, `Review the ${reading.outlook.length} capacity forecast items first. (demo sample analysis)`),
      outlook: reading.outlook,
      dataConfidence: dataConfidence(digest.historyDays),
      historyDays: digest.historyDays,
    },
  })
}

function optimizationPlan(req: Request) {
  const en = isEn(req)
  const data = overviewData(en, scopeOf(req))
  const levers = buildPlanLevers({
    overprovisioning: data.overprovisioning,
    stopped: data.stoppedAllocation ?? null,
    largestStopped: data.largestStopped,
    clusters: data.clusters ?? [],
    nodes: data.nodes ?? [],
    thresholds: data.thresholds,
  } as any)
  const plan = basicPlan(levers)
  const sp: any = plan.summaryParams
  return json({
    data: {
      ...READING_META(en),
      summary: sp
        ? pick(en)(`최적화 항목 ${sp.count}개, 최대 ${sp.vcpu} vCPU·${sp.ram} GB 회수 가능. (데모 예시 분석)`, `${sp.count} optimization items, up to ${sp.vcpu} vCPU and ${sp.ram} GB can be reclaimed. (demo sample analysis)`)
        : '',
      items: plan.items,
    },
  })
}

// 대시보드 DRS 위젯: 노드별 CPU·RAM 추이 (POST /connections/{id}/nodes/trends) — 기존 데모에 없어 경고 알림이 뜸
async function nodeTrends(req: Request) {
  let body: any = {}
  try { body = await req.json() } catch {}
  const tf = String(body?.timeframe || 'hour')
  const step = ({ hour: 60, day: 1800, week: 3 * 3600, month: 12 * 3600, year: 7 * 86400 } as Record<string, number>)[tf] || 60
  const now = Math.floor(Date.now() / 1000 / step) * step
  const fmt = (ts: number) => {
    const d = new Date((ts + 9 * 3600) * 1000)
    const p2 = (n: number) => String(n).padStart(2, '0')
    return tf === 'hour' || tf === 'day' ? `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}` : `${p2(d.getUTCMonth() + 1)}/${p2(d.getUTCDate())}`
  }
  const out: Record<string, any[]> = {}
  const items = Array.isArray(body?.items) ? body.items.slice(0, 64) : []
  items.forEach((it: any, i: number) => {
    const node = String(it?.node || '')
    const baseCpu = 15 + rnd(i + 5) * 40
    const baseRam = 50 + rnd(i + 15) * 30
    out[`node:${node}`] = Array.from({ length: 60 }, (_, k) => {
      const ts = now - (59 - k) * step
      const wave = Math.sin((ts / 3600 / 24) * Math.PI * 2 + i)
      return { ts, t: fmt(ts), cpu: Math.round((baseCpu + wave * 8 + rnd(ts + i) * 6) * 10) / 10, ram: Math.round(baseRam + wave * 3 + rnd(ts * 3 + i) * 2), arc: null, arcPct: null }
    })
  })
  return json({ data: out })
}

// 백업 화면 'PBS 백업 추세' (GET /pbs/{id}/backups/trends?days=N) — 기존 데모에 없어 빈 목록 → 그래프가 안 그려짐
function pbsTrends(url: URL) {
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30))
  const vms = demoVms().filter((v: any) => !v.template)
  const vmN = Math.max(1, vms.filter((v: any) => v.type !== 'lxc').length)
  const ctN = Math.max(18, vms.filter((v: any) => v.type === 'lxc').length) // 데모 클러스터에는 컨테이너가 없어 백업 구성 예시로 18개
  const now = new Date()
  const daily = Array.from({ length: days }, (_, k) => {
    const d = new Date(now.getTime() - (days - 1 - k) * DAY)
    const date = d.toISOString().slice(0, 10)
    const sunday = d.getUTCDay() === 0
    const miss = rnd(k * 7 + 3) < 0.04 ? Math.round(vmN * 0.05) : 0 // 가끔 일부 실패
    const vm = vmN - miss + (sunday ? 4 : 0)
    const ct = ctN
    const total = vm + ct
    const verified = Math.round(total * (0.82 + rnd(k + 11) * 0.15))
    const size = Math.round(total * (2.4 + rnd(k + 21) * 1.2) * 1024 ** 3)
    return { date, total, vm, ct, host: 0, verified, unverified: total - verified, size }
  })
  const totalBackups = (vmN + ctN) * 60
  return {
    data: {
      daily,
      typeDistribution: { vm: vmN * 60, ct: ctN * 60, host: 0 },
      totalBackups,
      period: { days, from: daily[0]?.date, to: daily[daily.length - 1]?.date },
    },
  }
}

// vDC 가상 네트워크 상세 (인벤토리 → 네트워크 → 가상 네트워크 클릭)
//  기존 데모에 상세(/vdcs/{vdc}/vnets/{이름})·IP 할당(/ipam) 응답이 없어 빈 목록이 가고,
//  화면이 'Cannot read properties of undefined (reading slice)' 로 멈춤 → 목록 자료(mock-data)에서 찾아 응답
function vdcVnet(vdcId: string, name: string) {
  const list: any[] = MOCK[`/api/v1/vdcs/${vdcId}/vnets`]?.data || []
  return list.find(v => v.displayName === name || v.pveName === name || v.id === name) || null
}
function vdcConnId(vdcId: string) {
  const all = [...(MOCK['/api/v1/vdcs']?.data || []), ...(MOCK['/api/v1/admin/vdcs']?.data || [])]
  return all.find((v: any) => v.id === vdcId)?.connectionId || CONN
}
function vnetIpam(vdcId: string, v: any) {
  const cidr = v?.subnet?.cidr || ''
  const base = cidr.split('/')[0].split('.').slice(0, 3).join('.')
  const used = Math.min(Number(v?.ipamUsage?.used) || 6, 40)
  const vms = demoVms().filter((x: any) => !x.template)
  const seed = String(v?.id || '').length
  const allocations = base
    ? Array.from({ length: used }, (_, i) => {
        const vm = vms[(i * 7 + seed) % Math.max(1, vms.length)]
        const mac = `BC:24:11:${[seed, i, (i * 37) % 256].map(n => (n % 256).toString(16).padStart(2, '0').toUpperCase()).join(':')}`
        return {
          id: `${v.id}-alloc-${i}`, ip: `${base}.${10 + i}`, mac, vmid: vm ? Number(vm.vmid) : null, hostname: vm?.name || null,
          createdAt: new Date(Date.now() - (used - i) * 2 * DAY).toISOString(),
          vm: vm ? { name: vm.name, node: vm.node, status: vm.status || 'running', type: vm.type || 'qemu' } : null,
        }
      })
    : []
  return { connectionId: vdcConnId(vdcId), cidr, gateway: v?.subnet?.gateway || '', usable: Number(v?.ipamUsage?.usable) || 253, used: allocations.length, allocations }
}

// 지도 배경(토폴로지 지도·vDC 데이터센터 지도): 웹서버에 브이월드 키가 있으면 한국 지도(국토교통부 브이월드)
//  MOAVI_DEMO_VWORLD_KEY — 데모 서버의 .env 에만 둠 (저장소·이미지에 넣지 않음). 없으면 기본(MOAVI 지도)
//  브이월드 WMTS: Base(기본)·midnight(어두운 지도), 국내 영역·확대 6~19 단계
function mapSettings() {
  const key = String(process.env.MOAVI_DEMO_VWORLD_KEY || '').trim()
  if (!/^[A-Za-z0-9-]{8,64}$/.test(key)) return null
  const base = `https://api.vworld.kr/req/wmts/1.0.0/${key}`
  return {
    data: {
      provider: 'custom',
      lightUrl: `${base}/Base/{z}/{y}/{x}.png`,
      darkUrl: `${base}/midnight/{z}/{y}/{x}.png`,
      attribution: '&copy; <a href="https://www.vworld.kr" target="_blank" rel="noopener">VWorld</a> (국토교통부)',
    },
    canEdit: false,
  }
}

// ---------------------------------------------------------------- 백업 실행 이력
//  기존 데모에 /backup-jobs/runs 응답이 없어 빈 목록({ data: [] })이 가고, 백업 화면이
//  'Cannot read properties of undefined (reading lastRun)' 으로 멈춤 → 데모 백업 작업(매일·매주)에 맞춘 이력
//  노드별 작업 상세는 backupRunDetail
function backupRuns(connId: string) {
  const now = Math.floor(Date.now() / 1000)
  const D = 86400
  const nodes = demoNodes().map((n: any) => n.node)
  const run = (id: string, start: number, mins: number, status: 'ok' | 'warning' | 'failed', origin: 'scheduled' | 'manual', vmids: number[], failed = 0) => {
    const tasks = nodes.slice(0, origin === 'manual' ? 1 : nodes.length).map((node: string, i: number) => ({
      // 상세(backupRunDetail)가 결과를 알도록 upid 에 상태를 넣음. 실패·경고는 첫 노드만
      node, upid: `UPID:${node}:0000${(start + i).toString(16).toUpperCase()}:vzdump:${i === 0 ? status : 'ok'}:root@pam:`, status: status === 'ok' || i > 0 ? 'OK' : status === 'warning' ? 'WARNINGS: 1' : 'job errors',
      start: start + i * 30, end: start + mins * 60, vmids: vmids.filter((_, k) => k % Math.max(1, nodes.length) === i % Math.max(1, nodes.length)), logUnavailable: false,
    }))
    return { id, start, end: start + mins * 60, durationSec: mins * 60, origin, status, statusDetail: { failed, total: vmids.length, ...(failed ? { reason: 'storage timeout' } : {}) }, tasks }
  }
  const allVm = demoVms().filter((v: any) => !v.template).map((v: any) => Number(v.vmid))
  const today2 = now - (now % D) + 7200 - (now % D < 7200 ? D : 0)
  const daily = Array.from({ length: 14 }, (_, i) => {
    const st = today2 - i * D
    const status = i === 2 ? 'failed' : i === 5 ? 'warning' : 'ok'
    return run(`daily-${i}`, st, 70 + Math.round(rnd(i + 3) * 25), status, 'scheduled', allVm, status === 'failed' ? 1 : 0)
  })
  const sun3 = today2 + 3600 - ((new Date((today2 + 9 * 3600) * 1000).getUTCDay()) * D)
  const weekly = Array.from({ length: 4 }, (_, i) => run(`weekly-${i}`, sun3 - i * 7 * D, 22 + Math.round(rnd(i + 9) * 8), 'ok', 'scheduled', [100, 101, 102, 104]))
  const manual = [run('manual-0', now - 3 * D + 15 * 3600, 6, 'ok', 'manual', [214]), run('manual-1', now - 11 * D + 10 * 3600, 5, 'ok', 'manual', [130])]
  const jobs = connId === CONN
    ? [
        { jobId: 'backup-daily-001', pool: null, nextRun: today2 + D, lastRun: daily[0], runs: daily },
        { jobId: 'backup-weekly-001', pool: null, nextRun: sun3 + 7 * D, lastRun: weekly[0], runs: weekly },
      ]
    : []
  return {
    data: {
      jobs,
      manual: connId === CONN ? { lastRun: manual[0], runs: manual } : { lastRun: null, runs: [] },
      unreachableNodes: [],
      truncatedNodes: [],
      window: { since: now - 30 * D, days: 30 },
    },
  }
}

// 백업 콘솔의 실행 상세 (GET …/backup-jobs/runs/:node/:upid) — 노드의 VM 별 결과. 결과는 upid 의 상태 표시를 따름
function backupRunDetail(node: string, upid: string) {
  const state = /:vzdump:([a-z]+):/.exec(upid)?.[1] || 'ok'
  const seed = Number.parseInt(upid.split(':')[2] || '0', 16) || 1
  const start = seed
  const vms = demoVms().filter((v: any) => v.node === node && !v.template).slice(0, 14)
  let at = start
  const guests = vms.map((v: any, i: number) => {
    const dur = 120 + Math.round(rnd(seed + i) * 400)
    const bad = i === 0 && state !== 'ok'
    const status = bad ? (state === 'failed' ? 'failed' : 'ok_warnings') : 'ok'
    const reason = bad ? (state === 'failed' ? 'storage timeout' : 'guest agent not responding') : null
    const size = Math.round((1 + rnd(seed + i + 50) * 7) * 1024 ** 3)
    const g = {
      vmid: Number(v.vmid), type: 'qemu', name: v.name, start: at, end: at + dur, durationSec: dur, archive: `vm/${v.vmid}`, namespace: null,
      transferredBytes: bad && state === 'failed' ? null : size, reusedBytes: null, reusedPercent: bad && state === 'failed' ? null : 90 + Math.round(rnd(seed + i + 90) * 9), zeroBytes: null, archiveSizeBytes: null,
      warnings: bad && state === 'warning' ? [reason] : [], errors: bad && state === 'failed' ? [reason] : [], status, step: null, reason,
      lines: [
        { n: i * 10 + 1, t: `INFO: Starting Backup of VM ${v.vmid} (qemu)` },
        ...(bad ? [{ n: i * 10 + 2, t: `${state === 'failed' ? 'ERROR' : 'WARN'}: ${reason}` }] : []),
        { n: i * 10 + 3, t: `INFO: Finished Backup of VM ${v.vmid}` },
      ],
    }
    at += dur

    return g
  })
  return { data: { log: { commandLine: 'vzdump --mode snapshot --storage PBS_MASTER_RBX', guests, jobLines: [], taskError: state === 'failed' ? 'job errors' : null, taskWarnings: state === 'warning' ? 1 : 0 } } }
}

// 백업 작업 목록: 기존 데모의 저장소·노드는 글자만 있어 작업 마법사가 PBS 저장소를 못 찾음 → 실제 API 모양으로
function backupJobsList(path: string) {
  const list = (EXTRA_MOCKS as any)[`GET:${path}`]
  const jobs = (list?.data?.jobs || []).map((j: any) => ({ ...j, pruneBackups: j.id === 'backup-weekly-001' ? 'keep-weekly=4,keep-monthly=6' : 'keep-last=7,keep-daily=7,keep-weekly=4' }))
  const storage = (id: string, datastore: string) => ({ id, name: id, type: 'pbs', isPbs: true, namespace: '', datastore })
  return {
    data: {
      jobs,
      allBackupStorages: [storage('PBS_MASTER_RBX', 'backup-main'), storage('PBS_REPLICA', 'backup-replica')],
      storages: [],
      nodes: demoNodes().map((n: any) => ({ node: n.node })),
    },
  }
}

// 복구 지점 전체 목록(slim=1): 기존 데모는 20개뿐이라 운영 클러스터 VM 마다 최근 복구 지점 하나를 만듦 (보호된 VM 의 백업 크기)
function pbsAllPoints() {
  const GIB = 1024 ** 3
  const now = Math.floor(Date.now() / 1000)
  const backups = demoVms().filter((v: any) => !v.template && v.vmid).map((v: any) => {
    const vmid = Number(v.vmid)
    const backupType = v.type === 'lxc' ? 'ct' : 'vm'
    const backupTime = now - (now % 86400) - 3600 - (vmid % 50) * 60
    const size = (8 + (vmid * 37) % 300) * GIB

    return {
      id: `backup-main/${backupType}/${vmid}/${backupTime}`, datastore: 'backup-main', namespace: '', backupType, backupId: String(vmid), vmName: v.name || '',
      backupTime, backupTimeIso: new Date(backupTime * 1000).toISOString(), size, sizeFormatted: `${(size / GIB).toFixed(0)} GiB`, fileCount: 0, verified: true, protected: false, owner: 'root@pam', comment: v.name || '',
    }
  })

  return { data: { backups, stats: { total: backups.length, totalSize: backups.reduce((n: number, x: any) => n + x.size, 0) }, pagination: { page: 1, pageSize: backups.length, totalPages: 1, totalItems: backups.length, hasNext: false, hasPrev: false }, warnings: [] } }
}

// PBS 데이터스토어: 기존 데모 값에 마지막 GC·데이터 절감 자료를 더함 (실제 API 의 gcStatus 모양)
function pbsDatastores(id: string) {
  const primary = id === 'demo-pbs-001'
  const used = primary ? 5497558138880 : 3298534883328
  const total = 10995116277760
  const factor = primary ? 14.2 : 9.6
  const now = Math.floor(Date.now() / 1000)
  const lastGc = now - (now % 86400) - 3 * 3600

  return { data: [{
    name: primary ? 'backup-main' : 'backup-replica',
    path: primary ? '/mnt/datastore/backup-main' : '/mnt/datastore/backup-replica',
    comment: primary ? '주 백업 저장소' : '복제 저장소',
    total, used, available: total - used, usagePercent: primary ? 50 : 30,
    backupCount: primary ? 342 : 285, vmCount: primary ? 45 : 40, ctCount: 0, hostCount: 3,
    gcStatus: { 'index-data-bytes': Math.round(used * factor), 'disk-bytes': used, 'last-run-endtime': lastGc, 'last-run-state': 'OK' },
  }] }
}

// PBS 작업 (동기화·검증·정리·GC·테이프): 기존 데모는 빈 목록. 태스크 데모(mocks/pbs.ts)의 작업 ID 와 맞춤
function pbsJobs(id: string, en: boolean) {
  const now = Math.floor(Date.now() / 1000)
  const D = 86400
  const today = now - (now % D)
  const iso = (sec: number) => new Date(sec * 1000).toISOString()
  const job = (type: string, jobId: string, store: string, schedule: string, comment: string, hour: number, extra: any = {}) => {
    const next = today + hour * 3600 + (today + hour * 3600 > now ? 0 : D)

    return { id: jobId, type, store, datastore: store, schedule, comment, enabled: true, lastRunState: 'OK', lastRunEndtime: iso(next - D + 900), lastRunUpid: null, nextRun: iso(next), ...extra }
  }
  const t = (ko: string, eng: string) => (en ? eng : ko)
  const primary = id === 'demo-pbs-001'
  const store = primary ? 'backup-main' : 'backup-replica'
  const all = primary
    ? [
        job('verify', 'v-weekly', store, 'sun 05:00', t('주간 무결성 검증', 'Weekly integrity check'), 5, { ignoreVerified: true, outdatedAfter: 30 }),
        job('prune', 'p-daily', store, 'daily', t('일일 보존 정리', 'Daily prune'), 3, { keepLast: 3, keepDaily: 7, keepWeekly: 4, keepMonthly: 6 }),
        job('gc', `gc-${store}`, store, 'daily', t('공간 정리', 'Garbage collection'), 4),
        job('tape', 'tape-weekly', store, 'sat 03:00', t('주간 테이프 반출', 'Weekly tape offsite'), 3, { pool: 'weekly-offsite', drive: 'lto8-drive0' }),
      ]
    : [
        job('sync', 's-nightly', store, 'daily', t('주센터에서 복사', 'Copy from primary site'), 1, { remote: 'pbs-master', remoteStore: 'backup-main', lastRunState: 'running' }),
        job('prune', 'p-retention', store, 'daily', t('복제본 보존 정리', 'Replica prune'), 3, { keepDaily: 14, keepWeekly: 8 }),
        job('gc', `gc-${store}`, store, 'daily', t('공간 정리', 'Garbage collection'), 4),
      ]
  const byType = (type: string) => all.filter(j => j.type === type)
  return { data: { jobs: { all, sync: byType('sync'), verify: byType('verify'), prune: byType('prune'), gc: byType('gc'), tape: byType('tape') }, datastores: [store], stats: { total: all.length, running: 0, scheduled: all.length } } }
}

// ---------------------------------------------------------------- 판 전환 (Enterprise · Standard · Community)
//  데모 띠의 전환 버튼(Enterprise · Standard · Community)이 쿠키 moavi-demo-edition 을 씀 → 그 판의 실제 설치와 같은 라이선스 응답
//  (원래 제품의 license/status 기본값과 같은 모양) → 화면이 스스로 Enterprise 메뉴·기능을 숨기고 안내를 보여 줌
//  GPU 관리 API 는 실제 설치처럼 403 (lib/moavi/edition.ts — Enterprise 전용)
// ---------------------------------------------------------------- UPS (SNMP)
//  주전산센터 2대(정상) + 백업센터 1대(배터리 교체 필요 — 주의). 하드웨어 상태 'UPS' 탭·요약 칸
const DEMO_UPS = [
  { id: 'demo-ups-1', name: 'UPS-A1', host: '10.10.20.31', location: { ko: '서울 주전산센터 전산실 A열', en: 'Seoul main DC, row A' }, vendor: 'APC', model: 'Smart-UPS SRT 10000', mib: 'apc', load: 41, charge: 100, runtime: 38, temp: 27, volts: 221, replace: false },
  { id: 'demo-ups-2', name: 'UPS-A2', host: '10.10.20.32', location: { ko: '서울 주전산센터 전산실 B열', en: 'Seoul main DC, row B' }, vendor: 'APC', model: 'Smart-UPS SRT 10000', mib: 'apc', load: 36, charge: 100, runtime: 44, temp: 26, volts: 220, replace: false },
  { id: 'demo-ups-3', name: 'UPS-DR1', host: '10.20.20.31', location: { ko: '대전 백업센터 전산실', en: 'Daejeon backup DC' }, vendor: 'Eaton', model: '9PX 6000i', mib: 'ups-mib', load: 28, charge: 96, runtime: 21, temp: 31, volts: 219, replace: true },
]
function upsStatus(en: boolean) {
  const now = Date.now()
  const devices = DEMO_UPS.map((u, i) => {
    const issues = u.replace ? [en ? 'Battery bad (replace)' : '배터리 불량 (교체 필요)'] : []
    return {
      id: u.id, name: u.name, host: u.host, port: 161, location: en ? u.location.en : u.location.ko,
      status: {
        mib: u.mib, vendor: u.vendor, model: u.model, firmware: u.mib === 'apc' ? 'UPS 15.5 (ID1003)' : '02.14.0026', serial: `DEMO${(4711 + i * 97).toString(36).toUpperCase()}`,
        name: u.name, source: 'online', battery: 'normal', chargePct: u.charge, runtimeMin: u.runtime, onBatterySec: 0,
        replaceBattery: u.replace, tempC: u.temp, loadPct: u.load, inputVolts: u.volts,
        health: u.replace ? 'Warning' : 'OK', issues,
      },
      error: null,
      checkedAt: new Date(now - 40_000).toISOString(),
      since: u.replace ? now - 3 * DAY : null,
    }
  })
  const count = (h: string) => devices.filter(d => d.status.health === h).length
  return { summary: { total: devices.length, ok: count('OK'), warning: count('Warning'), critical: count('Critical'), unreachable: 0, onBattery: 0 }, devices, configured: true, canManage: true }
}

// ---------------------------------------------------------------- 디스크 수명 (SMART)
//  운영 클러스터 노드마다 부팅 SSD 2 + 데이터 NVMe 4. 주의 1건(남은 수명 17%), 위험 1건(SMART 자가 진단 실패), Toshiba 규칙 추정 1대
/** 종 메뉴·알림 목록의 UPS·디스크 경보 (실제 설치의 하드웨어 감시와 같은 모양 — 출처 UPS 는 'BMC', 디스크는 'DISK') */
function demoUpsDiskAlerts(now: number, en: boolean) {
  const out: any[] = []
  const disks = diskStatus(en).nodes
  for (const n of disks) for (const d of n.disks) for (const a of d.alarms) {
    out.push({ id: `disk-${n.node}-${d.key}`, severity: a.severity === 'critical' ? 'crit' : 'warn', message: `${d.devpath} ${d.model}: ${a.text}`,
      server: n.node, node: n.node, connId: CONN, nodeOk: true, since: new Date(now - (a.severity === 'critical' ? 9 : 30) * H).toISOString(), ack: null, kind: 'disk' })
  }
  for (const u of DEMO_UPS.filter(x => x.replace)) {
    out.push({ id: `ups-${u.id}`, severity: 'warn', message: en ? 'Battery bad (replace)' : '배터리 불량 (교체 필요)', server: u.name, node: null, connId: null,
      nodeOk: true, since: new Date(now - 3 * DAY).toISOString(), ack: null, kind: 'ups' })
  }
  return out.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'crit' ? -1 : 1))
}

function diskStatus(en: boolean) {
  const now = Date.now()
  const nodes = demoNodes().map((n: any, i: number) => {
    const disks = [0, 1, 2, 3, 4, 5].map(k => {
      const boot = k < 2
      const toshiba = boot && i === 2
      const model = toshiba ? 'TOSHIBA THNSN8480PCSE' : boot ? 'SAMSUNG MZ7L3480HCHQ (PM893)' : 'Micron_7450_MTFDKCC3T8TFR'
      const serial = `${boot ? 'S6' : 'MU'}${(91357 + i * 131 + k * 17).toString(36).toUpperCase()}`
      let life = Math.round(boot ? 88 + rnd(i * 7 + k) * 11 : 72 + rnd(i * 11 + k) * 26)
      const alarms: { severity: 'warning' | 'critical'; text: string }[] = []
      let health = 'PASSED'
      if (i === 4 && k === 3) { life = 17; alarms.push({ severity: 'warning', text: en ? 'Remaining life 17% (warning at 20%)' : '남은 수명 17% (주의 기준 20%)' }) }
      if (i === 8 && k === 1) { health = 'FAILED'; alarms.push({ severity: 'critical', text: en ? 'SMART self-assessment FAILED — replace the disk' : 'SMART 자가 진단 실패 — 디스크 교체 필요' }) }
      return {
        key: serial, devpath: boot ? `/dev/sd${String.fromCharCode(97 + k)}` : `/dev/nvme${k - 2}n1`, model, serial,
        type: boot ? 'ssd' : 'nvme', size: boot ? 480103981056 : 3840755982336, health,
        lifePct: life, lifeSource: toshiba ? 'rule' : boot ? 'pve' : 'smart', lifeBasis: toshiba ? '173 × 0.5' : null,
        hours: Math.round(9000 + rnd(i * 3 + k) * 21000), tempC: Math.round(boot ? 29 + rnd(i + k) * 8 : 38 + rnd(i + k * 5) * 12),
        smartRead: true, alarms,
        state: alarms.some(a => a.severity === 'critical') ? 'critical' : alarms.length ? 'warning' : 'ok',
      }
    })
    return {
      connId: CONN, connName: clusterName(), node: n.node, checkedAt: now - 6 * 60_000, error: null,
      state: disks.some(d => d.state === 'critical') ? 'critical' : disks.some(d => d.state === 'warning') ? 'warning' : 'ok',
      disks,
    }
  })
  return {
    enabled: true, canManage: true, thresholds: { warnPct: 20, critPct: 10 }, nodes,
    config: { enabled: true, warnPct: 20, critPct: 10, rules: [{ pattern: 'TOSHIBA*', attr: 173, scale: 0.5, grow: [169], note: 'Toshiba SATA SSD — 173 VALUE ÷ 2, 169 = bad blocks' }] },
    defaultRules: [{ pattern: 'TOSHIBA*', attr: 173, scale: 0.5, grow: [169], note: 'Toshiba SATA SSD — 173 VALUE ÷ 2, 169 = bad blocks' }],
  }
}

// ---------------------------------------------------------------- 공유 스토리지 (SAN·NFS 마법사)
//  운영 클러스터 노드마다 FC HBA 2개 + iSCSI 이니시에이터, Pure FlashArray LUN 2개(하나는 공유 LVM 으로 사용 중)·Dell PowerStore LUN 1개
//  pve-node-04 는 FC 경로 하나가 끊긴 상태 (화면에 '끊긴 경로' 표시)
const DEMO_LUNS = [
  { wwid: '3624a93701c0d5f2e8a1b4c1100011a01', vendor: 'PURE', product: 'FlashArray', size: 8 * 1024 ** 4, inUse: 'LVM VG vg_san01' },
  { wwid: '3624a93701c0d5f2e8a1b4c1100011a02', vendor: 'PURE', product: 'FlashArray', size: 4 * 1024 ** 4, inUse: '' },
  { wwid: '368ccf09800a1b2c3d4e5f60718293a4b', vendor: 'DellEMC', product: 'PowerStore', size: 2 * 1024 ** 4, inUse: '' },
]
const hex = (n: number, len: number) => n.toString(16).padStart(len, '0')
const wwpn = (node: number, port: number) => `21:00:00:24:ff:${hex(0x40 + node, 2)}:${hex(0x10 + port, 2)}:${hex(0x80 + node * 2 + port, 2)}`
function sanStatus() {
  const nodes = demoNodes().map((n: any, i: number) => {
    const broken = n.node === 'pve-node-04'
    const maps = DEMO_LUNS.map((l, k) => {
      const paths = [0, 1, 2, 3].map(p => ({ dev: `sd${String.fromCharCode(98 + k * 4 + p)}`, state: broken && p === 3 ? 'failed' : 'active', checker: broken && p === 3 ? 'faulty' : 'ready', hcil: `${1 + (p >> 1)}:0:${p & 1}:${k + 1}` }))
      const active = paths.filter(p => p.state === 'active').length
      return { name: l.wwid, wwid: l.wwid, sizeBytes: l.size, vendor: l.vendor, product: l.product, vendorId: l.vendor === 'PURE' ? 'pure' : 'dell', paths, active, failed: paths.length - active }
    })
    return {
      node: n.node, ssh: true,
      fc: [0, 1].map(p => ({ host: `host${p + 1}`, wwpn: wwpn(i, p), wwnn: wwpn(i, p).replace(/^21/, '20'), state: broken && p === 1 ? 'Linkdown' : 'Online', speed: '32 Gbit', driver: 'qla2xxx' })),
      iqn: `iqn.1993-08.org.debian:01:${hex(0xa1b2c3 + i * 17, 12)}`,
      iscsi: [],
      multipath: { installed: true, active: true, conf: true, moavi: true, boot: true },
      maps, inUse: Object.fromEntries(DEMO_LUNS.filter(l => l.inUse).map(l => [l.wwid, l.inUse])),
      vgs: [{ name: 'vg_san01', sizeBytes: 8 * 1024 ** 4, freeBytes: 3.2 * 1024 ** 4 }],
    }
  })
  const luns = DEMO_LUNS.map((l, k) => ({
    wwid: l.wwid, name: l.wwid, sizeBytes: l.size, vendor: l.vendor, product: l.product, vendorId: l.vendor === 'PURE' ? 'pure' : 'dell',
    nodes: Object.fromEntries(nodes.map(n => [n.node, { active: n.maps[k].active, failed: n.maps[k].failed, inUse: l.inUse || undefined }])),
    onAllNodes: true, failedPaths: nodes.reduce((s, n) => s + n.maps[k].failed, 0), inUse: l.inUse,
  }))
  return {
    nodes, luns,
    // 아직 멀티패스로 등록하지 않은 LUN (새로 매핑한 Hitachi VSP) — 멀티패스 설정 탭의 '등록' 후보
    candidates: [{ wwid: '360060e8012a5b6005040a5b600000101', sizeBytes: 3 * 1024 ** 4, vendor: 'HITACHI', model: 'OPEN-V', vendorId: 'hitachi', tran: 'fc', registered: false,
      nodes: Object.fromEntries(nodes.map(n => [n.node, 4])), onAllNodes: true }],
  }
}
async function sharedStoragePost(req: Request, en: boolean): Promise<Response> {
  const b = await req.json().catch(() => ({}))
  if (b.action === 'scan' && b.type === 'nfs') return json({ exports: [{ path: '/export/proxmox', options: '10.10.0.0/16' }, { path: '/export/iso', options: '*' }, { path: '/export/backup', options: '10.10.0.0/16' }] })
  if (b.action === 'scan' && b.type === 'iscsi') return json({ targets: [{ target: 'iqn.2010-06.com.purestorage:flasharray.5d1c3a7b9e2f4a61', portal: `${b.host || '10.10.40.11'}:3260` }] })
  if (b.action === 'multipath-preview') {
    const { customMultipath, multipathConf } = await import('@/lib/moavi/storage/san')
    const r = customMultipath(String(b.custom || ''))
    if (!('conf' in r)) return json({ error: en ? `Multipath settings: check line ${r.line || '-'} (${r.error})` : `멀티패스 설정: ${r.line || '-'}번째 줄을 확인하세요 (${r.error})` }, 400)
    return json({ conf: multipathConf(r.conf) })
  }
  // 노드의 현재 설정 — 모든 노드에 MOAVI 가 만든 같은 파일 (제조사 값은 지어내지 않음: 기본값 설정, 실제 적용 값은 비움)
  if (b.action === 'multipath-current') {
    const { multipathConf } = await import('@/lib/moavi/storage/san')
    const content = multipathConf('').replace(/\n$/, '')
    return json({ same: true, anyFile: true, nodes: demoNodes().map((n: any) => ({ node: n.node, exists: true, size: new TextEncoder().encode(content + '\n').length, mtime: 1763600000, sum: '3f9a1c07d2b84e61', active: true, confd: [], content, truncated: false, moavi: true, effective: '' })) })
  }
  // 공유 LVM 해제 점검 — vg_san01 은 VM 디스크가 남아 있어 막히는 모습, 빈 LUN 은 멀티패스 해제만 (실행은 데모에서 막힘)
  if (b.action === 'lvm-remove-check') {
    const l = DEMO_LUNS.find(x => x.wwid === b.map)
    if (!l) return json({ error: en ? 'Device not found' : '장치가 보이지 않습니다' }, 400)
    const vg = l.inUse.replace(/^LVM VG /, '')
    return json({ map: l.wwid, wwid: l.wwid, sizeBytes: l.size, vg, other: false, storages: vg ? [{ storage: 'san-lvm01', type: 'lvm' }] : [],
      lvs: vg ? ['vm-101-disk-0', 'vm-102-disk-0', 'vm-104-disk-1'] : [], holder: 'pve-node-01', nodes: demoNodes().map((n: any) => n.node), unreachable: [] })
  }
  return DENIED(en)
}

export const DEMO_EDITION_COOKIE = 'moavi-demo-edition'
/** 데모 판: 쿠키 없음 = enterprise, 'standard', 'community' (DemoBanner 의 판 전환과 같은 값) */
const demoEdition = (req: Request): 'enterprise' | 'standard' | 'community' => {
  const m = new RegExp(`(?:^|;\\s*)${DEMO_EDITION_COOKIE}=(standard|community)(?:;|$)`).exec(req.headers.get('cookie') || '')
  return m ? (m[1] as 'standard' | 'community') : 'enterprise'
}

//  스탠다드: 실제 스탠다드 라이선스와 같은 응답 — 운영 기능(경보·보고서·RBAC·작업 센터 등)은 열리고,
//  고급 기능(DRS·GPU·마이크로세그·사이트 복구·멀티 테넌트·AI 등)은 화면이 스스로 숨기거나 안내 (기능 목록: lib/license/features.ts EDITION_FEATURES.standard)
function editionResponse(req: Request, path: string, method: string): Response | null {
  const edition = demoEdition(req)

  if (method !== 'GET') return null
  // 엔터프라이즈: 별도 라이선스 옵션인 쿠버네티스도 켜서 보여 줌 (실제 설치에서는 라이선스에 'kubernetes' 옵션이 있어야 나옴)
  if (edition === 'enterprise') {
    const withKube = (o: any) => ({ ...o, options: [...new Set([...(o?.options ?? []), 'kubernetes'])] })
    if (path === '/api/v1/license/status') return json(withKube((EXTRA_MOCKS as any)['GET:/api/v1/license/status']))
    if (path === '/api/v1/license/features') { const f = (EXTRA_MOCKS as any)['GET:/api/v1/license/features']; return json({ ...f, data: withKube(f?.data) }) }
    return null
  }
  if (path === '/api/v1/license/status') {
    return edition === 'community'
      ? json({ licensed: false, expired: false, edition: 'community', features: ['dashboard', 'inventory', 'backups', 'storage'], options: [] })
      : json({ licensed: true, expired: false, edition: 'standard', plan: 'standard', expiresAt: null, features: [...EDITION_FEATURES.standard], options: [], max_nodes: 3 })
  }
  if (path === '/api/v1/license/features')
    return json({ data: { edition, features: edition === 'standard' ? [...EDITION_FEATURES.standard] : [], options: [] } })
  // GPU 관리는 엔터프라이즈 전용 (실제 설치처럼 403)
  if (path === '/api/v1/moavi/gpu' || path.startsWith('/api/v1/moavi/gpu/'))
    return json({ error: 'Feature not licensed', feature: 'gpu_management' }, 403)
  return null
}

// ---------------------------------------------------------------- 입구
const DENIED =(en: boolean) => json({ error: en ? 'This action is disabled in demo mode.' : '데모 모드에서는 이 작업을 할 수 없습니다.' }, 403)

/** MOAVI 전용 API(와 화면이 자동으로 보내는 일부 요청)면 가짜 응답, 아니면 null (기존 데모 처리로 넘김) */
// ── 트래픽 (sFlow) — 이상 트래픽 화면이 실제로 무언가를 찾도록: '지금' 기간과 '7일' 합계가 서로 맞는 흐름
//   평소 흐름은 초당 양 × 기간, 이상은 지금에만 몰리게 — 유출 의심(NAS → 바깥 주소), 스캔 의심(러너 → 14곳 SSH),
//   바깥에서 RDP, API 게이트웨이 급증, 모니터링 급감
const SF_WEEK = 7 * 86_400
type SfVm = { vmid: number; name: string; node: string; ip: string }
const SF_VMS: SfVm[] = [
  { vmid: 108, name: 'nginx-lb-01', node: 'pve-node-08', ip: '10.10.10.18' },
  { vmid: 100, name: 'web-prod-01', node: 'pve-node-01', ip: '10.10.10.10' },
  { vmid: 151, name: 'app-prod-01', node: 'pve-node-12', ip: '10.10.10.51' },
  { vmid: 161, name: 'api-gateway-01', node: 'pve-node-03', ip: '10.10.10.61' },
  { vmid: 115, name: 'db-pgsql-prod-01', node: 'pve-node-08', ip: '10.10.20.15' },
  { vmid: 112, name: 'db-mysql-prod-01', node: 'pve-node-10', ip: '10.10.20.12' },
  { vmid: 131, name: 'monitoring-01', node: 'pve-node-04', ip: '10.10.30.31' },
  { vmid: 135, name: 'elk-stack-01', node: 'pve-node-02', ip: '10.10.30.35' },
  { vmid: 179, name: 'nas-01', node: 'pve-node-09', ip: '10.10.20.79' },
  { vmid: 168, name: 'gitlab-runner-01', node: 'pve-node-08', ip: '10.10.30.68' },
  { vmid: 148, name: 'ad-dc-01', node: 'pve-node-08', ip: '10.10.20.48' },
  { vmid: 167, name: 'gitlab-01', node: 'pve-node-05', ip: '10.10.30.67' },
]
const SF_BY_NAME = new Map(SF_VMS.map(v => [v.name, v]))
const SF_BY_IP = new Map(SF_VMS.map(v => [v.ip, v]))
// [출발, 도착, 프로토콜, 포트, 평소 초당 바이트, 지금 배수(없으면 1), 새 연결이면 지금 바이트]
type SfFlow = [string, string, string, number, number, number?, number?]
const SF_FLOWS = (): SfFlow[] => [
  ['198.51.100.21', 'nginx-lb-01', 'TCP', 443, 120_000],
  ['198.51.100.37', 'nginx-lb-01', 'TCP', 443, 90_000],
  ['192.0.2.144', 'nginx-lb-01', 'TCP', 443, 60_000],
  ['nginx-lb-01', 'web-prod-01', 'TCP', 80, 180_000],
  ['web-prod-01', 'app-prod-01', 'TCP', 8080, 140_000],
  ['app-prod-01', 'db-pgsql-prod-01', 'TCP', 5432, 220_000],
  ['api-gateway-01', 'db-mysql-prod-01', 'TCP', 3306, 25_000, 6.5],
  ['api-gateway-01', 'app-prod-01', 'TCP', 8080, 15_000, 6],
  ['monitoring-01', 'elk-stack-01', 'TCP', 9200, 210_000, 0.06],
  ['gitlab-runner-01', 'gitlab-01', 'TCP', 443, 30_000],
  ['nas-01', 'db-pgsql-prod-01', 'TCP', 2049, 8_000],
  ['ad-dc-01', 'web-prod-01', 'UDP', 53, 4_000],
  // 바깥에서 도메인 컨트롤러 RDP — 주의 포트
  ['185.220.101.33', 'ad-dc-01', 'TCP', 3389, 600],
  ['45.155.205.10', 'ad-dc-01', 'TCP', 3389, 350],
  // 새 연결 — 7일 동안 없던 것
  ['nas-01', '203.0.113.45', 'TCP', 443, 0, 1, 2_150 * 1024 * 1024],
  ...Array.from({ length: 14 }, (_, i): SfFlow => ['gitlab-runner-01', `10.10.20.${101 + i}`, 'TCP', 22, 0, 1, 48_000 + i * 1_700]),
]
function sflowPairs(windowS: number) {
  const endpoint = (x: string) => SF_BY_NAME.get(x) ?? SF_BY_IP.get(x)
  // 이상은 '최근 1시간' 에만 — 어느 기간으로 보든 7일 합계와 맞음
  return SF_FLOWS().map(([src, dst, protocol, port, rate, mult = 1, fresh]) => {
    const bytes = fresh ?? Math.round(rate * windowS + rate * (mult - 1) * Math.min(windowS, 3600))
    const s = endpoint(src), d = endpoint(dst)
    return {
      src_ip: s?.ip ?? src, dst_ip: d?.ip ?? dst, ...(s ? { src_vmid: s.vmid, src_vm_name: s.name } : {}), ...(d ? { dst_vmid: d.vmid, dst_vm_name: d.name } : {}),
      bytes, packets: Math.max(1, Math.round(bytes / 900)), protocol, dst_port: port, connection_id: 'demo-pve-cluster-001',
    }
  })
}
function sflowDemo(url: URL): any[] | null {
  const ep = url.searchParams.get('endpoint')
  if (ep !== 'top-talkers' && ep !== 'ip-pairs') return null
  const w = Math.min(SF_WEEK, Math.max(60, Number(url.searchParams.get('window')) || 3600))
  const pairs = sflowPairs(w)
  if (ep === 'ip-pairs') return pairs.sort((a, b) => b.bytes - a.bytes)
  const by = new Map<number, any>()
  for (const p of pairs) {
    for (const [id, key] of [[p.src_vmid, 'bytes_out'], [p.dst_vmid, 'bytes_in']] as const) {
      if (!id) continue
      const v = SF_VMS.find(x => x.vmid === id)!
      const t = by.get(id) ?? { vmid: id, vm_name: v.name, node: v.node, connection_id: 'demo-pve-cluster-001', bytes_in: 0, bytes_out: 0, packets: 0 }
      t[key] += p.bytes
      t.packets += p.packets
      by.set(id, t)
    }
  }
  return [...by.values()].sort((a, b) => b.bytes_in + b.bytes_out - a.bytes_in - a.bytes_out)
}

// ── VMware 모니터링 (보기 전용) — 데모의 'ESXi Datacenter' 연결(demo-esxi-001, 호스트 4대 vCenter)과 같은 VM 들, 사용량은 시각에 따라 조금씩 움직임
// 호스트 4대 — 호스트 이동(moavi12Demo ESXI)·재해복구(drDemo) 데모와 같은 구성. VM 위치도 호스트 이동 화면과 같게
const VMW_VM_HOST: Record<string, string> = { 'vm-103': 'host-12', 'vm-104': 'host-12', 'vm-105': 'host-13', 'vm-106': 'host-13' }
export function vmwareDemo() {
  const t = Date.now() / 60_000
  const wave = (base: number, amp: number, phase: number) => Math.max(1, Math.round(base + Math.sin(t / 7 + phase) * amp))
  const GB = 1024 ** 3
  const vms = [
    { mor: 'vm-101', name: 'legacy-erp-01', power: 'poweredOn', vcpu: 4, memMb: 16384, cpu: wave(38, 8, 0), mem: wave(62, 5, 1) },
    { mor: 'vm-102', name: 'legacy-fileserver', power: 'poweredOn', vcpu: 2, memMb: 8192, cpu: wave(12, 4, 2), mem: wave(41, 3, 3) },
    { mor: 'vm-103', name: 'legacy-oracle-db', power: 'poweredOn', vcpu: 8, memMb: 65536, cpu: wave(71, 9, 4), mem: wave(91, 2, 5) },
    { mor: 'vm-104', name: 'legacy-jenkins', power: 'poweredOff', vcpu: 4, memMb: 8192, cpu: 0, mem: 0 },
    { mor: 'vm-105', name: 'legacy-sharepoint', power: 'poweredOn', vcpu: 6, memMb: 32768, cpu: wave(27, 6, 6), mem: wave(55, 4, 7) },
    { mor: 'vm-106', name: 'legacy-monitoring', power: 'suspended', vcpu: 2, memMb: 4096, cpu: 0, mem: 0 },
  ].map((v, i) => ({
    mor: v.mor, name: v.name, host: VMW_VM_HOST[v.mor] ?? 'host-11', power: v.power, vcpu: v.vcpu, memMb: v.memMb,
    guestOs: ['Microsoft Windows Server 2019 (64-bit)', 'Microsoft Windows Server 2016 (64-bit)', 'Oracle Linux 8 (64-bit)', 'Ubuntu Linux (64-bit)', 'Microsoft Windows Server 2019 (64-bit)', 'CentOS 8 (64-bit)'][i],
    ip: v.power === 'poweredOn' ? `10.10.60.${101 + i}` : '', tools: v.power === 'poweredOn' ? 'guestToolsRunning' : 'guestToolsNotRunning',
    committed: [175, 1024, 2048, 200, 700, 100][i] * GB, provisioned: [205, 1024, 2148, 200, 750, 100][i] * GB,
    disks: [2, 3, 4, 1, 2, 1][i], nics: 1, datastores: [i === 2 ? 'datastore-12' : 'datastore-11'],
    cpuUsedMhz: Math.round((v.cpu / 100) * v.vcpu * 2900), cpuMaxMhz: v.vcpu * 2900,
    memUsedMb: Math.round((v.mem / 100) * v.memMb), uptimeS: v.power === 'poweredOn' ? 41 * 86_400 + 3600 * 5 : 0,
  }))
  const vmwHosts = [
    { mor: 'host-11', name: 'esxi-01.demo.local', memGB: 512, cpuBase: 9_400, memUsedGB: 324, status: 'ok' as const },
    { mor: 'host-12', name: 'esxi-02.demo.local', memGB: 512, cpuBase: 14_200, memUsedGB: 271, status: 'warn' as const },
    { mor: 'host-13', name: 'esxi-03.demo.local', memGB: 512, cpuBase: 5_100, memUsedGB: 210, status: 'ok' as const },
    { mor: 'host-14', name: 'esxi-04.demo.local', memGB: 384, cpuBase: 1_200, memUsedGB: 12, status: 'ok' as const, maintenance: true },
  ]
  const hostIds = vmwHosts.map(h => h.mor)
  const now = new Date().toISOString()
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
  const monitor = {
    isVcenter: true, version: '8.0.3.0', fetchedAt: now,
    hosts: vmwHosts.map((h, i) => ({
      mor: h.mor, name: h.name, cluster: 'Demo-Cluster', connection: 'connected', power: 'poweredOn', maintenance: !!h.maintenance, status: h.status,
      cpuUsedMhz: wave(h.cpuBase, 900, i), cpuTotalMhz: 24 * 2900, cores: 24, memUsedBytes: h.memUsedGB * GB, memTotalBytes: h.memGB * GB, uptimeS: (87 - i * 9) * 86_400,
      vendor: 'Dell Inc.', model: 'PowerEdge R740', product: 'VMware ESXi 8.0.3 build-24022510',
    })),
    vms,
    datastores: [
      { mor: 'datastore-11', name: 'ds-ssd01', type: 'VMFS', capacity: 3.6 * 1024 * GB, free: 1.5 * 1024 * GB, accessible: true, hosts: hostIds },
      { mor: 'datastore-12', name: 'ds-ssd02', type: 'VMFS', capacity: 3.6 * 1024 * GB, free: 0.43 * 1024 * GB, accessible: true, hosts: hostIds },
      { mor: 'datastore-13', name: 'nfs-archive', type: 'NFS', capacity: 20 * 1024 * GB, free: 11.8 * 1024 * GB, accessible: true, hosts: hostIds },
    ],
    alarms: [
      { key: 'alarm-6.vm-103', entityType: 'VirtualMachine', entity: 'vm-103', entityName: 'legacy-oracle-db', alarm: 'alarm-6', name: 'Virtual machine memory usage', status: 'red', time: ago(23), acknowledged: false },
      { key: 'alarm-8.datastore-12', entityType: 'Datastore', entity: 'datastore-12', entityName: 'ds-ssd02', alarm: 'alarm-8', name: 'Datastore usage on disk', status: 'yellow', time: ago(140), acknowledged: false },
    ],
  }
  return { id: 'demo-esxi-001', name: '기존 VMware 데이터센터', type: 'vmware', label: 'VMware vSphere', url: 'https://10.10.10.60', capabilities: { clone: true, suspend: true, guestOps: true, replica: true }, ok: true, monitor }
}

/** 사이트 복구 · 다른 하이퍼바이저 보호 (GET /api/v1/moavi/dr) — 보호 그룹 1개 · 테스트 VM 1대 · 훈련 기록 */
function drDemo(url: URL, en: boolean): any {
  const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
  const ahead = (m: number) => new Date(Date.now() + m * 60_000).toISOString()
  const rpo = (ageMin: number, ok: boolean, reason = ok ? 'ok' : 'late') => ({ ok, ageSec: ageMin * 60, reason })
  const r103 = {
    id: 'demo-replica-103', status: 'delta_sync', currentStep: 'replica_idle', active: true, name: 'legacy-oracle-db', sourceConnectionId: 'demo-esxi-001', sourceVmId: 'vm-103', engine: 'vmware',
    targetConnectionId: 'demo-pve-cluster-001', targetNode: 'pve-node-08', targetStorage: 'ceph-vm', targetVmid: 9103, hasCopy: true, diskBytes: 2148 * 1024 ** 3, storages: ['ceph-vm'],
    lastSyncAt: ago(38), lastError: null, lastErrorAt: null, schedule: { kind: 'daily', times: ['02:00', '14:00'], tz: 'Asia/Seoul' }, scheduleText: en ? 'daily at 02:00, 14:00' : '매일 02:00, 14:00',
    nextRunAt: ahead(300), rpo: rpo(38, true), intervalSec: 43200, failover: null,
    // 지금 변경분 복사 중 (진행률·남은 양·속도·남은 시간 예시)
    currentStep: 'delta_7', transfer: { phase: 'delta', pct: 62, doneBytes: 23.4 * 1024 ** 3, totalBytes: 37.8 * 1024 ** 3, remainingBytes: 14.4 * 1024 ** 3, bps: 186 * 1024 ** 2, etaSec: 79 },
    recent: [{ at: ago(38), kind: 'delta', ok: true, bytes: 31.2 * 1024 ** 3, durationSec: 182, bps: Math.round(31.2 * 1024 ** 3 / 182) }],
  }
  const r101 = {
    ...r103, id: 'demo-replica-101', currentStep: 'replica_retry', name: 'legacy-erp-01', sourceVmId: 'vm-101', targetNode: 'pve-node-04', targetStorage: 'local-lvm', storages: ['local-lvm'], targetVmid: 9101, diskBytes: 220 * 1024 ** 3,
    lastSyncAt: ago(312), lastError: en ? 'Lost the connection to ESXi port 902 (NBD) during the copy' : '복사 중 ESXi 902 포트(NBD) 연결이 끊어졌습니다', lastErrorAt: ago(12),
    schedule: { kind: 'every', hours: 4 }, scheduleText: en ? 'every 4 h' : '4시간마다', nextRunAt: ahead(18), rpo: rpo(312, false, 'error'), intervalSec: 14400,
    transfer: null, recent: [{ at: ago(312), kind: 'delta', ok: true, bytes: 4.1 * 1024 ** 3, durationSec: 96, bps: Math.round(4.1 * 1024 ** 3 / 96) }],
  }
  const results = [
    { jobId: 'demo-replica-103', vmName: 'legacy-oracle-db', testId: 'demo-test-1', vmid: 9301, ok: true, bootSec: 74, agent: true, note: null },
    { jobId: 'demo-replica-101', vmName: 'legacy-erp-01', testId: 'demo-test-2', vmid: 9302, ok: true, bootSec: 52, agent: true, note: null },
  ]
  const drills = [
    { id: 'demo-drill-2', groupId: 'demo-group-erp', groupName: en ? 'ERP' : 'ERP 업무계', trigger: 'schedule', state: 'passed', startedAt: ago(60 * 24 * 4 + 40), finishedAt: ago(60 * 24 * 4 + 22), results, createdBy: null, error: null },
    { id: 'demo-drill-1', groupId: 'demo-group-erp', groupName: en ? 'ERP' : 'ERP 업무계', trigger: 'manual', state: 'failed', startedAt: ago(60 * 24 * 35), finishedAt: ago(60 * 24 * 35 - 25), createdBy: 'admin', error: null,
      results: [results[0], { ...results[1], ok: false, bootSec: null, agent: false, note: en ? 'Guest agent did not answer within 10 min' : '10분 안에 게스트 에이전트가 응답하지 않음' }] },
  ]
  const nextDrillAt = (() => { const d = new Date(); d.setMonth(d.getMonth() + 1, 0); while (d.getDay() !== 0) d.setDate(d.getDate() - 1); d.setHours(3, 0, 0, 0); return (d.getTime() > Date.now() ? d : new Date(d.getTime() + 28 * 86_400_000)).toISOString() })()
  const group = {
    id: 'demo-group-erp', tenantId: 'default', name: en ? 'ERP' : 'ERP 업무계',
    members: [{ jobId: 'demo-replica-103', delaySec: 120, identity: null, replica: r103 }, { jobId: 'demo-replica-101', delaySec: 0, identity: { hostname: 'erp-01-dr', nics: [{ index: 0, address: '10.99.0.21', prefix: 24, gateway: '10.99.0.1', dns: ['10.99.0.10'] }] }, replica: r101 }],
    testNetwork: { mode: 'bridge', bridge: 'vmbr9', vlan: 999 }, testKeepHours: 8, copyStorage: null,
    policy: { replicaSchedule: { kind: 'daily', times: ['02:00'], tz: 'Asia/Seoul' }, rpoTargetMin: 1440, mail: 'fail' }, scheduleDiffers: 0, policyText: { replicaSchedule: en ? 'daily at 02:00' : '매일 02:00' },
    drill: { enabled: true, schedule: { kind: 'monthly', week: 'last', day: 0, time: '03:00', tz: 'Asia/Seoul' }, network: { mode: 'bridge', bridge: 'vmbr9', vlan: 999 }, keepMinutes: 0, bootTimeoutMin: 10, useIdentity: true },
    nextDrillAt, createdAt: ago(60 * 24 * 40), updatedAt: ago(60 * 24 * 4), rpoOk: 1, lastSyncAt: r101.lastSyncAt,
    lastDrill: { id: 'demo-drill-2', state: 'passed', at: drills[0].finishedAt }, drillRunning: false,
  }
  const tests = [{
    id: 'demo-test-9', tenantId: 'default', jobId: 'demo-replica-103', groupId: 'demo-group-erp', drillId: null, kind: 'test', vmName: 'legacy-oracle-db-test-1204', connectionId: 'demo-pve-cluster-001',
    node: 'pve-node-08', vmid: 9203, state: 'ready', phase: 'running', progress: null, network: { mode: 'bridge', bridge: 'vmbr9', vlan: 999 }, identity: { hostname: 'oradb-dev' }, macs: ['BC:24:11:5E:20:9A'],
    method: 'rbd', leftovers: [], volumes: ['ceph-vm:vm-9203-disk-0', 'ceph-vm:vm-9203-disk-1'], expiresAt: ahead(60 * 6 + 20), createdAt: ago(100), createdBy: 'admin', error: null,
    lastLog: { at: ago(97), level: 'success', msg: 'Test VM 9203 ready and started. The replica keeps syncing.' },
  }]
  if (url.searchParams.get('sources')) {
    return { data: [
      { id: 'demo-esxi-001', name: 'vcenter-hq', type: 'vmware', ok: true, vms: [
        { mor: 'vm-101', name: 'legacy-erp-01', power: 'poweredOn' }, { mor: 'vm-102', name: 'legacy-web-02', power: 'poweredOn' },
        { mor: 'vm-103', name: 'legacy-oracle-db', power: 'poweredOn' }, { mor: 'vm-104', name: 'groupware-mail', power: 'poweredOn' }, { mor: 'vm-105', name: 'file-server', power: 'poweredOff' },
      ] },
    ] }
  }
  if (url.searchParams.get('options')) {
    return { data: {
      name: 'legacy-oracle-db', isWindows: false, guestOs: 'Oracle Linux 8 (64-bit)', diskBytes: 2148 * 1024 ** 3,
      replicaStorages: [{ id: 'ceph-vm', type: 'rbd', method: 'rbd' }],
      storages: [
        { id: 'ceph-vm', type: 'rbd', shared: true, availBytes: 41 * 1024 ** 4, volumeChain: false },
        { id: 'san-lvm', type: 'lvm', shared: true, availBytes: 18 * 1024 ** 4, volumeChain: true },
        { id: 'local-lvm', type: 'lvmthin', shared: false, availBytes: 1.6 * 1024 ** 4, volumeChain: false },
      ],
      bridges: ['vmbr0', 'vmbr1', 'vmbr9'], nics: [{ index: 0, mac: '00:50:56:A1:3C:07', bridge: 'vmbr0', vlan: 120 }, { index: 1, mac: '00:50:56:A1:3C:08', bridge: 'vmbr1', vlan: null }],
    } }
  }
  if (url.searchParams.get('test')) {
    return { data: { ...tests[0], log: [
      { at: ago(100), level: 'success', msg: 'VM 9203 (legacy-oracle-db-test-1204) created on pve-node-08 with new MAC addresses BC:24:11:5E:20:9A, BC:24:11:5E:20:9B' },
      { at: ago(100), level: 'success', msg: 'ceph-vm:vm-9103-disk-0 → ceph-vm:vm-9203-disk-0 (RBD clone)' },
      { at: ago(100), level: 'success', msg: 'ceph-vm:vm-9103-disk-1 → ceph-vm:vm-9203-disk-1 (RBD clone)' },
      { at: ago(98), level: 'success', msg: 'Guest converted (Oracle Linux 8): VirtIO drivers installed' },
      { at: ago(98), level: 'success', msg: 'Guest identity set for the first boot: host name oradb-dev' },
      { at: ago(97), level: 'success', msg: 'Test VM 9203 ready and started. The replica keeps syncing.' },
    ] } }
  }
  const drillId = url.searchParams.get('drill')
  if (drillId) return { data: { ...(drills.find(d => d.id === drillId) ?? drills[0]), tests: [] } }
  const kpis = { protected: 2, vmware: 2, xcpng: 0, rpoOk: 1, syncing: 0, lastDrill: { id: 'demo-drill-2', state: 'passed', at: drills[0].finishedAt, group: group.name, vms: 2, passed: 2 }, nextDrillAt, testsRunning: 1, nextExpiry: tests[0].expiresAt }
  if (url.searchParams.get('summary')) return { data: { licensed: true, kpis, groups: [{ id: group.id, name: group.name, vms: 2, rpoOk: 1, lastSyncAt: group.lastSyncAt, lastDrill: group.lastDrill, drillRunning: false }] } }
  // 기존 사이트 복구(SRM) 대시보드와 같은 모양 — vCenter → Proxmox 클러스터
  const job = (r: any, status: string) => ({
    id: r.id, name: r.name, vm_ids: [r.targetVmid], vm_names: [r.name], tags: [], source_cluster: 'demo-esxi-001', target_cluster: 'demo-pve-cluster-001', target_pool: r.targetStorage,
    storage_engine: r.targetStorage === 'ceph-vm' ? 'rbd' : 'lvmthin', target_node: r.targetNode, vmid_prefix: 0, status, schedule: r.scheduleText, schedule_spec: null, timezone: 'Asia/Seoul',
    rpo_target: r.intervalSec, last_sync: r.lastSyncAt, next_sync: r.nextRunAt, retry_count: 0, throughput_bps: 0, rate_limit_mbps: 0, bandwidth_windows: [], network_mapping: {},
    progress_percent: 100, error_message: r.lastError ?? undefined, created_at: ago(60 * 24 * 7), updated_at: r.lastSyncAt,
  })
  const dashboard = {
    sites: [
      { cluster_id: 'demo-esxi-001', name: 'vcenter-hq', platform: 'vmware', role: 'primary', status: 'online', node_count: 4, vm_count: 38 },
      { cluster_id: 'demo-pve-cluster-001', name: en ? 'DC1 Production' : 'DC1 운영 클러스터', platform: 'proxmox', role: 'dr', status: 'online', node_count: 8, vm_count: 2 },
    ],
    jobs: [job(r103, 'synced'), job(r101, 'error')], connectivity: 'connected',
    kpis: { protected_vms: 2, unprotected_vms: 36, avg_rpo_seconds: 175 * 60, last_sync: r103.lastSyncAt, replicated_bytes: Math.round((31.2 * 2 + 4.1 * 5) * 1024 ** 3), error_count: 1, total_jobs: 2, rpo_compliance: 50, concurrent_jobs: 0, max_concurrent_jobs: 0 },
    summary: { synced: 1, syncing: 0, pending: 0, error: 1, paused: 0, no_match: 0, partial: 0 },
    activity: [
      { timestamp: ago(12), type: 'error', severity: 'error', message: en ? 'legacy-erp-01: sync failed — Lost the connection to ESXi port 902 (NBD) during the copy' : 'legacy-erp-01: 복제 실패 — 복사 중 ESXi 902 포트(NBD) 연결이 끊어졌습니다' },
      { timestamp: ago(38), type: 'sync', severity: 'success', message: en ? 'legacy-oracle-db: sync done (31.20 GB)' : 'legacy-oracle-db: 복제 완료 (31.20 GB)' },
      { timestamp: ago(100), type: 'job_created', severity: 'info', message: en ? 'Test VM 9203 legacy-oracle-db-test-1204 — ready' : '테스트 VM 9203 legacy-oracle-db-test-1204 — 만듦' },
      { timestamp: drills[0].finishedAt, type: 'plan_tested', severity: 'success', message: en ? 'DR drill passed — ERP (2 of 2)' : 'DR 훈련 통과 — ERP 업무계 (2대 중 2대)' },
    ],
  }
  return { data: { licensed: true, kpis, dashboard, groups: [group], replicas: [{ ...r103, sourceConnectionId: 'demo-esxi-001', sourceVmId: 'vm-103' }, { ...r101, sourceConnectionId: 'demo-esxi-001', sourceVmId: 'vm-101' }], tests, drills } }
}

// VMware → Proxmox 복제 회차별 속도 (GET /api/v1/moavi/replicas/{id}/throughput?window=) — 없으면 현황에 '일부 기록 조회 실패'.
// 회차 시각은 drDemo 의 마지막 복제 · 주기와 같음 (103: 12시간마다, 101: 4시간마다)
function replicaThroughput(id: string, win: string | null) {
  const run = ({ 'demo-replica-103': [38, 12 * 60, 31.2, 182], 'demo-replica-101': [312, 4 * 60, 4.1, 96] } as Record<string, number[]>)[id]
  if (!run) return null
  const [last, every, gib, sec] = run
  const span = ({ '7d': 7, '30d': 30 } as Record<string, number>)[win ?? ''] ?? 1
  const n = Math.floor((span * 24 * 60 - last) / every) + 1
  return Array.from({ length: n }, (_, k) => {
    const i = n - 1 - k
    return {
      timestamp: new Date(Date.now() - (last + i * every) * 60_000).toISOString(),
      bytes_per_sec: Math.round((gib * 1024 ** 3 / sec) * (i ? 0.82 + 0.13 * Math.sin(i * 1.7) : 1)),
    }
  })
}

// 보안 그룹과 규칙 (GET /api/v1/firewall/groups/{connectionId}) — 기존 데모는 이름만 있어 규칙이 0개로 보임.
// 출발지는 데모의 IP 집합(+management · +web-clients)과 별칭(mgmt-net)을 씀
function securityGroups(en: boolean) {
  const t = (ko: string, e: string) => (en ? e : ko)
  const g = (group: string, comment: string, rules: Record<string, unknown>[]) => ({
    group, comment, rules: rules.map((x, pos) => ({ pos, type: 'in', action: 'ACCEPT', proto: 'tcp', enable: 1, ...x })),
  })
  return [
    g('web-servers', t('웹 서버 공통', 'Common to web servers'), [
      { dport: '443', source: '+web-clients', comment: t('프록시에서 오는 HTTPS', 'HTTPS from the proxies') },
      { dport: '80', source: '+web-clients', comment: t('HTTP (HTTPS 로 넘김)', 'HTTP (redirected to HTTPS)') },
      { dport: '22', source: '+management', comment: t('관리자 SSH', 'SSH for operators') },
      { action: 'DROP', dport: '3389', log: 'info', comment: t('원격 데스크톱 막기', 'No RDP') },
    ]),
    g('db-servers', t('데이터베이스 서버 공통', 'Common to database servers'), [
      { dport: '3306', source: '10.20.20.0/24', comment: t('앱 서버에서 MySQL', 'MySQL from the application servers') },
      { dport: '5432', source: '10.20.20.0/24', comment: t('앱 서버에서 PostgreSQL', 'PostgreSQL from the application servers') },
      { dport: '22', source: '+management', comment: t('관리자 SSH', 'SSH for operators') },
    ]),
    g('monitoring', t('모니터링 수집', 'Metrics collection'), [
      { dport: '9100', source: 'mgmt-net', comment: 'node_exporter' },
      { proto: 'udp', dport: '161', source: 'mgmt-net', comment: 'SNMP' },
    ]),
    g('management', t('관리 접속', 'Operator access'), [
      { dport: '22', source: '+management', comment: 'SSH' },
      { proto: 'icmp', source: 'mgmt-net', comment: 'Ping' },
    ]),
    g('dmz', t('외부 공개 구역', 'Public facing zone'), [
      { dport: '443', comment: t('외부 HTTPS', 'Public HTTPS') },
      { type: 'out', action: 'DROP', dest: 'mgmt-net', proto: undefined, log: 'info', comment: t('관리망으로 나가는 통신 막기', 'No traffic to the management network') },
    ]),
  ]
}

// 사용자 초대 · 비밀번호 재설정 링크: 데모는 메일을 보내지 않고 보낸 것처럼 답함. 링크 화면은 /invite/demo · /reset-password/reset-demo 로 볼 수 있음
function emailLinkDemo(req: Request, path: string, method: string): Response | Promise<Response> | null {
  const until = () => new Date(Date.now() + 72 * 3_600_000).toISOString()
  if (method === 'GET' && path === '/api/v1/moavi/users/mail-ready') return json({ ready: true })
  if (method === 'POST' && path === '/api/v1/moavi/users/invite') {
    return req.json().catch(() => ({})).then((b: any) => {
      const raw: string[] = Array.isArray(b?.emails) ? b.emails.map(String) : String(b?.emails ?? '').split(/[,;\r\n]+/)
      const emails = [...new Set(raw.map(x => x.trim().toLowerCase()).filter(Boolean))].slice(0, 20)
      const data = emails.map(email => ({ email, status: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? 'sent' : 'invalid' }))
      return json({ data, meta: { sent: data.filter(r => r.status === 'sent').length, total: data.length } })
    })
  }
  if (method === 'POST' && /^\/api\/v1\/moavi\/users\/[^/]+\/email-link$/.test(path)) return json({ sent: true, expiresAt: until() })
  if (path === '/api/v1/moavi/auth/email-link') {
    // 링크 화면은 리퍼러를 보내지 않으므로 링크 값으로 구분: reset 으로 시작하면 재설정, 그 밖은 초대
    const kindOf = (token: unknown) => (String(token ?? '').startsWith('reset') ? 'reset' : 'invite')
    if (method === 'GET') return json({ ok: true, kind: kindOf(new URL(req.url).searchParams.get('token')), email: 'new.user@demo.moavi.local', expiresAt: until() })
    if (method === 'POST') return req.json().catch(() => ({})).then((b: any) => json({ ok: true, kind: kindOf(b?.token) }))
  }
  return null
}

export function moaviDemoResponse(req: Request, path: string, method: string): Response | Promise<Response> | null {
  const edition = editionResponse(req, path, method)
  if (edition) return edition
  // 관리 작업 본인 확인: 데모는 비밀번호를 확인하지 않고 확인표를 줌 (없으면 창이 계속 '비밀번호가 맞지 않습니다'). 뒤의 저장은 데모 안내로 막힘
  if (method === 'POST' && path === '/api/v1/moavi/auth/reauth') return json({ ticket: 'demo', expiresIn: 60 })
  if (method === 'GET' && path === '/api/v1/moavi/auth/reauth') return json({ ask: 'password' })
  const mail = emailLinkDemo(req, path, method)
  if (mail) return mail
  if (method === 'GET' && /^\/api\/v1\/firewall\/groups\/[^/]+$/.test(path)) return json(securityGroups(isEn(req)))
  const throughput = method === 'GET' ? /^\/api\/v1\/moavi\/replicas\/([^/]+)\/throughput$/.exec(path) : null
  if (throughput) {
    const runs = replicaThroughput(decodeURIComponent(throughput[1]), new URL(req.url).searchParams.get('window'))
    return runs ? json(runs) : json({ error: 'Replica not found' }, 404)
  }
  if (method === 'POST' && path === '/api/v1/resources/analyze') return resourcesAnalyze(req)
  if (method === 'GET' && path === '/api/v1/resources/overview') return resourcesOverview(req)
  if (path === '/api/v1/moavi/rightsizing') {
    return rightsizingDemo(req, method, isEn(req), RESOURCE_CONNS.map(id => ({ id, name: clusterName(id) })), connVms)
  }
  if (method === 'GET' && path === '/api/v1/resources/report') return resourceReport(req, resourceReportData(isEn(req), scopeOf(req)), isEn(req))
  if (method === 'GET' && path === '/api/v1/resources/forecast-insights') return forecastInsights(req)
  if (method === 'GET' && path === '/api/v1/resources/optimization-plan') return optimizationPlan(req)
  if (method === 'GET' && /^\/api\/v1\/pbs\/[^/]+\/backups\/trends$/.test(path)) return json(pbsTrends(new URL(req.url)))
  const vnetMatch = method === 'GET' ? /^\/api\/v1\/vdcs\/([^/]+)\/vnets\/([^/]+)(\/ipam)?$/.exec(path) : null
  if (vnetMatch) {
    const vdcId = decodeURIComponent(vnetMatch[1])
    const v = vdcVnet(vdcId, decodeURIComponent(vnetMatch[2]))
    if (!v) return json({ error: isEn(req) ? 'Virtual network not found' : '가상 네트워크를 찾을 수 없습니다' }, 404)
    return json({ data: vnetMatch[3] ? vnetIpam(vdcId, v) : v })
  }
  if (method === 'GET' && path === '/api/v1/settings/map') { const m = mapSettings(); if (m) return json(m) }
  const runsMatch = method === 'GET' ? /^\/api\/v1\/connections\/([^/]+)\/backup-jobs\/runs$/.exec(path) : null
  if (runsMatch) return json(backupRuns(decodeURIComponent(runsMatch[1])))
  const runDetailMatch = method === 'GET' ? /^\/api\/v1\/connections\/[^/]+\/backup-jobs\/runs\/([^/]+)\/([^/]+)$/.exec(path) : null
  if (runDetailMatch) return json(backupRunDetail(decodeURIComponent(runDetailMatch[1]), decodeURIComponent(runDetailMatch[2])))
  if (method === 'GET' && /^\/api\/v1\/connections\/[^/]+\/backup-jobs$/.test(path)) return json(backupJobsList(path))
  if (method === 'GET' && path === '/api/v1/pbs/demo-pbs-001/backups' && new URL(req.url).searchParams.get('slim') === '1') return json(pbsAllPoints())
  const pbsStoresMatch = method === 'GET' ? /^\/api\/v1\/pbs\/([^/]+)\/datastores$/.exec(path) : null
  if (pbsStoresMatch) return json(pbsDatastores(decodeURIComponent(pbsStoresMatch[1])))
  const pbsJobsMatch = method === 'GET' ? /^\/api\/v1\/pbs\/([^/]+)\/jobs$/.exec(path) : null
  if (pbsJobsMatch) return json(pbsJobs(decodeURIComponent(pbsJobsMatch[1]), isEn(req)))
  // 대시보드의 테이프 그림: 드라이브가 쓰는 중인 모습
  if (method === 'GET' && path === '/api/v1/pbs/demo-pbs-001/tape/drives') {
    return json({ data: [{ name: 'lto8-drive0', path: '/dev/tape/by-id/scsi-35000e111c4a2b3f0-sg', changer: 'autoloader0', 'changer-drivenum': 0, vendor: 'IBM', model: 'ULT3580-HH8', activity: 'writing' }] })
  }
  if (method === 'POST' && /^\/api\/v1\/orchestrator\/drs\/recommendations\/[^/]+\/reject$/.test(path)) return json({ success: true })
  // 이벤트 화면이 30초마다 이벤트를 알림 분석용으로 보냄 / 인벤토리가 작업 뒤 새로 고침을 요청 → 조용히 성공
  if (method === 'POST' && (path === '/api/v1/orchestrator/alerts/events' || path === '/api/v1/inventory/poll')) return json({ success: true })
  if (method === 'POST' && path === '/api/v1/moavi/hv/alarms') return json({ ok: true, count: 0 }) // 하이퍼바이저 경보 확인·삭제 (데모는 기록 안 함)
  if (method === 'POST' && /^\/api\/v1\/connections\/[^/]+\/nodes\/trends$/.test(path)) return nodeTrends(req)
  // 홈 대시보드: 원래 데모 배치 대신 MOAVI 기본 배치(관제 순서 — VM 상태 현황·하드웨어 상태·경보 …), 실제 설치의 처음 화면과 같음
  if (method === 'GET' && path === '/api/v1/dashboard/layout' && !new URL(req.url).searchParams.get('list'))
    return json({ data: { id: 'demo-layout', name: 'Default', isActive: true, widgets: DEMO_LAYOUT } })
  // 알림 화면의 '사건'(인시던트) — 데모에는 아직 열린 사건 없음 (기본 응답 { data: [] } 이면 목록이 멈췄음)
  if (method === 'GET' && path === '/api/v1/incidents') return json({ incidents: [], total: 0 })
  if (method === 'GET' && path === '/api/v1/incidents/by-alerts') return json({ incidents: {} })
  if (method === 'GET' && path === '/api/v1/orchestrator/sflow') {
    const sf = sflowDemo(new URL(req.url))
    if (sf) return json(sf)
  }
  if (method === 'POST' && path === '/api/v1/vms/networks') return guestNetworks(req) // 네트워크 구성 > 네트워크 탭 (읽기)
  if (!path.startsWith('/api/v1/moavi/')) return null
  const kube = kubeDemoResponse(req, path, method)
  if (kube) return kube
  const v12 = moavi12DemoResponse(req, path, method)
  if (v12) return v12
  // VMware VM 스냅샷 목록 (데모 — 만들기·지우기 같은 작업은 아래에서 막힘)
  if (method === 'GET' && /^\/api\/v1\/moavi\/hv\/demo-[a-z0-9-]+\/vms\/[^/]+$/.test(path)) {
    const ago = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
    return json({ data: { snapshots: path.endsWith('demo-esxi-001/vms/vm-103') ? [
      { mor: 'snapshot-31', name: 'before-patch-2026-11', description: 'Oracle 19.21 패치 전', created: ago(24 * 18), current: false, depth: 0 },
      { mor: 'snapshot-32', name: 'after-patch', description: '', created: ago(24 * 17), current: true, depth: 1 },
    ] : [] } })
  }
  const en = isEn(req)
  const url = new URL(req.url)

  const hvOne = method === 'GET' ? /^\/api\/v1\/moavi\/hv\/([^/]+)$/.exec(path) : null
  if (hvOne) {
    const c = hvDemoConns(vmwareDemo()).find(x => x.id === decodeURIComponent(hvOne[1]))
    if (c) return json({ data: { id: c.id, name: c.name, type: c.type, ...c.monitor } })
  }
  if (path === '/api/v1/moavi/reports' && method === 'POST') return reports(req)
  if (path === '/api/v1/moavi/ai/chat' && method === 'POST') return aiChat(req, en)
  if (method === 'POST' && (path === '/api/v1/moavi/storage/shared' || path === '/api/v1/moavi/storage/san')) return sharedStoragePost(req, en)
  if (method !== 'GET') return DENIED(en)

  switch (path) {
    case '/api/v1/moavi/replicas': {
      // Proxmox 로 복제 — legacy-oracle-db 는 4시간마다 보호 중, 나머지는 아직 없음
      const vmId = url.searchParams.get('vmId')
      const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
      const rep = {
        id: 'demo-replica-103', status: 'delta_sync', currentStep: 'replica_idle', error: null, progress: 90, sourceConnectionId: 'demo-esxi-001', sourceVmId: 'vm-103', sourceVmName: 'legacy-oracle-db',
        targetConnectionId: 'demo-pve-cluster-001', targetNode: 'pve-node-08', targetStorage: 'ceph-vm', targetVmid: 9103, syncIntervalSec: 3600, startedAt: ago(60 * 24 * 7), completedAt: null,
        firstCopyAt: ago(60 * 24 * 7 - 190), lastSyncAt: ago(38), lastSyncBytes: 13_314_398_208, passes: 42, lastError: null, lastErrorAt: null, hasCopy: true, diskBytes: 2148 * 1024 ** 3,
        failover: null, running: true, retryScheduled: false,
        schedule: { kind: 'daily', times: ['02:00', '14:00'], tz: 'Asia/Seoul' },
        nextRunAt: (() => { const t = new Date(); const kst = new Date(t.getTime() + 9 * 3_600_000); const h = kst.getUTCHours(); const next = new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate(), h < 2 ? 2 : h < 14 ? 14 : 26, 0) - 9 * 3_600_000); return next.toISOString() })(),
      }
      // legacy-erp-01 — 4시간마다, 마지막 패스가 실패해 다시 시도 대기 (예비본은 마지막 성공 그대로)
      const rep2 = {
        ...rep, id: 'demo-replica-101', currentStep: 'replica_retry', sourceVmId: 'vm-101', sourceVmName: 'legacy-erp-01', targetNode: 'pve-node-04', targetVmid: 9101,
        startedAt: ago(60 * 24 * 3), firstCopyAt: ago(60 * 24 * 3 - 25), lastSyncAt: ago(60 * 5 + 12), lastSyncBytes: 2_254_857_830, passes: 17, diskBytes: 220 * 1024 ** 3,
        lastError: en ? 'Lost the connection to ESXi port 902 (NBD) during the copy' : '복사 중 ESXi 902 포트(NBD) 연결이 끊어졌습니다', lastErrorAt: ago(12), retryScheduled: true,
        schedule: { kind: 'every', hours: 4 }, nextRunAt: new Date(Date.now() + 18 * 60_000).toISOString(),
      }
      if (vmId) return json({ data: vmId === 'vm-103' ? rep : vmId === 'vm-101' ? rep2 : null })
      return json({ data: [rep, rep2] })
    }
    case '/api/v1/moavi/dr': return json(drDemo(url, en))
    case '/api/v1/moavi/net-anomaly': {
      // 이상 트래픽 알림 — 기본 기준 · 알림 켜짐, 바깥에서 RDP · 처음 보는 주소로 대량 전송
      const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
      const adv = (ko: any, en: any) => ({ ko, en })
      return json({ data: {
        licensed: true,
        settings: { thresholds: { exfilMB: 100, exfilRatio: 5, spikeDangerMB: 50, spikeDangerRatio: 10, spikeWarnMB: 10, spikeWarnRatio: 3, dropBaseMB: 50, dropRatio: 0.2, scanTargets: 10, scanPorts: 20 }, alerts: { enabled: true, windowS: 3600, minLevel: 'warn', mail: true } },
        alerts: [
          { id: 'demo-pve-cluster-001:exfil:105:203.0.113.77', connectionId: 'demo-pve-cluster-001', anomalyId: 'exfil:105:203.0.113.77', kind: 'exfil', level: 'danger', vmid: 105, who: 'file-server',
            messageKo: '유출 의심: file-server → 바깥 203.0.113.77 2.4 GB', messageEn: 'Possible exfiltration: file-server → outside 203.0.113.77 2.4 GB',
            advice: adv({ verdict: 'block', title: '차단 권함' }, { verdict: 'block', title: 'Block recommended' }), status: 'active', firstSeen: ago(14), lastSeen: ago(4), resolvedAt: null, ackedBy: null, ackedAt: null },
          { id: 'demo-pve-cluster-001:risky:112:3389', connectionId: 'demo-pve-cluster-001', anomalyId: 'risky:112:3389', kind: 'risky', level: 'warn', vmid: 112, who: 'jump-host',
            messageKo: '주의 포트: 바깥 9곳 → jump-host RDP', messageEn: 'Risky port: 9 outside sources → jump-host RDP',
            advice: adv({ verdict: 'restrict', title: '출처 제한 권함' }, { verdict: 'restrict', title: 'Restrict the source' }), status: 'active', firstSeen: ago(95), lastSeen: ago(4), resolvedAt: null, ackedBy: null, ackedAt: null },
        ],
      } })
    }
    case '/api/v1/moavi/ha': {
      // 관리 서버 이중화 — 주 moavi-01 · 대기 moavi-02, 가상 IP 10.10.10.150, 지난주 장애 전환 한 번
      const ago = (m: number) => new Date(Date.now() - m * 60_000).toISOString()
      return json({
        data: {
          configured: true, licensed: true,
          primary: { node: 'moavi-01', vip: '10.10.10.150', vipHeld: true, keepalived: 'MASTER', witness: '10.10.10.1', witnessOk: true, peer: '10.10.10.152', peerOk: true, localIp: '10.10.10.151', version: '1.1.0', updatedAt: ago(0.1) },
          standby: [{ client: '10.10.10.152', state: 'streaming', syncState: 'async', replayLagSec: 0.2, lagBytes: 4096, since: ago(60 * 24 * 6) }],
          events: [
            { id: 6, at: ago(60 * 24 * 6), node: 'moavi-01', kind: 'master', message: en ? 'moavi-01 holds the virtual IP 10.10.10.150' : 'moavi-01 이(가) 가상 IP 10.10.10.150 을 가짐' },
            { id: 5, at: ago(60 * 24 * 6 + 3), node: 'moavi-01', kind: 'switchover', message: en ? 'Switchover started — moavi-02 steps down and moavi-01 becomes the primary' : '수동 전환 시작 — moavi-02 을(를) 내리고 대기 서버 10.10.10.151 가 주 서버가 됨' },
            { id: 4, at: ago(60 * 24 * 8), node: 'moavi-02', kind: 'failover', message: en ? 'moavi-02 (10.10.10.152) became the primary — database promoted, MOAVI started, took the virtual IP' : 'moavi-02 (10.10.10.152) 이(가) 주 서버가 됨 — DB 승격, MOAVI 시작, 가상 IP 10.10.10.150 가져옴' },
            { id: 1, at: ago(60 * 24 * 30), node: 'moavi-01', kind: 'setup', message: en ? 'High availability set up — primary moavi-01 (10.10.10.151), virtual IP 10.10.10.150, standby 10.10.10.152, witness 10.10.10.1' : '이중화 구성 시작 — 주 서버 moavi-01 (10.10.10.151), 가상 IP 10.10.10.150, 대기 서버 10.10.10.152, 증인 10.10.10.1' },
          ],
          requests: [],
        },
      })
    }
    case '/api/v1/moavi/hv': { const k = url.searchParams.get('type'); return json({ data: hvDemoConns(vmwareDemo()).filter(c => !k || c.type === k) }) }
    case '/api/v1/moavi/ipmac': return json({ data: hvDemoAddresses(vmwareDemo()) })
    case '/api/v1/moavi/hardware': return json(hardwareList(en))
    case '/api/v1/moavi/hardware/alerts': return json(hardwareAlerts(en))
    case '/api/v1/moavi/vm-health': return json(vmHealth(url, en))
    case '/api/v1/moavi/hardware/node': return json(hardwareNode(url, en))
    case '/api/v1/moavi/hardware/monitor': return json(hardwareMonitor(en))
    case '/api/v1/moavi/ups': return json(upsStatus(en))
    case '/api/v1/moavi/ups/devices': return json({ devices: DEMO_UPS.map(u => ({ id: u.id, name: u.name, host: u.host, port: 161, location: en ? u.location.en : u.location.ko, hasCommunity: true })) })
    case '/api/v1/moavi/disks': {
      // 인벤토리 노드 요약은 ?connId=&node= 로 노드 하나
      const all = diskStatus(en)
      const node = url.searchParams.get('node')
      return json(node ? { ...all, nodes: all.nodes.filter((n: any) => n.node === node) } : all)
    }
    case '/api/v1/moavi/hardware/servers':
      return json({ servers: hwServers(Date.now()).map(s => ({ id: s.id, name: s.name, host: s.host, username: 'monitor', insecureTLS: true, connId: s.connId, node: s.node, hasPassword: true })) })
    case '/api/v1/moavi/gpu': return json(gpuList())
    case '/api/v1/moavi/gpu/host': return json({ ssh: false })
    case '/api/v1/moavi/gpu/manage': return DENIED(en)
    case '/api/v1/moavi/ai/chat':
      return json({ data: { enabled: true, provider: 'openai', model: en ? 'MOAVI demo (simulated)' : 'MOAVI 데모 (가상 응답)', floatingButton: true } })
    case '/api/v1/moavi/ai/checks': return json(aiChecks(en))
    case '/api/v1/moavi/ai/mcp-servers':
      return json({ servers: [{ id: 'demo-mcp-pure', name: 'Pure Storage FlashArray', url: 'http://fusion-mcp:8080/mcp', headerName: 'Authorization', enabled: true, adminOnly: false, allowedTools: [], description: en ? 'Pure Storage (demo)' : 'Pure Storage (데모)', hasToken: true }] })
    case '/api/v1/moavi/pure':
      return json({ arrays: [{ id: 'demo-fa-01', type: 'FA', host: '10.10.30.11', name: 'FlashArray-01', hasToken: true }, { id: 'demo-fa-02', type: 'FA', host: '10.10.30.12', name: 'FlashArray-02', hasToken: true }], insecure: true, applied: { at: Date.now() - 5 * DAY, ok: true }, available: true })
    case '/api/v1/moavi/storage/san': return json(sanStatus())
    case '/api/v1/moavi/storage/shared':
      return json({ nodes: demoNodes().map((n: any) => ({ node: n.node, online: n.status !== 'offline' })), storages: [{ storage: 'san-lvm01', type: 'lvm', shared: true }], pve: '9.0.10' })
    case '/api/v1/moavi/menu-visibility': return json({ hidden: [] })
    case '/api/v1/moavi/session-policy': return json({ data: { timeoutMinutes: 0 } })
    case '/api/v1/moavi/releases': return json([])
  }
  return null
}
