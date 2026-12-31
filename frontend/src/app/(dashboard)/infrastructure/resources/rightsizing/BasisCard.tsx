'use client'

// MOAVI 줄일 수 있는 VM — 고른 VM 의 판단 근거: 기간 사용 그래프(1시간마다 평균·최대) + 할당·권장·판단 값 선 + 계산식
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/resources/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { Box, Button, Card, Stack, ToggleButton, ToggleButtonGroup, Typography, useTheme } from '@mui/material'
import { Area, ComposedChart, Line, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts'

import ChartContainer from '@/components/ChartContainer'
import { GiB, statName, type RsPolicy, type RsVm } from '@/lib/moavi/rightsizing/model'

type Point = { t: number; cpuAvg: number | null; cpuMax: number | null; memAvg: number | null; memMax: number | null }

export default function BasisCard({ vm, policy, history, en, onOpenVm }: {
  vm: RsVm | null
  policy: RsPolicy | null
  history: boolean
  en: boolean
  onOpenVm: (vm: RsVm) => void
}) {
  const theme = useTheme()
  const lbl = (ko: string, eng: string) => (en ? eng : ko)
  const [res, setRes] = useState<'mem' | 'cpu'>('mem')
  const [points, setPoints] = useState<Point[]>([])

  useEffect(() => {
    setPoints([])
    if (!vm || !policy || !history) return
    const q = new URLSearchParams({ series: '1', connId: vm.connId, vmid: vm.vmid, node: vm.node, type: vm.type || 'qemu', days: String(policy.days) })
    let live = true
    fetch(`/api/v1/moavi/rightsizing?${q}`, { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .then(j => { if (live && j?.points) setPoints(j.points) })
      .catch(() => undefined)
    return () => { live = false }
  }, [vm, policy, history])

  const mem = res === 'mem'
  const alloc = vm ? (mem ? vm.memBytes : vm.cpus) : 0
  const pct = (v: number | null | undefined) => (v === null || v === undefined || !(alloc > 0) ? null : Math.round((v / alloc) * 1000) / 10)
  const chart = useMemo(() => points.map(p => ({ t: p.t, avg: pct(mem ? p.memAvg : p.cpuAvg), max: pct(mem ? p.memMax : p.cpuMax) })), [points, mem, alloc]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!vm || !policy) {
    return <Card variant="outlined" sx={{ p: 3, borderRadius: 1.5, color: 'text.secondary', textAlign: 'center' }}>{lbl('VM 을 고르면 판단 근거가 나옵니다.', 'Pick a VM to see why.')}</Card>
  }

  const used = mem ? vm.memUsed : vm.cpuUsed
  const usedPct = pct(used)
  const rec = mem ? vm.recMemGiB : vm.recCpu
  const recPct = pct(mem ? vm.recMemGiB * GiB : vm.recCpu)
  const peak = mem ? vm.memMax : vm.cpuMax
  const peakAt = mem ? vm.memMaxAt : vm.cpuMaxAt
  const peakPct = pct(peak)
  const head = mem ? policy.memHeadroom : policy.cpuHeadroom
  const unit = mem ? 'GB' : 'vCPU'
  const allocShown = mem ? Math.max(1, Math.round(vm.memBytes / GiB)) : vm.cpus
  const usedShown = used === null ? null : mem ? used / GiB : used
  const save = mem ? vm.saveMemGiB : vm.saveCpu
  const basis = history ? lbl(`${policy.days}일 ${policy.stat === 'p95' ? 'p95' : statName(policy.stat, false)}`, `${policy.days}-day ${policy.stat === 'p95' ? 'p95' : statName(policy.stat, true)}`) : lbl('지금', 'Current')
  const when = (ms: number | null) => (ms ? new Intl.DateTimeFormat(en ? 'en' : 'ko', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(ms) : '')
  const fmt = (n: number) => n.toLocaleString(en ? 'en' : 'ko', { maximumFractionDigits: 2 })
  const c = mem ? '#7c4dff' : '#2563eb'
  const over = peak !== null && peak > (mem ? vm.recMemGiB * GiB : vm.recCpu)

  return (
    <Card variant="outlined" sx={{ borderRadius: 1.5 }}>
      <Stack direction="row" alignItems="center" gap={1} sx={{ px: 2, height: 50, borderBottom: 1, borderColor: 'divider' }}>
        <i className="ri-line-chart-line" style={{ color: 'var(--mui-palette-primary-main)' }} />
        <Typography sx={{ fontWeight: 800 }} noWrap>{vm.name}</Typography>
        <Typography variant="caption" color="text.secondary">{lbl('판단 근거', 'Why')}</Typography>
        <Box sx={{ flex: 1 }} />
        <Button size="small" onClick={() => onOpenVm(vm)} endIcon={<i className="ri-external-link-line" />}>{lbl('VM 상세', 'VM details')}</Button>
      </Stack>
      <Box sx={{ p: 2 }}>
        <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
          <Typography sx={{ fontWeight: 700, fontSize: 13 }}>{history ? lbl(`최근 ${policy.days}일 사용률`, `Last ${policy.days} days`) : lbl('사용 기록 없음', 'No usage history')}</Typography>
          <Box sx={{ flex: 1 }} />
          <ToggleButtonGroup size="small" exclusive value={res} onChange={(_e, v) => v && setRes(v)} sx={{ height: 26 }}>
            <ToggleButton value="mem" sx={{ textTransform: 'none', fontSize: 12 }}>{lbl('메모리', 'Memory')}</ToggleButton>
            <ToggleButton value="cpu" sx={{ textTransform: 'none', fontSize: 12 }}>CPU</ToggleButton>
          </ToggleButtonGroup>
        </Stack>
        {history && (
          <>
            <Stack direction="row" gap={1.5} sx={{ fontSize: 11, color: 'text.secondary', mb: 0.5, flexWrap: 'wrap' }}>
              <span style={{ color: c }}>━ {lbl('평균', 'average')}</span><span style={{ color: c, opacity: 0.5 }}>▒ {lbl('최대', 'peak')}</span>
              <span>┅ {lbl('할당', 'allocated')} {allocShown} {unit}</span><span style={{ color: '#16a34a' }}>┅ {lbl('권장', 'advised')} {rec} {unit}</span>
              {usedPct !== null && <span style={{ color: '#d97706' }}>┅ {basis} {usedPct}%</span>}
            </Stack>
            {chart.length ? (
              <ChartContainer height={150}>
                <ComposedChart data={chart} margin={{ top: 6, right: 8, left: -18, bottom: 0 }}>
                  <XAxis dataKey="t" type="number" domain={['dataMin', 'dataMax']} tick={{ fontSize: 10, fill: theme.palette.text.secondary }}
                    tickFormatter={v => new Intl.DateTimeFormat(en ? 'en' : 'ko', { timeZone: 'Asia/Seoul', month: '2-digit', day: '2-digit' }).format(v)} />
                  <YAxis domain={[0, 100]} ticks={[0, 50, 100]} tick={{ fontSize: 10, fill: theme.palette.text.secondary }} unit="%" />
                  <Tooltip labelFormatter={v => when(Number(v))} formatter={(v: any, n: any) => [`${v}%`, n === 'avg' ? lbl('평균', 'average') : lbl('최대', 'peak')]} />
                  <Area dataKey="max" stroke="none" fill={c} fillOpacity={0.15} isAnimationActive={false} connectNulls />
                  <Line dataKey="avg" stroke={c} dot={false} strokeWidth={1.4} isAnimationActive={false} connectNulls />
                  <ReferenceLine y={100} stroke={theme.palette.text.secondary} strokeDasharray="4 3" />
                  {recPct !== null && <ReferenceLine y={recPct} stroke="#16a34a" strokeDasharray="5 3" />}
                  {usedPct !== null && <ReferenceLine y={usedPct} stroke="#d97706" strokeDasharray="2 3" />}
                </ComposedChart>
              </ChartContainer>
            ) : <Box sx={{ height: 150, display: 'grid', placeItems: 'center', color: 'text.secondary', fontSize: 13 }}>{lbl('그래프를 읽는 중이거나 기록이 없습니다.', 'Loading, or no history.')}</Box>}
            {peakPct !== null && (
              <Stack direction="row" sx={{ mt: 0.5, fontSize: 12 }}>
                <span>{lbl('최대', 'Peak')} <b>{peakPct}%</b> · {when(peakAt)}</span>
                <Box sx={{ flex: 1 }} />
                {over && vm.status === 'adjust' && <Typography variant="caption" sx={{ color: 'warning.main' }}><i className="ri-alert-line" /> {lbl('최대 부하가 권장량을 넘음 — 줄이기 전에 확인', 'Peak exceeds the advised size — check before resizing')}</Typography>}
              </Stack>
            )}
          </>
        )}
        <Box sx={{ mt: 1.5, p: 1.5, borderRadius: 1.5, bgcolor: 'action.hover', fontSize: 13 }}>
          {usedShown === null ? lbl('판단할 사용량이 없습니다.', 'No usage to judge.') : (
            <>
              <Stack direction="row" gap={1} alignItems="baseline" flexWrap="wrap">
                <b>{basis} {mem ? lbl('메모리', 'memory') : 'CPU'} {usedPct ?? '—'}%</b>
                <span>→ <b style={{ color: '#16a34a' }}>{lbl('권장', 'advised')} {rec} {unit}</b></span>
                <Box sx={{ flex: 1 }} />
                {save > 0 && <b style={{ color: c }}>{save} {unit} {lbl('회수', 'saved')}</b>}
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {`${fmt(usedShown)} ${unit} × ${(1 + head / 100).toFixed(2)} (${lbl('여유', 'headroom')} ${head}%) = ${fmt(usedShown * (1 + head / 100))} → ${rec} ${unit} (${lbl('올림', 'rounded up')}${rec === allocShown ? lbl(', 할당 이하', ', at most allocated') : ''})`}
              </Typography>
            </>
          )}
        </Box>
      </Box>
    </Card>
  )
}
