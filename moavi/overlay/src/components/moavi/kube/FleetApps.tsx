'use client'

// MOAVI 쿠버네티스 — 앱 현황: 어느 클러스터에 무엇이 빠졌고 무엇이 오래됐는지 한 표로
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material'

import { appOf, CATALOG, SETS, type CatalogApp } from '@/lib/moavi/kube/helm/catalog'
import { older } from '@/lib/moavi/kube/helm/version'

import AppLogo from './AppLogo'
import AppSetDialog from './AppSets'
import { api, ApiError, BASE, Loading, Problem, State, useT } from './shared'

interface FleetRow { id: string; name: string; readOnly: boolean; state: 'ok' | 'denied' | 'down'; apps: { name: string; namespace: string; chart: string; version: string; status: string }[] }

/** 있음(권장 버전 이상) · 오래됨 · 설치가 잘못됨 · 없음 */
export function cellOf(c: FleetRow, a: CatalogApp): { level: string; kind: 'ok' | 'old' | 'broken' | 'none'; version: string } {
  const own = c.apps.filter(x => x.chart === a.chart)
  const r = own.find(x => x.status === 'deployed') ?? own[0]
  if (!r) return { level: 'idle', kind: 'none', version: '' }
  if (r.status !== 'deployed') return { level: 'bad', kind: 'broken', version: r.version }

  return older(r.version, a.version) ? { level: 'warn', kind: 'old', version: r.version } : { level: 'ok', kind: 'ok', version: r.version }
}

export default function FleetApps({ canManage, onOpen }: { canManage: boolean; onOpen: (id: string) => void }) {
  const t = useT()
  const { data, error, isLoading, mutate } = useSWR<FleetRow[], ApiError>('/api/v1/moavi/kube/apps', (url: string) => api<FleetRow[]>(url), { refreshInterval: 120_000 })
  const [fix, setFix] = useState<{ id: string; installed: string[]; start: string[] } | null>(null)
  const there = new Set((data ?? []).flatMap(c => c.apps.map(a => a.chart)))
  const inSets = SETS.flatMap(s => s.charts)
  const groups: [string, CatalogApp[]][] = [...SETS.map((s): [string, CatalogApp[]] => [t(...s.title), s.charts.map(c => appOf(c)!)]), [t('그 밖에 설치한 앱', 'Other installed apps'), CATALOG.filter(a => !a.part && there.has(a.chart) && !inSets.includes(a.chart))]]
  const cell = (c: FleetRow, a: CatalogApp) => {
    if (c.state !== 'ok') return <Typography variant='body2' color='text.disabled'>–</Typography>
    const x = cellOf(c, a)

    return <><State level={x.level}>{x.kind === 'none' ? t('없음', 'Missing') : x.kind === 'broken' ? t('설치 실패', 'Failed') : x.version}</State>{x.kind === 'old' && <Typography variant='caption' color='warning.main' component='div'>{t(`권장 ${a.version}`, `${a.version} advised`)}</Typography>}</>
  }

  return (
    <Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {data && data.length === 0 && <Alert severity='info'>{t('등록한 쿠버네티스 클러스터가 없습니다.', 'No Kubernetes cluster has been added.')}</Alert>}
      {data && data.length > 0 && (
        <TableContainer sx={{ maxHeight: '70vh' }}>
          <Table size='small' stickyHeader>
            <TableHead><TableRow>
              <TableCell sx={{ minWidth: 240 }}>{t('앱', 'App')}</TableCell>
              {data.map(c => {
                const missing = SETS[0].charts.filter(x => !c.apps.some(a => a.chart === x))

                return (
                  <TableCell key={c.id} sx={{ minWidth: 170, verticalAlign: 'top' }}>
                    <Button size='small' sx={{ p: 0, minWidth: 0, fontWeight: 700, textTransform: 'none' }} onClick={() => onOpen(c.id)}>{c.name}</Button>
                    <Typography variant='caption' color='text.secondary' component='div' sx={{ display: 'block' }}>{c.state === 'down' ? t('연결할 수 없음', 'Not reachable') : c.state === 'denied' ? t('앱을 볼 권한이 없음', 'Apps may not be read') : missing.length ? t(`운영 기본 ${SETS[0].charts.length - missing.length}/${SETS[0].charts.length}`, `Operations ${SETS[0].charts.length - missing.length}/${SETS[0].charts.length}`) : t('운영 기본을 갖춤', 'Operations complete')}</Typography>
                    {canManage && !c.readOnly && c.state === 'ok' && missing.length > 0 && <Button size='small' variant='outlined' sx={{ mt: 1 }} aria-label={t(`${c.name} 빠진 앱 설치`, `Install what ${c.name} lacks`)} onClick={() => setFix({ id: c.id, installed: c.apps.filter(a => a.status === 'deployed').map(a => a.chart), start: missing })}>{t('빠진 앱 설치', 'Install missing')}</Button>}
                  </TableCell>
                )
              })}
            </TableRow></TableHead>
            <TableBody>
              {groups.filter(g => g[1].length).flatMap(([title, apps]) => [
                <TableRow key={title}><TableCell colSpan={data.length + 1} sx={{ bgcolor: 'action.hover', fontWeight: 700 }}>{title}</TableCell></TableRow>,
                ...apps.map(a => <TableRow key={a.chart}><TableCell><Box sx={{ display: 'flex', gap: 2.5, alignItems: 'center' }}><AppLogo chart={a.chart} size={28} /><Box><Typography variant='body2' fontWeight={600}>{a.product}</Typography><Typography variant='caption' color='text.secondary'>{t(...a.title)}</Typography></Box></Box></TableCell>{data.map(c => <TableCell key={c.id}>{cell(c, a)}</TableCell>)}</TableRow>),
              ])}
            </TableBody>
          </Table>
        </TableContainer>
      )}
      <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 3 }}>{t('Helm 으로 설치한 앱만 나옵니다. 다른 방법으로 설치한 것은 없음으로 보일 수 있습니다.', 'Only apps installed with Helm are shown. Something installed in another way can appear as missing.')}</Typography>
      {fix && <AppSetDialog {...fix} onClose={() => setFix(null)} onStarted={() => { const { id } = fix; setFix(null); void mutate(); onOpen(id) }} />}
    </Box>
  )
}
