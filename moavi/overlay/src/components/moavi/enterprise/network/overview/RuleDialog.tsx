import { Fragment, useState } from 'react'
import { Autocomplete, TextField, Dialog, useTheme } from '@mui/material'
import { useTranslations, useLocale } from 'next-intl'
import type { MicrosegPolicy } from '@/lib/microseg/types'
import { useDialogAction } from '@/app/(dashboard)/automation/network/components/microseg/dialogParts'
import type { useZoneEdits } from '@/app/(dashboard)/automation/network/components/microseg/useZoneEdits'
import { pulseService } from '../flowPulse'
import { Arrow, Icon } from './Elements'
import { validPoint, validService, matchingRoutes, planRule, type Point, type Rule } from './rule'
import { useRuleObservations } from '../observe/useRuleObservations'
import { briefBytes } from './Maps'
import type { Guest, Route } from './model'

export type Edits = ReturnType<typeof useZoneEdits>
export function Modal({
  title,
  children,
  footer,
  busy,
  close,
  wizard = false,
}: {
  title: string
  children: React.ReactNode
  footer: React.ReactNode
  busy: boolean
  close: () => void
  wizard?: boolean
}) {
  const t = useTranslations()
  return (
    <Dialog
      open
      maxWidth={false}
      aria-labelledby='network-dialog-title'
      onClose={() => !busy && close()}
      PaperProps={{ sx: { m: 1, maxWidth: '96vw', borderRadius: '14px' } }}
    >
      <div className='moavi-net' data-theme={useTheme().palette.mode}>
        <div className={'dialog ' + (wizard ? 'wizard' : '')}>
          <div className='cap'>
            <h2 id='network-dialog-title'>{title}</h2>
            <button className='iconbtn' aria-label={t('common.close')} disabled={busy} onClick={close}>
              <Icon name='close' />
            </button>
          </div>
          <div className='dialogBody'>{children}</div>
          <footer>{footer}</footer>
        </div>
      </div>
    </Dialog>
  )
}

export function Evidence({ rows, partial }: { rows: Route[]; partial?: boolean }) {
  const t = useTranslations('networkOne'),
    b = useTranslations('networkBoard'),
    locale = useLocale()
  const vms = new Set(
    rows
      .flatMap((r) => [r.from, r.to])
      .filter((e) => e.vmid)
      .map((e) => e.key),
  )
  const hits = rows.reduce((n, r) => n + (r.hits || 0), 0),
    bytes = rows.reduce((n, r) => n + (r.bytes || 0), 0)
  return (
    <div className='impact'>
      <div className='between'>
        <strong>{t('ruleMatches', { n: rows.length })}</strong>
        <span className='muted'>
          {[
            partial ? '—' : hits ? t('pendingHits') + ' ' + hits.toLocaleString(locale) + b('unitHits') : '',
            bytes ? t('hour') + ' ' + briefBytes(bytes) : '',
            t('vms', { n: vms.size }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
      </div>
      {rows.slice(0, 3).map((r, i) => (
        <div className='between listline' key={i}>
          <span>
            {r.from.name} <Arrow /> {r.to.name}
          </span>
          <span>{r.hits != null ? r.hits.toLocaleString(locale) + b('unitHits') : briefBytes(r.bytes)}</span>
          <span className={'tag ' + (r.status === 'blocked' ? 'red' : r.status === 'would' ? 'orange' : '')}>{t(r.status)}</span>
        </div>
      ))}
    </div>
  )
}

type Props = {
  policy: MicrosegPolicy
  vm: Guest[]
  routes: Route[]
  initial: Rule
  preview: boolean
  edits: Edits
  close: () => void
  saved: () => void
  firewall: () => void
  canWrite: boolean
  partial: boolean
}
const services = ['443', '80', '22', '3306', '5432', '3389', '445', '53', '9100']
function RuleChoice({
  label,
  choices,
  value,
  onChange,
}: {
  label: string
  choices: { id: string; text: string }[]
  value: string
  onChange: (id: string) => void
}) {
  const t = useTranslations('networkOne')
  return (
    <Autocomplete
      size='small'
      disableClearable
      autoHighlight
      openOnFocus
      options={choices.map((item) => item.id)}
      value={value}
      getOptionKey={(id) => id}
      getOptionLabel={(id) => choices.find((item) => item.id === id)?.text ?? id}
      onChange={(_, id) => onChange(id)}
      noOptionsText={t('notFound')}
      renderInput={(params) => <TextField {...params} label={label} />}
    />
  )
}

export default function RuleDialog(p: Props) {
  const t = useTranslations('networkOne'),
    b = useTranslations('networkBoard'),
    c = useTranslations('common'),
    o = useTranslations('networkObserve')
  const [step, setStep] = useState(p.preview ? 4 : 0),
    [r, setRule] = useState(p.initial)
  const { busy, error, run, reset } = useDialogAction()
  const [version] = useState(p.policy.version)
  const side = step === 0 ? 'src' : 'dst',
    point = r[side]
  const update = (patch: Partial<Rule>) => setRule((prev) => ({ ...prev, ...patch }))
  const setPoint = (kind: Point['kind'], value: string) => update({ [side]: { kind, value } })
  const label = (x: Point) =>
    x.kind === 'zone'
      ? p.policy.zones.find((z) => z.id === x.value)?.name
      : x.kind === 'vm'
        ? p.vm.find((g) => g.key === x.value)?.name
        : x.value
  const path = (
    <>
      {label(r.src)} <Arrow /> {label(r.dst)}
    </>
  )
  const steps = [b('colFrom'), b('colTo'), b('bySvc'), t('decision'), t('preview')]
  const action = planRule(r, p.policy, p.vm)
  const reason = version !== p.policy.version ? 'changed' : action.problem
  // MOAVI 규칙 관찰: 엔진이 지원하고 허용 흐름 하나로 표현되는 규칙(허용 추가·기존 허용 거두기)만 '관찰로 시작'을 고를 수 있다.
  //  VM 쌍 예외는 관찰 대상이 아니다. 기간은 비워 둘 수 있고, 지나도 자동으로 막지 않는다.
  const observeSupport = useRuleObservations(p.edits.connectionId, p.policy.version).rules
  const observable = !!observeSupport && (!!action.values || !!action.remove)
  const [start, setStart] = useState<'observe' | 'now'>('observe')
  const [goalDays, setGoalDays] = useState('7')
  const observing = observable && start === 'observe'
  const goal = goalDays.trim() === '' ? null : Number(goalDays)
  const goalOk = goal === null || (Number.isSafeInteger(goal) && goal > 0 && goal <= 365)
  const invalid =
    step < 2 ? !validPoint(point, p.policy, p.vm) : step === 2 ? !validService(r) : step === 3 ? observing && !goalOk : step === 4 ? !!reason || !p.canWrite : false
  const matching = matchingRoutes(r, p.routes)
  async function next() {
    if (invalid || busy) return
    if (step < 4) {
      setStep(step + 1)
      return
    }
    const ok = await run(async () => {
      if (observing && action.remove) await p.edits.stageRuleObservation(action.remove.id, { observation: 'start', observe_action: 'block', observe_target_days: goal })
      else if (observing && action.values) await p.edits.saveFlow(null, { ...action.values, mode: 'observe', observe_action: 'allow', observe_target_days: goal } as typeof action.values)
      else if (action.remove) await p.edits.deleteFlow(action.remove)
      else if (action.exception) await p.edits.saveException(action.zone, action.exception)
      else if (action.values) await p.edits.saveFlow(null, action.values)
      else throw Error(t('invalid'))
    })
    if (ok) p.saved()
  }
  const footer = (
    <>
      <small className='muted'>{t('step', { n: step + 1 })}</small>
      <span className='grow' />
      <button
        className='btn'
        disabled={busy}
        onClick={() => {
          reset()
          step ? setStep(step - 1) : p.close()
        }}
      >
        {step ? t('prev') : c('cancel')}
      </button>
      {step === 4 && reason && (
        <button className='btn' onClick={p.firewall}>
          {t('firewall')}
        </button>
      )}
      <button className='btn primary' data-testid='rule-next' disabled={invalid || busy} onClick={next}>
        {step === 4 ? t('draft') : step === 3 ? t('preview') : t('next')}
        {step < 4 && <Arrow />}
      </button>
    </>
  )
  return (
    <Modal title={t('create')} busy={busy} close={p.close} wizard footer={footer}>
      <div className='steps'>
        {steps.map((s, i) => (
          <Fragment key={i}>
            {!!i && <hr />}
            <div className={'step ' + (step === i ? 'now' : step > i ? 'done' : '')} aria-current={step === i ? 'step' : undefined}>
              <i>{step > i ? <Icon name='check' /> : i + 1}</i>
              <span>{s}</span>
            </div>
          </Fragment>
        ))}
      </div>
      <div>
        <h3>{t('question' + step)}</h3>
        <p className='muted'>
          {step === 0 ? (
            t('pick')
          ) : step === 1 ? (
            label(r.src)
          ) : step < 4 ? (
            <>
              {path} {step === 3 && ' · ' + pulseService(r.proto, r.port)}
            </>
          ) : null}
        </p>
      </div>
      {step <= 1 && (
        <>
          <div className='choices'>
            {(['zone', 'vm', 'ip'] as const).map((kind, i) => (
              <button
                key={kind}
                disabled={i === 0 ? !p.policy.zones.length : i === 1 ? !p.vm.length : false}
                className={point.kind === kind ? 'on' : ''}
                aria-pressed={point.kind === kind}
                onClick={() => setPoint(kind, i === 0 ? p.policy.zones[0].id : i === 1 ? p.vm[0].key : '')}
              >
                <Icon name={i === 0 ? 'grid' : i === 1 ? 'vm' : 'web'} />
                {t(kind)}
              </button>
            ))}
          </div>
          {point.kind === 'ip' ? (
            <label className='field'>
              {steps[step]} {t(point.kind)}
              <input
                value={point.value}
                maxLength={45}
                onChange={(e) => setPoint('ip', e.target.value.trim())}
                aria-invalid={invalid}
              />
            </label>
          ) : (
            <RuleChoice
              key={side + point.kind}
              label={steps[step] + ' ' + t(point.kind)}
              value={point.value}
              onChange={(id) => setPoint(point.kind, id)}
              choices={
                point.kind === 'zone'
                  ? p.policy.zones.map((z) => ({
                      id: z.id,
                      text: z.name + ' · ' + t('vms', { n: p.vm.filter((g) => g.zone === z.id).length }),
                    }))
                  : p.vm.map((g) => ({ id: g.key, text: [g.name, g.vmid, g.node, g.ips?.join(', ')].filter(Boolean).join(' · ') }))
              }
            />
          )}
          <div className='note'>{t(!p.policy.zones.length ? 'emptyRule' : point.kind + 'Hint')}</div>
        </>
      )}
      {step === 2 && (
        <>
          <RuleChoice
            label={b('colSvc')}
            value={services.includes(r.port) ? r.port : ''}
            onChange={(port) => update({ port, proto: port === '53' ? 'udp' : 'tcp' })}
            choices={[
              { id: '', text: t('manual') },
              ...services.map((id) => ({ id, text: pulseService(id === '53' ? 'udp' : 'tcp', id) })),
            ]}
          />
          <div className='choices dual protocol'>
            <RuleChoice
              label={t('protocol')}
              value={r.proto}
              onChange={(proto) => update({ proto, port: proto.startsWith('icmp') ? '' : r.port })}
              choices={['tcp', 'udp', 'icmp', 'icmpv6'].map((id) => ({ id, text: id.toUpperCase() }))}
            />
            <label className='field'>
              {t('port')}
              <input
                type='number'
                min='1'
                max='65535'
                disabled={r.proto.startsWith('icmp')}
                value={r.port}
                aria-invalid={invalid}
                onChange={(e) => update({ port: e.target.value })}
              />
            </label>
          </div>
          <div className='note'>{t('portHint')}</div>
        </>
      )}
      {step === 3 && (
        <div className='choices dual'>
          {[false, true].map((block) => (
            <button
              key={String(block)}
              className={block === r.block ? 'on' : ''}
              aria-pressed={block === r.block}
              onClick={() => update({ block })}
            >
              <Icon name={block ? 'ban' : 'checked'} className={block ? 'red' : 'green'} size={24} />
              {block ? t('deny') : b('allow')}
              <small className='muted'>{t(block ? 'denyHint' : 'allowHint')}</small>
            </button>
          ))}
        </div>
      )}
      {step === 3 && observable && (
        <div className='observe-start' data-testid='rule-observe-start'>
          <b>{o('rule.startTitle')}</b>
          <div className='choices dual'>
            {(['observe', 'now'] as const).map((k) => (
              <button key={k} className={start === k ? 'on' : ''} aria-pressed={start === k} onClick={() => setStart(k)}>
                <i className={k === 'observe' ? 'ri-eye-line' : 'ri-flashlight-line'} aria-hidden style={{ fontSize: 22 }} />
                {o(`rule.${k}`)}
                <small className='muted'>{o(`rule.${k}Hint.${r.block ? 'block' : 'allow'}`)}</small>
              </button>
            ))}
          </div>
          {observing && (
            <label className='goal'>
              {o('goal.pick')}
              <input type='number' min={1} max={365} value={goalDays} placeholder={o('goal.none')} aria-invalid={!goalOk} onChange={(e) => setGoalDays(e.target.value)} style={{ width: 72 }} />
              {o('goal.unit')} <small className='muted'>{o('goal.noAuto')}</small>
            </label>
          )}
        </div>
      )}
      {step === 4 && (
        <>
          <div className='summaryline'>
            <div className='between'>
              <span>
                {b('colFrom')} <Arrow /> {b('colTo')}
              </span>
              <b>{path}</b>
            </div>
            <div className='between'>
              <span>{b('bySvc')}</span>
              <b>
                {pulseService(r.proto, r.port)} · {r.proto.toUpperCase()}
              </b>
            </div>
            <div className='between'>
              <span>{t('decision')}</span>
              <b>
                {observing && <span className='tag orange'>{o('rule.observeTag')}{goal ? ` · ${o('goal.days', { n: goal })}` : ''}</span>}{' '}
                {r.block ? t('deny') : action.exception ? t('exception') : b('allow')}{' '}
                {action.values && (action.values.src_cidr || action.values.dst_cidr)}
              </b>
            </div>
          </div>
          <Evidence rows={matching} partial={p.partial} />
          {reason && (
            <div role='alert' className='prereq'>
              {t(reason)}
            </div>
          )}
          {error && (
            <div role='alert' className='warning'>
              {error}
            </div>
          )}
        </>
      )}
      {step >= 3 && (
        <div className={r.block && !observing ? 'warning' : 'note'}>
          {observing ? o(`rule.observeNote.${r.block ? 'block' : 'allow'}`) : r.block ? (
            <>
              <Icon name='alert' />
              {t('risk')}
            </>
          ) : (
            t('draftHint')
          )}
        </div>
      )}
    </Modal>
  )
}
