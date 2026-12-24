'use client'

// MOAVI: 자원 관리 > VM 배포 — 템플릿(cloud-init) 또는 ISO 로 VM 을 만들어 달라는 요청 → 추천 노드 계획 → 관리자 승인 → 생성 (한국어·영문)
//  요청은 이 화면·AI 운영 도우미·MOAVI MCP 서버(deploy:request 범위)에서 들어오고, 승인은 설정 관리 권한이 있는 관리자만
//  삭제 기능 없음 — 실패해도 만든 VM 을 지우지 않고 기록만 남김
//  API: /api/v1/moavi/deploy (lib/moavi/deploy/*)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/automation/deploy/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)
import { useCallback, useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider,
  FormControlLabel, Grid, MenuItem, Radio, RadioGroup, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Typography,
} from '@mui/material'

import { usePageTitle } from '@/contexts/PageTitleContext'

const API = '/api/v1/moavi/deploy'

type Bi = { ko: string; en: string }
type Req = {
  id: string; createdAt: string; createdBy: { userId: string; email?: string }; via: 'ui' | 'ai' | 'mcp'; viaName?: string
  status: 'pending' | 'approved' | 'running' | 'done' | 'failed' | 'rejected'
  spec: any; placement: { name: string; node: string; reason: Bi }[]
  approvedBy?: { email?: string; at: string }; rejectedBy?: { email?: string; at: string; reason?: string }
  log: { at: string; text: Bi; ok: boolean }[]
  results: { name: string; node: string; vmid?: number; status: string; ip?: string; note?: Bi; error?: string }[]
  finishedAt?: string
}

const TEXT = {
  ko: {
    title: 'VM 배포', subtitle: '템플릿·ISO 로 VM 생성 요청 → 추천 노드 → 관리자 승인 → 자동 생성',
    intro: 'cloud-init 템플릿이 있으면 복제해 IP·계정까지 설정하고, 없으면 ISO 로 부팅하는 VM 을 만듭니다(설치는 콘솔에서). 요청은 관리자가 승인해야 실행되며, 이 기능은 VM 을 지우지 않습니다. AI 운영 도우미에게 "웹서버 2대 만들어 줘"라고 요청해도 됩니다.',
    new: '새 배포 요청', empty: '배포 요청이 없습니다', refresh: '새로 고침',
    colAt: '요청', colNames: 'VM', colCluster: '클러스터', colSource: '원본', colSpec: '사양', colBy: '요청자', colState: '상태',
    st: { pending: '승인 대기', approved: '승인됨', running: '실행 중', done: '완료', failed: '실패', rejected: '반려' } as Record<string, string>,
    rs: { pending: '대기', running: '진행 중', done: '완료', warning: '확인 필요', failed: '실패' } as Record<string, string>,
    via: { ui: '화면', ai: 'AI 도우미', mcp: 'MCP' } as Record<string, string>,
    template: '템플릿', iso: 'ISO',
    cluster: '클러스터', source: '원본', useTemplate: 'cloud-init 템플릿 (권장 — 1~3분, IP·계정 자동 설정)', useIso: 'ISO 로 설치 (템플릿이 없을 때 — 설치는 콘솔에서)',
    noTemplate: '이 클러스터에 cloud-init 템플릿이 없습니다 — ISO 를 고르거나 템플릿을 먼저 만드세요', noCi: 'cloud-init 없음',
    pickTemplate: '템플릿', pickIso: 'ISO 파일', ostype: 'OS 종류', os: { l26: 'Linux', win11: 'Windows 11 / Server 2022 이상', win10: 'Windows 10 / Server 2019 이하', other: '기타' } as Record<string, string>,
    names: '이름', namesHelp: '한 대면 그 이름, 여러 대면 뒤에 -01, -02 … (영문 소문자·숫자·하이픈)', count: '대수',
    cores: 'CPU (코어)', memory: '메모리 (GiB)', disk: '디스크 (GiB)', storage: '저장소', bridge: '네트워크 브리지', vlan: 'VLAN (선택)', auto: '추천',
    ip: 'IP', dhcp: 'DHCP', static: '고정 IP', ips: '고정 IP (한 줄에 하나, CIDR — 예: 10.0.0.11/24)', gateway: '게이트웨이', dns: 'DNS (선택)',
    ciuser: '계정 이름 (선택)', sshKey: 'SSH 공개 키 (선택)', pwNote: '비밀번호는 요청에 넣지 않습니다 — 승인할 때 관리자가 입력합니다',
    ha: 'HA 등록 (노드 장애 시 다른 노드에서 다시 켬)', desc: '설명 (선택)',
    preview: '계획 보기', submit: '요청 등록', cancel: '취소', close: '닫기',
    plan: '배포 계획', node: '노드', why: '추천 이유',
    detail: '배포 요청', log: '진행 기록', results: '결과', vmid: 'VM ID',
    approve: '승인하고 실행', reject: '반려', rejectReason: '반려 사유 (선택)', password: 'cloud-init 비밀번호 (선택, 8자 이상)', passwordHelp: '비워 두면 SSH 키로만 접속. 실행이 끝나면 지웁니다',
    approverOnly: '승인·반려는 설정 관리 권한이 있는 관리자만 할 수 있습니다',
    confirmApprove: (n: number) => `${n}대의 VM 을 지금 만듭니다. 계속할까요?`,
    confirmReject: (names: string) => `"${names}" 배포 요청을 반려할까요? 반려한 요청은 다시 승인할 수 없습니다.`,
    approvedBy: '승인', rejectedBy: '반려', warnings: '확인할 점', loadingOpts: '클러스터 정보를 불러오는 중…', err: '오류',
  },
  en: {
    title: 'VM Deployment', subtitle: 'Request VMs from a template or ISO → recommended nodes → administrator approval → automatic creation',
    intro: 'With a cloud-init template the VM is cloned and its IP and account are set; without one a VM booting the chosen ISO is created (finish the installation in the console). Requests run only after an administrator approves them, and this feature never deletes VMs. You can also ask the AI assistant, e.g. "create two web servers".',
    new: 'New deployment request', empty: 'No deployment requests', refresh: 'Refresh',
    colAt: 'Requested', colNames: 'VMs', colCluster: 'Cluster', colSource: 'Source', colSpec: 'Spec', colBy: 'Requested by', colState: 'State',
    st: { pending: 'Waiting for approval', approved: 'Approved', running: 'Running', done: 'Done', failed: 'Failed', rejected: 'Rejected' } as Record<string, string>,
    rs: { pending: 'Waiting', running: 'Running', done: 'Done', warning: 'Check', failed: 'Failed' } as Record<string, string>,
    via: { ui: 'Screen', ai: 'AI assistant', mcp: 'MCP' } as Record<string, string>,
    template: 'Template', iso: 'ISO',
    cluster: 'Cluster', source: 'Source', useTemplate: 'cloud-init template (recommended — 1-3 min, IP and account set automatically)', useIso: 'Install from ISO (without a template — finish in the console)',
    noTemplate: 'This cluster has no cloud-init template — choose an ISO or create a template first', noCi: 'no cloud-init',
    pickTemplate: 'Template', pickIso: 'ISO file', ostype: 'OS type', os: { l26: 'Linux', win11: 'Windows 11 / Server 2022 or later', win10: 'Windows 10 / Server 2019 or earlier', other: 'Other' } as Record<string, string>,
    names: 'Name', namesHelp: 'One VM uses this name; several get -01, -02 … (lowercase letters, digits, hyphens)', count: 'Count',
    cores: 'CPU (cores)', memory: 'Memory (GiB)', disk: 'Disk (GiB)', storage: 'Storage', bridge: 'Network bridge', vlan: 'VLAN (optional)', auto: 'Recommended',
    ip: 'IP', dhcp: 'DHCP', static: 'Static IP', ips: 'Static IPs (one per line, CIDR — e.g. 10.0.0.11/24)', gateway: 'Gateway', dns: 'DNS (optional)',
    ciuser: 'User name (optional)', sshKey: 'SSH public key (optional)', pwNote: 'Passwords are not part of the request — the administrator enters one when approving',
    ha: 'Add to HA (restart on another node if a node fails)', desc: 'Description (optional)',
    preview: 'Show plan', submit: 'Submit request', cancel: 'Cancel', close: 'Close',
    plan: 'Deployment plan', node: 'Node', why: 'Why',
    detail: 'Deployment request', log: 'Log', results: 'Results', vmid: 'VM ID',
    approve: 'Approve and run', reject: 'Reject', rejectReason: 'Reason (optional)', password: 'cloud-init password (optional, 8+ characters)', passwordHelp: 'Leave empty for SSH key only. Removed when the run ends',
    approverOnly: 'Only administrators with settings permission can approve or reject',
    confirmApprove: (n: number) => `Create ${n} VM(s) now?`,
    confirmReject: (names: string) => `Reject the deployment request "${names}"? A rejected request cannot be approved again.`,
    approvedBy: 'Approved', rejectedBy: 'Rejected', warnings: 'Notes', loadingOpts: 'Loading cluster information…', err: 'Error',
  },
}

const stColor = (s: string): any => ({ pending: 'warning', approved: 'info', running: 'info', done: 'success', failed: 'error', rejected: 'default', warning: 'warning' } as any)[s] || 'default'
const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '')

const EMPTY_FORM = {
  connId: '', mode: 'template' as 'template' | 'iso', template: '', iso: '', ostype: '', namePrefix: '', count: 1,
  cores: 2, memoryGiB: 4, diskGiB: 32, storage: '', bridge: '', vlan: '', ipMode: 'dhcp' as 'dhcp' | 'static', ips: '', gateway: '', dns: '',
  ciuser: '', sshKey: '', ha: false, description: '',
}

export default function DeployPage() {
  const locale = useLocale()
  const en = locale === 'en'
  const L = TEXT[en ? 'en' : 'ko']
  const { setPageInfo } = usePageTitle()
  const [list, setList] = useState<Req[]>([])
  const [canApprove, setCanApprove] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-rocket-2-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setList(j.requests || [])
      setCanApprove(!!j.canApprove)
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => {
    load()
    const id = new URLSearchParams(window.location.search).get('id')
    if (id) setOpen(id)
  }, [load])

  // 실행 중·승인됨이 있으면 5초마다 새로 고침
  const live = list.some(r => r.status === 'running' || r.status === 'approved')
  useEffect(() => {
    if (!live) return
    const t = setInterval(load, 5000)
    return () => clearInterval(t)
  }, [live, load])

  const [newOpen, setNewOpen] = useState(false)
  const current = list.find(r => r.id === open) || null

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Card variant='outlined'>
        <CardContent sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <Typography variant='body2' color='text.secondary' sx={{ flex: 1, minWidth: 260 }}>{L.intro}</Typography>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Button variant='outlined' onClick={load} startIcon={<i className='ri-refresh-line' />}>{L.refresh}</Button>
            <Button variant='contained' onClick={() => setNewOpen(true)} startIcon={<i className='ri-add-line' />}>{L.new}</Button>
          </Box>
        </CardContent>
      </Card>

      {error && <Alert severity='error'>{error}</Alert>}

      <Card variant='outlined'>
        {loading ? <Box sx={{ p: 3 }}><CircularProgress size={24} /></Box> : list.length === 0 ? (
          <Box sx={{ textAlign: 'center', py: 6, opacity: 0.7 }}>
            <i className='ri-rocket-2-line' style={{ fontSize: 32, opacity: 0.5 }} />
            <Typography sx={{ mt: 1 }}>{L.empty}</Typography>
          </Box>
        ) : (
          <Box sx={{ overflowX: 'auto' }}>
            <Table size='small'>
              <TableHead>
                <TableRow>
                  <TableCell>{L.colAt}</TableCell><TableCell>{L.colNames}</TableCell><TableCell>{L.colCluster}</TableCell><TableCell>{L.colSource}</TableCell>
                  <TableCell>{L.colSpec}</TableCell><TableCell>{L.colBy}</TableCell><TableCell>{L.colState}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {list.map(r => (
                  <TableRow key={r.id} hover sx={{ cursor: 'pointer' }} onClick={() => setOpen(r.id)}>
                    <TableCell sx={{ whiteSpace: 'nowrap', fontSize: '0.8rem' }}>{fmt(r.createdAt)}</TableCell>
                    <TableCell sx={{ fontWeight: 600 }}>{r.spec.names.join(', ')}</TableCell>
                    <TableCell>{r.spec.cluster}</TableCell>
                    <TableCell sx={{ fontSize: '0.8rem' }}>{r.spec.source.kind === 'template' ? `${L.template} ${r.spec.source.name}` : `${L.iso} ${String(r.spec.source.volid).split('/').pop()}`}</TableCell>
                    <TableCell sx={{ fontSize: '0.8rem', whiteSpace: 'nowrap' }}>{r.spec.cores}C · {r.spec.memoryMiB / 1024}GiB · {r.spec.diskGiB}GiB{r.spec.ha ? ' · HA' : ''}</TableCell>
                    <TableCell sx={{ fontSize: '0.8rem' }}>{r.createdBy.email || r.createdBy.userId}<Typography variant='caption' display='block' color='text.secondary'>{L.via[r.via]}{r.viaName ? ` (${r.viaName})` : ''}</Typography></TableCell>
                    <TableCell><Chip size='small' color={stColor(r.status)} label={L.st[r.status]} /></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
        )}
      </Card>

      {newOpen && <NewDialog L={L} en={en} onClose={() => setNewOpen(false)} onCreated={id => { setNewOpen(false); load(); setOpen(id) }} />}
      {current && <DetailDialog L={L} en={en} r={current} canApprove={canApprove} onClose={() => setOpen(null)} onChanged={load} />}
    </Box>
  )
}

function PlanTable({ L, en, placement }: { L: typeof TEXT.ko; en: boolean; placement: { name: string; node: string; reason: Bi }[] }) {
  return (
    <Table size='small'>
      <TableHead><TableRow><TableCell>{L.colNames}</TableCell><TableCell>{L.node}</TableCell><TableCell>{L.why}</TableCell></TableRow></TableHead>
      <TableBody>
        {placement.map(p => (
          <TableRow key={p.name}>
            <TableCell sx={{ fontWeight: 600 }}>{p.name}</TableCell>
            <TableCell>{p.node}</TableCell>
            <TableCell sx={{ fontSize: '0.8rem' }}>{en ? p.reason.en : p.reason.ko}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function NewDialog({ L, en, onClose, onCreated }: { L: typeof TEXT.ko; en: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const [opts, setOpts] = useState<any>(null)
  const [f, setF] = useState({ ...EMPTY_FORM })
  const [plan, setPlan] = useState<any>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const set = (k: keyof typeof EMPTY_FORM, v: any) => { setF(x => ({ ...x, [k]: v })); setPlan(null) }

  useEffect(() => {
    // 실패(권한 없음·엔진 응답 없음)면 오류만 보여 줌 — 예전에는 {error} 를 선택지로 넣어 화면이 깨짐 (opts.clusters.map)
    fetch(`${API}?options=1`).then(async r => ({ ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) })).then(({ ok, status, j }) => {
      if (!ok || !Array.isArray(j?.clusters)) { setErr(j?.error || `${L.err} (${status})`); return }
      setOpts(j)
      const c = (j.clusters || []).find((x: any) => !x.error) || j.clusters?.[0]
      if (c) {
        const ci = c.templates.filter((t: any) => t.cloudInit)
        setF(x => ({ ...x, connId: c.connId, mode: ci.length ? 'template' : 'iso', template: ci[0] ? String(ci[0].vmid) : '', bridge: c.bridges.includes('vmbr0') ? 'vmbr0' : c.bridges[0] || '' }))
      }
    }).catch(e => setErr(String(e?.message || e)))
  }, [L])

  const c = useMemo(() => opts?.clusters?.find((x: any) => x.connId === f.connId), [opts, f.connId])
  const ciTemplates = (c?.templates || []).filter((t: any) => t.cloudInit)

  const body = () => {
    const count = Math.max(1, Number(f.count) || 1)
    return {
      connId: f.connId,
      template: f.mode === 'template' ? f.template : undefined,
      iso: f.mode === 'iso' ? f.iso : undefined,
      ostype: f.mode === 'iso' && f.ostype ? f.ostype : undefined,
      namePrefix: f.namePrefix, count,
      cores: Number(f.cores), memoryGiB: Number(f.memoryGiB), diskGiB: Number(f.diskGiB),
      storage: f.storage || undefined, bridge: f.bridge || undefined, vlan: f.vlan === '' ? null : Number(f.vlan),
      ipMode: f.ipMode, ips: f.ipMode === 'static' ? f.ips.split(/\s+/).filter(Boolean) : undefined, gateway: f.gateway || undefined, dns: f.dns || undefined,
      ciuser: f.ciuser || undefined, sshKey: f.sshKey || undefined, ha: f.ha, description: f.description || undefined,
    }
  }

  const call = async (action: 'plan' | 'create') => {
    setBusy(true)
    setErr('')
    try {
      const res = await fetch(action === 'plan' ? `${API}?action=plan` : API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body()) })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      if (action === 'plan') setPlan(j)
      else onCreated(j.request.id)
    } catch (e: any) {
      setErr(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      <DialogTitle>{L.new}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        {!opts ? (err ? null : <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}><CircularProgress size={18} /><Typography variant='body2'>{L.loadingOpts}</Typography></Box>) : (
          <>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField select fullWidth size='small' label={L.cluster} value={f.connId} onChange={e => {
                  // 클러스터를 바꾸면 그 클러스터에 없는 템플릿·ISO·저장소·브리지를 지우고 새 클러스터 기본값으로 (예전엔 이전 템플릿 VMID 가 숨은 채 남음)
                  const nc = opts.clusters.find((x: any) => x.connId === e.target.value)
                  const nci = (nc?.templates || []).filter((t: any) => t.cloudInit)
                  setF(x => ({ ...x, connId: e.target.value, mode: nci.length ? x.mode : 'iso', template: nci[0] ? String(nci[0].vmid) : '', iso: '', storage: '', bridge: nc?.bridges?.includes('vmbr0') ? 'vmbr0' : nc?.bridges?.[0] || '' }))
                  setPlan(null)
                }}>
                  {opts.clusters.map((x: any) => <MenuItem key={x.connId} value={x.connId} disabled={!!x.error}>{x.cluster}{x.error ? ` — ${x.error}` : ''}</MenuItem>)}
                </TextField>
              </Grid>
            </Grid>

            <Box>
              <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.source}</Typography>
              <RadioGroup value={f.mode} onChange={e => set('mode', e.target.value)}>
                <FormControlLabel value='template' control={<Radio size='small' />} label={L.useTemplate} disabled={!ciTemplates.length} />
                <FormControlLabel value='iso' control={<Radio size='small' />} label={L.useIso} />
              </RadioGroup>
              {!ciTemplates.length && <Alert severity='info' sx={{ mt: 1 }}>{L.noTemplate}</Alert>}
            </Box>

            <Grid container spacing={1.5}>
              {f.mode === 'template' ? (
                <Grid size={{ xs: 12 }}>
                  <TextField select fullWidth size='small' label={L.pickTemplate} value={f.template} onChange={e => set('template', e.target.value)}>
                    {(c?.templates || []).map((t: any) => (
                      <MenuItem key={t.vmid} value={String(t.vmid)} disabled={!t.cloudInit}>
                        {t.name} ({t.vmid}) · {t.node} · {t.storage}{t.shared ? '' : ' (local)'} · {t.diskGiB}GiB{t.cloudInit ? '' : ` — ${L.noCi}`}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
              ) : (
                <>
                  <Grid size={{ xs: 12, sm: 8 }}>
                    <TextField select fullWidth size='small' label={L.pickIso} value={f.iso} onChange={e => set('iso', e.target.value)}>
                      {(c?.isos || []).map((i: any) => <MenuItem key={`${i.volid}@${i.node || ''}`} value={i.volid}>{i.name} · {i.node || 'shared'} · {i.sizeGiB}GiB</MenuItem>)}
                    </TextField>
                  </Grid>
                  <Grid size={{ xs: 12, sm: 4 }}>
                    <TextField select fullWidth size='small' label={L.ostype} value={f.ostype} onChange={e => set('ostype', e.target.value)}>
                      <MenuItem value=''>{L.auto}</MenuItem>
                      {Object.entries(L.os).map(([k, v]) => <MenuItem key={k} value={k}>{v}</MenuItem>)}
                    </TextField>
                  </Grid>
                </>
              )}
              <Grid size={{ xs: 12, sm: 8 }}><TextField fullWidth size='small' label={L.names} value={f.namePrefix} onChange={e => set('namePrefix', e.target.value.toLowerCase())} helperText={L.namesHelp} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}><TextField fullWidth size='small' type='number' label={L.count} value={f.count} inputProps={{ min: 1, max: opts.limits?.count || 10 }} onChange={e => set('count', e.target.value)} /></Grid>
              <Grid size={{ xs: 4 }}><TextField fullWidth size='small' type='number' label={L.cores} value={f.cores} onChange={e => set('cores', e.target.value)} /></Grid>
              <Grid size={{ xs: 4 }}><TextField fullWidth size='small' type='number' label={L.memory} value={f.memoryGiB} onChange={e => set('memoryGiB', e.target.value)} /></Grid>
              <Grid size={{ xs: 4 }}><TextField fullWidth size='small' type='number' label={L.disk} value={f.diskGiB} onChange={e => set('diskGiB', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 4 }}>
                <TextField select fullWidth size='small' label={L.storage} value={f.storage} onChange={e => set('storage', e.target.value)}>
                  <MenuItem value=''>{L.auto}</MenuItem>
                  {(c?.storages || []).map((s: any) => <MenuItem key={s.storage} value={s.storage}>{s.storage} · {s.type}{s.shared ? ' · shared' : ''} · {s.freeGiB}GiB</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, sm: 4 }}>
                <TextField select fullWidth size='small' label={L.bridge} value={f.bridge} onChange={e => set('bridge', e.target.value)}>
                  {(c?.bridges || []).map((b: string) => <MenuItem key={b} value={b}>{b}</MenuItem>)}
                </TextField>
              </Grid>
              <Grid size={{ xs: 6, sm: 4 }}><TextField fullWidth size='small' type='number' label={L.vlan} value={f.vlan} onChange={e => set('vlan', e.target.value)} /></Grid>
            </Grid>

            {f.mode === 'template' && (
              <Grid container spacing={1.5}>
                <Grid size={{ xs: 12 }}>
                  <RadioGroup row value={f.ipMode} onChange={e => set('ipMode', e.target.value)}>
                    <FormControlLabel value='dhcp' control={<Radio size='small' />} label={L.dhcp} />
                    <FormControlLabel value='static' control={<Radio size='small' />} label={L.static} />
                  </RadioGroup>
                </Grid>
                {f.ipMode === 'static' && (
                  <>
                    <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' multiline minRows={2} label={L.ips} value={f.ips} onChange={e => set('ips', e.target.value)} /></Grid>
                    <Grid size={{ xs: 6, sm: 3 }}><TextField fullWidth size='small' label={L.gateway} value={f.gateway} onChange={e => set('gateway', e.target.value)} /></Grid>
                    <Grid size={{ xs: 6, sm: 3 }}><TextField fullWidth size='small' label={L.dns} value={f.dns} onChange={e => set('dns', e.target.value)} /></Grid>
                  </>
                )}
                <Grid size={{ xs: 12, sm: 4 }}><TextField fullWidth size='small' label={L.ciuser} value={f.ciuser} onChange={e => set('ciuser', e.target.value)} /></Grid>
                <Grid size={{ xs: 12, sm: 8 }}><TextField fullWidth size='small' label={L.sshKey} value={f.sshKey} onChange={e => set('sshKey', e.target.value)} helperText={L.pwNote} /></Grid>
              </Grid>
            )}

            <FormControlLabel control={<Switch checked={f.ha} onChange={e => set('ha', e.target.checked)} />} label={L.ha} />
            <TextField fullWidth size='small' label={L.desc} value={f.description} onChange={e => set('description', e.target.value)} />

            {plan && (
              <Box>
                <Divider sx={{ mb: 1 }} />
                <Typography variant='subtitle2' sx={{ fontWeight: 700, mb: 1 }}>{L.plan} — {plan.spec.cluster} · {plan.spec.storage} · {plan.spec.bridge}{plan.spec.vlan ? ` (VLAN ${plan.spec.vlan})` : ''}</Typography>
                <PlanTable L={L} en={en} placement={plan.placement} />
                {plan.warnings?.length > 0 && <Alert severity='warning' sx={{ mt: 1 }}>{plan.warnings.map((w: Bi) => (en ? w.en : w.ko)).join(' / ')}</Alert>}
              </Box>
            )}
          </>
        )}
        {err && <Alert severity='error'>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button variant='outlined' onClick={() => call('plan')} disabled={busy || !opts || !f.namePrefix} startIcon={busy && !plan ? <CircularProgress size={14} /> : <i className='ri-route-line' />}>{L.preview}</Button>
        <Button variant='contained' onClick={() => call('create')} disabled={busy || !plan} startIcon={<i className='ri-send-plane-line' />}>{L.submit}</Button>
      </DialogActions>
    </Dialog>
  )
}

function DetailDialog({ L, en, r, canApprove, onClose, onChanged }: { L: typeof TEXT.ko; en: boolean; r: Req; canApprove: boolean; onClose: () => void; onChanged: () => void }) {
  const { confirm, confirmDialog } = useConfirm()
  const [password, setPassword] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const s = r.spec

  const act = async (action: 'approve' | 'reject') => {
    if (action === 'approve' && !(await confirm({ title: L.approve, message: L.confirmApprove(r.placement.length), confirmLabel: L.approve, color: 'primary' }))) return
    if (action === 'reject' && !(await confirm({ title: L.reject, message: L.confirmReject(s.names.join(', ')), confirmLabel: L.reject }))) return
    setBusy(true)
    setErr('')
    try {
      const res = await fetch(`${API}?action=${action}&id=${encodeURIComponent(r.id)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(action === 'approve' ? { password } : { reason }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setPassword('')
      onChanged()
    } catch (e: any) {
      setErr(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      {confirmDialog}
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        {L.detail} — {s.names.join(', ')} <Chip size='small' color={stColor(r.status)} label={L.st[r.status]} />
      </DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Typography variant='body2'>
          {s.cluster} · {s.source.kind === 'template' ? `${L.template} ${s.source.name} (${s.source.vmid})` : `${L.iso} ${String(s.source.volid).split('/').pop()} (${L.os[s.source.ostype] || s.source.ostype})`}
          {' · '}{s.cores}C · {s.memoryMiB / 1024}GiB · {s.diskGiB}GiB · {s.storage} · {s.bridge}{s.vlan ? ` VLAN ${s.vlan}` : ''}
          {s.source.kind === 'template' ? ` · ${s.ipMode === 'static' ? `${L.static} ${(s.ips || []).join(', ')} gw ${s.gateway}` : L.dhcp}${s.ciuser ? ` · ${s.ciuser}` : ''}${s.sshKey ? ' · SSH key' : ''}` : ''}
          {s.ha ? ' · HA' : ''}
        </Typography>
        <Typography variant='caption' color='text.secondary'>
          {fmt(r.createdAt)} · {r.createdBy.email || r.createdBy.userId} ({L.via[r.via]}{r.viaName ? ` ${r.viaName}` : ''})
          {r.approvedBy ? ` · ${L.approvedBy} ${r.approvedBy.email || ''} ${fmt(r.approvedBy.at)}` : ''}
          {r.rejectedBy ? ` · ${L.rejectedBy} ${r.rejectedBy.email || ''} ${fmt(r.rejectedBy.at)}${r.rejectedBy.reason ? ` — ${r.rejectedBy.reason}` : ''}` : ''}
        </Typography>

        {r.status === 'pending' ? (
          <>
            <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.plan}</Typography>
            <PlanTable L={L} en={en} placement={r.placement} />
          </>
        ) : (
          <>
            <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.results}</Typography>
            <Table size='small'>
              <TableHead><TableRow><TableCell>{L.colNames}</TableCell><TableCell>{L.node}</TableCell><TableCell>{L.vmid}</TableCell><TableCell>IP</TableCell><TableCell>{L.colState}</TableCell></TableRow></TableHead>
              <TableBody>
                {r.results.map(x => (
                  <TableRow key={x.name}>
                    <TableCell sx={{ fontWeight: 600 }}>{x.name}</TableCell>
                    <TableCell>{x.node}</TableCell>
                    <TableCell>{x.vmid ?? ''}</TableCell>
                    <TableCell sx={{ fontFamily: 'monospace' }}>{x.ip || ''}</TableCell>
                    <TableCell>
                      <Chip size='small' color={stColor(x.status)} label={L.rs[x.status] || x.status} />
                      {(x.error || x.note) && <Typography variant='caption' display='block' color={x.error ? 'error' : 'text.secondary'}>{x.error || (en ? x.note!.en : x.note!.ko)}</Typography>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}

        {r.log.length > 0 && (
          <Box>
            <Typography variant='subtitle2' sx={{ fontWeight: 700, mb: 0.5 }}>{L.log}</Typography>
            <Box sx={{ maxHeight: 200, overflowY: 'auto', border: 1, borderColor: 'divider', borderRadius: 1, p: 1, fontSize: '0.78rem', fontFamily: 'monospace' }}>
              {r.log.map((l, i) => (
                <div key={i} style={{ color: l.ok ? undefined : 'var(--mui-palette-error-main)' }}>{new Date(l.at).toLocaleTimeString()} {en ? l.text.en : l.text.ko}</div>
              ))}
            </Box>
          </Box>
        )}

        {r.status === 'pending' && (canApprove ? (
          <Grid container spacing={1.5}>
            {s.source.kind === 'template' && (
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField fullWidth size='small' type='password' autoComplete='new-password' label={L.password} value={password} onChange={e => setPassword(e.target.value)} helperText={L.passwordHelp} />
              </Grid>
            )}
            <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.rejectReason} value={reason} onChange={e => setReason(e.target.value)} /></Grid>
          </Grid>
        ) : <Alert severity='info'>{L.approverOnly}</Alert>)}
        {err && <Alert severity='error'>{err}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{L.close}</Button>
        {r.status === 'pending' && canApprove && (
          <>
            <Button color='error' variant='outlined' onClick={() => act('reject')} disabled={busy}>{L.reject}</Button>
            <Button variant='contained' onClick={() => act('approve')} disabled={busy} startIcon={busy ? <CircularProgress size={14} color='inherit' /> : <i className='ri-check-line' />}>{L.approve}</Button>
          </>
        )}
      </DialogActions>
    </Dialog>
  )
}
