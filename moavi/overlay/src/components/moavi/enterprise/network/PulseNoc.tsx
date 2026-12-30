'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Box, Modal, ThemeProvider, createTheme } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import { formatDate, formatTime } from '@/lib/i18n/date'
import { KST_TZ } from '@/lib/i18n/kst'
import { flowTime } from './flowTime'
import type { MapInput } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import type { PulseEnd, PulseKind, PulseLink, PulseModel } from './flowPulse'
import type { PulseText } from './MoaviFlowPulse'
import type { pulseLayout } from './pulseLayout'
import type { PulseMetric } from './pulseVolume'
import type { useNocMode } from './useNocMode'
import PulseScene from './PulseScene'
import PulseViewport from './PulseViewport'
import { PulseScale, usePulseDescription } from './PulseScale'
import { useNocData, type NocContext } from './useNocData'

export type { NocContext }
type Props = {
  mode: ReturnType<typeof useNocMode>
  context: NocContext
  input: MapInput
  model: PulseModel
  layout: ReturnType<typeof pulseLayout>
  metric: PulseMetric
  L: PulseText
  colors: Record<PulseKind, string>
  endText: (e: PulseEnd) => string
  reduced: boolean
  paused: boolean
  pause: (v: boolean) => void
  filtered: boolean
}

const night = createTheme({ palette: { mode: 'dark' }, typography: { fontFamily: 'inherit' } })
const tones = ['#ff8194', '#ffc971', '#c3a5ff', '#78bcff']
const clock = (date: Date | number, seconds = true) => formatTime(date, 'en', {
  timeZone: KST_TZ, hourCycle: 'h23', hour: '2-digit', minute: '2-digit', second: seconds ? '2-digit' : undefined,
})

function Clock() {
  const locale = useLocale()
  const [time, setTime] = useState(() => new Date())
  useEffect(() => {
    const timer = setInterval(() => setTime(new Date()), 1000)
    return () => clearInterval(timer)
  }, [])
  return <><span>{formatDate(time, locale, { dateStyle: 'full', timeZone: KST_TZ })}</span>
    <strong style={{ fontSize: '1.48em' }}>{clock(time)}</strong></>
}

function Trend({ values, color, large = false }: { values: number[]; color: string; large?: boolean }) {
  const id = useId().replace(/:/g, '')
  const max = Math.max(1, ...values)
  const width = large ? 1200 : 100
  const points = values.map((v, i) => [values.length === 1 ? width : width * i / (values.length - 1), 37 - 34 * v / max])
  return <svg aria-hidden viewBox={'0 0 ' + width + ' 40'} preserveAspectRatio='none'
    style={{ width: large ? '100%' : '39%', height: large ? '100%' : '3.5vh', overflow: 'visible' }}>
    <defs><linearGradient id={id} x2='0' y2='1'>
      <stop stopColor={color} stopOpacity={.38}/><stop offset='1' stopColor={color} stopOpacity={.01}/>
    </linearGradient></defs>
    {large && [3, 20, 37].map(y => <path key={y} d={'M0 '+ y +'H1200'} stroke='#2a425e' strokeDasharray='3 4' vectorEffect='non-scaling-stroke'/>)}
    {points.length > 1 && <polygon points={'0,40 ' + points.join(' ') + ' ' + width + ',40'} fill={'url(#'+id+')'}/>}
    <polyline points={points.join(' ')} fill='none' stroke={color} strokeWidth={large ? 3 : 2} strokeLinejoin='round' vectorEffect='non-scaling-stroke'/>
    {points.map(([x,y],i) => <circle key={i} cx={x} cy={y} r={large ? 1.9 : 2} fill={color}/>)}
  </svg>
}

const style = {
  position: 'fixed', inset: 0, display: 'grid', gap: '1.1vh', p: '0 1.2vh 1.2vh', overflow: 'auto',
  bgcolor: '#071322', color: '#f1f6ff', colorScheme: 'dark', fontSize: 'clamp(14px, .98vw, 27px)', lineHeight: 1.35,
  fontVariantNumeric: 'tabular-nums', gridTemplateColumns: 'minmax(0, 1fr) max(326px, 25vw)',
  gridTemplateRows: 'max(52px, 6.7vh) minmax(540px, 1fr) max(120px, 16vh)', outline: 'none',
  '& .pane': { bgcolor: '#101f34', border: '1px solid #263c56', borderRadius: '12px', minWidth: 0, minHeight: 0, overflow: 'hidden' },
  '& .hdr': { display: 'flex', gap: '1em', alignItems: 'center', whiteSpace: 'nowrap', minWidth: 0 },
  '& strong': { fontSize: '1.14em', fontWeight: 700 },
  '& small': { fontSize: '.88em', color: '#afc5de' },
  '& .cut': { minWidth: 0, overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis' },
  '& button': { font: 'inherit', color: 'inherit', cursor: 'pointer', border: 0, background: 'none', padding: '.3em' },
  '& button:hover, & button:focus-visible': { bgcolor: '#234366', borderRadius: '5px' },
  '& :focus-visible': { outline: '2px solid #8cceff', outlineOffset: '-2px' },
  '& .record': { display: 'flex', alignItems: 'center', gap: '.75em', textAlign: 'left', width: '100%', fontSize: '.91em', borderTop: '1px solid #203651' },
  '& .noc-tools': { transition: 'opacity .2s' },
  '&[data-idle=true], &[data-idle=true] *': { cursor: 'none !important' },
  '&[data-idle=true] .noc-tools': { opacity: 0, pointerEvents: 'none' },
  '&[data-motion=true] .incoming': { animation: 'noc-new .45s ease-out' },
  '@keyframes noc-new': { from: { opacity: 0, transform: 'translateY(-12px)' }, to: { opacity: 1, transform: 'none' } },
  '@media(max-width:1000px)': {
    gridTemplateColumns: 'minmax(0,1fr)', gridTemplateRows: 'auto 550px 740px 160px',
    '& .hdr': { flexWrap: 'wrap', py: 1 },
  },
} as const

type Detail = { title: string; lines: string[] }

export default function PulseNoc({ mode, context, input, model, layout, metric, L, colors, endText, reduced, paused, pause, filtered }: Props) {
  const locale = useLocale()
  const t = useTranslations('pulseNoc')
  const describe = usePulseDescription(metric)
  const data = useNocData(context)
  const [detail, setDetail] = useState<Detail | null>(null)
  const [hover, setHover] = useState<string | null>(null)
  const [idle, setIdle] = useState(false)
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && !navigator.onLine)
  const cleared = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    let timer: number
    const wake = () => {
      clearTimeout(timer)
      setIdle(false)
      timer = window.setTimeout(() => { setIdle(true); setHover(null) }, 4200)
    }
    const online = () => setOffline(!navigator.onLine)
    wake()
    window.addEventListener('pointermove', wake)
    window.addEventListener('pointerdown', wake)
    window.addEventListener('keydown', wake, true)
    window.addEventListener('online', online)
    window.addEventListener('offline', online)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('pointerdown', wake)
      window.removeEventListener('keydown', wake, true)
      window.removeEventListener('online', online)
      window.removeEventListener('offline', online)
    }
  }, [])
  useEffect(() => { if (detail) cleared.current?.focus() }, [detail])

  const route = (l: PulseLink) => endText(l.from) + ' → ' + endText(l.to)
  const summary = (l: PulseLink) => [route(l), L.kind[l.kind], l.scan ? L.ports(l.services.length) : l.services.map(s => s.text).join(', '), describe(l)].join(' · ')
  const linkDetails = (id: string) => {
    const l = model.links.find(l => l.id === id)
    if (l) setDetail({ title: route(l), lines: [L.kind[l.kind], describe(l), l.services.map(s => s.text).join(', ')] })
  }
  const zoneDetails = (id: string) => {
    const z = model.zones.find(z => z.id === id)
    if (z) setDetail({ title: z.unzoned ? L.unzoned : z.name, lines: [z.unknown ? L.loadingVms : L.vms(z.vms.length), L.blockedBadge(z.blockedIn), ...z.vms.map(v => v.name + ' · ' + v.ip)] })
  }
  const vmDetails = (key: string) => {
    const z = model.zones.find(z => z.vms.some(v => v.key === key))
    const vm = z?.vms.find(v => v.key === key)
    if (vm && z) setDetail({ title: vm.name, lines: [z.unzoned ? L.unzoned : z.name, vm.ip,
      ...model.links.filter(l => l.fromVms.includes(key) || l.toVms.includes(key)).map(summary)] })
  }
  const alerts = [...model.links.filter(l => l.scan).map(l => ({ id: l.id, title: t('scan'), text: route(l) + ' · ' + L.ports(l.services.length), click: () => linkDetails(l.id) })),
    ...data.alerts.map(a => {
      const title = t(a.kind)
      const text = [a.who, a.target, a.service].filter(Boolean).join(' · ')
      return { id: a.id, title, text, click: () => setDetail({ title, lines: [text, a.srcIp, a.bytes != null ? a.bytes.toLocaleString(locale) + ' B' : ''].filter(Boolean) as string[] }) }
    })]
  const muted = reduced || paused
  const active = (l: PulseLink) => !hover || hover === 'link:' + l.id || [l.from,l.to].some(e => hover === (e.zone ? 'zone:' + e.zone : 'end:' + e.kind))
    || (hover.startsWith('vm:') && [...l.fromVms,...l.toVms].includes(hover.slice(3)))
  const state = offline ? 'offline' : data.failed ? 'partial' : 'live'
  const clear = () => setDetail(null)
  return <ThemeProvider theme={night}>
    <Modal open onClose={mode.close} aria-label={t('title')}>
      <Box role='dialog' aria-modal='true' aria-label={t('title')} data-testid='pulse-noc' data-idle={idle} data-motion={!muted} sx={style}>
        <div className='hdr' style={{ gridColumn: '1/-1', padding: '0 .6em' }}>
          <img src='/images/proxcenter-logo-dark.svg' alt='MOAVI' style={{ height: '2em' }}/>
          <strong>{t('title')}</strong>
          <span className='cut' title={context.name} style={{ flex: 1 }}>{context.name || '—'}</span>
          <span style={{ color: state === 'live' ? '#5dedce' : tones[1] }}>● {t(state)}</span>
          <span style={{ color: data.firewall === 'enabled' ? '#5dedce' : tones[1] }}>{t(data.firewall)}</span>
          <Clock/>
          <div className='noc-tools'>
            {!mode.fullscreen && <button onClick={mode.enter} aria-label={t('enter')} title={t('enter')}><i className='ri-fullscreen-line'/></button>}
            <button onClick={mode.close} aria-label={t('exit')} title={t('exit')}><i className='ri-close-line'/></button>
          </div>
        </div>
        <div className='pane' style={{ display: 'flex', flexDirection: 'column', position: 'relative' }}>
          <div className='hdr' style={{ padding: '.85em 1em' }}>
            <strong>{t('zones')}</strong><small>{L.zones(input.zones.length)} · {L.lines(layout.routes.length)}</small>
            {filtered && <small>{t('scope')}</small>}
            <span style={{ flex: 1 }}/>
            {(['allowed','blocked','unprotected'] as const).map((k,i) => <span key={k} style={{ color: ['#85c1ff',tones[0],tones[1]][i] }}>
              {['→','×','┄'][i]} {L.kind[k]}</span>)}
          </div>
          {(mode.denied || context.partial || context.mapError) && <div role='status' style={{ color: tones[1], padding: '.3em 1em' }}>
            {[mode.denied && t('denied'), context.partial && t('limited'), context.mapError && t('partial')].filter(Boolean).join(' · ')}
          </div>}
          <PulseViewport full layout={layout} colors={colors} clear={clear}
            legend={<PulseScale metric={metric}/>} tools={reduced ? null : <button onClick={() => pause(!paused)} aria-label={paused ? L.play : L.pause}>
              <i className={paused ? 'ri-play-line' : 'ri-pause-line'}/></button>}>
            <PulseScene noc layout={layout} input={input} model={model} colors={colors} L={L} focus={hover} hover={setHover}
              active={active} selected={null} zoneOnly={null} select={linkDetails} selectZone={zoneDetails} selectVm={vmDetails}
              isolate={clear} expand={zoneDetails} still={muted} metric={metric} describe={summary} tooltip={l => idle ? null : summary(l)}/>
          </PulseViewport>
          {!layout.routes.length && <div role='status' style={{ position: 'absolute', top: '15%', width: '100%', textAlign: 'center', pointerEvents: 'none' }}>
            {context.mapError ? t('error') : context.loading ? t('loading') : filtered ? L.noFlowShown : t('empty')}
          </div>}
          {detail && <Box className='pane' sx={{ position: 'absolute', right: 14, top: '10%', width: 'min(420px,90%)', maxHeight: '75%', overflowY: 'auto !important', boxShadow: 12, p: 2, overflowWrap: 'anywhere' }}>
            <button ref={cleared} aria-label={t('clear')} onClick={clear} style={{ float: 'right' }}>×</button>
            <small>{t('details')} · {t('readOnly')}</small>
            <h3>{detail.title}</h3>
            {detail.lines.map((s,i) => <p key={i}>{s}</p>)}
          </Box>}
        </div>
        <div style={{ display: 'grid', gap: '1.1vh', gridTemplateRows: '26% minmax(0,1fr) 20%', minHeight: 0 }}>
          <div className='pane' style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
            {data.metrics.map(({ label, value, series, state }, i) => <div key={label}
              title={value == null ? t(state) : t(label === 'blocked' ? 'hour' : 'sample')}
              style={{ padding: '.5vh 1vw', display: 'grid', alignContent: 'center', border: '1px solid #1e324c' }}>
              <span>{t(label)}</span>
              <div className='hdr' style={{ justifyContent: 'space-between', gap: 4, color: tones[i] }}>
                <b className='cut' style={{ fontSize: 'min(2.3vw, 4.8vh)' }}>{value?.toLocaleString(locale) ?? '—'}</b>
                {series.length > 1 && <Trend color={tones[i]} values={series}/>}
              </div>
            </div>)}
          </div>
          <div className='pane' style={{ display: 'flex', flexDirection: 'column', padding: '.75em' }}>
            <div className='hdr' style={{ marginBottom: '.5em' }}><strong>{t('recent')}</strong><small>{t('ten')}</small></div>
            {!data.events.length && <small>{t(data.eventsState)}</small>}
            {data.events.map(e => <button className='record incoming' key={e.id} style={{ flex: '0 1 10%', minHeight: 0 }}
              onClick={() => setDetail({ title: e.route, lines: [flowTime(e.ts, locale), e.address, e.service] })}>
              <small>{clock(new Date(e.ts))}</small>
              <span className='cut' style={{ flex: 1 }}>{e.route}</span>
              <b style={{ color: tones[0], whiteSpace: 'nowrap' }}>{e.service}</b>
            </button>)}
          </div>
          <div className='pane' style={{ padding: '.75em', overflowY: 'auto' }}>
            <strong>{t('alerts')}</strong>
            {!alerts.length && <div><small>{t(data.anomalyState)}</small></div>}
            {alerts.map(a => <button key={a.id} className='record' onClick={a.click}>
              <b style={{ flexShrink: 0, color: tones[1] }}>{a.title}</b><span className='cut'>{a.text}</span>
            </button>)}
          </div>
        </div>
        <div className='pane' style={{ gridColumn: '1/-1', display: 'grid', gridTemplateRows: 'auto minmax(0,1fr) auto', gap: 5, padding: '.6em 1em' }}>
          <div className='hdr'><strong>{t('trend')}</strong><small>{t('hour')}</small>
            {data.trend && <b style={{ marginLeft: 'auto', color: tones[0] }}>{t('sum',{ n: data.trend.total.toLocaleString(locale) })}</b>}
          </div>
          {data.history.length ? <Trend large values={data.history} color={tones[0]}/> : <small>{t(data.historyState)}</small>}
          <div className='hdr' style={{ justifyContent: 'space-between', overflowX: 'auto' }}>
            {data.trend?.buckets.map(({ start, total }) => <small key={start} title={t('hits', { n: total })}>{clock(start, false)} · {total}</small>)}
          </div>
        </div>
      </Box>
    </Modal>
  </ThemeProvider>
}
