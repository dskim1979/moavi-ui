'use client'

// MOAVI: 노드 이름 옆 하드웨어(BMC) 이상 표시 (인벤토리 트리·대시보드 노드 위젯) — 이상이 있을 때만 작은 아이콘 (주의 주황·위험 빨강)
//  마우스를 올리면 무엇이 이상인지(원인 포함) 목록. 데이터는 상단 알림과 같은 /api/v1/moavi/hardware/alerts
//  (useMoaviBmcAlerts — SWR 이 같은 주소를 한 번만 읽어 모든 노드가 공유, 1분마다 갱신, 권한·음소거 적용)
//  InventoryTree 가 rebrand-moavi.py 패치로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useLocale } from 'next-intl'
import { Box, Tooltip } from '@mui/material'

import { HwAlertTip, useNodeHwAlerts } from './MoaviHwDot'

/** @param {{ node?: string, connId?: string, size?: number }} props — node·connId 모두 선택 (TS 가 .jsx 의 구조 분해를 필수 속성으로 읽지 않게) */
export default function MoaviHwBadge({ connId, node, size = 14 }) {
  const en = useLocale() === 'en'
  // 연결 ID 를 모르는 화면(가동 시간 위젯 등)은 노드 이름만으로, node 없이 connId 만이면 클러스터 전체
  const mine = useNodeHwAlerts(node, connId)
  if (!mine.length) return null
  const crit = mine.some(a => a.severity === 'crit')

  return (
    <Tooltip placement='right' title={<HwAlertTip alerts={mine} en={en} showNode={!node} />}>
      <Box component='span' aria-label={en ? 'Hardware alert' : '하드웨어 이상'}
        sx={{ display: 'inline-flex', alignItems: 'center', ml: 0.25, cursor: 'help', flexShrink: 0 }}>
        <i className={crit ? 'ri-error-warning-fill' : 'ri-alert-fill'} style={{ fontSize: size, color: crit ? 'var(--mui-palette-error-main)' : 'var(--mui-palette-warning-main)' }} />
      </Box>
    </Tooltip>
  )
}
