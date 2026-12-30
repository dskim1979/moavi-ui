'use client'

// MOAVI '하이퍼바이저 현황' 위젯 — 다른 하이퍼바이저(VMware · Hyper-V · Nutanix · XCP-ng) 연결마다 호스트·VM·CPU·메모리·스토리지·경보
//  위젯 설정: 모두 / 한 종류만 (종류마다 위젯을 하나씩 따로 둘 수 있음) — config.settings.kind
//  넓게(가로 6칸 이상) 두면 많이 쓰는 호스트 3대도. 자료: /api/v1/moavi/hv (하이퍼바이저 현황 캐시, 인벤토리 트리와 같은 것)
//  다른 하이퍼바이저 연결은 Standard 이상에서 등록 — 연결이 없으면 안내만
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/dashboard/widgets/ 로 복사합니다. 수정은 moavi/overlay 에서.

import React, { useMemo } from 'react'

import { useLocale } from 'next-intl'
import { useRouter } from 'next/navigation'
import { Box, LinearProgress, MenuItem, Select, Tooltip, Typography, useTheme } from '@mui/material'

import { useSWRFetch } from '@/hooks/useSWRFetch'
import { useRefreshInterval } from '@/hooks/useRefreshInterval'
import { hvRefresh, VMW_ALL_URL } from '@/components/moavi/vmware/vmwareModel'

import { widgetColors } from './themeColors'

const KINDS = ['vmware', 'nutanix', 'hyperv', 'xcpng']
const META = {
  vmware: { title: 'VMware vSphere', short: 'VMware', logo: '/images/esxi-logo.svg' },
  hyperv: { title: 'Hyper-V', short: 'Hyper-V', logo: '/images/hyperv-logo.svg' },
  nutanix: { title: 'Nutanix AHV', short: 'Nutanix', logo: '/images/nutanix-logo.svg' },
  xcpng: { title: 'Citrix XenServer', short: 'Citrix XenServer', logo: '/images/xcpng-logo.svg' },
}

const TEXT = {
  ko: {
    title: '하이퍼바이저 현황', all: '모두', conns: '연결', down: (n) => `끊김 ${n}`, hosts: '호스트', vmsOn: 'VM 켜짐', alarms: '경보',
    conn: '연결', vm: 'VM', cpu: 'CPU', mem: '메모리', storage: '스토리지', unreachable: '연결할 수 없음', topHosts: '많이 쓰는 호스트',
    reading: (n) => `읽는 중: ${n}`, none: '등록된 하이퍼바이저가 없습니다', noneHint: '설정 > 연결에서 VMware · Hyper-V · Nutanix · Citrix XenServer 를 등록하면 보입니다 (Standard 이상)',
    noneKind: (k) => `등록된 ${k} 연결이 없습니다`, error: '하이퍼바이저 정보를 불러오지 못했습니다', open: '인벤토리에서 보기',
  },
  en: {
    title: 'Hypervisors', all: 'All', conns: 'Connections', down: (n) => `${n} down`, hosts: 'Hosts', vmsOn: 'VMs on', alarms: 'Alarms',
    conn: 'Connection', vm: 'VMs', cpu: 'CPU', mem: 'Memory', storage: 'Storage', unreachable: 'unreachable', topHosts: 'Busiest hosts',
    reading: (n) => `Reading: ${n}`, none: 'No hypervisor connected', noneHint: 'Add VMware, Hyper-V, Nutanix or Citrix XenServer in Settings > Connections (Standard or higher)',
    noneKind: (k) => `No ${k} connection`, error: 'Failed to load hypervisors', open: 'Open in the inventory',
  },
}

const pct = (used, total) => (total > 0 ? Math.min(100, Math.round((used / total) * 100)) : null)
const tone = (p) => (p == null ? undefined : p >= 90 ? '#E24B4A' : p >= 80 ? '#EF9F27' : '#1668E3')
const isOn = (v) => /on|running/i.test(String(v?.power ?? ''))

/** 연결 하나의 요약 (시험 대상) */
export function hvSummary(c) {
  const m = c?.monitor
  if (!c?.ok || !m) return { id: c?.id, name: c?.name, kind: c?.type, ok: false, error: c?.error || null }
  const hosts = m.hosts ?? []
  const vms = (m.vms ?? []).filter((v) => !v.template)
  const ds = m.datastores ?? []
  const cpuUsed = hosts.reduce((s, h) => s + (h.cpuUsedMhz || 0), 0), cpuTotal = hosts.reduce((s, h) => s + (h.cpuTotalMhz || 0), 0)
  const memUsed = hosts.reduce((s, h) => s + (h.memUsedBytes || 0), 0), memTotal = hosts.reduce((s, h) => s + (h.memTotalBytes || 0), 0)
  const dsCap = ds.reduce((s, d) => s + (d.capacity || 0), 0), dsFree = ds.reduce((s, d) => s + (d.free || 0), 0)
  return {
    id: c.id, name: c.name, kind: c.type, ok: true, version: hosts[0]?.product || '',
    hosts: hosts.length, vmsOn: vms.filter(isOn).length, vms: vms.length,
    cpu: pct(cpuUsed, cpuTotal), mem: pct(memUsed, memTotal), storage: pct(dsCap - dsFree, dsCap),
    alarms: (m.alarms ?? []).filter((a) => !a.acknowledged).length,
    top: [...hosts].map((h) => ({ name: h.name, cpu: pct(h.cpuUsedMhz, h.cpuTotalMhz), mem: pct(h.memUsedBytes, h.memTotalBytes) }))
      .sort((a, b) => Math.max(b.cpu ?? 0, b.mem ?? 0) - Math.max(a.cpu ?? 0, a.mem ?? 0)).slice(0, 3),
  }
}

function Bar({ value }) {
  if (value == null) return <Typography sx={{ fontSize: '0.72rem', color: 'text.disabled' }}>—</Typography>
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
      <Box sx={{ flex: 1, height: 6, borderRadius: 3, bgcolor: 'action.hover', overflow: 'hidden' }}>
        <Box sx={{ width: `${value}%`, height: '100%', bgcolor: tone(value) }} />
      </Box>
      <Typography sx={{ fontSize: '0.72rem', fontWeight: 600, color: value >= 80 ? tone(value) : 'text.secondary', minWidth: 30, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{value}%</Typography>
    </Box>
  )
}

function Stat({ label, value, sub, color, c }) {
  return (
    <Box sx={{ flex: 1, minWidth: 0, px: 1.25, py: 0.75, borderRadius: 1, bgcolor: 'transparent' /* MOAVI: 안쪽 면 없음 */ }}>
      <Typography sx={{ fontSize: '0.68rem', color: 'text.secondary', fontWeight: 700, whiteSpace: 'nowrap' }}>{label}</Typography>
      <Typography sx={{ fontSize: '1.1rem', fontWeight: 800, lineHeight: 1.2, color }}>
        {value}{sub && <Box component='span' sx={{ fontSize: '0.7rem', fontWeight: 600, ml: 0.5, color: sub.color ?? 'text.secondary' }}>{sub.text}</Box>}
      </Typography>
    </Box>
  )
}

function MoaviHvWidget({ config, onUpdateSettings }) {
  const ko = !String(useLocale()).startsWith('en')
  const L = TEXT[ko ? 'ko' : 'en']
  const theme = useTheme()
  const c = widgetColors(theme.palette.mode === 'dark')
  const router = useRouter()
  const refreshInterval = useRefreshInterval(30000)
  const kind = KINDS.includes(config?.settings?.kind) ? config.settings.kind : 'all'
  const wide = Number(config?.w ?? 0) >= 6
  const { data, error, isLoading } = useSWRFetch(VMW_ALL_URL, { refreshInterval: hvRefresh(refreshInterval) })
  const rows = useMemo(() => (Array.isArray(data?.data) ? data.data : []).filter((x) => kind === 'all' || x.type === kind).map(hvSummary), [data, kind])
  // 아직 한 번도 못 읽은 연결 (관리 서버가 느림) — 끊긴 것과 다름
  const reading = (data?.reading ?? []).filter((x) => kind === 'all' || x.type === kind)
  const go = () => router.push('/infrastructure/inventory')

  if (isLoading && !data) return <Box sx={{ p: 2 }}><LinearProgress /></Box>
  if (error || data?.error) return <Box sx={{ p: 2, fontSize: '0.8rem', opacity: 0.7 }}>{L.error}</Box>

  const up = rows.filter((r) => r.ok)
  const down = rows.length - up.length
  const sum = (k) => up.reduce((s, r) => s + (r[k] || 0), 0)
  const single = kind !== 'all'
  const picker = (
    <Select size='small' variant='standard' disableUnderline value={kind} data-testid='hv-kind'
      onChange={(e) => onUpdateSettings?.({ ...(config?.settings || {}), kind: e.target.value })}
      onClick={(e) => e.stopPropagation()}
      sx={{ fontSize: '0.72rem', '& .MuiSelect-select': { py: 0.25, pl: 1, pr: '20px !important', borderRadius: 2, bgcolor: 'action.hover' } }}>
      <MenuItem value='all' sx={{ fontSize: '0.8rem' }}>{L.all}</MenuItem>
      {KINDS.map((k) => <MenuItem key={k} value={k} sx={{ fontSize: '0.8rem' }}>{META[k].short}</MenuItem>)}
    </Select>
  )

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1, p: 1.25, overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {single && <Box component='img' src={META[kind].logo} alt='' sx={{ width: 18, height: 18 }} />}
        <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, color: 'text.secondary', letterSpacing: 0.4 }}>{single ? META[kind].title : L.title}</Typography>
        <Box sx={{ flex: 1 }} />
        {picker}
      </Box>

      {reading.length > 0 && (
        <Typography noWrap data-testid='hv-reading' sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>{L.reading(reading.map((x) => x.name).join(', '))}</Typography>
      )}
      {!rows.length && reading.length ? <LinearProgress /> : !rows.length ? (
        <Box sx={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center', opacity: 0.75 }}>
          <i className='ri-server-line' style={{ fontSize: 28, opacity: 0.5 }} />
          <Typography sx={{ fontSize: '0.85rem', fontWeight: 600, mt: 0.5 }}>{single ? L.noneKind(META[kind].short) : L.none}</Typography>
          <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.noneHint}</Typography>
        </Box>
      ) : (
        <>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Stat c={c} label={L.conns} value={rows.length} sub={down ? { text: L.down(down), color: '#E24B4A' } : null} />
            <Stat c={c} label={L.hosts} value={sum('hosts')} />
            <Stat c={c} label={L.vmsOn} value={sum('vmsOn')} sub={{ text: `/ ${sum('vms')}` }} />
            <Stat c={c} label={L.alarms} value={sum('alarms')} color={sum('alarms') ? '#EF9F27' : undefined} />
          </Box>
          <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto' }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'minmax(110px,1.6fr) 44px 64px repeat(3, minmax(64px,1fr)) 40px', columnGap: 1, px: 0.5, py: 0.5, fontSize: '0.66rem', fontWeight: 700, color: 'text.secondary', position: 'sticky', top: 0, bgcolor: 'background.paper', zIndex: 1 }}>
              <span>{L.conn}</span><span>{L.hosts}</span><span>{L.vm}</span><span>{L.cpu}</span><span>{L.mem}</span><span>{L.storage}</span><span>{L.alarms}</span>
            </Box>
            {rows.map((r) => (
              <Tooltip key={r.id} title={L.open} placement='top-start' enterDelay={600}>
                <Box onClick={go} data-testid={`hv-row-${r.id}`} sx={{ display: 'grid', gridTemplateColumns: 'minmax(110px,1.6fr) 44px 64px repeat(3, minmax(64px,1fr)) 40px', columnGap: 1, alignItems: 'center', px: 0.5, py: 0.6, borderTop: '1px solid', borderColor: 'divider', cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' }, color: r.ok ? 'text.primary' : 'var(--mui-palette-error-main)' }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Box component='img' src={META[r.kind]?.logo || META.vmware.logo} alt='' sx={{ width: 16, height: 16, flexShrink: 0 }} />
                    <Box sx={{ minWidth: 0 }}>
                      <Typography noWrap sx={{ fontSize: '0.78rem', fontWeight: 700 }}>{r.name}</Typography>
                      <Typography noWrap sx={{ fontSize: '0.64rem', color: r.ok ? 'text.secondary' : 'var(--mui-palette-error-main)' }}>{r.ok ? (r.version || META[r.kind]?.title) : `${META[r.kind]?.short ?? ''} · ${L.unreachable}`}</Typography>
                    </Box>
                  </Box>
                  {r.ok ? (
                    <>
                      <Typography sx={{ fontSize: '0.78rem' }}>{r.hosts}</Typography>
                      <Typography sx={{ fontSize: '0.78rem', fontVariantNumeric: 'tabular-nums' }}>{r.vmsOn}/{r.vms}</Typography>
                      <Bar value={r.cpu} /><Bar value={r.mem} /><Bar value={r.storage} />
                      <Typography sx={{ fontSize: '0.78rem', fontWeight: r.alarms ? 700 : 400, color: r.alarms ? 'var(--mui-palette-warning-main)' : 'text.secondary' }}>{r.alarms}</Typography>
                    </>
                  ) : <Typography sx={{ gridColumn: '2 / -1', fontSize: '0.72rem' }} noWrap title={r.error || ''}>—</Typography>}
                </Box>
              </Tooltip>
            ))}
            {wide && up.length > 0 && (
              <Box sx={{ mt: 1, pt: 0.75, borderTop: '1px solid', borderColor: 'divider' }}>
                <Typography sx={{ fontSize: '0.66rem', fontWeight: 700, color: 'text.secondary', mb: 0.5 }}>{L.topHosts}</Typography>
                {up.flatMap((r) => r.top.map((h) => ({ ...h, conn: r.name }))).sort((a, b) => Math.max(b.cpu ?? 0, b.mem ?? 0) - Math.max(a.cpu ?? 0, a.mem ?? 0)).slice(0, 3).map((h) => (
                  <Box key={`${h.conn}/${h.name}`} sx={{ display: 'grid', gridTemplateColumns: 'minmax(110px,1.6fr) repeat(2, minmax(64px,1fr))', columnGap: 1, alignItems: 'center', py: 0.35 }}>
                    <Typography noWrap sx={{ fontSize: '0.74rem' }}>{h.name} <Box component='span' sx={{ color: 'text.secondary' }}>· {h.conn}</Box></Typography>
                    <Bar value={h.cpu} /><Bar value={h.mem} />
                  </Box>
                ))}
              </Box>
            )}
          </Box>
        </>
      )}
    </Box>
  )
}

export default React.memo(MoaviHvWidget)
