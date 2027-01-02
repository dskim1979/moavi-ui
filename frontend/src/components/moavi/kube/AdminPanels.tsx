'use client'

// MOAVI 쿠버네티스 — 비용, 개인 접속(kubectl), 설정
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, FormControlLabel, MenuItem, Switch, TextField, Typography } from '@mui/material'

import { useBuilds } from './BuildProgress'
import { BUILDS } from './BuildWizard'
import { NamespacePick } from './CorePanels'
import type { PanelProps } from './MoaviKube'
import { api, BASE, Confirm, cores, Loading, Problem, Rows, runAction, Section, size, State, useAgo, useT, useView, PVE_LIST } from './shared'

const patch = (id: string, body: object) => api(`${BASE}/${id}`, { method: 'PATCH', body: JSON.stringify(body) })

export function CostPanel({ cluster, canConfigure }: PanelProps) {
  const t = useT()
  const { data: d, error, isLoading, mutate } = useView(cluster.id, 'costs')
  const [edit, setEdit] = useState<any>(null)
  const money = (n: number) => `${n.toLocaleString(undefined, { maximumFractionDigits: n < 100 ? 2 : 0 })} ${d.rates.currency}`
  const unset = d && !d.rates.cpuHour && !d.rates.memGbHour && !d.rates.storageGbMonth

  return (
    <Section title={t('네임스페이스별 비용', 'Cost by namespace')} action={canConfigure && d && <Button size='small' onClick={() => setEdit({ ...d.rates })}>{t('단가 정하기', 'Set rates')}</Button>}>
      <Loading on={isLoading} />
      <Problem error={error} />
      {unset && <Alert severity='info' sx={{ mb: 2 }}>{t('단가를 정하면 한 달 비용을 계산합니다. 지금은 예약한 자원만 보여 줍니다.', 'Set the rates to see monthly costs. Only the reserved resources are shown now.')}</Alert>}
      {d && <><Typography variant='body2' color='text.secondary'>{t('예약한 CPU·메모리와 볼륨 크기에 단가를 곱한 한 달(730시간) 예상입니다.', 'Estimate for a month (730 hours): reserved CPU, memory and volume size times the rates.')}</Typography>
        <Rows rows={d.rows as any[]} keyOf={r => r.namespace} empty='—' max='65vh' columns={[{ head: t('네임스페이스', 'Namespace'), cell: r => r.namespace }, { head: 'CPU', cell: r => cores(r.cpu) }, { head: t('메모리', 'Memory'), cell: r => size(r.memory) }, { head: t('디스크', 'Storage'), cell: r => size(r.storage) }, ...(unset ? [] : [{ head: t('한 달 예상', 'Monthly estimate'), cell: (r: any) => money(r.monthly) }]), ...(d.opencost ? [{ head: t('OpenCost 최근 30일 (OpenCost 설정 통화)', 'OpenCost, last 30 days (its own currency)'), cell: (r: any) => (r.measured === undefined ? '—' : r.measured.toFixed(2)) }] : [])]} /></>}
      {edit && <Confirm title={t('단가', 'Rates')} button={t('저장', 'Save')} onClose={() => setEdit(null)} onRun={async () => { await patch(cluster.id, { rates: { cpuHour: Number(edit.cpuHour), memGbHour: Number(edit.memGbHour), storageGbMonth: Number(edit.storageGbMonth), currency: edit.currency } }); await mutate() }}>
        <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>{([['cpuHour', t('CPU 1개 · 1시간', '1 CPU for an hour')], ['memGbHour', t('메모리 1GiB · 1시간', '1 GiB of memory for an hour')], ['storageGbMonth', t('디스크 1GiB · 한 달', '1 GiB of storage for a month')]] as const).map(([k, label]) => <TextField key={k} size='small' type='number' label={label} value={edit[k]} onChange={e => setEdit({ ...edit, [k]: e.target.value })} />)}<TextField size='small' label={t('통화', 'Currency')} value={edit.currency} onChange={e => setEdit({ ...edit, currency: e.target.value.toUpperCase() })} slotProps={{ htmlInput: { maxLength: 5 } }} /></Box>
      </Confirm>}
    </Section>
  )
}

export function AccessPanel({ cluster, canManage }: PanelProps) {
  const t = useT()
  const { data: d, error, isLoading, mutate } = useView(cluster.id, 'access')
  const [form, setForm] = useState<any>(null)
  const [issued, setIssued] = useState<any>(null)
  const [revoke, setRevoke] = useState('')
  const role: Record<string, string> = { view: t('보기', 'View'), edit: t('편집', 'Edit'), admin: t('관리', 'Admin') }
  const blank = { name: '', role: 'view', ns: '', hours: '8' }

  return (
    <Section title={t('개인별 kubectl 접속', 'Personal kubectl access')} action={canManage && <Button size='small' variant='contained' onClick={() => setForm(blank)}>{t('접속 발급', 'Issue access')}</Button>}>
      <Typography variant='body2' color='text.secondary' sx={{ mb: 2 }}>{t('사람마다 따로, 정한 범위와 시간 동안만 쓰는 kubeconfig 를 만듭니다. 회수하면 이미 나간 파일도 바로 쓸 수 없습니다.', 'Makes a kubeconfig for one person, limited in scope and time. Once revoked, the file stops working at once.')}</Typography>
      <Loading on={isLoading} />
      <Problem error={error} />
      {issued && <Alert severity='success' sx={{ mb: 4 }} action={<Button color='inherit' size='small' onClick={() => setIssued(null)}>{t('닫기', 'Close')}</Button>}>
        {t('지금만 받을 수 있습니다. 이 파일이 있으면 누구나 접속할 수 있으니 안전하게 전달하세요.', 'This can only be downloaded now. Anyone with the file can connect, so hand it over safely.')} {t('만료', 'Expires')}: {new Date(issued.expires).toLocaleString()}
        <Box><Button size='small' onClick={() => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([issued.kubeconfig])); a.download = `kubeconfig-${issued.name}.yaml`; a.click(); URL.revokeObjectURL(a.href) }}>{t('kubeconfig 받기', 'Download kubeconfig')}</Button></Box>
      </Alert>}
      {d && <Rows rows={d.rows as any[]} keyOf={r => r.name} empty={t('발급한 접속이 없습니다.', 'No access has been issued.')} columns={[{ head: t('이름', 'Name'), cell: r => <State level={Date.parse(r.expires) < Date.now() ? 'idle' : 'ok'}>{r.name}</State> }, { head: t('권한', 'Role'), cell: r => role[r.role] ?? r.role }, { head: t('범위', 'Scope'), cell: r => (r.scope === '*' ? t('클러스터 전체', 'Whole cluster') : r.scope) }, { head: t('만료', 'Expires'), cell: r => `${new Date(r.expires).toLocaleString()}${Date.parse(r.expires) < Date.now() ? t(' (끝남)', ' (expired)') : ''}` }, { head: t('발급한 사람', 'Issued by'), cell: r => r.by }, { head: '', cell: r => <Button size='small' color='error' onClick={() => setRevoke(r.name)}>{t('회수', 'Revoke')}</Button> }]} />}
      {form && <Confirm title={t('접속 발급', 'Issue access')} button={t('발급', 'Issue')} onClose={() => setForm(null)} onRun={async () => { const r = await runAction(cluster.id, 'accessIssue', { name: form.name, role: form.role, ns: form.ns || null, hours: Number(form.hours) }); setIssued({ ...r, name: form.name }); await mutate() }}>
        <Box sx={{ display: 'grid', gap: 4, mt: 2 }}>
          <TextField size='small' label={t('쓸 사람 (영문 소문자·숫자·-)', 'For whom (a-z, 0-9, -)')} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
          <TextField select size='small' label={t('권한', 'Role')} value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>{Object.entries(role).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
          <NamespacePick id={cluster.id} value={form.ns} onChange={ns => setForm({ ...form, ns })} />
          <TextField select size='small' label={t('기간', 'For how long')} value={form.hours} onChange={e => setForm({ ...form, hours: e.target.value })}>{[['1', t('1시간', '1 hour')], ['8', t('8시간', '8 hours')], ['24', t('하루', '1 day')], ['168', t('7일', '7 days')], ['720', t('30일', '30 days')]].map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}</TextField>
        </Box>
      </Confirm>}
      {revoke && <Confirm danger title={t(`${revoke} 접속 회수`, `Revoke ${revoke}`)} button={t('회수', 'Revoke')} onClose={() => setRevoke('')} onRun={async () => { await runAction(cluster.id, 'accessRevoke', { name: revoke }); await mutate() }} />}
    </Section>
  )
}

export function SettingsPanel({ cluster, reloadClusters }: PanelProps) {
  const t = useT()
  const ago = useAgo()
  const [name, setName] = useState(cluster.name)
  const [ids, setIds] = useState<string[]>(cluster.connectionIds)
  const [kubeconfig, setKubeconfig] = useState('')
  const [context, setContext] = useState('')
  const [remove, setRemove] = useState(false)
  const [destroy, setDestroy] = useState(false)
  const built = useBuilds(true).data?.find(x => x.clusterId === cluster.id)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const pve = useSWR<any[]>(PVE_LIST, async ([url]: readonly [string, string]) => { const r = await fetch(url); const j = await r.json(); return (j?.data ?? j ?? []) as any[] })
  const save = async (body: object) => {
    setError(null)
    setSaved(false)
    try { await patch(cluster.id, body); setSaved(true); setKubeconfig(''); reloadClusters() } catch (e) { setError(e) }
  }

  return (
    <Box sx={{ maxWidth: 820 }}>
      <Problem error={error} />
      {saved && <Alert severity='success' sx={{ mb: 4 }}>{t('저장했습니다.', 'Saved.')}</Alert>}
      <Section title={t('기본', 'General')} action={<Button size='small' variant='contained' disabled={!name.trim()} onClick={() => save({ name: name.trim(), connectionIds: ids })}>{t('저장', 'Save')}</Button>}>
        <Box sx={{ display: 'grid', gap: 4 }}>
          <TextField size='small' label={t('이름', 'Name')} value={name} onChange={e => setName(e.target.value)} />
          <TextField select size='small' label={t('노드 VM 이 있는 Proxmox (고르지 않으면 모두에서 찾음)', 'Proxmox that runs the node VMs (none: search all)')} value={ids} onChange={e => setIds(e.target.value as unknown as string[])} slotProps={{ select: { multiple: true } }}>{(pve.data ?? []).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}</TextField>
        </Box>
      </Section>
      <Section title={t('조회 전용', 'View only')}>
        <FormControlLabel control={<Switch checked={!!cluster.readOnly} onChange={e => save({ readOnly: e.target.checked })} />} label={t('MOAVI 에서 이 클러스터를 바꾸지 못하게 하기', 'Do not let MOAVI change this cluster')} />
        <Typography variant='body2' color='text.secondary'>{t('켜면 권한이 있는 사용자도 배포 변경·삭제, YAML 적용, 노드 비우기, 파드 터미널·파일을 쓸 수 없습니다. 보기와 로그는 그대로이고, 이미 발급한 개인 접속은 회수만 할 수 있습니다.', 'Even users with the permission cannot change or delete workloads, apply YAML, drain nodes or open pod terminals and files. Viewing and logs still work, and personal access already issued can only be revoked.')}{cluster.health.accordion && t(' 아코디언이 관리하는 클러스터이므로 켜 두는 것을 권합니다.', ' This cluster is managed by Accordion, so keeping this on is recommended.')}</Typography>
      </Section>
      <Section title={t('파드 접속', 'Pod access')}>
        <FormControlLabel control={<Switch checked={cluster.podAccess} disabled={!!cluster.readOnly} onChange={e => save({ podAccess: e.target.checked })} />} label={t('파드 터미널과 파일 보기·올리기 허용', 'Allow pod terminals and file access')} />
        <Typography variant='body2' color='text.secondary'>{t('켜도 쿠버네티스 접속 권한이 있는 사용자만 쓸 수 있고, 쓸 때마다 감사 로그에 남습니다.', 'Only users with the Kubernetes access permission can use it, and each use is in the audit log.')}</Typography>
      </Section>
      <Section title={t('접속 정보 바꾸기', 'Replace the credentials')} action={<Button size='small' disabled={!kubeconfig.trim()} onClick={() => save({ kubeconfig, ...(context ? { context } : {}) })}>{t('확인하고 바꾸기', 'Check and replace')}</Button>}>
        <TextField fullWidth multiline minRows={4} maxRows={12} size='small' label='kubeconfig' value={kubeconfig} onChange={e => setKubeconfig(e.target.value)} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off', style: { fontFamily: 'monospace', fontSize: 12 } } }} />
        <TextField size='small' sx={{ mt: 2 }} label={t('context (여러 개일 때)', 'Context (when there are several)')} value={context} onChange={e => setContext(e.target.value.trim())} />
      </Section>
      <Section title={t('등록 해제', 'Remove')} action={<Button size='small' color='error' onClick={() => setRemove(true)}>{t('MOAVI 에서 빼기', 'Remove from MOAVI')}</Button>}>
        <Typography variant='body2' color='text.secondary'>{t('클러스터와 그 안의 앱은 그대로 돕니다.', 'The cluster and its apps keep running.')} {cluster.server} · {t('등록', 'added')} {ago((cluster as any).createdAt)}</Typography>
      </Section>
      {built && (
        <Section title={t('클러스터 지우기', 'Delete the cluster')} action={<Button size='small' color='error' variant='contained' disabled={!!cluster.readOnly} startIcon={<i className='ri-delete-bin-line' />} onClick={() => setDestroy(true)}>{t('VM 까지 지우기', 'Delete with the VMs')}</Button>}>
          <Typography variant='body2' color='text.secondary'>{t(`MOAVI 가 만든 클러스터입니다. 노드 VM ${built.input.nodes.length}대(${built.input.nodes.map(n => n.vmid).join(', ')})를 끄고 지운 뒤 등록도 지웁니다. 그 안의 앱과 데이터도 함께 사라집니다.`, `MOAVI made this cluster. Stops and deletes its ${built.input.nodes.length} node VMs (${built.input.nodes.map(n => n.vmid).join(', ')}), then removes it from MOAVI. Its apps and data go with it.`)}</Typography>
        </Section>
      )}
      {destroy && built && <Confirm danger typed={cluster.name} title={t('클러스터를 VM 까지 지우기', 'Delete the cluster with its VMs')} button={t('지우기', 'Delete')} onClose={() => setDestroy(false)}
        text={t('되돌릴 수 없습니다. MOAVI 가 만든 표시가 있는 VM 만 지우며, 표시가 없는 VM 이 있으면 거기서 멈추고 나머지 기록은 남깁니다. etcd 백업 파일이 필요하면 먼저 받아 두세요.', 'This cannot be undone. Only VMs marked as made by MOAVI are deleted; at a VM without the mark it stops and keeps the rest. Download an etcd backup first if you need one.')}
        onRun={async () => { await api(`${BUILDS}/${built.id}?vms=1`, { method: 'DELETE' }); reloadClusters() }} />}
      {remove && <Confirm danger typed={cluster.name} title={t('MOAVI 에서 빼기', 'Remove from MOAVI')} button={t('빼기', 'Remove')} onClose={() => setRemove(false)} onRun={async () => { await api(`${BASE}/${cluster.id}`, { method: 'DELETE' }); reloadClusters() }} />}
    </Box>
  )
}
