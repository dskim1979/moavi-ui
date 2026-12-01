'use client'

// MOAVI GPU 관리 화면 — GPU 현황과 패스스루·vGPU 할당/해제 (한국어·영문)
//  목록: /api/v1/moavi/gpu (탐지·할당·사용률)   할당·해제: /api/v1/moavi/gpu/manage
//  vGPU 호스트 준비(점검·자동 설정, 드라이버는 안내): components/moavi/MoaviGpuHost (v1.5.0~ upstream GPU 화면에도 버튼으로 붙음)
//  화면 문구는 TEXT(ko/en), API 오류·사유 문구는 서버가 화면 언어(NEXT_LOCALE)에 맞춰 돌려줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/gpu/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, FormControlLabel, IconButton, InputLabel, LinearProgress, MenuItem, Radio, RadioGroup, Select, Table,
  TableBody, TableCell, TableContainer, TableHead, TableRow, Tooltip, Typography,
} from '@mui/material'

import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { MOAVI_ENTERPRISE_FEATURE } from '@/lib/moavi/edition'
import { HOST_TEXT, HostDialog, type HostNode } from '@/components/moavi/MoaviGpuHost'

type Metrics = { util: number | null; memUsedMiB: number | null; memTotalMiB: number | null; tempC: number | null } | null
type VmRef = { vmid: number; name: string; status: string; slot: string }
type Vgpu = VmRef & { profile: string; metrics: Metrics; metricsNote: string | null }
type Gpu = {
  connId: string; cluster: string; node: string; pciId: string; vendor: string; model: string; iommuGroup: number | null
  mdev: boolean; vfs: number; mode: 'passthrough' | 'vgpu' | null; vm: VmRef | null; vgpus: Vgpu[]
  metrics: Metrics; metricsNote: string | null
}
type Profile = { type: string; name: string; description: string; available: number }
type ManageInfo = {
  gpu: { pciId: string; model: string; vfs: number; mdev: boolean }
  profiles: Profile[]
  mappings: { id: string; mdev: boolean; description: string }[]
  vms: { vmid: number; name: string; status: string }[]
  canManageMappings: boolean
  provider: boolean
}

const TEXT = {
  ko: {
    title: 'GPU 관리', subtitle: 'GPU 현황과 패스스루·vGPU 할당',
    total: '전체 GPU', assigned: '할당', vgpuVms: 'vGPU 사용 VM', idle: '유휴', vgpuCapable: 'vGPU 가능 GPU', avg: '평균 사용률',
    partial: '일부 클러스터 조회 실패', list: 'GPU 목록', refresh: '새로 고침',
    colGpu: 'GPU', colWhere: '위치', colMode: '방식', colVms: '할당 VM', colUtil: '사용률', colAction: '작업',
    none: '탐지된 GPU 없음 — NVIDIA·AMD GPU 노드 연결 시 표시',
    vgpuOk: 'vGPU 가능', passOnly: '패스스루만', passOnlyTip: 'vGPU 프로필은 호스트에 NVIDIA vGPU 매니저 드라이버 필요',
    passthrough: '패스스루', unassigned: '미할당', release: '할당 해제', assign: '할당', memory: '메모리',
    footer: [
      '할당은 Proxmox 리소스 매핑 사용 (없으면 자동 생성 — 연결 관리 권한·연결 토큰의 Mapping.Modify 권한 필요).',
      'vGPU 라이선스는 VM 안 NVIDIA 게스트 드라이버에 적용, 할당과 별개.',
      '실행 중인 VM 은 다음 시작 때 반영.',
    ],
    releaseTitle: 'GPU 할당 해제', cancel: '취소',
    releaseBody: (vm: string, gpu: string, what: string, slot: string, running: boolean) =>
      `${vm} 에서 ${gpu} ${what} 해제 (${slot} 삭제).${running ? ' 실행 중이라 다음 시작 때 반영.' : ''}`,
    released: (vm: string, pending: boolean) => `${vm} 에서 GPU 해제됨${pending ? ' — 실행 중, 정지 후 시작 시 적용' : ''}`,
    assignTitle: 'GPU 할당', notProvider: 'GPU 할당은 기본(provider) 테넌트에서만 가능.',
    passDesc: 'GPU 전체를 VM 1대에', vgpuDesc: '프로필 단위로 여러 VM 이 공유',
    passBlocked: 'vGPU 사용 중인 GPU 는 패스스루 불가.',
    noProfiles: (sriov: boolean) => `vGPU 프로필 없음. 호스트(Proxmox)에 NVIDIA vGPU 매니저 드라이버 설치 시 표시${sriov ? ' (SR-IOV GPU 는 VF 활성화도 필요)' : ''}. 라이선스는 VM 게스트 드라이버에만 필요.`,
    profile: 'vGPU 프로필', pickProfile: '프로필 선택', left: (n: number) => `남은 ${n}`,
    pp: {
      step1: '① 용도', step2: '② 메모리 크기 (VM 하나에 줄 GPU 메모리)',
      series: {
        Q: ['가상 워크스테이션', '설계·CAD·3D·영상, CUDA — vWS 라이선스'],
        B: ['가상 PC', '일반 업무용 가상 데스크톱 — vPC 라이선스'],
        A: ['가상 앱', '원격 앱·세션 공유(RDSH), 1280×1024 — vApps 라이선스'],
        C: ['연산 (AI·HPC)', '그래픽 출력 없는 AI·머신러닝 — NVIDIA AI Enterprise'],
        X: ['기타', ''],
      } as Record<string, string[]>,
      perGpu: (n: number) => `GPU 1개에 최대 ${n}대`,
      heads: (n: number) => `화면 ${n}개`,
      upTo: (r: string) => `최대 ${r}`,
      full: '사용 불가',
      sameSize: '한 GPU 에는 같은 메모리 크기의 vGPU 만 공존. 남은 수 0 이면 다른 크기가 사용 중.',
      selected: '선택',
    },
    targetVm: (node: string) => `대상 VM (${node})`, pickVm: 'VM 선택', noVm: '할당할 수 있는 VM 이 없습니다',
    runningNote: '실행 중인 VM — 설정은 즉시 저장, 정지 후 시작 시 적용.',
    newMapping: (vgpu: boolean) => `이 GPU 의 ${vgpu ? 'vGPU(mdev) ' : ''}리소스 매핑이 없어 새로 생성.`,
    noMapPerm: '리소스 매핑 없음·생성 권한(연결 관리) 없음. 관리자에게 요청.',
    guestNote: '제 성능을 내려면 VM 에 NVIDIA vGPU 게스트 드라이버 설치·라이선스(라이선스 서버 또는 클라이언트 토큰) 설정 필요.',
    assigned_: (vm: string, what: string, slot: string, mapping: string | null, pending: boolean) =>
      `${vm} 에 ${what} 할당됨 (${slot}${mapping ? `, 매핑 ${mapping} 생성` : ''})${pending ? ' — 실행 중, 다음 시작 때 적용' : ''}`,
    whatVgpu: (p: string) => `vGPU ${p}`, whatPass: 'GPU 패스스루', err: '오류',
    host: HOST_TEXT.ko,
  },
  en: {
    title: 'GPU Management', subtitle: 'GPU inventory and passthrough / vGPU assignment',
    total: 'Total GPUs', assigned: 'Assigned', vgpuVms: 'vGPU VMs', idle: 'Idle', vgpuCapable: 'vGPU-capable', avg: 'Avg. utilization',
    partial: 'Some clusters could not be queried', list: 'GPUs', refresh: 'Refresh',
    colGpu: 'GPU', colWhere: 'Location', colMode: 'Mode', colVms: 'Assigned VMs', colUtil: 'Utilization', colAction: 'Actions',
    none: 'No GPUs detected — GPUs appear once a node with NVIDIA or AMD GPUs is connected',
    vgpuOk: 'vGPU capable', passOnly: 'Passthrough only', passOnlyTip: 'vGPU profiles appear once the NVIDIA vGPU manager driver is installed on the host',
    passthrough: 'Passthrough', unassigned: 'Unassigned', release: 'Release', assign: 'Assign', memory: 'Memory',
    footer: [
      'Uses Proxmox resource mappings (auto-created if missing — needs connection management permission and Mapping.Modify on the connection token).',
      'The vGPU license applies to the NVIDIA guest driver inside the VM and is separate from assignment.',
      'Running VMs pick up the change at their next start.',
    ],
    releaseTitle: 'Release GPU', cancel: 'Cancel',
    releaseBody: (vm: string, gpu: string, what: string, slot: string, running: boolean) =>
      `Release ${gpu} ${what} from ${vm} (removes ${slot}).${running ? ' The VM is running, so this applies at its next start.' : ''}`,
    released: (vm: string, pending: boolean) => `Released the GPU from ${vm}${pending ? ' — the VM is running; stop and start it to apply' : ''}`,
    assignTitle: 'Assign GPU', notProvider: 'GPU assignment is only available in the default (provider) tenant.',
    passDesc: 'Whole GPU to one VM', vgpuDesc: 'Shared by several VMs, per profile',
    passBlocked: 'A GPU in use as vGPU cannot be passed through.',
    noProfiles: (sriov: boolean) => `No vGPU profiles. They appear after installing the NVIDIA vGPU manager driver on the Proxmox host${sriov ? ' (SR-IOV GPUs also need VFs enabled)' : ''}. Only the VM guest driver needs a license.`,
    profile: 'vGPU profile', pickProfile: 'Choose a profile', left: (n: number) => `${n} left`,
    pp: {
      step1: '① Use', step2: '② Memory size (GPU memory per VM)',
      series: {
        Q: ['Virtual workstation', 'Design, CAD, 3D, video, CUDA — vWS license'],
        B: ['Virtual PC', 'Office virtual desktops — vPC license'],
        A: ['Virtual apps', 'Shared remote apps/sessions (RDSH), 1280×1024 — vApps license'],
        C: ['Compute (AI·HPC)', 'AI and machine learning, no display — NVIDIA AI Enterprise'],
        X: ['Other', ''],
      } as Record<string, string[]>,
      perGpu: (n: number) => `up to ${n} per GPU`,
      heads: (n: number) => `${n} display(s)`,
      upTo: (r: string) => `up to ${r}`,
      full: 'unavailable',
      sameSize: 'One GPU can only host vGPUs of the same memory size. 0 left means another size is already using that GPU.',
      selected: 'Selected',
    },
    targetVm: (node: string) => `Target VM (${node})`, pickVm: 'Choose a VM', noVm: 'No VM available to assign',
    runningNote: 'This VM is running — the setting is saved now and applies after you stop and start the VM.',
    newMapping: (vgpu: boolean) => `No ${vgpu ? 'vGPU (mdev) ' : ''}resource mapping points to this GPU; one will be created.`,
    noMapPerm: 'No resource mapping and no permission to create one (connection management). Ask an administrator.',
    guestNote: 'Install the NVIDIA vGPU guest driver in the VM and configure its license (license server or client token) for full GPU performance.',
    assigned_: (vm: string, what: string, slot: string, mapping: string | null, pending: boolean) =>
      `Assigned ${what} to ${vm} (${slot}${mapping ? `, created mapping ${mapping}` : ''})${pending ? ' — the VM is running; applies at its next start' : ''}`,
    whatVgpu: (p: string) => `vGPU ${p}`, whatPass: 'GPU passthrough', err: 'Error',
    host: HOST_TEXT.en,
  },
}
type Txt = typeof TEXT.ko

const shortModel = (name: string) => String(name || '').replace(/^.*\[(.+)\]$/, '$1').replace(/NVIDIA Corporation\s*/i, '').trim()
const utilColor = (v: number | null | undefined) => (v === null || v === undefined ? undefined : v >= 90 ? '#ef4444' : v >= 70 ? '#f59e0b' : '#22c55e')
const vmLabel = (v: { name: string; vmid: number }) => `${v.name} (${v.vmid})`

async function api(url: string, L: Txt, init?: RequestInit) {
  const res = await fetch(url, init)
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j?.error) throw new Error(j?.error || `${L.err} (${res.status})`)
  return j
}

function StatusDot({ status }: { status: string }) {
  return <Box component='span' sx={{ display: 'inline-block', width: 7, height: 7, borderRadius: '50%', mr: 0.75, bgcolor: status === 'running' ? '#22c55e' : 'text.disabled' }} />
}

function Util({ m, note, L }: { m: Metrics; note: string | null; L: Txt }) {
  if (m?.util === null || m?.util === undefined) {
    return <Tooltip title={note || ''}><Typography noWrap variant='caption' sx={{ opacity: 0.55 }}>{note || '—'}</Typography></Tooltip>
  }
  const mem = m.memTotalMiB ? Math.round(((m.memUsedMiB || 0) / m.memTotalMiB) * 100) : null
  return (
    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 140 }}>
      <LinearProgress variant='determinate' value={Math.min(100, m.util)} sx={{ flex: 1, height: 6, borderRadius: 3, '& .MuiLinearProgress-bar': { bgcolor: utilColor(m.util) } }} />
      <Typography variant='caption' sx={{ fontFamily: 'monospace', minWidth: 34, textAlign: 'right' }}>{m.util}%</Typography>
      {mem !== null && <Typography variant='caption' sx={{ opacity: 0.6 }}>{L.memory} {mem}%</Typography>}
    </Box>
  )
}

function Stat({ label, value, color }: { label: string; value: any; color?: string }) {
  return (
    <Card variant='outlined' sx={{ flex: '1 1 140px' }}>
      <CardContent sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
        <Typography variant='caption' color='text.secondary' fontWeight={700}>{label}</Typography>
        <Typography variant='h5' fontWeight={800} sx={{ color }}>{value}</Typography>
      </CardContent>
    </Card>
  )
}

// Enterprise 전용 (커뮤니티판·라이선스 없음이면 Enterprise 안내) — lib/moavi/edition.ts
export default function MoaviGpuPage() {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']

  return (
    <EnterpriseGuard requiredFeature={MOAVI_ENTERPRISE_FEATURE} featureName={L.title}>
      <MoaviGpuContent />
    </EnterpriseGuard>
  )
}

function MoaviGpuContent() {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const { setPageInfo } = usePageTitle()
  const [data, setData] = useState<any>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState<{ sev: 'success' | 'info' | 'error'; msg: string } | null>(null)
  const [assignFor, setAssignFor] = useState<Gpu | null>(null)
  const [releaseOf, setReleaseOf] = useState<{ g: Gpu; v: VmRef; profile?: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [hostFor, setHostFor] = useState<{ connId: string; node: string } | null | undefined>(undefined) // undefined = 닫힘, null = 노드 미선택

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-cpu-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  const load = useCallback(async (fresh = false) => {
    setLoading(true)
    try {
      setData(await api(`/api/v1/moavi/gpu${fresh ? '?fresh=1' : ''}`, L))
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => { load() }, [load])

  const gpus: Gpu[] = data?.gpus || []
  const nvidiaNodes = useMemo(() => {
    const seen = new Map<string, HostNode>()
    gpus.filter(g => /nvidia/i.test(`${g.vendor} ${g.model}`)).forEach(g => seen.set(`${g.connId}/${g.node}`, { connId: g.connId, node: g.node, cluster: g.cluster }))
    return [...seen.values()]
  }, [gpus])
  const s = data?.summary || {}

  const release = async () => {
    if (!releaseOf) return
    setBusy(true)
    try {
      const { g, v } = releaseOf
      const q = new URLSearchParams({ connId: g.connId, node: g.node, vmid: String(v.vmid), slot: v.slot })
      const j = await api(`/api/v1/moavi/gpu/manage?${q}`, L, { method: 'DELETE' })
      setNotice({ sev: 'success', msg: L.released(vmLabel(v), !!j.pending) })
      setReleaseOf(null)
      load(true)
    } catch (e: any) {
      setNotice({ sev: 'error', msg: e?.message || String(e) })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
      <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
        <Stat label={L.total} value={s.total ?? '—'} />
        <Stat label={L.assigned} value={s.assigned ?? '—'} color='#1668e3' />
        <Stat label={L.vgpuVms} value={s.vgpuVms ?? '—'} color='#7c3aed' />
        <Stat label={L.idle} value={s.idle ?? '—'} />
        <Stat label={L.vgpuCapable} value={s.vgpuCapable ?? '—'} />
        <Stat label={L.avg} value={s.avgUtil === null || s.avgUtil === undefined ? '—' : `${s.avgUtil}%`} color={utilColor(s.avgUtil)} />
      </Box>

      {notice && <Alert severity={notice.sev} onClose={() => setNotice(null)}>{notice.msg}</Alert>}
      {error && <Alert severity='error'>{error}</Alert>}
      {data?.errors?.length > 0 && (
        <Alert severity='warning'>{L.partial}: {data.errors.map((e: any) => `${e.connection} — ${e.error}`).join(' / ')}</Alert>
      )}

      <Card variant='outlined'>
        <Box sx={{ display: 'flex', alignItems: 'center', px: 2, py: 1.25, gap: 1 }}>
          <Typography fontWeight={700} sx={{ flex: 1 }}>{L.list}</Typography>
          <Button size='small' variant='outlined' startIcon={<i className='ri-tools-line' />} disabled={!nvidiaNodes.length}
            onClick={() => setHostFor(nvidiaNodes.length === 1 ? { connId: nvidiaNodes[0].connId, node: nvidiaNodes[0].node } : null)}>
            {L.host.open}
          </Button>
          <Tooltip title={L.refresh}>
            <span><IconButton size='small' onClick={() => load(true)} disabled={loading}><i className='ri-refresh-line' /></IconButton></span>
          </Tooltip>
        </Box>
        {loading && <LinearProgress />}
        <TableContainer>
          <Table size='small'>
            <TableHead>
              <TableRow>
                <TableCell>{L.colGpu}</TableCell>
                <TableCell>{L.colWhere}</TableCell>
                <TableCell>{L.colMode}</TableCell>
                <TableCell>{L.colVms}</TableCell>
                <TableCell>{L.colUtil}</TableCell>
                <TableCell align='right'>{L.colAction}</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {!loading && gpus.length === 0 && (
                <TableRow><TableCell colSpan={6} align='center' sx={{ py: 5, opacity: 0.7 }}>{L.none}</TableCell></TableRow>
              )}
              {gpus.map(g => {
                const vmRows: { v: VmRef; profile?: string; m: Metrics; note: string | null }[] = g.vm
                  ? [{ v: g.vm, m: g.metrics, note: g.metricsNote }]
                  : g.vgpus.map(v => ({ v, profile: v.profile, m: v.metrics, note: v.metricsNote }))
                return (
                  <TableRow key={`${g.connId}/${g.node}/${g.pciId}`} sx={{ verticalAlign: 'top' }}>
                    <TableCell>
                      <Typography fontWeight={700} variant='body2'>{shortModel(g.model)}</Typography>
                      <Box sx={{ display: 'flex', gap: 0.5, mt: 0.5, flexWrap: 'wrap' }}>
                        <Chip size='small' variant='outlined' label={g.vendor} />
                        {g.mdev
                          ? <Chip size='small' color='secondary' variant='outlined' label={L.vgpuOk} />
                          : <Tooltip title={L.passOnlyTip}><Chip size='small' variant='outlined' label={L.passOnly} /></Tooltip>}
                        {g.vfs > 0 && <Chip size='small' variant='outlined' label={`SR-IOV VF ${g.vfs}`} />}
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Typography variant='body2'>{g.cluster} / {g.node}</Typography>
                      <Typography variant='caption' sx={{ opacity: 0.6, fontFamily: 'monospace' }}>
                        {g.pciId.replace(/^0000:/, '')}{g.iommuGroup !== null ? ` · IOMMU ${g.iommuGroup}` : ''}
                      </Typography>
                    </TableCell>
                    <TableCell>
                      {g.mode === 'passthrough' && <Chip size='small' color='primary' label={L.passthrough} />}
                      {g.mode === 'vgpu' && <Chip size='small' color='secondary' label={`vGPU ×${g.vgpus.length}`} />}
                      {!g.mode && <Chip size='small' variant='outlined' label={L.unassigned} />}
                    </TableCell>
                    <TableCell>
                      {vmRows.length === 0 && <Typography variant='caption' sx={{ opacity: 0.5 }}>—</Typography>}
                      {vmRows.map(({ v, profile }) => (
                        <Box key={`${v.vmid}/${v.slot}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.5, minHeight: 28 }}>
                          <Typography variant='body2' noWrap><StatusDot status={v.status} />{v.name} <Box component='span' sx={{ opacity: 0.5 }}>({v.vmid})</Box></Typography>
                          {profile && <Chip size='small' variant='outlined' label={profile} sx={{ ml: 0.5 }} />}
                          <Tooltip title={`${L.release} (${v.slot})`}>
                            <IconButton size='small' onClick={() => setReleaseOf({ g, v, profile })}><i className='ri-link-unlink' style={{ fontSize: 16 }} /></IconButton>
                          </Tooltip>
                        </Box>
                      ))}
                    </TableCell>
                    <TableCell>
                      {vmRows.length === 0
                        ? <Typography variant='caption' sx={{ opacity: 0.5 }}>—</Typography>
                        : vmRows.map(({ v, m, note }) => <Box key={`${v.vmid}/${v.slot}`} sx={{ minHeight: 28, display: 'flex', alignItems: 'center' }}><Util m={m} note={note} L={L} /></Box>)}
                    </TableCell>
                    <TableCell align='right'>
                      <Button size='small' variant='outlined' startIcon={<i className='ri-add-line' />}
                        disabled={g.mode === 'passthrough' || (g.mode === 'vgpu' && !g.mdev)}
                        onClick={() => setAssignFor(g)}>
                        {L.assign}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </TableContainer>
      </Card>

      <Box>
        {L.footer.map(line => <Typography key={line} variant='caption' color='text.secondary' component='div'>· {line}</Typography>)}
      </Box>

      {assignFor && (
        <AssignDialog
          gpu={assignFor}
          L={L}
          onClose={() => setAssignFor(null)}
          onDone={(msg: string) => { setAssignFor(null); setNotice({ sev: 'success', msg }); load(true) }}
          onHostSetup={() => { const g = assignFor; setAssignFor(null); setHostFor({ connId: g.connId, node: g.node }) }}
        />
      )}

      {hostFor !== undefined && (
        <HostDialog nodes={nvidiaNodes} initial={hostFor} onClose={() => { setHostFor(undefined); load(true) }} />
      )}

      <Dialog open={!!releaseOf} onClose={() => !busy && setReleaseOf(null)} maxWidth='xs' fullWidth>
        <DialogTitle>{L.releaseTitle}</DialogTitle>
        <DialogContent>
          {releaseOf && (
            <Typography variant='body2'>
              {L.releaseBody(vmLabel(releaseOf.v), shortModel(releaseOf.g.model), releaseOf.profile ? `vGPU(${releaseOf.profile})` : L.passthrough, releaseOf.v.slot, releaseOf.v.status === 'running')}
            </Typography>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setReleaseOf(null)} disabled={busy}>{L.cancel}</Button>
          <Button color='error' variant='contained' onClick={release} disabled={busy} startIcon={busy ? <CircularProgress size={16} /> : undefined}>{L.release}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}

function AssignDialog({ gpu, L, onClose, onDone, onHostSetup }: { gpu: Gpu; L: Txt; onClose: () => void; onDone: (msg: string) => void; onHostSetup: () => void }) {
  const [info, setInfo] = useState<ManageInfo | null>(null)
  const [loadError, setLoadError] = useState('')
  const [mode, setMode] = useState<'passthrough' | 'vgpu'>(gpu.mode === 'vgpu' ? 'vgpu' : 'passthrough')
  const [profile, setProfile] = useState('')
  const [vmid, setVmid] = useState<number | ''>('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const q = new URLSearchParams({ connId: gpu.connId, node: gpu.node, pciId: gpu.pciId })
    api(`/api/v1/moavi/gpu/manage?${q}`, L)
      .then((j: ManageInfo) => setInfo(j))
      .catch(e => setLoadError(e?.message || String(e)))
  }, [gpu, L])

  const taken = useMemo(() => new Set([...(gpu.vm ? [gpu.vm.vmid] : []), ...gpu.vgpus.map(v => v.vmid)]), [gpu])
  const vms = (info?.vms || []).filter(v => !taken.has(v.vmid))
  const passDisabled = gpu.mode === 'vgpu'
  const vgpuDisabled = !info?.profiles.length
  const selProfile = info?.profiles.find(p => p.type === profile)
  const selVm = vms.find(v => v.vmid === vmid)
  const needMapping = info && !info.mappings.some(m => (mode === 'vgpu' ? m.mdev : true))
  const canSubmit = !!info?.provider && !!selVm && (mode === 'passthrough' ? !passDisabled : !!selProfile && selProfile.available > 0) && !(needMapping && !info?.canManageMappings)

  const submit = async () => {
    setBusy(true)
    setError('')
    try {
      const j = await api('/api/v1/moavi/gpu/manage', L, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connId: gpu.connId, node: gpu.node, pciId: gpu.pciId, vmid, mode, profile: mode === 'vgpu' ? profile : undefined }),
      })
      const what = mode === 'vgpu' ? L.whatVgpu(selProfile?.name || profile) : L.whatPass
      onDone(L.assigned_(selVm ? vmLabel(selVm) : String(vmid), what, j.slot, j.mappingCreated ? j.mapping : null, !!j.pending))
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open onClose={() => !busy && onClose()} maxWidth='sm' fullWidth>
      <DialogTitle>{L.assignTitle} — {shortModel(gpu.model)} <Typography component='span' variant='body2' sx={{ opacity: 0.6 }}>({gpu.node} · {gpu.pciId.replace(/^0000:/, '')})</Typography></DialogTitle>
      <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {!info && !loadError && <LinearProgress />}
        {loadError && <Alert severity='error'>{loadError}</Alert>}
        {info && (
          <>
            {!info.provider && <Alert severity='warning'>{L.notProvider}</Alert>}

            <RadioGroup row value={mode} onChange={e => setMode(e.target.value as 'passthrough' | 'vgpu')}>
              <FormControlLabel value='passthrough' disabled={passDisabled} control={<Radio />}
                label={<Box><Typography variant='body2' fontWeight={700}>{L.passthrough}</Typography><Typography variant='caption' color='text.secondary'>{L.passDesc}</Typography></Box>} />
              <FormControlLabel value='vgpu' disabled={vgpuDisabled} control={<Radio />}
                label={<Box><Typography variant='body2' fontWeight={700}>vGPU</Typography><Typography variant='caption' color='text.secondary'>{L.vgpuDesc}</Typography></Box>} />
            </RadioGroup>
            {passDisabled && <Typography variant='caption' color='text.secondary'>{L.passBlocked}</Typography>}
            {vgpuDisabled && (
              <Alert severity='info' action={/nvidia/i.test(`${gpu.vendor} ${gpu.model}`) ? <Button size='small' color='inherit' onClick={onHostSetup}>{L.host.openFor}</Button> : undefined}>
                {L.noProfiles(info.gpu.vfs > 0)}
              </Alert>
            )}

            {mode === 'vgpu' && !vgpuDisabled && (
              <ProfilePicker profiles={info.profiles} value={profile} onChange={setProfile} L={L} />
            )}

            <FormControl fullWidth size='small'>
              <InputLabel shrink>{L.targetVm(gpu.node)}</InputLabel>
              <Select notched label={L.targetVm(gpu.node)} value={vmid} onChange={e => setVmid(Number(e.target.value))} displayEmpty>
                <MenuItem value='' disabled><em>{vms.length ? L.pickVm : L.noVm}</em></MenuItem>
                {vms.map(v => (
                  <MenuItem key={v.vmid} value={v.vmid}><StatusDot status={v.status} />{v.name} <Box component='span' sx={{ opacity: 0.5, ml: 0.5 }}>({v.vmid})</Box></MenuItem>
                ))}
              </Select>
            </FormControl>

            {selVm?.status === 'running' && <Alert severity='info'>{L.runningNote}</Alert>}
            {needMapping && (info.canManageMappings
              ? <Alert severity='info'>{L.newMapping(mode === 'vgpu')}</Alert>
              : <Alert severity='warning'>{L.noMapPerm}</Alert>)}
            {mode === 'vgpu' && <Typography variant='caption' color='text.secondary'>{L.guestNote}</Typography>}
            {error && <Alert severity='error'>{error}</Alert>}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.cancel}</Button>
        <Button variant='contained' onClick={submit} disabled={!canSubmit || busy} startIcon={busy ? <CircularProgress size={16} /> : undefined}>{L.assign}</Button>
      </DialogActions>
    </Dialog>
  )
}

// ── vGPU 프로필 고르기: 용도(시리즈) → 메모리 크기 카드 ─────────────────────────
//  Proxmox 가 주는 mdev 유형(이름 예: 'GRID P100-4Q', 'NVIDIA L4-8Q', 'A100-4C')을 읽어
//  모델·크기(GB)·시리즈(Q·B·A·C)로 나눔. 설명의 framebuffer·num_heads·max_resolution·max_instance 도 사용
type PP = Profile & { short: string; model: string; series: string; sizeGB: number | null; variant: string; heads: number | null; maxRes: string; maxInst: number | null }

function parseProfile(p: Profile): PP {
  const name = String(p.name || p.type).replace(/^(GRID|NVIDIA)\s+/i, '').trim()
  const m = /^(.*?)-(\d+)([A-Z])(\d*)$/i.exec(name)
  const kv: Record<string, string> = {}
  String(p.description || '').split(/[,\n]/).forEach(part => {
    const i = part.indexOf('=')
    if (i > 0) kv[part.slice(0, i).trim()] = part.slice(i + 1).trim()
  })
  const fb = parseInt(kv.framebuffer || '', 10)
  const series = m ? m[3].toUpperCase() : 'X'
  return {
    ...p,
    short: name,
    model: m ? m[1] : name,
    series: ['Q', 'B', 'A', 'C'].includes(series) ? series : 'X',
    sizeGB: Number.isFinite(fb) && fb > 0 ? Math.round((fb / 1024) * 10) / 10 : m ? Number(m[2]) : null,
    variant: m ? m[4] : '',
    heads: kv.num_heads ? Number(kv.num_heads) : null,
    maxRes: (kv.max_resolution || '').replace('x', '×'),
    maxInst: kv.max_instance ? Number(kv.max_instance) : null,
  }
}

const SERIES_ORDER = ['Q', 'B', 'A', 'C', 'X']

function ProfilePicker({ profiles, value, onChange, L }: { profiles: Profile[]; value: string; onChange: (v: string) => void; L: Txt }) {
  const P = L.pp
  const parsed = useMemo(() => profiles.map(parseProfile), [profiles])
  const seriesList = SERIES_ORDER.filter(sr => parsed.some(p => p.series === sr))
  const current = parsed.find(p => p.type === value)
  const [series, setSeries] = useState(() =>
    current?.series || seriesList.find(sr => parsed.some(p => p.series === sr && p.available > 0)) || seriesList[0])
  const inSeries = parsed.filter(p => p.series === series)
    .sort((a, b) => (a.sizeGB ?? 0) - (b.sizeGB ?? 0) || a.variant.localeCompare(b.variant))

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
      <Typography variant='body2' fontWeight={700}>{P.step1}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: `repeat(${Math.min(seriesList.length, 4)}, 1fr)` }, gap: 1 }}>
        {seriesList.map(sr => {
          const on = sr === series
          const free = parsed.some(p => p.series === sr && p.available > 0)
          return (
            <Box key={sr} role='button' tabIndex={0}
              onClick={() => { setSeries(sr); if (current?.series !== sr) onChange('') }}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { setSeries(sr); onChange('') } }}
              sx={{
                p: 1.25, borderRadius: 1.5, cursor: 'pointer', border: '1px solid',
                borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'transparent',
                opacity: free ? 1 : 0.55, '&:hover': { borderColor: 'primary.main' },
              }}>
              <Typography variant='body2' fontWeight={700}>{P.series[sr][0]} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400 }}>({sr === 'X' ? '—' : sr})</Box></Typography>
              {P.series[sr][1] && <Typography variant='caption' color='text.secondary' component='div' sx={{ lineHeight: 1.35 }}>{P.series[sr][1]}</Typography>}
            </Box>
          )
        })}
      </Box>

      <Typography variant='body2' fontWeight={700} sx={{ mt: 0.5 }}>{P.step2}</Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1 }}>
        {inSeries.map(p => {
          const on = p.type === value
          const off = p.available <= 0
          return (
            <Tooltip key={p.type} title={<Box sx={{ whiteSpace: 'pre-line' }}>{`${p.name} (${p.type})\n${String(p.description || '').replace(/,\s*/g, '\n')}`}</Box>}>
              <Box role='button' tabIndex={off ? -1 : 0}
                onClick={() => { if (!off) onChange(p.type) }}
                onKeyDown={e => { if (!off && (e.key === 'Enter' || e.key === ' ')) onChange(p.type) }}
                sx={{
                  p: 1.25, borderRadius: 1.5, border: '1px solid', textAlign: 'center',
                  borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'transparent',
                  cursor: off ? 'not-allowed' : 'pointer', opacity: off ? 0.45 : 1,
                  '&:hover': off ? {} : { borderColor: 'primary.main' },
                }}>
                <Typography variant='h6' fontWeight={800} sx={{ lineHeight: 1.2 }}>
                  {p.sizeGB !== null ? `${p.sizeGB} GB` : p.model}
                </Typography>
                <Typography variant='caption' color='text.secondary' component='div'>
                  {p.short}
                </Typography>
                <Typography variant='caption' component='div' sx={{ mt: 0.5 }}>
                  {[p.maxInst ? P.perGpu(p.maxInst) : '', p.heads ? P.heads(p.heads) : ''].filter(Boolean).join(' · ')}
                </Typography>
                {p.maxRes && <Typography variant='caption' color='text.secondary' component='div'>{P.upTo(p.maxRes)}</Typography>}
                <Chip size='small' sx={{ mt: 0.75 }} variant={on ? 'filled' : 'outlined'}
                  color={off ? 'default' : on ? 'primary' : 'success'}
                  label={off ? P.full : on ? `${P.selected} · ${L.left(p.available)}` : L.left(p.available)} />
              </Box>
            </Tooltip>
          )
        })}
      </Box>
      <Typography variant='caption' color='text.secondary'>{P.sameSize}</Typography>
    </Box>
  )
}
