'use client'

// MOAVI: 상단 알림(종) 목록의 하드웨어(BMC) 이상·VM 예기치 않은 종료 항목 한 줄 (한국어·영문)
//  누르면 연결 노드가 있으면 인벤토리의 그 노드, 없으면 설정 > 하드웨어(BMC)
//  [확인] 버튼: 서버에 '누가·언제' 기록 (moaviBmcAck.js) → '확인함 · 누구 · 언제' 표시, 알림음이 다시 울리지 않음
//  삭제 없음 — 정상으로 돌아오면 자동으로 사라지고(다시 생기면 새 경보), 끄려면 대시보드 알림에서 음소거
//  NavbarContent 가 rebrand-moavi.py 패치로 씀 (hooks/useMoaviBmcAlerts.ts)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale, useTranslations } from 'next-intl'
import { Box, Chip, IconButton, ListItemIcon, Tooltip, Typography } from '@mui/material'

import { ackBmcAlerts, ackText } from './moaviBmcAck'

export function moaviBmcNotifications(resp) {
  return (Array.isArray(resp?.data) ? resp.data : []).map(a => ({
    id: a.id,
    message: a.message,
    severity: a.severity === 'crit' ? 'crit' : 'warn',
    source: a.kind === 'vm' ? 'VM' : a.kind === 'disk' ? 'DISK' : a.kind === 'security' ? 'SEC' : 'BMC',   // 출처 — VM 상태 감시 'VM', 노드 디스크(SMART) 'DISK', 로그인 잠금 'SEC'
    server: a.server,
    node: a.node,
    connId: a.connId,
    nodeOk: a.nodeOk !== false,
    firstSeenAt: a.since,
    isMoaviBmc: true,
    ack: a.ack || null,   // 확인 기록 { by, at } (서버)
    kind: a.kind || 'bmc', // 'vm' = VM 예기치 않은 종료 (lib/moavi/vmhealth)
    href: a.href || null,
  }))
}

export default function MoaviBmcNotifItem({ notif, timeAgo, onOpen }) {
  const en = useLocale() === 'en'
  const level = useTranslations('alerts.inboxA')
  const [busy, setBusy] = useState(false)
  const color = notif.severity === 'crit' ? 'error' : 'warning'
  // '[BMC] 서버: 시스템 종합 상태 Critical — 원인: …' → 첫 줄 상태, 아래 줄 원인(최대 3줄, 전체는 도움말)
  const [head, ...rest] = String(notif.message || '').split(' — ')
  const cause = rest.join(' — ')
  // 등록한 노드가 클러스터에 없으면(이름 오타 등) 노드 화면 대신 BMC 설정으로
  const isVm = notif.kind === 'vm'
  const isDisk = notif.kind === 'disk'
  const isSec = notif.kind === 'security'
  const href = notif.href ? notif.href : notif.node && notif.connId && notif.nodeOk
    ? `/infrastructure/inventory?selectType=node&selectId=${notif.connId}:${notif.node}`
    : '/settings?tab=hardware'

  return (
    <Tooltip placement='left' title={
      <Box sx={{ whiteSpace: 'pre-line' }}>
        {`${notif.message}

${isSec ? (en ? 'Sign-in lockout — stays until acknowledged; unlock or check under Settings > Security policy' : '로그인 잠금 — 확인할 때까지 남습니다. 설정 > 보안 정책에서 잠금 해제·감사 로그 확인') : isVm ? (en ? 'VM monitoring — stopped without an administrator action; clears when the VM is started again' : 'VM 상태 감시 — 관리자 작업 없이 꺼짐. 다시 켜면 자동으로 사라집니다') : isDisk ? (en ? 'Disk monitoring (SMART, life left) — clears automatically when back to normal' : '디스크 감시 (SMART·남은 수명) — 정상으로 돌아오면 자동으로 사라집니다') : (en ? 'Hardware (BMC) monitoring — clears automatically when back to normal' : '하드웨어(BMC) 감시 — 정상으로 돌아오면 자동으로 사라집니다')}${notif.ack ? `\n${ackText(notif.ack, en)}` : ''}`}
      </Box>
    }>
      <Box
        sx={{
          display: 'flex', alignItems: 'center', py: 1.5, px: 2, borderLeft: '3px solid', borderColor: `${color}.main`,
          cursor: 'pointer', '&:hover': { bgcolor: 'action.hover' },
        }}
        onClick={() => onOpen(href)}
      >
        <ListItemIcon sx={{ minWidth: 36 }}>
          <i className={isSec ? 'ri-shield-keyhole-line' : isVm ? 'ri-computer-line' : isDisk ? 'ri-hard-drive-2-line' : 'ri-server-line'} style={{ color: `var(--mui-palette-${color}-main)`, fontSize: 20 }} />
        </ListItemIcon>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant='body2' sx={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.8rem' }}>
            {head}
          </Typography>
          {cause && (
            <Typography variant='caption' component='div' sx={{
              color: 'text.secondary', fontSize: '0.7rem', lineHeight: 1.35, wordBreak: 'break-word',
              display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden',
            }}>
              {cause}
            </Typography>
          )}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mt: 0.25 }}>
            <Chip size='small' color={color} sx={{ height: 16, fontSize: '0.55rem', fontWeight: 700 }}
              label={level(notif.severity === 'crit' ? 'critical' : 'warning')} />
            <Typography variant='caption' sx={{ color: 'text.secondary', fontSize: '0.65rem' }}>
              {isVm ? 'VM' : 'BMC'} · {notif.server}{notif.node ? ` (${notif.node})` : ''}
            </Typography>
            {notif.firstSeenAt && (
              <Typography variant='caption' sx={{ color: 'text.secondary', fontSize: '0.65rem' }}>
                • {timeAgo ? timeAgo(notif.firstSeenAt) : new Date(notif.firstSeenAt).toLocaleString()}
              </Typography>
            )}
          </Box>
        </Box>
        {notif.ack ? (
          <Tooltip title={ackText(notif.ack, en)}>
            <Chip size='small' variant='outlined' icon={<i className='ri-check-double-line' />} label={en ? 'Ack' : '확인함'}
              sx={{ height: 20, fontSize: '0.6rem', ml: 1, flexShrink: 0 }} onClick={e => e.stopPropagation()} />
          </Tooltip>
        ) : (
          <Tooltip title={en ? 'Acknowledge (recorded with your name; clears when the hardware recovers)' : '확인 (이름·시각이 기록됨 — 하드웨어가 정상으로 돌아오면 사라짐)'}>
            <span>
              <IconButton size='small' disabled={busy} sx={{ ml: 0.5, flexShrink: 0 }}
                onClick={async e => { e.stopPropagation(); setBusy(true); await ackBmcAlerts([notif.id]); setBusy(false) }}>
                <i className='ri-check-line' style={{ fontSize: 18 }} />
              </IconButton>
            </span>
          </Tooltip>
        )}
      </Box>
    </Tooltip>
  )
}
