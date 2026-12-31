'use client'

// MOAVI 경보 알림음 — 화면 위 종 아이콘 옆 (scripts/rebrand-moavi.py 가 NavbarContent 에 붙임)
//  - 종 메뉴와 같은 경보 목록(오케스트레이터 경보 + 하드웨어(BMC) 경보)을 받아, 확인하지 않은 위험(또는 주의 포함) 경보가 있으면
//    경고음(Web Audio — 소리 파일 없음, 격리망 가능) + 탭 제목 깜박임 + 브라우저 알림(선택)
//  - 이벤트 규칙의 작업 기록 중 정상 완료·진행 중(… - OK, … - Running...)은 울리지 않음 — 실패한 작업만
//  - BMC 경보는 서버의 확인 기록만 따름 (예전 버전이 브라우저에 남긴 BMC 확인은 지움)
//  - [확인]을 누르면 서버에 '누가·언제' 확인했는지 기록 (BMC: MOAVI 확인 기록 / 그 밖: 경보 화면의 확인과 같음) → 모든 브라우저에서 조용해지고
//    종 메뉴·모니터링 > 경보 화면에 '확인함' 표시. 확인해도 해결은 아님 — 하드웨어가 정상으로 돌아오면 자동 해결, 다시 생기면 다시 울림
//  - 설정(켜기·범위·반복·음량·브라우저 알림)은 사용자 브라우저에 기억, 기본은 꺼짐
//  - 브라우저 정책: 페이지를 한 번 클릭하기 전에는 소리를 낼 수 없음 → 켤 때 시험음으로 허용받고, 새로 고친 뒤에는 첫 클릭 때 울림
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  Alert, Badge, Box, Button, Divider, FormControlLabel, IconButton, MenuItem, Popover, Slider, Stack, Switch, TextField, Tooltip, Typography,
} from '@mui/material'
import { useLocale } from 'next-intl'
import { useSession } from 'next-auth/react'

import { ackBmcAlerts, isBmcAlertId } from './moaviBmcAck'
import { isAlarmTitle } from '@/lib/moavi/alarmTitle'

const KEY = 'moavi-alarm'
const ACK_KEY = 'moavi-alarm-ack'
const DEFAULTS = { enabled: false, level: 'crit', repeat: 'repeat', interval: 30, volume: 0.6, notify: true, soundCrit: 'siren', soundWarn: 'chime' }

const TEXT = {
  ko: {
    title: '경보 알림음', off: '알림음 꺼짐 — 눌러서 설정', on: '알림음 켜짐', alarm: n => `확인하지 않은 경보 ${n}건 — 눌러서 확인`,
    enable: '알림음 켜기', level: '울리는 경보', crit: '위험만', warn: '위험 + 주의', repeat: '반복', once: '한 번만', every: s => `확인할 때까지 ${s}초마다`,
    soundCrit: '위험 경보 소리', soundWarn: '주의 경보 소리', play: '들어 보기',
    volume: '음량', notify: '브라우저 알림도 표시 (창이 뒤에 있어도)', test: '시험음', ack: '확인 (소리 끄기)', none: '울리고 있는 경보가 없습니다',
    note: '이 브라우저에만 적용. [확인]은 소리만 끄고 경보 상태는 유지 — 처리는 종 메뉴·알림 화면에서.',
    blocked: '브라우저가 소리 차단 중 — 화면 클릭 시 울림', denied: '브라우저 알림 차단됨 (사이트 설정에서 허용)',
    titleCrit: n => `🔴 위험 경보 ${n}건`, titleWarn: n => `🟠 경보 ${n}건`, notifTitle: s => (s === 'crit' ? '위험 경보' : '주의 경보'),
  },
  en: {
    title: 'Alarm sound', off: 'Alarm sound off — click to set up', on: 'Alarm sound on', alarm: n => `${n} unacknowledged alert(s) — click to acknowledge`,
    enable: 'Turn on alarm sound', level: 'Alerts that sound', crit: 'Critical only', warn: 'Critical + warning', repeat: 'Repeat', once: 'Once', every: s => `Every ${s}s until acknowledged`,
    soundCrit: 'Critical alert sound', soundWarn: 'Warning alert sound', play: 'Play',
    volume: 'Volume', notify: 'Also show browser notifications (even when the window is in the background)', test: 'Test sound', ack: 'Acknowledge (silence)', none: 'No alert is sounding',
    note: 'This browser only. [Acknowledge] just silences; the alert stays — handle it in the bell menu or Alerts page.',
    blocked: 'The browser is blocking sound — click anywhere on the page to enable it', denied: 'Browser notifications are blocked (allow them in the browser site settings)',
    titleCrit: n => `🔴 ${n} critical alert(s)`, titleWarn: n => `🟠 ${n} alert(s)`, notifTitle: s => (s === 'crit' ? 'Critical alert' : 'Warning alert'),
  },
}

function load(key, fallback) {
  try {
    const v = JSON.parse(localStorage.getItem(key) || 'null')
    return v ?? fallback
  } catch {
    return fallback
  }
}
function save(key, v) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch {}
}

// 소리 장치(AudioContext) — 처음 소리를 낼 때 하나 만들어 계속 씀
let audioCtx = null
function ctx() {
  if (typeof window === 'undefined') return null
  const AC = window.AudioContext || window.webkitAudioContext
  if (!AC) return null
  if (!audioCtx) audioCtx = new AC()
  return audioCtx
}

// 경고음 — 소리 파일 없이 Web Audio 로 합성 (격리망에서도 같음)
//  음표: [주파수 Hz, 길이 초, 쉼 초] / wave: 파형 / decay: 종처럼 점점 작아짐
export const SOUNDS = {
  siren: { ko: '사이렌 (높낮이 교차)', en: 'Siren (two-tone)', wave: 'square', notes: [[988, 0.18, 0.04], [740, 0.18, 0.04], [988, 0.18, 0.04], [740, 0.18, 0.04], [988, 0.18, 0.04], [740, 0.18, 0.04]] },
  klaxon: { ko: '경적 (낮고 강함)', en: 'Klaxon (low, strong)', wave: 'sawtooth', notes: [[330, 0.35, 0.12], [330, 0.35, 0.12], [330, 0.35, 0.05]] },
  beep: { ko: '삐삐 (짧은 경고음)', en: 'Beeps (short)', wave: 'square', notes: [[1200, 0.09, 0.07], [1200, 0.09, 0.07], [1200, 0.09, 0.25], [1200, 0.09, 0.07], [1200, 0.09, 0.07], [1200, 0.09, 0.05]] },
  alarm: { ko: '비상벨 (빠른 반복)', en: 'Alarm bell (rapid)', wave: 'triangle', notes: Array.from({ length: 10 }, (_, i) => [i % 2 ? 1320 : 1568, 0.06, 0.02]) },
  chime: { ko: '차임 (부드러운 세 음)', en: 'Chime (soft, three notes)', wave: 'sine', decay: true, notes: [[1047, 0.45, 0.02], [784, 0.45, 0.02], [659, 0.7, 0]] },
  bell: { ko: '종소리 (딩동)', en: 'Bell (ding-dong)', wave: 'sine', decay: true, notes: [[880, 0.6, 0.05], [698, 0.9, 0]] },
  pulse: { ko: '맥박 (낮은 두드림)', en: 'Pulse (low taps)', wave: 'sine', notes: [[520, 0.12, 0.12], [520, 0.12, 0.12], [520, 0.12, 0]] },
}
const SOUND_IDS = Object.keys(SOUNDS)

// 소리 장치 깨우기: 브라우저는 클릭 전에는 resume() 응답을 붙잡아 둠 → 끝까지 기다리면 이후 소리가 모두 멈춤
//  잠깐만 기다리고 안 되면 '막힘'으로 돌려줌 (클릭 때 unlockAudio 가 깨우고 다시 울림)
async function running(c) {
  if (c.state === 'running') return true
  try { await Promise.race([c.resume(), new Promise(r => setTimeout(r, 400))]) } catch {}
  return c.state === 'running'
}
/** 사용자 클릭·키 입력 안에서 바로 호출 — 소리 장치를 만들거나 깨움 */
function unlockAudio() {
  const c = ctx()
  if (c && c.state !== 'running') c.resume().catch(() => {})
}

async function beep(soundId, volume) {
  const c = ctx()
  if (!c) return false
  if (!(await running(c))) return false
  const snd = SOUNDS[soundId] || SOUNDS.siren
  const v = Math.max(0, Math.min(1, volume)) * (snd.wave === 'sine' || snd.wave === 'triangle' ? 0.5 : 0.3)
  let t = c.currentTime + 0.02
  for (const [f, dur, gap] of snd.notes) {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = snd.wave
    o.frequency.value = f
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(v, t + 0.01)
    if (snd.decay) {
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    } else {
      g.gain.setValueAtTime(v, t + Math.max(0.02, dur - 0.03))
      g.gain.linearRampToValueAtTime(0, t + dur)
    }
    o.connect(g).connect(c.destination)
    o.start(t)
    o.stop(t + dur + 0.02)
    t += dur + gap
  }
  return true
}

/** 이벤트 규칙의 작업 기록 중 정상 완료(OK)·진행 중(Running…)인 것 */
const ROUTINE_TASK = /^\s*\[Rule\][\s\S]*-\s*(OK|Running\.*|WARNINGS?:?.*)\s*$/i
export const isRoutineTask = i => ROUTINE_TASK.test(String(i?.message || ''))

/** 출처 + 문구 — 문구가 이미 '[출처]' 로 시작하면 (MOAVI 의 [VM]·[BMC] 경보) 출처를 또 붙이지 않음 */
const lineOf = i => (i.source && !String(i.message || '').startsWith(`[${i.source}]`) ? [i.source, i.message] : [i.message]).filter(Boolean).join(' — ')

/** items: 종 메뉴의 경보 [{ id, severity: 'crit'|'warn'|'info', message, source }] */
export default function MoaviAlarm({ items = [] }) {
  const L = TEXT[useLocale() === 'en' ? 'en' : 'ko']
  const { data: session } = useSession()
  const [cfg, setCfg] = useState(DEFAULTS)
  const [ack, setAck] = useState([])
  const [bmcPending, setBmcPending] = useState([])   // 방금 확인한 BMC 경보 — 서버 기록이 화면에 올 때까지만 조용히 (저장하지 않음)
  const [anchor, setAnchor] = useState(null)
  const [blocked, setBlocked] = useState(false)
  const [perm, setPerm] = useState('default')
  const notifiedRef = useRef(new Set())
  const baseTitleRef = useRef('MOAVI')

  useEffect(() => {
    setCfg({ ...DEFAULTS, ...load(KEY, {}) })
    // BMC 경보의 확인은 서버 기록(i.ack)만 따름 — 예전 버전이 이 브라우저에 남긴 BMC 확인은 지움 (안 지우면 서버에 기록이 없어도 계속 조용함)
    const saved = load(ACK_KEY, [])
    const local = (Array.isArray(saved) ? saved : []).filter(id => !isBmcAlertId(id))
    setAck(local)
    if (local.length !== (saved || []).length) save(ACK_KEY, local)
    if (typeof window !== 'undefined' && 'Notification' in window) setPerm(Notification.permission)
  }, [])

  const update = (patch) => {
    setCfg(prev => {
      const next = { ...prev, ...patch }
      save(KEY, next)
      return next
    })
  }

  // 울릴 경보: 범위에 드는 것 중 이 브라우저에서 확인하지 않은 것
  //  이벤트 규칙(경보 > 이벤트 규칙)이 남긴 작업 기록 중 정상 완료·진행 중('[Rule] Start VM (125) - OK', '… - Running...')은
  //  장애가 아니므로 울리지 않음 — 실패(error·failed 등)로 끝난 작업만 울림
  const inScope = useMemo(
    () => (Array.isArray(items) ? items : []).filter(i => i && !isRoutineTask(i) && (i.severity === 'crit' || (cfg.level === 'warn' && i.severity === 'warn'))),
    [items, cfg.level],
  )
  const ackSet = useMemo(() => new Set(ack), [ack])
  // 서버에 확인 기록이 있는 경보(i.ack — BMC)는 어느 브라우저에서든 울리지 않음
  const active = useMemo(
    () => inScope.filter(i => (isBmcAlertId(i.id) ? !i.ack && !bmcPending.includes(String(i.id)) : !ackSet.has(String(i.id)))),
    [inScope, ackSet, bmcPending],
  )
  // 서버 기록이 2분 안에 오지 않으면(기록 실패) 다시 울리게
  useEffect(() => {
    if (!bmcPending.length) return
    const t = setTimeout(() => setBmcPending([]), 120_000)
    return () => clearTimeout(t)
  }, [bmcPending])
  const worst = active.some(i => i.severity === 'crit') ? 'crit' : 'warn'
  const alarming = cfg.enabled && active.length > 0

  // 사라진(해결된) 경보는 확인 목록에서도 정리 — 같은 ID 가 나중에 다시 생기면 다시 울림
  useEffect(() => {
    if (!Array.isArray(items) || !items.length || !ack.length) return   // 목록을 받기 전(빈 목록)에는 정리하지 않음
    const present = new Set(items.map(i => String(i.id)))
    const kept = ack.filter(id => present.has(id))
    if (kept.length !== ack.length) {
      setAck(kept)
      save(ACK_KEY, kept)
    }
  }, [items, ack])

  // 소리: 새 경보가 생기면 바로, 반복이면 간격마다 (확인할 때까지)
  const activeKey = active.map(i => i.id).join('|')
  const play = useCallback(async () => {
    const ok = await beep(worst === 'crit' ? cfg.soundCrit : cfg.soundWarn, cfg.volume)
    setBlocked(!ok)
  }, [worst, cfg.volume, cfg.soundCrit, cfg.soundWarn])
  useEffect(() => {
    if (!alarming) return
    void play()
    if (cfg.repeat !== 'repeat') return
    const t = setInterval(() => { void play() }, Math.max(10, cfg.interval) * 1000)
    return () => clearInterval(t)
  }, [alarming, activeKey, cfg.repeat, cfg.interval, play])

  // 켜져 있으면 클릭·키 입력 때 소리 장치를 깨워 둠 (새로 고친 뒤에도 첫 클릭부터 울릴 수 있게)
  useEffect(() => {
    if (!cfg.enabled) return
    const h = () => unlockAudio()
    document.addEventListener('pointerdown', h, true)
    document.addEventListener('keydown', h, true)
    return () => {
      document.removeEventListener('pointerdown', h, true)
      document.removeEventListener('keydown', h, true)
    }
  }, [cfg.enabled])

  // 소리가 막혔으면 첫 클릭 때 다시 울림
  useEffect(() => {
    if (!alarming || !blocked) return
    const h = () => { void play() }
    document.addEventListener('pointerdown', h, { once: true })
    return () => document.removeEventListener('pointerdown', h)
  }, [alarming, blocked, play])

  // 탭 제목 깜박임
  useEffect(() => {
    if (!alarming) return
    const flag = worst === 'crit' ? L.titleCrit(active.length) : L.titleWarn(active.length)
    // 깜박이는 사이 다른 곳(화면 이동·작업 알림·기관 이름)이 제목을 바꾸면 그 제목을 새 기본으로 — 처음 것으로 되돌려 쓰지 않음
    const keepBase = () => { if (!isAlarmTitle(document.title)) baseTitleRef.current = document.title }
    keepBase()
    let on = false
    const t = setInterval(() => {
      keepBase()
      on = !on
      document.title = on ? flag : baseTitleRef.current
    }, 1000)
    return () => {
      clearInterval(t)
      keepBase()
      document.title = baseTitleRef.current
    }
  }, [alarming, worst, active.length, L])

  // 브라우저 알림: 새로 울리기 시작한 경보마다 한 번
  useEffect(() => {
    if (!alarming || !cfg.notify || typeof window === 'undefined' || !('Notification' in window) || Notification.permission !== 'granted') return
    for (const i of active) {
      const id = String(i.id)
      if (notifiedRef.current.has(id)) continue
      notifiedRef.current.add(id)
      try {
        const n = new Notification(`MOAVI · ${L.notifTitle(i.severity)}`, { body: lineOf(i).slice(0, 240), tag: `moavi-alarm-${id}`, icon: '/favicon.ico' })
        n.onclick = () => { window.focus(); n.close() }
      } catch {}
    }
  }, [alarming, activeKey, cfg.notify, L])

  // 확인: 서버에 '누가·언제' 기록 — BMC 경보는 MOAVI 확인 기록, 그 밖의 경보는 경보 화면과 같은 확인(acknowledge)
  //  브라우저에도 남겨 바로 조용해지게 함 (서버 기록이 실패해도 이 브라우저에서는 울리지 않음)
  const acknowledge = async () => {
    const now = active.map(i => String(i.id))
    const ids = [...new Set([...ack, ...now.filter(id => !isBmcAlertId(id))])].slice(-500)
    setAck(ids)
    save(ACK_KEY, ids)
    setBmcPending(now.filter(isBmcAlertId))
    const by = session?.user?.email || session?.user?.name || 'unknown'
    await ackBmcAlerts(now.filter(isBmcAlertId))
    await Promise.all(now.filter(id => !isBmcAlertId(id) && !/^(license|version|node-limit|drs)-/.test(id)).map(id =>
      fetch(`/api/v1/orchestrator/alerts/${encodeURIComponent(id)}/acknowledge`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ acknowledged_by: by }),
      }).catch(() => null)))
  }

  const turnOn = async (on) => {
    update({ enabled: on })
    if (on) {
      unlockAudio()
      const ok = await beep(cfg.soundWarn, cfg.volume) // 사용자 클릭 중에 소리를 허용받음
      setBlocked(!ok)
      if (cfg.notify && 'Notification' in window && Notification.permission === 'default') {
        try { setPerm(await Notification.requestPermission()) } catch {}
      }
    }
  }
  const setNotify = async (on) => {
    update({ notify: on })
    if (on && 'Notification' in window && Notification.permission === 'default') {
      try { setPerm(await Notification.requestPermission()) } catch {}
    }
  }

  const tip = alarming ? L.alarm(active.length) : cfg.enabled ? L.on : L.off
  const icon = alarming ? 'ri-alarm-warning-fill' : cfg.enabled ? 'ri-volume-up-line' : 'ri-volume-mute-line'

  return (
    <>
      <Tooltip title={tip}>
        <IconButton size='small' onClick={e => setAnchor(e.currentTarget)} aria-label={L.title}
          sx={alarming ? {
            color: worst === 'crit' ? 'error.main' : 'warning.main',
            animation: 'moaviAlarmPulse 1s ease-in-out infinite',
            '@keyframes moaviAlarmPulse': { '0%,100%': { transform: 'scale(1)' }, '50%': { transform: 'scale(1.18)' } },
          } : undefined}>
          <Badge badgeContent={alarming ? active.length : 0} color={worst === 'crit' ? 'error' : 'warning'} invisible={!alarming}
            // 머리줄 아이콘을 가리지 않게 — 테마 기본(22px)보다 작은 배지
            sx={{ '& .MuiBadge-badge': { fontSize: '0.65rem', height: 16, minWidth: 16, padding: '0 4px' } }}>
            <i className={icon} />
          </Badge>
        </IconButton>
      </Tooltip>
      <Popover open={!!anchor} anchorEl={anchor} onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }} transformOrigin={{ vertical: 'top', horizontal: 'right' }}>
        <Box sx={{ p: 2, width: 340 }}>
          <Typography variant='subtitle2' sx={{ fontWeight: 700, mb: 1 }}>{L.title}</Typography>

          {alarming ? (
            <Box sx={{ mb: 1.5 }}>
              <Stack spacing={0.5} sx={{ maxHeight: 160, overflow: 'auto', mb: 1 }}>
                {active.slice(0, 10).map(i => (
                  <Typography key={i.id} variant='caption' sx={{ display: 'block', color: i.severity === 'crit' ? 'error.main' : 'warning.main' }}>
                    {i.severity === 'crit' ? '●' : '▲'} {lineOf(i)}
                  </Typography>
                ))}
              </Stack>
              <Button fullWidth variant='contained' color={worst === 'crit' ? 'error' : 'warning'} onClick={acknowledge} startIcon={<i className='ri-check-double-line' />}>
                {L.ack}
              </Button>
            </Box>
          ) : cfg.enabled ? (
            <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mb: 1 }}>{L.none}</Typography>
          ) : null}
          {cfg.enabled && blocked && <Alert severity='warning' sx={{ mb: 1, py: 0 }}>{L.blocked}</Alert>}

          <FormControlLabel control={<Switch checked={cfg.enabled} onChange={e => void turnOn(e.target.checked)} />} label={L.enable} />
          <Divider sx={{ my: 1 }} />
          <Stack spacing={1.5}>
            <TextField select size='small' label={L.level} value={cfg.level} onChange={e => update({ level: e.target.value })} disabled={!cfg.enabled}>
              <MenuItem value='crit'>{L.crit}</MenuItem>
              <MenuItem value='warn'>{L.warn}</MenuItem>
            </TextField>
            <TextField select size='small' label={L.repeat} value={cfg.repeat === 'repeat' ? String(cfg.interval) : 'once'} disabled={!cfg.enabled}
              onChange={e => (e.target.value === 'once' ? update({ repeat: 'once' }) : update({ repeat: 'repeat', interval: Number(e.target.value) }))}>
              <MenuItem value='once'>{L.once}</MenuItem>
              {[15, 30, 60, 300].map(s => <MenuItem key={s} value={String(s)}>{L.every(s)}</MenuItem>)}
            </TextField>
            {[['soundCrit', L.soundCrit], ...(cfg.level === 'warn' ? [['soundWarn', L.soundWarn]] : [])].map(([k, label]) => (
              <Stack key={k} direction='row' spacing={1} alignItems='center'>
                <TextField select size='small' fullWidth label={label} value={SOUNDS[cfg[k]] ? cfg[k] : DEFAULTS[k]} disabled={!cfg.enabled}
                  onChange={async e => { unlockAudio(); update({ [k]: e.target.value }); setBlocked(!(await beep(e.target.value, cfg.volume))) }}>
                  {SOUND_IDS.map(id => <MenuItem key={id} value={id}>{L === TEXT.en ? SOUNDS[id].en : SOUNDS[id].ko}</MenuItem>)}
                </TextField>
                <Tooltip title={L.play}>
                  <span>
                    <IconButton size='small' disabled={!cfg.enabled} onClick={async () => { unlockAudio(); setBlocked(!(await beep(cfg[k], cfg.volume))) }} aria-label={L.play}>
                      <i className='ri-play-circle-line' />
                    </IconButton>
                  </span>
                </Tooltip>
              </Stack>
            ))}
            <Box>
              <Typography variant='caption' color='text.secondary'>{L.volume}</Typography>
              <Stack direction='row' spacing={1.5} alignItems='center'>
                <i className='ri-volume-down-line' style={{ opacity: 0.6 }} />
                <Slider size='small' min={0} max={1} step={0.05} value={cfg.volume} disabled={!cfg.enabled}
                  onChange={(_, v) => update({ volume: Array.isArray(v) ? v[0] : v })} />
                <Button size='small' variant='outlined' disabled={!cfg.enabled} onClick={async () => { unlockAudio(); setBlocked(!(await beep(cfg.soundCrit, cfg.volume))) }} sx={{ whiteSpace: 'nowrap' }}>
                  {L.test}
                </Button>
              </Stack>
            </Box>
            <FormControlLabel disabled={!cfg.enabled}
              control={<Switch size='small' checked={!!cfg.notify} onChange={e => void setNotify(e.target.checked)} />}
              label={<Typography variant='body2'>{L.notify}</Typography>} />
            {cfg.enabled && cfg.notify && perm === 'denied' && <Alert severity='info' sx={{ py: 0 }}>{L.denied}</Alert>}
          </Stack>
          <Typography variant='caption' color='text.secondary' sx={{ display: 'block', mt: 1.5, lineHeight: 1.5 }}>{L.note}</Typography>
        </Box>
      </Popover>
    </>
  )
}
