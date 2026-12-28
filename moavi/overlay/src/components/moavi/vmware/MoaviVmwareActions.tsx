'use client'

// MOAVI VMware VM 작업 메뉴 — 트리의 오른쪽 클릭과 VM 화면의 '작업' 버튼이 같은 메뉴를 씀
//  전원(켜기·게스트 종료·게스트 재시작·일시 정지·강제 끄기·리셋) · 스냅샷 만들기 · VMware 안에서 복제 · 호스트 이동(vMotion, vCenter) · Proxmox 로 이관 · vSphere 에서 열기
//  지금 상태에서 안 되는 것은 흐리게, MOAVI 권한이 없는 것은 숨김. 누르면 확인 창 → 실행 → 결과 알림 (작업 기록에 남음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/vmware/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState, type ReactNode } from 'react'

import { useSWRConfig } from 'swr'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, Divider, ListItemIcon, ListItemText, Menu, MenuItem, TextField, Typography } from '@mui/material'

import { useRBAC } from '@/contexts/RBACContext'
import { Features, useLicense } from '@/contexts/LicenseContext'
import { useToast } from '@/contexts/ToastContext'

import { useKo } from './MoaviVmwareParts'
import { HV_META, VMW_ALL_URL, type HvCaps, type HvKind, type VmwVm } from './vmwareModel'
import MoaviVmwareHostMove from './MoaviVmwareHostMove'

export type VmwAction = 'powerOn' | 'shutdownGuest' | 'rebootGuest' | 'suspend' | 'powerOff' | 'reset' | 'snapshot' | 'revertSnapshot' | 'removeSnapshot' | 'clone'
export type VmwActionTarget = { connId: string; vm: Pick<VmwVm, 'mor' | 'name' | 'power' | 'tools'>; isVcenter: boolean; url?: string; kind?: HvKind; caps?: HvCaps | null }

const PERM: Record<VmwAction, string> = {
  powerOn: 'vm.start', shutdownGuest: 'vm.stop', powerOff: 'vm.stop', rebootGuest: 'vm.restart', reset: 'vm.restart', suspend: 'vm.suspend',
  snapshot: 'vm.snapshot', revertSnapshot: 'vm.snapshot', removeSnapshot: 'vm.snapshot', clone: 'vm.clone',
}

const TXT = {
  ko: {
    powerOn: '켜기', shutdownGuest: '게스트 종료', rebootGuest: '게스트 재시작', suspend: '일시 정지', powerOff: '전원 끄기 (강제)', reset: '리셋 (강제 재시작)',
    snapshot: '스냅샷 만들기', revertSnapshot: '스냅샷으로 되돌리기', removeSnapshot: '스냅샷 지우기', clone: '하이퍼바이저 안에서 복제', openManager: (n: string) => `${n} 관리 화면 열기`, migrate: 'Proxmox 로 이관 (서비스 옮김)', hostMove: '호스트 이동 (vMotion)', hostMoveHint: '다른 ESXi 호스트로 · VMware 안에서', replica: 'Proxmox 로 복제', replicaHint: '예비본 · VMware 그대로', offlineOnly: '원본을 끈 채로만 (오프라인 이관)', offlineOnRunning: '원본이 켜져 있음 — 먼저 끄세요', needStandard: 'Standard 이상 라이선스에서 사용', needEnterprise: 'Enterprise 라이선스에서 사용', openVsphere: 'vSphere 에서 열기',
    vcenterOnly: 'vCenter', toProxmox: 'Proxmox 로', cancel: '취소', run: '실행', name: '이름', desc: '설명 (선택)',
    confirm: {
      powerOn: (n: string) => `${n} 을(를) 켭니다.`,
      shutdownGuest: (n: string) => `${n} 의 게스트 OS 에 종료를 요청합니다 (VMware Tools 필요).`,
      rebootGuest: (n: string) => `${n} 의 게스트 OS 에 재시작을 요청합니다 (VMware Tools 필요).`,
      suspend: (n: string) => `${n} 을(를) 일시 정지합니다. 메모리 내용이 디스크에 저장됩니다.`,
      powerOff: (n: string) => `${n} 의 전원을 바로 끕니다. 저장하지 않은 데이터는 잃을 수 있습니다.`,
      reset: (n: string) => `${n} 을(를) 바로 재시작합니다. 저장하지 않은 데이터는 잃을 수 있습니다.`,
      snapshot: (n: string) => `${n} 의 지금 디스크 상태를 스냅샷으로 남깁니다 (메모리 제외).`,
      revertSnapshot: (n: string) => `${n} 을(를) 고른 스냅샷 시점으로 되돌립니다. 그 뒤의 변경은 사라집니다.`,
      removeSnapshot: (n: string) => `고른 스냅샷을 지웁니다. ${n} 의 디스크는 그대로입니다.`,
      clone: (n: string) => `${n} 을(를) 같은 호스트·데이터스토어에 꺼진 채로 복제합니다. 크기에 따라 오래 걸립니다.`,
    } as Record<VmwAction, (n: string) => string>,
    done: '완료했습니다', running: 'vSphere 에서 진행 중입니다 — 잠시 뒤 상태가 바뀝니다', failed: '작업에 실패했습니다', demo: '데모에서는 실행되지 않습니다',
  },
  en: {
    powerOn: 'Power on', shutdownGuest: 'Shut down guest', rebootGuest: 'Restart guest', suspend: 'Suspend', powerOff: 'Power off (hard)', reset: 'Reset (hard restart)',
    snapshot: 'Take snapshot', revertSnapshot: 'Revert to snapshot', removeSnapshot: 'Delete snapshot', clone: 'Clone in the hypervisor', openManager: (n: string) => `Open ${n} console`, migrate: 'Migrate to Proxmox (move the service)', hostMove: 'Move to another host (vMotion)', hostMoveHint: 'to another ESXi host · within VMware', replica: 'Replicate to Proxmox', replicaHint: 'standby copy · VMware keeps running', offlineOnly: 'only with the source powered off (offline)', offlineOnRunning: 'the source is running — shut it down first', needStandard: 'needs a Standard or higher license', needEnterprise: 'needs an Enterprise license', openVsphere: 'Open in vSphere',
    vcenterOnly: 'vCenter', toProxmox: 'To Proxmox', cancel: 'Cancel', run: 'Run', name: 'Name', desc: 'Description (optional)',
    confirm: {
      powerOn: (n: string) => `Power on ${n}.`,
      shutdownGuest: (n: string) => `Ask the guest OS of ${n} to shut down (needs VMware Tools).`,
      rebootGuest: (n: string) => `Ask the guest OS of ${n} to restart (needs VMware Tools).`,
      suspend: (n: string) => `Suspend ${n}. Its memory is saved to disk.`,
      powerOff: (n: string) => `Cut the power of ${n} now. Unsaved data may be lost.`,
      reset: (n: string) => `Restart ${n} now. Unsaved data may be lost.`,
      snapshot: (n: string) => `Keep the current disk state of ${n} as a snapshot (without memory).`,
      revertSnapshot: (n: string) => `Bring ${n} back to the chosen snapshot. Later changes are lost.`,
      removeSnapshot: (n: string) => `Delete the chosen snapshot. The disks of ${n} stay as they are.`,
      clone: (n: string) => `Clone ${n} to the same host and datastore, powered off. Large VMs take long.`,
    } as Record<VmwAction, (n: string) => string>,
    done: 'Done', running: 'Running in vSphere — the state changes shortly', failed: 'The action failed', demo: 'Not run in the demo',
  },
}

const ICON: Record<string, string> = {
  powerOn: 'ri-play-line', shutdownGuest: 'ri-shut-down-line', rebootGuest: 'ri-restart-line', suspend: 'ri-pause-line', powerOff: 'ri-plug-line', reset: 'ri-refresh-line',
  snapshot: 'ri-camera-line', clone: 'ri-file-copy-line', migrate: 'ri-swap-box-line', openVsphere: 'ri-external-link-line',
}
const DANGER = new Set<VmwAction>(['powerOff', 'reset', 'revertSnapshot', 'removeSnapshot'])

/** Hyper-V·Nutanix 는 원본을 끈 채로만 Proxmox 로 옮길 수 있음 (오프라인 이관 — 켜져 있으면 엔진이 시작하지 않음) */
export const offlineOnly = (kind?: HvKind) => kind === 'hyperv' || kind === 'nutanix'

/** 지금 상태에서 되는 작업인지 */
export function actionEnabled(a: VmwAction, t: VmwActionTarget): boolean {
  const on = t.vm.power === 'poweredOn', susp = t.vm.power === 'suspended'
  switch (a) {
    case 'powerOn': return !on
    case 'shutdownGuest': case 'rebootGuest': return on && t.vm.tools !== 'guestToolsNotRunning'
    case 'suspend': return on && t.caps?.suspend !== false
    case 'reset': return on
    case 'powerOff': return on || susp
    case 'clone': return t.caps ? t.caps.clone && (t.kind !== 'vmware' || t.isVcenter) : t.isVcenter
    default: return true
  }
}

/** 호스트 이동(vMotion) — vCenter 로 연결한 VMware VM 만, vCLS VM 은 빼고 */
export const canHostMove = (t: VmwActionTarget) => (t.kind ?? 'vmware') === 'vmware' && t.isVcenter && !/^vCLS-/i.test(t.vm.name)

type Pending = { action: VmwAction; target: VmwActionTarget; snapshot?: { mor: string; name: string } }

/** 메뉴 + 확인 창. open(위치, 대상) 으로 메뉴를 열고, ask(작업, 대상) 으로 바로 확인 창 */
export function useVmwareVmActions(opts: { onMigrate?: (t: VmwActionTarget) => void; onReplica?: (t: VmwActionTarget) => void; onDone?: () => void } = {}) {
  const ko = useKo()
  const L = TXT[ko ? 'ko' : 'en']
  const { hasPermission } = useRBAC()
  // MOAVI: Proxmox 로 이관·복제는 Standard 이상 (vmware_migration) — Community 는 메뉴만 보이고 잠김
  const { hasFeature, loading: licLoading } = useLicense()
  const migLicensed = !licLoading && hasFeature(Features.VMWARE_MIGRATION)
  const repLicensed = !licLoading && hasFeature(Features.MOAVI_REPLICA) // 복제는 Enterprise 이상
  const { showToast } = useToast()
  const { mutate } = useSWRConfig()
  const [menu, setMenu] = useState<{ x: number; y: number; target: VmwActionTarget } | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hostMove, setHostMove] = useState<VmwActionTarget | null>(null)

  const ask = (action: VmwAction, target: VmwActionTarget, snapshot?: Pending['snapshot']) => {
    setMenu(null)
    setError(null)
    setDesc('')
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
    setName(action === 'clone' ? `${target.vm.name}-clone` : action === 'snapshot' ? `moavi-${stamp}` : '')
    setPending({ action, target, snapshot })
  }

  const run = async () => {
    if (!pending) return
    setBusy(true)
    setError(null)
    try {
      const r = await fetch(`/api/v1/moavi/hv/${encodeURIComponent(pending.target.connId)}/vms/${encodeURIComponent(pending.target.vm.mor)}`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: pending.action, vmName: pending.target.vm.name, name: name.trim() || undefined, description: desc.trim() || undefined, snapshot: pending.snapshot?.mor }),
      })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) { setError(j?.error || `${L.failed} (${r.status})`); return }
      setPending(null)
      showToast(j?.data?.state === 'running' ? L.running : L.done, 'success')
      void mutate(VMW_ALL_URL)
      void mutate(`/api/v1/moavi/hv/${pending.target.connId}/vms/${pending.target.vm.mor}`)
      opts.onDone?.()
      // 게스트 종료·재시작처럼 vSphere 가 바로 끝내지 않는 작업은 조금 뒤 다시 읽음
      setTimeout(() => void mutate(VMW_ALL_URL), 8000)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const can = (a: VmwAction) => hasPermission(PERM[a])
  const item = (a: VmwAction, t: VmwActionTarget, extra?: ReactNode) => can(a) && (
    <MenuItem key={a} disabled={!actionEnabled(a, t)} onClick={() => ask(a, t)} sx={{ fontSize: 13, color: DANGER.has(a) ? 'error.main' : undefined }} data-testid={`vmw-act-${a}`}>
      <ListItemIcon sx={{ color: 'inherit', minWidth: 28 }}><i className={ICON[a]} style={{ fontSize: 16 }} /></ListItemIcon>
      <ListItemText primaryTypographyProps={{ fontSize: 13 }}>{L[a as keyof typeof L] as string}</ListItemText>
      {extra}
    </MenuItem>
  )

  const t = menu?.target
  const openUrl = t?.url ? HV_META[t.kind ?? 'vmware'].openPath?.(t.url) ?? null : null
  const element = (
    <>
      <Menu open={!!menu} onClose={() => setMenu(null)} anchorReference='anchorPosition' anchorPosition={menu ? { top: menu.y, left: menu.x } : undefined} slotProps={{ paper: { sx: { minWidth: 220 } } }}>
        {t && <Typography sx={{ px: 2, py: 0.5, fontSize: 11, color: 'text.secondary' }}>{t.vm.name}</Typography>}
        {t && (['powerOn', 'shutdownGuest', 'rebootGuest', 'suspend', 'powerOff', 'reset'] as VmwAction[]).map(a => item(a, t))}
        {t && <Divider />}
        {t && item('snapshot', t)}
        {t && t.caps?.clone !== false && item('clone', t, t.kind === 'vmware' && !t.isVcenter && <Typography sx={{ fontSize: 10, color: 'text.disabled', ml: 1 }}>{L.vcenterOnly}</Typography>)}
        {t && canHostMove(t) && hasPermission('vm.migrate') && <Divider />}
        {t && canHostMove(t) && hasPermission('vm.migrate') && (
          <MenuItem onClick={() => { setMenu(null); setHostMove(t) }} disabled={!migLicensed} sx={{ fontSize: 13 }} data-testid='vmw-act-hostMove'>
            <ListItemIcon sx={{ minWidth: 28 }}><i className='ri-arrow-left-right-line' style={{ fontSize: 16 }} /></ListItemIcon>
            <ListItemText primaryTypographyProps={{ fontSize: 13 }} secondary={migLicensed ? L.hostMoveHint : L.needStandard} secondaryTypographyProps={{ fontSize: 10.5, color: migLicensed ? undefined : '#BA7517' }}>{L.hostMove}</ListItemText>
          </MenuItem>
        )}
        {t && opts.onMigrate && hasPermission('vm.migrate') && <Divider />}
        {t && opts.onMigrate && hasPermission('vm.migrate') && (
          <MenuItem onClick={() => { setMenu(null); opts.onMigrate!(t) }} disabled={!migLicensed || (offlineOnly(t.kind) && t.vm.power !== 'poweredOff')} sx={{ fontSize: 13, color: 'primary.main' }} data-testid='vmw-act-migrate'>
            <ListItemIcon sx={{ color: 'inherit', minWidth: 28 }}><i className={ICON.migrate} style={{ fontSize: 16 }} /></ListItemIcon>
            <ListItemText primaryTypographyProps={{ fontSize: 13 }} secondaryTypographyProps={{ fontSize: 10.5, color: '#BA7517' }}
              secondary={!migLicensed ? L.needStandard : offlineOnly(t.kind) ? (t.vm.power !== 'poweredOff' ? L.offlineOnRunning : L.offlineOnly) : undefined}>{L.migrate}</ListItemText>
          </MenuItem>
        )}
        {t && opts.onReplica && t.caps?.replica !== false && hasPermission('vm.migrate') && (
          <MenuItem onClick={() => { setMenu(null); opts.onReplica!(t) }} disabled={!repLicensed} sx={{ fontSize: 13, color: 'var(--mui-palette-success-main)' }} data-testid='vmw-act-replica'>
            <ListItemIcon sx={{ color: 'inherit', minWidth: 28 }}><i className='ri-shield-check-line' style={{ fontSize: 16 }} /></ListItemIcon>
            <ListItemText primaryTypographyProps={{ fontSize: 13 }} secondary={repLicensed ? L.replicaHint : L.needEnterprise} secondaryTypographyProps={{ fontSize: 10.5, color: repLicensed ? undefined : '#BA7517' }}>{L.replica}</ListItemText>
          </MenuItem>
        )}
        {openUrl && <Divider />}
        {openUrl && (
          <MenuItem component='a' href={openUrl} target='_blank' rel='noopener noreferrer' onClick={() => setMenu(null)} sx={{ fontSize: 13 }}>
            <ListItemIcon sx={{ minWidth: 28 }}><i className={ICON.openVsphere} style={{ fontSize: 16 }} /></ListItemIcon>
            <ListItemText primaryTypographyProps={{ fontSize: 13 }}>{t?.kind && t.kind !== 'vmware' ? L.openManager(HV_META[t.kind].title) : L.openVsphere}</ListItemText>
          </MenuItem>
        )}
      </Menu>
      {hostMove && <MoaviVmwareHostMove open connId={hostMove.connId} vm={hostMove.vm} onClose={() => { setHostMove(null); void mutate(VMW_ALL_URL) }} />}
      <Dialog open={!!pending} onClose={() => !busy && setPending(null)} maxWidth='xs' fullWidth>
        {pending && (
          <>
            <DialogTitle sx={{ fontSize: 16, display: 'flex', alignItems: 'center', gap: 1 }}>
              <i className={ICON[pending.action] ?? 'ri-camera-line'} style={{ color: DANGER.has(pending.action) ? 'var(--mui-palette-error-main)' : undefined }} />
              {L[pending.action as keyof typeof L] as string}
            </DialogTitle>
            <DialogContent>
              <Typography sx={{ fontSize: 13, mb: 1.5 }}>{L.confirm[pending.action](pending.snapshot ? `${pending.target.vm.name} (${pending.snapshot.name})` : pending.target.vm.name)}</Typography>
              {(pending.action === 'snapshot' || pending.action === 'clone') && (
                <TextField size='small' fullWidth label={L.name} value={name} onChange={e => setName(e.target.value)} inputProps={{ maxLength: 80, 'data-testid': 'vmw-act-name' }} sx={{ mb: 1.5 }} />
              )}
              {pending.action === 'snapshot' && <TextField size='small' fullWidth label={L.desc} value={desc} onChange={e => setDesc(e.target.value)} inputProps={{ maxLength: 500 }} />}
              {error && <Alert severity='error' sx={{ mt: 1.5, fontSize: 12 }}>{error}</Alert>}
            </DialogContent>
            <DialogActions>
              <Button onClick={() => setPending(null)} disabled={busy}>{L.cancel}</Button>
              <Button variant='contained' color={DANGER.has(pending.action) ? 'error' : 'primary'} onClick={run} disabled={busy || ((pending.action === 'snapshot' || pending.action === 'clone') && !name.trim())} data-testid='vmw-act-run'>
                {busy ? <CircularProgress size={16} color='inherit' /> : L.run}
              </Button>
            </DialogActions>
          </>
        )}
      </Dialog>
    </>
  )

  return {
    /** 오른쪽 클릭 위치에 메뉴 */
    openAt: (x: number, y: number, target: VmwActionTarget) => setMenu({ x, y, target }),
    ask,
    /** 호스트 이동 창 바로 열기 */
    hostMove: (t: VmwActionTarget) => setHostMove(t),
    can,
    element,
    labels: L,
  }
}

export function ActionButton({ icon, label, onClick, disabled, color, testId }: { icon: string; label: string; onClick: () => void; disabled?: boolean; color?: 'primary' | 'error' | 'inherit'; testId?: string }) {
  return (
    <Button size='small' variant='outlined' color={color ?? 'inherit'} disabled={disabled} onClick={onClick} data-testid={testId}
      startIcon={<i className={icon} style={{ fontSize: 15 }} />} sx={{ textTransform: 'none', fontSize: 12, py: 0.25, borderColor: color ? undefined : 'divider' }}>
      {label}
    </Button>
  )
}

export function Spacer() {
  return <Box sx={{ flex: 1 }} />
}
