'use client'

import { useEffect, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { useMediaQuery } from '@mui/material'

import { DrsDialog, DrsFoldTools } from './DrsLayout'
import { DrsMaintenance, DrsScoreInfo } from './DrsInfo'
import { Average, DrsServers, HostStatus, percent, type ServerInfo } from './DrsServers'
import { drsTileLayout, type DrsMetric, type HostBlock } from './drsModel'

export interface MoaviDrsHostMapProps extends ServerInfo {
  metric: DrsMetric
  onMetric: (metric: DrsMetric) => void
  onOpenRec: (id: string) => void
}

export default function MoaviDrsHostMap(props: MoaviDrsHostMapProps) {
  const { tiles, cluster, metric, onMetric, onOpenRec, recommendations, jump } = props
  const t = useTranslations('drsDetail')
  const o = useTranslations('drsOverview')
  const inventory = useTranslations('inventory')
  const format = useFormatter()
  const [dialog, setDialog] = useState<'servers' | 'score' | null>(null)
  const [selected, setSelected] = useState<{ node: string; vmid?: number } | null>(null)
  const current = tiles.find(tile => tile.node === selected?.node)
  const byNode = new Map(tiles.map(tile => [tile.node, tile]))
  const guests = new Map(cluster.vms?.map(vm => [vm.vmid, vm]))
  const nodes = new Map(cluster.nodes?.map(node => [node.node, node]))
  const moves = tiles.flatMap(tile => tile.blocks.flatMap(b => (b.kind === 'incoming' ? [{ vmid: b.vmid, name: b.name, from: b.from, to: tile.node, rec: b.rec }] : [])))
  const numberOf = new Map(moves.map((m, i) => [m.rec, i + 1]))

  // 예측 계산은 공유하되, 용량이나 이동할 VM의 측정값이 없으면 0%로 표시하지 않는다.
  const unknown = new Set<string>()
  for (const move of moves) {
    const vm = guests.get(move.vmid)
    if (metric === 'memory' ? vm?.memory_used == null : vm?.cpu_usage == null || !vm.cpus) {
      unknown.add(move.from)
      unknown.add(move.to)
    }
  }
  const projected = (id: string) => {
    const node = nodes.get(id)
    if (unknown.has(id) || !node) return '—'
    if (metric === 'memory' ? !node.memory_total || node.memory_used == null : !node.cpu_cores || node.cpu_usage == null) return '—'
    return percent(byNode.get(id)?.usageAfter)
  }

  // 추천 이동 움직임 — 한 번에 한 대씩, 옮길 VM 이 새 서버 자리로 날아감. 목록에 마우스를 올리면 그 이동만 되풀이
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const [choice, setChoice] = useState<boolean | null>(null)
  const playing = choice ?? !reduced
  const [step, setStep] = useState(0)
  const [hover, setHover] = useState<string | null>(null)
  const wrap = useRef<HTMLDivElement | null>(null)
  const flyer = useRef<HTMLDivElement | null>(null)
  const hovered = hover ? moves.find(m => m.rec === hover) : undefined
  const active = hovered ?? (playing && moves.length ? moves[step % moves.length] : undefined)
  const activeRec = active?.rec
  const single = !!hovered || moves.length === 1

  useEffect(() => {
    const box = wrap.current, el = flyer.current
    if (!playing || !activeRec || !box || !el || typeof el.animate !== 'function') return
    let anim: Animation | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    const fly = () => {
      const find = (attr: string) => [...box.querySelectorAll<HTMLElement>(`[${attr}]`)].find(x => x.getAttribute(attr) === activeRec)
      const from = find('data-move-from'), to = find('data-move-to')
      if (from && to) {
        const o = box.getBoundingClientRect(), a = from.getBoundingClientRect(), b = to.getBoundingClientRect()
        const ax = a.left - o.left, ay = a.top - o.top, bx = b.left - o.left, by = b.top - o.top
        const at = (x: number, y: number, scale = 1) => `translate(${x}px, ${y}px) scale(${scale})`
        el.style.width = `${a.width}px`
        anim = el.animate([
          { transform: at(ax, ay), opacity: 0, offset: 0 },
          { transform: at(ax, ay, 1.12), opacity: 1, offset: 0.18, easing: 'ease-in-out' },
          { transform: at(bx, by, 1.12), opacity: 1, offset: 0.78 },
          { transform: at(bx, by), opacity: 1, offset: 0.9 },
          { transform: at(bx, by), opacity: 0, offset: 1 },
        ], { duration: 2400 })
        anim.onfinish = next
      } else timer = setTimeout(next, 2400)
    }
    const next = () => { timer = setTimeout(() => { if (single) fly(); else setStep(n => n + 1) }, 500) }
    fly()
    return () => { if (anim) { anim.onfinish = null; anim.cancel() } clearTimeout(timer) }
  }, [activeRec, single, step, playing, metric])

  // 실제로 마주 보는 두 블록 사이에만 연결선을 그린다. 줄바꿈·먼 경로는 번호로 연결한다.
  const [arrows, setArrows] = useState<Array<{ id: string; x: number; y: number; reverse: boolean }>>([])
  useEffect(() => {
    const box = wrap.current
    if (!box || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const rect = box.getBoundingClientRect()
      const sources = new Map([...box.querySelectorAll<HTMLElement>('[data-move-from]')]
        .map(el => [el.dataset.moveFrom, el.getBoundingClientRect()]))
      setArrows([...box.querySelectorAll<HTMLElement>('[data-move-to]')].flatMap(el => {
        const id = el.dataset.moveTo!
        const a = sources.get(id), b = el.getBoundingClientRect()
        if (!a) return []
        const reverse = a.left > b.left
        const left = reverse ? b.right : a.right
        const gap = (reverse ? a.left : b.left) - left
        const top = Math.max(a.top, b.top), bottom = Math.min(a.bottom, b.bottom)
        if (Math.abs(gap - 24) > 1 || bottom - top < 22) return []
        return [{ id, x: left - rect.left - 5, y: (top + bottom) / 2 - rect.top - 11, reverse }]
      }))
    }
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    box.querySelectorAll('.da-vm').forEach(el => observer.observe(el))
    return () => observer.disconnect()
  }, [tiles])

  const highlight = (id: string) => ({
    onMouseEnter: () => setHover(id), onMouseLeave: () => setHover(null),
    onFocus: () => setHover(id), onBlur: () => setHover(null),
  })
  const usage = (id: number, resource: DrsMetric) => {
    const vm = guests.get(id)
    if (!vm) return '—'
    if (resource === 'cpu') {
      if (vm.cpu_usage == null || vm.cpus == null) return '—'
      return t('cores', { n: format.number(vm.cpu_usage * vm.cpus / 100, { maximumFractionDigits: 2 }) })
    }
    if (vm.memory_used == null) return '—'
    const gib = vm.memory_used / 1024 ** 3
    return gib > 0 && gib < 1 ? format.number(Math.round(gib * 1024)) + ' MiB'
      : format.number(gib, { maximumFractionDigits: 2 }) + ' GiB'
  }
  const renderBlock = (node: string, b: HostBlock) => {
    const incoming = b.kind === 'incoming'
    const rec = b.kind === 'incoming' ? b.rec : b.moving
    const off = b.kind === 'vm' && !b.running
    const value = off ? t('off') : usage(b.vmid, metric)
    const note = b.kind === 'incoming' ? t('incoming', { from: b.from })
      : rec ? t('moving', { to: moves.find(m => m.rec === rec)?.to || '' }) : ''
    const title = [b.name, '#' + b.vmid, value, note].filter(Boolean).join(' · ')
    return <button key={rec || b.vmid} type="button" title={title} aria-label={title}
      className={'da-vm ' + (incoming ? 'incoming' : rec ? 'outgoing' : '') + (off ? ' off' : '')}
      style={{ flexGrow: b.size }} data-lit={!!rec && rec === activeRec}
      data-move-from={incoming ? undefined : rec} data-move-to={incoming ? rec : undefined}
      data-testid={incoming ? 'drs-incoming-' + b.vmid : rec ? 'drs-moving-' + b.vmid : undefined}
      {...(rec ? highlight(rec) : {})}
      onClick={() => rec ? onOpenRec(rec) : setSelected({ node, vmid: b.vmid })}>
      <b>{rec && <span>{numberOf.get(rec)}</span>}<strong>{b.name}</strong></b>
      <small>{value}</small>
    </button>
  }

  return <section id="drs-map" tabIndex={-1} data-testid="drs-host-map" aria-label={t('map')}>
    <DrsFoldTools>
      <Average cluster={cluster} />
      {recommendations > 0 && <button className="da-link" onClick={() => jump('moves')}>
        <i className="ri-arrow-up-line" />{t('recommendations', { n: recommendations })}
      </button>}
    </DrsFoldTools>
    <div className="da-head">
      <i className="ri-map-2-line" /><h3>{t('map')}</h3>
      <small className="da-size-key">{t('hint', { metric: o(metric) })}</small>
      <div className="da-end">
        {!!moves.length && <button className="da-link" onClick={() => setChoice(!playing)}>
          <i className={playing ? 'ri-pause-line' : 'ri-play-line'} />{t(playing ? 'pause' : 'play')}
        </button>}
        <div className="da-seg" role="group" aria-label={o('resource')}>
          {(['memory', 'cpu'] as const).map(m =>
            <button key={m} aria-pressed={metric === m} onClick={() => onMetric(m)}>{o(m)}</button>)}
        </div>
      </div>
    </div>
    <div className="da-hosts" ref={wrap}>
      {!tiles.length && <small>{t('missing')}</small>}
      {tiles.map(tile => {
        const { shown, hidden } = drsTileLayout(tile.blocks)
        const columns = [0, 1].map(i => shown.filter((_, j) => j % 2 === i).map(s => s.block))
        const excluded = !!props.excludedCluster || !!props.excludedNodes?.includes(tile.node)
        const open = () => setSelected({ node: tile.node })
        return <div className="da-host" key={tile.node} data-testid={'drs-host-' + tile.node}>
          <div className="da-host-head">
            <button className="da-host-name" title={tile.node} onClick={open}>
              <i className="ri-server-line" /><strong>{tile.node}</strong>
            </button>
            <HostStatus tile={tile} excluded={excluded} />
            <small>{t('counts', { n: tile.vmCount, running: tile.running })}</small>
          </div>
          <div className="da-measures">
            <span>{o('memory')} <b className="da-host-memory">{percent(tile.memory)}</b></span>
            <span>CPU <b className="da-cpu">{percent(tile.cpu)}</b></span>
          </div>
          <div className="da-blocks">
            {!shown.length && <small>{t(tile.vmCount || !cluster.vms ? 'missing' : 'empty')}</small>}
            {columns.map((col, i) => col.length > 0 && (
              <div key={i} style={{ flexGrow: col.reduce((sum, b) => sum + b.size, 0) }}>
                {col.map(b => renderBlock(tile.node, b))}
                {hidden > 0 && i === 1 && <button className="da-vm da-more" onClick={open}>+{hidden}</button>}
              </div>
            ))}
          </div>
        </div>
      })}
      {arrows.map(a => <svg key={a.id} className="da-map-arrow" width="34" height="22" aria-hidden="true"
        style={{ left: a.x, top: a.y, transform: a.reverse ? 'scaleX(-1)' : undefined }}>
        <path d="M2 11H31M24 4L31 11 24 18" stroke="var(--paper)" strokeWidth="6" fill="none" />
        <path d="M2 11H31M24 4L31 11 24 18" stroke="var(--teal)" strokeWidth="2.5" fill="none" />
        <circle cx="3" cy="11" r="3" fill="var(--blue)" />
      </svg>)}
      <div ref={flyer} className="da-flyer" aria-hidden="true" data-testid="drs-map-flyer">{playing && active?.name}</div>
    </div>
    <div className="da-map-foot">
      {!!moves.length && <div className="da-map-routes" data-testid="drs-map-moves">
        {moves.map(m => <button key={m.rec} className="da-map-route" data-lit={activeRec === m.rec}
          {...highlight(m.rec)} onClick={() => onOpenRec(m.rec)}>
          <b className="da-host-memory">{numberOf.get(m.rec)}</b>{m.name}
          <small>{t('after', { metric: o(metric) })}</small>
          {m.from} <b className="da-host-memory">{projected(m.from)}</b>
          <i className="ri-arrow-right-line" />{m.to} <b className="da-cpu">{projected(m.to)}</b>
          <i className="ri-arrow-right-s-line" />
        </button>)}
      </div>}
      {!!moves.length && <small className="da-ghost">{t('ghost')}</small>}
      <div className="da-end">
        <DrsMaintenance tiles={tiles} />
        <button className="da-link" onClick={() => setDialog('servers')}><i className="ri-server-line" />{o('servers')}</button>
      </div>
    </div>
    {dialog === 'servers' && <DrsServers info={props} onNode={node => setSelected({ node })}
      close={() => setDialog(null)} onScore={() => setDialog('score')} />}
    {dialog === 'score' && <DrsScoreInfo cluster={cluster} close={() => setDialog(null)} trend={() => jump('trend')} />}
    {current && <DrsDialog open title={current.node} icon="ri-server-line" onClose={() => setSelected(null)} width={680}>
      <div className="da-pad da-stack">
        <strong>{t('counts', { n: current.vmCount, running: current.running })}</strong>
        {!current.blocks.some(b => b.kind === 'vm') && t(current.vmCount || !cluster.vms ? 'missing' : 'empty')}
        <table className="da-table"><thead><tr><th>VM</th><th>{o('memory')}</th><th>CPU</th></tr></thead>
          <tbody>{current.blocks.map(b => b.kind === 'vm' && <tr key={b.vmid} data-lit={selected?.vmid === b.vmid}>
            <td>{b.name} <small>#{b.vmid}</small> · {b.running ? inventory('running') : t('off')}
              {b.moving && <button className="da-link" onClick={() => { setSelected(null); setDialog(null); onOpenRec(b.moving!) }}>
                {o('detailTitle')} {numberOf.get(b.moving)}</button>}
            </td>
            <td>{usage(b.vmid, 'memory')}</td><td>{usage(b.vmid, 'cpu')}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </DrsDialog>}
  </section>
}
