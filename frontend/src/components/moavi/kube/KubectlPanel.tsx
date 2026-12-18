'use client'

// MOAVI 쿠버네티스 — 브라우저 kubectl (운영 → kubectl)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { Alert, Box, Button, Chip, Typography } from '@mui/material'

import type { PanelProps } from './MoaviKube'
import PodTerminal from './PodTerminal'
import { api, BASE, Confirm, Section, useT } from './shared'

export default function KubectlPanel({ cluster, canExec, canManage }: PanelProps) {
  const t = useT()
  const [on, setOn] = useState(false)
  const [round, setRound] = useState(0)
  const [close, setClose] = useState(false)
  const url = `${BASE}/${cluster.id}/kubectl`
  if (!canExec) return <Alert severity='info'>{t('kubectl 은 파드 접속 권한이 있는 사용자만 씁니다.', 'kubectl needs the pod access permission.')}</Alert>
  if (cluster.readOnly) return <Alert severity='info'>{t('조회 전용 클러스터에서는 kubectl 을 열지 않습니다.', 'kubectl is not opened on a view-only cluster.')}</Alert>
  if (!cluster.podAccess) return <Alert severity='info'>{t('이 클러스터는 파드 접속이 꺼져 있습니다. 설정에서 켜면 kubectl 을 쓸 수 있습니다.', 'Pod access is off for this cluster. Turn it on in Settings to use kubectl.')}</Alert>

  return (
    <Section title='kubectl' action={on && <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' onClick={() => setRound(n => n + 1)}>{t('새로 연결', 'Reconnect')}</Button><Button size='small' color='error' onClick={() => setClose(true)}>{t('끝내기', 'End')}</Button></Box>}>
      <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', mb: 3, flexWrap: 'wrap' }}>
        <Chip size='small' icon={<i className={canManage ? 'ri-shield-user-line' : 'ri-eye-line'} />} label={canManage ? t('권한: 관리 (admin)', 'Rights: manage (admin)') : t('권한: 보기 (view)', 'Rights: view')} />
        <Typography variant='body2' color='text.secondary'>{t('내 전용 파드에서 kubectl·helm 을 씁니다. MOAVI 역할에 맞춘 권한이고, 4시간이 지나면 파드가 끝납니다. 연 것은 감사 기록에 남습니다.', 'kubectl and helm run in a pod of your own, with rights that follow your MOAVI role. The pod ends after 4 hours. Opening it is audited.')}</Typography>
      </Box>
      {!on ? <Button variant='contained' startIcon={<i className='ri-terminal-box-line' />} onClick={() => setOn(true)}>{t('kubectl 열기', 'Open kubectl')}</Button>
        : <PodTerminal key={round} clusterId={cluster.id} open={() => api<{ sessionId: string }>(url, { method: 'POST', body: JSON.stringify({ do: 'open' }) })} />}
      {on && <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 2 }}>{t('처음 열 때는 이미지를 받느라 1분쯤 걸릴 수 있습니다.', 'The first time may take about a minute while the image is pulled.')}</Typography>}
      {close && <Confirm title={t('kubectl 끝내기', 'End kubectl')} text={t('내 kubectl 파드를 지웁니다. /tmp 에 둔 파일도 지워집니다.', 'Deletes your kubectl pod, with any files in /tmp.')} button={t('끝내기', 'End')} onClose={() => setClose(false)} onRun={async () => { await api(url, { method: 'POST', body: JSON.stringify({ do: 'close' }) }); setOn(false) }} />}
    </Section>
  )
}
