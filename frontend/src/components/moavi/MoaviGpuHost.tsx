'use client'

// MOAVI vGPU 호스트 준비 — 노드 점검(IOMMU·nouveau·dkms·도우미·드라이버·SR-IOV)과 자동 설정, 드라이버는 직접 설치 안내
//  API: /api/v1/moavi/gpu/host (GET 점검 · POST 자동 설정), 노드 목록: /api/v1/moavi/gpu
//  쓰는 곳: MOAVI GPU 화면(v1.4.x, HostDialog) · upstream GPU 화면(v1.5.0~, MoaviGpuHostButton — rebrand-moavi.py 가 툴바에 붙임)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControl, InputLabel, LinearProgress, MenuItem, Select, Table, TableBody, TableCell, TableContainer, TableRow, Tooltip, Typography,
} from '@mui/material'

export type HostNode = { connId: string; node: string; cluster: string }

export const HOST_TEXT = {
  ko: {
      open: 'vGPU 호스트 준비', openFor: '호스트 준비 점검', title: 'vGPU 호스트 준비', node: '노드', pickNode: '노드 선택',
      intro: 'NVIDIA vGPU 는 Proxmox 노드 설정과 vGPU 호스트 드라이버 필요. 연결 SSH 로 점검, 드라이버 외 설정은 자동 적용.',
      noSsh: 'SSH 꺼짐 — 점검 불가. 연결 설정에서 SSH 켜기.',
      recheck: '다시 점검', run: '자동 설정 실행', running: '자동 설정 진행 중…', close: '닫기',
      started: '자동 설정 시작. 진행 상황은 아래에 표시.', already: '이미 자동 설정이 진행 중입니다.',
      noPerm: '자동 설정은 연결 관리 권한 필요.', allDone: '자동 설정 항목 모두 완료.',
      reboot: '재부팅 필요 — VM 이전 또는 정지 후 Proxmox 에서 노드 재부팅, 다시 점검.',
      secureBoot: 'Secure Boot 켜짐 — 드라이버(DKMS 모듈)에 MOK 키 등록 필요. 또는 BIOS 에서 Secure Boot 끄기.',
      log: '자동 설정 기록',
      state: { ok: '완료', todo: '자동 설정', reboot: '재부팅 필요', manual: '직접 설치', warn: '확인 필요', na: '해당 없음', wait: '드라이버 뒤' },
      rows: {
        iommu: 'IOMMU (커널 옵션)', nouveau: 'nouveau 드라이버 차단', pkgs: 'dkms · 커널 헤더', helper: 'pve-nvidia-vgpu-helper',
        driver: 'NVIDIA vGPU 호스트 드라이버', sriov: 'SR-IOV 가상 기능 (Ampere 이후 GPU)',
      },
      detail: {
        iommuOk: 'IOMMU 사용 중', iommuPending: '커널 옵션은 설정됨 — 재부팅 후 적용', iommuTodo: '커널 옵션 추가 (GRUB·systemd-boot) — BIOS VT-d / AMD-Vi 도 필요',
        nouveauOk: '차단됨', nouveauPending: '차단 설정됨 — 아직 로드되어 있음', nouveauTodo: '오픈소스 nouveau 드라이버 차단',
        pkgsOk: '설치됨', pkgsTodo: '드라이버 빌드용 dkms·커널 헤더 설치',
        helperOk: '설치됨', helperTodo: 'Proxmox 의 vGPU 도우미 (SR-IOV 서비스 포함, PVE 8.3 이후)',
        driverOk: (v: string) => `vGPU 매니저 로드됨${v ? ` (버전 ${v})` : ''}`,
        driverPlain: (v: string) => `일반 NVIDIA 드라이버 로드됨${v ? ` (${v})` : ''} — vGPU 매니저(KVM) 드라이버로 교체 필요`,
        driverPending: '설치됨 — 재부팅 후 로드', driverTodo: 'NVIDIA 라이선스 포털에서 받아 아래 명령으로 설치',
        sriovNa: 'SR-IOV GPU 없음', sriovOk: (n: number) => `VF ${n}개 활성`, sriovTodo: 'pve-nvidia-sriov@ALL 서비스 활성화', sriovWait: '드라이버 설치·재부팅 후 자동 설정 재실행',
      },
      driverTitle: '드라이버 직접 설치',
      driverSteps: '1) NVIDIA 라이선스 포털에서 Linux KVM 용 vGPU 호스트 드라이버(.run) 다운로드 2) 노드에 복사해 아래 명령으로 설치 3) 재부팅 후 다시 점검. SR-IOV GPU 는 자동 설정 재실행.',
      copy: '복사', copied: '복사했습니다',
    err: '오류', noNvidia: 'NVIDIA GPU 가 있는 노드가 없습니다',
  },
  en: {
      open: 'vGPU host setup', openFor: 'Check host setup', title: 'vGPU host setup', node: 'Node', pickNode: 'Choose a node',
      intro: "NVIDIA vGPU needs node settings and the vGPU host driver. Checked over the connection's SSH; all but the driver is applied automatically.",
      noSsh: 'SSH is disabled for this connection, so the node cannot be checked. Enable SSH in the connection settings.',
      recheck: 'Check again', run: 'Run automatic setup', running: 'Automatic setup in progress…', close: 'Close',
      started: 'Automatic setup started. Progress is shown below.', already: 'Automatic setup is already running.',
      noPerm: 'Automatic setup requires the connection management permission.', allDone: 'All automatic settings are already in place.',
      reboot: 'A reboot is required — migrate or stop the VMs on this node, reboot it from Proxmox, then check again.',
      secureBoot: 'Secure Boot is enabled — the driver (DKMS module) needs an enrolled MOK key. Alternatively, disable Secure Boot in the BIOS.',
      log: 'Setup log',
      state: { ok: 'Done', todo: 'Automatic', reboot: 'Reboot needed', manual: 'Manual install', warn: 'Check', na: 'Not needed', wait: 'After driver' },
      rows: {
        iommu: 'IOMMU (kernel options)', nouveau: 'Blacklist nouveau', pkgs: 'dkms · kernel headers', helper: 'pve-nvidia-vgpu-helper',
        driver: 'NVIDIA vGPU host driver', sriov: 'SR-IOV virtual functions (Ampere and later)',
      },
      detail: {
        iommuOk: 'IOMMU active', iommuPending: 'Kernel options set — applies after reboot', iommuTodo: 'Add kernel options (GRUB · systemd-boot) — VT-d / AMD-Vi must also be enabled in the BIOS',
        nouveauOk: 'Blacklisted', nouveauPending: 'Blacklisted — still loaded', nouveauTodo: 'Blacklist the open-source nouveau driver',
        pkgsOk: 'Installed', pkgsTodo: 'Install dkms and kernel headers needed to build the driver',
        helperOk: 'Installed', helperTodo: 'Proxmox vGPU helper (includes the SR-IOV service, PVE 8.3+)',
        driverOk: (v: string) => `vGPU manager loaded${v ? ` (version ${v})` : ''}`,
        driverPlain: (v: string) => `A standard NVIDIA driver is loaded${v ? ` (${v})` : ''} — replace it with the vGPU manager (KVM) driver`,
        driverPending: 'Installed — loads after reboot', driverTodo: 'Download from the NVIDIA licensing portal and install with the commands below',
        sriovNa: 'No SR-IOV GPU', sriovOk: (n: number) => `${n} VFs active`, sriovTodo: 'Enable the pve-nvidia-sriov@ALL service', sriovWait: 'After installing the driver and rebooting, run automatic setup again',
      },
      driverTitle: 'Install the driver manually',
      driverSteps: '1) Download the Linux KVM vGPU host driver (.run) from the NVIDIA licensing portal. 2) Copy to the node and install with the commands below. 3) Reboot and check again. SR-IOV GPUs: rerun automatic setup.',
      copy: 'Copy', copied: 'Copied',
    err: 'Error', noNvidia: 'No node with an NVIDIA GPU',
  },
}
type HostTxt = typeof HOST_TEXT.ko

async function api(url: string, err: string, init?: RequestInit) {
  const res = await fetch(url, init)
  const j = await res.json().catch(() => ({}))
  if (!res.ok || j?.error) throw new Error(j?.error || `${err} (${res.status})`)
  return j
}

// ── vGPU 호스트 준비 (점검·자동 설정, 드라이버는 직접 설치 안내, 재부팅은 안내만) ────────────────
type HostState = 'ok' | 'todo' | 'reboot' | 'manual' | 'warn' | 'na' | 'wait'
type HostInfo = {
  ssh: boolean; canSetup?: boolean
  host?: { cpu: string; kernel: string; pve: string }
  iommu?: { active: boolean; configured: boolean }
  nouveau?: { loaded: boolean; blacklisted: boolean }
  packages?: { dkms: boolean; headers: boolean; helper: boolean }
  driver?: { loaded: boolean; vgpu: boolean; version: string; dkms: boolean }
  sriov?: { capable: boolean; vfs: number; service: string }
  secureBoot?: boolean
  setup?: { running: boolean; log: string }
}

const STATE_COLOR: Record<HostState, 'success' | 'info' | 'warning' | 'default' | 'error'> = {
  ok: 'success', todo: 'info', reboot: 'warning', manual: 'warning', warn: 'error', na: 'default', wait: 'default',
}

function hostRows(h: HostInfo, H: HostTxt): { key: string; label: string; state: HostState; detail: string }[] {
  const D = H.detail
  const R = H.rows
  const rows: { key: string; label: string; state: HostState; detail: string }[] = []
  const st = (state: HostState, detail: string) => ({ state, detail })
  const io = h.iommu!
  rows.push({ key: 'iommu', label: R.iommu, ...(io.active ? st('ok', D.iommuOk) : io.configured ? st('reboot', D.iommuPending) : st('todo', D.iommuTodo)) })
  const nv = h.nouveau!
  rows.push({ key: 'nouveau', label: R.nouveau, ...(nv.blacklisted ? (nv.loaded ? st('reboot', D.nouveauPending) : st('ok', D.nouveauOk)) : st('todo', D.nouveauTodo)) })
  const p = h.packages!
  rows.push({ key: 'pkgs', label: R.pkgs, ...(p.dkms && p.headers ? st('ok', D.pkgsOk) : st('todo', D.pkgsTodo)) })
  rows.push({ key: 'helper', label: R.helper, ...(p.helper ? st('ok', D.helperOk) : st('todo', D.helperTodo)) })
  const d = h.driver!
  rows.push({
    key: 'driver', label: R.driver,
    ...(d.vgpu ? st('ok', D.driverOk(d.version))
      : d.loaded ? st('warn', D.driverPlain(d.version))
        : d.dkms ? st('reboot', D.driverPending)
          : st('manual', D.driverTodo)),
  })
  const sr = h.sriov!
  rows.push({
    key: 'sriov', label: R.sriov,
    ...(!sr.capable ? st('na', D.sriovNa)
      : sr.service === 'enabled' && sr.vfs > 0 ? st('ok', D.sriovOk(sr.vfs))
        : d.loaded ? st('todo', D.sriovTodo)
          : st('wait', D.sriovWait)),
  })
  return rows
}

export function HostDialog({ nodes, initial, onClose }: { nodes: HostNode[]; initial: { connId: string; node: string } | null; onClose: () => void }) {
  const H = HOST_TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [target, setTarget] = useState(initial ? `${initial.connId}/${initial.node}` : '')
  const [info, setInfo] = useState<HostInfo | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [starting, setStarting] = useState(false)
  const [copied, setCopied] = useState(false)

  const sel = nodes.find(n => `${n.connId}/${n.node}` === target)

  const check = useCallback(async (quiet = false) => {
    if (!sel) return
    if (!quiet) setLoading(true)
    try {
      const q = new URLSearchParams({ connId: sel.connId, node: sel.node })
      setInfo(await api(`/api/v1/moavi/gpu/host?${q}`, H.err))
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      if (!quiet) setLoading(false)
    }
  }, [sel, H])

  useEffect(() => { setInfo(null); setNotice(''); check() }, [check])

  // 자동 설정이 진행 중이면 몇 초마다 다시 점검
  const running = !!info?.setup?.running
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => check(true), 4000)
    return () => clearInterval(id)
  }, [running, check])

  const rows = info?.ssh && info.iommu ? hostRows(info, H) : []
  const autoTodo = rows.some(r => r.state === 'todo')
  const needReboot = rows.some(r => r.state === 'reboot')
  const driverManual = rows.some(r => r.key === 'driver' && (r.state === 'manual' || r.state === 'warn'))

  const runSetup = async () => {
    if (!sel) return
    setStarting(true)
    setError('')
    try {
      const q = new URLSearchParams({ connId: sel.connId, node: sel.node })
      const j = await api(`/api/v1/moavi/gpu/host?${q}`, H.err, { method: 'POST' })
      setNotice(j.alreadyRunning ? H.already : H.started)
      await check(true)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setStarting(false)
    }
  }

  const commands = sel
    ? [
        `scp NVIDIA-Linux-x86_64-<VERSION>-vgpu-kvm.run root@${sel.node}:/root/`,
        `chmod +x /root/NVIDIA-Linux-x86_64-*-vgpu-kvm.run`,
        `/root/NVIDIA-Linux-x86_64-*-vgpu-kvm.run --dkms`,
        `reboot`,
      ].join('\n')
    : ''

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(commands)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {}
  }

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth scroll='paper'>
      <DialogTitle>{H.title}</DialogTitle>
      <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Typography variant='body2' color='text.secondary'>{H.intro}</Typography>

        <FormControl fullWidth size='small'>
          <InputLabel shrink>{H.node}</InputLabel>
          <Select notched label={H.node} value={target} onChange={e => setTarget(String(e.target.value))} displayEmpty>
            <MenuItem value='' disabled><em>{H.pickNode}</em></MenuItem>
            {nodes.map(n => <MenuItem key={`${n.connId}/${n.node}`} value={`${n.connId}/${n.node}`}>{n.cluster} / {n.node}</MenuItem>)}
          </Select>
        </FormControl>

        {loading && <LinearProgress />}
        {error && <Alert severity='error'>{error}</Alert>}
        {info && !info.ssh && <Alert severity='warning'>{H.noSsh}</Alert>}

        {info?.ssh && info.host && (
          <Typography variant='caption' color='text.secondary' sx={{ fontFamily: 'monospace' }}>
            {[info.host.pve, `kernel ${info.host.kernel}`, info.host.cpu.toUpperCase()].filter(Boolean).join(' · ')}
          </Typography>
        )}

        {rows.length > 0 && (
          <TableContainer>
            <Table size='small'>
              <TableBody>
                {rows.map(r => (
                  <TableRow key={r.key}>
                    <TableCell sx={{ width: 220 }}><Typography variant='body2' fontWeight={700}>{r.label}</Typography></TableCell>
                    <TableCell sx={{ width: 120 }}><Chip size='small' color={STATE_COLOR[r.state]} variant={r.state === 'ok' ? 'filled' : 'outlined'} label={H.state[r.state]} /></TableCell>
                    <TableCell><Typography variant='body2' color='text.secondary'>{r.detail}</Typography></TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}

        {notice && <Alert severity='info' onClose={() => setNotice('')}>{notice}</Alert>}
        {info?.ssh && running && <Alert severity='info' icon={<CircularProgress size={18} />}>{H.running}</Alert>}
        {info?.ssh && !running && needReboot && <Alert severity='warning'>{H.reboot}</Alert>}
        {info?.secureBoot && <Alert severity='warning'>{H.secureBoot}</Alert>}
        {info?.ssh && !running && rows.length > 0 && !autoTodo && <Typography variant='caption' color='text.secondary'>{H.allDone}</Typography>}
        {info?.ssh && info.canSetup === false && autoTodo && <Alert severity='warning'>{H.noPerm}</Alert>}

        {info?.ssh && driverManual && (
          <Box>
            <Typography variant='body2' fontWeight={700} sx={{ mb: 0.5 }}>{H.driverTitle}</Typography>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 1 }}>{H.driverSteps}</Typography>
            <Box sx={{ position: 'relative', p: 1.5, pr: 9, borderRadius: 1, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: 12.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
              {commands}
              <Button size='small' onClick={copy} sx={{ position: 'absolute', top: 6, right: 6 }}>{copied ? H.copied : H.copy}</Button>
            </Box>
          </Box>
        )}

        {info?.setup?.log && (
          <Box>
            <Typography variant='body2' fontWeight={700} sx={{ mb: 0.5 }}>{H.log}</Typography>
            <Box sx={{ p: 1.5, borderRadius: 1, bgcolor: 'action.hover', fontFamily: 'monospace', fontSize: 12, whiteSpace: 'pre-wrap', maxHeight: 260, overflow: 'auto' }}>
              {info.setup.log}
            </Box>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={() => check()} disabled={!sel || loading || running} startIcon={<i className='ri-refresh-line' />}>{H.recheck}</Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={onClose}>{H.close}</Button>
        <Button variant='contained' onClick={runSetup}
          disabled={!info?.ssh || !info.canSetup || !autoTodo || running || starting}
          startIcon={starting ? <CircularProgress size={16} /> : <i className='ri-play-line' />}>
          {H.run}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** upstream GPU 화면(v1.5.0~) 툴바용 버튼 — NVIDIA GPU 가 있는 노드를 MOAVI GPU 목록에서 찾아 호스트 준비 창을 엶 */
export function MoaviGpuHostButton() {
  const H = HOST_TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [nodes, setNodes] = useState<HostNode[] | null>(null)
  const [open, setOpen] = useState<{ connId: string; node: string } | null | undefined>(undefined)

  useEffect(() => {
    let alive = true
    api('/api/v1/moavi/gpu', H.err)
      .then(j => {
        const seen = new Map<string, HostNode>()
        for (const g of (j?.gpus || []) as any[]) {
          if (/nvidia/i.test(`${g.vendor} ${g.model}`)) seen.set(`${g.connId}/${g.node}`, { connId: g.connId, node: g.node, cluster: g.cluster })
        }
        if (alive) setNodes([...seen.values()])
      })
      .catch(() => { if (alive) setNodes([]) })
    return () => { alive = false }
  }, [H.err])

  const none = nodes !== null && !nodes.length

  return (
    <>
      <Tooltip title={none ? H.noNvidia : ''}>
        <span>
          <Button size='small' variant='outlined' startIcon={<i className='ri-tools-line' />} disabled={!nodes?.length} sx={{ flexShrink: 0 }}
            onClick={() => setOpen(nodes!.length === 1 ? { connId: nodes![0].connId, node: nodes![0].node } : null)}>
            {H.open}
          </Button>
        </span>
      </Tooltip>
      {open !== undefined && nodes && <HostDialog nodes={nodes} initial={open} onClose={() => setOpen(undefined)} />}
    </>
  )
}
