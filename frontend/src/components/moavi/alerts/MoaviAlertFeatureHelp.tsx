'use client'

// MOAVI: 알림 화면 기능 설명 (TTA-26-03298 3차 결함 10 — '잠시 끄기', '지운 하이퍼바이저 경보 되돌리기', '사건' 설명이 화면에 없음)
//  목록 위 '기능 설명' 단추 → 각 기능이 무엇을 하는지 한 줄씩. 잠시 끄기 메뉴 · 되돌리기 단추에도 같은 문구를 짧게 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/alerts/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useState } from 'react'

import { useLocale } from 'next-intl'

import { Box, Button, Popover, Typography } from '@mui/material'

type Item = { icon: string; title: string; body: string }

export function alertFeatureText(en: boolean) {
  const say = (ko: string, e: string) => (en ? e : ko)
  return {
    button: say('기능 설명', 'How it works'),
    resolveAll: say('지금 목록(검색 · 상태 · 심각도 조건)에서 아직 해결되지 않은 알림을 확인 창을 거쳐 한 번에 해결합니다. 복제 경보와 BMC 경보는 빠집니다.',
      'Resolves, after a confirmation, every unresolved alert in the current list (search, status and severity applied). Replication and BMC alarms are left out.'),
    mute: say('같은 알림(같은 지문)을 정한 시간(1시간 ~ 무기한) 동안 울리지 않게 합니다. 그동안 상태는 \'잠시 끔\'으로 보이고, 끈 줄의 단추로 언제든 다시 켤 수 있습니다. 알림 자체는 지우지 않습니다.',
      'Keeps the same alert (same fingerprint) quiet for a chosen time (1 hour to indefinitely). It shows as Silenced meanwhile, and the button on its row turns it back on at any time. The alert is not deleted.'),
    restore: say('하이퍼바이저(VMware 등)에서 가져온 경보를 MOAVI 에서 지웠을 때, 지운 경보를 목록에 다시 보이게 합니다. 하이퍼바이저 쪽 경보는 원래 지워지지 않습니다.',
      'Brings back to the list the hypervisor (e.g. VMware) alarms that were removed in MOAVI. The alarms on the hypervisor itself were never deleted.'),
    incident: say('같은 장애로 생긴 여러 알림을 사건 하나로 묶어 기록합니다. 알림 줄의 사건 단추로 새 사건을 열거나 이미 있는 사건에 붙이고, 사건 탭에서 진행 기록(저널) · 사후 분석 · 보고서를 남깁니다.',
      'Groups the alerts of one outage into one incident. Open a new incident or attach to an existing one from the incident button on an alert row; the Incidents tab keeps its journal, post-mortem and report.'),
    muteMenu: say('같은 알림을 이 시간 동안 울리지 않게 합니다 (지우지 않음, 언제든 다시 켜기)', 'Keep this alert quiet for (not deleted; turn back on any time)'),
  }
}

export default function MoaviAlertFeatureHelp({ showIncidents, showRestore }: { showIncidents: boolean; showRestore: boolean }) {
  const en = useLocale() === 'en'
  const tx = alertFeatureText(en)
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const items: Item[] = [
    { icon: 'ri-checkbox-multiple-line', title: en ? 'Resolve all' : '모두 해결', body: tx.resolveAll },
    { icon: 'ri-volume-mute-line', title: en ? 'Silence' : '잠시 끄기', body: tx.mute },
    ...(showRestore ? [{ icon: 'ri-arrow-go-back-line', title: en ? 'Restore removed hypervisor alarms' : '지운 하이퍼바이저 경보 되돌리기', body: tx.restore }] : []),
    ...(showIncidents ? [{ icon: 'ri-alarm-warning-line', title: en ? 'Incidents' : '사건(인시던트)', body: tx.incident }] : []),
  ]
  return (
    <>
      <Button size='small' color='inherit' data-testid='alerts-feature-help' onClick={e => setAnchor(e.currentTarget)}
        startIcon={<i className='ri-question-line' />} sx={{ color: 'text.secondary', textTransform: 'none' }}>
        {tx.button}
      </Button>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box data-testid='alerts-feature-help-panel' sx={{ p: 2, maxWidth: 440, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
          {items.map(it => (
            <Box key={it.title} sx={{ display: 'flex', gap: 1.25 }}>
              <i className={it.icon} style={{ fontSize: 17, marginTop: 1, opacity: 0.75 }} />
              <Box>
                <Typography sx={{ fontSize: 13, fontWeight: 600 }}>{it.title}</Typography>
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary', lineHeight: 1.55 }}>{it.body}</Typography>
              </Box>
            </Box>
          ))}
        </Box>
      </Popover>
    </>
  )
}
