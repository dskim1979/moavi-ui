import type { ReactNode } from 'react'
import {
  diskHealth,
  health,
  highest,
  measured,
  rank,
  watts,
  type Hardware,
  type Level,
  type Select,
  type Selection,
  type Server,
  type Snapshot,
} from './health'
import { Badge, Empty, Head, Icon, Paged, useLabels } from './parts'

function Metric({
  title,
  value,
  unit,
  icon,
  tone,
  graphic,
  children,
  click,
}: {
  title: string
  value: ReactNode
  unit?: string
  icon: string
  tone: string
  graphic?: ReactNode
  children: ReactNode
  click: () => void
}) {
  return (
    <button className={'cell ' + tone} onClick={click}>
      <span className='celltop'>
        <span>
          <Icon name={icon} />
        </span>
        {title}
      </span>
      <span className='num'>
        <span className='reading'>{value}</span>
        <small>{unit}</small>
        {graphic}
      </span>
      <span className='caption'>
        {children}
        <Icon name='arrow-right-s' />
      </span>
    </button>
  )
}

function Spark({ values }: { values: number[] }) {
  const max = Math.max(1, ...values)
  if (!values.length || values.length > 20 || Math.min(...values) < 0) return null
  return (
    <span className='spark' aria-hidden>
      {values.map((v, i) => (
        <span key={i} style={{ height: (v / max) * 100 + '%' }} />
      ))}
    </span>
  )
}

export function Summary({
  data,
  bmc,
  diskOn,
  upsReady,
  go,
  select,
}: {
  data: Snapshot
  bmc: Hardware | null
  diskOn?: boolean
  upsReady: boolean
  go: (key: 'bmc' | 'ups' | 'disks' | 'powerChart') => void
  select: Select
}) {
  const t = useLabels()
  const { servers, devices, hottest, lowest, shortest, issues, disks, onBattery, badUps } = data
  const s = bmc?.summary
  const temp = hottest && highest(hottest)
  const charge = shortest?.status?.chargePct
  const total = servers.length
  const parts = (['OK', 'Warning', 'Critical', 'none', 'Unknown'] as const)
    .map((level, i) => ({
      level,
      color: ['#14b88b', '#f9a32c', '#ed586b', '#8598af', '#a6afbc'][i],
      n: servers.filter((r) => health(r) === level).length,
    }))
    .filter((p) => p.n)
  let edge = 0
  const gradient = parts.map(({ color, n }) => {
    const from = edge
    edge += (n / total) * 100
    return color + ' ' + from + '% ' + edge + '%'
  })
  const powers = servers.flatMap((r) => (watts(r) == null ? [] : [watts(r)!]))
  const temps = servers.flatMap((r) => (highest(r)?.value == null ? [] : [highest(r)!.value!]))
  const noDisk = diskOn == null ? t('failed') : diskOn ? t('noData') : t('diskOff')
  return (
    <section className='summary'>
      <Metric
        title={t('servers')}
        value={bmc ? total : '—'}
        unit={t('units')}
        icon='server'
        tone='blue'
        click={() => go('bmc')}
        graphic={!!total && <span className='donut' style={{ background: 'conic-gradient(' + gradient.join(',') + ')' }} />}
      >
        {total
          ? parts.map((p) => (
              <b className={'ink ' + p.level} key={p.level}>
                {t(p.level)} {p.n}
              </b>
            ))
          : !bmc
            ? t('failed')
            : bmc.configured
              ? t('noAccess')
              : t('unregistered')}
      </Metric>
      <Metric
        title={t('maxTemp')}
        value={measured(temp?.value)}
        unit='°C'
        icon='temp-hot'
        tone={temp?.health ?? 'Unknown'}
        click={() => (hottest ? select({ kind: 'server', id: hottest.id }) : go('bmc'))}
        graphic={<Spark values={temps} />}
      >
        {temp ? hottest.name + ' · ' + temp.name : t('noData')}
      </Metric>
      <Metric
        title={t('watts')}
        value={s?.powerWatts?.toLocaleString() ?? '—'}
        unit='W'
        icon='flashlight'
        tone='violet'
        click={() => go('powerChart')}
        graphic={<Spark values={powers} />}
      >
        {powers.length ? t('totalPower', { n: powers.length }) : t('noData')}
      </Metric>
      <Metric
        title={t('diskWarnings')}
        value={disks.length ? issues.length : '—'}
        icon='hard-drive-2'
        unit={disks.length ? '/ ' + t('diskCount', { n: disks.length }) : ''}
        tone={!disks.length ? 'Unknown' : issues.some((d) => d.state === 'critical') ? 'Critical' : issues.length ? 'Warning' : 'OK'}
        click={() => go('disks')}
      >
        {lowest ? t('lowest') + ' ' + lowest.lifePct + '%' : disks.length ? t('noData') : noDisk}
      </Metric>
      <Metric
        title={t('runtime')}
        value={measured(shortest?.status?.runtimeMin)}
        unit={shortest?.status?.runtimeMin != null ? t('minutes') : ''}
        icon='battery-charge'
        tone={
          onBattery || badUps.some((u) => health(u) === 'Critical')
            ? 'Critical'
            : badUps.length
              ? 'Warning'
              : devices.length
                ? 'OK'
                : 'Unknown'
        }
        click={() => go('ups')}
        graphic={
          charge != null && (
            <span className='battery' aria-hidden>
              <span style={{ width: charge + '%' }} />
            </span>
          )
        }
      >
        {!upsReady
          ? t('failed')
          : !devices.length
            ? t('unregistered')
            : onBattery
              ? t('onBattery', { n: devices.length, b: onBattery })
              : t('upsCount', { n: devices.length }) +
                ' · ' +
                t('OK') +
                ' ' +
                (devices.length - badUps.length) +
                ' · ' +
                t('issues', { n: badUps.length })}
      </Metric>
    </section>
  )
}

export function Tasks({ data, select, failed }: { data: Snapshot; select: Select; failed: boolean }) {
  const t = useLabels()
  const tasks: { item: Selection; level: Level; icon: string; name: string; info: string; hint: string }[] = []
  for (const u of data.badUps) {
    const battery = u.status?.source === 'battery'
    tasks.push({
      item: { kind: 'ups', id: u.id },
      level: battery ? 'Critical' : health(u),
      icon: 'battery-charge',
      name: u.name,
      info: battery
        ? [t('battery'), u.status?.runtimeMin != null && u.status.runtimeMin + t('minutes')].filter(Boolean).join(' · ')
        : u.error || u.status?.issues?.join(' · ') || t(health(u)),
      hint: t(battery ? 'checkPower' : 'checkUps'),
    })
  }
  for (const r of data.badServers) {
    tasks.push({
      item: { kind: 'server', id: r.id },
      level: health(r),
      icon: highest(r)?.health === 'Critical' ? 'temp-hot' : 'plug',
      name: r.name,
      info: r.error || r.status?.issues?.join(' · ') || t(health(r)),
      hint: t(r.status ? 'checkServer' : 'checkBmc'),
    })
  }
  for (const d of data.issues) {
    tasks.push({
      item: { kind: 'disk', id: d.id },
      level: diskHealth(d),
      icon: 'hard-drive-2',
      name: d.node,
      info: [d.devpath, d.alarms?.[0]?.text || (d.lifePct != null && t('life') + ' ' + d.lifePct + '%')].filter(Boolean).join(' · '),
      hint: t('checkDisk'),
    })
  }
  tasks.sort((a, b) => rank[a.level] - rank[b.level])
  return (
    <section className='tasks'>
      <Head icon='alert' title={t('tasks')} hint={<Badge level={data.worst}>{t('count', { n: tasks.length })}</Badge>} />
      {!tasks.length ? (
        <Empty title={failed ? t('failed') : data.total ? t('healthy') : t('empty')} />
      ) : (
        <Paged rows={tasks} size={4}>
          {(page) => (
            <div className='jobs'>
              {page.map((x) => (
                <button key={x.item.kind + x.item.id} className={'job ' + x.level} onClick={() => select(x.item)}>
                  <span className='symbol'>
                    <Icon name={x.icon} />
                  </span>
                  <span>
                    <strong>{x.name}</strong> <Badge level={x.level} />
                    <span title={x.info}>{x.info}</span>
                    <small>{x.hint}</small>
                  </span>
                  <Icon name='arrow-right-s' />
                </button>
              ))}
            </div>
          )}
        </Paged>
      )}
    </section>
  )
}

// API에는 시간계열이 없다. 서로 다른 장비의 측정값은 선으로 이어 그리지 않는다.
export function Chart({ servers, select, power = false }: { servers: Server[]; select: Select; power?: boolean }) {
  const t = useLabels()
  const unit = power ? 'W' : '°C'
  const rows = servers.flatMap((r) => {
    const value = power ? watts(r) : highest(r)?.value
    return value == null ? [] : [{ r, value }]
  })
  const values = rows.map((x) => x.value)
  const min = Math.min(0, ...values)
  const step = Math.max(1, Math.ceil((Math.max(0, ...values) - min) / 4))
  const scale = (n: number) => ((n - min) / (step * 4)) * 100
  return (
    <section id={power ? 'powerChart' : 'tempChart'} tabIndex={-1} className={power ? 'violet' : 'blue'}>
      <Head
        icon={power ? 'flashlight' : 'temp-hot'}
        title={t(power ? 'powerChart' : 'tempChart')}
        hint={unit + ' · ' + t('current')}
      />
      {!rows.length ? (
        <Empty title={t('noData')} />
      ) : (
        <Paged rows={rows} size={6}>
          {(page) => (
            <div className='graph'>
              {[0, 1, 2, 3, 4].map((i) => (
                <span key={i} className='axis' style={{ bottom: i * 25 + '%' }}>
                  <small>{Number((min + step * i).toFixed(2))}</small>
                </span>
              ))}
              {page.map(({ r, value }) => (
                <button
                  key={r.id}
                  onClick={() => select({ kind: 'server', id: r.id })}
                  title={r.name + ' · ' + value + ' ' + unit}
                  aria-label={r.name + ' ' + value + ' ' + unit}
                >
                  <span
                    className='bar'
                    style={{ bottom: scale(Math.min(value, 0)) + '%', height: (Math.abs(value) / (step * 4)) * 100 + '%' }}
                  >
                    <b>{value}</b>
                  </span>
                  <small>{r.name}</small>
                </button>
              ))}
            </div>
          )}
        </Paged>
      )}
    </section>
  )
}
