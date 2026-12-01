'use client'

// MOAVI: 설정 > 하드웨어(BMC) > '디스크 수명 감시' — 노드 디스크의 SMART·남은 수명을 감시해 하드웨어 감시와 같은 흐름으로 알림 (한국어·영문)
//  켜기, 주의·위험 기준(남은 수명 %), 모델별 수명 규칙(Proxmox 가 수명을 모르는 SSD — 예: 도시바 SATA SSD 173번 현재값 × 0.5)
//  API: /api/v1/moavi/disks (GET 설정·상태, PUT 저장). HardwareTab 이 UPS 카드 아래에 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Card, CardContent, CircularProgress, FormControlLabel, IconButton, Switch, Table, TableBody, TableCell, TableHead, TableRow,
  TextField, Tooltip, Typography,
} from '@mui/material'

const API = '/api/v1/moavi/disks'
type Rule = { pattern: string; attr: number | string; scale: number | string; grow: string; note?: string }

const TEXT = {
  ko: {
    title: '디스크 수명 감시 (SMART)',
    intro: '연결된 Proxmox 노드의 디스크 SMART 를 15분마다 읽어(조회만) SMART 판정 실패, 임계값 도달, 재할당·정정 불가·대기 섹터, NVMe 경고, 남은 수명 기준 이하를 대시보드·상단 알림·메일로 알립니다. 결과는 하드웨어 상태 화면과 인벤토리 노드(요약·디스크 탭)에 표시됩니다.',
    enabled: '디스크 수명 감시 사용', warn: '주의 기준 (남은 수명 %)', crit: '위험 기준 (남은 수명 %)',
    rules: '모델별 수명 규칙', rulesHelp: 'Proxmox 가 수명을 계산하지 못하는 SSD(SATA)에 씁니다. 모델 이름이 맞으면 그 SMART 항목의 현재값(VALUE) × 배율을 남은 수명(%)으로 봅니다. 규칙으로 낸 값은 화면에 "추정"으로 표시됩니다 (제조사 공식 값이 아님). NVMe·Proxmox 가 아는 SSD 는 규칙 없이 표시됩니다.',
    colPattern: '모델 이름 (* 사용)', colAttr: 'SMART 항목', colScale: '배율', colGrow: '증가 감시 항목', colNote: '메모',
    growHelp: '처음 본 원시값보다 늘면 주의 (예: 도시바 169번 = 불량 블록 수)',
    add: '규칙 추가', reset: '기본 규칙으로', save: '저장', saved: '저장했습니다', refresh: '지금 다시 읽기', refreshed: (n: number) => `디스크 ${n}개를 다시 읽었습니다`, err: '오류',
    remove: '삭제',
  },
  en: {
    title: 'Disk life monitoring (SMART)',
    intro: 'Reads disk SMART data from the connected Proxmox nodes every 15 minutes (read-only) and alerts on the dashboard, top bar and by email for failed SMART health, attributes at threshold, reallocated, uncorrectable or pending sectors, NVMe warnings, and low remaining life. Results appear on the Hardware Health page and in the inventory node view (summary and Disks tab).',
    enabled: 'Enable disk life monitoring', warn: 'Warning at (life left %)', crit: 'Critical at (life left %)',
    rules: 'Life rules by model', rulesHelp: 'For SATA SSDs whose life Proxmox cannot calculate. When the model matches, the SMART attribute VALUE × scale is used as the remaining life (%). Values from rules are shown as "estimated" (not vendor values). NVMe drives and SSDs Proxmox knows are shown without a rule.',
    colPattern: 'Model (* wildcard)', colAttr: 'SMART ID', colScale: 'Scale', colGrow: 'Watch for increase', colNote: 'Note',
    growHelp: 'Warn when the raw value rises above the first value seen (e.g. Toshiba 169 = bad blocks)',
    add: 'Add rule', reset: 'Default rules', save: 'Save', saved: 'Saved', refresh: 'Re-read now', refreshed: (n: number) => `Re-read ${n} disk(s)`, err: 'Error',
    remove: 'Remove',
  },
}

const toForm = (rules: any[]): Rule[] => (rules || []).map(r => ({ pattern: r.pattern, attr: r.attr, scale: r.scale, grow: (r.grow || []).join(', '), note: r.note || '' }))

export default function MoaviDiskCard() {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [form, setForm] = useState<{ enabled: boolean; warnPct: number | string; critPct: number | string; rules: Rule[] } | null>(null)
  const [defaults, setDefaults] = useState<any[]>([])
  const [busy, setBusy] = useState<'' | 'save' | 'refresh'>('')
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok || j.error) throw new Error(j.error || `${L.err} (${res.status})`)
      if (!j.config) return
      setDefaults(j.defaultRules || [])
      setForm({ enabled: j.config.enabled, warnPct: j.config.warnPct, critPct: j.config.critPct, rules: toForm(j.config.rules) })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message })
    }
  }, [L.err])

  useEffect(() => { load() }, [load])

  if (!form) return msg ? <Alert severity='error'>{msg.text}</Alert> : null

  const setRule = (i: number, k: keyof Rule, v: string) => setForm({ ...form, rules: form.rules.map((r, j) => (j === i ? { ...r, [k]: v } : r)) })

  const save = async () => {
    setBusy('save'); setMsg(null)
    try {
      const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(form) })
      const j = await res.json()
      if (!res.ok || j.error) throw new Error(j.error || `${L.err} (${res.status})`)
      setForm({ enabled: j.config.enabled, warnPct: j.config.warnPct, critPct: j.config.critPct, rules: toForm(j.config.rules) })
      setMsg({ ok: true, text: L.saved })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message })
    } finally { setBusy('') }
  }

  const refresh = async () => {
    setBusy('refresh'); setMsg(null)
    try {
      const res = await fetch(`${API}?refresh=1`)
      const j = await res.json()
      if (!res.ok || j.error) throw new Error(j.error || `${L.err} (${res.status})`)
      setMsg({ ok: true, text: L.refreshed((j.nodes || []).reduce((s: number, n: any) => s + (n.disks?.length || 0), 0)) })
    } catch (e: any) {
      setMsg({ ok: false, text: e.message })
    } finally { setBusy('') }
  }

  return (
    <Card variant='outlined'>
      <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <Box>
          <Typography variant='h6' sx={{ display: 'flex', alignItems: 'center', gap: 1 }}><i className='ri-hard-drive-2-line' />{L.title}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
        </Box>
        <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center' }}>
          <FormControlLabel control={<Switch checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} />} label={L.enabled} />
          <TextField size='small' type='number' label={L.warn} value={form.warnPct} onChange={e => setForm({ ...form, warnPct: e.target.value })} sx={{ width: 190 }} inputProps={{ min: 0, max: 100 }} />
          <TextField size='small' type='number' label={L.crit} value={form.critPct} onChange={e => setForm({ ...form, critPct: e.target.value })} sx={{ width: 190 }} inputProps={{ min: 0, max: 100 }} />
        </Box>
        <Box>
          <Typography fontWeight={700}>{L.rules}</Typography>
          <Typography variant='caption' color='text.secondary' component='div' sx={{ mb: 1 }}>{L.rulesHelp}</Typography>
          <Box sx={{ overflowX: 'auto' }}>
            <Table size='small'>
              <TableHead>
                <TableRow>
                  <TableCell>{L.colPattern}</TableCell>
                  <TableCell>{L.colAttr}</TableCell>
                  <TableCell>{L.colScale}</TableCell>
                  <TableCell><Tooltip title={L.growHelp}><span style={{ textDecoration: 'underline dotted' }}>{L.colGrow}</span></Tooltip></TableCell>
                  <TableCell>{L.colNote}</TableCell>
                  <TableCell />
                </TableRow>
              </TableHead>
              <TableBody>
                {form.rules.map((r, i) => (
                  <TableRow key={i}>
                    <TableCell><TextField size='small' value={r.pattern} onChange={e => setRule(i, 'pattern', e.target.value)} placeholder='TOSHIBA*' sx={{ minWidth: 160 }} /></TableCell>
                    <TableCell><TextField size='small' type='number' value={r.attr} onChange={e => setRule(i, 'attr', e.target.value)} sx={{ width: 90 }} /></TableCell>
                    <TableCell><TextField size='small' type='number' value={r.scale} onChange={e => setRule(i, 'scale', e.target.value)} sx={{ width: 90 }} inputProps={{ step: 0.1 }} /></TableCell>
                    <TableCell><TextField size='small' value={r.grow} onChange={e => setRule(i, 'grow', e.target.value)} placeholder='169' sx={{ width: 110 }} /></TableCell>
                    <TableCell><TextField size='small' value={r.note || ''} onChange={e => setRule(i, 'note', e.target.value)} sx={{ minWidth: 180 }} /></TableCell>
                    <TableCell align='right'>
                      <Tooltip title={L.remove}><IconButton size='small' onClick={() => setForm({ ...form, rules: form.rules.filter((_, j) => j !== i) })}><i className='ri-close-line' /></IconButton></Tooltip>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </Box>
          <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
            <Button size='small' variant='outlined' startIcon={<i className='ri-add-line' />} onClick={() => setForm({ ...form, rules: [...form.rules, { pattern: '', attr: '', scale: 1, grow: '' }] })}>{L.add}</Button>
            <Button size='small' variant='text' onClick={() => setForm({ ...form, rules: toForm(defaults) })}>{L.reset}</Button>
          </Box>
        </Box>
        {msg && <Alert severity={msg.ok ? 'success' : 'error'}>{msg.text}</Alert>}
        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button variant='contained' onClick={save} disabled={!!busy} startIcon={busy === 'save' ? <CircularProgress size={14} /> : <i className='ri-save-line' />}>{L.save}</Button>
          <Button variant='outlined' onClick={refresh} disabled={!!busy || !form.enabled} startIcon={busy === 'refresh' ? <CircularProgress size={14} /> : <i className='ri-refresh-line' />}>{L.refresh}</Button>
        </Box>
      </CardContent>
    </Card>
  )
}
