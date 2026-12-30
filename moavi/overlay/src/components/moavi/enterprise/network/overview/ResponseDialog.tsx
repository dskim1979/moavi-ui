import { useState } from 'react'
import { useTranslations } from 'next-intl'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { zoneEgress } from '@/lib/microseg/types'
import { useDialogAction } from '@/app/(dashboard)/automation/network/components/microseg/dialogParts'
import AssignGuestsDialog from '@/app/(dashboard)/automation/network/components/microseg/AssignGuestsDialog'
import ZoneEnforceDialog from '@/app/(dashboard)/automation/network/components/microseg/ZoneEnforceDialog'
import { applyAnomalyBlock, blockRuleOf } from '../traffic/MoaviAnomalyTab'
import type { Anomaly } from '../traffic/anomalyModel'
import { Icon, Arrow } from './Elements'
import { Modal, Evidence, type Edits } from './RuleDialog'
import { matchingRoutes, pathRule, planRule } from './rule'
import type { Guest, Route } from './model'

export type Action = 'blockIP' | 'isolate' | 'cut' | 'blockZone'
export type Response = { action: Action; issue: Anomaly; guest: Guest; route?: Route }
type Props = {
  response: Response
  current?: Anomaly
  connection: string
  policy: MicrosegPolicy
  vm: Guest[]
  samples: Route[]
  edits: Edits
  reload: () => Promise<unknown>
  close: () => void
  saved: () => void
  policyPage: () => void
  plan: () => void
  firewall: () => void
  success: () => void
  canWrite: boolean
}
export default function ResponseDialog(p: Props) {
  const t = useTranslations('networkOne'),
    b = useTranslations('networkBoard'),
    c = useTranslations('common')
  const { guest: g, route, action, issue } = p.response
  const { run, error, busy } = useDialogAction()
  const [version] = useState(p.policy.version)
  const [confirm, setConfirm] = useState(false)
  const [target, setTarget] = useState('')
  const zone = p.policy.zones.find((z) => z.id === g.zone)
  const latest = p.vm.find((v) => v.key === g.key)
  const fw = latest?.firewall
  const deny = blockRuleOf(issue)
  const cut = action === 'cut' && route ? pathRule(route, true) : null
  const remove = cut ? planRule(cut, p.policy, p.vm).remove : null
  const isolation = p.policy.zones.filter(
    (z) =>
      z.id !== g.zone &&
      z.enforcement === 'guest' &&
      z.isolate_members &&
      z.state === 'enforce' &&
      zoneEgress(z) === 'enforce' &&
      z.egress_mode === 'all' &&
      !p.policy.flows.some((f) => f.src_zone_id === z.id || f.dst_zone_id === z.id) &&
      !p.policy.exceptions.some(
        (e) => e.zone_id === z.id || e.sources.some((s) => s.vmid === g.vmid && e.connection_id === g.connectionId),
      ),
  )
  const chosen = isolation.find((z) => z.id === target)
  const same = (e: Route['from']) => e.key === g.key
  const rows = cut
    ? matchingRoutes(cut, p.samples)
    : p.samples.filter((r) =>
        action === 'blockZone'
          ? r.to.zone === zone?.id
          : action === 'blockIP'
            ? deny &&
              r.proto === deny.proto.toLowerCase() &&
              r.port === deny.dport &&
              (deny.type === 'out' ? same(r.from) && r.to.ip === deny.dest : same(r.to) && deny.source?.split(',').includes(r.from.ip))
            : same(r.from) || same(r.to),
      )
  const unchanged =
    version === p.policy.version &&
    p.canWrite &&
    g.connectionId === p.connection &&
    latest?.node === g.node &&
    latest?.zone === g.zone &&
    p.current?.vmid === g.vmid &&
    p.current.pairKeys.join(',') === issue.pairKeys.join(',')
  const off = fw !== true && ['blockIP', 'isolate'].includes(action)
  const direct = action === 'blockIP' && deny && deny.vmid === g.vmid && g.node
  const already = action === 'blockZone' && zone?.state === 'enforce'
  const save = async (review: boolean) => {
    if (!unchanged || off || busy) return
    if (direct) {
      const ok = await run(
        async () => {
          const result = await applyAnomalyBlock(deny, { conn: g.connectionId, node: g.node }, issue.kind)
          if (!result.ok) throw Error(result.why || t('failed'))
        },
        (e) => String(e),
      )
      if (ok) p.success()
    } else if (remove) {
      if (await run(() => p.edits.deleteFlow(remove))) {
        p.saved()
        if (review) p.plan()
      }
    } else setConfirm(true)
  }
  if (confirm && unchanged && !off && chosen && action === 'isolate')
    return (
      <AssignGuestsDialog
        open
        connectionId={p.connection}
        zone={chosen}
        policy={p.policy}
        reloadPolicy={p.reload}
        preselect={[g.key]}
        onClose={p.close}
        onAssigned={p.saved}
      />
    )
  if (confirm && unchanged && zone && action === 'blockZone')
    return (
      <ZoneEnforceDialog
        connectionId={p.connection}
        zone={zone}
        readyAfterHours={p.edits.readyAfterHours}
        pending={p.edits.pendingChanges.pending}
        pendingCount={p.edits.pendingChanges.count}
        onViewPlan={p.plan}
        onCancel={p.close}
        onConfirm={async () => {
          await p.edits.setZoneState(zone, 'enforce')
          p.close()
        }}
      />
    )
  const supported = direct || remove || (action === 'isolate' && isolation.length) || (action === 'blockZone' && zone && !already)
  const footer = (
    <>
      <button className='btn' disabled={busy} onClick={p.close}>
        {c('cancel')}
      </button>
      <div className='grow' />
      {off ? (
        <button className='btn primary' onClick={p.firewall}>
          {t('firewall')}
        </button>
      ) : !supported ? (
        <button className='btn primary' onClick={p.policyPage}>
          {t('policy')}
        </button>
      ) : (
        <>
          {remove && (
            <button className='btn' disabled={!unchanged || busy} onClick={() => save(false)}>
              {t('draft')}
            </button>
          )}
          <button className='btn urgent' disabled={!unchanged || busy || (action === 'isolate' && !chosen)} onClick={() => save(true)}>
            {t(direct ? 'applyNow' : remove ? 'saveReview' : action === 'isolate' ? 'assign' : 'confirmZone')}
          </button>
        </>
      )}
    </>
  )
  return (
    <Modal title={t(action) + ' · ' + t('confirm')} close={p.close} busy={busy} footer={footer}>
      <div className='summaryline'>
        <div className='between'>
          <span>{t('target')}</span>
          <b>
            {action === 'blockIP' ? (
              <>
                {deny?.type === 'in' ? deny.source : deny?.dest} · {deny?.proto}/{deny?.dport} ·{' '}
                {b(deny?.type === 'in' ? 'inbound' : 'outbound')}
              </>
            ) : cut ? (
              <>
                {zone?.name} <Arrow /> {p.policy.zones.find((z) => z.id === route.to.zone)?.name || route.to.ip} · {cut.proto}/
                {cut.port}
              </>
            ) : action === 'blockZone' ? (
              zone?.name
            ) : (
              g.name
            )}
          </b>
        </div>
        <div className='between'>
          <span>{t('issue')}</span>
          <b>
            {b(issue.kind)} · {g.name} ({g.vmid})
          </b>
        </div>
      </div>
      <Evidence rows={rows} />
      <div className={action === 'blockZone' || cut ? 'warning' : 'note'}>{t(action + 'Note')}</div>
      {already && <p>{t('already')}</p>}
      {action === 'blockZone' && zone && (
        <b>
          {t('vms', { n: p.vm.filter((v) => v.zone === zone.id).length })} ·{' '}
          {t('fwOff', { n: p.vm.filter((v) => v.zone === zone.id && v.firewall === false).length })}
        </b>
      )}
      {off && (
        <div className='prereq'>
          <Icon name='alert' />
          {t(fw === false ? 'enableFirst' : 'checkFirst')}
        </div>
      )}
      {action === 'isolate' &&
        (isolation.length ? (
          <label className='field'>
            {t('isolationZone')}
            <select value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value=''>{t('select')}</option>
              {isolation.map((z) => (
                <option key={z.id} value={z.id}>
                  {z.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>{t('noIsolation')}</p>
        ))}
      {cut && !remove && <p>{t('noExact')}</p>}
      {!unchanged && <p className='red'>{t('changed')}</p>}
      {error && (
        <p role='alert' className='red'>
          {error}
        </p>
      )}
    </Modal>
  )
}
