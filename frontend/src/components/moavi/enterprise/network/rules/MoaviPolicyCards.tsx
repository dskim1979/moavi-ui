'use client'

// MOAVI 영역과 규칙 — 영역 알약 → 고른 영역의 머리(지켜보기/막기) → 추천 규칙(막혔지만 자주 쓰는 통신) → 들어올 수 있는 것(규칙 카드) → 나가는 것
//  동작은 지금 화면과 같은 기능을 씀: 규칙 만들기·편집·삭제 창, 상태 바꾸기 확인 창, VM 넣기 창, 관찰 흐름 허용/무시
//  아래 노란 띠 = 아직 적용 안 한 변경 → "미리 보고 적용"(적용 계획 창)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/rules/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, ButtonBase, CircularProgress, IconButton, Tooltip, Typography, alpha, useTheme } from '@mui/material'

import type { DiffKind, PolicyDiff } from '@/lib/microseg/pendingChanges'
import type { MicrosegFlow, MicrosegPolicy, MicrosegSuggestion, MicrosegZone, ZoneState } from '@/lib/microseg/types'
import { useMicrosegSuggestions } from '@/lib/microseg/useMicrosegLists'
import { useResolveSuggestions } from '@/app/(dashboard)/automation/network/components/microseg/observationParts'

import { MOAVI_BLUE } from '../../MoaviEnterpriseModule'

const GREEN = '#1D9E75'
const AMBER = '#EF9F27'
const BLOCK = '#1565c0'

/** 포트 → 서비스 이름 · 아이콘 */
const SERVICES: Record<string, [string, string]> = {
  '22': ['SSH', 'ri-terminal-box-line'], '53': ['DNS', 'ri-signpost-line'], '80': ['HTTP', 'ri-global-line'], '443': ['HTTPS', 'ri-lock-line'],
  '3306': ['MySQL', 'ri-database-2-line'], '5432': ['PostgreSQL', 'ri-database-2-line'], '6379': ['Redis', 'ri-database-2-line'], '27017': ['MongoDB', 'ri-database-2-line'],
  '9100': ['node-exporter', 'ri-line-chart-line'], '9090': ['Prometheus', 'ri-line-chart-line'], '3000': ['Grafana', 'ri-dashboard-line'], '514': ['Syslog', 'ri-file-list-2-line'],
  '3389': ['RDP', 'ri-computer-line'], '445': ['SMB', 'ri-folder-shared-line'], '8080': ['HTTP-alt', 'ri-global-line'], '873': ['rsync', 'ri-refresh-line'], '8006': ['PVE API', 'ri-server-line'],
}
export function serviceOf(proto: string, dport: string): { name: string; icon: string; raw: string } {
  const p = (proto || 'any').toLowerCase()
  const raw = p === 'any' || !p ? 'any' : dport ? `${p}/${dport}` : p
  if (p === 'icmp' || p === 'icmpv6') return { name: 'ICMP (ping)', icon: 'ri-pulse-line', raw }
  if (raw === 'any') return { name: '모든 서비스', icon: 'ri-apps-line', raw }
  const first = dport.split(/[,:-]/)[0]
  const known = SERVICES[first]
  return known && !dport.includes(',') ? { name: known[0], icon: known[1], raw } : { name: raw, icon: 'ri-plug-line', raw }
}

const TEXT = {
  ko: {
    newZone: '새 영역', vms: (n: number | null) => (n === null ? 'VM ?' : `VM ${n}`), mode: '지키는 방식', observe: '지켜보기', enforce: '막기', disabled: '꺼짐',
    modeHint: { observe: '기록만 하고 막지 않음', enforce: '허용한 것만 통과', disabled: '아무것도 하지 않음' } as Record<ZoneState, string>,
    edit: '편집', addVm: 'VM 넣기',
    sugTitle: (n: number) => `추천 규칙 ${n}`, sugHint: '최근 막혔지만 자주 쓰이는 통신 — 허용할지 골라 주세요',
    sugText: (from: string, svc: string, hits: string, kind: string) => [from, ' 에서 ', svc, ` 로 들어오려다 `, `${hits}번 ${kind}`],
    blocked: '막힘', wouldBlock: '막힐 예정', allow: '허용 추가', no: '아니요', unknownSrc: (ip: string) => `모르는 주소 ${ip}`,
    inTitle: (z: string) => `${z} 로 들어올 수 있는 것`, inHint: (n: number) => `${n} · 나머지는 모두 막힘`, inHintObserve: (n: number) => `${n} · 지켜보기 중이라 아직 막지는 않음`,
    outTitle: (z: string) => `${z} 에서 나갈 수 있는 것`, add: '들어올 수 있는 것 추가', addOut: '나갈 수 있는 것 추가',
    noRules: '아직 허용한 것이 없습니다', diff: { added: '새로 추가 · 아직 적용 전', changed: '바뀜 · 아직 적용 전', removed: '지움 · 아직 적용 전' } as Record<DiffKind, string>,
    zone: '영역', cidr: '주소', anywhere: '어디서나', blocked24: (n: number) => `24시간 막힘 ${n}`,
    pending: (n: number | null) => (n === null ? '아직 적용하지 않은 변경이 있습니다' : `아직 적용하지 않은 변경 ${n}개`), apply: '미리 보고 적용',
    empty: '영역이 없습니다 — 서로 통신하는 VM 을 영역으로 묶는 것부터 시작하세요', editRule: '편집', deleteRule: '삭제', done: (n: number) => `${n}개 처리함`,
  },
  en: {
    newZone: 'New zone', vms: (n: number | null) => (n === null ? '? VMs' : `${n} VMs`), mode: 'Protection', observe: 'Watch', enforce: 'Block', disabled: 'Off',
    modeHint: { observe: 'log only, never block', enforce: 'only what is allowed gets through', disabled: 'does nothing' } as Record<ZoneState, string>,
    edit: 'Edit', addVm: 'Add VMs',
    sugTitle: (n: number) => `${n} suggested rules`, sugHint: 'Traffic blocked recently but used often — choose whether to allow it',
    sugText: (from: string, svc: string, hits: string, kind: string) => [from, ' tried ', svc, ' — ', `${kind} ${hits} times`],
    blocked: 'blocked', wouldBlock: 'would be blocked', allow: 'Add rule', no: 'No', unknownSrc: (ip: string) => `unknown address ${ip}`,
    inTitle: (z: string) => `What may reach ${z}`, inHint: (n: number) => `${n} · everything else is blocked`, inHintObserve: (n: number) => `${n} · watching, nothing blocked yet`,
    outTitle: (z: string) => `What ${z} may reach`, add: 'Allow something in', addOut: 'Allow something out',
    noRules: 'Nothing allowed yet', diff: { added: 'added · not applied', changed: 'changed · not applied', removed: 'removed · not applied' } as Record<DiffKind, string>,
    zone: 'zone', cidr: 'address', anywhere: 'anywhere', blocked24: (n: number) => `${n} blocked in 24 h`,
    pending: (n: number | null) => (n === null ? 'Changes not applied yet' : `${n} changes not applied yet`), apply: 'Review and apply',
    empty: 'No zone yet — start by grouping VMs that talk to each other', editRule: 'Edit', deleteRule: 'Delete', done: (n: number) => `${n} handled`,
  },
}

type Props = {
  connectionId: string
  policy: MicrosegPolicy
  reloadPolicy: () => Promise<unknown>
  diff: PolicyDiff | null
  pendingCount: number | null
  membersOf: (zone: MicrosegZone) => number | null
  blockedByZone?: ReadonlyMap<string, number> | null
  canWrite?: boolean
  onAddZone: () => void
  onEditZone: (zone: MicrosegZone) => void
  onSetState: (zone: MicrosegZone, state: ZoneState) => void
  onAssign: (zone: MicrosegZone) => void
  onAddFlow: (initial: { src_zone_id?: string; dst_zone_id?: string }) => void
  onEditFlow: (flow: MicrosegFlow) => void
  onDeleteFlow: (flow: MicrosegFlow) => void
  onOpenPlan: () => void
}

export default function MoaviPolicyCards(p: Props) {
  const theme = useTheme()
  const dark = theme.palette.mode === 'dark'
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const zones = p.policy.zones
  const [picked, setPicked] = useState<string | null>(null)
  const zone = zones.find(z => z.id === picked) ?? zones[0] ?? null
  const byId = useMemo(() => new Map(zones.map(z => [z.id, z])), [zones])
  const color = (z?: MicrosegZone | null) => z?.color || MOAVI_BLUE

  // 추천 규칙 — 이 영역으로 들어오려다 막혔거나 막힐 통신 (출발이 영역인 것만 허용 가능), 많은 순
  const sug = useMicrosegSuggestions(zone ? p.connectionId : null, { status: 'pending', zone: zone?.id, direction: 'in', limit: 50 })
  const { resolve, busy } = useResolveSuggestions(p.connectionId, p.policy.version, p.reloadPolicy, sug.reload)
  const [handled, setHandled] = useState(0)
  const suggestions = useMemo(() => (sug.data ?? []).filter((s: MicrosegSuggestion) => s.dst_zone_id === zone?.id).sort((a, b) => b.hits - a.hits).slice(0, 3), [sug.data, zone?.id])
  const act = async (s: MicrosegSuggestion, action: 'accept' | 'accept_cidr' | 'dismiss') => {
    const r = await resolve([s.id], action)
    if (r?.resolved) setHandled(n => n + 1)
  }

  if (!zones.length) {
    return (
      <Box sx={{ p: 4, textAlign: 'center', border: '1.5px dashed', borderColor: 'divider', borderRadius: 4 }}>
        <i className='ri-shield-line' style={{ fontSize: 36, color: MOAVI_BLUE }} />
        <Typography sx={{ mt: 1, color: 'text.secondary' }}>{L.empty}</Typography>
        <Button variant='contained' disableElevation onClick={p.onAddZone} sx={{ mt: 2, textTransform: 'none', borderRadius: 5 }} startIcon={<i className='ri-add-line' />}>{L.newZone}</Button>
      </Box>
    )
  }

  const incoming = p.policy.flows.filter(f => zone && f.dst_zone_id === zone.id)
  const outgoing = p.policy.flows.filter(f => zone && f.src_zone_id === zone.id && f.dst_zone_id !== zone.id)
  const members = zone ? p.membersOf(zone) : null
  const state = zone?.state ?? 'observe'
  const endpointOf = (zoneId: string, cidr: string) => {
    const z = zoneId ? byId.get(zoneId) : null
    if (z) return { label: z.name, sub: `${L.zone} · ${L.vms(p.membersOf(z))}`, color: color(z), icon: 'ri-shield-fill' }
    if (cidr && cidr !== '0.0.0.0/0' && cidr !== '::/0') return { label: cidr, sub: L.cidr, color: '#888780', icon: 'ri-router-line' }
    return { label: L.anywhere, sub: L.cidr, color: '#888780', icon: 'ri-global-line' }
  }

  // 그리는 함수 (렌더 중 컴포넌트를 만들지 않게)
  const ruleCard = (f: MicrosegFlow, dir: 'in' | 'out') => {
    const other = dir === 'in' ? endpointOf(f.src_zone_id, f.src_cidr) : endpointOf(f.dst_zone_id, f.dst_cidr)
    const svc = serviceOf(f.proto, f.dport)
    const kind = p.diff?.flows.get(f.id)
    const tone = kind ? AMBER : GREEN
    return (
      <Box key={f.id} data-testid={`moavi-rule-${f.id}`} sx={{
        display: 'grid', gridTemplateColumns: { xs: '1fr', md: 'auto minmax(120px, 1fr) auto minmax(0, 1fr) auto' }, gap: 1.5, alignItems: 'center',
        p: 1.5, borderRadius: 3.5, bgcolor: kind ? alpha(AMBER, 0.05) : 'background.paper', border: kind ? `1.5px dashed ${AMBER}` : '1px solid', borderColor: kind ? AMBER : 'divider',
        transition: 'box-shadow .15s', '&:hover': { boxShadow: `0 4px 14px ${alpha('#000', dark ? 0.35 : 0.06)}` },
      }}>
        <Box sx={{ width: 34, height: 34, borderRadius: 2.5, bgcolor: other.color, color: '#fff', display: 'grid', placeItems: 'center' }}><i className={other.icon} style={{ fontSize: 16 }} /></Box>
        <Box sx={{ minWidth: 0 }}><Typography noWrap sx={{ fontWeight: 700, fontSize: '0.88rem' }}>{other.label}</Typography><Typography sx={{ fontSize: '0.7rem', color: 'text.secondary' }}>{other.sub}</Typography></Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
          <Box sx={{ width: 26, borderTop: `2px ${kind ? 'dashed' : 'solid'} ${tone}` }} />
          <Tooltip title={svc.raw} arrow>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1.5, py: 0.6, borderRadius: 3, bgcolor: alpha(tone, 0.12), color: kind ? (dark ? '#FAC775' : 'var(--mui-palette-warning-main)') : (dark ? 'var(--mui-palette-success-main)' : 'var(--mui-palette-success-main)') }}>
              <i className={svc.icon} style={{ fontSize: 15 }} /><Typography sx={{ fontWeight: 700, fontSize: '0.76rem', color: 'inherit' }}>{svc.name}</Typography>
            </Box>
          </Tooltip>
          <Box sx={{ width: 22, borderTop: `2px ${kind ? 'dashed' : 'solid'} ${tone}` }} />
          <i className='ri-arrow-right-s-fill' style={{ color: tone, marginLeft: -10 }} />
        </Box>
        <Box sx={{ minWidth: 0 }}>
          {kind && <Box component='span' sx={{ display: 'inline-block', px: 1, py: 0.2, borderRadius: 5, fontSize: '0.7rem', fontWeight: 700, bgcolor: alpha(AMBER, 0.16), color: dark ? '#FAC775' : 'var(--mui-palette-warning-main)' }}>{L.diff[kind]}</Box>}
          {f.comment && <Typography noWrap sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{f.comment}</Typography>}
        </Box>
        <Box sx={{ display: 'flex' }}>
          <Tooltip title={L.editRule}><span><IconButton size='small' disabled={p.canWrite === false} onClick={() => p.onEditFlow(f)}><i className='ri-pencil-line' style={{ fontSize: 16 }} /></IconButton></span></Tooltip>
          <Tooltip title={L.deleteRule}><span><IconButton size='small' color='error' disabled={p.canWrite === false} onClick={() => p.onDeleteFlow(f)}><i className='ri-delete-bin-line' style={{ fontSize: 16 }} /></IconButton></span></Tooltip>
        </Box>
      </Box>
    )
  }

  return (
    <Box data-testid='moavi-policy-cards' sx={{ border: 1, borderColor: 'divider', borderRadius: 5, bgcolor: 'background.paper', overflow: 'hidden' }}>
      {/* 영역 알약 */}
      <Box sx={{ display: 'flex', gap: 1, px: 2, py: 1.5, borderBottom: 1, borderColor: 'divider', overflowX: 'auto' }} role='tablist'>
        {zones.map(z => {
          const on = z.id === zone?.id
          const changed = !!p.diff?.zones.get(z.id) || p.policy.flows.some(f => (f.dst_zone_id === z.id || f.src_zone_id === z.id) && p.diff?.flows.get(f.id))
          return (
            <ButtonBase key={z.id} role='tab' aria-selected={on} data-testid={`moavi-zone-pill-${z.id}`} onClick={() => setPicked(z.id)}
              sx={{ display: 'flex', alignItems: 'center', gap: 0.9, px: 1.5, py: 0.9, borderRadius: 3.5, flexShrink: 0, fontSize: '0.78rem', fontWeight: on ? 700 : 500, bgcolor: on ? color(z) : alpha(color(z), 0.1), color: on ? '#fff' : 'text.primary', transition: 'background-color .15s' }}>
              {!on && <Box sx={{ width: 9, height: 9, borderRadius: '50%', bgcolor: color(z) }} />}
              {z.name}
              <Box component='span' sx={{ color: 'text.secondary', fontSize: '0.72rem' }}>{p.membersOf(z) ?? ''}</Box>
              {z.state === 'observe' && <Box component='span' sx={{ px: 0.75, borderRadius: 2, fontSize: '0.64rem', fontWeight: 700, bgcolor: on ? 'rgba(255,255,255,.25)' : alpha(MOAVI_BLUE, 0.13), color: on ? '#fff' : MOAVI_BLUE }}>{L.observe}</Box>}
              {changed && <Box sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: AMBER }} />}
            </ButtonBase>
          )
        })}
        <ButtonBase onClick={p.onAddZone} disabled={p.canWrite === false} sx={{ px: 1.5, py: 0.9, borderRadius: 3.5, flexShrink: 0, border: '1.5px dashed', borderColor: 'divider', color: MOAVI_BLUE, fontSize: '0.78rem', fontWeight: 600 }}>+ {L.newZone}</ButtonBase>
      </Box>

      {zone && (
        <Box sx={{ p: { xs: 2, md: 2.75 } }}>
          {/* 영역 머리 */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
            <Box sx={{ width: 54, height: 54, borderRadius: 4, bgcolor: color(zone), color: '#fff', display: 'grid', placeItems: 'center', boxShadow: `0 6px 16px ${alpha(color(zone), 0.35)}` }}>
              <i className='ri-shield-fill' style={{ fontSize: 26 }} />
            </Box>
            <Box sx={{ flex: 1, minWidth: 180 }}>
              <Typography sx={{ fontSize: '1rem', fontWeight: 800 }}>{zone.name}</Typography>
              <Typography sx={{ fontSize: '0.74rem', color: 'text.secondary' }}>
                {L.vms(members)}{p.blockedByZone?.get(zone.id) ? ` · ${L.blocked24(p.blockedByZone.get(zone.id)!)}` : ''}{zone.label ? ` · ${zone.label}` : ''}
              </Typography>
            </Box>
            <Box sx={{ textAlign: 'right' }}>
              <Typography sx={{ fontSize: '0.7rem', color: 'text.secondary', mb: 0.5 }}>{L.mode}</Typography>
              <Box role='radiogroup' aria-label={L.mode} sx={{ display: 'inline-flex', p: 0.4, borderRadius: 5, bgcolor: 'action.hover' }}>
                {(['observe', 'enforce'] as ZoneState[]).map(s => {
                  const on = state === s
                  return (
                    <Tooltip key={s} title={L.modeHint[s]}>
                      <ButtonBase role='radio' aria-checked={on} aria-label={s === 'enforce' ? L.enforce : L.observe} disabled={p.canWrite === false} onClick={() => !on && p.onSetState(zone, s)}
                        sx={{ display: 'flex', alignItems: 'center', gap: 0.6, px: 1.5, py: 0.6, borderRadius: 5, fontSize: '0.76rem', fontWeight: on ? 700 : 500, bgcolor: on ? (s === 'enforce' ? GREEN : MOAVI_BLUE) : 'transparent', color: on ? '#fff' : 'text.secondary' }}>
                        <i className={s === 'enforce' ? 'ri-shield-check-line' : 'ri-eye-line'} />{s === 'enforce' ? L.enforce : L.observe}
                      </ButtonBase>
                    </Tooltip>
                  )
                })}
              </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button size='small' variant='outlined' disabled={p.canWrite === false} onClick={() => p.onAssign(zone)} sx={{ textTransform: 'none', borderRadius: 5 }} startIcon={<i className='ri-add-line' />}>{L.addVm}</Button>
              <Button size='small' variant='outlined' disabled={p.canWrite === false} onClick={() => p.onEditZone(zone)} sx={{ textTransform: 'none', borderRadius: 5 }}>{L.edit}</Button>
            </Box>
          </Box>

          {/* 추천 규칙 */}
          {suggestions.length > 0 && (
            <Box data-testid='moavi-suggested' sx={{ mt: 2.25, p: 1.75, borderRadius: 4, bgcolor: alpha(MOAVI_BLUE, dark ? 0.1 : 0.05), border: '1px solid', borderColor: alpha(MOAVI_BLUE, 0.22) }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <i className='ri-lightbulb-flash-line' style={{ fontSize: 18, color: MOAVI_BLUE }} />
                <Typography sx={{ fontWeight: 700, color: dark ? '#9FC0F0' : 'var(--mui-palette-primary-main)' }}>{L.sugTitle(suggestions.length)}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{L.sugHint}</Typography>
                {busy && <CircularProgress size={14} />}
                {handled > 0 && <Typography sx={{ ml: 'auto', fontSize: '0.74rem', color: GREEN, fontWeight: 600 }}>{L.done(handled)}</Typography>}
              </Box>
              {suggestions.map(s => {
                const src = s.src_zone_id ? byId.get(s.src_zone_id) : null
                const svc = serviceOf(s.proto, s.dport)
                const parts = L.sugText(src ? src.name : L.unknownSrc(s.src_ip), svc.name, s.hits.toLocaleString(), s.kind === 'blocked' ? L.blocked : L.wouldBlock)
                return (
                  <Box key={s.id} data-testid={`moavi-suggestion-${s.id}`} sx={{ display: 'flex', alignItems: 'center', gap: 1.25, mt: 1, p: 1.25, borderRadius: 3, bgcolor: 'background.paper', flexWrap: 'wrap' }}>
                    <Box sx={{ width: 28, height: 28, borderRadius: 2, bgcolor: src ? color(src) : '#888780', color: '#fff', display: 'grid', placeItems: 'center' }}><i className={src ? 'ri-shield-fill' : 'ri-question-line'} style={{ fontSize: 14 }} /></Box>
                    <Typography sx={{ fontSize: '0.78rem', flex: 1, minWidth: 200 }}>
                      <b>{parts[0]}</b>{parts[1]}<b>{parts[2]}</b>{parts[3]}<Box component='b' sx={{ color: s.kind === 'blocked' ? BLOCK : 'var(--mui-palette-error-main)' }}>{parts[4]}</Box>
                    </Typography>
                    <Button size='small' variant='contained' disableElevation disabled={busy || p.canWrite === false} onClick={() => void act(s, s.src_zone_id ? 'accept' : 'accept_cidr')} sx={{ textTransform: 'none', borderRadius: 5, bgcolor: MOAVI_BLUE }}>{L.allow}</Button>
                    <Button size='small' disabled={busy || p.canWrite === false} onClick={() => void act(s, 'dismiss')} sx={{ textTransform: 'none', borderRadius: 5, color: 'text.secondary' }}>{L.no}</Button>
                  </Box>
                )
              })}
            </Box>
          )}

          {/* 들어올 수 있는 것 */}
          <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, mt: 2.75, mb: 1 }}>
            <Typography sx={{ fontWeight: 700, fontSize: '0.875rem' }}>{L.inTitle(zone.name)}</Typography>
            <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary' }}>{state === 'enforce' ? L.inHint(incoming.length) : L.inHintObserve(incoming.length)}</Typography>
          </Box>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {incoming.map(f => ruleCard(f, 'in'))}
            {!incoming.length && <Typography sx={{ fontSize: '0.76rem', color: 'text.secondary', px: 0.5 }}>{L.noRules}</Typography>}
            <ButtonBase disabled={p.canWrite === false} onClick={() => p.onAddFlow({ dst_zone_id: zone.id })} data-testid='moavi-add-in'
              sx={{ justifyContent: 'center', gap: 1, p: 1.5, borderRadius: 3.5, border: '1.5px dashed', borderColor: alpha(MOAVI_BLUE, 0.45), color: MOAVI_BLUE, fontWeight: 600, fontSize: '0.8rem', '&:hover': { bgcolor: alpha(MOAVI_BLUE, 0.05) } }}>
              <i className='ri-add-line' />{L.add}
            </ButtonBase>
          </Box>

          {/* 나갈 수 있는 것 */}
          {outgoing.length > 0 && (
            <>
              <Typography sx={{ fontWeight: 700, fontSize: '0.875rem', mt: 2.75, mb: 1 }}>{L.outTitle(zone.name)}</Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                {outgoing.map(f => ruleCard(f, 'out'))}
              </Box>
            </>
          )}
          {outgoing.length === 0 && (
            <ButtonBase disabled={p.canWrite === false} onClick={() => p.onAddFlow({ src_zone_id: zone.id })} sx={{ mt: 1.5, fontSize: '0.76rem', color: 'text.secondary', '&:hover': { color: MOAVI_BLUE } }}>+ {L.addOut}</ButtonBase>
          )}
        </Box>
      )}

      {/* 아직 적용 안 한 변경 */}
      {p.policy.pending_changes && (
        <Box data-testid='moavi-pending-bar' sx={{ display: 'flex', alignItems: 'center', gap: 1.25, px: 2.75, py: 1.5, bgcolor: alpha(AMBER, dark ? 0.15 : 0.1), borderTop: 1, borderColor: alpha(AMBER, 0.35) }}>
          <i className='ri-sparkling-line' style={{ color: AMBER, fontSize: 18 }} />
          <Typography sx={{ fontWeight: 700, color: dark ? '#FAC775' : 'var(--mui-palette-warning-main)' }}>{L.pending(p.pendingCount)}</Typography>
          <Button variant='contained' disableElevation onClick={p.onOpenPlan} sx={{ ml: 'auto', textTransform: 'none', borderRadius: 5, bgcolor: MOAVI_BLUE, px: 2.5 }} startIcon={<i className='ri-upload-cloud-2-line' />}>{L.apply}</Button>
        </Box>
      )}
    </Box>
  )
}
