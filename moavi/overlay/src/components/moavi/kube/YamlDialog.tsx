'use client'

// MOAVI 쿠버네티스 — YAML 적용: 먼저 무엇이 바뀌는지 보고, 그다음 적용
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { Alert, Box, Button, Checkbox, Dialog, DialogActions, DialogContent, FormControlLabel, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'

import { DiffView, explain, Loading, Problem, runAction, State, useT } from './shared'

export default function YamlDialog({ clusterId, initial = '', ns = '', onClose }: { clusterId: string; initial?: string; ns?: string; onClose: (changed: boolean) => void }) {
  const t = useT()
  const [yaml, setYaml] = useState(initial)
  const [results, setResults] = useState<any[] | null>(null)
  const [applied, setApplied] = useState(false)
  const [force, setForce] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const send = async (dryRun: boolean) => {
    setBusy(true)
    setError(null)
    try {
      const r = await runAction(clusterId, 'apply', { yaml, ns: ns || null, dryRun, force })
      setResults(r.results)
      if (!dryRun) setApplied(true)
    } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const WORD: Record<string, [string, string, string]> = { created: ['ok', '새로 만듦', 'created'], changed: ['warn', '바뀜', 'changed'], unchanged: ['idle', '그대로', 'unchanged'], failed: ['bad', '실패', 'failed'] }
  const bad = results?.some(r => r.result === 'failed')
  const close = () => onClose(applied)

  return (
    <Dialog open onClose={busy ? undefined : close} maxWidth='lg' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : close}>{initial ? t('YAML 편집', 'Edit YAML') : t('YAML 적용', 'Apply YAML')}</AppDialogTitle>
      <DialogContent>
        <Loading on={busy} />
        <Problem error={error} />
        <TextField multiline fullWidth minRows={12} maxRows={22} label='YAML' value={yaml} disabled={applied} onChange={e => { setYaml(e.target.value); setResults(null) }} sx={{ mt: 2 }} slotProps={{ htmlInput: { spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } } }} />
        {results?.map(r => (
          <Box key={r.target} sx={{ mt: 3 }}>
            <Typography variant='body2'><State level={WORD[r.result][0]}><b>{r.target}</b> {t(WORD[r.result][1], WORD[r.result][2])}</State></Typography>
            {r.error && <Alert severity='error' sx={{ mt: 1 }}>{explain({ code: r.code, message: r.error }, t)}</Alert>}
            {r.warnings?.length > 0 && <Alert severity='warning' sx={{ mt: 1, wordBreak: 'break-word' }}>{t('쿠버네티스 경고', 'Kubernetes warning')}: {r.warnings.join(' · ')}</Alert>}
            {r.diff.length > 0 && <DiffView lines={r.diff} />}
          </Box>
        ))}
        {results?.some(r => r.conflict) && !initial && <FormControlLabel control={<Checkbox checked={force} onChange={e => { setForce(e.target.checked); setResults(null) }} />} label={t('다른 도구가 관리하는 값도 덮어쓰기', 'Overwrite values managed by another tool')} />}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>{applied ? t('닫기', 'Close') : t('취소', 'Cancel')}</Button>
        {!applied && (results && !bad ? <Button variant='contained' disabled={busy || results.every(r => r.result === 'unchanged')} onClick={() => send(false)}>{t('적용', 'Apply')}</Button> : <Button variant='contained' disabled={busy || !yaml.trim()} onClick={() => send(true)}>{t('바뀌는 것 보기', 'Preview changes')}</Button>)}
      </DialogActions>
    </Dialog>
  )
}
