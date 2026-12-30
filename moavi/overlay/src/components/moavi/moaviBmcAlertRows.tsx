'use client'

// MOAVI: 모니터링 > 경보 화면에 하드웨어(BMC) 경보를 함께 보이기 + 확인한 사람·시각 표시 (한국어·영문)
//  원래 경보 화면은 백엔드(orchestrator) 경보만 → BMC 감시의 현재 이상을 같은 표·요약(위험·주의·확인됨)에 더함
//  BMC 행은 다른 경보와 같은 버튼: 확인(누가·언제 서버 기록) · 음소거(같은 지문으로 기간 음소거) · 삭제(이번 발생을 목록에서 지움)
//    — 하드웨어 상태 화면·감시 기록에는 남고, 정상으로 돌아오면 자동 해결, 다시 생기면 새 경보
//  MoaviStatusCell: 상태 칸에 '확인 · 누구 · 언제' (BMC·백엔드 경보 모두 — 백엔드가 확인자·시각을 주면)
//  경보 화면(app/(dashboard)/operations/alerts/page.tsx)이 rebrand-moavi.py 패치로 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import type { ReactNode } from 'react'

import { useFormatter, useTranslations } from 'next-intl'
import { Box, Tooltip, Typography } from '@mui/material'

import { useSWRFetch } from '@/hooks/useSWRFetch'
import { ackBmcAlerts, BMC_ALERTS_PAGE_URL, deleteBmcAlerts, isBmcAlertId, refreshBmcAlerts } from './moaviBmcAck'

export { isBmcAlertId, ackBmcAlerts, deleteBmcAlerts, refreshBmcAlerts }

export function useMoaviBmcAlertRows(enabled = true) {
  const { data, mutate, error, isLoading } = useSWRFetch<any>(enabled ? BMC_ALERTS_PAGE_URL : null, { refreshInterval: 60_000 })
  const rows = (Array.isArray(data?.data) ? data.data : []).map((a: any) => {
    const original = a.ack ? 'acknowledged' : 'active'
    return {
      id: a.id,
      connection_id: a.connId || '',
      type: a.kind === 'vm' ? 'vm' : 'hardware',
      severity: a.severity === 'crit' ? 'critical' : 'warning',
      status: a.silenced ? 'silenced' : original,
      _original_status: original,
      silenced_until: a.silenced ? a.silencedUntil : undefined,
      _fingerprint: a.fingerprint,
      resource: a.node || a.server,
      resource_type: a.node ? 'node' : 'server',
      resource_name: a.node && a.server && a.server !== a.node ? a.server : undefined,
      message: a.message,
      current_value: 0,
      threshold: 0,
      unit: '',
      occurrences: 1,
      first_seen_at: a.since,
      last_seen_at: a.since,
      acknowledged_by: a.ack?.by,
      acknowledged_at: a.ack?.at,
      _moaviBmc: true,
    }
  })
  return { rows, mutate, error, isLoading }
}

/** 원래 요약에 BMC 수를 더함 — 원래 요약이 없어도 BMC 가 있으면 요약을 만듦 (없으면 undefined → 화면 기본값) */
export function moaviBmcSummary(b: { rows: any[] }, s: any) {
  if (!b.rows.length) return s
  const base = s || { total_active: 0, critical: 0, warning: 0, info: 0, acknowledged: 0, resolved_today: 0 }
  return {
    ...base,
    total_active: (base.total_active || 0) + b.rows.length,
    critical: (base.critical || 0) + b.rows.filter(r => r.severity === 'critical').length,
    warning: (base.warning || 0) + b.rows.filter(r => r.severity === 'warning').length,
    info: (base.info || 0) + b.rows.filter(r => r.severity === 'info').length,
    acknowledged: (base.acknowledged || 0) + b.rows.filter(r => r.status === 'acknowledged').length,
  }
}

/** 상태 칸: 원래 상태 표시 + 확인했으면 '누구 · 언제' */
export function MoaviStatusCell({ row, children }: { row: any; children: ReactNode }) {
  const fmt = useFormatter()
  const t = useTranslations()
  const by = row?.acknowledged_by || row?.acknowledgedBy
  const at = row?.acknowledged_at || row?.acknowledgedAt
  const when = at && Number.isFinite(new Date(at).getTime()) ? fmt.dateTime(new Date(at), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''
  if (!by && !when) return <>{children}</>
  const text = [by, when].filter(Boolean).join(' · ')
  return (
    <Tooltip title={`${t('alerts.inboxA.acknowledged')}: ${text}`}>
      <Box sx={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', py: 0.5, minWidth: 0 }}>
        {children}
        <Typography variant='caption' noWrap sx={{ color: 'text.secondary', lineHeight: 1.2, mt: 0.25, fontSize: '0.65rem' }}>{text}</Typography>
      </Box>
    </Tooltip>
  )
}
