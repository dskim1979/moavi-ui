'use client'

// MOAVI 이상 트래픽 — 트래픽 탭 맨 앞
//  위: 탐지 카드 (유출 의심 · 스캔 의심 · 주의 포트 · 새 연결) / 가운데: VM 별 나간(들어온) 양 — 지금 · 평소 · 배수 · 24시간 추이와 평소 범위 · 주로 어디로
//  줄을 누르면 아래에 그 VM 의 7일 겹친 그래프와 보낸 곳 (지금 / 7일, 새 주소)
//  데이터: 엔진 sFlow 기록(지금 기간 · 7일) + Proxmox RRD(VM 네트워크, 일주일) — 엔진 수정 없음. 계산은 anomalyModel
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState } from 'react'

import { useLocale, useTimeZone, useTranslations } from 'next-intl'
import useSWR from 'swr'

import { Alert, Box, Button, ButtonBase, CircularProgress, Dialog, DialogActions, DialogContent, Skeleton, ToggleButton, ToggleButtonGroup, Typography, alpha, useTheme } from '@mui/material'

import { addVMRule } from '@/lib/api/firewall'
import { useRBAC } from '@/contexts/RBACContext'
import { AnomalyAdviceList, AnomalyCriteriaDialog, useAnomalyText, type NetSettings } from './AnomalyInsights'
import { AckedList, AnomalyAckDialog, ackRowsOf } from './AnomalyAck'
import { MoaviDialogHead } from '../../MoaviDialogParts'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import {
  WEEK_S, dayBand, destinationsOf, detectAnomalies, rrdSeries, serviceNameOf, splitDays, vmRows,
  type Anomaly, type AnomalyKind, type Direction, type Pair, type Talker, type VmRow,
  DEFAULT_RULES, DEFAULT_THRESHOLDS, type Rules, type Thresholds,
} from './anomalyModel'

const RED = '#ca3342'
const AMBER = '#aa5605'
const RANGES = { '1h': 3600, '6h': 6 * 3600, '24h': 86_400 } as const
type Range = keyof typeof RANGES
const TALKERS = 100
const PAIRS = 1000
const ROWS = 12
const SPARK_ROWS = 10

const TEXT = {
  ko: {
    range: { '1h': '최근 1시간', '6h': '6시간', '24h': '24시간' } as Record<Range, string>,
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', new: '새 연결', spike: '급증', drop: '급감' } as Record<AnomalyKind, string>,
    none: '없음', kindOff: '탐지 꺼짐 (정책)',
    exfil: (a: Anomaly) => `${a.who} → ${a.target} ${size(a.bytes ?? 0)}`,
    scan: (a: Anomaly) => `${a.who} · 대상 ${a.count}곳${a.service ? ` · ${a.service}` : ''}`,
    risky: (a: Anomaly) => `외부 → ${a.who} ${a.service}`,
    newLink: (a: Anomaly) => `7일 동안 없던 쌍 ${a.count}개`,
    title: (dir: Direction) => (dir === 'out' ? 'VM별 나가는 트래픽' : dir === 'in' ? 'VM별 들어오는 트래픽' : 'VM별 트래픽'),
    baseNote: '평소 = 지난 7일 같은 길이 기간 평균 · 추이와 범위는 Proxmox 기록',
    sortChange: '변화 큰 순', sortVolume: '양 많은 순', dir: { out: '나감', in: '들어옴', both: '둘 다' } as Record<Direction, string>,
    col: { vm: 'VM', now: '지금', base: '평소', change: '변화', trend: '지난 24시간 · 회색 띠 = 평소 범위', where: '주로 어디로' },
    same: '평소와 같음', dropped: '갑자기 줄어듦', newDest: '새', noData: 'sFlow 기록이 아직 없습니다 — 노드에서 sFlow 수집이 켜져 있어야 합니다',
    days: (n: string) => `${n} — 지난 7일 하루씩 겹쳐 보기 (회색 지난 날, 진한 선 오늘)`, sent: '보낸 곳 · 지금 / 7일',
    hour: '시', block: '방화벽에서 막기',
    thisVm: '이 VM 의 이상', ackBtn: '정상으로 표시', ackDone: (by: string, until: string) => `정상으로 표시됨 · ${by || '누군가'} · ${until}까지`, undo: '되돌리기', acked: (n: number) => `정상으로 표시함 ${n}`,
    blockBtn: '막기', blockTitle: '방화벽 규칙 추가', blockSub: '이 VM 의 방화벽에 막기 규칙을 맨 위에 넣습니다',
    ruleVm: 'VM', ruleDir: '방향', ruleOut: '나가기', ruleIn: '들어오기', ruleFrom: '출발', ruleTo: '목적지', rulePort: '서비스', ruleAction: '동작', ruleDrop: '막음 (DROP)',
    blockNote: '이 VM 의 방화벽이 켜져 있어야 실제로 막힙니다. 방화벽 › 규칙에서 언제든 지울 수 있습니다.', cancel: '취소', addRule: '규칙 추가', blocked: '막기 규칙을 넣었습니다', blockFail: '규칙을 넣지 못했습니다',
    blockNoGuest: '이 VM 을 Proxmox 에서 찾지 못해 규칙을 넣지 못했습니다',
    ackFail: (why: string) => `정상으로 표시하지 못했습니다${why ? ` (${why})` : ''}`, unackFail: (why: string) => `되돌리지 못했습니다${why ? ` (${why})` : ''}`,
    noBase: '지난 7일 상위 기록에 없어 평소 양을 모릅니다 — 급증·급감 판정에서 뺍니다',
    kindText: (a: Anomaly) => a.kind === 'exfil' ? `외부 ${a.target} 로 ${size(a.bytes ?? 0)}` : a.kind === 'scan' ? `대상 ${a.count}곳에 접속 시도` : a.kind === 'risky' ? `바깥에서 ${a.service} 로 접속 (${a.count}곳)` : a.kind === 'spike' ? `평소보다 많이 보냄 ${size(a.bytes ?? 0)}` : a.kind === 'drop' ? '평소보다 갑자기 줄어듦' : `${a.who} → ${a.target ?? ''} ${a.service ?? ''}${(a.count ?? 0) > 1 ? ` 외 ${(a.count ?? 0) - 1}개` : ''}`, onMap: '흐름 지도에서 보기', loading: '평소와 비교하는 중…', noRrd: 'Proxmox 기록을 읽지 못했습니다',
  },
  en: {
    range: { '1h': 'Last hour', '6h': '6 hours', '24h': '24 hours' } as Record<Range, string>,
    kinds: { exfil: 'Possible exfiltration', scan: 'Possible scan', risky: 'Risky port', new: 'New links', spike: 'Spike', drop: 'Drop' } as Record<AnomalyKind, string>,
    none: 'none', kindOff: 'detection off (policy)',
    exfil: (a: Anomaly) => `${a.who} → ${a.target} ${size(a.bytes ?? 0)}`,
    scan: (a: Anomaly) => `${a.who} · ${a.count} targets${a.service ? ` · ${a.service}` : ''}`,
    risky: (a: Anomaly) => `outside → ${a.who} ${a.service}`,
    newLink: (a: Anomaly) => `${a.count} pairs unseen for 7 days`,
    title: (dir: Direction) => (dir === 'out' ? 'Outbound traffic per VM' : dir === 'in' ? 'Inbound traffic per VM' : 'Traffic per VM'),
    baseNote: 'usual = average of same-length windows over the last 7 days · trend and range from Proxmox',
    sortChange: 'Biggest change', sortVolume: 'Most traffic', dir: { out: 'Out', in: 'In', both: 'Both' } as Record<Direction, string>,
    col: { vm: 'VM', now: 'Now', base: 'Usual', change: 'Change', trend: 'Last 24 h · grey band = usual range', where: 'Mostly to' },
    same: 'as usual', dropped: 'dropped suddenly', newDest: 'new', noData: 'No sFlow history yet — sFlow must be collected on the nodes',
    days: (n: string) => `${n} — the last 7 days, one line per day (grey past days, bold today)`, sent: 'Sent to · now / 7 days',
    hour: 'h', block: 'Block in the firewall',
    thisVm: 'Anomalies of this VM', ackBtn: 'Mark as normal', ackDone: (by: string, until: string) => `marked normal · ${by || 'someone'} · until ${until}`, undo: 'Undo', acked: (n: number) => `${n} marked normal`,
    blockBtn: 'Block', blockTitle: 'Add a firewall rule', blockSub: 'Puts a block rule at the top of this VM firewall',
    ruleVm: 'VM', ruleDir: 'Direction', ruleOut: 'Out', ruleIn: 'In', ruleFrom: 'From', ruleTo: 'To', rulePort: 'Service', ruleAction: 'Action', ruleDrop: 'Block (DROP)',
    blockNote: 'The firewall of this VM must be on for the rule to take effect. Remove it anytime under Firewall › Rules.', cancel: 'Cancel', addRule: 'Add rule', blocked: 'Block rule added', blockFail: 'Could not add the rule',
    blockNoGuest: 'This VM was not found in Proxmox: the rule was not added',
    ackFail: (why: string) => `Could not mark as normal${why ? ` (${why})` : ''}`, unackFail: (why: string) => `Could not undo${why ? ` (${why})` : ''}`,
    noBase: 'Not in the 7-day top list, so its usual amount is unknown — left out of spike and drop detection',
    kindText: (a: Anomaly) => a.kind === 'exfil' ? `${size(a.bytes ?? 0)} to outside ${a.target}` : a.kind === 'scan' ? `tried ${a.count} targets` : a.kind === 'risky' ? `reached from outside on ${a.service} (${a.count} sources)` : a.kind === 'spike' ? `sent much more than usual ${size(a.bytes ?? 0)}` : a.kind === 'drop' ? 'dropped suddenly' : `${a.who} → ${a.target ?? ''} ${a.service ?? ''}${(a.count ?? 0) > 1 ? ` +${(a.count ?? 0) - 1} more` : ''}`, onMap: 'Show on the flow map', loading: 'Comparing with the usual…', noRrd: 'Could not read the Proxmox history',
  },
}

function size(b: number) {
  const u = ['B', 'KiB', 'MiB', 'GiB', 'TiB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

export const serviceName = serviceNameOf

const json = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}
/** 실패한 응답의 이유 — 서버가 준 글, 없으면 상태 번호 */
async function failReason(r: Response): Promise<string> {
  const j = await r.json().catch(() => null)
  return String(j?.error || j?.message || r.status)
}
/** 그 종류(qemu/lxc)로는 VM 이 없다는 실패인가 */
const isNotFound = (why: string) => /\b404\b|not found|does not exist|no such|찾을 수 없/i.test(why)

const sflow = (endpoint: string, params: Record<string, string>) => `/api/v1/orchestrator/sflow?${new URLSearchParams({ endpoint, ...params })}`

/** VM 한 대의 Proxmox 네트워크 기록 (일주일) — qemu 로 없으면 lxc */
async function vmWeek(conn: string, node: string, vmid: number) {
  for (const kind of ['qemu', 'lxc']) {
    try {
      const d = await json(`/api/v1/connections/${encodeURIComponent(conn)}/rrd?path=${encodeURIComponent(`/nodes/${node}/${kind}/${vmid}`)}&timeframe=week`)
      if (Array.isArray(d?.data) && d.data.some((p: any) => p.netout != null || p.netin != null)) return d.data
    } catch { /* 다음 종류 */ }
  }
  return []
}

const asList = <T,>(d: unknown): T[] => (Array.isArray(d) ? (d as T[]) : [])

export type AckRow = { id: string; acked_by: string; acked_at: string; expires_at: string; note?: string }

/** 이상 한 건을 막는 방화벽 규칙 (VM 의 방화벽) — 유출 의심: 그 VM 에서 그 주소로 나가기 막음 / 주의 포트: 바깥 주소에서 그 VM 포트로 들어오기 막음 */
export function blockRuleOf(a: Anomaly): { vmid: number; type: 'in' | 'out'; source?: string; dest?: string; proto: string; dport: string } | null {
  if (!a.vmid || !a.pairKeys.length) return null
  const parts = a.pairKeys.map(k => k.split('|'))
  const [, , proto, port] = parts[0]
  if (a.kind === 'exfil' && a.target) return { vmid: a.vmid, type: 'out', dest: a.target, proto: proto || 'tcp', dport: port }
  if (a.kind === 'risky') return { vmid: a.vmid, type: 'in', source: [...new Set(parts.map(p => p[0]))].slice(0, 20).join(','), proto: proto || 'tcp', dport: port }
  return null
}

export async function applyAnomalyBlock(rule: NonNullable<ReturnType<typeof blockRuleOf>>, where: { conn: string; node: string }, kindName: AnomalyKind) {
  const body = { type: rule.type, action: 'DROP', enable: 1, proto: rule.proto, dport: rule.dport || undefined, ...(rule.dest ? { dest: rule.dest } : {}), ...(rule.source ? { source: rule.source } : {}), comment: `MOAVI 이상 트래픽 (${kindName})` }
  let ok = false
  let why = ''
  // qemu 로 넣어 보고, 그 VM 이 qemu 가 아닐 때(찾을 수 없음)만 lxc 로 — 다른 실패는 그 이유를 그대로 보여 줌
  for (const kind of ['qemu', 'lxc']) {
    try { await addVMRule(where.conn, where.node, kind, rule.vmid, body); ok = true; break } catch (e: any) {
      why = String(e?.message || '')
      if (!isNotFound(why)) break
    }
  }
  return { ok, why }
}

export function useAnomalySettings(enabled = true) {
  return useSWR<any>(enabled ? '/api/v1/moavi/net-anomaly' : null, json, { refreshInterval: 60_000, revalidateOnFocus: false })
}

/** 이상 트래픽 데이터 — 흐름 지도(이상 경로 강조)도 같은 훅을 씀 */
export function useAnomalies(connectionId: string | undefined, windowS: number, enabled = true) {
  const range = useTranslations('networkRange')
  const conn = connectionId ? { connection_id: connectionId } : {}
  const opts = { refreshInterval: 60_000, revalidateOnFocus: false }
  const key = (endpoint: string, n: string, w: number) => (enabled ? sflow(endpoint, { n, window: String(w), ...conn }) : null)
  const tNow = useSWR<unknown>(key('top-talkers', String(TALKERS), windowS), json, opts)
  const tWeek = useSWR<unknown>(key('top-talkers', String(TALKERS), WEEK_S), json, opts)
  const pNow = useSWR<unknown>(key('ip-pairs', String(PAIRS), windowS), json, opts)
  const pWeek = useSWR<unknown>(key('ip-pairs', String(PAIRS), WEEK_S), json, opts)
  // 팀이 "정상으로 표시"한 것 (엔진에 저장, 기간이 지나면 다시 알림)
  const acks = useSWR<unknown>(enabled ? `/api/v1/moavi/sflow-acks?${new URLSearchParams({ connection_id: connectionId || '' })}` : null, json, opts)
  // MOAVI: 탐지 기준 — 서버 알림과 같은 값 (설정이 없거나 읽지 못하면 기본값)
  const settings = useAnomalySettings(enabled)
  const thresholds: Thresholds = settings.data?.data?.settings?.thresholds ?? DEFAULT_THRESHOLDS
  const rules: Rules = settings.data?.data?.settings?.rules ?? DEFAULT_RULES
  const data = useMemo(() => {
    if (!tNow.data || !tWeek.data || !pNow.data || !pWeek.data) return null
    const talkersNow = asList<Talker>(tNow.data), talkersWeek = asList<Talker>(tWeek.data)
    const pairsNow = asList<Pair>(pNow.data), pairsWeek = asList<Pair>(pWeek.data)
    const ackList = asList<AckRow>(acks.data)
    const acked = new Map(ackList.map(a => [a.id, a]))
    const found = detectAnomalies({ talkersNow, talkersWeek, pairsNow, pairsWeek, windowS, service: serviceName, thresholds, rules, acked: new Set(acked.keys()) })
    return { talkersNow, talkersWeek, pairsNow, pairsWeek, anomalies: found.filter(a => !acked.has(a.id)), ackedAnomalies: found.filter(a => acked.has(a.id)), acked, ackList }
  }, [tNow.data, tWeek.data, pNow.data, pWeek.data, acks.data, windowS, thresholds, rules])
  const error = tNow.error || tWeek.error || pNow.error || pWeek.error
  return {
    // 주간 비교나 알림 조회가 실패해도 두 지도는 같은 현재 표본을 쓴다.
    trafficLimits: [
      [pNow, pWeek].some(q => asList(q.data).length >= PAIRS) && range('pairs', { n: PAIRS }),
      [tNow, tWeek].some(q => asList(q.data).length >= TALKERS) && range('talkers', { n: TALKERS }),
    ].filter(Boolean).join(' · '),
    currentPairs: pNow.error ? undefined : asList<Pair>(pNow.data), pairsLoading: pNow.isLoading, pairsError: pNow.error,
    data, loading: !data && !error, error, reloadAcks: () => acks.mutate(),
    alerts: (settings.data?.data?.alerts ?? []) as {connectionId: string; anomalyId: string; lastSeen: string; status: string}[],
    settingsError: settings.error, ackError: acks.error,
    thresholds, rules, settings: (settings.data?.data?.settings ?? null) as NetSettings | null, reloadSettings: () => settings.mutate(),
  }
}

function Spark({ series, band, color }: { series: Array<{ s: number; v: number }>; band: Array<{ lo: number; hi: number }>; color: string }) {
  const W = 240, H = 32
  const max = Math.max(1, ...series.map(p => p.v), ...band.map(b => b.hi))
  const y = (v: number) => H - 2 - (v / max) * (H - 4)
  const x = (s: number) => (s / 86_400) * W
  const bandPath = band.length
    ? `M0 ${y(band[0].hi)} ${band.map((b, i) => `L${((i + 0.5) / band.length) * W} ${y(b.hi)}`).join(' ')} L${W} ${y(band.at(-1)!.hi)} L${W} ${y(band.at(-1)!.lo)} ${[...band].reverse().map((b, i) => `L${((band.length - i - 0.5) / band.length) * W} ${y(b.lo)}`).join(' ')} L0 ${y(band[0].lo)} Z`
    : ''
  return (
    <Box component='svg' viewBox={`0 0 ${W} ${H}`} preserveAspectRatio='none' sx={{ width: '100%', height: H, display: 'block' }} aria-hidden>
      {bandPath && <path d={bandPath} fill='currentColor' opacity={0.1} />}
      {series.length > 1 && <polyline points={series.map(p => `${x(p.s).toFixed(1)},${y(p.v).toFixed(1)}`).join(' ')} fill='none' stroke={color} strokeWidth={2} strokeLinejoin='round' vectorEffect='non-scaling-stroke' />}
    </Box>
  )
}

export default function MoaviAnomalyTab({ connectionId, initialTarget, onOpenFirewall, onOpenMap, onOpenMicroseg }: {
  initialTarget?: { id: string; vmid?: number }
  connectionId?: string
  onOpenFirewall?: () => void
  /** 스캔 의심 VM 격리 — 마이크로세그멘테이션으로 */
  onOpenMicroseg?: () => void
  /** 흐름 지도로 — 이 연결들을 빨갛게 */
  onOpenMap?: (pairKeys: string[]) => void
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const blue = dark ? '#9bc6ff' : '#1855a5'
  const green = dark ? '#54dec1' : '#087359'
  const danger = dark ? '#ff919b' : RED
  const warn = dark ? '#ffc374' : AMBER
  const locale = useLocale()
  const timeZone = useTimeZone()
  const L = TEXT[locale === 'en' ? 'en' : 'ko']
  const [range, setRange] = useState<Range>('1h')
  const [dir, setDir] = useState<Direction>('out')
  const [sort, setSort] = useState<'change' | 'volume'>('change')
  const read = useTranslations('networkRead')
  const [picked, setPicked] = useState<number | null>(initialTarget?.vmid ?? null)
  const detail = useRef<HTMLDivElement>(null)
  const advice = useRef<HTMLDivElement>(null)
  const [focusTarget, setFocusTarget] = useState(initialTarget)
  const focused = useRef<typeof initialTarget>(undefined)
  const openFinding = ({ id, vmid }: Anomaly) => {
    setPicked(vmid ?? null)
    setFocusTarget({ id, vmid })
  }
  const [blocking, setBlocking] = useState<Anomaly | null>(null)
  const [blockBusy, setBlockBusy] = useState(false)
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null)
  const windowS = RANGES[range]
  const { data, trafficLimits, loading, error, reloadAcks, thresholds, rules, settings, reloadSettings } = useAnomalies(connectionId, windowS)
  const IT = useAnomalyText()
  const rbac = useRBAC()
  const canEdit = rbac?.hasPermission?.('automation.manage') ?? false
  const [critOpen, setCritOpen] = useState(false)
  const nodeOf = useMemo(() => new Map((data?.talkersWeek ?? []).concat(data?.talkersNow ?? []).map(t => [t.vmid, { node: t.node || '', conn: t.connection_id || connectionId || '' }])), [data, connectionId])
  const [ackBusy, setAckBusy] = useState(false)
  // MOAVI: 바로 저장하지 않고, 무엇을 정상으로 두는지 확인 창부터
  const [asking, setAsking] = useState<Anomaly | null>(null)
  const ack = async (a: Anomaly) => { setNotice(null); setAsking(a) }
  const unack = async (id: string) => {
    setAckBusy(true)
    try {
      const r = await fetch(`/api/v1/moavi/sflow-acks?${new URLSearchParams({ id, connection_id: connectionId || '' })}`, { method: 'DELETE' })
      if (r.ok) await reloadAcks()
      else setNotice({ ok: false, text: L.unackFail(await failReason(r)) })
    } catch {
      setNotice({ ok: false, text: L.unackFail('') })
    } finally {
      setAckBusy(false)
    }
  }
  const doBlock = async () => {
    const rule = blocking ? blockRuleOf(blocking) : null
    const where = rule ? nodeOf.get(rule.vmid) : null
    if (!rule || !where?.node) return
    setBlockBusy(true)
    const { ok, why } = await applyAnomalyBlock(rule, where, blocking!.kind)
    setBlockBusy(false)
    setBlocking(null)
    setNotice({ ok, text: ok ? L.blocked : isNotFound(why) ? L.blockNoGuest : `${L.blockFail}${why ? ` (${why})` : ''}` })
  }

  const allRows = useMemo(() => data ? vmRows(data.talkersNow, data.talkersWeek, windowS, dir, sort, thresholds) : [], [data, windowS, dir, sort, thresholds])
  const scope = useTranslations('networkRange')
  const [showAll, setShowAll] = useState(false)
  const activeRows = allRows.filter(r => r.now > 0 || r.base > 0)
  const rows = showAll ? activeRows : activeRows.slice(0, ROWS)
  const selected = allRows.find(r => r.vmid === picked) ?? null
  // 목록 갱신이나 정렬 때에는 관리자가 보고 있던 위치를 유지한다.
  useEffect(() => {
    if (!data || !focusTarget || focused.current === focusTarget) return
    const element = detail.current ?? advice.current
    if (!element) return
    focused.current = focusTarget
    element.focus({ preventScroll: true })
    element.scrollIntoView?.({ block: 'nearest' })
  }, [data, focusTarget])
  const names = useMemo(() => new Map((data?.talkersWeek ?? []).map(t => [t.vmid, t.vm_name || `VM ${t.vmid}`])), [data])

  // 추이선 — 위 SPARK_ROWS 대의 일주일 기록 (한 번에 묶어 읽음)
  const sparkRows = rows.slice(0, SPARK_ROWS)
  if (selected && !sparkRows.includes(selected)) sparkRows.push(selected)
  const sparkKey = sparkRows.filter(r => r.connectionId && r.node).map(r => `${r.connectionId}/${r.node}/${r.vmid}`).join(',')
  const rrd = useSWR(sparkKey ? ['moavi-anomaly-rrd', sparkKey] : null, async () => {
    const out = new Map<number, any[]>()
    await Promise.all(sparkKey.split(',').map(async k => {
      const [conn, node, vmid] = k.split('/')
      out.set(Number(vmid), await vmWeek(conn, node, Number(vmid)))
    }))
    return out
  }, { refreshInterval: 300_000, revalidateOnFocus: false })

  const daysOf = (vmid: number) => {
    const pts = rrd.data?.get(vmid)
    return pts ? splitDays(rrdSeries(pts, dir), Date.now(), timeZone) : null
  }

  const dests = useMemo(() => (data && selected ? destinationsOf(selected.vmid, data.pairsNow, data.pairsWeek, names, serviceName).slice(0, 6) : []), [data, selected, names])
  const anomalies = data?.anomalies ?? []
  const hasRecords = !!data && !!(data.talkersNow.length || data.pairsNow.length || anomalies.length)
  const byKind = (k: AnomalyKind) => anomalies.filter(a => a.kind === k)

  const tone = (r: VmRow) => (r.level === 'danger' ? danger : r.level === 'warn' ? warn : r.level === 'drop' ? blue : null)
  const ratioText = (r: VmRow) => (!r.baseKnown ? '—' : r.ratio === Infinity ? L.newDest : r.ratio >= 10 ? `×${Math.round(r.ratio)}` : `×${r.ratio >= 1 ? r.ratio.toFixed(1) : r.ratio.toFixed(2)}`)

  const cards: Array<{ kind: AnomalyKind; icon: string; color: string; text: (a: Anomaly) => string }> = [
    { kind: 'exfil', icon: 'ri-upload-2-line', color: danger, text: L.exfil },
    { kind: 'scan', icon: 'ri-radar-line', color: warn, text: L.scan },
    { kind: 'risky', icon: 'ri-plug-line', color: warn, text: L.risky },
    { kind: 'new', icon: 'ri-sparkling-line', color: blue, text: L.newLink },
  ]

  return (
    <Box data-testid='anomaly-tab' sx={{ p: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* 기간 */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 1.5 }}>
        <Button size='small' variant='outlined' color='inherit' startIcon={<i className='ri-equalizer-line' />} onClick={() => setCritOpen(true)} data-testid='anomaly-criteria' sx={{ textTransform: 'none', mr: 'auto' }}>
          {IT.criteria}{settings ? ` · ${settings.alerts.enabled ? IT.alertsOnShort : IT.alertsOffShort}` : ''}
        </Button>
        {!!data?.ackedAnomalies.length && <Typography data-testid='anomaly-acked-count' sx={{ fontSize: '0.78rem', color: green, fontWeight: 600 }}><i className='ri-checkbox-circle-line' /> {L.acked(data.ackedAnomalies.length)}</Typography>}
        <ToggleButtonGroup size='small' exclusive value={range} onChange={(_, v) => v && setRange(v)} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5, py: 0.4 }, '& .Mui-selected': { color: `${blue} !important`, bgcolor: `${alpha(MOAVI_BLUE, 0.1)} !important`, fontWeight: 600 } }}>
          {(Object.keys(RANGES) as Range[]).map(r => <ToggleButton key={r} value={r}>{L.range[r]}</ToggleButton>)}
        </ToggleButtonGroup>
      </Box>

      {/* 탐지 카드 */}
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(4, 1fr)' }, gap: 1.25 }}>
        {cards.map(c => {
          const list = byKind(c.kind)
          const top = list[0]
          const hot = list.length > 0
          return (
            <ButtonBase
              key={c.kind}
              data-testid={`anomaly-card-${c.kind}`}
              disabled={!hot}
              onClick={() => top && openFinding(top)}
              // 탐지 종류마다 제 색의 굵은 위 띠 · 큰 아이콘 · 큰 숫자 — 걸리면 칸 전체가 그 색으로
              sx={{
                display: 'flex', alignItems: 'center', gap: 1.75, px: 2, py: 1.75, minHeight: 92, borderRadius: 1.5,
                justifyContent: 'flex-start', textAlign: 'left',
                bgcolor: hot ? alpha(c.color, dark ? 0.22 : 0.1) : 'background.paper',
                border: '1px solid', borderColor: hot ? c.color : (dark ? 'divider' : '#D0D5DD'),
                borderTop: `5px solid ${c.color}`,
                boxShadow: hot ? `0 0 0 1px ${c.color}` : 'none',
                opacity: 1, '&.Mui-disabled': { opacity: 1 }, '&:focus-visible': { outline: '2px solid', outlineOffset: 2 },
              }}
            >
              <Box sx={{ width: 48, height: 48, borderRadius: 1.5, display: 'grid', placeItems: 'center', bgcolor: hot ? c.color : alpha(c.color, dark ? 0.22 : 0.12), color: hot ? (dark ? '#102044' : '#fff') : c.color, flexShrink: 0 }}>
                <i className={c.icon} style={{ fontSize: 24 }} aria-hidden='true' />
              </Box>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography sx={{ fontWeight: 700, fontSize: 15 }}>{L.kinds[c.kind]}</Typography>
                <Typography sx={{ fontSize: 12.5, color: hot ? 'text.primary' : 'text.secondary', display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25, overflowWrap: 'anywhere' }}>
                  {hasRecords && !hot && rules.kinds[c.kind] !== false && <i className='ri-checkbox-circle-fill' style={{ color: green, fontSize: 14 }} aria-hidden='true' />}
                  {loading ? '…' : !hasRecords ? '—' : top ? c.text(top) : rules.kinds[c.kind] === false ? L.kindOff : L.none}
                </Typography>
              </Box>
              <Typography data-testid={`anomaly-count-${c.kind}`} sx={{ fontSize: 32, fontWeight: 800, lineHeight: 1, flexShrink: 0, fontVariantNumeric: 'tabular-nums', color: hot ? c.color : 'text.secondary' }}>{hasRecords ? list.length : '—'}</Typography>
            </ButtonBase>
          )
        })}
      </Box>

      {/* MOAVI: 탐지마다 권고 — 막을지 · 확인 후 판단 · 지켜보기 */}
      {error && <Alert severity='warning'>{read('traffic')}</Alert>}
      {trafficLimits && <Typography variant='caption' color='text.secondary'>{trafficLimits}</Typography>}
      {hasRecords && (
        <AnomalyAdviceList
          targetId={focusTarget?.id}
          targetRef={advice}
          anomalies={anomalies}
          kindLabel={a => L.kinds[a.kind]}
          describe={a => L.kindText(a)}
          canBlock={a => !!blockRuleOf(a) && !!nodeOf.get(blockRuleOf(a)!.vmid)?.node}
          onBlock={a => setBlocking(a)}
          onAck={a => void ack(a)}
          ackBusy={ackBusy}
          rowsOf={a => (data ? ackRowsOf(a, data.pairsNow, names) : [])}
          onPick={vmid => { setPicked(vmid); setFocusTarget({ id: '', vmid }) }}
          onFirewall={onOpenFirewall}
          onIsolate={onOpenMicroseg}
        />
      )}
      {/* MOAVI: 권고 목록에서 누른 결과도 보이게 (VM 을 고르지 않아도) */}
      <AnomalyAckDialog anomaly={asking} title={asking ? L.kinds[asking.kind] : ''} text={asking ? L.kindText(asking) : ''}
        rows={asking && data ? ackRowsOf(asking, data.pairsNow, names) : []} connectionId={connectionId || ''}
        onClose={() => setAsking(null)} onDone={async () => { await reloadAcks(); setNotice({ ok: true, text: L.acked(1) }) }} />
      {notice && !selected && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ py: 0 }}>{notice.text}</Alert>}
      {/* MOAVI: 정상으로 표시한 목록 — 무엇을 · 누가 · 언제까지 */}
      <AckedList rows={data?.ackList ?? []} kindName={id => L.kinds[id.split(':')[0] as AnomalyKind] ?? id.split(':')[0]} onUndo={id => void unack(id)} busy={ackBusy} />

      {/* VM 별 표 */}
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', overflow: 'hidden' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', minHeight: 42, gap: 1, flexWrap: 'wrap', px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.875rem' }}>{L.title(dir)}</Typography>
          <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.baseNote}</Typography>
          {activeRows.length > ROWS && <>
            <Typography variant='caption' aria-live='polite'>
              {showAll ? scope('total', { n: activeRows.length }) : scope('top', { n: rows.length, total: activeRows.length })}
            </Typography>
            <Button size='small' onClick={() => setShowAll(!showAll)}>{showAll ? scope('collapse', { n: ROWS }) : scope('all')}</Button>
          </>}
          <Box sx={{ ml: 'auto', display: 'flex', gap: 1 }}>
            <ToggleButtonGroup size='small' exclusive value={sort} onChange={(_, v) => v && setSort(v)} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.25, py: 0.25, fontSize: 12 } }}>
              <ToggleButton value='change'>{L.sortChange}</ToggleButton>
              <ToggleButton value='volume'>{L.sortVolume}</ToggleButton>
            </ToggleButtonGroup>
            <ToggleButtonGroup size='small' exclusive value={dir} onChange={(_, v) => v && setDir(v)} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.25, py: 0.25, fontSize: 12 } }}>
              {(['out', 'in', 'both'] as Direction[]).map(d => <ToggleButton key={d} value={d}>{L.dir[d]}</ToggleButton>)}
            </ToggleButtonGroup>
          </Box>
        </Box>
        {loading ? (
          <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>{[0, 1, 2, 3].map(i => <Skeleton key={i} variant='rounded' height={44} />)}<Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.loading}</Typography></Box>
        ) : error && !data ? null : !rows.length ? (
          <Typography sx={{ p: 3, color: 'text.secondary', fontSize: '0.8rem' }}>{L.noData}</Typography>
        ) : (
          <Box role='table' sx={{ '& [role=row]': { display: 'grid', gridTemplateColumns: { xs: '1.4fr 1fr 1fr 0.8fr', md: '170px 96px 96px 76px minmax(0,1fr) 190px' }, gap: 1.5, alignItems: 'center', px: 2, py: 1.1 } }}>
            <Box role='row' sx={{ color: 'text.secondary', fontSize: '0.78rem' }}>
              <span>{L.col.vm}</span><Box component='span' sx={{ textAlign: 'right' }}>{L.col.now}</Box><Box component='span' sx={{ textAlign: 'right' }}>{L.col.base}</Box><Box component='span' sx={{ textAlign: 'center' }}>{L.col.change}</Box>
              <Box component='span' sx={{ display: { xs: 'none', md: 'block' } }}>{L.col.trend}</Box><Box component='span' sx={{ display: { xs: 'none', md: 'block' } }}>{L.col.where}</Box>
            </Box>
            {rows.map(r => {
              const c = tone(r)
              const days = daysOf(r.vmid)
              const last24 = days?.[0] ?? []
              const band = days ? dayBand(days) : []
              const dest = data ? destinationsOf(r.vmid, data.pairsNow, data.pairsWeek, names, serviceName)[0] : undefined
              return (
                <ButtonBase
                  key={r.vmid}
                  role='row'
                  data-testid={`anomaly-row-${r.vmid}`}
                  data-level={r.level}
                  onClick={() => setPicked(p => (p === r.vmid ? null : r.vmid))}
                  sx={{
                    width: '100%', textAlign: 'left', borderTop: 1, borderColor: 'divider',
                    bgcolor: picked === r.vmid ? alpha(MOAVI_BLUE, 0.06) : c && r.level === 'danger' ? alpha(RED, 0.05) : 'transparent',
                    boxShadow: c ? `inset 3px 0 0 ${c}` : 'none', '&:hover': { bgcolor: 'action.hover' },
                  }}
                >
                  <Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 700, fontSize: '0.8rem' }} noWrap>{r.name}</Typography><Typography sx={{ fontSize: 12, color: 'text.secondary' }} noWrap>{r.node}</Typography></Box>
                  <Typography sx={{ textAlign: 'right', fontWeight: 700, fontSize: '0.8rem', color: r.level === 'danger' ? danger : 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{size(r.now)}</Typography>
                  <Typography sx={{ textAlign: 'right', fontSize: '0.76rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }} title={r.baseKnown ? undefined : L.noBase}>{r.baseKnown ? size(r.base) : '—'}</Typography>
                  <Box sx={{ textAlign: 'center' }}>
                    <Box component='span' sx={{ display: 'inline-block', px: 1, py: 0.3, borderRadius: 1.5, fontWeight: 700, fontSize: '0.76rem', ...(r.level === 'danger' ? { bgcolor: RED, color: '#fff' } : r.level === 'warn' ? { bgcolor: alpha(AMBER, 0.2), color: warn } : r.level === 'drop' ? { bgcolor: alpha(MOAVI_BLUE, 0.12), color: blue } : { bgcolor: 'action.hover', color: 'text.secondary' }) }}>
                      {ratioText(r)}
                    </Box>
                  </Box>
                  <Box sx={{ display: { xs: 'none', md: 'block' }, color: 'text.primary', minWidth: 0 }}>
                    {rrd.isLoading && !days ? <Skeleton height={30} /> : <Spark series={last24} band={band} color={c ?? blue} />}
                  </Box>
                  <Box sx={{ display: { xs: 'none', md: 'block' }, minWidth: 0 }}>
                    {dest ? (
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, maxWidth: '100%', px: 1, py: 0.25, borderRadius: 5, fontSize: '0.78rem', fontWeight: 600, bgcolor: dest.isNew ? alpha(RED, 0.12) : 'action.hover', color: dest.isNew ? (dark ? '#FFB3B2' : 'var(--mui-palette-error-main)') : 'text.secondary' }}>
                        <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dest.label} · {dest.service}</Box>{dest.isNew && <span>{L.newDest}</span>}
                      </Box>
                    ) : <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{r.level === 'drop' ? L.dropped : L.same}</Typography>}
                  </Box>
                </ButtonBase>
              )
            })}
          </Box>
        )}

        {/* 고른 VM */}
        {selected && (
          <Box ref={detail} tabIndex={-1} data-testid='anomaly-detail' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) 300px' }, '&:focus': { outline: '2px solid', outlineColor: blue, outlineOffset: -2 }, borderTop: 1, borderColor: 'divider', bgcolor: alpha(MOAVI_BLUE, dark ? 0.06 : 0.03) }}>
            <Box sx={{ p: 2 }}>
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary', mb: 1 }}>{L.days(selected.name)}</Typography>
              {(() => {
                const days = daysOf(selected.vmid)
                if (!days) return rrd.isLoading ? <Skeleton variant='rounded' height={120} /> : <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary' }}>{L.noRrd}</Typography>
                const max = Math.max(1, ...days.flat().map(p => p.v))
                const W = 600, H = 130
                const line = (d: Array<{ s: number; v: number }>) => d.map(p => `${((p.s / 86_400) * W).toFixed(1)},${(H - 4 - (p.v / max) * (H - 12)).toFixed(1)}`).join(' ')
                const c = tone(selected) ?? blue
                return (
                  <Box component='svg' viewBox={`0 0 ${W} ${H + 14}`} sx={{ width: '100%', maxWidth: W, display: 'block', color: 'text.secondary' }} role='img' aria-label={L.days(selected.name)}>
                    {days.slice(1).map((d, i) => d.length > 1 && <polyline key={i} points={line(d)} fill='none' stroke='currentColor' strokeOpacity={0.35} strokeWidth={1.5} />)}
                    {days[0]?.length > 1 && <polyline points={line(days[0])} fill='none' stroke={c} strokeWidth={2.75} strokeLinejoin='round' />}
                    {[0, 6, 12, 18, 24].map(h => <text key={h} x={(h / 24) * W} y={H + 12} textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'} fontSize='10' fill='currentColor'>{h}{L.hour}</text>)}
                  </Box>
                )
              })()}
            </Box>
            <Box sx={{ p: 2, borderLeft: { md: '1px solid var(--mui-palette-divider)' }, borderTop: { xs: '1px solid var(--mui-palette-divider)', md: 0 }, borderColor: 'divider' }}>
              <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary', mb: 0.5 }}>{L.sent}</Typography>
              {dests.map(d => (
                <Box key={d.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: 0.6, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                  <Typography sx={{ fontSize: '0.76rem', minWidth: 0 }} noWrap>
                    {d.label} <Box component='span' sx={{ color: 'text.secondary' }}>· {d.service}</Box>
                    {d.isNew && <Box component='span' sx={{ ml: 0.5, px: 0.6, borderRadius: 1, fontSize: 12, fontWeight: 700, color: '#fff', bgcolor: RED }}>{L.newDest}</Box>}
                  </Typography>
                  <Typography sx={{ fontSize: '0.76rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}><b>{size(d.now)}</b> <Box component='span' sx={{ color: 'text.secondary' }}>/ {size(d.week)}</Box></Typography>
                </Box>
              ))}
              {/* 이 VM 의 이상 — 막기 · 정상으로 표시 */}
              {[...anomalies, ...(data?.ackedAnomalies ?? [])].filter(a => a.vmid === selected.vmid).length > 0 && (
                <Box sx={{ mt: 1.5, pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
                  <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary', mb: 0.5 }}>{L.thisVm}</Typography>
                  {anomalies.filter(a => a.vmid === selected.vmid).map(a => (
                    <Box key={a.id} data-testid={`anomaly-item-${a.id}`} sx={{ py: 0.75, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                      <Typography sx={{ fontSize: '0.76rem', fontWeight: 600, color: a.level === 'danger' ? danger : 'text.primary' }}>{L.kinds[a.kind]} — {L.kindText(a)}</Typography>
                      <Box sx={{ display: 'flex', gap: 0.75, mt: 0.5 }}>
                        {blockRuleOf(a) && <Button size='small' variant='contained' disableElevation color='error' onClick={() => setBlocking(a)} sx={{ textTransform: 'none', borderRadius: 5, py: 0.25 }}>{L.blockBtn}</Button>}
                        <Button size='small' disabled={ackBusy} onClick={() => void ack(a)} variant='outlined' color='success' startIcon={<i className='ri-checkbox-circle-line' />} sx={{ textTransform: 'none', borderRadius: 5, py: 0.5, px: 1.5, fontSize: 13, fontWeight: 600 }}>{L.ackBtn}</Button>
                      </Box>
                    </Box>
                  ))}
                  {(data?.ackedAnomalies ?? []).filter(a => a.vmid === selected.vmid).map(a => {
                    const row = data!.acked.get(a.id)!
                    return (
                      <Box key={a.id} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.6 }}>
                        <i className='ri-checkbox-circle-line' style={{ color: green }} />
                        <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', flex: 1 }}>{L.kinds[a.kind]} · {L.ackDone(row.acked_by, new Date(row.expires_at).toLocaleDateString(locale, { timeZone }))}</Typography>
                        <Button size='small' disabled={ackBusy} onClick={() => void unack(a.id)} sx={{ textTransform: 'none', minWidth: 0 }}>{L.undo}</Button>
                      </Box>
                    )
                  })}
                </Box>
              )}
              {notice && <Alert severity={notice.ok ? 'success' : 'error'} onClose={() => setNotice(null)} sx={{ mt: 1.25, py: 0 }}>{notice.text}</Alert>}
              <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                {onOpenFirewall && <Button size='small' variant='outlined' color='inherit' onClick={onOpenFirewall} sx={{ textTransform: 'none' }}>{L.block}</Button>}
                {onOpenMap && (
                  <Button size='small' variant='outlined' onClick={() => onOpenMap(anomalies.filter(a => a.vmid === selected.vmid).flatMap(a => a.pairKeys))} sx={{ textTransform: 'none' }}>{L.onMap}</Button>
                )}
              </Box>
            </Box>
          </Box>
        )}
      </Box>
      <AnomalyCriteriaDialog open={critOpen} onClose={() => setCritOpen(false)} settings={settings} canEdit={canEdit} onSaved={() => void reloadSettings()} />
      {/* 막기 확인 창 */}
      <Dialog open={!!blocking} onClose={() => !blockBusy && setBlocking(null)} maxWidth='xs' fullWidth PaperProps={{ sx: { borderRadius: 3 } }}>
        <MoaviDialogHead icon='ri-shield-flash-line' accent={RED} title={L.blockTitle} subtitle={L.blockSub} />
        {blocking && (() => {
          const r = blockRuleOf(blocking)!
          const rows: Array<[string, string]> = [
            [L.ruleVm, names.get(r.vmid) || `VM ${r.vmid}`], [L.ruleDir, r.type === 'out' ? L.ruleOut : L.ruleIn],
            ...(r.source ? [[L.ruleFrom, r.source] as [string, string]] : []), ...(r.dest ? [[L.ruleTo, r.dest] as [string, string]] : []),
            [L.rulePort, `${r.proto}${r.dport ? `/${r.dport}` : ''}`], [L.ruleAction, L.ruleDrop],
          ]
          return (
            <DialogContent>
              <Box sx={{ mt: 2, border: 1, borderColor: 'divider', borderRadius: 2.5, overflow: 'hidden' }}>
                {rows.map(([k, v]) => (
                  <Box key={k} sx={{ display: 'flex', gap: 2, px: 1.75, py: 1, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                    <Typography sx={{ width: 70, fontSize: '0.76rem', color: 'text.secondary', flexShrink: 0 }}>{k}</Typography>
                    <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, wordBreak: 'break-all', color: k === L.ruleAction ? danger : 'text.primary' }}>{v}</Typography>
                  </Box>
                ))}
              </Box>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary', mt: 1.25 }}>{L.blockNote}</Typography>
            </DialogContent>
          )
        })()}
        <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
          <Button onClick={() => setBlocking(null)} disabled={blockBusy}>{L.cancel}</Button>
          <Button variant='contained' color='error' disableElevation onClick={() => void doBlock()} disabled={blockBusy} startIcon={blockBusy ? <CircularProgress size={14} color='inherit' /> : <i className='ri-shield-flash-line' />}>{L.addRule}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
