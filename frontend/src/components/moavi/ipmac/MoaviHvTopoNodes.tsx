'use client'

// MOAVI 네트워크 구성 — 다른 하이퍼바이저 상자 (연결 · 호스트 · VM · VM 요약 · 네트워크)
//  모든 상자 왼쪽 위에 하이퍼바이저 로고, 테두리 윗줄은 하이퍼바이저 색 → Proxmox 와 한눈에 구분
//  rebrand-moavi.py 가 topology/components/TopologyCanvas.tsx 의 nodeTypes 에 MOAVI_HV_NODE_TYPES 를 더함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { memo } from 'react'

import { BaseEdge, Handle, Position, getStraightPath, useInternalNode, type EdgeProps, type NodeProps } from '@xyflow/react'
import { useLocale } from 'next-intl'
import { Box, LinearProgress, Tooltip, Typography } from '@mui/material'

import { kindOf, KIND_COLOR, KIND_LABEL, KIND_LOGO, type IpMacKind } from '@/lib/moavi/ipmac/kinds'
import type { HostBoxData, SectionData } from '@/lib/moavi/ipmac/compactTopo'
import MoaviHwBadge from '@/components/moavi/MoaviHwBadge'
import { moaviText } from '@/lib/moavi/theme/readableColor'
import type {
  HvConnNodeData, HvHealth, HvHostNodeData, HvNetNodeData, HvSummaryNodeData, HvVmNodeData, HvVmStatus,
} from '@/lib/moavi/ipmac/topoHv'

const HEALTH_COLOR: Record<HvHealth, string> = { ok: '#4caf50', warning: '#ff9800', critical: '#f44336', offline: '#9e9e9e', unknown: '#9e9e9e' }
const VM_COLOR: Record<HvVmStatus, string> = { running: '#4caf50', stopped: '#9e9e9e', paused: '#ff9800', unknown: '#9e9e9e' }

const VM_TEXT = {
  ko: { running: '실행 중', stopped: '중지됨', paused: '일시 중지', unknown: '상태 모름' },
  en: { running: 'running', stopped: 'stopped', paused: 'paused', unknown: 'unknown' },
}

function Logo({ kind, size }: { kind: IpMacKind; size: number }) {
  return (
    <Tooltip title={KIND_LABEL[kind]}>
      <Box component='img' src={KIND_LOGO[kind]} alt={KIND_LABEL[kind]} sx={{ width: size, height: size, flexShrink: 0, objectFit: 'contain' }} />
    </Tooltip>
  )
}

const box = (kind: IpMacKind, w: number, h: number, border: string, strong = false) => ({
  width: w,
  height: h,
  bgcolor: 'background.paper',
  border: strong ? '2px solid' : '1px solid',
  borderColor: border,
  borderTop: `4px solid ${KIND_COLOR[kind]}`,
  borderRadius: 2,
  px: 1.25,
  py: 0.75,
  display: 'flex',
  flexDirection: 'column' as const,
  justifyContent: 'space-between',
  boxShadow: '0 1px 6px rgba(0,0,0,0.1)',
  cursor: 'pointer',
  '&:hover': { boxShadow: '0 3px 12px rgba(0,0,0,0.18)' },
})

function Bar({ label, pct, color }: { label: string; pct: number | null; color: string }) {
  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.62rem' }}>{label}</Typography>
        <Typography variant='caption' sx={{ fontSize: '0.62rem', ml: 'auto' }}>{pct == null ? '—' : `${pct.toFixed(0)}%`}</Typography>
      </Box>
      <LinearProgress variant='determinate' value={Math.min(pct ?? 0, 100)}
        sx={{ height: 4, borderRadius: 2, bgcolor: 'action.hover', '& .MuiLinearProgress-bar': { bgcolor: color, borderRadius: 2 } }} />
    </Box>
  )
}

const Dot = ({ color }: { color: string }) => <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: color, flexShrink: 0 }} />

function ConnNode({ data }: NodeProps) {
  const d = data as unknown as HvConnNodeData
  const en = useLocale() === 'en'
  const color = HEALTH_COLOR[d.health]
  return (
    <Box sx={box(d.kind, d.width, d.height, color, true)}>
      <Handle type='target' position={Position.Top} style={{ background: '#666' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Logo kind={d.kind} size={20} />
        <Typography variant='body2' fontWeight={700} noWrap sx={{ flex: 1 }}>{d.label}</Typography>
        <Dot color={color} />
      </Box>
      <Typography variant='caption' color='text.secondary' noWrap>{KIND_LABEL[d.kind]}</Typography>
      <Typography variant='caption' color={d.error ? 'error.main' : 'text.secondary'} noWrap>
        {d.reading
          ? (en ? 'Reading…' : '읽는 중…')
          : d.error
            ? (en ? 'Could not read' : '읽지 못함')
            : en ? `${d.hostCount} hosts · ${d.vmCount} VMs (${d.running} running)` : `호스트 ${d.hostCount} · VM ${d.vmCount} (실행 ${d.running})`}
      </Typography>
      <Handle type='source' position={Position.Bottom} style={{ background: '#666' }} />
    </Box>
  )
}

function HostNode({ data }: NodeProps) {
  const d = data as unknown as HvHostNodeData
  const en = useLocale() === 'en'
  const color = HEALTH_COLOR[d.health]
  return (
    <Box sx={box(d.kind, d.width, d.height, color)}>
      <Handle type='target' position={Position.Top} style={{ background: '#666' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Logo kind={d.kind} size={15} />
        <Dot color={color} />
        <Typography variant='body2' fontWeight={600} noWrap sx={{ flex: 1, fontSize: '0.78rem' }}>{d.label}</Typography>
        <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.62rem' }}>{d.vmCount} VMs</Typography>
      </Box>
      <Typography variant='caption' color='text.secondary' noWrap sx={{ fontSize: '0.62rem' }}>
        {d.maintenance ? (en ? 'maintenance · ' : '점검 중 · ') : ''}{d.ips[0] ?? d.cluster ?? ''}
      </Typography>
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={{ flex: 1 }}><Bar label='CPU' pct={d.cpuPct} color={color} /></Box>
        <Box sx={{ flex: 1 }}><Bar label='RAM' pct={d.memPct} color='#9c27b0' /></Box>
      </Box>
      <Handle type='source' position={Position.Bottom} style={{ background: '#666' }} />
    </Box>
  )
}

function VmNode({ data }: NodeProps) {
  const d = data as unknown as HvVmNodeData
  const en = useLocale() === 'en'
  const color = VM_COLOR[d.status]
  return (
    <Box sx={{ ...box(d.kind, d.width, d.height, 'divider'), borderLeft: `3px solid ${color}`, borderTop: `3px solid ${KIND_COLOR[d.kind]}`, py: 0.5, px: 1, borderRadius: 1.5 }}>
      <Handle type='target' position={Position.Top} style={{ background: '#999' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <Logo kind={d.kind} size={12} />
        <Typography variant='caption' fontWeight={600} noWrap sx={{ flex: 1, fontSize: '0.7rem' }}>{d.label}</Typography>
      </Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Typography variant='caption' noWrap sx={{ fontSize: '0.6rem', color: moaviText(color), fontWeight: 500 }}>{VM_TEXT[en ? 'en' : 'ko'][d.status]}</Typography>
        <Typography variant='caption' color='text.secondary' noWrap sx={{ fontSize: '0.6rem', fontFamily: 'monospace' }}>{d.ips[0] ?? ''}</Typography>
      </Box>
    </Box>
  )
}

function SummaryNode({ data }: NodeProps) {
  const d = data as unknown as HvSummaryNodeData
  const en = useLocale() === 'en'
  return (
    <Box sx={{ ...box(d.kind, d.width, d.height, 'divider'), justifyContent: 'center', gap: 0.5 }}>
      <Handle type='target' position={Position.Top} style={{ background: '#999' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Logo kind={d.kind} size={14} />
        <Typography variant='body2' fontWeight={700} sx={{ fontSize: '0.78rem' }}>{d.label}</Typography>
      </Box>
      <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.65rem' }}>
        <Box component='span' sx={{ color: 'var(--mui-palette-success-main)' }}>{en ? 'running' : '실행'} {d.running}</Box> · {en ? 'stopped' : '중지'} {d.stopped}
      </Typography>
    </Box>
  )
}

function NetNode({ data }: NodeProps) {
  const d = data as unknown as HvNetNodeData
  return (
    <Box sx={{ ...box(d.kind, d.width, d.height, 'divider'), justifyContent: 'flex-start', gap: 0.5 }}>
      <Handle type='target' position={Position.Top} style={{ background: '#666' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 24 }}>
        <Logo kind={d.kind} size={15} />
        <i className='ri-git-branch-line' style={{ fontSize: 14, opacity: 0.7 }} />
        <Typography variant='body2' fontWeight={700} noWrap sx={{ flex: 1, fontSize: '0.78rem', fontStyle: d.known ? 'normal' : 'italic' }}>{d.label}</Typography>
        <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.62rem' }}>{d.vms.length}</Typography>
      </Box>
      {d.vms.map(v => (
        <Box key={`${v.vmId}-${v.ip ?? ''}`} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, height: 18 }}>
          <Dot color={VM_COLOR[v.status]} />
          <Typography variant='caption' noWrap sx={{ flex: 1, fontSize: '0.68rem' }}>{v.name}</Typography>
          <Typography variant='caption' color='text.secondary' noWrap sx={{ fontSize: '0.62rem', fontFamily: 'monospace' }}>{v.ip ?? ''}</Typography>
        </Box>
      ))}
    </Box>
  )
}


/** VM 줄을 누르면 그 VM 의 상세 창 — 페이지가 이 이벤트를 받아 상세 창을 엶 (상자 누름과 따로) */
export const MOAVI_TOPO_SELECT = 'moavi-topo-select'

const VM_STATUS_COLOR: Record<string, string> = { running: '#4caf50', stopped: '#9e9e9e', paused: '#ff9800' }

function HostBoxNode({ data }: NodeProps) {
  const d = data as unknown as HostBoxData
  const en = useLocale() === 'en'
  const color = HEALTH_COLOR[(d.health as HvHealth)] ?? '#9e9e9e'
  return (
    <Box sx={{ ...box(d.kind, d.width, d.height, color), justifyContent: 'flex-start', gap: 0.4 }}>
      <Handle type='target' position={Position.Top} style={{ background: '#666' }} />
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
        <Logo kind={d.kind} size={15} />
        <Dot color={color} />
        <Typography variant='body2' fontWeight={600} noWrap sx={{ flex: 1, fontSize: '0.78rem' }}>{d.label}</Typography>
        {d.kind === 'pve' && d.nodeName ? <MoaviHwBadge connId={d.connId} node={d.nodeName} size={14} /> : null}
        <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.62rem' }}>{d.vmCount} VMs</Typography>
      </Box>
      {d.sub ? <Typography variant='caption' color='text.secondary' noWrap sx={{ fontSize: '0.62rem', mt: -0.25 }}>{d.sub}</Typography> : null}
      <Box sx={{ display: 'flex', gap: 1 }}>
        <Box sx={{ flex: 1 }}><Bar label='CPU' pct={d.cpuPct} color={color} /></Box>
        <Box sx={{ flex: 1 }}><Bar label='RAM' pct={d.memPct} color='#9c27b0' /></Box>
      </Box>
      {d.vms.length > 0 && <Box sx={{ borderTop: '1px solid', borderColor: 'divider', mt: 0.25, pt: 0.25 }} />}
      {d.vms.map((v, i) => (
        <Box key={`${v.name}-${i}`}
          onClick={e => { e.stopPropagation(); window.dispatchEvent(new CustomEvent(MOAVI_TOPO_SELECT, { detail: v.sel })) }}
          sx={{ display: 'flex', alignItems: 'center', gap: 0.75, height: 17, borderRadius: 0.5, px: 0.25, '&:hover': { bgcolor: 'action.hover' } }}>
          <Dot color={VM_STATUS_COLOR[v.status] ?? '#9e9e9e'} />
          <Typography variant='caption' noWrap sx={{ flex: 1, fontSize: '0.68rem' }}>{v.name}</Typography>
          <Typography variant='caption' color='text.secondary' noWrap sx={{ fontSize: '0.6rem', fontFamily: 'monospace', maxWidth: 96 }}>{v.extra}</Typography>
        </Box>
      ))}
      {d.summary && (
        <Typography variant='caption' color='text.secondary' sx={{ fontSize: '0.65rem', borderTop: '1px solid', borderColor: 'divider', pt: 0.25 }}>
          VM {d.summary.total} · <Box component='span' sx={{ color: 'var(--mui-palette-success-main)' }}>{en ? 'running' : '실행'} {d.summary.running}</Box> · {en ? 'stopped' : '중지'} {d.summary.stopped}
        </Typography>
      )}
      <Handle type='source' position={Position.Bottom} style={{ background: '#666' }} />
    </Box>
  )
}

function SectionNode({ data }: NodeProps) {
  const d = data as unknown as SectionData
  const en = useLocale() === 'en'
  return (
    <Box sx={{ width: d.width, height: d.height, display: 'flex', alignItems: 'center', gap: 1, px: 1, borderLeft: `4px solid ${d.kind === 'pbs' ? '#26a269' : KIND_COLOR[d.kind]}` }}>
      {d.kind === 'pbs'
        ? <i className='ri-archive-line' style={{ fontSize: 20, color: 'var(--mui-palette-success-main)' }} />
        : <Box component='img' src={KIND_LOGO[d.kind]} alt={d.label} sx={{ width: 22, height: 22, objectFit: 'contain' }} />}
      <Typography variant='subtitle1' fontWeight={700}>{d.label}</Typography>
      <Typography variant='caption' color='text.secondary'>{en ? `${d.count}` : `${d.count}개`}</Typography>
    </Box>
  )
}

export const MOAVI_HV_NODE_TYPES = {
  moaviHostBox: memo(HostBoxNode),
  moaviSection: memo(SectionNode),
  moaviHvConn: memo(ConnNode),
  moaviHvHost: memo(HostNode),
  moaviHvVm: memo(VmNode),
  moaviHvSummary: memo(SummaryNode),
  moaviHvNet: memo(NetNode),
}

/** 하이퍼바이저 로고 — 원래 Proxmox 클러스터·호스트 상자와 연결 고르기 목록에도 씀 */
export function MoaviKindLogo({ kind, size = 16 }: { kind: string; size?: number }) {
  const k = kindOf(kind)
  return (
    <Box component='img' src={KIND_LOGO[k]} alt={KIND_LABEL[k]} title={KIND_LABEL[k]}
      sx={{ width: size, height: size, flexShrink: 0, objectFit: 'contain', mr: 0.75, verticalAlign: 'middle' }} />
  )
}

/** 상자 가장자리끼리 곧은 선 — MOAVI 를 가운데 두고 사방으로 놓아도 선이 상자를 가로지르지 않음 */
type Box4 = { x: number; y: number; w: number; h: number }
function centerOf(n: ReturnType<typeof useInternalNode>): Box4 | null {
  if (!n) return null
  const w = n.measured?.width ?? (n.data as any)?.width ?? 0
  const h = n.measured?.height ?? (n.data as any)?.height ?? 0
  return { x: n.internals.positionAbsolute.x + w / 2, y: n.internals.positionAbsolute.y + h / 2, w, h }
}
/** a 의 가운데에서 b 쪽으로 그은 선이 a 의 테두리와 만나는 점 */
export function borderPoint(a: Box4, b: { x: number; y: number }): { x: number; y: number } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  if (dx === 0 && dy === 0) return { x: a.x, y: a.y }
  const sx = dx === 0 ? Infinity : a.w / 2 / Math.abs(dx)
  const sy = dy === 0 ? Infinity : a.h / 2 / Math.abs(dy)
  const k = Math.min(sx, sy)
  return { x: a.x + dx * k, y: a.y + dy * k }
}
function FloatEdge({ id, source, target, style, markerEnd }: EdgeProps) {
  const s = centerOf(useInternalNode(source))
  const t = centerOf(useInternalNode(target))
  if (!s || !t) return null
  const p = borderPoint(s, t)
  const q = borderPoint(t, s)
  const [path] = getStraightPath({ sourceX: p.x, sourceY: p.y, targetX: q.x, targetY: q.y })
  return <BaseEdge id={id} path={path} style={style} markerEnd={markerEnd} />
}

export const MOAVI_EDGE_TYPES = { moaviFloat: FloatEdge }
