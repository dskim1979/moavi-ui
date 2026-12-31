'use client'

import { useMemo, useState, type ComponentProps } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import TablePagination from '@mui/material/TablePagination'

import PlacementConstraintsCard from '@/components/automation/drs/PlacementConstraintsCard'
import type { AffinityRule, VMInfo } from '@/components/automation/drs/AffinityRulesManager'
import { pinnedReasonText } from '@/components/automation/drs/drsReason'
import { DrsDialog } from './DrsLayout'

// 기존 관리 화면에서 사용자가 직접 점검한 결과만, 동일한 규칙과 배치에 한해 사용한다.
export function useDrsRuleChecks(vms: VMInfo[]) {
  const locations = useMemo(() => new Map(vms.map(vm => [vm.connectionId + ':' + vm.vmid, vm.node])), [vms])
  const [results, setResults] = useState(new Map<string, { input: string; satisfied: boolean }>())
  const key = (rule: AffinityRule) => JSON.stringify([rule.connectionId, rule.id])
  const input = (rule: AffinityRule) => {
    const nodes = rule.vmids.map(id => locations.get(rule.connectionId + ':' + id))
    if (!nodes.length || nodes.some(n => !n)) return null
    return JSON.stringify([rule.type, rule.vmids, rule.nodes, rule.enabled, rule.required, nodes])
  }
  return {
    record(rule: AffinityRule, satisfied: boolean) {
      const snapshot = input(rule)
      if (snapshot) setResults(prev => new Map(prev).set(key(rule), { input: snapshot, satisfied }))
    },
    result(rule: AffinityRule) {
      const saved = results.get(key(rule))
      return saved && saved.input === input(rule) ? saved.satisfied : undefined
    },
  }
}

type Props = ComponentProps<typeof PlacementConstraintsCard> & {
  rules: AffinityRule[]
  vms: VMInfo[]
  checked: (rule: AffinityRule) => boolean | undefined
  loading: boolean
  error: boolean
  open: boolean
  onOpen: (open: boolean) => void
  onRules: () => void
}

type Row = {
  id: string; icon: string; color: string; kind: string; guests: string; condition: string; state: string; tone: string
}

export function DrsPlacement({ rules, vms, checked, open, onOpen, onRules, loading, error, ...report }: Props) {
  const t = useTranslations('drsPlacement')
  const common = useTranslations()
  const page = useTranslations('drsPage')
  const ko = useLocale() === 'ko'
  const [index, setIndex] = useState(0)
  const [size, setSize] = useState(20)
  const { pinnedGuests, restrictedGuests = [], excludedGuests = [], balancingDomains } = report
  const names = new Map(vms.map(vm => [vm.vmid, vm.name]))
  const active = rules.filter(rule => rule.enabled)
  const constrained = new Set(restrictedGuests.map(g => g.vmid))
  const pinned = new Set([...pinnedGuests.map(g => g.vmid), ...restrictedGuests.filter(g => g.nodes.length === 1).map(g => g.vmid)])
  const rows: Row[] = []
  for (const rule of active) {
    const fixed = rule.type === 'node-affinity'
    const together = rule.type === 'affinity'
    const result = checked(rule)
    // 풀·태그로 만든 규칙인데 지금 그 안에 VM 이 없으면 점검할 대상이 없다('미점검'이 아님)
    const none = !rule.vmids.length
    rows.push({
      id: 'rule-' + rule.id, icon: fixed ? 'ri-lock-line' : 'ri-node-tree', color: fixed ? 'blue' : 'violet',
      kind: t(fixed ? 'fixed' : together ? 'together' : 'apart'),
      guests: none ? (ko ? `${rule.name} · VM 없음` : `${rule.name} · no VMs`) : rule.vmids.map(id => names.get(id) || '#' + id).join(' · '),
      condition: fixed ? t('allowed', { nodes: rule.nodes.join(', ') || '—' }) : page(together ? 'affinityDesc' : 'antiAffinityDesc'),
      state: none ? (ko ? '대상 없음' : 'No VMs') : t(result == null ? 'unchecked' : result ? 'ok' : 'violation'),
      tone: none || result == null ? 'low' : result ? 'teal' : 'critical',
    })
  }
  for (const g of restrictedGuests) {
    const kinds = new Set(g.limits.map(l => l.kind))
    const storage = kinds.has('storage')
    const network = kinds.has('network')
    rows.push({
      id: 'limit-' + g.vmid, icon: storage ? 'ri-hard-drive-2-line' : 'ri-git-branch-line', color: 'amber',
      kind: [network && t('network'), storage && t('storage')].filter(Boolean).join(' · ') || t('limit'),
      guests: g.name || '#' + g.vmid,
      condition: g.limits.map(l => {
        const params = { resource: l.resource, zone: l.zone || '', nodes: l.nodes.join(', ') }
        return page(l.kind === 'storage' ? 'limitStorage' : l.zone ? 'limitVnet' : 'limitBridge', params)
      }).join(' · ') || t('allowed', { nodes: g.nodes.join(', ') || '—' }),
      state: t(pinned.has(g.vmid) ? 'pinned' : 'limit'), tone: pinned.has(g.vmid) ? 'amber' : 'low',
    })
  }
  for (const g of pinnedGuests) {
    if (constrained.has(g.vmid)) continue
    constrained.add(g.vmid)
    rows.push({ id: 'pin-' + g.vmid, icon: 'ri-lock-line', color: 'amber', kind: t('limit'),
      guests: g.name || '#' + g.vmid, condition: pinnedReasonText(g, common), state: t('pinned'), tone: 'amber' })
  }
  for (const g of excludedGuests) {
    rows.push({ id: 'exclude-' + g.vmid + '-' + g.reason, icon: 'ri-filter-line', color: 'low', kind: t('exclude'),
      guests: g.name || '#' + g.vmid,
      condition: g.reason === 'tag' ? page('excludedTagShort', { tag: g.detail || 'moavi_ignore' })
        : g.reason === 'local_disks' ? page('excludedLocalDisksShort', { storages: g.detail || '' }) : page('excludedGuestTypeShort'),
      state: t('ignored'), tone: 'low' })
  }
  const current = Math.min(index, Math.max(0, Math.ceil(rows.length / size) - 1))
  const hasReport = !!(balancingDomains.length || constrained.size || excludedGuests.length)
  const title = common('drsOverview.constraints')
  const rulesButton = <button className="da-link" onClick={() => { onOpen(false); onRules() }}>
    <i className="ri-links-line" />{t('rules')}
  </button>
  return <section id="drs-placement" tabIndex={-1}>
    <div className="da-head">
      <i className="ri-git-branch-line" /><h3>{title}</h3>
      {error ? <small role="alert">{t('error')}</small> : loading ? <small>{common('common.loading')}</small> :
        <small>{t('required', { n: active.filter(r => r.required).length })} · {t('limited', { n: constrained.size })} · {t('excluded', { n: new Set(excludedGuests.map(g => g.vmid)).size })}</small>}
      {rulesButton}
    </div>
    {rows.length > 0 ? <table className="da-table da-placement-table">
      <thead><tr><th>{t('kind')}</th><th>{t('guest')}</th><th>{t('condition')}</th><th>{page('historyStatusLabel')}</th></tr></thead>
      <tbody>{rows.slice(current * size, (current + 1) * size).map(row =>
        <tr key={row.id}>
          <td><strong className={row.color}><i className={row.icon} />{row.kind}</strong></td>
          <td>{row.guests}</td><td>{row.condition}</td><td><span className={'da-chip ' + row.tone}>{row.state}</span></td>
        </tr>)}</tbody>
    </table> : !loading && !error && <small>{t('empty')}</small>}
    {rows.length > 20 && <TablePagination component="div" count={rows.length} page={current} rowsPerPage={size}
      rowsPerPageOptions={[20, 50, 100]} labelRowsPerPage={common('common.rowsPerPage')}
      labelDisplayedRows={({ count, from, to }) => page('historyDisplayedRows', { count, from, to })}
      onPageChange={(_, next) => setIndex(next)}
      onRowsPerPageChange={e => { setSize(Number(e.target.value)); setIndex(0) }} />}
    <div className="da-inline da-placement-foot">
      {!loading && !error && <small>{t('counts', { n: balancingDomains.length, pinned: pinned.size })}</small>}
      <button className="da-link" onClick={() => onOpen(true)}><i className="ri-arrow-right-line" />{common('drsDetail.limits')}</button>
    </div>
    <DrsDialog open={open} title={title} icon="ri-git-branch-line" width={1080} onClose={() => onOpen(false)}>
      <div className="da-constraint-detail">
        {hasReport ? <PlacementConstraintsCard {...report} detail /> :
          <div className="da-pad">{error ? t('error') : loading ? common('common.loading') : t('empty')}</div>}
      </div>
      <div className="da-footer">{rulesButton}</div>
    </DrsDialog>
  </section>
}
