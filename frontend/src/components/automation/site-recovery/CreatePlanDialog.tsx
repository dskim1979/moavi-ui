'use client'

import { useEffect, useMemo, useState } from 'react'
import { useLocale, useTranslations } from 'next-intl'

import {
  Box, Button, Checkbox, Alert, Dialog, DialogActions, DialogContent,
  MenuItem, Select, Stack, TablePagination, TextField, Typography, alpha
} from '@mui/material'

import type { ReplicationJob, CreateRecoveryPlanRequest, RecoveryPlan, StorageEngine } from '@/lib/orchestrator/site-recovery.types'

import { NetPanel, NetSearch, netRow, useNetText } from '@/components/moavi/enterprise/network/NetPanels'
import { sheet, split } from './RecoveryLayout'
import EngineGlyph from './EngineGlyph'
import { MoaviDialogHead, MoaviSection } from '@/components/moavi/enterprise/MoaviDialogParts'
import { MOAVI_BLUE } from '@/components/moavi/enterprise/MoaviEnterpriseModule'

// MOAVI: 복구 계획 만들기 창 — 부제 · 구역 제목 (화면 언어)
const CP_TEXT = {
  ko: {
    sub: '장애 때 대상 사이트에서 어떤 VM 을 어떤 순서로 켤지 정해 둡니다',
    s1: '계획 정보', s1h: '이름과 설명',
    s2: '포함할 VM', s2h: '복제 중인 VM 에서 고름 · 한 계획은 한 경로만',
    s3: '켜는 순서', s3h: 'T1 이 먼저, 같은 단계는 번호 순',
    picked: (n: number) => `${n}대 선택`,
  },
  en: {
    sub: 'Decide which VMs start at the recovery site, and in what order, during a disaster',
    s1: 'Plan details', s1h: 'name and description',
    s2: 'VMs to include', s2h: 'from replicated VMs · one route per plan',
    s3: 'Boot order', s3h: 'T1 first, then by number within a tier',
    picked: (n: number) => `${n} selected`,
  },
}
const CP_TIER = { 1: '#E24B4A', 2: '#EF9F27', 3: '#888780' } as const

// ── Main Component ─────────────────────────────────────────────────────

interface CreatePlanDialogProps {
  open: boolean
  onClose: () => void
  onSubmit: (data: CreateRecoveryPlanRequest) => void
  connections: Array<{ id: string; name: string; hasCeph: boolean; engines: StorageEngine[] }>
  jobs: ReplicationJob[]
  /** Set to edit that plan instead of creating one: same form, prefilled. */
  plan?: RecoveryPlan | null
  /** Every existing plan, to say under a guest which other plans list it. */
  plans?: RecoveryPlan[]
}

interface ReplicatedVM {
  vm_id: number
  vm_name: string
  replication_job_id: string
  job_name: string
  job_status: ReplicationJob['status']
  storage_engine: StorageEngine
}

interface VMAssignment extends ReplicatedVM {
  vm_id: number
  vm_name: string
  tier: 1 | 2 | 3
  boot_order: number
  source_cluster: string
  target_cluster: string
}

export default function CreatePlanDialog({ open, onClose, onSubmit, connections, jobs, plan = null, plans = [] }: CreatePlanDialogProps) {
  const t = useTranslations()
  const tr = useNetText()
  const [query, search] = useState('')
  const CP = CP_TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [page, setPage] = useState(0)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [vmAssignments, setVmAssignments] = useState<VMAssignment[]>([])

  // Build connection name map
  const connMap = useMemo(() => {
    const m: Record<string, string> = {}
    for (const c of connections) m[c.id] = c.name
    return m
  }, [connections])

  // Group VMs by cluster pair from replication jobs
  const vmsByPair = useMemo(() => {
    const groups: Record<string, { source: string; target: string; vms: ReplicatedVM[] }> = {}
    for (const j of (jobs || [])) {
      const key = `${j.source_cluster}→${j.target_cluster}`
      if (!groups[key]) groups[key] = { source: j.source_cluster, target: j.target_cluster, vms: [] }
      const ids = j.vm_ids || []
      const names = j.vm_names || []
      for (let k = 0; k < ids.length; k++) {
        groups[key].vms.push({ vm_id: ids[k], vm_name: names[k] || `VM ${ids[k]}`, replication_job_id: j.id, job_name: j.name || j.id, job_status: j.status, storage_engine: j.storage_engine || 'rbd' })
      }
    }
    return groups
  }, [jobs])

  // Editing prefills the form from the plan. The guests carry only ids, tiers
  // and job ids, so the rest of each row (name, engine, job state) is rebuilt
  // from the jobs list the dialog already groups.
  useEffect(() => {
    if (!open) return
    search('')
    setPage(0)

    if (!plan) {
      setName('')
      setDescription('')
      setVmAssignments([])

      return
    }

    setName(plan.name || '')
    setDescription(plan.description || '')

    const known = new Map<string, ReplicatedVM>()
    for (const group of Object.values(vmsByPair)) {
      for (const vm of group.vms) known.set(`${vm.replication_job_id}:${vm.vm_id}`, vm)
    }

    setVmAssignments((plan.vms || []).map((pv, index) => {
      const match = known.get(`${pv.replication_job_id}:${pv.vm_id}`)

      return {
        vm_id: pv.vm_id,
        vm_name: match?.vm_name || pv.vm_name || `VM ${pv.vm_id}`,
        replication_job_id: pv.replication_job_id,
        job_name: match?.job_name || pv.replication_job_id,
        job_status: match?.job_status || 'pending',
        storage_engine: match?.storage_engine || 'rbd',
        tier: (pv.tier || 3) as 1 | 2 | 3,
        boot_order: pv.boot_order || index + 1,
        source_cluster: plan.source_cluster,
        target_cluster: plan.target_cluster,
      }
    }))
  }, [open, plan, vmsByPair])

  // A guest may sit in several plans (a broad plan plus a narrow rehearsal
  // one): the picker says so under the guest rather than forbid it. Keyed by
  // cluster pair and vmid, since a vmid is only unique per cluster, and the
  // plan being edited does not count as "another" plan.
  const otherPlansByGuest = useMemo(() => {
    const m = new Map<string, string[]>()
    for (const p of plans) {
      if (p.id === plan?.id) continue
      for (const pv of (p.vms || [])) {
        const key = `${p.source_cluster}→${p.target_cluster}:${pv.vm_id}`
        m.set(key, [...(m.get(key) || []), p.name])
      }
    }
    return m
  }, [plans, plan])

  // Determine which cluster pair is locked (from first assigned VM)
  const lockedPair = useMemo(() => {
    if (vmAssignments.length === 0) return null
    return { source: vmAssignments[0].source_cluster, target: vmAssignments[0].target_cluster }
  }, [vmAssignments])

  const toggleVM = (vm: ReplicatedVM, source: string, target: string) => {
    if (vmAssignments.find(v => v.vm_id === vm.vm_id && v.replication_job_id === vm.replication_job_id)) {
      // Remove
      setVmAssignments(prev => prev.filter(v => !(v.vm_id === vm.vm_id && v.replication_job_id === vm.replication_job_id)).map((v, i) => ({ ...v, boot_order: i + 1 })))
    } else {
      // Add
      setVmAssignments(prev => [...prev, {
        ...vm,
        tier: 3,
        boot_order: prev.length + 1,
        source_cluster: source,
        target_cluster: target
      }])
    }
  }

  const removeVM = (vm: ReplicatedVM) => {
    setVmAssignments(prev => prev.filter(v => !(v.vm_id === vm.vm_id && v.replication_job_id === vm.replication_job_id)).map((v, i) => ({ ...v, boot_order: i + 1 })))
  }

  const updateTier = (vm: ReplicatedVM, tier: 1 | 2 | 3) => {
    setVmAssignments(prev => prev.map(v => v.vm_id === vm.vm_id && v.replication_job_id === vm.replication_job_id ? { ...v, tier } : v))
  }

  const handleSubmit = () => {
    if (!lockedPair) return
    onSubmit({
      name,
      description,
      source_cluster: lockedPair.source,
      target_cluster: lockedPair.target,
      vms: vmAssignments.map(v => ({ vm_id: v.vm_id, tier: v.tier, boot_order: v.boot_order, replication_job_id: v.replication_job_id }))
    })
    handleClose()
  }

  const editing = !!plan

  const handleClose = () => {
    setPage(0)
    setName('')
    setDescription('')
    setVmAssignments([])
    onClose()
  }

  const pairEntries = Object.entries(vmsByPair)
  const allRows = pairEntries.flatMap(([key, group]) => group.vms.map(vm => ({ ...vm, pair: key })))
    .filter(vm => [vm.vm_name, vm.vm_id, vm.job_name].join(' ').toLowerCase().includes(query.trim().toLowerCase()))
  const ordered = [...vmAssignments].sort((a,b) => a.tier - b.tier || a.boot_order - b.boot_order)
  const conflicts = ordered.flatMap(vm => {
    const names = otherPlansByGuest.get(`${vm.source_cluster}→${vm.target_cluster}:${vm.vm_id}`)
    return names ? [vm.vm_name + ' · ' + names.join(', ')] : []
  })
  const pageRows = new Set(allRows.slice(page * 10, page * 10 + 10).map(vm => `${vm.pair}:${vm.replication_job_id}:${vm.vm_id}`))

  return (
    <Dialog open={open} onClose={handleClose} maxWidth={false} fullWidth sx={sheet(true)}>
      <MoaviDialogHead
        icon={editing ? 'ri-edit-2-line' : 'ri-list-ordered-2'}
        title={editing ? t('siteRecovery.createPlan.editTitle') : t('siteRecovery.createPlan.title')}
        subtitle={CP.sub}
        right={vmAssignments.length > 0 ? (
          <Box component='span' sx={{ fontSize: '0.74rem', fontWeight: 600, color: MOAVI_BLUE, bgcolor: alpha(MOAVI_BLUE, 0.1), px: 1.25, py: 0.4, borderRadius: '3px', flexShrink: 0 }}>
            {CP.picked(vmAssignments.length)}
          </Box>
        ) : undefined}
      />
      <DialogContent>
        <Stack spacing={2.5} sx={{ mt: 2 }}>
          <MoaviSection n={1} title={CP.s1} hint={CP.s1h} />
          <Box sx={split}>
          <TextField
            label={t('siteRecovery.createPlan.name')}
            value={name}
            onChange={e => setName(e.target.value)}
            size='small'
            fullWidth
            required
          />

          {/* Description */}
          <TextField
            label={t('siteRecovery.createPlan.description')}
            value={description}
            onChange={e => setDescription(e.target.value)}
            size='small'
            fullWidth
            multiline
            minRows={1}
          />

          </Box>
          <Box sx={split}>
          <Stack spacing={1.5}>
          <MoaviSection n={2} title={CP.s2} hint={CP.s2h} />
          <Box>
            <Box sx={{ ...netRow, justifyContent: 'space-between', mb: 1 }}>
              <Typography variant='subtitle2'>{t('siteRecovery.createPlan.selectReplicatedVMs')} · {allRows.length}</Typography>
              <NetSearch label={tr('VM 검색','Search VMs')} value={query} onChange={v => { search(v); setPage(0) }} />
            </Box>

            {allRows.length === 0 && (
              <Typography variant='body2' sx={{ color: 'text.secondary', fontStyle: 'italic' }}>
                {t('siteRecovery.createPlan.noReplicatedVMs')}
              </Typography>
            )}

            {pairEntries.map(([key, group]) => {
              const pairDisabled = lockedPair !== null && (lockedPair.source !== group.source || lockedPair.target !== group.target)
              if (!group.vms.some(vm => pageRows.has(`${key}:${vm.replication_job_id}:${vm.vm_id}`))) return null
              return (
                <Box key={key} sx={{ mb: 2, border: 1, borderColor: 'divider', borderRadius: '3px', overflow: 'hidden', opacity: pairDisabled ? 0.6 : 1 }}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.25, py: 0.75, bgcolor: pairDisabled ? 'action.hover' : alpha(MOAVI_BLUE, 0.06), borderBottom: 1, borderColor: 'divider' }}>
                    <i className='ri-arrow-right-line' style={{ fontSize: 14, color: pairDisabled ? 'var(--mui-palette-text-disabled)' : MOAVI_BLUE }} />
                    <Typography variant='caption' sx={{ color: pairDisabled ? 'text.disabled' : 'text.secondary', fontWeight: 600 }}>
                      {connMap[group.source] || group.source} → {connMap[group.target] || group.target}
                    </Typography>
                  </Box>
                  <Stack spacing={0.25} sx={{ p: 0.5 }}>
                    {group.vms.filter(vm => pageRows.has(`${key}:${vm.replication_job_id}:${vm.vm_id}`)).map(vm => {
                      const selected = !!vmAssignments.find(v => v.vm_id === vm.vm_id && v.replication_job_id === vm.replication_job_id)
                      const otherPlans = otherPlansByGuest.get(`${key}:${vm.vm_id}`)
                      return (
                        <Box
                          key={`${vm.replication_job_id}:${vm.vm_id}`}
                          onClick={() => !pairDisabled && toggleVM(vm, group.source, group.target)}
                          sx={{
                            display: 'flex', alignItems: 'center', gap: 0.5,
                            p: 0.5, pl: 0, pr: 1, borderRadius: '3px',
                            cursor: pairDisabled ? 'default' : 'pointer',
                            opacity: pairDisabled ? 0.4 : 1,
                            bgcolor: selected ? alpha(MOAVI_BLUE, 0.07) : 'transparent',
                            '&:hover': pairDisabled ? {} : { bgcolor: selected ? alpha(MOAVI_BLUE, 0.11) : 'action.hover' }
                          }}
                        >
                          <Checkbox inputProps={{ 'aria-label': `${vm.vm_name} (${vm.vm_id}) · ${vm.job_name}` }} size='small' checked={selected} disabled={pairDisabled} sx={{ p: 0.5 }} />
                          <EngineGlyph engine={vm.storage_engine} size={16} />
                          <Box component='span' sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: vm.job_status === 'error' ? 'error.main' : vm.job_status === 'syncing' ? 'primary.main' : vm.job_status === 'synced' ? 'success.main' : 'text.disabled' }} />
                          <Box sx={{ minWidth: 0 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center' }}>
                              <Typography variant='body2' noWrap sx={{ fontWeight: selected ? 600 : 400 }}>
                                {vm.vm_name}
                              </Typography>
                              <Typography variant='caption' sx={{ color: 'text.disabled', ml: 0.5 }}>
                                ({vm.vm_id})
                              </Typography>
                            </Box>
                            {otherPlans && (
                              <Typography variant='caption' color='text.secondary' noWrap sx={{ display: 'block' }}>
                                {t('siteRecovery.createPlan.vmInOtherPlans', { plans: otherPlans.join(', ') })}
                              </Typography>
                            )}
                          </Box>
                          <Typography variant='caption' noWrap aria-label={t('siteRecovery.plans.jobColumn')} sx={{ ml: 'auto' }}>{vm.job_name}</Typography>
                        </Box>
                      )
                    })}
                  </Stack>
                </Box>
              )
            })}
          </Box>

          {allRows.length > 10 && <TablePagination component='div' count={allRows.length} page={page} rowsPerPage={10} rowsPerPageOptions={[10]} onPageChange={(_, value) => setPage(value)} />}

          </Stack>
          <Stack spacing={1.5}>
            <MoaviSection n={3} title={CP.s3} hint={CP.s3h} />
            <NetPanel icon='list-ordered' title={tr('선택 VM','Selected VMs')} action={CP.picked(ordered.length)}>
              {!ordered.length && <Box sx={{ p: 2, fontSize: 13 }}>{tr('VM을 선택하면 여기에 부팅 순서가 표시됩니다.', 'Select VMs to arrange their boot order.')}</Box>}
              {ordered.map(vm => (
                <Box key={`${vm.replication_job_id}:${vm.vm_id}`} sx={{
                  ...netRow, p: 1, borderBottom: '1px solid var(--mui-palette-divider)',
                  boxShadow: `inset 3px 0 0 ${CP_TIER[vm.tier]}`
                }}>
                    <Typography variant='body2' sx={{ flex: '1 1 130px', fontWeight: 500 }}>{vm.vm_name} · {vm.job_name}</Typography>
                    <Select
                      inputProps={{ 'aria-label': vm.vm_name + tr(' 등급',' tier') }}
                      value={vm.tier}
                      onChange={e => updateTier(vm, Number(e.target.value) as 1 | 2 | 3)}
                      size='small'
                      sx={{ minWidth: 80, height: 28 }}
                    >
                      <MenuItem value={1}>T1</MenuItem>
                      <MenuItem value={2}>T2</MenuItem>
                      <MenuItem value={3}>T3</MenuItem>
                    </Select>
                    <TextField type='number' size='small' sx={{ width: 76 }}
                      label={tr('순서','Order')} value={vm.boot_order || ''}
                      inputProps={{ min: 1, 'aria-label': vm.vm_name + tr(' 순서',' order') }}
                      onChange={event => {
                        const n = Number(event.target.value)
                        if (Number.isSafeInteger(n) && n >= 0) setVmAssignments(prev => prev.map(v => v === vm ? { ...v, boot_order: n } : v))
                      }}
                    />
                    <Button size='small' color='error' onClick={() => removeVM(vm)}>{tr('제외','Remove')}</Button>
                </Box>
              ))}
              {!!ordered.length && <Box sx={{ ...netRow, p: 1.5, fontSize: 13 }}>
                {ordered.map((vm,i) => <Box key={`${vm.replication_job_id}:${vm.vm_id}`}>
                  {i > 0 && ' → '}<Box component='b' sx={{ color: 'primary.main' }}>#{i+1}</Box> {vm.vm_name}
                </Box>)}
              </Box>}
            </NetPanel>
            <Typography variant='body2'>{tr('핵심(T1) → 중요(T2) → 표준(T3) 순으로 부팅합니다. 같은 등급에서는 번호가 작은 VM부터 시작합니다.', 'Critical (T1) → Important (T2) → Standard (T3). Lower numbers start first within each tier.')}</Typography>
            {!!conflicts.length && <Alert severity='warning'>{tr('다른 계획에도 포함된 VM','VMs in other plans')} · {conflicts.join(' / ')}</Alert>}
          </Stack>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5, borderTop: 1, borderColor: 'divider' }}>
        <Box sx={{ mr: 'auto', fontSize: 13 }}>{CP.picked(ordered.length)} {lockedPair && ` · ${connMap[lockedPair.source] || lockedPair.source} → ${connMap[lockedPair.target] || lockedPair.target}`}</Box>
        <Button onClick={handleClose}>{t('common.cancel')}</Button>
        <Button
          variant='contained'
          disableElevation
          startIcon={<i className={editing ? 'ri-save-3-line' : 'ri-add-line'} />}
          onClick={handleSubmit}
          disabled={!name || vmAssignments.length === 0 || ordered.some(vm => !vm.boot_order)}
        >
          {editing ? t('common.save') : t('siteRecovery.createPlan.create')}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
