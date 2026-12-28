'use client'

// MOAVI: VM 한 대의 상태·사유 + 점검 중 표시 창 (한국어·영문) — 대시보드 'VM 상태 현황' 위젯
//  게스트 OS 안에서 끄는 작업처럼 관리자 작업 기록이 남지 않는 일을 하기 전에 '점검 중'으로 → 경보·알림음·메일 멈춤
//  (MOAVI·Proxmox 에서 끈·이동·백업한 것은 '관리자 종료'로 저절로 분류 — 점검 중 필요 없음). 자동 해제(1·2·4시간·오늘 자정·없음), 작업 내용
//  자동 해제 '없음' = 점검 끝을 누를 때까지 유지 (서버는 until 이 없으면 풀지 않음)
//  IP 주소: 창을 열 때 그 VM 하나만 /api/v1/vms/ips 로 물음 (인벤토리와 같은 경로 — 노드 호출 슬롯·응답 없는 에이전트 쉬기·권한 필터)
//  점검 끝 · 감시 끄기/켜기 · 인벤토리에서 열기. 버튼은 VM 설정 변경 권한이 있을 때만 (서버가 VM 마다 다시 확인)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import { Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material'

import { MOAVI_VM_COLORS, VM_HEALTH_URL, moaviElapsed, moaviHealthText, moaviInventoryHref, moaviIsOn, moaviProblemSince, moaviProblemState, moaviStatusText, moaviViewState } from './moaviVmHealth'

/** VM 한 대의 IP — 인벤토리와 같은 API. { ip } | { ip: null, reason: 'off'|'unknown' } */
export async function moaviFetchVmIp(vm, fetchImpl = fetch) {
  const type = vm.type === 'lxc' ? 'lxc' : 'qemu'
  const on = moaviIsOn(vm)
  if (!on) return { ip: null, reason: 'off' }
  const key = `${vm.connId}:${type}:${vm.node}:${vm.vmid}`
  const res = await fetchImpl('/api/v1/vms/ips', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ vms: [{ connId: vm.connId, type, node: vm.node, vmid: String(vm.vmid), status: 'running' }] }),
  })
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const j = await res.json()
  const ip = j?.data?.[key]?.ip || null
  return ip ? { ip } : { ip: null, reason: 'unknown' }
}

const DAY = 24 * 3600_000
const KST = 9 * 3600_000

/** 자동 해제 선택지 → 해제 시각(ms) 또는 null(직접 해제) */
export function moaviUntilOf(choice, now = Date.now()) {
  if (choice === 'today') return Math.floor((now + KST) / DAY) * DAY + DAY - KST - 60_000   // 오늘 23:59 (한국 시간)
  const h = Number(choice)
  return h > 0 ? now + h * 3600_000 : null
}

const T = {
  ko: {
    state: '상태', since: '발생', elapsed: '경과', where: '클러스터 · 노드', reason: '사유', log: '근거 로그', agent: '게스트 에이전트',
    agentState: { ok: '정상 응답', fail: '응답 없음', down: '설정은 켜졌지만 응답 안 함 — 설치·서비스 확인', none: '없음 (VM 옵션에서 꺼짐)' },
    mark: '점검 중 표시', end: '점검 끝', watchOff: '감시 끄기', watchOn: '감시 켜기', open: '인벤토리에서 열기', close: '닫기',
    note: '작업 내용 (선택)', notePh: '예: OS 보안 패치, 디스크 증설', auto: '자동 해제',
    autoOpts: [['1', '1시간 뒤'], ['2', '2시간 뒤'], ['4', '4시간 뒤'], ['today', '오늘 자정까지'], ['none', '없음 (점검 끝을 누를 때까지)']],
    noAutoHint: '점검 끝을 누르기 전까지 이 VM 의 경보·알림음·메일이 계속 꺼집니다.',
    ip: 'IP 주소', ipLoading: '확인 중…', ipOff: '꺼져 있어 확인할 수 없음',
    ipUnknown: '확인할 수 없음 (게스트 에이전트·고정 IP 없음)', ipError: 'IP 를 불러오지 못했습니다', copy: '복사', copied: '복사했습니다',
    guide: 'OS 안에서 끄기 등 작업 전에 표시하면 경보·알림음·메일 없음. MOAVI·Proxmox 에서의 종료·이동·백업은 표시 없이도 관리자 종료로 분류.',
    noPerm: '설정 변경 권한 없음 — 보기 전용.', done: '저장했습니다',
  },
  en: {
    state: 'State', since: 'Since', elapsed: 'For', where: 'Cluster · node', reason: 'Reason', log: 'Log', agent: 'Guest agent',
    agentState: { ok: 'Answering', fail: 'Not answering', down: 'Enabled but never answered — check install and service', none: 'None (off in VM options)' },
    mark: 'Mark maintenance', end: 'End maintenance', watchOff: 'Turn off monitoring', watchOn: 'Turn on monitoring', open: 'Open in inventory', close: 'Close',
    note: 'Work (optional)', notePh: 'OS security patch, disk expansion', auto: 'Auto-end',
    autoOpts: [['1', 'In 1 hour'], ['2', 'In 2 hours'], ['4', 'In 4 hours'], ['today', 'At midnight'], ['none', 'Never (until ended manually)']],
    noAutoHint: 'Alerts, sounds and mail for this VM stay off until you end maintenance.',
    ip: 'IP address', ipLoading: 'Checking…', ipOff: 'Unavailable while the VM is off',
    ipUnknown: 'Unavailable (no guest agent or static IP)', ipError: 'Could not load the IP', copy: 'Copy', copied: 'Copied',
    guide: 'Mark before work such as shutting down from inside the guest OS: no alerts, sounds or mail. Stops, migrations and backups from MOAVI or Proxmox are recognized as admin stops without this.',
    noPerm: 'You can only view this VM (no permission to change it).', done: 'Saved',
  },
}

export default function MoaviVmMaintDialog({ vm, open, onClose, onChanged, canEdit }) {
  const en = useLocale() === 'en'
  const L = T[en ? 'en' : 'ko']
  const [note, setNote] = useState('')
  const [auto, setAuto] = useState('4')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState('')
  const [ipInfo, setIpInfo] = useState({ loading: false })
  const [copied, setCopied] = useState(false)

  useEffect(() => { if (open) { setNote(''); setAuto('4'); setErr(''); setCopied(false) } }, [open, vm?.connId, vm?.vmid])

  // IP: 창이 열린 VM 하나만 — 켜짐/꺼짐이 바뀌면 다시 물음
  const on = vm ? moaviIsOn(vm) : false
  useEffect(() => {
    if (!open || !vm) return
    let alive = true
    setIpInfo({ loading: true })
    moaviFetchVmIp(vm)
      .then(r => { if (alive) setIpInfo({ loading: false, ...r }) })
      .catch(() => { if (alive) setIpInfo({ loading: false, ip: null, reason: 'error' }) })
    return () => { alive = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, vm?.connId, vm?.vmid, vm?.node, on])

  if (!vm) return null
  const s = moaviViewState(vm)
  const m = vm.maintenance

  const send = async body => {
    setBusy(true)
    setErr('')
    try {
      const res = await fetch(`${VM_HEALTH_URL}?action=vm`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ connId: vm.connId, vmid: vm.vmid, ...body }) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok || j?.error) throw new Error(j?.error || `HTTP ${res.status}`)
      await onChanged?.()
      onClose?.()
    } catch (e) {
      setErr(e?.message || String(e))
    } finally {
      setBusy(false)
    }
  }

  const Row = ({ k, children }) => (
    <Box sx={{ display: 'flex', gap: 1.5, py: 0.5, borderTop: '1px solid', borderColor: 'divider', fontSize: '0.82rem' }}>
      <Box sx={{ width: 96, flexShrink: 0, color: 'text.secondary' }}>{k}</Box><Box sx={{ minWidth: 0 }}>{children}</Box>
    </Box>
  )

  return (
    <Dialog open={open} onClose={onClose} maxWidth='xs' fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 1 }}>
        <Box sx={{ width: 10, height: 10, borderRadius: '2px', bgcolor: MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped }} />
        <Box sx={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{vm.name} <span style={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>({vm.vmid})</span></Box>
        <Chip size='small' label={moaviStatusText(s, en)} sx={{ bgcolor: MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped, color: '#fff', fontWeight: 700 }} />
      </DialogTitle>
      <DialogContent>
        <Row k={L.where}>{vm.cluster} · {vm.node}</Row>
        <Row k={L.ip}>
          {ipInfo.loading ? (
            <Box component='span' sx={{ color: 'text.secondary' }}>{L.ipLoading}</Box>
          ) : ipInfo.ip ? (
            <Box component='span' sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
              <Box component='span' sx={{ fontFamily: 'monospace', fontWeight: 700, fontSize: '0.88rem' }}>{ipInfo.ip}</Box>
              <Tooltip title={copied ? L.copied : L.copy}>
                <IconButton size='small' aria-label={L.copy} sx={{ p: 0.25 }}
                  onClick={() => { navigator.clipboard?.writeText(ipInfo.ip).then(() => setCopied(true), () => {}) }}>
                  <i className={copied ? 'ri-check-line' : 'ri-file-copy-line'} style={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
            </Box>
          ) : (
            <Box component='span' sx={{ color: 'text.secondary' }}>
              {ipInfo.reason === 'off' ? L.ipOff : ipInfo.reason === 'error' ? L.ipError : L.ipUnknown}
            </Box>
          )}
        </Row>
        {(vm.state !== 'running' || moaviProblemState(vm) === 'unexpected-restart') && (
          <Row k={L.since}>{new Date(moaviProblemSince(vm)).toLocaleString(en ? 'en-US' : 'ko-KR')} · <b>{moaviElapsed(moaviProblemSince(vm), en)}</b></Row>
        )}
        {(vm.state !== 'running' || vm.restart || m || vm.watch === false) && <Row k={L.reason}>{moaviHealthText(vm, en)}</Row>}
        {vm.type !== 'lxc' && vm.agent && L.agentState[vm.agent] && (
          <Row k={L.agent}><Box component='span' sx={{ color: vm.agent === 'ok' ? 'success.main' : vm.agent === 'none' ? 'text.secondary' : 'warning.main' }}>{L.agentState[vm.agent]}</Box></Row>
        )}
        {(vm.causeLine || vm.restart?.line) && (
          <Row k={L.log}><Box component='code' sx={{ fontSize: '0.7rem', wordBreak: 'break-all', color: 'text.secondary' }}>{vm.causeLine || vm.restart.line}</Box></Row>
        )}

        {canEdit && !m && (
          <Box sx={{ mt: 2, display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{L.guide}</Typography>
            <TextField size='small' label={L.note} placeholder={L.notePh} value={note} onChange={e => setNote(e.target.value)} inputProps={{ maxLength: 200 }} fullWidth />
            <TextField size='small' select label={L.auto} value={auto} onChange={e => setAuto(e.target.value)} fullWidth>
              {L.autoOpts.map(([v, l]) => <MenuItem key={v} value={v}>{l}</MenuItem>)}
            </TextField>
            {auto === 'none' && <Typography sx={{ fontSize: '0.75rem', color: 'warning.main' }}>{L.noAutoHint}</Typography>}
          </Box>
        )}
        {!canEdit && <Alert severity='info' sx={{ mt: 2 }}>{L.noPerm}</Alert>}
        {err && <Alert severity='error' sx={{ mt: 2 }}>{err}</Alert>}
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 0.5, px: 3, pb: 2 }}>
        <Button size='small' component={Link} href={moaviInventoryHref(vm)} startIcon={<i className='ri-external-link-line' />}>{L.open}</Button>
        <Box sx={{ flex: 1 }} />
        {canEdit && (
          <Button size='small' disabled={busy} onClick={() => send({ watch: vm.watch === false })}>{vm.watch === false ? L.watchOn : L.watchOff}</Button>
        )}
        {canEdit && m && (
          <Button size='small' variant='contained' disabled={busy} onClick={() => send({ maintenance: false })} startIcon={<i className='ri-check-line' />}>{L.end}</Button>
        )}
        {canEdit && !m && (
          <Button size='small' variant='contained' disabled={busy} onClick={() => send({ maintenance: true, note, until: moaviUntilOf(auto) })} startIcon={<i className='ri-tools-line' />}>{L.mark}</Button>
        )}
        {!canEdit && <Button size='small' onClick={onClose}>{L.close}</Button>}
      </DialogActions>
    </Dialog>
  )
}
