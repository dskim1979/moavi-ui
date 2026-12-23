'use client'

// MOAVI 관리 서버 이중화 — 화면에서 구성 (설정 > 플랫폼 > 관리 서버 이중화, 구성 전)
//  ① 대기 서버를 이미 설치함: 이 서버를 주 서버로 구성 → 일회용 등록 코드 → 대기 서버 화면에 입력
//  ② Proxmox 에 대기 서버 VM 을 새로 만듦: VM 만들기 · MOAVI 설치 · 주 서버 구성 · 연결까지
//  ③ 이 서버가 대기 서버가 될 때: 주 서버 화면의 등록 코드 입력
//  실제 작업은 서버 도구(moavi-ha-agent)가 하고, 진행은 MoaviHaJob 이 보여 줌 (구성 중 화면이 약 25초 끊겨도 다시 붙으면 이어서)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ha/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, Checkbox, FormControlLabel, MenuItem, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { useLocale } from 'next-intl'

import { useToast } from '@/contexts/ToastContext'

const TXT = {
  ko: {
    how: '구성 방법', modeCode: '대기 서버를 이미 설치함', modeVm: 'Proxmox 에 대기 서버 VM 만들기', modeJoin: '이 서버를 대기 서버로',
    codeIntro: '대기 서버에 MOAVI 를 같은 버전으로 설치해 둔 뒤, 여기서 이 서버를 주 서버로 구성하면 일회용 등록 코드가 나옵니다. 대기 서버 화면(설정 > 플랫폼 > 관리 서버 이중화 > 이 서버를 대기 서버로)에 그 코드를 넣으면 연결됩니다.',
    vmIntro: '고른 Proxmox 노드에 새 VM 을 만들고(Ubuntu 24.04 LTS 공식 클라우드 이미지), 이 서버의 MOAVI 이미지로 설치한 뒤 대기 서버로 연결합니다. 기존 VM 은 건드리지 않으며, 실패하면 이번에 만든 VM 만 지웁니다. Proxmox 노드와 이 서버가 인터넷(이미지·설치 파일)에 닿아야 합니다.',
    joinIntro: '주 서버 화면에서 만든 등록 코드를 넣습니다. 이 서버의 MOAVI 데이터는 주 서버 것으로 바뀌고(지금 DB 는 보관 볼륨에 남김), 이 서버의 화면은 꺼져 대기 상태가 됩니다. 진행은 주 서버 화면에서 보입니다.',
    vip: '가상 IP (접두사 포함)', vipHelp: '두 서버가 쓰지 않는 빈 IP — 예: 192.168.0.150/24', peer: '대기 서버 IP', witness: '증인 IP (선택)', witnessHelp: '비우면 기본 게이트웨이',
    startCode: '주 서버로 구성하고 등록 코드 만들기',
    conn: 'Proxmox 연결', node: '노드', storage: 'VM 디스크 저장소', bridge: '브리지', vlan: 'VLAN (선택)', vmIp: '새 VM IP (접두사 포함)', gw: '게이트웨이', dns: 'DNS (선택)',
    cores: 'vCPU', mem: '메모리 (MB)', disk: '디스크 (GB)', image: '이미지 볼륨 (선택, 격리망)', imageHelp: '비우면 Proxmox 가 공식 이미지를 받음 — 격리망은 같은 이미지를 저장소(import)에 올려 두고 지정',
    noImport: '이 노드에 가져오기(import) 콘텐츠를 켠 저장소가 없습니다 — Proxmox 의 디렉터리 저장소(예: local)에서 콘텐츠에 "가져오기"를 켜세요 (Proxmox VE 8.2 이상)',
    startVm: '대기 서버 VM 만들고 구성하기',
    code: '등록 코드', confirm: '이 서버의 데이터가 주 서버 것으로 바뀌고 이 서버의 화면이 꺼지는 것을 이해했습니다', startJoin: '대기 서버로 연결',
    warnCut: '구성하는 동안 DB·화면이 잠시(약 25초) 다시 켜집니다. 화면 연결이 끊겨도 작업은 서버에서 이어지고, 다시 붙으면 이어서 보입니다.',
    needLicense: '화면 구성은 Enterprise 추가 옵션(MOAVI HA) 라이선스가 필요합니다',
    requested: '요청했습니다 — 서버 도구가 5초 안에 시작합니다',
  },
  en: {
    how: 'How', modeCode: 'Standby already installed', modeVm: 'Create a standby VM on Proxmox', modeJoin: 'Make this server the standby',
    codeIntro: 'Install the same MOAVI version on the standby first. Setting this server up as the primary here produces a one-time enrollment code; enter it on the standby (Settings > Platform > Management server HA > Make this server the standby).',
    vmIntro: 'Creates a new VM on the chosen Proxmox node (official Ubuntu 24.04 LTS cloud image), installs MOAVI from this server\'s images and joins it as the standby. Existing VMs are never touched; on failure only the VM created here is removed. The Proxmox node and this server need internet access (image, install files).',
    joinIntro: 'Enter the enrollment code made on the primary. This server\'s MOAVI data is replaced by the primary\'s (the current database is kept in a backup volume) and its UI stops — it becomes the standby. Follow the progress on the primary.',
    vip: 'Virtual IP (with prefix)', vipHelp: 'A free IP neither server uses — e.g. 192.168.0.150/24', peer: 'Standby server IP', witness: 'Witness IP (optional)', witnessHelp: 'Default gateway when empty',
    startCode: 'Set up as primary and make an enrollment code',
    conn: 'Proxmox connection', node: 'Node', storage: 'VM disk storage', bridge: 'Bridge', vlan: 'VLAN (optional)', vmIp: 'New VM IP (with prefix)', gw: 'Gateway', dns: 'DNS (optional)',
    cores: 'vCPU', mem: 'Memory (MB)', disk: 'Disk (GB)', image: 'Image volume (optional, air-gapped)', imageHelp: 'Empty: Proxmox downloads the official image. Air-gapped: upload the same image to an import storage and pick it',
    noImport: 'No storage on this node has the Import content type — enable "Import" on a directory storage (e.g. local) in Proxmox (VE 8.2 or later)',
    startVm: 'Create and set up the standby VM',
    code: 'Enrollment code', confirm: 'I understand this server\'s data is replaced by the primary\'s and its UI stops', startJoin: 'Join as standby',
    warnCut: 'The database and UI restart briefly (about 25 s) during setup. The job keeps running on the server; the page picks it up again when it reconnects.',
    needLicense: 'Web setup needs the MOAVI HA option (Enterprise)',
    requested: 'Requested — the server tool starts within 5 seconds',
  },
}

type Opts = { connections: Array<{ id: string; name: string }>; nodes: Array<{ node: string }>; storages: Array<{ storage: string; type: string; avail?: number }>; importStorages: Array<{ storage: string }>; bridges: Array<{ iface: string; cidr: string | null }> }

const fetcher = async (u: string) => {
  const r = await fetch(u)
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || String(r.status))
  return j
}

export async function postHa(body: Record<string, unknown>) {
  const r = await fetch('/api/v1/moavi/ha', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const j = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(j?.error || String(r.status))
  return j
}

export default function MoaviHaSetup({ licensed, onStarted }: { licensed: boolean; onStarted: () => void }) {
  const ko = useLocale() !== 'en'
  const L = TXT[ko ? 'ko' : 'en']
  const toast = useToast()
  const [mode, setMode] = useState<'code' | 'vm' | 'join'>('code')
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState<Record<string, string>>({ cores: '4', memoryMb: '8192', diskGb: '80' })
  const [agree, setAgree] = useState(false)
  const set = (k: string) => (e: { target: { value: string } }) => setF(o => ({ ...o, [k]: e.target.value }))

  const optUrl = mode === 'vm' && licensed ? `/api/v1/moavi/ha/provision-options?connectionId=${encodeURIComponent(f.connectionId || '')}&node=${encodeURIComponent(f.node || '')}` : null
  const { data: opt } = useSWR<{ data: Opts }>(optUrl, fetcher)
  const o = opt?.data
  // 고른 값이 목록에 없으면 첫 항목으로
  useEffect(() => {
    if (!o) return
    setF(prev => {
      const n = { ...prev }
      if (!n.connectionId && o.connections[0]) n.connectionId = o.connections[0].id
      if (o.nodes.length && !o.nodes.some(x => x.node === n.node)) n.node = o.nodes[0].node
      if (o.storages.length && !o.storages.some(x => x.storage === n.storage)) n.storage = o.storages[0].storage
      if (o.bridges.length && !o.bridges.some(x => x.iface === n.bridge)) n.bridge = o.bridges[0].iface
      return JSON.stringify(n) === JSON.stringify(prev) ? prev : n
    })
  }, [o])

  const run = async (body: Record<string, unknown>) => {
    setBusy(true)
    try {
      await postHa(body)
      toast.success(L.requested)
      onStarted()
    } catch (e: any) {
      toast.error(String(e?.message || e))
    } finally {
      setBusy(false)
    }
  }

  const tf = (k: string, label: string, extra: Record<string, unknown> = {}) => (
    <TextField size='small' label={label} value={f[k] ?? ''} onChange={set(k)} inputProps={{ 'data-testid': `moavi-ha-f-${k}` }} {...extra} />
  )
  const grid = { display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1fr 1fr' }, gap: 1.25 } as const

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} data-testid='moavi-ha-web-setup'>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant='body2' fontWeight={600}>{L.how}</Typography>
        <ToggleButtonGroup size='small' exclusive value={mode} onChange={(_, v) => v && setMode(v)}>
          <ToggleButton value='code' data-testid='moavi-ha-mode-code'>{L.modeCode}</ToggleButton>
          <ToggleButton value='vm' data-testid='moavi-ha-mode-vm'>{L.modeVm}</ToggleButton>
          <ToggleButton value='join' data-testid='moavi-ha-mode-join'>{L.modeJoin}</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      {mode !== 'join' && !licensed && <Alert severity='info' sx={{ py: 0 }}>{L.needLicense}</Alert>}

      {mode === 'code' && (
        <>
          <Typography variant='body2' color='text.secondary'>{L.codeIntro}</Typography>
          <Box sx={grid}>
            {tf('vip', L.vip, { helperText: L.vipHelp })}
            {tf('peer', L.peer)}
            {tf('witness', L.witness, { helperText: L.witnessHelp })}
          </Box>
          <Alert severity='warning' sx={{ py: 0 }}>{L.warnCut}</Alert>
          <Box><Button variant='contained' disabled={busy || !licensed || !f.vip || !f.peer} onClick={() => run({ action: 'setup', vip: f.vip, peer: f.peer, witness: f.witness || undefined })} data-testid='moavi-ha-start-setup'>{L.startCode}</Button></Box>
        </>
      )}

      {mode === 'vm' && (
        <>
          <Typography variant='body2' color='text.secondary'>{L.vmIntro}</Typography>
          <Box sx={grid}>
            {tf('connectionId', L.conn, { select: true, children: (o?.connections || []).map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>) })}
            {tf('node', L.node, { select: true, children: (o?.nodes || []).map(n => <MenuItem key={n.node} value={n.node}>{n.node}</MenuItem>) })}
            {tf('storage', L.storage, { select: true, children: (o?.storages || []).map(s => <MenuItem key={s.storage} value={s.storage}>{s.storage} ({s.type}{s.avail ? ` · ${Math.round(s.avail / 2 ** 30)} GB` : ''})</MenuItem>) })}
            {tf('bridge', L.bridge, { select: true, children: (o?.bridges || []).map(b => <MenuItem key={b.iface} value={b.iface}>{b.iface}{b.cidr ? ` (${b.cidr})` : ''}</MenuItem>) })}
            {tf('vlan', L.vlan)}
            {tf('vmIp', L.vmIp)}
            {tf('gateway', L.gw)}
            {tf('dns', L.dns)}
            {tf('cores', L.cores)}
            {tf('memoryMb', L.mem)}
            {tf('diskGb', L.disk)}
            {tf('vip', L.vip, { helperText: L.vipHelp })}
            {tf('witness', L.witness, { helperText: L.witnessHelp })}
            {tf('imageVolid', L.image, { helperText: L.imageHelp })}
          </Box>
          {o && f.node && o.importStorages.length === 0 && !f.imageVolid && <Alert severity='warning' sx={{ py: 0 }}>{L.noImport}</Alert>}
          <Alert severity='warning' sx={{ py: 0 }}>{L.warnCut}</Alert>
          <Box>
            <Button variant='contained' disabled={busy || !licensed || !f.connectionId || !f.node || !f.storage || !f.bridge || !f.vmIp || !f.gateway || !f.vip}
              onClick={() => run({ action: 'provision', ...f, vlan: f.vlan || undefined, witness: f.witness || undefined, dns: f.dns || undefined, imageVolid: f.imageVolid || undefined })}
              data-testid='moavi-ha-start-vm'>{L.startVm}</Button>
          </Box>
        </>
      )}

      {mode === 'join' && (
        <>
          <Typography variant='body2' color='text.secondary'>{L.joinIntro}</Typography>
          <TextField size='small' label={L.code} value={f.code ?? ''} onChange={set('code')} multiline minRows={2} inputProps={{ 'data-testid': 'moavi-ha-f-code', spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } }} />
          <FormControlLabel control={<Checkbox checked={agree} onChange={e => setAgree(e.target.checked)} data-testid='moavi-ha-join-agree' />} label={<Typography variant='body2'>{L.confirm}</Typography>} />
          <Box><Button variant='contained' color='warning' disabled={busy || !agree || !/^\s*MHA1\.[A-Za-z0-9_-]{60,400}\s*$/.test(f.code || '')} onClick={() => run({ action: 'join', code: (f.code || '').trim(), confirm: true })} data-testid='moavi-ha-start-join'>{L.startJoin}</Button></Box>
        </>
      )}
    </Box>
  )
}
