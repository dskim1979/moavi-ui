'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { useTranslations } from 'next-intl'
import { Box, Button, MenuItem, Select, TextField, Typography } from '@mui/material'

import { Panel, Summary, Tasks, stack, useCardLink, jumpTo, type Action } from '@/components/moavi/glance/Glance'
import { deviceLabel, deviceStatus } from '@/components/gpu/GpuInventoryPanel'
import { useGpuSeries, type GpuLatest, type GpuSeriesData } from '@/components/gpu/useGpuMetrics'
import { GPU_RANGES, readingPerDevice, type GpuRange, type VisibleGpuReading } from '@/lib/gpu/metricsShared'
import { fleetLoad, memoryPct, pressureOf, type GpuMetric } from '@/lib/gpu/pressure'
import type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'
import type { FleetScope } from '@/lib/gpu/fleet'
import { matchesSearch } from './GpuFilters'
import GpuLineChart from './GpuLineChart'
import GpuTileMap, { holderText, shortModel } from './GpuTileMap'
import { Spark } from './LoadKpis'

const chartGrid = { display: 'grid', gap: '16px', gridTemplateColumns: { xs: '1fr', md: 'repeat(2,minmax(0,1fr))' } }

// Keep one sample per physical device per bucket, preferring the host of a shared card.
export function gpuTrend(history: GpuSeriesData | null, scope: FleetScope) {
  if (!history || history.stepSeconds <= 0) return []
  type Point = GpuSeriesData['series'][number]['points'][number]
  const samples = new Map<number, Map<string, Point>>()
  for (const s of history.series) {
    if ((scope.connId && scope.connId !== s.connectionId) || (scope.node && scope.node !== s.node)) continue
    for (const p of s.points) {
      const bucket = samples.get(p.time) ?? new Map<string, Point>()
      const key = s.deviceKey ?? s.connectionId + '|' + s.target
      if (!bucket.has(key) || s.target.startsWith('node:')) bucket.set(key, p)
      samples.set(p.time, bucket)
    }
  }
  const rows = []
  for (let time = history.from; time < history.to; time += history.stepSeconds) {
    const values = [...(samples.get(time)?.values() ?? [])]
    const loads = values.filter(p => Number.isFinite(p.util))
    const memory = values.filter(p => p.mem_total > 0 && Number.isFinite(p.mem_used))
    const temp = values.filter(p => p.temp_max > 0)
    const power = values.filter(p => p.power > 0)
    rows.push({
      time,
      util: loads.length ? Math.round(loads.reduce((n, p) => n + p.util, 0) / loads.length) : null,
      memory: memory.length
        ? Math.round(
            memoryPct(
              memory.reduce((n, p) => n + p.mem_used, 0),
              memory.reduce((n, p) => n + p.mem_total, 0)
            )
          )
        : null,
      temp: temp.length ? Math.max(...temp.map(p => p.temp_max)) : null,
      power: power.length ? Math.round(power.reduce((n, p) => n + p.power, 0)) : null
    })
  }
  return rows
}

type Trend = ReturnType<typeof gpuTrend>
function TrendPanel({
  metric,
  range,
  setRange,
  rows,
  now,
  error
}: {
  metric: GpuMetric
  range: GpuRange
  setRange: (r: GpuRange) => void
  rows: Trend
  now: number | null
  error: string | null
}) {
  const t = useTranslations()
  const title = t('gpuGlance.' + metric)
  const unit = metric === 'temp' ? '°C' : metric === 'power' ? 'W' : '%'
  const color = { util: '#2576ed', memory: '#8855ef', temp: '#e44960', power: '#00988e' }[metric]
  return (
    <Panel
      title={title}
      icon={
        { util: 'ri-line-chart-line', memory: 'ri-ram-line', power: 'ri-flashlight-line', temp: 'ri-temp-hot-line' }[
          metric
        ]
      }
      hint={
        now != null && (
          <strong style={{ color }}>
            {now} {unit}
          </strong>
        )
      }
      actions={
        <Select
          inputProps={{ 'aria-label': title }}
          size='small'
          value={range}
          onChange={e => setRange(e.target.value as GpuRange)}
        >
          {Object.keys(GPU_RANGES).map(r => (
            <MenuItem key={r} value={r}>
              {t('gpu.load.ranges.' + r)}
            </MenuItem>
          ))}
        </Select>
      }
    >
      {rows.some(row => row[metric] != null) ? (
        <GpuLineChart
          embedded
          title={title}
          color={color}
          height={164}
          data={{ rows, series: [{ key: metric, label: title, colorIndex: 0 }] }}
          unit={unit}
          domain={unit === '%' ? [0, 100] : undefined}
          withDate={range === '7d' || range === '30d'}
        />
      ) : (
        <Typography color='text.secondary' align='center' sx={{ py: 6 }}>
          {error ? t('gpu.load.loadError') : t('moaviGlance.noData')}
        </Typography>
      )}
    </Panel>
  )
}

export function GpuFleet({
  report,
  readings,
  latest,
  scope,
  onSelect,
  children,
  attention,
  details,
  search,
  onSearch,
  notice, target, review
}: {
  target?:string | null
  review?:(id:string)=>void
  report: GpuReport
  readings: VisibleGpuReading[]
  latest: GpuLatest | null
  scope: FleetScope
  onSelect: (d: GpuReportDevice) => void
  children?: ReactNode
  attention?: ReactNode
  details?: ReactNode
  search?: string
  onSearch?: (v: string) => void
  notice?: ReactNode
}) {
  const t = useTranslations()
  const tr = useTranslations('gpuGlance')
  useCardLink(target)
  const [local, setLocal] = useState('')
  const q = search ?? local
  const change = onSearch ?? setLocal
  const [model, setModel] = useState(false)
  const [more, setMore] = useState(false)
  const [range, setRange] = useState<GpuRange>('6h')
  const [memRange, setMemRange] = useState<GpuRange>('6h')
  const [extraRange, setExtraRange] = useState<GpuRange>('6h')
  const enabled = !!latest?.enabled && latest.configured
  const history = useGpuSeries(range, enabled)
  const memHistory = useGpuSeries(memRange, enabled && memRange !== range)
  const extraHistory = useGpuSeries(extraRange, enabled && more && extraRange !== range && extraRange !== memRange)
  const source = (r: GpuRange) => (r === range ? history : r === memRange ? memHistory : extraHistory)
  const data = source(memRange).data
  const extra = source(extraRange).data
  const trend = useMemo(() => gpuTrend(history.data, scope), [history.data, scope])
  const memTrend = useMemo(
    () => (data === history.data ? trend : gpuTrend(data, scope)),
    [data, scope, trend, history.data]
  )
  const extraTrend = useMemo(() => (more ? gpuTrend(extra, scope) : []), [more, extra, scope])
  const cards = report.devices.filter(d => d.kind === 'gpu')
  const matched = !q ? cards : cards.filter(d =>
    matchesSearch(
      q,
      deviceLabel(d),
      d.node,
      d.connectionName,
      d.slot,
      ...d.vms.filter(v => !v.hidden).flatMap(v => [v.vmName, v.vmid]),
      ...report.allocations.filter(a => a.deviceKey === d.key && !a.hidden).map(a => a.pool)
    )
  )
  const perDevice = readingPerDevice(enabled ? readings : [])
  const samples = [...perDevice.values(), ...(enabled ? readings.filter(r => !r.deviceKey) : [])]
  const thresholds = latest?.thresholds
  const fleet = thresholds && samples.length ? fleetLoad(samples, thresholds) : null
  const temps = samples.filter(r => r.temp > 0).map(r => r.temp)
  const max = temps.length ? Math.max(...temps) : null
  const load = fleet ? Math.round(fleet.avgUtil) : null
  const power = fleet && fleet.power > 0 ? Math.round(fleet.power) : null
  const count = (value: string) => cards.filter(d => deviceStatus(d) === value).length
  const tasks: Action[] = []
  const pairs = cards.map(device => ({ device, r: perDevice.get(device.key) }))
  for (const type of ['hot', 'memory', 'idle', 'busy'] as const) {
    if (tasks.length >= 3) break
    const match = pairs.find(({ device, r }) => {
      if (type === 'idle')
        return device.vms.some(v => !v.hidden && v.vmStatus === 'stopped') && deviceStatus(device) === 'allocated'
      if (!r || !thresholds) return false
      const pressure = pressureOf(r, thresholds)
      return type === 'hot'
        ? pressure.hot || r.thermal_slow
        : type === 'memory'
          ? pressure.memoryPressure
          : pressure.saturated
    })
    if (!match) continue
    const { device, r } = match
    const stopped = type==='idle' ? device.vms.find(v=>!v.hidden && v.vmStatus==='stopped') : null
    const name = stopped?.vmName || holderText(device, count => t('gpu.tiles.vgpus', { count })) || shortModel(device)
    const text =
      type === 'hot'
        ? r?.temp
          ? r.temp + ' °C'
          : t('gpu.load.throttledThermal')
        : type === 'memory'
          ? tr('memoryAlert', { value: Math.round(memoryPct(r!.mem_used, r!.mem_total)) })
          : type === 'idle'
            ? tr('idle')
            : tr('busy', { value: r!.util })
    tasks.push({
      label: text,
      note: name + ' · ' + device.node,
      icon: { hot: 'ri-temp-hot-line', memory: 'ri-ram-line', idle: 'ri-pause-line', busy: 'ri-pulse-line' }[type],
      tone: type === 'hot' ? 'red' : type === 'idle' ? 'purple' : 'amber',
      action: stopped?.vmid && review ? tr('review') : t('moaviGlance.view'),
      onClick: () => {
        if(stopped?.vmid && review) { review(stopped.vmid); jumpTo('workloads') }
        else onSelect(device)
      }
    })
  }
  const spark = (field: 'util' | 'power') => (
    <Box sx={{ width: 64, ml: 'auto', mr: 2 }}>
      <Spark field={field} color={field === 'util' ? '#008b83' : '#287aff'} data={trend} />
    </Box>
  )
  const hint = fleet && thresholds && (
    <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
      {(
        [
          ['saturated', fleet.saturated, thresholds.util_pct + '%'],
          ['memory-pressure', fleet.memoryPressure, thresholds.memory_pct + '%'],
          ['throttled', fleet.hotOrThrottled, thresholds.temp_c + '°C']
        ] as const
      ).map(([id, n, limit]) => (
        <span
          key={id}
          data-testid={'gpu-load-' + id}
          title={t('gpu.load.ofMeasured', { count: fleet.gpus }) + ' · ' + limit}
        >
          {tr(id)} {n}
          <span style={{ position: 'absolute', clipPath: 'inset(50%)' }}>
            {t('gpu.load.ofMeasured', { count: fleet.gpus })}
          </span>
        </span>
      ))}
    </Box>
  )
  return (
    <Box sx={stack} data-testid='gpu-load'>
      <Summary
        items={[
          {
            label: tr('physical'),
            icon: 'ri-cpu-line',
            tone: 'blue',
            value: cards.length,
            unit: tr('unit'),
            note: tr('held', { used: count('inUse'), held: count('allocated'), free: count('free') })
          },
          {
            label: tr('avg'),
            icon: 'ri-pulse-line',
            tone: 'green',
            value: load,
            unit: '%',
            note: t('gpu.load.gpusRead', { count: samples.length }),
            testId: 'gpu-load-util',
            extra: spark('util')
          },
          {
            label: tr('vram'),
            icon: 'ri-ram-line',
            tone: 'purple',
            value: fleet?.memoryTotal ? Number((fleet.memoryUsed / 1024).toFixed(1)) : null,
            unit: 'GiB',
            note: fleet?.memoryTotal ? tr('capacity', { size: Number((fleet.memoryTotal / 1024).toFixed(1)) }) : null
          },
          {
            label: tr('power'),
            icon: 'ri-flashlight-line',
            tone: 'blue',
            value: power,
            unit: 'W',
            note: tr('sum'),
            extra: spark('power')
          },
          {
            label: tr('temp'),
            icon: 'ri-temp-hot-line',
            tone: max && thresholds && max >= thresholds.temp_c ? 'red' : 'green',
            value: max,
            unit: '°C',
            note: fleet && thresholds ? tr('hot', { count: fleet.hot, limit: thresholds.temp_c }) : null
          }
        ]}
      />
      <Tasks items={tasks} />
      {notice}
      <Panel
        title={tr('map')}
        icon='ri-grid-line'
        hint={hint}
        actions={
          <>
            <TextField
              type='search'
              size='small'
              inputProps={{ 'aria-label': tr('find') }}
              placeholder={tr('find')}
              value={q}
              onChange={e => change(e.target.value)}
              sx={{ width: 205 }}
            />
            <Select
              size='small'
              inputProps={{ 'aria-label': tr('map') }}
              value={model ? 'model' : 'node'}
              onChange={e => setModel(e.target.value === 'model')}
            >
              <MenuItem value='node'>{tr('nodes')}</MenuItem>
              <MenuItem value='model'>{tr('models')}</MenuItem>
            </Select>
            {attention}
          </>
        }
      >
        {details}
        {matched.length ? (
          <GpuTileMap
            byModel={model}
            report={{ ...report, devices: matched }}
            readings={enabled ? readings : []}
            thresholds={thresholds}
            onSelect={onSelect}
          />
        ) : (
          <Box sx={{ p: 4 }}>
            {t('gpu.page.noMatch')} <Button onClick={() => change('')}>{t('moaviGlance.reset')}</Button>
          </Box>
        )}
      </Panel>
      {enabled && (
        <Box sx={chartGrid}>
          <TrendPanel metric='util' range={range} setRange={setRange} rows={trend} now={load} error={history.error} />
          <TrendPanel
            metric='memory'
            range={memRange}
            setRange={setMemRange}
            rows={memTrend}
            now={fleet?.memoryTotal ? Math.round(fleet.memoryPct) : null}
            error={source(memRange).error}
          />
        </Box>
      )}
      {children}
      {enabled && (
        <Panel title={tr('more')} icon='ri-flashlight-line' open={more} toggle={() => setMore(!more)}>
          <Box sx={{ ...chartGrid, p: 3 }}>
            {(['temp', 'power'] as const).map(metric => (
              <TrendPanel
                key={metric}
                metric={metric}
                range={extraRange}
                setRange={setExtraRange}
                rows={extraTrend}
                now={metric === 'temp' ? max : power}
                error={source(extraRange).error}
              />
            ))}
          </Box>
        </Panel>
      )}
    </Box>
  )
}
