'use client'

import { useMemo, useState, type ReactNode } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import { Alert, Box, Button, Chip, LinearProgress, Typography } from '@mui/material'

import { useGpuLatest, GpuReadings } from '@/components/gpu/useGpuMetrics'
import type { FleetScope } from '@/lib/gpu/fleet'
import { getDateLocale } from '@/lib/i18n/date'
import { readingPerDevice } from '@/lib/gpu/metricsShared'
import type { GpuReport, GpuReportDevice } from '@/lib/gpu/report'

import GpuDetailDialog from './GpuDetailDialog'
import { GpuFleet } from './GpuFleet'

const inScope = (scope: FleetScope, connId: string, node: string) =>
  (!scope.connId || connId === scope.connId) && (!scope.node || node === scope.node)

/**
 * Load and pressure of the GPUs (#672) within the page filters: what they do
 * now, one card per GPU; a click opens its detail and history. Readings come
 * from inside the opted-in VMs (passthrough) or from the opted-in hosts;
 * nothing is read until an administrator opts targets in.
 */
export default function LoadDashboard({
  report,
  scope = {},
  onConfigure, ...props
}: {
  target?:string | null; review?:(id:string)=>void
  attention?:ReactNode; details?:ReactNode; children?:ReactNode; search?:string; onSearch?:(value:string)=>void
  report: GpuReport
  scope?: FleetScope
  onConfigure?: () => void
}) {
  const t = useTranslations('gpu.load')
  const locale = getDateLocale(useLocale())
  const latest = useGpuLatest()
  const l = latest.data
  const [selected, setSelected] = useState<GpuReportDevice | null>(null)

  const gpus = useMemo(() => (l?.gpus ?? []).filter(g => inScope(scope, g.connection_id, g.node)), [l, scope])
  const lastAt = l?.at && !l.at.startsWith('0001') ? new Date(l.at) : null
  const failing = l?.probes.filter(p => p.status !== 'ok' && p.status !== 'not_running' && inScope(scope, p.connection_id, p.node ?? '')).length
  const notice = latest.error ? <Alert severity='warning'>{t(latest.error === 'orchestrator_unavailable' ? 'orchestratorUnavailable' : 'loadError')}</Alert>
    : !l ? <LinearProgress />
    : !l.configured || !l.enabled ? (
      <Alert severity='info' data-testid='gpu-load-unconfigured'
        action={onConfigure && <Button size='small' onClick={onConfigure}>{t('configure')}</Button>}>
        {!l.enabled ? t('disabled') : t('notConfigured')}
      </Alert>
    ) : (lastAt || failing) ? (
      <Box sx={{display:'flex',gap:2,alignItems:'center'}}>
        {!!failing && <Chip size='small' color='warning' variant='outlined' label={t('probesFailing',{count:failing})} onClick={onConfigure}/>}
        {lastAt && <Typography variant='caption' color='text.secondary'>{t('lastReading',{time:lastAt.toLocaleTimeString(locale,locale==='ko-KR'?{hourCycle:'h23'}:undefined)})}</Typography>}
      </Box>
    ) : null
  if (!l && latest.loading) return <LinearProgress />
  return (
    <GpuReadings.Provider value={latest}>
      <GpuFleet report={report} readings={gpus} latest={l} scope={scope} notice={notice} onSelect={setSelected} {...props}/>
      <GpuDetailDialog device={selected} reading={selected && l?.enabled && l.configured ? readingPerDevice(gpus).get(selected.key) ?? null : null}
        thresholds={l?.thresholds ?? {util_pct:90,memory_pct:90,temp_c:85}} catalog={l?.vgpuTypes} onClose={()=>setSelected(null)} />
    </GpuReadings.Provider>
  )
}
