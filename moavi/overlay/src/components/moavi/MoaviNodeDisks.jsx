'use client'

// MOAVI: 인벤토리 노드 요약의 '디스크 상태 (SMART)' 항목 — 하드웨어 상태(BMC) 바로 아래 (한국어·영문)
//  상태(정상·주의·위험) + 한 줄 요약(디스크 수·가장 적은 남은 수명·최고 온도) + 이상 항목
//  값: /api/v1/moavi/disks?connId=&node= (Proxmox 노드 API 의 SMART 를 MOAVI 가 판단, 15분 캐시). 디스크 감시를 끄면 그리지 않음
//  자세한 디스크별 값은 노드 > 디스크 탭 (마모도 칸에 MOAVI 값, 이상이 있으면 상태 칸 앞에 경고 아이콘)
//  MoaviNodeHardware 가 함께 그림 (인벤토리 요약 패치는 그대로)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import { useLocale } from 'next-intl'
import { Box, Chip, Tooltip, Typography } from '@mui/material'

const TEXT = {
  ko: {
    title: '디스크 상태 (SMART)', ok: '정상', warning: '주의', critical: '위험', unknown: '확인 불가',
    count: (n) => `디스크 ${n}개`, life: (n, est) => `최저 남은 수명 ${n}%${est ? ' (추정)' : ''}`, temp: (t) => `최고 ${t}°C`,
    more: (n) => `외 ${n}건`, noLife: '수명 값 없음',
  },
  en: {
    title: 'Disk health (SMART)', ok: 'OK', warning: 'Warning', critical: 'Critical', unknown: 'Unknown',
    count: (n) => `${n} disk(s)`, life: (n, est) => `lowest life left ${n}%${est ? ' (est.)' : ''}`, temp: (t) => `max ${t}°C`,
    more: (n) => `and ${n} more`, noLife: 'no life value',
  },
}

const COLOR = { ok: 'success', warning: 'warning', critical: 'error', unknown: 'default' }
const ICON = { ok: 'ri-checkbox-circle-fill', warning: 'ri-error-warning-fill', critical: 'ri-close-circle-fill', unknown: 'ri-question-fill' }
const last = new Map()

export default function MoaviNodeDisks({ connId, nodeName, iconColor }) {
  const locale = useLocale() === 'en' ? 'en' : 'ko'
  const L = TEXT[locale]
  const key = `${connId}|${nodeName}`
  const [n, setN] = useState(() => last.get(key) || null)

  useEffect(() => {
    if (!connId || !nodeName) return
    let alive = true
    setN(last.get(key) || null)
    const load = () => fetch(`/api/v1/moavi/disks?connId=${encodeURIComponent(connId)}&node=${encodeURIComponent(nodeName)}`)
      .then(r => r.json()).then(j => { const v = j?.enabled && j.nodes?.[0] ? j.nodes[0] : null; last.set(key, v); if (alive) setN(v) }).catch(() => {})
    load()
    const id = setInterval(load, 5 * 60_000)
    return () => { alive = false; clearInterval(id) }
  }, [connId, nodeName, key])

  if (!n || !n.disks?.length) return null
  const disks = n.disks
  const withLife = disks.filter(d => d.lifePct != null)
  const low = withLife.length ? withLife.reduce((a, b) => (b.lifePct < a.lifePct ? b : a)) : null
  const temps = disks.map(d => d.tempC).filter(t => t != null)
  const line = [
    L.count(disks.length),
    low ? L.life(low.lifePct, low.lifeSource === 'rule') : L.noLife,
    temps.length ? L.temp(Math.max(...temps)) : null,
  ].filter(Boolean).join(' · ')
  const issues = disks.flatMap(d => d.alarms || [])
  const state = n.state || 'unknown'
  const detail = disks.map(d => `${d.devpath} ${d.model || ''} — ${d.lifePct != null ? `${d.lifePct}%${d.lifeSource === 'rule' ? '*' : ''}` : '—'}${d.hours != null ? ` · ${d.hours.toLocaleString()}h` : ''}`).join('\n')

  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      <i className='ri-hard-drive-2-line' style={{ fontSize: 14, color: iconColor, marginTop: 2 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block' }}>{L.title}</Typography>
        <Tooltip title={<Box sx={{ whiteSpace: 'pre-line' }}>{detail}</Box>} placement='left'>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Chip size='small' color={COLOR[state]} variant={state === 'ok' ? 'outlined' : 'filled'}
              icon={<i className={ICON[state]} style={{ fontSize: 14 }} />} label={L[state]} sx={{ height: 20, fontWeight: 600 }} />
            <Typography variant='body2' sx={{ fontWeight: 500, color: 'text.primary' }}>{line}</Typography>
          </Box>
        </Tooltip>
        {issues.length > 0 && (
          <Box sx={{ mt: 0.5, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            {issues.slice(0, 4).map((it, i) => (
              <Typography key={i} variant='caption' component='div'
                sx={{ color: it.severity === 'critical' ? 'error.main' : 'warning.main', wordBreak: 'break-word', lineHeight: 1.4 }}>
                {it.severity === 'critical' ? '●' : '▲'} {it.text}
              </Typography>
            ))}
            {issues.length > 4 && <Typography variant='caption' color='text.secondary'>{L.more(issues.length - 4)}</Typography>}
          </Box>
        )}
      </Box>
    </Box>
  )
}
