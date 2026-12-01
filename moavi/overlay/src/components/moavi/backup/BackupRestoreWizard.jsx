'use client'

// MOAVI 복구 마법사: VM → 복구 지점(달력·목록) → 복구 방식 → 대상 → 옵션 → 요약
//  전체·즉시 복구: 기존 API 그대로 POST /api/v1/connections/:id/nodes/:node/restore (PBS 좌표를 보내면 서버가 PVE 스토리지를 찾음)
//                 즉시 복구 = Proxmox live restore (VM 만). 입력 규칙은 components/backup/RestoreVmDialog.tsx 와 같음
//  파일 단위·복구 테스트: 방식까지 고른 뒤 기존 탐색 화면·복구 테스트 대화상자로 넘김
//  vDC 테넌트는 대상을 직접 고르지 않으므로 대상 이후는 기존 RestoreVmDialog 를 씀 (page.jsx)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Checkbox, Chip, CircularProgress, Dialog, DialogActions, DialogContent, FormControl, FormControlLabel, IconButton, InputAdornment, InputLabel, LinearProgress,
  List, ListItemButton, MenuItem, Radio, Select, Step, StepLabel, Stepper, Switch, Table, TableBody, TableCell, TablePagination, TableRow, TextField, Typography,
} from '@mui/material'

import RestoreTagsSwitch from '@/components/backup/RestoreTagsSwitch'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useRBAC } from '@/contexts/RBACContext'
import { useToast } from '@/contexts/ToastContext'
import { useTaskTracker } from '@/hooks/useTaskTracker'
import { groupBackupMachines } from '@/lib/backups/machineGroups'
import { checkRestoredTagsOmitted, restoredTagsCheckMessage } from '@/lib/backups/restoreTags'
import { formatDateTime } from '@/lib/i18n/date'
import { buildRestoreBody } from '@/lib/moavi/backupConsole'

import { useBackupText } from './text'

const STEPS = ['rwStepVm', 'rwStepPoint', 'rwStepMode', 'rwStepTarget', 'rwStepOptions', 'rwStepSummary']
const STEP_VM = 0
const STEP_POINT = 1
const STEP_MODE = 2
const STEP_TARGET = 3
const STEP_OPTIONS = 4
const VM_PAGE_SIZE = 15

const dayKey = epoch => {
  const d = new Date(epoch * 1000)

  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

function SummaryRow({ label, children }) {
  return (
    <TableRow>
      <TableCell sx={{ width: 180, color: 'text.secondary', borderBottomColor: 'divider' }}>{label}</TableCell>
      <TableCell sx={{ borderBottomColor: 'divider', overflowWrap: 'anywhere' }}>{children}</TableCell>
    </TableRow>
  )
}

function verifyLabel(point, tx) {
  if (point.verified) return { text: tx('rwVerified'), color: 'success' }
  if (point.verification?.state && point.verification.state !== 'ok') return { text: tx('rwVerifyFailed'), color: 'error' }

  return { text: tx('rwNotVerified'), color: 'default' }
}

/** 복구 지점이 있는 날에 점을 찍는 달력. 날짜를 누르면 그날 지점만 목록에 보임 */
function PointCalendar({ points, day, onDay, locale }) {
  const newest = points[0]?.backupTime ? new Date(points[0].backupTime * 1000) : new Date()
  const [month, setMonth] = useState({ y: newest.getFullYear(), m: newest.getMonth() })
  const days = useMemo(() => new Set(points.map(p => dayKey(p.backupTime))), [points])
  const first = new Date(month.y, month.m, 1)
  const total = new Date(month.y, month.m + 1, 0).getDate()
  const cells = [...Array(first.getDay()).fill(null), ...Array.from({ length: total }, (_, i) => i + 1)]
  const label = first.toLocaleDateString(locale, { year: 'numeric', month: 'long' })
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(2026, 1, 1 + i).toLocaleDateString(locale, { weekday: 'narrow' }))
  const shift = n => setMonth(({ y, m }) => {
    const d = new Date(y, m + n, 1)

    return { y: d.getFullYear(), m: d.getMonth() }
  })

  return (
    <Box sx={{ width: 280, flexShrink: 0 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.5 }}>
        <IconButton size='small' aria-label='<' onClick={() => shift(-1)}><i className='ri-arrow-left-s-line' /></IconButton>
        <Typography variant='subtitle2' sx={{ flex: 1, textAlign: 'center' }}>{label}</Typography>
        <IconButton size='small' aria-label='>' onClick={() => shift(1)}><i className='ri-arrow-right-s-line' /></IconButton>
      </Box>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 0.25, textAlign: 'center' }}>
        {weekdays.map((w, i) => <Typography key={i} variant='caption' sx={{ color: 'text.secondary' }}>{w}</Typography>)}
        {cells.map((n, i) => {
          if (!n) return <Box key={`e${i}`} />
          const key = `${month.y}-${month.m}-${n}`
          const has = days.has(key)
          const on = day === key

          return (
            <Box
              key={key}
              component='button'
              type='button'
              disabled={!has}
              aria-pressed={on}
              onClick={() => onDay(on ? null : key)}
              sx={{
                position: 'relative', height: 32, border: 0, borderRadius: 1, font: 'inherit', fontSize: 13,
                color: has ? 'text.primary' : 'text.disabled',
                bgcolor: on ? 'action.selected' : 'transparent',
                cursor: has ? 'pointer' : 'default',
                '&:hover': has ? { bgcolor: 'action.hover' } : undefined,
              }}
            >
              {n}
              {has && <Box component='span' sx={{ position: 'absolute', left: '50%', bottom: 3, width: 5, height: 5, ml: '-2.5px', borderRadius: '50%', bgcolor: 'primary.main' }} />}
            </Box>
          )
        })}
      </Box>
    </Box>
  )
}

export default function BackupRestoreWizard({
  open, pbsConnections, initialPbsId, initialPoint = null, canRunDrill = false, showFiles = true, onClose, onBrowse, onDrill, onBulk,
}) {
  const t = useTranslations()
  const tx = useBackupText()
  const locale = useLocale()
  const toast = useToast()
  const rbac = useRBAC()
  const { trackTask } = useTaskTracker()
  const canOverwrite = !rbac.loading && rbac.hasPermission('vm.delete')
  const fmt = epoch => (epoch ? formatDateTime(epoch * 1000, locale) : '—')

  const [step, setStep] = useState(initialPoint ? STEP_MODE : STEP_VM)
  const [pbsId, setPbsId] = useState(initialPbsId || pbsConnections[0]?.id || '')

  /* 1단계: VM */
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState([])
  const [totalVms, setTotalVms] = useState(0)
  const [loadingVms, setLoadingVms] = useState(false)
  const [loadError, setLoadError] = useState(null)
  const [machineKey, setMachineKey] = useState(null)

  useEffect(() => {
    const timer = setTimeout(() => { setSearch(searchInput); setPage(0) }, 300)

    return () => clearTimeout(timer)
  }, [searchInput])

  useEffect(() => {
    if (!open || !pbsId || initialPoint) return
    const controller = new AbortController()
    const params = new URLSearchParams({ groupBy: 'machine', page: String(page + 1), pageSize: String(VM_PAGE_SIZE) })

    if (search.trim()) params.set('search', search.trim())
    setLoadingVms(true)
    setLoadError(null)
    fetch(`/api/v1/pbs/${encodeURIComponent(pbsId)}/backups?${params}`, { signal: controller.signal })
      .then(r => r.json().then(j => (r.ok ? j : Promise.reject(new Error(j?.error || `HTTP ${r.status}`)))))
      .then(j => {
        setRows(j?.data?.backups || [])
        setTotalVms(j?.data?.pagination?.totalItems || 0)
        setLoadingVms(false)
      })
      .catch(e => {
        if (e?.name === 'AbortError') return
        setLoadError(e?.message || String(e))
        setLoadingVms(false)
      })

    return () => controller.abort()
  }, [open, pbsId, page, search, initialPoint])

  const machines = useMemo(() => groupBackupMachines(rows), [rows])
  const machine = machines.find(m => m.key === machineKey) || null

  /* 2단계: 복구 지점 */
  const [point, setPoint] = useState(initialPoint)
  const [day, setDay] = useState(null)
  const points = machine?.points ?? []
  const shownPoints = day ? points.filter(p => dayKey(p.backupTime) === day) : points

  const pickMachine = key => {
    const m = machines.find(x => x.key === key)

    setMachineKey(key)
    setPoint(m?.latest ?? null)
    setDay(null)
  }

  /* 3단계: 방식 */
  const guestType = point?.backupType === 'ct' ? 'lxc' : 'qemu'
  const isVm = point?.backupType === 'vm'
  const [mode, setMode] = useState('full')
  const handoff = mode === 'files' || mode === 'drill'
  const modes = [
    { id: 'full', label: 'rwFull', hint: 'rwFullHint' },
    ...(isVm ? [{ id: 'live', label: 'rwLive', hint: 'rwLiveHint' }] : []),
    ...(showFiles ? [{ id: 'files', label: 'rwFiles', hint: 'rwFilesHint' }] : []),
    ...(canRunDrill && isVm ? [{ id: 'drill', label: 'rwDrill', hint: 'rwDrillHint' }] : []),
  ]

  /* 4단계: 대상 */
  const sourceVmid = Number(point?.backupId) || 0
  const [connections, setConnections] = useState([])
  const [connId, setConnId] = useState('')
  const [nodes, setNodes] = useState([])
  const [node, setNode] = useState('')
  const [storages, setStorages] = useState([])
  const [storage, setStorage] = useState('')
  const [usedIds, setUsedIds] = useState(new Set())
  const [vmid, setVmid] = useState('')
  const [unique, setUnique] = useState(false)

  useEffect(() => {
    if (point) { setVmid(String(Number(point.backupId) || '')); setUnique(false) }
  }, [point])

  useEffect(() => {
    if (!open) return
    let cancelled = false

    fetch('/api/v1/connections?type=pve', { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (cancelled) return
      const list = Array.isArray(j?.data) ? j.data : []

      setConnections(list)
      if (list.length === 1) setConnId(list[0].id)
    }).catch(() => {})

    return () => { cancelled = true }
  }, [open])

  useEffect(() => {
    if (!connId) return
    let cancelled = false

    fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes`, { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (!cancelled) setNodes((Array.isArray(j) ? j : (j?.data || [])).filter(n => n.status === 'online'))
    }).catch(() => {})
    fetch(`/api/v1/connections/${encodeURIComponent(connId)}/resources`, { cache: 'no-store' }).then(r => r.json()).then(j => {
      if (!cancelled) setUsedIds(new Set((Array.isArray(j?.data) ? j.data : []).map(x => Number(x?.vmid)).filter(Number.isFinite)))
    }).catch(() => {})

    return () => { cancelled = true }
  }, [connId])

  useEffect(() => {
    if (!connId || !node) return
    let cancelled = false
    const content = guestType === 'lxc' ? 'rootdir' : 'images'

    fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes/${encodeURIComponent(node)}/storages?content=${content}`, { cache: 'no-store' })
      .then(r => r.json()).then(j => { if (!cancelled) setStorages(Array.isArray(j?.data) ? j.data : []) }).catch(() => {})

    return () => { cancelled = true }
  }, [connId, node, guestType])

  const vmidNumber = Number.parseInt(vmid, 10)
  const vmidValid = Number.isFinite(vmidNumber) && vmidNumber >= 100 && vmidNumber <= 999999999
  const targetExists = vmidValid && usedIds.has(vmidNumber)
  const overwriteBlocked = targetExists && !canOverwrite
  const isClone = value => {
    const n = Number.parseInt(value, 10)

    return Number.isFinite(n) && n !== sourceVmid
  }
  // 다른 ID 로 복구하면 원본이 살아 있으므로 MAC 충돌을 피하는 쪽이 기본 (RestoreVmDialog 와 같음)
  const changeVmid = value => {
    const next = value.replace(/[^0-9]/g, '')

    if (isClone(next) !== isClone(vmid)) setUnique(isClone(next))
    setVmid(next)
    setConfirmed(false)
  }

  /* 5단계: 옵션 */
  const [start, setStart] = useState(false)
  const [rename, setRename] = useState(false)
  const [name, setName] = useState('')
  const [bwlimit, setBwlimit] = useState('')
  const [restoreTags, setRestoreTags] = useState(true)

  /* 6단계 */
  const [confirmed, setConfirmed] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState(null)
  const [showProblem, setShowProblem] = useState(false)

  const problem = (() => {
    if (step === STEP_VM && !machine) return tx('rwPickVm')
    if (step === STEP_POINT && !point) return tx('rwPickPoint')
    if (step === STEP_TARGET) {
      if (!connId) return tx('rwPickCluster')
      if (!node) return tx('rwPickNode')
      if (!vmidValid) return tx('rwVmidBad')
      if (overwriteBlocked) return tx('rwExistsBlocked', { vmid: vmidNumber })
    }

    return null
  })()

  const next = () => {
    if (problem) { setShowProblem(true); return }
    setShowProblem(false)
    if (step === STEP_MODE && mode === 'files') { onBrowse(pbsId, point); return }
    if (step === STEP_MODE && mode === 'drill') { onDrill(pbsId, point); return }
    setStep(s => s + 1)
  }

  const back = () => {
    setShowProblem(false)
    setStep(s => s - 1)
  }

  const submit = async () => {
    setSubmitting(true)
    setError(null)
    try {
      const body = buildRestoreBody({
        pbsId, point, vmid: vmidNumber, guestType, targetExists, storage, bwlimit, unique, start, live: mode === 'live', name: rename ? name : '', restoreTags,
      })

      const res = await fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes/${encodeURIComponent(node)}/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))

      if (!res.ok) {
        setError(json?.error || `HTTP ${res.status}`)

        return
      }
      if (typeof json?.data === 'string' && !restoreTags) {
        void trackTask({
          upid: json.data,
          connId,
          node,
          description: `Restore ${guestType === 'lxc' ? 'CT' : 'VM'} ${vmidNumber}`,
          timeoutMs: 6 * 60 * 60 * 1000,
          verify: async () => restoredTagsCheckMessage(await checkRestoredTagsOmitted({ connectionId: connId, node, type: guestType, vmid: vmidNumber }), t),
        })
      }
      if (!json?.demo) toast.success(tx('rwDone'))
      onClose()
    } catch (e) {
      setError(e?.message || String(e))
    } finally {
      setSubmitting(false)
    }
  }

  const lastStep = step === STEPS.length - 1
  const pointLabel = point ? (point.vmName || `${point.backupType}/${point.backupId}`) : ''
  const optionText = [
    unique && tx('rwUnique'),
    start && tx('rwStart'),
    rename && name && `${tx('rwNewName')}: ${name}`,
    bwlimit && `${tx('rwBw')}: ${bwlimit}`,
    !restoreTags && `${t('inventory.pbsRestoreTags')}: ${tx('no')}`,
  ].filter(Boolean).join(' · ') || '—'
  const connLabel = connections.find(c => c.id === connId)?.name || connId

  let nextLabel = tx('next')

  if (step === STEP_MODE && mode === 'files') nextLabel = tx('rwOpenFiles')
  if (step === STEP_MODE && mode === 'drill') nextLabel = tx('rwOpenDrill')

  return (
    <Dialog open={open} onClose={submitting ? undefined : onClose} maxWidth='md' fullWidth PaperProps={{ sx: { minHeight: '76vh' } }}>
      <AppDialogTitle onClose={submitting ? undefined : onClose}>{pointLabel ? `${tx('rwTitle')} · ${pointLabel}` : tx('rwTitle')}</AppDialogTitle>
      <DialogContent>
        <Stepper activeStep={step} alternativeLabel sx={{ my: 2 }}>
          {STEPS.map((key, i) => (
            <Step key={key} disabled={handoff && i > STEP_MODE}>
              <StepLabel>{tx(key)}</StepLabel>
            </Step>
          ))}
        </Stepper>
        {error && <Alert severity='error' sx={{ mb: 2 }}>{error}</Alert>}

        {step === STEP_VM && (
          <Box>
            <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
              {pbsConnections.length > 1 && (
                <FormControl size='small' sx={{ minWidth: 220 }}>
                  <InputLabel>{tx('pbsServer')}</InputLabel>
                  <Select label={tx('pbsServer')} value={pbsId} onChange={e => { setPbsId(e.target.value); setPage(0); setMachineKey(null); setPoint(null) }}>
                    {pbsConnections.map(c => <MenuItem key={c.id} value={c.id}>{c.name || c.id}</MenuItem>)}
                  </Select>
                </FormControl>
              )}
              <TextField
                size='small'
                autoFocus
                placeholder={tx('rwSearch')}
                value={searchInput}
                onChange={e => setSearchInput(e.target.value)}
                slotProps={{ input: { startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment> } }}
                sx={{ flex: 1, minWidth: 220 }}
              />
              {onBulk && <Button size='small' variant='text' startIcon={<i className='ri-inbox-unarchive-line' />} onClick={() => onBulk(pbsId)}>{tx('rwBulk')}</Button>}
            </Box>
            <Box sx={{ height: 4 }}>{loadingVms && <LinearProgress />}</Box>
            {loadError && <Alert severity='error' sx={{ my: 1 }}>{loadError}</Alert>}
            <List dense sx={{ border: 1, borderColor: 'divider', borderRadius: 1, maxHeight: 400, overflow: 'auto', p: 0 }}>
              {machines.filter(m => m.latest.backupType !== 'host').map(m => (
                <ListItemButton key={m.key} selected={m.key === machineKey} onClick={() => pickMachine(m.key)} sx={{ gap: 1.5 }}>
                  <Radio size='small' checked={m.key === machineKey} tabIndex={-1} sx={{ p: 0 }} />
                  <Typography variant='body2' sx={{ width: 70 }}>{m.latest.backupId}</Typography>
                  <Typography variant='body2' noWrap sx={{ flex: 1, fontWeight: 600 }}>{m.vmName || `${m.latest.backupType}/${m.latest.backupId}`}</Typography>
                  <Chip size='small' variant='outlined' label={m.latest.backupType === 'ct' ? 'CT' : 'VM'} />
                  <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{m.latest.datastore}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{tx('rwLatest')} {fmt(m.latest.backupTime)}</Typography>
                  <Chip size='small' label={tx('rwPoints', { count: m.points.length })} sx={{ height: 20 }} />
                </ListItemButton>
              ))}
              {!loadingVms && machines.length === 0 && <Typography variant='body2' sx={{ p: 3, textAlign: 'center', color: 'text.secondary' }}>{tx('rwNoVm')}</Typography>}
            </List>
            {totalVms > VM_PAGE_SIZE && (
              <TablePagination component='div' count={totalVms} page={page} rowsPerPage={VM_PAGE_SIZE} rowsPerPageOptions={[VM_PAGE_SIZE]} onPageChange={(_, p) => setPage(p)} />
            )}
          </Box>
        )}

        {step === STEP_POINT && (
          <Box sx={{ display: 'flex', gap: 3, flexDirection: { xs: 'column', md: 'row' } }}>
            <Box>
              <PointCalendar points={points} day={day} onDay={setDay} locale={locale} />
              <Typography variant='caption' sx={{ display: 'block', color: 'text.secondary', mt: 1 }}>{tx('rwCalendarHint')}</Typography>
              {day && <Button size='small' sx={{ mt: 0.5 }} onClick={() => setDay(null)}>{tx('rwAllDays')}</Button>}
            </Box>
            <List dense sx={{ flex: 1, minWidth: 0, border: 1, borderColor: 'divider', borderRadius: 1, maxHeight: 400, overflow: 'auto', p: 0 }}>
              {shownPoints.map(p => {
                const v = verifyLabel(p, tx)

                return (
                  <ListItemButton key={p.id} selected={p.id === point?.id} onClick={() => setPoint(p)} sx={{ gap: 1.5 }}>
                    <Radio size='small' checked={p.id === point?.id} tabIndex={-1} sx={{ p: 0 }} />
                    <Typography variant='body2' sx={{ flex: 1, fontWeight: 600 }}>{fmt(p.backupTime)}</Typography>
                    {p.id === points[0]?.id && <Chip size='small' color='primary' variant='outlined' label={tx('rwLatest')} sx={{ height: 20 }} />}
                    {p.protected && <Chip size='small' icon={<i className='ri-lock-line' />} label={tx('rwProtected')} sx={{ height: 20 }} />}
                    <Typography variant='caption' sx={{ color: 'text.secondary', whiteSpace: 'nowrap' }}>{p.sizeFormatted}</Typography>
                    <Chip size='small' color={v.color} variant='outlined' label={v.text} sx={{ height: 20 }} />
                  </ListItemButton>
                )
              })}
            </List>
          </Box>
        )}

        {step === STEP_MODE && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {point && <Typography variant='body2' sx={{ color: 'text.secondary', mb: 0.5 }}>{tx('sumPoint')}: {fmt(point.backupTime)} · {point.datastore}{point.namespace ? ` / ${point.namespace}` : ''}</Typography>}
            {modes.map(m => (
              <Box
                key={m.id}
                role='radio'
                aria-checked={mode === m.id}
                tabIndex={0}
                onClick={() => setMode(m.id)}
                onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setMode(m.id) } }}
                sx={{ display: 'flex', gap: 1.5, p: 1.5, border: 1, borderColor: mode === m.id ? 'primary.main' : 'divider', borderRadius: 1, cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' } }}
              >
                <Radio size='small' checked={mode === m.id} tabIndex={-1} sx={{ p: 0, alignSelf: 'flex-start', mt: 0.25 }} />
                <Box>
                  <Typography variant='body2' sx={{ fontWeight: 600 }}>{tx(m.label)}</Typography>
                  <Typography variant='caption' sx={{ color: 'text.secondary' }}>{tx(m.hint)}</Typography>
                </Box>
              </Box>
            ))}
          </Box>
        )}

        {step === STEP_TARGET && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 560 }}>
            <FormControl size='small' fullWidth>
              <InputLabel>{tx('rwCluster')}</InputLabel>
              <Select label={tx('rwCluster')} value={connId} onChange={e => { setConnId(e.target.value); setNode(''); setStorage(''); setStorages([]); setConfirmed(false) }}>
                {connections.map(c => <MenuItem key={c.id} value={c.id}>{c.name}</MenuItem>)}
              </Select>
            </FormControl>
            <FormControl size='small' fullWidth disabled={!connId}>
              <InputLabel>{tx('rwNode')}</InputLabel>
              <Select label={tx('rwNode')} value={node} onChange={e => { setNode(e.target.value); setStorage('') }}>
                {nodes.map(n => <MenuItem key={n.node} value={n.node}>{n.node}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField
              size='small'
              label={tx('rwVmid')}
              value={vmid}
              onChange={e => changeVmid(e.target.value)}
              error={(!!vmid && !vmidValid) || overwriteBlocked}
              helperText={targetExists ? tx(canOverwrite ? 'rwExists' : 'rwExistsBlocked', { vmid: vmidNumber }) : undefined}
            />
            <FormControl size='small' fullWidth disabled={!node}>
              <InputLabel shrink>{tx('rwStorage')}</InputLabel>
              <Select label={tx('rwStorage')} notched displayEmpty value={storage} onChange={e => setStorage(e.target.value)}>
                <MenuItem value=''><em>{tx('rwStorageDefault')}</em></MenuItem>
                {storages.map(s => <MenuItem key={s.storage} value={s.storage}>{s.storage}</MenuItem>)}
              </Select>
            </FormControl>
          </Box>
        )}

        {step === STEP_OPTIONS && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, maxWidth: 560 }}>
            <Box>
              <FormControlLabel control={<Switch checked={unique} onChange={(_, v) => setUnique(v)} />} label={tx('rwUnique')} />
              <Typography variant='caption' sx={{ display: 'block', color: 'text.secondary' }}>{tx('rwUniqueHint')}</Typography>
            </Box>
            <FormControlLabel control={<Switch checked={start} onChange={(_, v) => setStart(v)} />} label={tx('rwStart')} />
            <RestoreTagsSwitch checked={restoreTags} onChange={setRestoreTags} />
            <FormControlLabel control={<Switch checked={rename} onChange={(_, v) => setRename(v)} />} label={tx('rwRename')} />
            {rename && <TextField size='small' label={tx('rwNewName')} value={name} onChange={e => setName(e.target.value)} />}
            <TextField
              size='small'
              sx={{ mt: 1 }}
              label={tx('rwBw')}
              value={bwlimit}
              placeholder={tx('rwBwNone')}
              onChange={e => setBwlimit(e.target.value.replace(/[^0-9]/g, ''))}
              slotProps={{ inputLabel: { shrink: true } }}
            />
          </Box>
        )}

        {lastStep && point && (
          <Box>
            <Table size='small'>
              <TableBody>
                <SummaryRow label={tx('sumVm')}>{`${point.backupType === 'ct' ? 'CT' : 'VM'} ${point.backupId}${point.vmName ? ` · ${point.vmName}` : ''}`}</SummaryRow>
                <SummaryRow label={tx('sumPoint')}>{`${fmt(point.backupTime)} · ${point.datastore}${point.namespace ? ` / ${point.namespace}` : ''}`}</SummaryRow>
                <SummaryRow label={tx('sumRestoreMode')}>{tx(mode === 'live' ? 'rwLive' : 'rwFull')}</SummaryRow>
                <SummaryRow label={tx('sumTargetCluster')}>{connLabel}</SummaryRow>
                <SummaryRow label={tx('sumTargetNode')}>{node}</SummaryRow>
                <SummaryRow label={tx('sumTargetVmid')}>{vmidNumber}</SummaryRow>
                <SummaryRow label={tx('sumTargetStorage')}>{storage || tx('rwStorageDefault')}</SummaryRow>
                <SummaryRow label={tx('sumOptions')}>{optionText}</SummaryRow>
              </TableBody>
            </Table>
            {targetExists && (
              <Alert severity='warning' sx={{ mt: 2 }} icon={<i className='ri-alert-line' />}>
                <FormControlLabel
                  control={<Checkbox size='small' checked={confirmed} onChange={(_, v) => setConfirmed(v)} />}
                  label={tx('rwConfirmOverwrite', { vmid: vmidNumber })}
                />
              </Alert>
            )}
          </Box>
        )}

        {showProblem && problem && <Alert severity='warning' sx={{ mt: 2 }}>{problem}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={submitting}>{tx('cancel')}</Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={back} disabled={step === 0 || submitting || (initialPoint && step === STEP_MODE)}>{tx('prev')}</Button>
        {lastStep
          ? (
            <Button variant='contained' onClick={() => void submit()} disabled={submitting || (targetExists && !confirmed)} startIcon={submitting ? <CircularProgress size={16} /> : null}>
              {tx('rwRun')}
            </Button>
          )
          : <Button variant='contained' onClick={next}>{nextLabel}</Button>}
      </DialogActions>
    </Dialog>
  )
}
