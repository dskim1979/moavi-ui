'use client'

// MOAVI 쿠버네티스 — 두 클러스터 비교 (대시보드)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Chip, Dialog, DialogContent, MenuItem, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import type { DiffRow } from '@/lib/moavi/kube/compare'

import { api, ApiError, explain, Loading, Rows, useT } from './shared'

const AREAS: Record<string, [string, string]> = { version: ['버전', 'Version'], nodes: ['노드', 'Nodes'], apps: ['설치한 앱', 'Installed apps'], namespaces: ['네임스페이스', 'Namespaces'], classes: ['저장소 종류', 'Storage classes'], policies: ['정책', 'Policies'], ingress: ['Ingress 종류', 'Ingress classes'], crds: ['사용자 정의 자원', 'Custom resources'] }

export default function FleetCompare({ clusters, onClose }: { clusters: { id: string; name: string }[]; onClose: () => void }) {
  const t = useT()
  const [a, setA] = useState(clusters[0]?.id ?? '')
  const [b, setB] = useState(clusters[1]?.id ?? '')
  const [area, setArea] = useState('')
  const { data, error, isLoading } = useSWR<{ rows: DiffRow[]; a: { name: string }; b: { name: string } }, ApiError>(a && b && a !== b ? `/api/v1/moavi/kube/compare?a=${a}&b=${b}` : null, (u: string) => api(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const rows = data?.rows ?? []
  const areas = [...new Set(rows.map(r => r.area))]

  return (
    <Dialog open onClose={onClose} maxWidth='lg' fullWidth>
      <AppDialogTitle onClose={onClose} icon={<i className='ri-git-compare-line' />}>{t('클러스터 비교', 'Compare clusters')}</AppDialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', gap: 3, alignItems: 'center', my: 3 }}>
          <TextField select size='small' sx={{ width: 240 }} label={t('왼쪽', 'Left')} value={a} onChange={e => setA(e.target.value)}>{clusters.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
          <i className='ri-arrow-left-right-line' />
          <TextField select size='small' sx={{ width: 240 }} label={t('오른쪽', 'Right')} value={b} onChange={e => setB(e.target.value)}>{clusters.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
        </Box>
        <Loading on={isLoading} />
        {a === b && <Alert severity='info'>{t('서로 다른 두 클러스터를 고르세요.', 'Choose two different clusters.')}</Alert>}
        {error && <Alert severity='error'>{explain(error, t)}</Alert>}
        {data && <>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mb: 3 }}>
            <Chip label={`${t('전체', 'All')} ${rows.length}`} color={area ? 'default' : 'primary'} onClick={() => setArea('')} />
            {areas.map(x => <Chip key={x} label={`${t(...AREAS[x])} ${rows.filter(r => r.area === x).length}`} color={area === x ? 'primary' : 'default'} onClick={() => setArea(x)} />)}
          </Box>
          {!rows.length ? <Alert severity='success'>{t('비교한 항목이 모두 같습니다.', 'Everything compared is the same.')}</Alert>
            : <Rows rows={rows.filter(r => !area || r.area === area)} keyOf={r => `${r.area}/${r.item}`} max='55vh' empty='' columns={[
              { head: t('구분', 'Area'), cell: r => t(...AREAS[r.area]) }, { head: t('항목', 'Item'), cell: r => r.item },
              { head: data.a.name, cell: r => r.a || <Typography variant='body2' color='text.disabled'>{t('없음', 'None')}</Typography> }, { head: data.b.name, cell: r => r.b || <Typography variant='body2' color='text.disabled'>{t('없음', 'None')}</Typography> },
            ]} />}
        </>}
      </DialogContent>
    </Dialog>
  )
}
