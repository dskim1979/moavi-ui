'use client'

// MOAVI 정책 > 허용 흐름 (표) — 왼쪽 영역 목록
//  영역마다 색 · 이름 · VM 수 · 들어오기 / 나가기 상태(꺼짐 · 관찰 · 적용) · 구성원끼리 막기. 누르면 오른쪽에 그 영역과 그 영역의 허용 흐름
//  이미 읽은 정책 · 게스트 목록만 씀 (새 요청 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, InputBase, Typography, alpha } from '@mui/material'

import { zoneEgress, type MicrosegFlow, type MicrosegZone } from '@/lib/microseg/types'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

export const ALL_ZONES = '__all__'

const TEXT = {
  ko: {
    title: '영역', all: '모든 허용 흐름', vms: (n: number | null) => (n == null ? 'VM …' : `VM ${n}`), flows: (n: number) => `흐름 ${n}`,
    in: '들어오기', out: '나가기', isolate: '구성원끼리 막기', add: '새 영역',
    state: { disabled: '꺼짐', off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    hint: '영역을 누르면 그 영역의 VM · 상태 · 허용 흐름이 오른쪽에 나옵니다', search: '영역 · VM 이름 검색', noMatch: '맞는 영역이 없습니다',
  },
  en: {
    title: 'Zones', all: 'All allowed flows', vms: (n: number | null) => (n == null ? 'VMs …' : `${n} VMs`), flows: (n: number) => `${n} flows`,
    in: 'In', out: 'Out', isolate: 'Members isolated', add: 'New zone',
    state: { disabled: 'off', off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    hint: 'Click a zone to see its VMs, state and allowed flows on the right', search: 'Search zones and VMs', noMatch: 'No zone matches',
  },
}

/** 꺼짐 · 관찰 · 적용 색 */
function StateChip({ label, value, text }: { label: string; value: string; text: string }) {
  const color = value === 'enforce' ? 'success' : value === 'observe' ? 'warning' : 'default'
  return (
    <Box component='span' sx={theme => {
      const c = color === 'default' ? theme.palette.text.secondary : theme.palette[color].main
      return { display: 'inline-flex', gap: 0.5, alignItems: 'center', px: 0.75, py: 0.1, borderRadius: 1, fontSize: 11.5, fontWeight: 600, color: color === 'default' ? 'text.secondary' : theme.palette[color][theme.palette.mode === 'dark' ? 'light' : 'dark'], bgcolor: alpha(c, 0.12) }
    }}>{label} {text}</Box>
  )
}

export const flowTouches = (f: MicrosegFlow, zoneId: string) => f.src_zone_id === zoneId || f.dst_zone_id === zoneId

export default function MoaviZoneRail({ zones, flows, selected, membersOf, memberNames, onSelect, onAdd }: {
  zones: readonly MicrosegZone[]
  flows: readonly MicrosegFlow[]
  selected: string
  membersOf: (zone: MicrosegZone) => number | null
  /** 검색에 쓸 영역의 VM 이름 (없으면 영역 이름으로만) */
  memberNames?: (zone: MicrosegZone) => readonly string[]
  onSelect: (zoneId: string) => void
  onAdd?: () => void
}) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [q, setQ] = useState('')
  const needle = q.trim().toLowerCase()
  const shown = needle ? zones.filter(z => z.name.toLowerCase().includes(needle) || (memberNames?.(z) ?? []).some(n => n.toLowerCase().includes(needle))) : zones
  const item = (on: boolean) => ({
    width: '100%', display: 'block', textAlign: 'left', px: 1.5, py: 1.1, borderRadius: 2, border: 1,
    borderColor: on ? MOAVI_BLUE : 'divider', bgcolor: on ? alpha(MOAVI_BLUE, 0.07) : 'background.paper', '&:hover': { borderColor: MOAVI_BLUE },
  }) as const

  return (
    <Box data-testid='moavi-zone-rail' component='nav' aria-label={L.title} sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', mb: 0.25 }}>
        <Typography sx={{ fontWeight: 700, fontSize: 14, flex: 1 }}>{L.title} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 500 }}>{zones.length}</Box></Typography>
        {onAdd && <Button size='small' onClick={onAdd} startIcon={<i className='ri-add-line' />} sx={{ textTransform: 'none' }}>{L.add}</Button>}
      </Box>
      <Typography sx={{ fontSize: 11.5, color: 'text.secondary', mb: 0.5 }}>{L.hint}</Typography>
      {zones.length > 5 && <InputBase value={q} onChange={e => setQ(e.target.value)} placeholder={L.search} inputProps={{ 'aria-label': L.search }} startAdornment={<i className='ri-search-line' style={{ marginRight: 6, opacity: 0.6 }} />} sx={{ px: 1.25, py: 0.4, border: 1, borderColor: 'divider', borderRadius: 2, fontSize: 13, bgcolor: 'background.paper' }} />}
      <ButtonBase onClick={() => onSelect(ALL_ZONES)} aria-current={selected === ALL_ZONES ? 'true' : undefined} data-testid='moavi-zone-rail-all' sx={item(selected === ALL_ZONES)}>
        <Typography sx={{ fontSize: 13.5, fontWeight: 700 }}>{L.all}</Typography>
        <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.flows(flows.length)}</Typography>
      </ButtonBase>
      {needle && shown.length === 0 && <Typography sx={{ fontSize: 12.5, color: 'text.secondary', py: 1 }}>{L.noMatch}</Typography>}
      {shown.map(z => {
        const on = selected === z.id
        return (
          <ButtonBase key={z.id} onClick={() => onSelect(z.id)} aria-current={on ? 'true' : undefined} data-testid={`moavi-zone-rail-${z.id}`} sx={item(on)}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: z.color || MOAVI_BLUE, flexShrink: 0 }} />
              <Typography sx={{ fontSize: 13.5, fontWeight: 700, flex: 1, minWidth: 0 }} noWrap>{z.name}</Typography>
              <Typography sx={{ fontSize: 12, color: 'text.secondary', flexShrink: 0 }}>{L.vms(membersOf(z))} · {L.flows(flows.filter(f => flowTouches(f, z.id)).length)}</Typography>
            </Box>
            <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap', mt: 0.75 }}>
              <StateChip label={L.in} value={z.state} text={L.state[z.state] ?? z.state} />
              <StateChip label={L.out} value={zoneEgress(z)} text={L.state[zoneEgress(z)]} />
              {z.isolate_members && <StateChip label={L.isolate} value='enforce' text='' />}
            </Box>
          </ButtonBase>
        )
      })}
    </Box>
  )
}
