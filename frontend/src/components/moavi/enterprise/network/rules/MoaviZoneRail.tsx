'use client'

// MOAVI 정책 > 허용 흐름 (표) — 왼쪽 영역 목록
//  한 장짜리 목록: 머리(영역 목록 n · 새 영역 · 다시 읽기) · 검색 · 줄마다 색 · 이름 · 허용 n · 들어오기 / 나가기 상태 · VM n · ›, 아래 몇 개 중 몇 개 골랐는지
//  누르면 오른쪽에 그 영역 한 장
//  이미 읽은 정책 · 게스트 목록만 씀 (새 요청 없음)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, IconButton, InputBase, Typography, alpha, useTheme } from '@mui/material'

import { zoneEgress, type MicrosegFlow, type MicrosegZone } from '@/lib/microseg/types'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

export const ALL_ZONES = '__all__'

const TEXT = {
  ko: {
    title: '영역 목록', all: '모든 허용 흐름', vms: (n: number | null) => (n == null ? 'VM …' : `VM ${n}`), flows: (n: number) => `허용 ${n}`,
    allFlows: (n: number) => `허용 흐름 ${n}개 전체`, in: '들어오기', out: '나가기', isolate: '구성원끼리 막음', add: '새 영역', reload: '다시 읽기',
    state: { disabled: '꺼짐', off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    search: '영역 또는 VM 이름 검색', noMatch: '맞는 영역이 없습니다',
    foot: (n: number, all: boolean) => (all ? `전체 ${n}개 영역 · 모든 허용 흐름을 보는 중` : `전체 ${n}개 영역 중 1개 선택`),
  },
  en: {
    title: 'Zones', all: 'All allowed flows', vms: (n: number | null) => (n == null ? 'VMs …' : `${n} VMs`), flows: (n: number) => `${n} allowed`,
    allFlows: (n: number) => `all ${n} allowed flows`, in: 'In', out: 'Out', isolate: 'members isolated', add: 'New zone', reload: 'Reload',
    state: { disabled: 'off', off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    search: 'Search zones and VMs', noMatch: 'No zone matches',
    foot: (n: number, all: boolean) => (all ? `${n} zones · showing all allowed flows` : `1 of ${n} zones selected`),
  },
}

/** 꺼짐 · 관찰 · 적용 글자 색 */
function StateText({ value, text }: { value: string; text: string }) {
  const color = value === 'enforce' ? 'success' : value === 'observe' ? 'warning' : null
  return (
    <Box component='span' sx={theme => ({ fontWeight: 600, color: color ? theme.palette[color][theme.palette.mode === 'dark' ? 'light' : 'dark'] : 'text.secondary', ...(color ? {} : { bgcolor: 'action.hover', px: 0.5, borderRadius: 0.75 }) })}>{text}</Box>
  )
}

export const flowTouches = (f: MicrosegFlow, zoneId: string) => f.src_zone_id === zoneId || f.dst_zone_id === zoneId

export default function MoaviZoneRail({ zones, flows, selected, membersOf, memberNames, onSelect, onAdd, onReload }: {
  zones: readonly MicrosegZone[]
  flows: readonly MicrosegFlow[]
  selected: string
  membersOf: (zone: MicrosegZone) => number | null
  /** 검색에 쓸 영역의 VM 이름 (없으면 영역 이름으로만) */
  memberNames?: (zone: MicrosegZone) => readonly string[]
  onSelect: (zoneId: string) => void
  onAdd?: () => void
  onReload?: () => void
}) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const [q, setQ] = useState('')
  const dark = useTheme().palette.mode === 'dark'
  const needle = q.trim().toLowerCase()
  const shown = needle ? zones.filter(z => z.name.toLowerCase().includes(needle) || (memberNames?.(z) ?? []).some(n => n.toLowerCase().includes(needle))) : zones
  // 한 줄: 영역마다 제 색의 왼쪽 띠와 옅은 바탕으로 나눔, 고르면 더 진한 바탕
  const row = (on: boolean, c: string = MOAVI_BLUE) => ({
    width: '100%', display: 'flex', alignItems: 'center', gap: 1.25, textAlign: 'left', px: 1.75, py: 1.1,
    borderLeft: 4, borderColor: c, borderBottom: 1, borderBottomColor: dark ? 'divider' : '#E4E7EC',
    bgcolor: alpha(c, on ? (dark ? 0.3 : 0.2) : (dark ? 0.1 : 0.06)),
    boxShadow: on ? `inset 0 0 0 1px ${alpha(c, 0.55)}` : 'none',
    '&:hover': { bgcolor: alpha(c, on ? (dark ? 0.3 : 0.2) : (dark ? 0.16 : 0.12)) },
  }) as const
  const chevron = <i className='ri-arrow-right-s-line' style={{ fontSize: 18, opacity: 0.55 }} />
  // 업무 화면 패널: 진한 회색 테두리 · 연회색 머리 줄 (영역 한 장과 같은 규칙)
  const line = dark ? 'divider' : '#D0D5DD'
  const headBg = dark ? alpha('#fff', 0.04) : '#F7F8FA'

  return (
    <Box data-testid='moavi-zone-rail' component='nav' aria-label={L.title} sx={{ display: 'flex', flexDirection: 'column', border: 1, borderColor: line, borderRadius: 1, bgcolor: 'background.paper', overflow: 'hidden', minHeight: 0 }}>
      <Box data-testid='moavi-zone-rail-head' sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 1.5, minHeight: 42, py: '4px', flexWrap: 'wrap', flexShrink: 0, bgcolor: headBg, borderBottom: 1, borderColor: line }}>
        <Typography sx={{ fontWeight: 600, fontSize: 14, flex: 1 }}>{L.title} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400, ml: 0.5 }}>{zones.length}</Box></Typography>
        {onAdd && <Button size='small' variant='contained' disableElevation onClick={onAdd} startIcon={<i className='ri-add-line' />} sx={{ textTransform: 'none', minWidth: 0, height: 28, borderRadius: 1 }}>{L.add}</Button>}
        {onReload && <IconButton size='small' aria-label={L.reload} onClick={onReload}><i className='ri-refresh-line' /></IconButton>}
      </Box>
      <Box sx={{ px: 1.25, py: 1 }}>
        <InputBase fullWidth value={q} onChange={e => setQ(e.target.value)} placeholder={L.search} inputProps={{ 'aria-label': L.search }} startAdornment={<i className='ri-search-line' style={{ marginRight: 8, opacity: 0.6 }} />} sx={{ px: 1.25, py: 0.25, border: 1, borderColor: line, borderRadius: 1, fontSize: 13 }} />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', borderTop: 1, borderColor: 'divider' }}>
        <ButtonBase onClick={() => onSelect(ALL_ZONES)} aria-current={selected === ALL_ZONES ? 'true' : undefined} data-testid='moavi-zone-rail-all' sx={row(selected === ALL_ZONES, '#667085')}>
          <i className='ri-list-check-2' style={{ fontSize: 15, opacity: 0.7 }} />
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography sx={{ fontSize: 14, fontWeight: 600 }}>{L.all}</Typography>
            <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.allFlows(flows.length)}</Typography>
          </Box>
          {chevron}
        </ButtonBase>
        {needle && shown.length === 0 && <Typography sx={{ fontSize: 12.5, color: 'text.secondary', px: 1.75, py: 1.5 }}>{L.noMatch}</Typography>}
        {shown.map(z => {
          const on = selected === z.id
          const out = zoneEgress(z)
          return (
            <ButtonBase key={z.id} onClick={() => onSelect(z.id)} aria-current={on ? 'true' : undefined} data-testid={`moavi-zone-rail-${z.id}`} sx={row(on, z.color || MOAVI_BLUE)}>
              <Box sx={{ width: 10, height: 10, borderRadius: '50%', bgcolor: z.color || MOAVI_BLUE, flexShrink: 0 }} />
              <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography sx={{ fontSize: 14, fontWeight: 600 }} title={z.name} noWrap>{z.name}</Typography>
                <Typography component='div' sx={{ fontSize: 12, color: 'text.secondary', display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                  <span>{L.flows(flows.filter(f => flowTouches(f, z.id)).length)}</span>
                  <span>·</span><span>{L.in}</span><StateText value={z.state} text={L.state[z.state] ?? z.state} />
                  <span>·</span><span>{L.out}</span><StateText value={out} text={L.state[out]} />
                  {z.isolate_members && <><span>·</span><span>{L.isolate}</span></>}
                </Typography>
              </Box>
              <Typography sx={{ fontSize: 12.5, color: 'text.secondary', flexShrink: 0, fontWeight: 600 }}>{L.vms(membersOf(z))}</Typography>
              {chevron}
            </ButtonBase>
          )
        })}
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.9, borderTop: 1, borderColor: line, bgcolor: headBg, fontSize: 12, color: 'text.secondary' }}>
        <i className='ri-information-line' style={{ color: MOAVI_BLUE }} />{L.foot(zones.length, selected === ALL_ZONES)}
      </Box>
    </Box>
  )
}
