'use client'

// MOAVI: 'VM 상태 현황' 위젯에 표시할 VM 고르기 (한국어·영문)
//  전체 / 선택한 VM 만 / 선택한 VM 빼고 (새로 만든 VM 은 저절로 보임)
//  노드별 묶음 · 이름/VMID 검색 · 노드 단위 전체 선택 — 저장은 위젯 설정(onSave → 대시보드 레이아웃, 사용자·대시보드마다)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useMemo, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, InputAdornment, Radio, RadioGroup, TextField, Typography,
} from '@mui/material'

import { MOAVI_VM_COLORS, moaviNormalizeVmFilter, moaviStatusText, moaviViewState } from './moaviVmHealth'

const T = {
  ko: {
    title: '표시할 VM', all: '모든 VM 표시', only: '선택한 VM 만 표시', exclude: '선택한 VM 빼고 표시',
    excludeHint: '새로 만든 VM 은 저절로 표시됩니다.', onlyHint: '새로 만든 VM 은 여기서 골라야 표시됩니다.',
    search: '이름 또는 VMID 검색', selected: n => `${n}대 선택`, cancel: '취소', save: '저장', none: '맞는 VM 이 없습니다',
    alertNote: '이 위젯에서만 숨깁니다. 경보·메일을 끄려면 VM 창의 \'감시 끄기\'를 쓰세요.',
  },
  en: {
    title: 'VMs to show', all: 'Show all VMs', only: 'Show only selected VMs', exclude: 'Show all but selected VMs',
    excludeHint: 'New VMs appear automatically.', onlyHint: 'New VMs appear only once you select them here.',
    search: 'Search name or VMID', selected: n => `${n} selected`, cancel: 'Cancel', save: 'Save', none: 'No matching VM',
    alertNote: 'Hides VMs in this widget only. To stop alerts and mail, use "Turn off monitoring" in the VM window.',
  },
}

export default function MoaviVmPickDialog({ open, vms, value, onClose, onSave }) {
  const en = useLocale() === 'en'
  const L = T[en ? 'en' : 'ko']
  const [mode, setMode] = useState('all')
  const [keys, setKeys] = useState(() => new Set())
  const [q, setQ] = useState('')

  useEffect(() => {
    if (!open) return
    const f = moaviNormalizeVmFilter(value)
    setMode(f.mode)
    setKeys(new Set(f.keys))
    setQ('')
  }, [open, value])

  const groups = useMemo(() => {
    const term = q.trim().toLowerCase()
    const byNode = new Map()
    for (const [key, v] of Object.entries(vms || {})) {
      if (term && !String(v.name || '').toLowerCase().includes(term) && !String(v.vmid).includes(term)) continue
      const g = `${v.cluster || ''}|${v.node || '?'}`
      if (!byNode.has(g)) byNode.set(g, { node: v.node || '?', cluster: v.cluster, items: [] })
      byNode.get(g).items.push({ key, ...v })
    }
    for (const g of byNode.values()) g.items.sort((a, b) => (a.vmid || 0) - (b.vmid || 0))
    return [...byNode.values()].sort((a, b) => String(a.node).localeCompare(String(b.node)))
  }, [vms, q])

  const toggle = (list, on) => setKeys(prev => {
    const next = new Set(prev)
    for (const k of list) on ? next.add(k) : next.delete(k)
    return next
  })

  const picking = mode !== 'all'
  const known = new Set(Object.keys(vms || {}))
  const count = [...keys].filter(k => known.has(k)).length

  return (
    <Dialog open={open} onClose={onClose} maxWidth='sm' fullWidth>
      <DialogTitle sx={{ pb: 1 }}>{L.title}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
        <RadioGroup value={mode} onChange={e => setMode(e.target.value)}>
          <FormControlLabel value='all' control={<Radio size='small' />} label={L.all} />
          <FormControlLabel value='only' control={<Radio size='small' />} label={L.only} />
          <FormControlLabel value='exclude' control={<Radio size='small' />} label={L.exclude} />
        </RadioGroup>
        {picking && (
          <>
            <Typography sx={{ fontSize: '0.78rem', color: 'text.secondary' }}>{mode === 'exclude' ? L.excludeHint : L.onlyHint}</Typography>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <TextField size='small' fullWidth placeholder={L.search} value={q} onChange={e => setQ(e.target.value)}
                InputProps={{ startAdornment: <InputAdornment position='start'><i className='ri-search-line' /></InputAdornment> }} />
              <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, whiteSpace: 'nowrap' }}>{L.selected(count)}</Typography>
            </Box>
            <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, maxHeight: 360, overflowY: 'auto' }}>
              {!groups.length && <Typography sx={{ p: 1.5, fontSize: '0.8rem', color: 'text.secondary' }}>{L.none}</Typography>}
              {groups.map(g => {
                const ks = g.items.map(v => v.key)
                const on = ks.filter(k => keys.has(k)).length
                return (
                  <Box key={`${g.cluster}|${g.node}`} sx={{ borderTop: 1, borderColor: 'divider', '&:first-of-type': { borderTop: 0 } }}>
                    <FormControlLabel
                      sx={{ m: 0, px: 1, py: 0.25, width: '100%', bgcolor: 'action.hover' }}
                      control={<Checkbox size='small' checked={on === ks.length} indeterminate={on > 0 && on < ks.length} onChange={e => toggle(ks, e.target.checked)} />}
                      label={<Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>{g.node} <span style={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>· {g.cluster} · {on}/{ks.length}</span></Typography>}
                    />
                    <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, px: 1, pb: 0.5 }}>
                      {g.items.map(v => {
                        const s = moaviViewState(v)
                        return (
                          <FormControlLabel key={v.key} sx={{ m: 0, minWidth: 0 }}
                            control={<Checkbox size='small' checked={keys.has(v.key)} onChange={e => toggle([v.key], e.target.checked)} />}
                            label={
                              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, fontSize: '0.8rem' }}>
                                <Box title={moaviStatusText(s, en)} sx={{ width: 8, height: 8, borderRadius: '2px', flexShrink: 0, bgcolor: MOAVI_VM_COLORS[s] || MOAVI_VM_COLORS.stopped }} />
                                <Box component='span' sx={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{v.name}</Box>
                                <Box component='span' sx={{ color: 'text.secondary', flexShrink: 0 }}>({v.vmid})</Box>
                              </Box>
                            }
                          />
                        )
                      })}
                    </Box>
                  </Box>
                )
              })}
            </Box>
          </>
        )}
        <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>{L.alertNote}</Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose}>{L.cancel}</Button>
        <Button variant='contained' onClick={() => onSave(moaviNormalizeVmFilter({ mode, keys: [...keys] }))}>{L.save}</Button>
      </DialogActions>
    </Dialog>
  )
}
