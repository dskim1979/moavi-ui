'use client'

// MOAVI 이상 트래픽 — 트래픽 탭 맨 앞
//  위: 탐지 카드 (유출 의심 · 스캔 의심 · 주의 포트 · 새 연결) / 가운데: VM 별 나간(들어온) 양 — 지금 · 평소 · 배수 · 24시간 추이와 평소 범위 · 주로 어디로
//  줄을 누르면 아래에 그 VM 의 7일 겹친 그래프와 보낸 곳 (지금 / 7일, 새 주소)
//  데이터: 엔진 sFlow 기록(지금 기간 · 7일) + Proxmox RRD(VM 네트워크, 일주일) — 엔진 수정 없음. 계산은 anomalyModel
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/traffic/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import useSWR from 'swr'

import { Box, Button, ButtonBase, Skeleton, ToggleButton, ToggleButtonGroup, Typography, alpha, useTheme } from '@mui/material'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'
import {
  WEEK_S, dayBand, destinationsOf, detectAnomalies, rrdSeries, splitDays, vmRows,
  type Anomaly, type AnomalyKind, type Direction, type Pair, type Talker, type VmRow,
} from './anomalyModel'

const RED = '#E24B4A'
const AMBER = '#EF9F27'
const GREEN = '#1D9E75'
const RANGES = { '1h': 3600, '6h': 6 * 3600, '24h': 86_400 } as const
type Range = keyof typeof RANGES
const ROWS = 12
const SPARK_ROWS = 10

const TEXT = {
  ko: {
    range: { '1h': '최근 1시간', '6h': '6시간', '24h': '24시간' } as Record<Range, string>,
    kinds: { exfil: '유출 의심', scan: '스캔 의심', risky: '주의 포트', new: '새 연결', spike: '급증', drop: '급감' } as Record<AnomalyKind, string>,
    none: '없음',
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
    hour: '시', block: '방화벽에서 막기', onMap: '흐름 지도에서 보기', loading: '평소와 비교하는 중…', noRrd: 'Proxmox 기록을 읽지 못했습니다',
  },
  en: {
    range: { '1h': 'Last hour', '6h': '6 hours', '24h': '24 hours' } as Record<Range, string>,
    kinds: { exfil: 'Possible exfiltration', scan: 'Possible scan', risky: 'Risky port', new: 'New links', spike: 'Spike', drop: 'Drop' } as Record<AnomalyKind, string>,
    none: 'none',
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
    hour: 'h', block: 'Block in the firewall', onMap: 'Show on the flow map', loading: 'Comparing with the usual…', noRrd: 'Could not read the Proxmox history',
  },
}

function size(b: number) {
  const u = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = Math.max(0, b), i = 0
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++ }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`
}

const SERVICES: Record<number, string> = { 22: 'SSH', 53: 'DNS', 80: 'HTTP', 443: 'HTTPS', 3306: 'MySQL', 5432: 'PostgreSQL', 6379: 'Redis', 3389: 'RDP', 445: 'SMB', 8006: 'PVE API', 9100: 'Node Exp', 9090: 'Prometheus', 8080: 'HTTP-Alt' }
export const serviceName = (port: number, proto: string) => (SERVICES[port] ? `${SERVICES[port]}` : `${proto}/${port}`)

const json = async (url: string) => {
  const r = await fetch(url)
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}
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

/** 이상 트래픽 데이터 — 흐름 지도(이상 경로 강조)도 같은 훅을 씀 */
export function useAnomalies(connectionId: string | undefined, windowS: number, enabled = true) {
  const conn = connectionId ? { connection_id: connectionId } : {}
  const opts = { refreshInterval: 60_000, revalidateOnFocus: false }
  const key = (endpoint: string, n: string, w: number) => (enabled ? sflow(endpoint, { n, window: String(w), ...conn }) : null)
  const tNow = useSWR<unknown>(key('top-talkers', '100', windowS), json, opts)
  const tWeek = useSWR<unknown>(key('top-talkers', '100', WEEK_S), json, opts)
  const pNow = useSWR<unknown>(key('ip-pairs', '1000', windowS), json, opts)
  const pWeek = useSWR<unknown>(key('ip-pairs', '1000', WEEK_S), json, opts)
  const data = useMemo(() => {
    if (!tNow.data || !tWeek.data || !pNow.data || !pWeek.data) return null
    const talkersNow = asList<Talker>(tNow.data), talkersWeek = asList<Talker>(tWeek.data)
    const pairsNow = asList<Pair>(pNow.data), pairsWeek = asList<Pair>(pWeek.data)
    return { talkersNow, talkersWeek, pairsNow, pairsWeek, anomalies: detectAnomalies({ talkersNow, talkersWeek, pairsNow, pairsWeek, windowS, service: serviceName }) }
  }, [tNow.data, tWeek.data, pNow.data, pWeek.data, windowS])
  return { data, loading: !data && !(tNow.error || pNow.error), error: tNow.error || pNow.error }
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

export default function MoaviAnomalyTab({ connectionId, onOpenFirewall, onOpenMap }: {
  connectionId?: string
  onOpenFirewall?: () => void
  /** 흐름 지도로 — 이 연결들을 빨갛게 */
  onOpenMap?: (pairKeys: string[]) => void
}) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [range, setRange] = useState<Range>('1h')
  const [dir, setDir] = useState<Direction>('out')
  const [sort, setSort] = useState<'change' | 'volume'>('change')
  const [picked, setPicked] = useState<number | null>(null)
  const windowS = RANGES[range]
  const { data, loading } = useAnomalies(connectionId, windowS)

  const rows = useMemo(() => (data ? vmRows(data.talkersNow, data.talkersWeek, windowS, dir, sort).filter(r => r.now > 0 || r.base > 0).slice(0, ROWS) : []), [data, windowS, dir, sort])
  const names = useMemo(() => new Map((data?.talkersWeek ?? []).map(t => [t.vmid, t.vm_name || `VM ${t.vmid}`])), [data])

  // 추이선 — 위 SPARK_ROWS 대의 일주일 기록 (한 번에 묶어 읽음)
  const sparkKey = rows.slice(0, SPARK_ROWS).filter(r => r.connectionId && r.node).map(r => `${r.connectionId}/${r.node}/${r.vmid}`).join(',')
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
    return pts ? splitDays(rrdSeries(pts, dir)) : null
  }

  const selected = rows.find(r => r.vmid === picked) ?? null
  const dests = useMemo(() => (data && selected ? destinationsOf(selected.vmid, data.pairsNow, data.pairsWeek, names, serviceName).slice(0, 6) : []), [data, selected, names])
  const anomalies = data?.anomalies ?? []
  const byKind = (k: AnomalyKind) => anomalies.filter(a => a.kind === k)

  const tone = (r: VmRow) => (r.level === 'danger' ? RED : r.level === 'warn' ? AMBER : r.level === 'drop' ? MOAVI_BLUE : null)
  const ratioText = (r: VmRow) => (r.ratio === Infinity ? L.newDest : r.ratio >= 10 ? `×${Math.round(r.ratio)}` : `×${r.ratio >= 1 ? r.ratio.toFixed(1) : r.ratio.toFixed(2)}`)

  const cards: Array<{ kind: AnomalyKind; icon: string; color: string; text: (a: Anomaly) => string }> = [
    { kind: 'exfil', icon: 'ri-upload-2-line', color: RED, text: L.exfil },
    { kind: 'scan', icon: 'ri-radar-line', color: AMBER, text: L.scan },
    { kind: 'risky', icon: 'ri-plug-line', color: AMBER, text: L.risky },
    { kind: 'new', icon: 'ri-sparkling-line', color: MOAVI_BLUE, text: L.newLink },
  ]

  return (
    <Box data-testid='anomaly-tab' sx={{ p: { xs: 2, md: 3 }, display: 'flex', flexDirection: 'column', gap: 2 }}>
      {/* 기간 */}
      <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
        <ToggleButtonGroup size='small' exclusive value={range} onChange={(_, v) => v && setRange(v)} sx={{ '& .MuiToggleButton-root': { textTransform: 'none', px: 1.5, py: 0.4 }, '& .Mui-selected': { color: `${MOAVI_BLUE} !important`, bgcolor: `${alpha(MOAVI_BLUE, 0.1)} !important`, fontWeight: 600 } }}>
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
              onClick={() => top?.vmid && setPicked(top.vmid)}
              sx={{ display: 'flex', alignItems: 'center', gap: 1.5, p: 1.5, borderRadius: 3.5, justifyContent: 'flex-start', textAlign: 'left', bgcolor: hot ? alpha(c.color, 0.09) : 'action.hover', border: '1px solid', borderColor: hot ? alpha(c.color, 0.25) : 'transparent' }}
            >
              <Box sx={{ width: 38, height: 38, borderRadius: 2.5, display: 'grid', placeItems: 'center', bgcolor: hot ? c.color : alpha(GREEN, 0.15), color: hot ? '#fff' : GREEN, flexShrink: 0 }}>
                <i className={hot ? c.icon : 'ri-checkbox-circle-line'} style={{ fontSize: 19 }} aria-hidden='true' />
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ fontWeight: 700, fontSize: '0.9rem' }}>{L.kinds[c.kind]} {loading ? '' : hot ? list.length : ''}</Typography>
                <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }} noWrap>{loading ? '…' : top ? c.text(top) : L.none}</Typography>
              </Box>
            </ButtonBase>
          )
        })}
      </Box>

      {/* VM 별 표 */}
      <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 4, bgcolor: 'background.paper', overflow: 'hidden' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', px: 2, py: 1.25, borderBottom: 1, borderColor: 'divider' }}>
          <Typography sx={{ fontWeight: 700, fontSize: '0.95rem' }}>{L.title(dir)}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.baseNote}</Typography>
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
          <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>{[0, 1, 2, 3].map(i => <Skeleton key={i} variant='rounded' height={44} />)}<Typography sx={{ fontSize: '0.76rem', color: 'text.secondary' }}>{L.loading}</Typography></Box>
        ) : !rows.length ? (
          <Typography sx={{ p: 3, color: 'text.secondary', fontSize: '0.85rem' }}>{L.noData}</Typography>
        ) : (
          <Box role='table' sx={{ '& [role=row]': { display: 'grid', gridTemplateColumns: { xs: '1.4fr 1fr 1fr 0.8fr', md: '170px 96px 96px 76px minmax(0,1fr) 190px' }, gap: 1.5, alignItems: 'center', px: 2, py: 1.1 } }}>
            <Box role='row' sx={{ color: 'text.secondary', fontSize: '0.72rem' }}>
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
                  <Box sx={{ minWidth: 0 }}><Typography sx={{ fontWeight: 700, fontSize: '0.86rem' }} noWrap>{r.name}</Typography><Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }} noWrap>{r.node}</Typography></Box>
                  <Typography sx={{ textAlign: 'right', fontWeight: 700, fontSize: '0.86rem', color: r.level === 'danger' ? RED : 'text.primary', fontVariantNumeric: 'tabular-nums' }}>{size(r.now)}</Typography>
                  <Typography sx={{ textAlign: 'right', fontSize: '0.8rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>{size(r.base)}</Typography>
                  <Box sx={{ textAlign: 'center' }}>
                    <Box component='span' sx={{ display: 'inline-block', px: 1, py: 0.3, borderRadius: 1.5, fontWeight: 700, fontSize: '0.8rem', ...(r.level === 'danger' ? { bgcolor: RED, color: '#fff' } : r.level === 'warn' ? { bgcolor: alpha(AMBER, 0.2), color: dark ? '#FAC775' : '#854F0B' } : r.level === 'drop' ? { bgcolor: alpha(MOAVI_BLUE, 0.12), color: MOAVI_BLUE } : { bgcolor: 'action.hover', color: 'text.secondary' }) }}>
                      {ratioText(r)}
                    </Box>
                  </Box>
                  <Box sx={{ display: { xs: 'none', md: 'block' }, color: 'text.primary', minWidth: 0 }}>
                    {rrd.isLoading && !days ? <Skeleton height={30} /> : <Spark series={last24} band={band} color={c ?? MOAVI_BLUE} />}
                  </Box>
                  <Box sx={{ display: { xs: 'none', md: 'block' }, minWidth: 0 }}>
                    {dest ? (
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, maxWidth: '100%', px: 1, py: 0.25, borderRadius: 5, fontSize: '0.72rem', fontWeight: 600, bgcolor: dest.isNew ? alpha(RED, 0.12) : 'action.hover', color: dest.isNew ? (dark ? '#FFB3B2' : '#A32D2D') : 'text.secondary' }}>
                        <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{dest.label} · {dest.service}</Box>{dest.isNew && <span>{L.newDest}</span>}
                      </Box>
                    ) : <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{r.level === 'drop' ? L.dropped : L.same}</Typography>}
                  </Box>
                </ButtonBase>
              )
            })}
          </Box>
        )}

        {/* 고른 VM */}
        {selected && (
          <Box data-testid='anomaly-detail' sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'minmax(0,1fr) 300px' }, borderTop: 1, borderColor: 'divider', bgcolor: alpha(MOAVI_BLUE, dark ? 0.06 : 0.03) }}>
            <Box sx={{ p: 2 }}>
              <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mb: 1 }}>{L.days(selected.name)}</Typography>
              {(() => {
                const days = daysOf(selected.vmid)
                if (!days) return rrd.isLoading ? <Skeleton variant='rounded' height={120} /> : <Typography sx={{ fontSize: '0.8rem', color: 'text.secondary' }}>{L.noRrd}</Typography>
                const max = Math.max(1, ...days.flat().map(p => p.v))
                const W = 600, H = 130
                const line = (d: Array<{ s: number; v: number }>) => d.map(p => `${((p.s / 86_400) * W).toFixed(1)},${(H - 4 - (p.v / max) * (H - 12)).toFixed(1)}`).join(' ')
                const c = tone(selected) ?? MOAVI_BLUE
                return (
                  <Box component='svg' viewBox={`0 0 ${W} ${H + 14}`} sx={{ width: '100%', display: 'block', color: 'text.secondary' }} role='img' aria-label={L.days(selected.name)}>
                    {days.slice(1).map((d, i) => d.length > 1 && <polyline key={i} points={line(d)} fill='none' stroke='currentColor' strokeOpacity={0.35} strokeWidth={1.5} />)}
                    {days[0]?.length > 1 && <polyline points={line(days[0])} fill='none' stroke={c} strokeWidth={2.75} strokeLinejoin='round' />}
                    {[0, 6, 12, 18, 24].map(h => <text key={h} x={(h / 24) * W} y={H + 12} textAnchor={h === 0 ? 'start' : h === 24 ? 'end' : 'middle'} fontSize='10' fill='currentColor'>{h}{L.hour}</text>)}
                  </Box>
                )
              })()}
            </Box>
            <Box sx={{ p: 2, borderLeft: { md: 1 }, borderTop: { xs: 1, md: 0 }, borderColor: 'divider' }}>
              <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', mb: 0.5 }}>{L.sent}</Typography>
              {dests.map(d => (
                <Box key={d.key} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, py: 0.6, '& + &': { borderTop: 1, borderColor: 'divider' } }}>
                  <Typography sx={{ fontSize: '0.8rem', minWidth: 0 }} noWrap>
                    {d.label} <Box component='span' sx={{ color: 'text.secondary' }}>· {d.service}</Box>
                    {d.isNew && <Box component='span' sx={{ ml: 0.5, px: 0.6, borderRadius: 1, fontSize: '0.66rem', fontWeight: 700, color: '#fff', bgcolor: RED }}>{L.newDest}</Box>}
                  </Typography>
                  <Typography sx={{ fontSize: '0.8rem', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}><b>{size(d.now)}</b> <Box component='span' sx={{ color: 'text.secondary' }}>/ {size(d.week)}</Box></Typography>
                </Box>
              ))}
              <Box sx={{ display: 'flex', gap: 1, mt: 1.5, flexWrap: 'wrap' }}>
                {onOpenFirewall && <Button size='small' variant='contained' disableElevation color='error' onClick={onOpenFirewall} sx={{ textTransform: 'none' }}>{L.block}</Button>}
                {onOpenMap && (
                  <Button size='small' variant='outlined' onClick={() => onOpenMap(anomalies.filter(a => a.vmid === selected.vmid).flatMap(a => a.pairKeys))} sx={{ textTransform: 'none' }}>{L.onMap}</Button>
                )}
              </Box>
            </Box>
          </Box>
        )}
      </Box>
    </Box>
  )
}
