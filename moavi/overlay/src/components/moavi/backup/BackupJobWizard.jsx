'use client'

// MOAVI 백업 작업 마법사: 일반 → 대상 VM → 저장소 → 일정 → 보존·옵션 → 요약
//  저장은 기존 API 그대로: POST·PUT /api/v1/connections/:id/backup-jobs(/:jobId) (PVE /cluster/backup)
//  보존은 PVE prune-backups (keep-last ~ keep-yearly). PVE 작업에는 별도 이름이 없어 설명(comment)을 이름으로 씀
//  PVE 는 새 작업 ID 를 돌려주지 않으므로 '완료 후 바로 실행'은 저장 전후 목록을 비교해 찾음
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/backup/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { useTranslations } from 'next-intl'
import {
  Alert, Box, Button, Checkbox, CircularProgress, Dialog, DialogActions, DialogContent, FormControl, FormControlLabel, InputLabel, LinearProgress, MenuItem, Radio, RadioGroup, Select, Step,
  StepLabel, Stepper, Switch, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography,
} from '@mui/material'

import BackupSchedulePicker from '@/app/(dashboard)/operations/backups/BackupSchedulePicker'
import BackupPoolSelect from '@/components/backup/BackupPoolSelect'
import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { useToast } from '@/contexts/ToastContext'
import { buildJobBody, parsePrune } from '@/lib/moavi/backupConsole'

import { scheduleText, useBackupText } from './text'

const STEPS = ['jwStepGeneral', 'jwStepTarget', 'jwStepStorage', 'jwStepSchedule', 'jwStepRetention', 'jwStepSummary']
const KEEP_FIELDS = [
  ['keepLast', 'jwKeepLast'], ['keepHourly', 'jwKeepHourly'], ['keepDaily', 'jwKeepDaily'],
  ['keepWeekly', 'jwKeepWeekly'], ['keepMonthly', 'jwKeepMonthly'], ['keepYearly', 'jwKeepYearly'],
]
const EMPTY_KEEP = { keepLast: '', keepHourly: '', keepDaily: '', keepWeekly: '', keepMonthly: '', keepYearly: '' }
const VM_LIST_LIMIT = 200

const normNs = ns => (typeof ns === 'string' ? ns.trim().replace(/^\/+|\/+$/g, '') : '')

function buildInitial(mode, job, prefill, tx) {
  if (!job) {
    return {
      comment: '', enabled: true, storage: '', schedule: '00:00', node: '', mode: 'snapshot', compress: 'zstd', selectionMode: 'all', pool: '', vmids: [], excludedVmids: [],
      mailto: '', mailnotification: 'always', ...EMPTY_KEEP, keepLast: '7', ...prefill,
    }
  }
  const excluded = job.excludedVmids || []

  return {
    comment: mode === 'clone' ? `${job.comment || job.id}${tx('cloneSuffix')}` : (job.comment || ''),
    enabled: job.enabled,
    storage: job.storage || '',
    schedule: job.schedule || '00:00',
    node: job.node || '',
    mode: job.mode || 'snapshot',
    compress: job.compress || 'zstd',
    selectionMode: job.selectionMode === 'all' && excluded.length > 0 ? 'exclude' : (job.selectionMode || 'all'),
    pool: job.pool || '',
    vmids: job.vmids || [],
    excludedVmids: excluded,
    mailto: job.mailto || '',
    mailnotification: job.mailnotification || 'always',
    ...parsePrune(job.pruneBackups, job.maxfiles),
  }
}

function SummaryRow({ label, children }) {
  return (
    <TableRow>
      <TableCell sx={{ width: 180, color: 'text.secondary', borderBottomColor: 'divider' }}>{label}</TableCell>
      <TableCell sx={{ borderBottomColor: 'divider', overflowWrap: 'anywhere' }}>{children}</TableCell>
    </TableRow>
  )
}

export default function BackupJobWizard({ open, mode, connections, connId, job, prefill, canRun, onClose, onSaved }) {
  const t = useTranslations()
  const tx = useBackupText()
  const toast = useToast()
  const editing = mode === 'edit'
  const [step, setStep] = useState(0)
  const [conn, setConn] = useState(connId || connections[0]?.id || '')
  const [form, setForm] = useState(() => buildInitial(mode, job, prefill, tx))
  const [storages, setStorages] = useState([])
  const [nodes, setNodes] = useState([])
  const [vms, setVms] = useState([])
  const [pools, setPools] = useState([])
  const [loading, setLoading] = useState(false)
  const [existingIds, setExistingIds] = useState([])
  const [vmFilter, setVmFilter] = useState('')
  const [runAfter, setRunAfter] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const set = patch => setForm(prev => ({ ...prev, ...patch }))

  /* 클러스터 자료. 만들기에서 클러스터를 바꾸면 그 클러스터 기준으로 다시 읽음 */
  useEffect(() => {
    if (!conn) return
    let cancelled = false
    const base = `/api/v1/connections/${encodeURIComponent(conn)}`

    setLoading(true)
    setError(null)
    Promise.all([
      fetch(`${base}/backup-jobs`, { cache: 'no-store' }).then(r => r.json()),
      fetch(`${base}/resources?type=vm`, { cache: 'no-store' }).then(r => r.json()).catch(() => ({})),
      fetch(`${base}/pools`, { cache: 'no-store' }).then(r => r.json()).catch(() => ({})),
    ]).then(([jobsJson, vmJson, poolJson]) => {
      if (cancelled) return
      if (jobsJson?.error) { setError(jobsJson.error); return }
      const list = (jobsJson?.data?.allBackupStorages || jobsJson?.data?.storages || []).filter(s => s.isPbs || s.type === 'pbs')

      setStorages(list)
      setNodes(jobsJson?.data?.nodes || [])
      setExistingIds((jobsJson?.data?.jobs || []).map(j => j.id))
      setVms((vmJson?.data || []).filter(r => r.type === 'qemu' || r.type === 'lxc').map(r => ({ vmid: String(r.vmid), name: r.name, type: r.type, node: r.node, status: r.status })))
      setPools((poolJson?.data || []).filter(p => p?.poolid))
      setForm(prev => (prev.storage ? prev : { ...prev, storage: list[0]?.id || '' }))
    }).catch(e => { if (!cancelled) setError(e?.message || String(e)) })
      .finally(() => { if (!cancelled) setLoading(false) })

    return () => { cancelled = true }
  }, [conn])

  const changeConn = id => {
    setConn(id)
    set({ storage: '', node: '', pool: '', vmids: [], excludedVmids: [] })
  }

  const poolOptions = useMemo(() => {
    const options = pools.map(p => ({ poolid: p.poolid, comment: p.comment || null }))

    if (form.pool && !options.some(p => p.poolid === form.pool)) options.unshift({ poolid: form.pool, comment: null })

    return options
  }, [pools, form.pool])

  const selectedStorage = storages.find(s => s.id === form.storage)
  const pickField = form.selectionMode === 'exclude' ? 'excludedVmids' : 'vmids'
  const picked = form[pickField] || []
  const filteredVms = useMemo(() => {
    const q = vmFilter.trim().toLowerCase()

    return vms.filter(vm => !q || `${vm.vmid} ${vm.name} ${vm.node}`.toLowerCase().includes(q))
  }, [vms, vmFilter])

  const togglePick = vmid => set({ [pickField]: picked.includes(vmid) ? picked.filter(v => v !== vmid) : [...picked, vmid] })

  const keepValues = KEEP_FIELDS.filter(([field]) => Number(form[field]) > 0)
  const hadRetention = !!job && Object.values(parsePrune(job.pruneBackups, job.maxfiles)).some(Boolean)
  const keepOptional = editing && !hadRetention

  /* 단계별 입력 확인: 넘어갈 수 없는 이유를 그대로 보여 줌 */
  const stepProblem = i => {
    if (i === 0 && !form.comment.trim()) return tx('jwNameRequired')
    if (i === 1) {
      if (form.selectionMode === 'include' && form.vmids.length === 0) return tx('jwPickVm')
      if (form.selectionMode === 'exclude' && form.excludedVmids.length === 0) return tx('jwPickVm')
      if (form.selectionMode === 'pool' && !form.pool) return tx('jwPickPool')
    }
    if (i === 2 && !form.storage) return storages.length === 0 && !loading ? tx('jwNoStorage') : tx('jwPickStorage')
    if (i === 4 && keepValues.length === 0 && !keepOptional) return tx('jwKeepNeed')

    return null
  }
  const problem = stepProblem(step)
  const [showProblem, setShowProblem] = useState(false)

  const scopeText = () => {
    if (form.selectionMode === 'all') return tx('jwAll')
    if (form.selectionMode === 'include') return `${tx('jwInclude')}: ${form.vmids.join(', ')}`
    if (form.selectionMode === 'exclude') return `${tx('jwExclude')}: ${form.excludedVmids.join(', ')}`

    return `${tx('jwPool')}: ${form.pool}`
  }
  const retentionText = keepValues.length ? keepValues.map(([field, label]) => `${tx(label)} ${form[field]}`).join(' · ') : tx('sumNone')
  const modeLabel = { snapshot: t('backups.snapshotFast'), suspend: t('backups.suspendPauseDuringBackup'), stop: t('backups.stopFullStop') }[form.mode] || form.mode

  const save = async () => {
    setSaving(true)
    setError(null)
    try {
      const base = `/api/v1/connections/${encodeURIComponent(conn)}/backup-jobs`
      const body = buildJobBody(form)

      const res = await fetch(editing ? `${base}/${encodeURIComponent(job.id)}` : base, {
        method: editing ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const json = await res.json().catch(() => ({}))

      if (!res.ok || json?.error) {
        setError(json?.code === 'namespace_storage_mismatch'
          ? t('backups.namespaceStorageMismatch', { storage: json.storage, namespace: json.namespace })
          : (json?.error || `HTTP ${res.status}`))

        return
      }
      if (json?.demo) { onClose(); return }

      if (runAfter && !editing) {
        const listJson = await fetch(base, { cache: 'no-store' }).then(r => r.json()).catch(() => null)
        const created = (listJson?.data?.jobs || []).find(j => !existingIds.includes(j.id))
        const started = created
          ? await fetch(`${base}/${encodeURIComponent(created.id)}?action=run`, { method: 'POST' }).then(r => r.ok).catch(() => false)
          : false

        if (!started) toast.warning(tx('jwRunAfterMissing'))
      }
      toast.success(tx('jwSaveDone'))
      onSaved?.()
      onClose()
    } catch (e) {
      setError(e?.message || String(e))
    } finally {
      setSaving(false)
    }
  }

  const next = () => {
    if (problem) { setShowProblem(true); return }
    setShowProblem(false)
    setStep(s => s + 1)
  }

  const titles = { create: tx('jwNew'), edit: tx('jwEdit'), clone: tx('jwClone') }
  const last = step === STEPS.length - 1
  const connName = connections.find(c => c.id === conn)

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth='md' fullWidth PaperProps={{ sx: { minHeight: '72vh' } }}>
      <AppDialogTitle onClose={saving ? undefined : onClose}>{titles[mode]}</AppDialogTitle>
      <DialogContent>
        <Stepper activeStep={step} alternativeLabel sx={{ my: 2 }}>
          {STEPS.map(key => <Step key={key}><StepLabel>{tx(key)}</StepLabel></Step>)}
        </Stepper>
        <Box sx={{ height: 4, mb: 1 }}>{loading && <LinearProgress />}</Box>
        {error && <Alert severity='error' sx={{ mb: 2 }}>{error}</Alert>}

        {step === 0 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 560 }}>
            <FormControl size='small' fullWidth disabled={editing}>
              <InputLabel>{tx('jwCluster')}</InputLabel>
              <Select label={tx('jwCluster')} value={conn} onChange={e => changeConn(e.target.value)}>
                {connections.map(c => <MenuItem key={c.id} value={c.id}>{c.name || c.host || c.id}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField size='small' autoFocus label={tx('jwName')} value={form.comment} onChange={e => set({ comment: e.target.value })} helperText={tx('jwNameHint')} slotProps={{ htmlInput: { maxLength: 200 } }} />
          </Box>
        )}

        {step === 1 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Typography variant='subtitle2'>{tx('jwScope')}</Typography>
            <RadioGroup value={form.selectionMode} onChange={e => set({ selectionMode: e.target.value })}>
              {[['all', 'jwAll', 'jwAllHint'], ['include', 'jwInclude', 'jwIncludeHint'], ['exclude', 'jwExclude', 'jwExcludeHint'], ['pool', 'jwPool', 'jwPoolHint']].map(([value, label, hint]) => (
                <FormControlLabel
                  key={value}
                  value={value}
                  control={<Radio size='small' />}
                  label={<Typography variant='body2'>{tx(label)} <Box component='span' sx={{ color: 'text.secondary' }}>— {tx(hint)}</Box></Typography>}
                />
              ))}
            </RadioGroup>
            <FormControl size='small' sx={{ maxWidth: 320 }}>
              <InputLabel shrink>{tx('jwRunNode')}</InputLabel>
              <Select label={tx('jwRunNode')} value={form.node} onChange={e => set({ node: e.target.value })} displayEmpty notched>
                <MenuItem value=''>{tx('allNodes')}</MenuItem>
                {nodes.map(n => <MenuItem key={n.node} value={n.node}>{n.node}</MenuItem>)}
              </Select>
            </FormControl>
            {form.selectionMode === 'pool' && (
              <Box sx={{ maxWidth: 320 }}>
                <BackupPoolSelect label={t('backups.poolToBackup')} emptyLabel={t('backups.noResourcePool')} value={form.pool} options={poolOptions} onChange={pool => set({ pool })} />
              </Box>
            )}
            {(form.selectionMode === 'include' || form.selectionMode === 'exclude') && (
              <Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, mb: 1 }}>
                  <TextField size='small' placeholder={tx('jwVmFilter')} value={vmFilter} onChange={e => setVmFilter(e.target.value)} sx={{ width: 280 }} />
                  <Typography variant='body2' sx={{ color: 'text.secondary' }}>{tx('jwSelected', { count: picked.length })}</Typography>
                </Box>
                <TableContainer sx={{ maxHeight: 260, border: 1, borderColor: 'divider', borderRadius: 1 }}>
                  <Table size='small' stickyHeader>
                    <TableHead>
                      <TableRow>
                        <TableCell padding='checkbox' />
                        <TableCell>ID</TableCell>
                        <TableCell>{tx('colName')}</TableCell>
                        <TableCell>{tx('colType')}</TableCell>
                        <TableCell>{tx('colNode')}</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {filteredVms.slice(0, VM_LIST_LIMIT).map(vm => (
                        <TableRow key={vm.vmid} hover onClick={() => togglePick(vm.vmid)} sx={{ cursor: 'pointer' }}>
                          <TableCell padding='checkbox'><Checkbox size='small' checked={picked.includes(vm.vmid)} slotProps={{ input: { 'aria-label': `${vm.vmid} ${vm.name}` } }} /></TableCell>
                          <TableCell>{vm.vmid}</TableCell>
                          <TableCell>{vm.name}</TableCell>
                          <TableCell>{vm.type === 'lxc' ? 'CT' : 'VM'}</TableCell>
                          <TableCell>{vm.node}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              </Box>
            )}
          </Box>
        )}

        {step === 2 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4, maxWidth: 560 }}>
            {!loading && storages.length === 0 && <Alert severity='warning'>{tx('jwNoStorage')}</Alert>}
            <FormControl size='small' fullWidth>
              <InputLabel>{tx('jwStorage')}</InputLabel>
              <Select label={tx('jwStorage')} value={form.storage} onChange={e => set({ storage: e.target.value })}>
                {storages.map(s => <MenuItem key={s.id} value={s.id}>{s.name}{s.datastore ? ` · ${s.datastore}` : ''}</MenuItem>)}
              </Select>
            </FormControl>
            <TextField
              size='small'
              label={tx('jwNamespace')}
              value={form.storage ? (normNs(selectedStorage?.namespace) || t('backups.rootNamespace')) : ''}
              helperText={t('backups.namespaceFromStorage')}
              slotProps={{ input: { readOnly: true } }}
              disabled={!form.storage}
            />
            <FormControl size='small' fullWidth>
              <InputLabel>{tx('jwBackupMode')}</InputLabel>
              <Select label={tx('jwBackupMode')} value={form.mode} onChange={e => set({ mode: e.target.value })}>
                <MenuItem value='snapshot'>{t('backups.snapshotFast')}</MenuItem>
                <MenuItem value='suspend'>{t('backups.suspendPauseDuringBackup')}</MenuItem>
                <MenuItem value='stop'>{t('backups.stopFullStop')}</MenuItem>
              </Select>
            </FormControl>
            <FormControl size='small' fullWidth>
              <InputLabel>{tx('jwCompress')}</InputLabel>
              <Select label={tx('jwCompress')} value={form.compress} onChange={e => set({ compress: e.target.value })}>
                <MenuItem value='0'>{t('backups.none')}</MenuItem>
                <MenuItem value='gzip'>{t('backups.gzipCompression')}</MenuItem>
                <MenuItem value='lzo'>{t('backups.lzoFastCompression')}</MenuItem>
                <MenuItem value='zstd'>{t('backups.zstdRecommendedCompression')}</MenuItem>
              </Select>
            </FormControl>
          </Box>
        )}

        {step === 3 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <BackupSchedulePicker moaviRoomy value={form.schedule} onChange={v => set({ schedule: v })} />
            <Box>
              <FormControlLabel control={<Switch checked={form.enabled} onChange={(_, v) => set({ enabled: v })} />} label={tx('jwEnabled')} />
              <Typography variant='caption' sx={{ display: 'block', color: 'text.secondary' }}>{tx('jwEnabledHint')}</Typography>
            </Box>
          </Box>
        )}

        {step === 4 && (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
            <Box>
              <Typography variant='subtitle2'>{tx('jwRetention')}</Typography>
              <Typography variant='caption' sx={{ color: 'text.secondary' }}>{tx('jwRetentionHint')}{keepOptional ? ` ${tx('jwKeepKeep')}` : ''}</Typography>
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr 1fr', md: 'repeat(6, 1fr)' }, gap: 4 }}>
              {KEEP_FIELDS.map(([field, label]) => (
                <TextField
                  key={field}
                  size='small'
                  label={tx(label)}
                  value={form[field]}
                  onChange={e => set({ [field]: e.target.value.replace(/[^0-9]/g, '') })}
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                />
              ))}
            </Box>
            <Typography variant='subtitle2'>{tx('jwNotify')}</Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '2fr 1fr' }, gap: 4 }}>
              <TextField size='small' label={tx('jwMail')} value={form.mailto} onChange={e => set({ mailto: e.target.value })} />
              <FormControl size='small' fullWidth>
                <InputLabel>{tx('jwMailWhen')}</InputLabel>
                <Select label={tx('jwMailWhen')} value={form.mailnotification} onChange={e => set({ mailnotification: e.target.value })}>
                  <MenuItem value='always'>{t('backups.always')}</MenuItem>
                  <MenuItem value='failure'>{t('backups.failureOnly')}</MenuItem>
                </Select>
              </FormControl>
            </Box>
          </Box>
        )}

        {step === 5 && (
          <Box>
            <Table size='small'>
              <TableBody>
                <SummaryRow label={tx('sumName')}>{form.comment}</SummaryRow>
                <SummaryRow label={tx('sumCluster')}>{connName?.name || connName?.host || conn}</SummaryRow>
                <SummaryRow label={tx('sumScope')}>{scopeText()}</SummaryRow>
                <SummaryRow label={tx('sumNode')}>{form.node || tx('allNodes')}</SummaryRow>
                <SummaryRow label={tx('sumStorage')}>{selectedStorage?.name || form.storage}</SummaryRow>
                <SummaryRow label={tx('sumMode')}>{modeLabel}</SummaryRow>
                <SummaryRow label={tx('sumCompress')}>{form.compress === '0' ? t('backups.none') : form.compress.toUpperCase()}</SummaryRow>
                <SummaryRow label={tx('sumSchedule')}>{scheduleText(form.schedule, tx)}</SummaryRow>
                <SummaryRow label={tx('sumAuto')}>{form.enabled ? tx('yes') : tx('no')}</SummaryRow>
                <SummaryRow label={tx('sumRetention')}>{retentionText}</SummaryRow>
                <SummaryRow label={tx('sumNotify')}>{form.mailto ? `${form.mailto} (${form.mailnotification === 'failure' ? t('backups.failureOnly') : t('backups.always')})` : '—'}</SummaryRow>
              </TableBody>
            </Table>
            {!editing && canRun && (
              <FormControlLabel sx={{ mt: 1 }} control={<Checkbox size='small' checked={runAfter} onChange={(_, v) => setRunAfter(v)} />} label={tx('jwRunAfter')} />
            )}
          </Box>
        )}

        {showProblem && problem && <Alert severity='warning' sx={{ mt: 2 }}>{problem}</Alert>}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>{tx('cancel')}</Button>
        <Box sx={{ flex: 1 }} />
        <Button onClick={() => { setShowProblem(false); setStep(s => s - 1) }} disabled={step === 0 || saving}>{tx('prev')}</Button>
        {last
          ? <Button variant='contained' onClick={() => void save()} disabled={saving} startIcon={saving ? <CircularProgress size={16} /> : null}>{tx('finish')}</Button>
          : <Button variant='contained' onClick={next} disabled={loading}>{tx('next')}</Button>}
      </DialogActions>
    </Dialog>
  )
}
