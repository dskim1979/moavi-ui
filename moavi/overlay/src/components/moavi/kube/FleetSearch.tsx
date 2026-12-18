'use client'

// MOAVI 쿠버네티스 — 모든 클러스터에서 찾기 (대시보드 위)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, IconButton, InputAdornment, TextField, Typography } from '@mui/material'

import type { Hit } from '@/lib/moavi/kube/search'

import { api, ApiError, explain, Loading, Rows, State, useT } from './shared'

type Go = (id: string, tab?: string, params?: Record<string, string>) => void
const OPENS = new Set(['Deployment', 'StatefulSet', 'DaemonSet', 'CronJob', 'Pod', 'Service', 'Ingress', 'PersistentVolumeClaim', 'ConfigMap', 'Node', 'Namespace'])

export default function FleetSearch({ go }: { go: Go }) {
  const t = useT()
  const [text, setText] = useState('')
  const [q, setQ] = useState('')
  const { data, error, isLoading } = useSWR<{ hits: Hit[]; more: boolean; unreachable: string[] }, ApiError>(q ? `/api/v1/moavi/kube/search?q=${encodeURIComponent(q)}` : null, (u: string) => api(u), { revalidateOnFocus: false, shouldRetryOnError: false })
  const submit = () => setQ(text.trim().length >= 2 ? text.trim() : '')

  return (
    <Box sx={{ mb: 4 }}>
      <TextField fullWidth size='small' value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }}
        placeholder={t('모든 클러스터에서 찾기: 이름, 이름표(app=web), 이미지(image:nginx)', 'Search every cluster: name, label (app=web), image (image:nginx)')}
        slotProps={{ input: { startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment>, endAdornment: q ? <InputAdornment position='end'><IconButton size='small' aria-label={t('지우기', 'Clear')} onClick={() => { setText(''); setQ('') }}><i className='ri-close-line' /></IconButton></InputAdornment> : undefined }, htmlInput: { 'aria-label': t('모든 클러스터에서 찾기', 'Search every cluster') } }} />
      {q && <Box sx={{ mt: 3 }}>
        <Loading on={isLoading} />
        {error && <Alert severity='error'>{(error as ApiError).code === 'search.query' ? t('두 글자 이상, 이름표는 key=value 로 적으세요.', 'Use at least two characters, and key=value for labels.') : explain(error, t)}</Alert>}
        {data && <>
          {!!data.unreachable.length && <Alert severity='warning' sx={{ mb: 2 }}>{t(`연결할 수 없어 찾지 못한 클러스터: ${data.unreachable.join(', ')}`, `Not searched (not reachable): ${data.unreachable.join(', ')}`)}</Alert>}
          <Typography variant='caption' color='text.secondary'>{data.more ? t(`처음 ${data.hits.length}개만 보입니다. 더 좁혀 찾으세요.`, `Only the first ${data.hits.length}. Narrow the search.`) : t(`${data.hits.length}개`, `${data.hits.length} found`)}</Typography>
          <Rows rows={data.hits} keyOf={h => `${h.clusterId}/${h.kind}/${h.namespace}/${h.name}`} max='50vh' empty={t('찾은 것이 없습니다.', 'Nothing found.')} onPick={h => OPENS.has(h.kind) && go(h.clusterId, 'resources', { kind: h.kind, name: h.name, ...(h.namespace ? { ns: h.namespace } : {}) })} columns={[
            { head: t('클러스터', 'Cluster'), cell: h => h.cluster }, { head: t('종류', 'Kind'), cell: h => h.kind }, { head: t('네임스페이스', 'Namespace'), cell: h => h.namespace || '—' }, { head: t('이름', 'Name'), cell: h => h.name },
            { head: t('상태', 'State'), cell: h => (h.state ? <State level={h.level}>{h.state}</State> : '—') },
          ]} />
        </>}
      </Box>}
    </Box>
  )
}
