import { useEffect, useId, useMemo, useState } from 'react'
import { Dialog, DialogContent, DialogTitle, IconButton, useTheme } from '@mui/material'
import { useLocale, useTranslations } from 'next-intl'
import useSWR from 'swr'
import {
  buildEndpointIndex,
  endpointLabel,
  endpointMatches,
  normalizeQuery,
  type IPPair,
} from '@/app/(dashboard)/automation/network/components/flows/flowSearch'
import { bareIp } from '@/app/(dashboard)/automation/network/components/microseg/zoneGraph'
import { serviceLabel, serviceTitle } from '@/lib/network/serviceNames'
import { formatBytes } from '@/utils/format'
import { pairKey, type Anomaly } from '../traffic/anomalyModel'
import { combine, isMulticast, type Endpoint, type paths, type Guest } from './model'
import { unionPairs } from './sankeyFlows'
import { Icon } from './Elements'

type Choice = { ip: string; name?: string; vmid?: number; bytes: number; byIP: boolean }
type Graph = ReturnType<typeof paths>
const empty: IPPair[] = []
export const FLOW_WINDOW = 3600
const MAX_PAIRS = 1000

// 지도와 같은 최근 1시간을 조회한다. 서버가 상한을 적용하기 전에 검색하므로 소량 경로도 찾을 수 있다.
async function readMatches(url: string): Promise<IPPair[]> {
  const res = await fetch(url)
  if (!res.ok) throw Error(String(res.status))
  const data = await res.json()
  if (!Array.isArray(data)) throw Error('sFlow')
  return data
}
const label = (item: Choice) => (item.byIP ? item.ip : item.name || 'VM ' + item.vmid)

export function useFlowSearch({
  connection,
  licensed,
  vm,
  graph,
  issues,
  volume,
  trafficLoading,
  trafficFailed,
}: {
  connection: string
  licensed: boolean
  vm: Guest[]
  graph: Graph
  issues: Anomaly[]
  volume: boolean
  trafficLoading?: boolean
  trafficFailed?: boolean
}) {
  const t = useTranslations('networkOne')
  const [input, setInput] = useState('')
  const [opening, setOpening] = useState(false)
  const [picked, setPicked] = useState<Choice>()
  const [highlight, setHighlight] = useState(false)
  const [query, setQuery] = useState('')
  const q = normalizeQuery(input)
  useEffect(() => {
    const timer = setTimeout(() => setQuery(q), 300)
    return () => clearTimeout(timer)
  }, [q])
  const enabled = !!connection && licensed
  const params = new URLSearchParams({
    endpoint: 'ip-pairs',
    n: String(MAX_PAIRS),
    window: String(FLOW_WINDOW),
    connection_id: connection,
    q: query,
  })
  const more = useSWR(enabled && q && q === query ? '/api/v1/orchestrator/sflow?' + params : null, readMatches, {
    refreshInterval: 60000,
    revalidateOnFocus: false,
  })
  const pairs = useMemo(() => unionPairs(graph.pairs, more.data || empty), [graph.pairs, more.data])
  const index = useMemo(() => {
    const byIp = buildEndpointIndex(pairs)
    const ids = new Map(vm.filter((g) => g.connectionId === connection).map((g) => [g.vmid, g]))
    for (const g of ids.values())
      for (const ip of g.ips || []) {
        const addr = bareIp(ip)
        if (!byIp.has(addr) && graph.byIP.get(connection + '|' + addr)?.key === g.key) byIp.set(addr, { vmid: g.vmid, name: g.name })
      }
    for (const info of byIp.values()) if (!info.name && info.vmid) info.name = ids.get(info.vmid)?.name
    return byIp
  }, [pairs, graph, vm, connection])
  const vmNames = useMemo(() => {
    const names = new Map<string, string>()
    for (const info of index.values()) {
      if (info.vmid) names.set('vm:' + info.vmid, graph.byVM.get(info.vmid)?.name || info.name || 'VM ' + info.vmid)
    }
    return names
  }, [index, graph.byVM])
  const vmKey = (ip: string, id?: number) => {
    const vmid = id || index.get(ip)?.vmid
    return vmid ? 'vm:' + vmid : ip
  }
  const endpoint = (ip: string, vmid?: number, name?: string) =>
    isMulticast(ip) ? t('multicast', { ip }) : !vmid && ip ? t('externalHost', { ip }) : name || ip
  const nodeName = (key: string) => vmNames.get(key) || endpoint(key, index.get(key)?.vmid)
  const matches = (ip: string, id?: number, name?: string) => {
    if (!q) return false
    const info = index.get(ip)
    if (picked) return picked.byIP ? ip === picked.ip : (id || info?.vmid) === picked.vmid
    return (
      endpointMatches(ip.toLowerCase(), { vmid: id || info?.vmid, name: name || info?.name }, q) ||
      !!info?.name?.toLowerCase().includes(q)
    )
  }
  const pairMatches = (p: IPPair) => matches(p.src_ip, p.src_vmid, p.src_name) || matches(p.dst_ip, p.dst_vmid, p.dst_name)
  const mapMatches = (e: Endpoint) => (!e.guest || e.guest.connectionId === connection) && matches(e.ip, e.vmid, e.name)
  const options = useMemo(() => {
    if (!q) return []
    const weights = new Map<string, number>()
    for (const p of pairs) for (const ip of [p.src_ip, p.dst_ip]) weights.set(ip, (weights.get(ip) || 0) + p.bytes)
    for (const r of graph.logs) for (const e of [r.from, r.to]) if (!volume && !weights.has(e.ip)) weights.set(e.ip, 0)
    const found = new Map<string, Choice>()
    for (const ip of new Set([...weights.keys(), ...index.keys()])) {
      const info = index.get(ip)
      if (!endpointMatches(ip.toLowerCase(), info, q)) continue
      const bytes = weights.get(ip) || 0
      const byIP = ip.toLowerCase().includes(q) || !info?.vmid || !info.name
      const key = byIP ? ip : 'vm:' + info.vmid
      const prev = found.get(key)
      if (prev) prev.bytes += bytes
      else found.set(key, { ...info, ip, byIP, bytes })
    }
    return [...found.values()]
      .sort((a, b) => Number(label(b).toLowerCase() === q) - Number(label(a).toLowerCase() === q) || b.bytes - a.bytes)
      .slice(0, 8)
  }, [q, pairs, index, graph.logs, volume])
  const keys = useMemo(() => new Set(issues.filter((a) => a.kind !== 'new' && a.kind !== 'drop').flatMap((a) => a.pairKeys)), [issues])
  const matched = q ? pairs.filter(pairMatches) : []
  const routes =
    !q || volume
      ? graph.vm
      : combine([...matched.map(graph.sampleOf), ...graph.logs.filter((r) => mapMatches(r.from) || mapMatches(r.to))])
  const choose = (value?: Choice) => {
    setOpening(!!value)
    setPicked(value)
    setInput(value ? label(value) : '')
    setHighlight(false)
  }
  return {
    index,
    pairs,
    keys,
    q,
    input,
    options,
    choose,
    opening,
    setOpening,
    picked,
    highlight,
    setHighlight,
    type: (value: string) => {
      setOpening(false)
      setPicked(undefined)
      setInput(value)
      setHighlight(false)
    },
    matches,
    pairMatches,
    matched,
    routes,
    loading: enabled && (trafficLoading || (!!q && (query !== q || more.isLoading))),
    limited: more.data?.length >= MAX_PAIRS || graph.pairs.length >= MAX_PAIRS,
    failed: !!(trafficFailed || (q && more.error)),
    endpoint,
    nodeName,
    vmKey,
    name: (ip: string) => endpoint(ip, index.get(ip)?.vmid, endpointLabel(ip, index.get(ip))),
  }
}
export type Search = ReturnType<typeof useFlowSearch>

export function FlowSearch({ search }: { search: Search }) {
  const t = useTranslations('networkOne'),
    f = useTranslations('networkFlows'),
    v = useTranslations('networkView')
  const [show, setShow] = useState(false)
  const [active, setActive] = useState(-1)
  const uid = useId()
  const visible = !!(show && search.options.length && !search.picked)
  const select = (item: Choice) => {
    setShow(false)
    setActive(-1)
    search.choose(item)
  }
  return (
    <div
      className='flow-search'
      onBlur={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) setShow(false)
      }}
    >
      <Icon name='search' />
      <input
        role='combobox'
        aria-autocomplete='list'
        aria-controls={visible ? uid : undefined}
        aria-expanded={visible}
        aria-activedescendant={visible && active >= 0 ? uid + '-' + active : undefined}
        autoComplete='off'
        aria-label={t('findVM')}
        placeholder={t('findVM')}
        title={f('searchEnterHint')}
        value={search.input}
        onFocus={() => setShow(!search.picked)}
        onChange={(e) => {
          search.type(e.target.value)
          setShow(true)
          setActive(-1)
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return
          if (e.key === 'Escape') {
            setShow(false)
            setActive(-1)
          }
          if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && search.options.length) {
            e.preventDefault()
            setShow(true)
            const n = search.options.length
            const next = e.key === 'ArrowDown' ? (active + 1) % n : active <= 0 ? n - 1 : active - 1
            setActive(next)
            document.getElementById(uid + '-' + next)?.scrollIntoView?.({ block: 'nearest' })
          }
          if (e.key === 'Enter') {
            e.preventDefault()
            const best = visible && active >= 0 ? search.options[active] : search.picked || search.options[0]
            if (best) select(best)
          }
        }}
      />
      {search.input && (
        <button
          className='iconbtn'
          aria-label={v('clear')}
          onClick={() => {
            search.choose()
            setShow(false)
          }}
        >
          <Icon name='close' />
        </button>
      )}
      {visible && (
        <div id={uid} role='listbox' className='results'>
          {search.options.map((item, i) => (
            <button
              type='button'
              key={item.ip}
              role='option'
              id={uid + '-' + i}
              tabIndex={-1}
              aria-selected={active === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => select(item)}
            >
              <span className='clip'>{item.name || (item.vmid ? 'VM ' + item.vmid : item.ip)}</span>
              {item.vmid && <small>{item.ip}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export type TrafficDetail = { title: string; pairs: IPPair[]; total?: number; endpoint?: (ip: string) => boolean }
// 개수와 Enter 상세에 같은 범례를 적용한다. 자동 완성 후보는 숨긴 종류와 무관하게 유지한다.
export function SearchStatus({
  search,
  pairs,
  onDetail,
  matches,
  samples = true,
  openRoute,
}: {
  search: Search
  pairs: IPPair[]
  onDetail: (detail: TrafficDetail) => void
  matches: number
  samples?: boolean
  openRoute?: () => void
}) {
  const t = useTranslations('networkOne'),
    f = useTranslations('networkFlows'),
    read = useTranslations('networkRead')
  const showDetail = () => {
    if (pairs.length) onDetail({ title: search.input, pairs, endpoint: search.matches })
    else openRoute?.()
  }
  useEffect(() => {
    if (!search.opening || search.loading) return
    search.setOpening(false)
    if (!search.failed && search.q && matches) showDetail()
  }, [search.opening, search.loading, search.failed, search.q])
  if (!search.q) return null
  return (
    <div className='search-status between wrap'>
      <span role='status'>
        {samples && 'sFlow · '}
        <span>{search.failed ? read('traffic') : search.loading ? '…' : t('found', { n: matches })}</span>
        {search.limited ? ' · ' + t('atLimit') : ''}
      </span>
      {!openRoute && !search.picked && (
        <button className='link' aria-pressed={search.highlight} onClick={() => search.setHighlight(!search.highlight)}>
          {search.highlight ? f('searchFilter') : f('searchHighlight')}
        </button>
      )}
      {!search.failed && matches > 0 && (
        <button className='link end' onClick={showDetail}>
          {t('detail')}
        </button>
      )}
    </div>
  )
}

export function TrafficDetails({
  detail,
  search,
  close,
  unknown,
}: {
  detail: TrafficDetail
  search: Search
  close: () => void
  unknown: boolean
}) {
  const t = useTranslations('networkOne'),
    f = useTranslations('networkFlows'),
    b = useTranslations('networkBoard')
  const theme = useTheme(),
    locale = useLocale()
  const rows = detail.pairs
  const buckets = new Map<string, { sent: number; received: number; odd: boolean }>()
  let sent = 0,
    received = 0,
    packets = 0,
    bytes = 0
  for (const p of rows) {
    const svc = serviceLabel(p.protocol, p.dst_port)
    const item = buckets.get(svc) || { sent: 0, received: 0, odd: false }
    if (!detail.endpoint || detail.endpoint(p.src_ip)) {
      item.sent += p.bytes
      sent += p.bytes
    }
    if (!detail.endpoint || detail.endpoint(p.dst_ip)) {
      item.received += p.bytes
      received += p.bytes
    }
    item.odd ||= search.keys.has(pairKey(p))
    buckets.set(svc, item)
    packets += p.packets || 0
    bytes += p.bytes
  }
  const state = (odd: boolean) => (unknown ? t('detectionUnknown') : odd ? b('anomaly') : t('clean'))
  return (
    <Dialog open onClose={close} fullWidth maxWidth='md' aria-labelledby='traffic-detail'>
      <DialogTitle id='traffic-detail' sx={{ display: 'flex', alignItems: 'center', overflowWrap: 'anywhere', gap: 2 }}>
        {detail.title}
        <IconButton aria-label={t('back')} onClick={close} sx={{ ml: 'auto' }}>
          <Icon name='close' />
        </IconButton>
      </DialogTitle>
      <DialogContent className='moavi-net traffic-detail' data-theme={theme.palette.mode}>
        <div className='between wrap'>
          <b>
            {t('found', { n: rows.length })} · {formatBytes(bytes)} · {packets.toLocaleString(locale)} {f('packets')}
          </b>
          {detail.total ? (
            <span>
              {f('shareOfTotal')} {+((bytes * 100) / detail.total).toFixed(2)}%
            </span>
          ) : null}
          <small>
            {t('sampleScope')}
            {search.limited ? ' · ' + t('atLimit') : ''}
          </small>
        </div>
        {detail.endpoint && (
          <h3>
            {t('sent')} {formatBytes(sent)} · {t('received')} {formatBytes(received)}
          </h3>
        )}
        <table>
          <thead>
            <tr>
              <th>{f('application')}</th>
              <th>{t('sent')}</th>
              <th>{t('received')}</th>
              <th>{b('anomaly')}</th>
            </tr>
          </thead>
          <tbody>
            {[...buckets.entries()].map(([service, item]) => (
              <tr key={service}>
                <td>{service}</td>
                <td>{formatBytes(item.sent)}</td>
                <td>{formatBytes(item.received)}</td>
                <td className={item.odd ? 'red' : ''}>{state(item.odd)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <table>
          <thead>
            <tr>
              {['source', 'application', 'destination', 'volume', 'packets'].map((k) => (
                <th key={k}>{f(k)}</th>
              ))}
              <th>{b('anomaly')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p, i) => {
              const odd = search.keys.has(pairKey(p))
              return (
                <tr key={i}>
                  <td>{search.name(p.src_ip)}</td>
                  <td>{serviceTitle(p.protocol, p.dst_port)}</td>
                  <td>{search.name(p.dst_ip)}</td>
                  <td>{formatBytes(p.bytes)}</td>
                  <td>{p.packets?.toLocaleString(locale)}</td>
                  <td className={odd ? 'red' : ''}>{state(odd)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </DialogContent>
    </Dialog>
  )
}
