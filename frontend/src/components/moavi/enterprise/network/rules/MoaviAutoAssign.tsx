'use client'

// MOAVI 마이크로세그 자동 할당: 새 VM·컨테이너를 이름·태그·풀·서버로 알아보고 구역에 넣는 규칙
//  실제로 넣는 것은 엔진(1분마다). 여기서는 규칙을 고치고, 지금 해당하는 게스트를 미리 봄
//  여는 곳: 네트워크 보안 > 마이크로세그 > '자동 할당'
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale, useTimeZone } from 'next-intl'
import {
  Alert, Box, Button, Chip, Dialog, DialogActions, DialogContent, FormControlLabel, IconButton, LinearProgress, MenuItem, Switch, TextField, Typography,
} from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { microsegBaseUrl } from '@/lib/microseg/api'

const T = {
  ko: {
    open: '자동 할당', title: '새 VM을 구역에 자동으로 넣기', on: '자동 할당 사용', apply: '바로 적용',
    intro: '새로 만든 VM과 컨테이너가 규칙에 맞으면 1분 안에 그 구역의 구성원으로 넣습니다. 이미 구역이 있는 VM은 바꾸지 않고, 구역에서 뺀 VM은 다시 넣지 않습니다.',
    applyOff: '대기 중인 변경에만 넣습니다. 적용은 관리자가 합니다.', applyOn: '검토 중인 다른 정책 변경이 없을 때만 자동으로 적용합니다. 차단 중인 구역이면 들어가는 즉시 방화벽이 걸립니다.',
    order: '위에서부터 처음 맞는 규칙 하나만 씁니다. 한 규칙에 적은 조건은 모두 맞아야 합니다.', name: '이름 (* 사용)', tag: '태그', pool: '풀', node: '서버', zone: '구역', type: '종류', any: '모두', vm: 'VM', ct: '컨테이너',
    add: '규칙 추가', up: '위로', remove: '규칙 지우기', preview: '지금 해당하는 VM 보기', none: '지금 해당하는 VM이 없습니다.', found: (n: number) => `지금 저장하면 ${n}개가 들어갑니다`, more: (n: number) => `외 ${n}개`,
    save: '저장', close: '닫기', need: '규칙마다 구역과 조건(이름·태그·풀·서버) 하나 이상이 필요합니다.', noZone: '구역을 먼저 만들어야 합니다.', old: '이 기능을 쓰려면 MOAVI 엔진을 새 버전으로 올려야 합니다.',
    last: (at: string, n: number) => `마지막 자동 할당: ${at} · ${n}개`, error: '마지막 오류',
  },
  en: {
    open: 'Auto-assign', title: 'Put new VMs in a zone automatically', on: 'Auto-assign', apply: 'Apply at once',
    intro: 'A new VM or container that matches a rule joins that zone within a minute. VMs that already have a zone are left alone, and one you take out is not put back.',
    applyOff: 'Only queued with the pending changes: an administrator applies them.', applyOn: 'Applied automatically only while no other policy change is waiting for review. In an enforcing zone the firewall takes effect at once.',
    order: 'The first matching rule from the top is used. Every condition of a rule must match.', name: 'Name (* allowed)', tag: 'Tag', pool: 'Pool', node: 'Node', zone: 'Zone', type: 'Kind', any: 'All', vm: 'VM', ct: 'Container',
    add: 'Add rule', up: 'Move up', remove: 'Delete rule', preview: 'Show matching VMs', none: 'No VM matches now.', found: (n: number) => `${n} would be added now`, more: (n: number) => `and ${n} more`,
    save: 'Save', close: 'Close', need: 'Each rule needs a zone and at least one condition (name, tag, pool or node).', noZone: 'Create a zone first.', old: 'This needs a newer MOAVI engine.',
    last: (at: string, n: number) => `Last auto-assign: ${at} · ${n}`, error: 'Last error',
  },
}

interface Rule { id?: string; zone_id: string; name?: string; tag?: string; pool?: string; node?: string; type?: '' | 'qemu' | 'lxc' }
interface Config { enabled: boolean; apply: boolean; rules: Rule[]; last_at?: string; last_count?: number; last_error?: string }
interface Props { connectionId: string; zones: { id: string; name: string; label?: string }[]; canWrite: boolean; onSaved?: () => void }

const CONDITIONS = ['name', 'tag', 'pool', 'node'] as const
const complete = (r: Rule) => !!r.zone_id && CONDITIONS.some(k => (r[k] ?? '').replace(/[\s*]/g, '') !== '')

export function AutoAssignDialog({ connectionId, zones, canWrite, onSaved, onClose }: Props & { onClose: () => void }) {
  const locale = useLocale()
  const timeZone = useTimeZone()
  const L = T[locale === 'en' ? 'en' : 'ko']
  const [config, setConfig] = useState<Config | null>(null)
  const [preview, setPreview] = useState<{ vmid: number; name: string }[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const call = async (path: string, init?: RequestInit) => {
    const res = await fetch(`${microsegBaseUrl(connectionId)}/${path}`, init && { ...init, headers: { 'Content-Type': 'application/json' } })
    const json = await res.json().catch(() => null)
    if (res.status === 404) throw new Error(L.old)
    if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`)

    return json
  }
  useEffect(() => {
    let live = true
    call('auto-assign').then(c => { if (live) setConfig(c) }).catch(e => { if (live) setError((e as Error).message) })

    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectionId])

  const act = async (work: () => Promise<void>) => {
    setBusy(true)
    setError('')
    try { await work() } catch (e) { setError((e as Error).message) } finally { setBusy(false) }
  }
  const setRules = (rules: Rule[]) => { setPreview(null); setConfig(c => c && ({ ...c, rules })) }
  const rules = config?.rules ?? []
  const valid = rules.every(complete)
  const locked = busy || !canWrite
  const showPreview = () => act(async () => setPreview((await call('auto-assign/preview', { method: 'POST', body: JSON.stringify({ rules }) })).guests))
  const save = () => act(async () => {
    await call('auto-assign', { method: 'PUT', body: JSON.stringify({ enabled: config!.enabled, apply: config!.apply, rules }) })
    onSaved?.()
    onClose()
  })

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='lg' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-magic-line' />}>{L.title}</AppDialogTitle>
      <DialogContent>
        {(busy || (!config && !error)) && <LinearProgress sx={{ mb: 1 }} />}
        {error && <Alert severity='error' sx={{ mb: 1.5 }}>{error}</Alert>}
        <Typography variant='body2' color='text.secondary' sx={{ mb: 1.5 }}>{L.intro}</Typography>
        {config && zones.length === 0 && <Alert severity='info'>{L.noZone}</Alert>}
        {config && zones.length > 0 && (
          <>
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'center', flexWrap: 'wrap' }}>
              <FormControlLabel control={<Switch checked={config.enabled} disabled={locked} onChange={e => setConfig({ ...config, enabled: e.target.checked })} />} label={L.on} />
              <FormControlLabel control={<Switch checked={config.apply} disabled={locked || !config.enabled} onChange={e => setConfig({ ...config, apply: e.target.checked })} />} label={L.apply} />
              <Typography variant='caption' color={config.apply ? 'warning.main' : 'text.secondary'} sx={{ flex: 1, minWidth: 260 }}>{config.apply ? L.applyOn : L.applyOff}</Typography>
            </Box>
            <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 1, mb: 1 }}>{L.order}</Typography>
            {rules.map((r, i) => {
              const set = (patch: Partial<Rule>) => setRules(rules.map((x, j) => (j === i ? { ...x, ...patch } : x)))

              return (
                <Box key={r.id ?? `new-${i}`} data-testid='auto-rule' sx={{ display: 'flex', gap: 1, alignItems: 'center', mb: 1, flexWrap: 'wrap' }}>
                  <Chip size='small' label={i + 1} />
                  {CONDITIONS.map(k => <TextField key={k} size='small' label={L[k]} value={r[k] ?? ''} disabled={locked} onChange={e => set({ [k]: e.target.value })} sx={{ flex: 1, minWidth: 110 }} />)}
                  <TextField select size='small' label={L.type} value={r.type ?? ''} disabled={locked} onChange={e => set({ type: e.target.value as Rule['type'] })} sx={{ width: 110 }}>
                    <MenuItem value=''>{L.any}</MenuItem><MenuItem value='qemu'>{L.vm}</MenuItem><MenuItem value='lxc'>{L.ct}</MenuItem>
                  </TextField>
                  <i className='ri-arrow-right-line' />
                  <TextField select size='small' label={L.zone} value={zones.some(z => z.id === r.zone_id) ? r.zone_id : ''} disabled={locked} onChange={e => set({ zone_id: e.target.value })} sx={{ flex: 1, minWidth: 140 }}>
                    {zones.map(z => <MenuItem key={z.id} value={z.id}>{z.label || z.name}</MenuItem>)}
                  </TextField>
                  <IconButton size='small' aria-label={L.up} disabled={locked || i === 0} onClick={() => setRules([...rules.slice(0, i - 1), r, rules[i - 1], ...rules.slice(i + 1)])}><i className='ri-arrow-up-line' /></IconButton>
                  <IconButton size='small' aria-label={L.remove} disabled={locked} onClick={() => setRules(rules.filter((_, j) => j !== i))}><i className='ri-delete-bin-line' /></IconButton>
                </Box>
              )
            })}
            <Box sx={{ display: 'flex', gap: 1, mb: 1 }}>
              <Button size='small' disabled={locked || rules.length >= 50} onClick={() => setRules([...rules, { zone_id: zones[0].id }])}>{L.add}</Button>
              <Button size='small' disabled={locked || !valid || rules.length === 0} onClick={showPreview}>{L.preview}</Button>
            </Box>
            {!valid && <Typography variant='caption' color='error'>{L.need}</Typography>}
            {preview && (
              <Alert severity='info' sx={{ mt: 1 }}>
                {preview.length === 0 ? L.none : `${L.found(preview.length)}: ${preview.slice(0, 20).map(g => `${g.name} (${g.vmid})`).join(', ')}${preview.length > 20 ? ` ${L.more(preview.length - 20)}` : ''}`}
              </Alert>
            )}
            {config.last_at && <Typography variant='caption' color='text.secondary' component='p' sx={{ mt: 1 }}>{L.last(new Date(config.last_at).toLocaleString(locale, { timeZone, hourCycle: 'h23' }), config.last_count ?? 0)}</Typography>}
            {config.last_error && <Alert severity='warning' sx={{ mt: 1 }}>{L.error}: {config.last_error}</Alert>}
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={busy}>{L.close}</Button>
        {canWrite && <Button variant='contained' onClick={save} disabled={busy || !config || !valid || zones.length === 0}>{L.save}</Button>}
      </DialogActions>
    </Dialog>
  )
}

export default function MoaviAutoAssign(props: Props) {
  const L = T[useLocale() === 'en' ? 'en' : 'ko']
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button size='small' variant='outlined' startIcon={<i className='ri-magic-line' />} onClick={() => setOpen(true)} sx={{ whiteSpace: 'nowrap', flexShrink: 0 }}>{L.open}</Button>
      {open && <AutoAssignDialog {...props} onClose={() => setOpen(false)} />}
    </>
  )
}
