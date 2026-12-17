'use client'

// MOAVI 쿠버네티스 — 서버가 멈추면 영향을 받는 앱을 알리는 설정과 지난 기록
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, FormControlLabel, Switch, Typography } from '@mui/material'

import type { Outage } from '@/lib/moavi/kube/outage'

import type { Cluster } from './MoaviKube'
import { api, ApiError, BASE, Problem, Rows, Section, useT } from './shared'

export default function OutageAlerts({ cluster, canConfigure, reload }: { cluster: Cluster; canConfigure: boolean; reload: () => void }) {
  const t = useT()
  const { data: d, error } = useSWR<{ open: Outage | null; past: Outage[] }, ApiError>(`${BASE}/${cluster.id}/outages`, (u: string) => api(u), { refreshInterval: 60_000, shouldRetryOnError: false })
  const [problem, setProblem] = useState<unknown>(null)
  const notify = { mail: cluster.notify?.mail ?? true, event: cluster.notify?.event ?? false }
  const save = async (next: typeof notify) => { setProblem(null); try { await api(`${BASE}/${cluster.id}`, { method: 'PATCH', body: JSON.stringify({ notify: next }) }); reload() } catch (e) { setProblem(e) } }
  const what = (o: Outage) => (o.hosts.length ? t(`서버 ${o.hosts.join(', ')} 응답 없음`, `Server ${o.hosts.join(', ')} down`) : t(`노드 ${o.nodes.join(', ')} 꺼짐`, `Node ${o.nodes.join(', ')} stopped`))
  const list = (o: Outage) => [...o.stopped, ...o.reduced].slice(0, 12).map(a => `${a.namespace}/${a.name} ${a.left}/${a.total}`).join(', ')

  return (
    <Section title={t('서버가 멈추면 알리기', 'When a server stops')}>
      <Problem error={error ?? problem} />
      {d?.open && <Alert severity='error' sx={{ mb: 3 }}><b>{what(d.open)}</b> · {t(`멈춘 앱 ${d.open.stopped.length}개, 일부만 남은 앱 ${d.open.reduced.length}개`, `${d.open.stopped.length} app(s) stopped, ${d.open.reduced.length} reduced`)}<Box sx={{ mt: 1 }}>{list(d.open)}</Box></Alert>}
      <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{t('물리 서버나 노드 VM 이 2분쯤 응답하지 않으면 영향을 받는 앱을 계산해 종 메뉴와 경보 화면에 알립니다.', 'When a server or node VM is gone for about two minutes, the affected apps are worked out and shown in the bell menu and on the alerts page.')}</Typography>
      <Box sx={{ display: 'grid' }}>
        <FormControlLabel control={<Switch checked={notify.mail} disabled={!canConfigure} onChange={e => save({ ...notify, mail: e.target.checked })} />} label={t('메일로도 알리기 (하드웨어 경보와 같은 받는 사람)', 'Also by mail (same recipients as hardware alerts)')} />
        <FormControlLabel control={<Switch checked={notify.event} disabled={!canConfigure} onChange={e => save({ ...notify, event: e.target.checked })} />} label={cluster.health.accordion ? t('아코디언의 이벤트 화면에도 남기기', "Also in Accordion's event screen") : t('쿠버네티스 이벤트로도 남기기', 'Also as a Kubernetes event')} />
      </Box>
      {notify.event || cluster.health.accordion ? <Typography variant='caption' color='text.secondary' component='p' sx={{ display: 'block' }}>{t("클러스터의 'default' 네임스페이스에 이벤트를 하나씩 만듭니다. 조회 전용이어도 이것만은 씁니다.", "Creates events in the 'default' namespace of the cluster. This is the one thing written even when it is view only.")}</Typography> : null}
      {!!d?.past.length && <Box sx={{ mt: 3 }}><Rows rows={d.past} keyOf={o => o.at} empty='' max={260} columns={[
        { head: t('언제', 'When'), cell: o => `${new Date(o.at).toLocaleString()} ~ ${new Date(o.end!).toLocaleTimeString()}` }, { head: t('무엇이', 'What'), cell: what }, { head: t('영향을 받은 앱 (남은 개수)', 'Affected apps (left)'), cell: o => list(o) || t('없음', 'None') },
      ]} /></Box>}
    </Section>
  )
}
