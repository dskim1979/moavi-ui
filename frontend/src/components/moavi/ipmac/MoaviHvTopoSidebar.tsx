'use client'

// MOAVI 네트워크 구성 — 다른 하이퍼바이저 상자를 눌렀을 때 오른쪽 상세 창 (원래 상세 창과 같은 자리·모양)
//  상자에 담긴 값만 보여 주고 하이퍼바이저를 더 부르지 않음. 인벤토리에서 열기 (?selectType=ext · exthost · extvm)
//  rebrand-moavi.py 가 topology/page.tsx 에서 moaviHv* 상자일 때 원래 상세 창 대신 이것을 띄움
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ipmac/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { ReactNode } from 'react'

import { useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import { Box, Button, Divider, IconButton, Paper, Typography } from '@mui/material'

import { KIND_COLOR, KIND_LABEL, KIND_LOGO, type IpMacKind } from '@/lib/moavi/ipmac/kinds'
import type { HvConnNodeData, HvHostNodeData, HvNetNodeData, HvSummaryNodeData, HvVmNodeData } from '@/lib/moavi/ipmac/topoHv'

const L = {
  ko: {
    details: '상세 정보', open: '인벤토리에서 보기', ipmac: 'IP·MAC 관리에서 보기',
    kind: '하이퍼바이저', conn: '연결', hosts: '호스트', vms: 'VM', running: '실행 중', stopped: '중지됨', host: '호스트',
    cluster: '클러스터', status: '상태', ip: 'IP', network: '네트워크', os: '게스트 OS', cpu: 'CPU', mem: '메모리',
    reading: '읽는 중', error: '오류', maint: '점검 중',
    health: { ok: '정상', warning: '주의', critical: '위험', offline: '연결 안 됨', unknown: '모름' } as Record<string, string>,
    vm: { running: '실행 중', stopped: '중지됨', paused: '일시 중지', unknown: '모름' } as Record<string, string>,
    noIp: '확인 안 됨 (게스트 도구 없음)',
  },
  en: {
    details: 'Details', open: 'View in inventory', ipmac: 'View in IP & MAC',
    kind: 'Hypervisor', conn: 'Connection', hosts: 'Hosts', vms: 'VMs', running: 'Running', stopped: 'Stopped', host: 'Host',
    cluster: 'Cluster', status: 'Status', ip: 'IP', network: 'Network', os: 'Guest OS', cpu: 'CPU', mem: 'Memory',
    reading: 'Reading', error: 'Error', maint: 'maintenance',
    health: { ok: 'OK', warning: 'Warning', critical: 'Critical', offline: 'Not connected', unknown: 'Unknown' } as Record<string, string>,
    vm: { running: 'running', stopped: 'stopped', paused: 'paused', unknown: 'unknown' } as Record<string, string>,
    noIp: 'unknown (no guest tools)',
  },
}

const pct = (n: number | null) => (n == null ? '—' : `${n.toFixed(1)}%`)

function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <Box sx={{ display: 'flex', gap: 1, py: 0.5, borderBottom: '1px dashed', borderColor: 'divider' }}>
      <Typography variant='caption' color='text.secondary' sx={{ width: 90, flexShrink: 0 }}>{k}</Typography>
      <Typography variant='body2' component='div' sx={{ flex: 1, minWidth: 0, wordBreak: 'break-all' }}>{v}</Typography>
    </Box>
  )
}

const mono = (list: string[]) => list.length ? list.map(x => <Box key={x} sx={{ fontFamily: 'monospace', fontSize: '0.8rem' }}>{x}</Box>) : '—'

export default function MoaviHvTopoSidebar({ type, data, onClose }: { type: string; data: any; onClose: () => void }) {
  const en = useLocale() === 'en'
  const T = en ? L.en : L.ko
  const router = useRouter()
  const kind = data.kind as IpMacKind
  const sel = (t: string, id: string) => `/infrastructure/inventory?${new URLSearchParams({ selectType: t, selectId: id }).toString()}`

  let title = ''
  let rows: ReactNode = null
  let href: string | null = null
  let ipmacQ = ''

  if (type === 'moaviHvConn') {
    const d = data as HvConnNodeData
    title = d.label
    href = sel('ext', d.connId)
    rows = <>
      <Row k={T.status} v={d.reading ? T.reading : T.health[d.health]} />
      <Row k={T.hosts} v={d.hostCount} />
      <Row k={T.vms} v={`${d.vmCount} (${T.running} ${d.running})`} />
      {d.error && <Row k={T.error} v={<Typography variant='caption' color='error.main'>{d.error}</Typography>} />}
    </>
  } else if (type === 'moaviHvHost') {
    const d = data as HvHostNodeData
    title = d.label
    href = sel('exthost', `${d.connId}:${d.hostId}`)
    ipmacQ = d.ips[0] ?? d.label
    rows = <>
      <Row k={T.status} v={`${T.health[d.health]}${d.maintenance ? ` · ${T.maint}` : ''}`} />
      {d.cluster && <Row k={T.cluster} v={d.cluster} />}
      <Row k={T.ip} v={mono(d.ips)} />
      <Row k={T.cpu} v={pct(d.cpuPct)} />
      <Row k={T.mem} v={pct(d.memPct)} />
      <Row k={T.vms} v={d.vmCount} />
    </>
  } else if (type === 'moaviHvVm') {
    const d = data as HvVmNodeData
    title = d.label
    href = sel('extvm', `${d.connId}:${d.vmId}`)
    ipmacQ = d.ips[0] ?? d.label
    rows = <>
      <Row k={T.status} v={T.vm[d.status]} />
      <Row k={T.host} v={d.hostName || '—'} />
      <Row k={T.ip} v={d.ips.length ? mono(d.ips) : T.noIp} />
      <Row k={T.network} v={d.networks.length ? d.networks.join(', ') : '—'} />
      {d.guestOs && <Row k={T.os} v={d.guestOs} />}
      {d.status === 'running' && <><Row k={T.cpu} v={pct(d.cpuPct)} /><Row k={T.mem} v={pct(d.memPct)} /></>}
    </>
  } else if (type === 'moaviHvSummary') {
    const d = data as HvSummaryNodeData
    title = d.label
    href = d.hostId ? sel('exthost', `${d.connId}:${d.hostId}`) : sel('ext', d.connId)
    rows = <>
      <Row k={T.running} v={d.running} />
      <Row k={T.stopped} v={d.stopped} />
    </>
  } else if (type === 'moaviHvNet') {
    const d = data as HvNetNodeData
    title = d.label
    href = sel('ext', d.connId)
    ipmacQ = d.known ? d.label : ''
    rows = <>
      <Row k={T.vms} v={d.vms.length} />
      {d.vms.map(v => (
        <Row key={`${v.vmId}-${v.ip ?? ''}`} k={T.vm[v.status]} v={
          <Box component='span' onClick={() => router.push(sel('extvm', `${d.connId}:${v.vmId}`))} sx={{ cursor: 'pointer', color: 'primary.main' }}>
            {v.name}{v.ip ? <Box component='span' sx={{ fontFamily: 'monospace', fontSize: '0.75rem', color: 'text.secondary', ml: 1 }}>{v.ip}</Box> : null}
          </Box>
        } />
      ))}
    </>
  }

  return (
    <Paper elevation={4} sx={{ position: 'absolute', top: 0, right: 0, width: 320, height: '100%', display: 'flex', flexDirection: 'column', zIndex: 10, borderLeft: '1px solid', borderColor: 'divider' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', px: 2, py: 1.5, borderTop: `4px solid ${KIND_COLOR[kind]}` }}>
        <Typography variant='subtitle2' fontWeight={600} color='text.secondary'>{T.details}</Typography>
        <IconButton size='small' onClick={onClose}><i className='ri-close-line' style={{ fontSize: 18 }} /></IconButton>
      </Box>
      <Divider />
      <Box sx={{ flex: 1, overflow: 'auto', px: 2, py: 2 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <Box component='img' src={KIND_LOGO[kind]} alt={KIND_LABEL[kind]} sx={{ width: 24, height: 24, objectFit: 'contain' }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant='subtitle1' fontWeight={700} noWrap>{title}</Typography>
            <Typography variant='caption' color='text.secondary'>{KIND_LABEL[kind]}</Typography>
          </Box>
        </Box>
        {rows}
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, mt: 2 }}>
          {href && <Button size='small' variant='outlined' startIcon={<i className='ri-external-link-line' />} onClick={() => router.push(href!)}>{T.open}</Button>}
          {ipmacQ && (
            <Button size='small' variant='text' startIcon={<i className='ri-price-tag-3-line' />}
              onClick={() => router.push(`/infrastructure/topology?view=ipam&q=${encodeURIComponent(ipmacQ)}`)}>{T.ipmac}</Button>
          )}
        </Box>
      </Box>
    </Paper>
  )
}
