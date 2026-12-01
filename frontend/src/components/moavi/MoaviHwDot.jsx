'use client'

// MOAVI: 노드 아이콘(NodeIcon) 오른쪽 위 하드웨어(BMC) 이상 표시 — 이상이 있을 때만 작은 느낌표 (주의 주황·위험 빨강)
//  NodeIcon 에 hwNode(노드 이름)·hwConn(연결 ID, 선택)을 넘기면 그림 → 노드 아이콘을 쓰는 화면 어디서나 같은 표시
//  (인벤토리 상세 머리·목록 보기·스토리지·네트워크 트리, 검색, 내 데이터센터, VM 목록 등 — rebrand-moavi.py 가 연결)
//  데이터·도움말은 MoaviHwBadge 와 같음 (/api/v1/moavi/hardware/alerts, 1분 갱신, 권한·음소거 적용)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo } from 'react'

import { useLocale } from 'next-intl'
import { Box, Tooltip, Typography } from '@mui/material'

import { useMoaviBmcAlerts } from '@/hooks/useMoaviBmcAlerts'

/** 이 노드의 하드웨어 이상 (연결 ID 를 모르면 노드 이름만으로). 노드 없이 연결 ID 만 주면 그 클러스터 노드 전체 */
/** @param {string} [node] @param {string} [connId] */
export function useNodeHwAlerts(node, connId) {
  const { data } = useMoaviBmcAlerts(!!(node || connId))
  return useMemo(
    () => (!node && !connId) ? [] : (Array.isArray(data?.data) ? data.data : []).filter(a => (!node || a.node === node) && (!connId || a.connId === connId)),
    [data, node, connId],
  )
}

/** @param {{ alerts: any[], en: boolean, showNode?: boolean }} props */
export function HwAlertTip({ alerts, en, showNode }) {
  const crit = alerts.some(a => a.severity === 'crit')
  const text = m => String(m || '').replace(/^\[BMC\]\s*[^:]*:\s*/, '')
  return (
    <Box>
      <Typography variant='caption' fontWeight={700} component='div'>
        {en ? `Hardware (BMC) — ${crit ? 'critical' : 'warning'}${showNode ? ` · ${new Set(alerts.map(a => a.node)).size} node(s)` : ''}` : `하드웨어(BMC) ${crit ? '위험' : '주의'}${showNode ? ` · 노드 ${new Set(alerts.map(a => a.node)).size}대` : ''}`}
      </Typography>
      {alerts.slice(0, 6).map(a => (
        <Typography key={a.id} variant='caption' component='div' sx={{ lineHeight: 1.4 }}>
          {a.severity === 'crit' ? '●' : '▲'} {showNode && a.node ? `${a.node} — ` : ''}{text(a.message)}
        </Typography>
      ))}
      {alerts.length > 6 && <Typography variant='caption' component='div'>{en ? `and ${alerts.length - 6} more` : `외 ${alerts.length - 6}건`}</Typography>}
    </Box>
  )
}

// node 없이 connId 만 주면 클러스터 아이콘용 — 그 클러스터 노드 중 하나라도 이상이면 표시, 도움말에 노드 이름
/** @param {{ node?: string, connId?: string, size?: number }} props — node·connId 모두 선택 (TS 가 .jsx 의 구조 분해를 필수 속성으로 읽지 않게) */
export default function MoaviHwDot({ node, connId, size = 16 }) {
  const en = useLocale() === 'en'
  const mine = useNodeHwAlerts(node, connId)
  if (!mine.length) return null
  const crit = mine.some(a => a.severity === 'crit')
  const d = Math.max(9, Math.round(size * 0.6))
  return (
    <Tooltip placement='right' title={<HwAlertTip alerts={mine} en={en} showNode={!node} />}>
      <Box component='span' aria-label={en ? 'Hardware alert' : '하드웨어 이상'} sx={{
        position: 'absolute', top: -Math.round(d / 3), right: -Math.round(d / 3), width: d, height: d, borderRadius: '50%',
        bgcolor: crit ? '#f44336' : '#ff9800', border: '1.5px solid', borderColor: 'background.paper',
        display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff',
        fontSize: Math.max(7, d - 3), fontWeight: 900, lineHeight: 1, cursor: 'help', zIndex: 1,
      }}>!</Box>
    </Tooltip>
  )
}
