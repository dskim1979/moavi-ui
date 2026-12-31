'use client'

import { useMemo } from 'react'

import { useTranslations } from 'next-intl'
import { Box, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import { GuestGlyph, NodeGlyph, deviceLabel, deviceStatus } from '@/components/gpu/GpuInventoryPanel'
import GpuVendorLogo, { gpuVendor } from '@/components/gpu/GpuVendorLogo'
import { readingPerDevice, type VisibleGpuReading } from '@/lib/gpu/metricsShared'
import { memoryPct, pressureOf, type GpuPressure, type GpuThresholds } from '@/lib/gpu/pressure'
import type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'

/** Temperature as a share of its scale: 30 °C (cold) to the operator's threshold + 10. */
export function tempPct(temp: number, t: GpuThresholds): number {
  return ((temp - 30) / Math.max(1, t.temp_c + 10 - 30)) * 100
}

type Group = {
  key: string
  cluster: string
  node: string
  online: boolean | null
  tiles: Array<{ device: GpuReportDevice; reading: VisibleGpuReading | null }>
}

function groups(report: GpuReport, readings: VisibleGpuReading[], byModel: boolean): Group[] {
  const byDevice = readingPerDevice(readings)
  const online = new Map(report.nodes.map(n => [`${n.connId}|${n.node}`, n.online]))
  const out = new Map<string, Group>()
  for (const d of report.devices) {
    if (d.kind !== 'gpu') continue
    const key = byModel ? shortModel(d) : `${d.connId}|${d.node}`
    const g = out.get(key) ?? {
      key,
      cluster: d.connectionName,
      node: d.node,
      online: online.get(key) ?? null,
      tiles: []
    }
    g.tiles.push({ device: d, reading: byDevice.get(d.key) ?? null })
    out.set(key, g)
  }
  return [...out.values()].sort((a, b) => a.cluster.localeCompare(b.cluster) || a.node.localeCompare(b.node))
}

export default function GpuTileMap({ report, readings, thresholds, onSelect, byModel=false }: {
  report: GpuReport
  readings: VisibleGpuReading[]
  thresholds?: GpuThresholds
  byModel?: boolean
  onSelect?: (device: GpuReportDevice) => void
}) {
  const grouped = useMemo(() => groups(report, readings, byModel), [report, readings, byModel])
  return (
    <Box data-testid='gpu-card-map' sx={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(320px,100%),1fr))',gap:'16px',p:'14px 18px'}}>
      {grouped.map(g => (
        <Box key={g.key} data-testid='gpu-server'
          sx={{display:'flex',flexDirection:'column',gap:'9px',minWidth:0,bgcolor:'background.paper' /* MOAVI: 카드 바탕 통일 */}}>
          {byModel ? <strong>{g.key}</strong> : <GroupTitle cluster={g.cluster} node={g.node} online={g.online} />}
          {g.tiles.map(({ device, reading }) => (
            <GpuCard key={device.key} device={device} reading={reading} byModel={byModel}
              thresholds={thresholds ?? {util_pct:90, memory_pct:90, temp_c:85}} onSelect={onSelect} />
          ))}
        </Box>
      ))}
    </Box>
  )
}

/** The cluster, then the node with its Proxmox glyph and state dot, as everywhere else. */
function GroupTitle({ cluster, node, online }: { cluster: string; node: string; online: boolean | null }) {
  const theme = useTheme()
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.75, bgcolor: 'action.hover' }}>
      <i className='ri-server-line' style={{ fontSize: '0.9rem', opacity: 0.7 }} aria-hidden />
      <Typography variant='caption' color='text.secondary' sx={{ fontWeight: 600 }}>
        {cluster}
      </Typography>
      <Typography variant='caption' color='text.disabled'>
        ·
      </Typography>
      <NodeGlyph online={online} dark={theme.palette.mode === 'dark'} dotBorder={theme.palette.background.paper} />
      <Typography variant='caption' color='text.secondary' sx={{ fontWeight: 600 }}>
        {node}
      </Typography>
    </Box>
  )
}

/** "GA102GL [RTX A5000]" reads "RTX A5000": the marketing name PVE puts in brackets. */
export function shortModel(
  device: Pick<GpuReportDevice, 'deviceName' | 'vendorName' | 'vendorId' | 'deviceId'>
): string {
  const name = device.deviceName ?? ''
  const bracket = /\[([^[\]]+)\]/.exec(name)
  return bracket ? bracket[1] : name || deviceLabel(device)
}

type Level = 'normal' | 'warning' | 'error'

/** Under 20 points from the threshold: normal; then warning; at or past it: error. */
export function barLevel(pct: number, threshold: number): Level {
  if (pct >= threshold) return 'error'
  return pct >= threshold - 20 ? 'warning' : 'normal'
}

/** The worst state of a card: heat first, then load and memory, then a slowdown. */
export function cardLevel(p: GpuPressure | null, thermal: boolean): Level | null {
  if (!p) return null
  if (p.hot || thermal) return 'error'
  if (p.saturated || p.memoryPressure) return 'warning'
  return null
}

/** One reading of a GPU line: its bar, then its value. */
function Bar({
  label,
  pct,
  text,
  level,
  testId
}: {
  label: string
  pct: number | null
  text: string
  level: Level
  testId: string
}) {
  const color = level === 'error' ? 'error.main' : level === 'warning' ? 'warning.main' :
    testId.endsWith('temp') ? 'success.main' : testId.endsWith('memory') ? 'secondary.main' : 'primary.main'
  return (
    <Box data-testid={testId} sx={{minWidth:0}}>
      <Box sx={{display:'flex',alignItems:'center',justifyContent:'space-between',gap:1,flexWrap:'wrap',mb:1}}>
        <Typography variant='caption' color='text.secondary'>{label}</Typography>
        <Typography variant='body2' sx={{fontWeight:700,color}}>{text}</Typography>
      </Box>
      <Box sx={{height:6,borderRadius:3,bgcolor:'action.hover'}}>
        <Box sx={{height:'100%',borderRadius:3,width:Math.min(100,Math.max(0,pct??0))+'%',bgcolor:color,backgroundImage:'linear-gradient(90deg,#ffffff55,transparent)'}}/>
      </Box>
    </Box>
  )
}

/**
 * Who holds a card, in a few words: the number of running vGPUs of a card in
 * vGPU mode, otherwise the VM (a running one first). Null when nobody does.
 */
export function holderText(device: GpuReportDevice, vgpus: (count: number) => string): string | null {
  // MOAVI: SR-IOV 가 아닌 mdev vGPU(P100 등)도 여러 VM 이 나눠 쓰므로 VM 하나 이름이 아니라 vGPU 수로
  if (device.vgpu?.mode === 'sriov' || device.vms.some(x => x.mdev)) return vgpus(device.vms.filter(x => x.mdev && x.vmStatus === 'running').length)
  const holder = holderVm(device)
  return holder ? `${holder.vmName ?? ''} #${holder.vmid}` : null
}

/** The VM that holds a whole card, a running one first; null for a card in vGPU mode or a free one. */
function holderVm(device: GpuReportDevice): GpuReportDevice['vms'][number] | null {
  if (device.vgpu?.mode === 'sriov' || device.vms.some(x => x.mdev)) return null
  return device.vms.find(x => x.vmStatus === 'running' && !x.hidden) ?? device.vms.find(x => !x.hidden) ?? null
}

/** Enter and Space open the detail, as a click does. */
const pressable = (open: (() => void) | undefined) =>
  open
    ? {
        role: 'button',
        tabIndex: 0,
        onClick: open,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            open()
          }
        }
      }
    : {}

function GpuCard({
  byModel,
  device,
  reading,
  thresholds,
  onSelect
}: {
  byModel:boolean
  device: GpuReportDevice
  reading: VisibleGpuReading | null
  thresholds: GpuThresholds
  onSelect?: (device: GpuReportDevice) => void
}) {
  const t = useTranslations('gpu')
  const theme = useTheme()
  const tr = useTranslations('gpuGlance')
  const status = deviceStatus(device)
  // A card in vGPU mode is shared: it shows how many vGPUs run on it.
  const holder = holderText(device, count => t('tiles.vgpus', { count }))
  const p = reading ? pressureOf(reading, thresholds) : null
  const level = cardLevel(p, !!reading?.thermal_slow)
  const accent =
    level === 'error'
      ? theme.palette.error.main
      : level === 'warning'
        ? theme.palette.warning.main
        : theme.palette.primary.main
  // The status in the theme's own colours (the inventory list keeps its fixed ones).
  const dot = {
    free: theme.palette.success.main,
    allocated: theme.palette.warning.main,
    inUse: theme.palette.primary.main,
    console: theme.palette.text.disabled
  }[status]
  const mem = reading ? memoryPct(reading.mem_used, reading.mem_total) : null
  const temp = reading?.temp ? tempPct(reading.temp, thresholds) : null
  const tempThresholdPct = tempPct(thresholds.temp_c, thresholds)
  // Saturation and full memory warn, heat is an error, a power cap is only
  // information: an AI load runs at its limit.
  type Flag = { text: string; tone: 'warning' | 'error' | 'info' }
  const flags: Flag[] = p
    ? ([
        p.saturated && { text: t('load.saturated'), tone: 'warning' },
        p.memoryPressure && { text: t('load.memoryPressure'), tone: 'warning' },
        p.hot && { text: t('load.hot'), tone: 'error' },
        p.throttled &&
          (reading?.thermal_slow
            ? { text: t('load.throttledThermal'), tone: 'error' }
            : { text: t('load.throttledPower'), tone: 'info' })
      ].filter(Boolean) as Flag[])
    : []

  return (
    <Box
      data-testid='gpu-card'
      data-measured={reading ? 'true' : 'false'}
      aria-label={onSelect ? t('tiles.openDetail', { gpu: shortModel(device) }) : undefined}
      {...pressable(onSelect && (() => onSelect(device)))}
      sx={{
        cursor: onSelect ? 'pointer' : 'default',
        display: 'grid', gap: '9px', minWidth: 0, border:1, borderColor:level==='error'?accent:'divider',
        bgcolor:alpha(accent,.025), p:'11px 13px',borderRadius:'10px',
        '&:hover, &:focus-visible': { bgcolor: 'action.hover', outline: '2px solid', outlineColor: accent }
      }}
    >
      <Box sx={{display:'flex',alignItems:'center',gap:1,flexWrap:'wrap'}}>
        <GpuVendorLogo vendor={gpuVendor(device)} size={18} />
        <Tooltip title={deviceLabel(device)+' · '+device.id}><strong>{byModel ? device.node : shortModel(device)}</strong></Tooltip>
        <Typography variant='caption' color='text.secondary'>{byModel ? device.connectionName : reading?.mem_total ? Math.round(reading.mem_total/1024)+' GiB' : ''} · {device.slot.replace(/^0000:/,'')}</Typography>
        <Box sx={{ml:'auto',fontSize:12,fontWeight:650,color:dot,bgcolor:alpha(dot,.1),px:2,py:0.5,borderRadius:1}}>
          {device.vgpu?.mode==='sriov'||device.vms.some(x=>x.mdev)?'vGPU':status==='inUse'?tr('pass'):status==='allocated'&&device.vms.every(v=>v.vmStatus==='stopped')?tr('allocated'):t('status.'+status)}
        </Box>
      </Box>
      <Box sx={{display:'grid',gridTemplateColumns:'repeat(3,minmax(0,1fr))',gap:3}}>
      <Bar
        testId='gpu-card-util'
        label={t('tiles.util')}
        pct={reading ? reading.util : null}
        text={reading ? `${Math.round(reading.util)} %` : '-'}
        level={reading ? barLevel(reading.util, thresholds.util_pct) : 'normal'}
      />
      <Bar
        testId='gpu-card-memory'
        label='VRAM'
        pct={mem}
        text={mem===null || !reading?.mem_total ? '—' : Math.round(mem)+' %'}
        level={mem !== null ? barLevel(mem, thresholds.memory_pct) : 'normal'}
      />
      <Bar
        testId='gpu-card-temp'
        label={t('tiles.temp')}
        pct={temp}
        text={reading?.temp ? `${Math.round(reading.temp)} °C` : '-'}
        level={temp !== null ? barLevel(temp, tempThresholdPct) : 'normal'}
      />
      </Box>
      <Box sx={{display:'flex',alignItems:'center',gap:1,flexWrap:'wrap'}}>
        {holderVm(device) && <GuestGlyph status={holderVm(device)!.vmStatus} dotBorder={theme.palette.background.paper} />}
        <Typography variant='caption' color='text.secondary'>{holder ?? (device.vms.length ? t('status.'+status) : t('tiles.noVm'))}</Typography>
        <Typography variant='caption' color='text.secondary' sx={{ml:'auto'}}>
          {reading?.power ? Math.round(reading.power)+' W' : t('tiles.notMeasured')}
        </Typography>
      </Box>
      <Box sx={{ display: flags.length?'flex':'none', flexWrap:'wrap', gap: 0.75, minWidth: 0 }}>
        {flags.map(f => {
          const color =
            f.tone === 'error'
              ? theme.palette.error.main
              : f.tone === 'warning'
                ? theme.palette.warning.main
                : theme.palette.text.secondary
          return (
            <Box
              key={f.text}
              data-tone={f.tone}
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 0.25,
                px: 0.75,
                borderRadius: 1,
                bgcolor: alpha(color, 0.14),
                color,
                flexShrink: 0
              }}
            >
              <i
                className={f.tone === 'info' ? 'ri-flashlight-line' : 'ri-error-warning-line'}
                style={{ fontSize: '0.75rem' }}
                aria-hidden
              />
              <Typography variant='caption' noWrap sx={{ color: 'inherit', fontWeight: 600, lineHeight: 1.6 }}>
                {f.text}
              </Typography>
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}
