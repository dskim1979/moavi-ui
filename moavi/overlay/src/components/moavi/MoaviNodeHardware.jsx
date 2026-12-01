'use client'

// MOAVI: 인벤토리 노드 요약의 '하드웨어 상태 (BMC)' 항목 — VMware 호스트 요약의 하드웨어 상태처럼 (한국어·영문)
//  상태(정상·주의·위험·응답 없음) + 한 줄 요약(최고 온도·팬·전원공급장치·소비 전력)
//  이상이 있으면 무엇이 이상인지(원인 포함)와 BMC 이벤트 로그를 바로 아래에 표시
//  연결된 BMC 가 없으면 아무것도 그리지 않음 (관리자에게만 '등록' 안내)
//  바로 아래에 디스크 상태(SMART·남은 수명) — MoaviNodeDisks.jsx
//  API: /api/v1/moavi/hardware/node — 서버가 저장값을 바로 줌(오래됐으면 뒤에서 갱신), 이 화면은 노드별 마지막 값을 기억해 바로 그림, 60초마다 다시 읽음. InventorySummary 가 rebrand-moavi.py 패치로 붙임
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState } from 'react'

import Link from 'next/link'
import { useLocale } from 'next-intl'
import { Box, Chip, Tooltip, Typography } from '@mui/material'

import MoaviNodeDisks from './MoaviNodeDisks'

const TEXT = {
  ko: {
    title: '하드웨어 상태 (BMC)', ok: '정상', warning: '주의', critical: '위험', unknown: '확인 불가', unreachable: '응답 없음',
    temp: (v) => `최고 ${v}°C`, fans: (a, b) => `팬 ${a}/${b}`, psu: (a, b) => `전원 ${a}/${b}`, watts: (w) => `${w}W`,
    log: 'BMC 이벤트 로그', more: (n) => `외 ${n}건`, detail: '자세히', register: 'BMC 미등록 — 등록하면 하드웨어 상태가 표시됩니다',
    since: (t) => `${t}부터`, power: (p) => `전원 ${p}`,
  },
  en: {
    title: 'Hardware status (BMC)', ok: 'OK', warning: 'Warning', critical: 'Critical', unknown: 'Unknown', unreachable: 'Not responding',
    temp: (v) => `max ${v}°C`, fans: (a, b) => `fans ${a}/${b}`, psu: (a, b) => `PSU ${a}/${b}`, watts: (w) => `${w} W`,
    log: 'BMC event log', more: (n) => `and ${n} more`, detail: 'Details', register: 'No BMC registered — register one to see hardware status',
    since: (t) => `since ${t}`, power: (p) => `power ${p}`,
  },
}

// 노드별 마지막 응답 — 다른 노드를 보다가 돌아오면 바로 그리고 새 값으로 바꿈
const lastByNode = new Map()

const COLOR = { ok: 'success', warning: 'warning', critical: 'error', unknown: 'default', unreachable: 'error' }
const ICON = { ok: 'ri-checkbox-circle-fill', warning: 'ri-error-warning-fill', critical: 'ri-close-circle-fill', unknown: 'ri-question-fill', unreachable: 'ri-wifi-off-line' }

// 하드웨어 상태(BMC) + 디스크 상태(SMART) — 인벤토리 요약 패치는 이 컴포넌트 하나만 붙임
export default function MoaviNodeHardware(props) {
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, '&:empty': { display: 'none' } }}>
      <NodeBmc {...props} />
      <MoaviNodeDisks {...props} />
    </Box>
  )
}

function NodeBmc({ connId, nodeName, iconColor }) {
  const locale = useLocale() === 'en' ? 'en' : 'ko'
  const L = TEXT[locale]
  const cacheKey = `${connId}|${nodeName}`
  const [d, setD] = useState(() => lastByNode.get(cacheKey) || null)

  useEffect(() => {
    if (!connId || !nodeName) return
    let alive = true
    setD(lastByNode.get(cacheKey) || null)
    const load = () => fetch(`/api/v1/moavi/hardware/node?connId=${encodeURIComponent(connId)}&node=${encodeURIComponent(nodeName)}`)
      .then(r => r.json()).then(j => { lastByNode.set(cacheKey, j); if (alive) setD(j) }).catch(() => {})
    load()
    const id = setInterval(load, 60_000)
    return () => { alive = false; clearInterval(id) }
  }, [connId, nodeName, cacheKey])

  if (!d || d.error && !d.registered) return null
  if (!d.registered) {
    return d.canManage ? (
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
        <i className='ri-shield-check-line' style={{ fontSize: 14, color: iconColor, marginTop: 2 }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography variant='caption' sx={{ color: 'text.secondary', display: 'block' }}>{L.title}</Typography>
          <Typography variant='caption' component={Link} href='/settings?tab=hardware' sx={{ color: 'text.secondary', textDecoration: 'underline dotted' }}>{L.register}</Typography>
        </Box>
      </Box>
    ) : null
  }

  const state = !d.health && d.error ? 'unreachable'
    : d.issues?.some(i => i.severity === 'critical') || d.health === 'Critical' ? 'critical'
    : d.issues?.length || d.health === 'Warning' ? 'warning'
    : d.health === 'OK' ? 'ok' : 'unknown'
  const s = d.summary
  const line = s ? [
    s.maxTempC != null ? L.temp(s.maxTempC) : null,
    s.fansTotal ? L.fans(s.fansOk, s.fansTotal) : null,
    s.psuTotal ? L.psu(s.psuOk, s.psuTotal) : null,
    s.watts != null ? L.watts(s.watts) : null,
    d.powerState && !/^on$/i.test(d.powerState) ? L.power(d.powerState) : null,
  ].filter(Boolean).join(' · ') : ''
  const fmt = (ms) => new Date(ms).toLocaleString(locale === 'en' ? 'en-GB' : 'ko-KR', { hour12: false, month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
  const info = [d.model, d.serial ? `S/N ${d.serial}` : '', d.biosVersion ? `BIOS ${d.biosVersion}` : '', d.bmcFirmware ? `BMC ${d.bmcFirmware}` : '', d.name].filter(Boolean).join('\n')
  const issues = d.issues || []

  return (
    <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
      <i className='ri-shield-check-line' style={{ fontSize: 14, color: iconColor, marginTop: 2 }} />
      <Box sx={{ flex: 1, minWidth: 0 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
          <Typography variant='caption' sx={{ color: 'text.secondary' }}>{L.title}</Typography>
          {d.canManage && (
            <Typography variant='caption' component={Link} href='/settings?tab=hardware' sx={{ color: 'text.secondary', ml: 'auto' }}>{L.detail}</Typography>
          )}
        </Box>
        <Tooltip title={info ? <Box sx={{ whiteSpace: 'pre-line' }}>{info}</Box> : ''} placement='left'>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
            <Chip size='small' color={COLOR[state]} variant={state === 'ok' ? 'outlined' : 'filled'}
              icon={<i className={ICON[state]} style={{ fontSize: 14 }} />} label={L[state]} sx={{ height: 20, fontWeight: 600 }} />
            {line && <Typography variant='body2' sx={{ fontWeight: 500, color: 'text.primary' }}>{line}</Typography>}
          </Box>
        </Tooltip>
        {state === 'unreachable' && d.error && (
          <Typography variant='caption' color='error.main' component='div' sx={{ mt: 0.5, wordBreak: 'break-word' }}>{d.error}</Typography>
        )}
        {issues.length > 0 && (
          <Box sx={{ mt: 0.5, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            {issues.slice(0, 4).map((it, i) => (
              <Typography key={i} variant='caption' component='div'
                sx={{ color: it.severity === 'critical' ? 'error.main' : 'warning.main', wordBreak: 'break-word', lineHeight: 1.4 }}>
                {it.severity === 'critical' ? '●' : '▲'} {it.text}
              </Typography>
            ))}
            {issues.length > 4 && <Typography variant='caption' color='text.secondary'>{L.more(issues.length - 4)}</Typography>}
            {d.since && <Typography variant='caption' color='text.secondary'>{L.since(fmt(d.since))}</Typography>}
          </Box>
        )}
        {state !== 'ok' && d.log?.length > 0 && (
          <Box sx={{ mt: 0.5, pl: 1, borderLeft: '2px solid', borderColor: 'divider' }}>
            <Typography variant='caption' fontWeight={600} component='div'>{L.log}</Typography>
            {d.log.slice(0, 3).map((l, i) => (
              <Typography key={i} variant='caption' color='text.secondary' component='div' sx={{ fontFamily: 'monospace', fontSize: '0.68rem', wordBreak: 'break-word' }}>{l}</Typography>
            ))}
          </Box>
        )}
      </Box>
    </Box>
  )
}
