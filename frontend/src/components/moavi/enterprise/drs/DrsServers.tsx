'use client'

import { useTranslations } from 'next-intl'

import type { BalancingDomain } from '@/components/automation/drs/PlacementConstraintsCard'
import { DrsDialog, type DrsTarget } from './DrsLayout'
import type { DrsClusterIn, HostTile } from './drsModel'

export type ServerInfo = {
  cluster: DrsClusterIn & { pve_version?: string; summary?: { online_nodes?: number; running_vms?: number } | null }
  name: string
  excludedNodes?: string[]
  excludedCluster?: boolean
  mode: string
  domains: BalancingDomain[]
  recommendations: number
  onConstraints?: () => void
  jump: (target: DrsTarget) => void
  tiles: HostTile[]
}

export const percent = (v?: number | null) => v != null && Number.isFinite(v) ? Math.round(v) + '%' : '—'

export function DrsDetailHint({ name, tiles, total }: { name: string; tiles: HostTile[]; total?: number }) {
  const t = useTranslations('drsOverview')
  return <>{name} · {t('nodes', { n: tiles.length })} · {t('guests', { n: total ?? tiles.reduce((n, tile) => n + tile.vmCount, 0) })}</>
}

export function Average({ cluster }: Pick<ServerInfo, 'cluster'>) {
  const t = useTranslations('drsDetail')
  return <small>{t('average', { memory: percent(cluster.summary?.avg_memory_usage), cpu: percent(cluster.summary?.avg_cpu_usage) })}</small>
}

export function HostStatus({ tile, excluded, full }: { tile: HostTile; excluded: boolean; full?: boolean }) {
  const t = useTranslations('drsDetail')
  return <>
    {(!tile.online || !tile.status || full || !(tile.maintenance || excluded)) &&
      <span className={'da-chip ' + (!tile.status ? 'low' : tile.online ? 'teal' : 'critical')}>
        {!tile.status ? '—' : t(tile.online ? 'online' : 'offline')}
      </span>}
    {tile.maintenance && <span className="da-chip amber"><i className="ri-tools-line" />{t('maint')}</span>}
    {excluded && <span className="da-chip low"><i className="ri-filter-line" />{t('excluded')}</span>}
  </>
}

export function DrsServers({ info, close, onNode, onScore }: {
  info: ServerInfo; close: () => void; onNode: (node: string) => void; onScore: () => void
}) {
  const { cluster, tiles, name, mode, excludedCluster, excludedNodes, domains, recommendations, jump } = info
  const t = useTranslations('drsDetail')
  const o = useTranslations('drsOverview')
  const page = useTranslations('drsPage')
  const summary = cluster.summary
  const avg = summary?.avg_memory_usage
  const ordered = [...tiles].sort((a, b) => (b.memory ?? -1) - (a.memory ?? -1))
  const spread = ordered.length && ordered.every(tile => Number.isFinite(tile.memory)) ? ordered[0].memory - ordered[ordered.length - 1].memory : NaN
  const kinds = new Set(domains.flatMap(d => d.constraints || []))
  const widest = Math.max(...domains.map(d => d.nodes.length))
  const restricted = domains.filter(d => d.nodes.length < widest).reduce((n, d) => n + d.guests, 0)
  const go = (target: DrsTarget) => { close(); jump(target) }

  return <DrsDialog open title={o('servers')} icon="ri-server-line" width={920} onClose={close}>
    <div className="da-pad da-stack">
      <div className="da-inline">
        <strong>{name}</strong>{cluster.pve_version && <span>PVE {cluster.pve_version}</span>}
        <span className="da-chip blue">{o(mode)}</span>
        {excludedCluster && <strong>{o('excluded')}</strong>}
        {t('stats', { online: summary?.online_nodes ?? tiles.filter(n => n.status === 'online').length,
          running: summary?.running_vms ?? tiles.reduce((n, tile) => n + tile.running, 0) })}
      </div>
      <div className="da-inline"><Average cluster={cluster} />
        <small>{o('memSpread')} {Number.isFinite(spread) ? spread.toFixed(1) + o('pp') : '—'}</small>
      </div>
      {domains.length > 1 && kinds.size > 0 && <small>
        {kinds.has('network') && kinds.has('storage') ? page('placementConstrainedBoth')
          : kinds.has('network') ? page('placementConstrainedSdn') : page('placementConstrainedStorage')}
        {' · '}{t('domains', { count: domains.length, restricted })}
      </small>}
    </div>
    <div className="da-server-scroll" tabIndex={0}>
      <table className="da-table">
        <thead><tr><th>{page('colNode')}</th><th>{page('historyStatusLabel')}</th><th>{t('role')}</th>
          <th>{o('memory')}</th><th>CPU</th><th>{t('ratio')}</th></tr></thead>
        <tbody>{ordered.map(tile => {
          const excluded = !!excludedCluster || !!excludedNodes?.includes(tile.node)
          const diff = avg != null && tile.memory != null ? tile.memory - avg : NaN
          const role = excluded ? t('excluded') : tile.maintenance ? t('maint') : tile.status !== 'online' ? '—'
            : diff > 5 ? t('source') : diff < -5 ? t('target') : '—'
          return <tr key={tile.node}>
            <td><button className="da-link" onClick={() => onNode(tile.node)}>{tile.node}</button></td>
            <td><HostStatus full tile={tile} excluded={excluded} /></td><td>{role}</td>
            <td className="da-host-memory">{percent(tile.memory)}</td><td className="da-cpu">{percent(tile.cpu)}</td>
            <td>{tile.running} / {tile.vmCount}</td>
          </tr>
        })}</tbody>
      </table>
    </div>
    <div className="da-pad"><small>{t('roleHint')}</small></div>
    <div className="da-footer">
      {summary && <button className="da-link" onClick={onScore}>{t('scoreInfo')}</button>}
      <button className="da-link" onClick={() => { close(); info.onConstraints ? info.onConstraints() : jump('placement') }}>{t('limits')}</button>
      {recommendations > 0 && <button className="da-btn primary" onClick={() => go('moves')}>{t('recommendations', { n: recommendations })}</button>}
    </div>
  </DrsDialog>
}
