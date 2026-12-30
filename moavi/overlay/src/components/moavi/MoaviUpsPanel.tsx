'use client'

import { health, measured, upsSource, type Select, type Ups } from './hardware/health'
import { Badge, Empty, Fields, Head, Icon, useLabels } from './hardware/parts'

function Meter({ label, value, level }: { label: string; value?: number | null; level: string }) {
  return (
    <span className={'meter ' + level}>
      <span>
        {label} <b>{measured(value, '%')}</b>
      </span>
      <span className='track'>
        <span style={{ width: Math.min(value ?? 0, 100) + '%' }} />
      </span>
    </span>
  )
}

function useUpsFields(d: Ups) {
  const t = useLabels()
  const s = d.status
  return {
    model: s ? [s.vendor, s.model].filter(Boolean).join(' ') : d.error,
    power: s ? t(upsSource(d)) : '—',
    charge: measured(s?.chargePct, '%') + (s?.replaceBattery ? ' · ' + t('replace') : ''),
    remaining: measured(s?.runtimeMin, t('minutes')),
    load: measured(s?.loadPct, '%'),
    input: measured(s?.inputVolts, ' V'),
    temp: measured(s?.tempC, '°C'),
    alarms: s?.issues?.join(', '),
  }
}

export function UpsDetail({ device: d, manage }: { device: Ups; manage?: () => void }) {
  const t = useLabels()
  const f = useUpsFields(d)
  return (
    <div className='hw detail'>
      <Fields
        rows={[
          [t('status'), <Badge level={health(d)} />],
          [t('model'), f.model],
          [t('location'), d.location],
          [t('power'), f.power],
          [t('charge'), f.charge],
          [t('remaining'), f.remaining],
          [t('load'), f.load],
          [t('input'), f.input],
          [t('temp'), f.temp],
          [t('alarms'), f.alarms],
        ]}
      />
      {manage && (
        <button className='link' onClick={manage}>
          <Icon name='settings-3' />
          {t('manageUps')}
        </button>
      )}
    </div>
  )
}

function Row({ device: d, show, compare }: { device: Ups; show: () => void; compare?: boolean }) {
  const t = useLabels()
  const f = useUpsFields(d)
  const s = d.status
  if (compare)
    return (
      <tr className='clickable' onClick={show}>
        <td>
          <Badge level={health(d)} />
        </td>
        <td>
          <button
            className='link'
            onClick={(e) => {
              e.stopPropagation()
              show()
            }}
          >
            {d.name}
          </button>
          <small>{[f.model, d.location].filter(Boolean).join(' · ')}</small>
          <small className={'ink ' + health(d)}>{f.alarms}</small>
        </td>
        {(['power', 'charge', 'remaining', 'load', 'input', 'temp'] as const).map((k) => (
          <td key={k} data-label={t(k)} className={k === 'power' && s?.source === 'battery' ? 'ink Critical' : ''}>
            {f[k]}
          </td>
        ))}
      </tr>
    )
  return (
    <button className='uprow' onClick={show}>
      <span>
        <b>{d.name}</b> <Badge level={health(d)} />
        <small>{s ? f.power : d.error}</small>
      </span>
      <Meter label={t('charge')} value={s?.chargePct} level={s?.source === 'battery' ? 'Warning' : 'teal'} />
      <Meter label={t('load')} value={s?.loadPct} level='blue' />
      <strong className={'ink ' + health(d)}>{f.remaining}</strong>
      <Icon name='arrow-right-s' />
    </button>
  )
}

export default function MoaviUpsPanel({
  devices,
  select,
  manage,
  expanded,
  toggle,
  failed,
}: {
  devices: Ups[]
  select: Select
  manage?: () => void
  expanded: boolean
  toggle: () => void
  failed: boolean
}) {
  const t = useLabels()
  const rows = (compare: boolean) =>
    devices.map((d) => <Row key={d.id} device={d} compare={compare} show={() => select({ kind: 'ups', id: d.id })} />)
  return (
    <>
      <section id='ups' tabIndex={-1}>
        <Head icon='battery-charge' title='UPS' hint={t('upsCount', { n: devices.length })}>
          {!!devices.length && (
            <button className='link' aria-expanded={expanded} onClick={toggle}>
              {t('compare')}
              <Icon name='table' />
            </button>
          )}
          {manage && (
            <button className='link' onClick={manage}>
              {t('manageUps')}
              <Icon name='settings-3' />
            </button>
          )}
        </Head>
        {failed ? (
          <Empty title={t('failed')} />
        ) : !devices.length ? (
          <Empty title={t('noUps')} hint={manage ? t('addUps') : t('ask', { name: 'UPS' })}>
            {manage && (
              <button className='link' onClick={manage}>
                {t('registerUps')}
              </button>
            )}
          </Empty>
        ) : (
          <div className='upsBody'>{rows(false)}</div>
        )}
      </section>
      {expanded && !!devices.length && (
        <section className='wide' id='comparison' tabIndex={-1}>
          <Head icon='table' title={'UPS · ' + t('compare')}>
            <button className='link' onClick={toggle}>
              {t('collapse')}
            </button>
          </Head>
          <table className='responsive'>
            <thead>
              <tr>
                <th>{t('status')}</th>
                <th>UPS</th>
                {(['power', 'charge', 'remaining', 'load', 'input', 'temp'] as const).map((k) => (
                  <th key={k}>{t(k)}</th>
                ))}
              </tr>
            </thead>
            <tbody>{rows(true)}</tbody>
          </table>
        </section>
      )}
    </>
  )
}
