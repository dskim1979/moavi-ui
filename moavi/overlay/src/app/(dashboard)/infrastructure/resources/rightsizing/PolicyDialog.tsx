'use client'

// MOAVI 줄일 수 있는 VM — 판단 정책 편집 창
//  미리 만든 정책(보수적·표준·적극적)을 고르거나 값을 고침 → 저장 전에 조정 대상·회수량이 어떻게 바뀌는지 미리 보기
//  저장은 설정 관리 권한(admin.settings), 감사 기록은 엔진이 남김
//
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/infrastructure/resources/rightsizing/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useRef, useState } from 'react'

import {
  Alert, Autocomplete, Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, InputAdornment,
  Stack, TextField, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material'

import {
  presetName, presetOf, RS_DAYS, RS_PRESETS, statName, summarize,
  type RsPolicy, type RsPreset, type RsResult, type RsStat, type RsVm,
} from '@/lib/moavi/rightsizing/model'

const PRESETS: RsPreset[] = ['conservative', 'standard', 'aggressive']

function Num({ label, unit, value, min, max, onChange }: { label: string; unit: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <TextField size="small" type="number" label={label} value={value} fullWidth
      inputProps={{ min, max, style: { textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }}
      InputProps={{ endAdornment: <InputAdornment position="end">{unit}</InputAdornment> }}
      onChange={e => {
        const n = Math.round(Number(e.target.value))
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)))
      }} />
  )
}

export default function PolicyDialog({ open, en, policy, vms, connectionId, onClose, onSaved }: {
  open: boolean
  en: boolean
  policy: RsPolicy
  /** 제외할 VM 고르기 목록 */
  vms: RsVm[]
  connectionId?: string
  onClose: () => void
  onSaved: (p: RsPolicy) => void
}) {
  const [draft, setDraft] = useState<RsPolicy>(policy)
  const [preview, setPreview] = useState<RsResult | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const seq = useRef(0)

  useEffect(() => {
    if (open) {
      setDraft(policy)
      setError('')
    }
  }, [open, policy])

  // 값을 바꾸면 잠시 뒤 미리 보기 (저장하지 않음)
  useEffect(() => {
    if (!open) return
    const n = ++seq.current
    const timer = setTimeout(async () => {
      try {
        const q = connectionId ? `?connectionId=${encodeURIComponent(connectionId)}` : ''
        const res = await fetch(`/api/v1/moavi/rightsizing${q}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ policy: draft }) })
        const j = await res.json()
        if (n === seq.current && res.ok) setPreview(j)
      } catch { /* 미리 보기 실패는 저장을 막지 않음 */ }
    }, 350)
    return () => clearTimeout(timer)
  }, [open, draft, connectionId])

  const set = (patch: Partial<RsPolicy>) => setDraft(d => {
    const next = { ...d, ...patch }
    if (next.minDays > next.days) next.minDays = next.days
    return { ...next, preset: presetOf(next) }
  })
  const pick = (p: RsPreset) => setDraft(d => ({ ...d, ...RS_PRESETS[p], preset: p }))

  const before = useMemo(() => summarize(vms), [vms])
  const after = preview ? summarize(preview.results) : null
  const tagOptions = useMemo(() => [...new Set(vms.flatMap(v => v.tags || []))].sort(), [vms])
  const vmOptions = useMemo(() => vms.map(v => ({ key: `${v.connId}:${v.vmid}`, label: `${v.name} (${v.vmid}) · ${v.node}${v.connName ? ` · ${v.connName}` : ''}` })), [vms])
  const vmLabel = (key: string) => vmOptions.find(o => o.key === key)?.label || key

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      const res = await fetch('/api/v1/moavi/rightsizing', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(draft) })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j?.error || `HTTP ${res.status}`)
      onSaved(j)
    } catch (e: any) {
      setError(String(e?.message || e))
    } finally {
      setSaving(false)
    }
  }

  const lbl = (ko: string, eng: string) => (en ? eng : ko)
  const head = (text: string, sub?: string) => (
    <Typography sx={{ fontWeight: 700, fontSize: 13, mb: 0.75 }}>{text}{sub && <Box component="span" sx={{ fontWeight: 400, color: 'text.secondary' }}> · {sub}</Box>}</Typography>
  )

  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', fontWeight: 800 }}>
        {lbl('판단 정책 편집', 'Edit the sizing policy')}
        <Box sx={{ flex: 1 }} />
        <IconButton aria-label={lbl('닫기', 'Close')} onClick={onClose}><i className="ri-close-line" /></IconButton>
      </DialogTitle>
      <DialogContent dividers>
        <Stack direction="row" gap={1.5} sx={{ mb: 2 }}>
          {PRESETS.map(p => {
            const v = RS_PRESETS[p]
            const on = draft.preset === p
            return (
              <Box key={p} role="button" tabIndex={0} aria-pressed={on} onClick={() => pick(p)} onKeyDown={e => e.key === 'Enter' && pick(p)}
                sx={{ flex: 1, p: 1.5, border: 1.5, borderRadius: 1.5, cursor: 'pointer', borderColor: on ? 'primary.main' : 'divider', bgcolor: on ? 'action.selected' : 'transparent' }}>
                <Stack direction="row" alignItems="center"><Typography sx={{ fontWeight: 800 }}>{presetName(p, en)}</Typography><Box sx={{ flex: 1 }} />
                  {on && <i className="ri-checkbox-circle-fill" style={{ color: 'var(--mui-palette-primary-main)' }} />}</Stack>
                <Typography variant="caption" color="text.secondary">
                  {`${v.days}${lbl('일', 'd')} · ${v.stat === 'p95' ? 'p95' : statName(v.stat, en)} · ${lbl('여유', 'headroom')} ${v.cpuHeadroom}% / ${v.memHeadroom}%`}
                </Typography>
              </Box>
            )
          })}
        </Stack>
        {draft.preset === 'custom' && <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: -1, mb: 1.5 }}>{lbl('값을 고쳐 사용자 지정 정책입니다.', 'Edited values: a custom policy.')}</Typography>}

        <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2.5 }}>
          <Box>
            {head(lbl('판단 기간', 'Period'))}
            <ToggleButtonGroup size="small" exclusive fullWidth value={draft.days} onChange={(_e, v) => v && set({ days: v })}>
              {RS_DAYS.map(d => <ToggleButton key={d} value={d}>{`${d}${lbl('일', ' days')}`}</ToggleButton>)}
            </ToggleButtonGroup>
          </Box>
          <Box>
            {head(lbl('판단 값', 'Measure'))}
            <ToggleButtonGroup size="small" exclusive fullWidth value={draft.stat} onChange={(_e, v: RsStat | null) => v && set({ stat: v })}>
              <ToggleButton value="avg">{lbl('평균', 'Average')}</ToggleButton>
              <ToggleButton value="p95" title={lbl('기간 중 상위 5% 부하', 'The load exceeded only 5% of the time')}>p95</ToggleButton>
              <ToggleButton value="max">{lbl('최대', 'Peak')}</ToggleButton>
            </ToggleButtonGroup>
          </Box>
          <Box>
            {head(lbl('여유율', 'Headroom'), lbl('권장 = 판단 값 + 여유', 'advised = measure + headroom'))}
            <Stack direction="row" gap={1}>
              <Num label="CPU" unit="%" value={draft.cpuHeadroom} min={0} max={200} onChange={n => set({ cpuHeadroom: n })} />
              <Num label={lbl('메모리', 'Memory')} unit="%" value={draft.memHeadroom} min={0} max={200} onChange={n => set({ memHeadroom: n })} />
            </Stack>
          </Box>
          <Box>
            {head(lbl('최소 절감량', 'Minimum saving'), lbl('하나 이상 넘으면 조정 대상', 'either one lists the VM'))}
            <Stack direction="row" gap={1}>
              <Num label="vCPU" unit={lbl('개', '')} value={draft.minCpu} min={1} max={64} onChange={n => set({ minCpu: n })} />
              <Num label={lbl('메모리', 'Memory')} unit="GB" value={draft.minMemGiB} min={1} max={1024} onChange={n => set({ minMemGiB: n })} />
            </Stack>
          </Box>
          <Box>
            {head(lbl('최소 기록 일수', 'Minimum history'))}
            <Num label={lbl('기록', 'History')} unit={lbl('일', 'days')} value={draft.minDays} min={1} max={draft.days} onChange={n => set({ minDays: n })} />
          </Box>
          <Typography variant="caption" color="text.secondary" sx={{ alignSelf: 'end', pb: 1 }}>
            {lbl('기록이 이보다 짧은 VM 은 판단을 보류합니다. 판단 기간보다 길 수 없습니다.', 'VMs with less history are put on hold. It cannot exceed the period.')}
          </Typography>
        </Box>

        <Box sx={{ mt: 2.5, pt: 2, borderTop: 1, borderColor: 'divider' }}>
          {head(lbl('제외 조건', 'Exclusions'), lbl('태그 또는 VM 이 맞으면 제외', 'a matching tag or VM is left out'))}
          <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 }}>
            <Autocomplete multiple freeSolo size="small" options={tagOptions} value={draft.excludeTags}
              onChange={(_e, v) => set({ excludeTags: v.map(String) })}
              renderInput={p => <TextField {...p} label={lbl('태그', 'Tags')} placeholder={lbl('예: db', 'e.g. db')} />} />
            <Autocomplete multiple size="small" options={vmOptions.map(o => o.key)} value={draft.excludeVms}
              getOptionLabel={vmLabel} onChange={(_e, v) => set({ excludeVms: v })}
              renderTags={(v, getProps) => v.map((k, i) => <Chip size="small" label={vmLabel(k)} {...getProps({ index: i })} key={k} />)}
              renderInput={p => <TextField {...p} label="VM" />} />
          </Box>
        </Box>

        <Box sx={{ mt: 2.5, p: 1.5, borderRadius: 1.5, bgcolor: 'action.hover' }} aria-live="polite">
          <Typography variant="caption" sx={{ fontWeight: 700 }}>{lbl('적용 미리 보기', 'Preview')} · {presetName(draft.preset, en)}</Typography>
          <Stack direction="row" gap={3} sx={{ mt: 0.5, flexWrap: 'wrap', fontVariantNumeric: 'tabular-nums' }}>
            <span>{lbl('조정 대상', 'To resize')} {before.adjust} → <b>{after ? after.adjust : '…'}{lbl('대', '')}</b></span>
            <span>{lbl('메모리', 'Memory')} {before.saveMemGiB} → <b>{after ? `${after.saveMemGiB} GB` : '…'}</b></span>
            <span>vCPU {before.saveCpu} → <b>{after ? `${after.saveCpu}${lbl('개', '')}` : '…'}</b></span>
            {after && <span style={{ color: 'var(--mui-palette-text-secondary)' }}>{lbl('판단 보류', 'On hold')} {after.hold} · {lbl('제외됨', 'Excluded')} {after.excluded}</span>}
          </Stack>
        </Box>
        {error && <Alert severity="error" sx={{ mt: 2 }}>{error}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3 }}>
        <Typography variant="caption" color="text.secondary" sx={{ mr: 'auto' }}>{lbl('저장하면 변경 내용이 감사 기록에 남습니다.', 'Saving is recorded in the audit log.')}</Typography>
        <Button onClick={onClose}>{lbl('취소', 'Cancel')}</Button>
        <Button variant="contained" onClick={save} disabled={saving}>{lbl('정책 저장', 'Save policy')}</Button>
      </DialogActions>
    </Dialog>
  )
}
