'use client'

// MOAVI 관제 화면 (벽걸이 TV · 관제실용) — 전체 상태판 · 경보 띠 · 지도 또는 서버 보기 · 센터와 경보 목록
//  환경에 맞춰 바뀜: 센터가 떨어져 있으면 지도(본사와 지사를 선으로), 한곳이거나 위치가 없으면 클러스터와 서버가 중심
//  크기는 화면에 맞춰 커짐(--u). 항상 어두운 색
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/noc/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

import { Box, ButtonBase } from '@mui/material'
import { useLocale } from 'next-intl'

import MoaviGeoMap, { type MapSite } from '@/components/moavi/map/MoaviGeoMap'
import { networkLinks, type MapLink } from '@/lib/moavi/map/links'
import { autoView, dayBars, forHowLong, located, nocState, sortAlerts, sortSites, withAlerts, type NocAlert, type NocHost, type NocSite, type NocTone } from '@/lib/moavi/noc/model'

const C = { red: '#ff4d4d', amber: '#ffb020', green: '#2fd98a', blue: '#58b4ff', mute: '#8ea3d0', text: '#eaf1ff', line: '#24386e', panel: '#0a1a3f', bg: '#071128' }
const TONE: Record<NocTone, string> = { off: C.red, warn: C.amber, ok: C.green }
const SIDE: Record<NocTone, [string, string]> = { off: ['#a83434', '#ff9c9c'], warn: ['#ad7219', '#ffd184'], ok: ['#1f8a56', '#7be3ae'] }
const KIND: Record<string, string> = { pve: 'Proxmox', vmware: 'VMware', hyperv: 'Hyper-V', nutanix: 'Nutanix', xcpng: 'Citrix XenServer' }
const FOCUS_MS = 12_000
const enServers = (n: number) => `${n} server${n === 1 ? '' : 's'}`

/** 화면 크기에 맞춘 px (1600×900 기준) */
const u = (n: number) => `calc(var(--u) * ${n})`

interface Props {
  sites: NocSite[]
  alerts: NocAlert[]
  /** DR 복제 선 */
  links: MapLink[]
  hubId?: string | null
  loading?: boolean
  /** 읽지 못한 자료 이름. 있으면 '정상'이라고 말하지 않음 */
  failed?: string[]
  /** 다른 하이퍼바이저 자료가 아직 안 옴 — 지금 숫자는 일부 */
  reading?: boolean
  onAck: (a: NocAlert) => Promise<void> | void
  onOpenSite?: (id: string) => void
  onExit: () => void
  toolbar?: ReactNode
}

function useNow(): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)

    return () => clearInterval(t)
  }, [])

  return now
}

function Ring({ value, total, label, note, color, text }: { value: number; total: number; label: string; note: string; color: string; text?: string }) {
  const p = total > 0 ? value / total : 0

  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: u(11) }}>
      <Box component='svg' viewBox='0 0 74 74' aria-hidden sx={{ width: u(72), height: u(72), flexShrink: 0 }}>
        <circle cx={37} cy={37} r={31} fill='none' stroke='#1b2d5e' strokeWidth={7} />
        <circle cx={37} cy={37} r={31} fill='none' stroke={color} strokeWidth={7} strokeLinecap='round' strokeDasharray={`${p * 194.8} 194.8`} transform='rotate(-90 37 37)'
          style={{ filter: `drop-shadow(0 0 4px ${color})`, transition: 'stroke-dasharray .6s' }} />
        <text x={37} y={43} textAnchor='middle' fontSize={17} fontWeight={700} fill={C.text}>{total > 0 ? `${Math.floor(p * 100)}%` : '–'}</text>
      </Box>
      <Box sx={{ whiteSpace: 'nowrap' }}>
        <Box sx={{ fontSize: u(13), color: C.mute }}>{label}</Box>
        <Box sx={{ fontSize: u(24), fontWeight: 700, lineHeight: 1.2 }}>{text ?? `${value} / ${total}`}</Box>
        <Box sx={{ fontSize: u(12), color: color === C.green || color === C.blue ? C.mute : color }}>{note}</Box>
      </Box>
    </Box>
  )
}

function Count({ n, label, color, lit }: { n: number; label: string; color: string; lit: boolean }) {
  return (
    <Box data-testid={`noc-count-${label}`} sx={{
      width: u(82), textAlign: 'center', py: u(7), borderRadius: u(6), border: '1px solid', borderColor: lit ? color : C.line, bgcolor: lit ? `${color}26` : '#0e1d44',
      boxShadow: lit ? `0 0 ${u(16)} ${color}66, inset 0 0 ${u(14)} ${color}33` : 'none',
    }}>
      <Box sx={{ fontSize: u(30), fontWeight: 800, lineHeight: 1.05, color: lit ? color : '#6d82b5' }}>{n}</Box>
      <Box sx={{ fontSize: u(12), color: lit ? C.text : C.mute }}>{label}</Box>
    </Box>
  )
}

function DayChart({ alerts, now, ko }: { alerts: NocAlert[]; now: number; ko: boolean }) {
  // 막대는 1분마다만 다시 셈
  const minute = Math.floor(now / 60_000)
  const bars = useMemo(() => dayBars(alerts, minute * 60_000 + 59_999), [alerts, minute])
  const top = Math.max(4, ...bars.map(b => b.critical + b.warning))

  return (
    <Box sx={{ width: u(168), '@media (max-width: 1250px)': { display: 'none' } }}>
      <Box sx={{ fontSize: u(12), color: C.mute, mb: u(4) }}>{ko ? '24시간 경보' : 'Alerts, 24 h'}</Box>
      <Box role='img' aria-label={ko ? `24시간 동안 심각 ${bars.reduce((n, b) => n + b.critical, 0)}건, 주의 ${bars.reduce((n, b) => n + b.warning, 0)}건` : `24 h: ${bars.reduce((n, b) => n + b.critical, 0)} critical, ${bars.reduce((n, b) => n + b.warning, 0)} warning`}
        sx={{ display: 'flex', alignItems: 'flex-end', gap: u(2), height: u(38) }}>
        {bars.map((b, i) => (
          <Box key={i} sx={{ flex: 1, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
            <Box sx={{ height: `${(b.critical / top) * 100}%`, bgcolor: C.red }} />
            <Box sx={{ height: `${(b.warning / top) * 100}%`, bgcolor: C.amber }} />
            {!b.critical && !b.warning && <Box sx={{ height: u(2), bgcolor: '#2a3f78' }} />}
          </Box>
        ))}
      </Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: u(10), color: C.mute, mt: u(2) }}>
        <span>{ko ? '하루 전' : '24 h ago'}</span><span>{ko ? '지금' : 'now'}</span>
      </Box>
    </Box>
  )
}

function Tower({ host, size, ko }: { host: NocHost; size: number; ko: boolean }) {
  const front = TONE[host.tone], [side, top] = SIDE[host.tone]
  const t = 18 + (host.mem ?? 0) * 0.5
  const use = host.tone === 'off' ? (ko ? '꺼짐' : 'down') : host.cpu != null && host.cpu >= 80 && host.cpu > (host.mem ?? 0) ? `CPU ${host.cpu}%` : host.mem != null ? `${ko ? '메모리' : 'RAM'} ${host.mem}%` : '–'

  return (
    <Box title={`${host.name} · CPU ${host.cpu ?? '–'}% · ${ko ? '메모리' : 'RAM'} ${host.mem ?? '–'}%`} data-testid='noc-host' data-tone={host.tone} sx={{ width: u(size), textAlign: 'center', minWidth: 0 }}>
      <Box component='svg' viewBox='0 0 60 92' aria-hidden sx={{ width: '86%', display: 'block', mx: 'auto' }}>
        <ellipse cx={30} cy={76} rx={27} ry={12} fill={front} fillOpacity={0.15} stroke={front} strokeOpacity={0.5} />
        <path d={`M14,76L30,84V${84 - t}L14,${76 - t}Z`} fill={front} />
        <path d={`M46,76L30,84V${84 - t}L46,${76 - t}Z`} fill={side} />
        <path d={`M30,${68 - t}L46,${76 - t}L30,${84 - t}L14,${76 - t}Z`} fill={top} />
      </Box>
      <Box sx={{ fontSize: u(size > 80 ? 14 : 11), fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{host.name}</Box>
      <Box sx={{ fontSize: u(size > 80 ? 13 : 11), color: host.tone === 'ok' ? C.mute : front, whiteSpace: 'nowrap' }}>{use}</Box>
    </Box>
  )
}

/** 서버 보기: 클러스터마다 칸 하나, 서버마다 기둥 하나(높이 = 메모리 사용률) */
function HostsView({ sites, ko, onOpen }: { sites: NocSite[]; ko: boolean; onOpen?: (id: string) => void }) {
  const total = sites.reduce((n, s) => n + s.hosts.length, 0)
  const roomy = total <= 18 && sites.every(s => s.hosts.length <= 6)
  const size = roomy ? 102 : total <= 40 ? 76 : 58

  return (
    <Box sx={{
      flex: 1, minWidth: 0, overflow: 'auto', p: u(18), pb: u(54), display: 'grid', gap: u(16), alignContent: roomy ? 'stretch' : 'start',
      gridTemplateColumns: `repeat(${sites.length <= 1 ? 1 : sites.length <= 4 ? 2 : 3}, minmax(0, 1fr))`, background: `radial-gradient(circle at 50% 30%, #12306b, ${C.bg} 70%)`,
    }}>
      {sites.map(s => (
        <Box key={s.id} data-testid='noc-cluster' sx={{ border: '1px solid', borderColor: `${TONE[s.tone]}${s.tone === 'ok' ? '66' : ''}`, borderRadius: u(8), bgcolor: '#0b1c45cc', p: `${u(12)} ${u(16)}`, display: 'flex', flexDirection: 'column' }}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: u(10), mb: u(10) }}>
            <ButtonBase disabled={!onOpen} onClick={() => onOpen?.(s.id)} sx={{ fontSize: u(17), fontWeight: 700, fontFamily: 'inherit', color: 'inherit', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.name}</ButtonBase>
            <Box sx={{ fontSize: u(13), color: s.tone === 'off' ? C.red : C.mute, whiteSpace: 'nowrap' }}>
              {KIND[s.kind] ?? s.kind} · {s.tone === 'off' ? (ko ? '연결 끊김' : 'disconnected') : `VM ${s.running}/${s.vms}`}
            </Box>
          </Box>
          <Box sx={{ flex: 1, display: 'flex', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', gap: `${u(12)} ${u(10)}` }}>
            {s.hosts.map(h => <Tower key={h.name} host={h} size={size} ko={ko} />)}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

function Row({ tone, title, value, note, onClick, dim }: { tone: string; title: string; value?: string; note?: string; onClick?: () => void; dim?: boolean }) {
  const hot = tone === C.red || tone === C.amber

  return (
    <ButtonBase disabled={!onClick} onClick={onClick} sx={{
      display: 'block', width: '100%', textAlign: 'left', fontFamily: 'inherit', color: C.text, mb: u(6), p: `${u(8)} ${u(11)}`, borderRadius: u(5), flexShrink: 0, opacity: dim ? 0.6 : 1,
      borderLeft: `${u(4)} solid ${tone}`, bgcolor: tone === C.red ? '#3d1428' : tone === C.amber ? '#33280f' : '#0f2250', boxShadow: tone === C.red && !dim ? `0 0 ${u(12)} ${C.red}44` : 'none',
      '&:hover': { filter: onClick ? 'brightness(1.25)' : undefined }, '&.Mui-focusVisible': { outline: `2px solid ${C.blue}` },
    }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: u(8), fontSize: u(14) }}>
        <Box component='b' sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>{title}</Box>
        {value && <Box sx={{ color: hot ? tone : C.mute, fontSize: u(13), whiteSpace: 'nowrap' }}>{value}</Box>}
      </Box>
      {note && <Box title={note} sx={{ fontSize: u(12), color: hot ? '#c8d3ef' : C.mute, mt: u(2), overflow: 'hidden', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical' }}>{note}</Box>}
    </ButtonBase>
  )
}

const PanelTitle = ({ text, note }: { text: string; note: string }) => (
  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', mb: u(8), fontSize: u(15), fontWeight: 600, flexShrink: 0 }}>
    <span>{text}</span><Box component='span' sx={{ fontWeight: 400, color: C.mute, fontSize: u(12) }}>{note}</Box>
  </Box>
)

export default function MoaviNoc({ sites: given, alerts, links, hubId = null, loading, failed = [], reading = false, onAck, onOpenSite, onExit, toolbar }: Props) {
  const locale = useLocale()
  const ko = locale !== 'en'
  const now = useNow()
  const [picked, setPicked] = useState<'map' | 'hosts' | null>(null)
  const [acking, setAcking] = useState<string | null>(null)
  const [focusId, setFocusId] = useState<string | null>(null)

  const sites = useMemo(() => withAlerts(given, alerts), [given, alerts])
  const state = useMemo(() => nocState(sites, alerts), [sites, alerts])
  const auto = useMemo(() => autoView(sites), [sites])
  const onMap = useMemo(() => sites.filter(located), [sites])
  const view = picked === 'map' && onMap.length === 0 ? 'hosts' : picked ?? auto
  const ordered = useMemo(() => sortSites(sites), [sites])
  const listed = useMemo(() => sortAlerts(alerts).filter(a => a.state !== 'done' || now - a.last < 86_400_000).slice(0, 40), [alerts, now])
  const hub = sites.find(s => s.main)
  const nameOf = (id: string) => sites.find(s => s.id === id)?.name ?? ''

  // 경보 띠: 확인 전 심각 경보 중 가장 새 것, 없으면 경보 없이 끊긴 센터
  const first = listed.find(a => a.state === 'open' && a.severity === 'critical')
  const down = state.silentDown[0]
  const strip = first
    ? { key: first.id, site: first.siteId, who: [nameOf(first.siteId), first.who].filter((v, i, l) => v && l.indexOf(v) === i).join(' · '), what: first.what, when: forHowLong(first.since, now, ko) }
    : down ? { key: `down:${down.id}`, site: down.id, who: down.name, what: ko ? `연결 끊김 · 서버 ${down.hosts.length}대 · VM ${down.vms}대 확인 불가` : `Disconnected · ${enServers(down.hosts.length)}, ${down.vms} VMs unknown`, when: '' } : null

  // 화면을 연 뒤에 새로 생긴 심각 경보만 그 센터로 잠깐 확대
  const seen = useRef<string | null | undefined>(undefined)
  const stripKey = strip?.key ?? null, stripSite = strip?.site ?? null
  useEffect(() => {
    if (loading) return
    const isNew = seen.current !== undefined && stripKey !== null && stripKey !== seen.current
    seen.current = stripKey
    if (isNew) setFocusId(stripSite)
  }, [stripKey, stripSite, loading])
  useEffect(() => {
    if (!focusId) return
    const t = setTimeout(() => setFocusId(null), FOCUS_MS)

    return () => clearTimeout(t)
  }, [focusId])

  const mapSites = useMemo<MapSite[]>(() => onMap.map(s => ({
    id: s.id, name: s.name, lat: s.lat!, lng: s.lng!, tone: s.tone, vms: s.vms, main: s.main, note: `VM ${s.vms}`,
    sub: [ko ? `서버 ${s.hosts.length}대` : enServers(s.hosts.length), s.place].filter(Boolean).join(' · '),
    metrics: s.cpu == null || s.mem == null ? undefined : [{ label: 'CPU', pct: s.cpu }, { label: ko ? '메모리' : 'RAM', pct: s.mem }],
  })), [onMap, ko])
  const mapLinks = useMemo(() => [...links, ...networkLinks(onMap.map(s => ({ id: s.id, vms: s.vms, off: s.tone === 'off' })), links, hubId)], [links, onMap, hubId])

  const tone: NocTone = failed.length && state.tone === 'ok' ? 'warn' : state.tone
  const color = loading || (reading && tone === 'ok') ? C.blue : TONE[tone]
  const title = loading ? (ko ? '확인 중' : 'Checking')
    : state.critical ? (ko ? `심각 ${state.critical}건` : `${state.critical} critical`)
      : failed.length ? (ko ? '일부 확인 불가' : 'Partly unknown')
        : state.warning ? (ko ? `주의 ${state.warning}건` : `${state.warning} warning${state.warning > 1 ? 's' : ''}`)
          : state.troubled ? (ko ? `살펴볼 곳 ${state.troubled}곳` : `${state.troubled} to check`)
            : reading ? (ko ? '확인 중' : 'Checking') : (ko ? '모두 정상' : 'All normal')
  const what = view === 'map' ? (hub ? (ko ? '지사' : 'Branches') : (ko ? '센터' : 'Sites')) : (ko ? '클러스터' : 'Clusters')
  const others = view === 'map' && hub ? sites.filter(s => !s.main) : sites
  const othersUp = others.filter(s => s.tone !== 'off')
  const lost = others.filter(s => s.tone === 'off')
  const sub = loading ? '' : failed.length ? `${failed.join(', ')} ${ko ? '자료를 읽지 못했습니다' : 'could not be read'}`
    : reading ? (ko ? '다른 하이퍼바이저를 읽는 중 · 숫자가 늘 수 있음' : 'Still reading other hypervisors, counts may rise')
    : ko ? `${what} ${others.length}곳 중 ${others.filter(s => s.tone === 'ok').length}곳 정상` : `${others.filter(s => s.tone === 'ok').length} of ${others.length} ${what.toLowerCase()} normal`

  const ack = async (a: NocAlert) => {
    setAcking(a.id)
    try { await onAck(a) } finally { setAcking(null) }
  }
  const tool = { px: u(12), height: u(30), borderRadius: u(5), border: '1px solid', borderColor: C.line, bgcolor: '#101f45', color: C.text, fontSize: u(13), fontFamily: 'inherit', whiteSpace: 'nowrap', '&.Mui-focusVisible': { outline: `2px solid ${C.blue}` } } as const

  return (
    <Box data-testid='noc' data-view={view} data-tone={tone} sx={{
      '--u': 'clamp(0.68px, min(calc(100vw / 1600), calc(100vh / 900)), 3px)', position: 'fixed', inset: 0, zIndex: 1250, display: 'flex', flexDirection: 'column', overflow: 'hidden',
      bgcolor: C.bg, color: C.text, colorScheme: 'dark', fontVariantNumeric: 'tabular-nums',
      '@keyframes nocStripe': { to: { backgroundPosition: '34px 0' } }, '@media (prefers-reduced-motion: reduce)': { '& .noc-stripe': { animation: 'none' } },
    }}>
      {/* 상태판 */}
      <Box sx={{ position: 'relative', height: u(112), flexShrink: 0, background: 'linear-gradient(#0d1f4d, #091737)', borderBottom: `1px solid ${color}73` }}>
        <Box sx={{ position: 'absolute', left: u(22), top: 0, height: '100%', display: 'flex', alignItems: 'center', gap: u(20) }}>
          <Ring label={`${what} ${ko ? '연결' : 'online'}`} value={othersUp.length} total={others.length} color={lost.length ? C.red : C.green}
            note={lost.length ? (ko ? `${lost[0].name}${lost.length > 1 ? ` 외 ${lost.length - 1}곳` : ''} 끊김` : `${lost.length} offline`) : (ko ? '모두 연결됨' : 'all online')} />
          <Ring label={ko ? '서버' : 'Servers'} value={state.hostsUp} total={state.hosts} color={state.hostsUp < state.hosts ? C.amber : C.green}
            note={state.hostsUp < state.hosts ? (ko ? `${state.hosts - state.hostsUp}대 응답 없음` : `${state.hosts - state.hostsUp} down`) : (ko ? '모두 켜짐' : 'all up')} />
          <Box sx={{ '@media (max-width: 1100px)': { display: 'none' } }}>
            <Ring label={ko ? '실행 중 VM' : 'Running VMs'} value={state.running} total={state.vms} color={C.blue} text={String(state.running)} note={[ko ? `전체 ${state.vms}` : `of ${state.vms}`, state.containers ? (ko ? `컨테이너 ${state.containersRunning}/${state.containers}` : `${state.containersRunning}/${state.containers} CT`) : ''].filter(Boolean).join(' · ')} />
          </Box>
        </Box>

        <Box sx={{ position: 'absolute', left: '50%', top: 0, transform: 'translateX(-50%)', width: u(440), height: '100%' }}>
          <Box component='svg' viewBox='0 0 440 112' preserveAspectRatio='none' aria-hidden sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', overflow: 'visible' }}>
            <defs><linearGradient id='nocGlow' x1='0' y1='0' x2='0' y2='1'><stop offset='0' stopColor={color} stopOpacity='.06' /><stop offset='1' stopColor={color} stopOpacity='.34' /></linearGradient></defs>
            <path d='M0,0L28,111H412L440,0Z' fill='#0a1838' />
            <path d='M0,0L28,111H412L440,0' fill='url(#nocGlow)' stroke={color} strokeWidth={2} style={{ filter: `drop-shadow(0 0 5px ${color})` }} />
          </Box>
          <Box sx={{ position: 'relative', textAlign: 'center', pt: u(10), px: u(34) }}>
            <Box sx={{ fontSize: u(14), color: C.mute }}>
              {ko ? 'MOAVI 통합 관제' : 'MOAVI Control Room'} · {new Intl.DateTimeFormat(locale, { month: 'long', day: 'numeric', weekday: 'short' }).format(now)}{' '}
              <Box component='b' sx={{ color: C.text }}>{new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(now)}</Box>
            </Box>
            <Box role='status' sx={{ fontSize: u(33), fontWeight: 800, lineHeight: 1.3, color, textShadow: `0 0 ${u(18)} ${color}99`, whiteSpace: 'nowrap' }}>{title}</Box>
            <Box sx={{ fontSize: u(13), overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sub}</Box>
          </Box>
        </Box>

        <Box sx={{ position: 'absolute', right: u(22), top: 0, height: '100%', display: 'flex', alignItems: 'center', gap: u(9) }}>
          <Count n={state.critical} label={ko ? '심각' : 'Critical'} color={C.red} lit={state.critical > 0} />
          <Count n={state.warning} label={ko ? '주의' : 'Warning'} color={C.amber} lit={state.warning > 0} />
          <Count n={state.acked} label={ko ? '확인함' : 'Acked'} color={C.blue} lit={false} />
          <Box sx={{ width: u(8) }} />
          <DayChart alerts={alerts} now={now} ko={ko} />
        </Box>
      </Box>

      {/* 경보 띠 */}
      {strip && !loading && (
        <Box role='alert' sx={{ display: 'flex', alignItems: 'center', height: u(46), flexShrink: 0, background: `linear-gradient(90deg, #d93636, #8f1d1d 45%, #3a1020)`, fontSize: u(16) }}>
          <Box className='noc-stripe' sx={{ px: u(20), height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: u(18), flexShrink: 0, background: 'repeating-linear-gradient(135deg, #b81f1f 0 12px, #d93030 12px 24px)', backgroundSize: '34px 100%', animation: 'nocStripe 1.6s linear infinite' }}>{ko ? '심각' : 'CRITICAL'}</Box>
          <Box component='b' sx={{ mx: u(18), fontSize: u(19), whiteSpace: 'nowrap' }}>{strip.who}</Box>
          <Box title={strip.what} sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{strip.what}</Box>
          {state.critical > 1 && <Box sx={{ mx: u(12), whiteSpace: 'nowrap', fontSize: u(14) }}>{ko ? `외 ${state.critical - 1}건` : `+${state.critical - 1} more`}</Box>}
          <Box sx={{ mx: u(14), whiteSpace: 'nowrap' }}>{strip.when}</Box>
          {first?.canAck && (
            <ButtonBase disabled={acking === first.id} onClick={() => ack(first)} sx={{ mr: u(16), px: u(16), height: u(30), borderRadius: u(5), border: '1px solid #ffffff99', fontSize: u(15), fontWeight: 600, fontFamily: 'inherit', color: '#fff', opacity: acking === first.id ? 0.5 : 1, '&:hover': { bgcolor: '#ffffff22' }, '&.Mui-focusVisible': { outline: '2px solid #fff' } }}>
              {ko ? '확인' : 'Acknowledge'}
            </ButtonBase>
          )}
        </Box>
      )}

      <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', position: 'relative' }}>
          {loading ? null : sites.length === 0 ? (
            <Box sx={{ m: 'auto', fontSize: u(17), color: C.mute }}>{ko ? '등록된 연결이 없습니다.' : 'No connection is registered.'}</Box>
          ) : view === 'map' ? (
            <MoaviGeoMap sites={mapSites} links={mapLinks} dark focusId={focusId} minHeight={0} onSelect={id => onOpenSite?.(id)} />
          ) : <HostsView sites={ordered} ko={ko} onOpen={onOpenSite} />}
        </Box>

        <Box sx={{ width: u(330), flexShrink: 0, bgcolor: C.panel, borderLeft: `1px solid ${C.line}`, p: `${u(12)} ${u(14)}`, display: 'flex', flexDirection: 'column', gap: u(10), minHeight: 0, '@media (max-width: 800px)': { display: 'none' } }}>
          {view === 'map' && (
            <Box sx={{ flex: '0 1 auto', minHeight: u(120), display: 'flex', flexDirection: 'column' }}>
              <PanelTitle text={ko ? `${what} ${others.length}곳` : `${what}: ${others.length}`} note={ko ? '문제 있는 곳부터' : 'problems first'} />
              <Box sx={{ overflowY: 'auto', minHeight: 0 }}>
                {ordered.filter(s => s.tone !== 'ok' || others.includes(s)).map(s => (
                  <Row key={s.id} tone={TONE[s.tone]} title={s.name} onClick={onOpenSite && (() => onOpenSite(s.id))}
                    value={s.tone === 'off' ? (ko ? '연결 끊김' : 'disconnected') : s.hosts.some(h => h.tone === 'off') ? (ko ? `서버 ${s.hosts.filter(h => h.tone === 'off').length}대 꺼짐` : `${s.hosts.filter(h => h.tone === 'off').length} down`) : s.cpu != null && s.cpu >= 80 ? `CPU ${s.cpu}%` : s.mem != null ? `${ko ? '메모리' : 'RAM'} ${s.mem}%` : ''}
                    note={s.tone === 'ok' && others.length > 8 ? undefined : [s.kind === 'pve' ? '' : KIND[s.kind] ?? s.kind, s.place, ko ? `서버 ${s.hosts.length}대` : enServers(s.hosts.length), `VM ${s.vms}`, located(s) ? '' : (ko ? '지도 위치 없음' : 'not on the map')].filter(Boolean).join(' · ')} />
                ))}
              </Box>
            </Box>
          )}
          <Box sx={{ flex: '1 1 0', minHeight: u(230), display: 'flex', flexDirection: 'column' }}>
            <PanelTitle text={ko ? '경보' : 'Alerts'} note={ko ? '심각한 것부터' : 'most severe first'} />
            <Box sx={{ overflowY: 'auto', minHeight: 0 }}>
              {listed.length === 0 && <Box sx={{ fontSize: u(13), color: C.mute }}>{failed.length ? (ko ? '경보를 확인할 수 없습니다.' : 'Alerts are unknown.') : (ko ? '지난 24시간 동안 경보가 없습니다.' : 'No alerts in the last 24 hours.')}</Box>}
              {listed.map(a => (
                <Row key={a.id} dim={a.state !== 'open'} tone={a.state === 'done' ? C.green : a.severity === 'critical' ? C.red : a.severity === 'warning' ? C.amber : C.blue}
                  title={[a.who, nameOf(a.siteId)].filter((v, i, l) => v && l.indexOf(v) === i).join(' · ') || (ko ? '경보' : 'Alert')}
                  value={a.state === 'done' ? (ko ? '끝남' : 'resolved') : a.state === 'acked' ? (ko ? '확인함' : 'acknowledged') : forHowLong(a.since, now, ko)} note={a.what} />
              ))}
            </Box>
          </Box>
        </Box>
      </Box>

      {/* 아래 단추 */}
      <Box sx={{ position: 'absolute', left: '50%', bottom: u(10), transform: 'translateX(-50%)', display: 'flex', gap: u(6), zIndex: 5, opacity: 0.35, transition: 'opacity .2s', '&:hover, &:focus-within': { opacity: 1 } }}>
        {toolbar}
        {(['map', 'hosts'] as const).map(v => (
          <ButtonBase key={v} disabled={v === 'map' && onMap.length === 0} aria-pressed={view === v} onClick={() => setPicked(v)} sx={{ ...tool, borderColor: view === v ? C.blue : C.line, '&.Mui-disabled': { opacity: 0.4 } }}>
            {v === 'map' ? (ko ? '지도' : 'Map') : (ko ? '서버' : 'Servers')}
          </ButtonBase>
        ))}
        <ButtonBase sx={tool} onClick={() => { void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()) }}>{ko ? '전체 화면' : 'Full screen'}</ButtonBase>
        <ButtonBase sx={tool} onClick={onExit}>{ko ? '나가기' : 'Exit'}</ButtonBase>
      </Box>
    </Box>
  )
}
