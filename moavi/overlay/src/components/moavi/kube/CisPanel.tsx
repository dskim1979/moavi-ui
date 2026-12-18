'use client'

// MOAVI 쿠버네티스 — CIS 노드 점검 결과 (보안 → CIS 노드 점검)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Chip, Dialog, DialogContent, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { canHarden } from '@/lib/moavi/kube/build/harden'
import type { CisItem, CisView } from '@/lib/moavi/kube/cis'

import { useBuilds } from './BuildProgress'
import { BUILDS } from './BuildWizard'

import { api, ApiError, BASE, Confirm, explain, Loading, Rows, State, useAgo, useT } from './shared'

/** 같은 항목을 노드별로 묶음 */
const grouped = (v: CisView) => {
  const m = new Map<string, CisItem & { nodes: string[]; actuals: { node: string; value: string }[] }>()
  for (const n of v.nodes) for (const i of n.items) {
    const x = m.get(`${i.id}|${i.status}`) ?? { ...i, nodes: [], actuals: [] }
    x.nodes.push(n.node)
    if (i.actual) x.actuals.push({ node: n.node, value: i.actual })
    m.set(`${i.id}|${i.status}`, x)
  }

  return [...m.values()].sort((a, b) => (a.status === b.status ? a.id.localeCompare(b.id, undefined, { numeric: true }) : a.status === 'FAIL' ? -1 : 1))
}

export default function CisTab({ clusterId, canManage }: { clusterId: string; canManage: boolean }) {
  const t = useT()
  const ago = useAgo()
  const url = `${BASE}/${clusterId}/cis`
  const { data: d, error, isLoading, mutate } = useSWR<CisView, ApiError>(url, (u: string) => api<CisView>(u), { revalidateOnFocus: false, shouldRetryOnError: false, refreshInterval: x => (x?.running ? 5000 : 0) })
  const [ask, setAsk] = useState(false)
  const [pick, setPick] = useState<(CisItem & { nodes: string[]; actuals: { node: string; value: string }[] }) | null>(null)
  const [only, setOnly] = useState<'' | 'FAIL' | 'WARN'>('')
  const [fix, setFix] = useState(false)
  // MOAVI 가 만든 클러스터면 일부 항목은 MOAVI 가 고칠 수 있음
  const builds = useBuilds(canManage)
  const b = builds.data?.find(x => x.clusterId === clusterId)
  const rows = d ? grouped(d) : []

  return (
    <Box>
      <Loading on={isLoading} />
      {error && <Alert severity='error' sx={{ my: 2 }}>{explain(error, t)}</Alert>}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 3, flexWrap: 'wrap', mb: 3 }}>
        <Typography variant='body2' color='text.secondary' sx={{ maxWidth: 820 }}>{t('노드마다 공개 도구 kube-bench 를 한 번 돌려 파일 권한·kubelet·API 서버·etcd 설정을 CIS 기준으로 봅니다. 노드의 파일은 읽기만 하고, 결과는 7일 동안 클러스터에 남습니다.', 'Runs the open tool kube-bench once on each node to check file rights and the kubelet, API server and etcd settings against the CIS benchmark. Files are only read; results stay in the cluster for 7 days.')}</Typography>
        {canManage && <Button variant='contained' size='small' disabled={d?.running} onClick={() => setAsk(true)}>{d?.nodes.length ? t('다시 점검', 'Check again') : t('점검하기', 'Run the check')}</Button>}
      </Box>
      {d && !d.nodes.length && <Alert severity='info'>{t('아직 점검한 적이 없습니다.', 'Not checked yet.')}</Alert>}
      {d && !!d.nodes.length && <>
        <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))', mb: 4 }}>
          {d.nodes.map(n => (
            <Box key={n.node} sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 3 }}>
              <Typography variant='subtitle2' noWrap>{n.node}</Typography>
              <Typography variant='caption' color='text.secondary'>{n.role === 'server' ? t('관리 노드', 'Management') : t('작업 노드', 'Worker')}{n.at ? ` · ${ago(n.at)}` : ''}</Typography>
              <Box sx={{ mt: 2 }}>{n.state === 'running' ? <State level='warn'>{t('점검 중', 'Checking')}</State> : n.state === 'failed' ? <State level={n.why === 'gone' ? 'idle' : 'bad'}>{n.why === 'gone' ? t('결과가 없음 (노드가 바뀜) · 다시 점검하세요', 'No result (the node changed) · check again') : n.why === 'ErrImagePull' || n.why === 'ImagePullBackOff' ? t('kube-bench 이미지를 받지 못함', 'Could not pull kube-bench') : t(`실패 (${n.why})`, `Failed (${n.why})`)}</State>
                : <Box sx={{ display: 'flex', gap: 2 }}><State level={n.fail ? 'bad' : 'ok'}>{t(`실패 ${n.fail}`, `Fail ${n.fail}`)}</State><State level={n.warn ? 'warn' : 'ok'}>{t(`확인 ${n.warn}`, `Warn ${n.warn}`)}</State><State level='ok'>{t(`통과 ${n.pass}`, `Pass ${n.pass}`)}</State></Box>}</Box>
            </Box>
          ))}
        </Box>
        <Box sx={{ display: 'flex', gap: 2, mb: 3 }}>
          <Chip label={`${t('전체', 'All')} ${rows.length}`} color={only ? 'default' : 'primary'} onClick={() => setOnly('')} />
          <Chip label={`${t('실패', 'Fail')} ${rows.filter(r => r.status === 'FAIL').length}`} color={only === 'FAIL' ? 'primary' : 'default'} onClick={() => setOnly('FAIL')} />
          <Chip label={`${t('확인 필요', 'Warn')} ${rows.filter(r => r.status === 'WARN').length}`} color={only === 'WARN' ? 'primary' : 'default'} onClick={() => setOnly('WARN')} />
          <Typography variant='caption' color='text.secondary' sx={{ alignSelf: 'center' }}>{t(`기준: ${d.benchmark}`, `Benchmark: ${d.benchmark}`)}</Typography>
        </Box>
        <Rows rows={rows.filter(r => !only || r.status === only)} keyOf={r => `${r.id}|${r.status}`} max='55vh' onPick={r => setPick(r)} empty={d.running ? t('점검 중입니다.', 'Checking.') : t('고칠 것이 없습니다.', 'Nothing to fix.')} columns={[
          { head: t('결과', 'Result'), cell: r => <State level={r.status === 'FAIL' ? 'bad' : 'warn'}>{r.status === 'FAIL' ? t('실패', 'Fail') : t('확인 필요', 'Warn')}</State> },
          { head: t('항목', 'Item'), cell: r => r.id }, { head: t('내용', 'Check'), cell: r => r.text }, { head: t('노드', 'Nodes'), cell: r => (r.nodes.length === d.nodes.length ? t('모든 노드', 'All nodes') : r.nodes.join(', ')) },
        ]} />
      </>}
      {pick && <Dialog open onClose={() => setPick(null)} maxWidth='md' fullWidth>
        <AppDialogTitle onClose={() => setPick(null)}>{`${pick.id} ${pick.text}`}</AppDialogTitle>
        <DialogContent>
          <Typography variant='body2' sx={{ mb: 2 }}>{t(`노드: ${pick.nodes.join(', ')}`, `Nodes: ${pick.nodes.join(', ')}`)}</Typography>
          {!!pick.actuals.length && <>
            <Typography variant='subtitle2' sx={{ mb: 1 }}>{t('점검 도구가 본 실제 값', 'What the check saw')}</Typography>
            <Box component='pre' sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all', fontSize: 12, m: 0, mb: 3, p: 3, bgcolor: 'action.hover', borderRadius: 1 }}>{pick.actuals.map((a: { node: string; value: string }) => `${a.node}: ${a.value}`).join('\n')}</Box>
          </>}
          <Typography variant='subtitle2' sx={{ mb: 1 }}>{t('고치는 방법', 'How to fix')}</Typography>
          <Box component='pre' sx={{ whiteSpace: 'pre-wrap', fontSize: 13, m: 0, p: 3, bgcolor: 'action.hover', borderRadius: 1 }}>{pick.fix || '—'}</Box>
          {canManage && canHarden(pick.id) && (b ? <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 3, mt: 3 }}>
            <Typography variant='body2' color='text.secondary'>{t('MOAVI 가 만든 클러스터라 MOAVI 가 대신 고칠 수 있습니다.', 'MOAVI created this cluster, so MOAVI can fix it for you.')}</Typography>
            <Button variant='contained' size='small' disabled={b.status !== 'done'} onClick={() => setFix(true)}>{t('MOAVI 가 고치기', 'Let MOAVI fix it')}</Button>
          </Box> : <Typography variant='body2' color='text.secondary' sx={{ mt: 3 }}>{t('MOAVI 에서 만든 클러스터는 MOAVI 가 대신 고칠 수 있습니다. 이 클러스터는 위 방법대로 노드에서 직접 고치세요.', 'MOAVI can fix this on clusters it created. Fix this one on the nodes as above.')}</Typography>)}
        </DialogContent>
      </Dialog>}
      {fix && b && <Confirm title={t('관리 노드 설정 고치기', 'Fix the management node settings')} button={t('고치기', 'Fix')} onClose={() => setFix(false)} onRun={async () => { await api(`${BUILDS}/${b.id}`, { method: 'POST', body: JSON.stringify({ action: 'harden' }) }); await builds.mutate(); setPick(null) }}
        text={t('MOAVI 의 관리 노드 보안 기본값을 한 번에 넣습니다.\n· API 감사 로그 (누가 무엇을 바꿨는지, 메타데이터만 · 100MB × 10개 · 30일)\n· etcd 에 저장하는 Secret 암호화 (이미 있는 Secret 도 다시 암호화)\n· 서비스 계정 토큰 기간 늘리기 끄기 (1.2.30)\n· 모든 노드의 kubelet: 강한 TLS 암호 방식만, 파드당 프로세스 4096개까지, 기본 seccomp (새로 만들어지는 파드부터)\n· 파드 보안 기본 수준: 수준을 정하지 않은 네임스페이스에 baseline 위반을 경고·감사 기록 (막지는 않음, 5.2.1)\n· RKE2: 관리 부품 명세 파일 권한을 600 으로 (1.1.1·1.1.3·1.1.5·1.1.7, 버전을 올린 뒤에도 유지)\n관리 노드는 두 번, 작업 노드는 한 번씩 하나씩 다시 시작합니다 (앞의 노드가 정상으로 돌아온 뒤 다음으로). 앱의 컨테이너는 멈추지 않으며, 관리 노드가 1대면 다시 시작하는 동안 1분쯤씩 배포를 바꿀 수 없습니다. API 서버가 다시 뜨지 않으면 덧붙인 설정을 빼고 되돌립니다.\n끝나면 다시 점검해 결과를 확인하세요.', 'Applies the MOAVI security defaults for management nodes at once:\n· API audit log (who changed what; metadata only · 100 MB × 10 · 30 days)\n· Encryption of Secrets stored in etcd (existing Secrets are re-encrypted)\n· No extended service account token lifetime (1.2.30)\n· Kubelet on every node: strong TLS ciphers only, 4096 processes per pod, default seccomp (for new pods)\n· Pod security default: baseline violations are warned and audited where a namespace sets no level (nothing is blocked, 5.2.1)\n· RKE2: control plane manifest files set to 600 (1.1.1, 1.1.3, 1.1.5, 1.1.7; kept after upgrades)\nManagement nodes restart twice and workers once, one at a time. App containers keep running; with one management node, deployments cannot be changed for about a minute each time. If the API server does not come back, the settings are taken out again.\nCheck again when it is done.')} />}
      {ask && <Confirm title={t('CIS 노드 점검', 'CIS node check')} button={t('점검', 'Check')} onClose={() => setAsk(false)} onRun={async () => { await api(url, { method: 'POST' }); await mutate() }}
        text={t('모든 노드에서 kube-bench 를 한 번 돌립니다 (노드마다 1분쯤, 앱에는 영향이 없음). 노드가 docker.io 에서 이미지를 받을 수 있어야 합니다. 앞의 결과는 지워집니다.', 'Runs kube-bench once on every node (about a minute each; apps are not affected). The nodes must be able to pull from docker.io. The previous results are replaced.')} />}
    </Box>
  )
}
