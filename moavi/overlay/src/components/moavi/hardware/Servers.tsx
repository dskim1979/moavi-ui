import { Fragment, useState } from 'react'
import { Badge, Empty, Fields, Filter, Head, Icon, NodeLink, Paged, useLabels } from './parts'
import {
  alarm,
  diskHealth,
  health,
  highest,
  matches,
  measured,
  rank,
  watts,
  type Disk,
  type Format,
  type Level,
  type Select,
  type Server,
  type Snapshot,
} from './health'

function components(r: Server, disks: Disk[]) {
  const st = r.status
  const count = (items: { health: Level; present?: boolean }[] = []) => {
    const good = items.filter((x) => x.present !== false && x.health === 'OK').length
    return {
      value: items.length ? good + '/' + items.length : '—',
      level: !items.length
        ? 'Unknown'
        : items.some((x) => x.health === 'Critical')
          ? 'Critical'
          : good === items.length
            ? 'OK'
            : items.some((x) => x.health === 'Warning' || x.present === false)
              ? 'Warning'
              : 'Unknown',
    }
  }
  const temp = highest(r)
  const linked = disks.filter((d) => matches(r, d))
  return {
    psu: count(st?.psus),
    temp: { value: measured(temp?.value, '°C'), level: temp?.health ?? 'Unknown' },
    fan: count(st?.fans),
    disk: count(linked.map((d) => ({ health: diskHealth(d) }))),
  }
}

function model(r: Server) {
  return [r.status?.manufacturer, r.status?.model].filter(Boolean).join(' ') || '—'
}

function Rack({ r, disks, select }: { r: Server; disks: Disk[]; select: Select }) {
  const t = useLabels()
  const { psu, temp, fan, disk } = components(r, disks)
  const lights = [
    { ...psu, icon: 'shut-down', label: t('psus') },
    { ...temp, icon: 'temp-hot', label: t('maxTemp') },
    { ...fan, icon: 'windy', label: t('fans') },
    { ...disk, icon: 'hard-drive-2', label: 'SMART' },
  ]
  return (
    <button className={'srv ' + health(r)} onClick={() => select({ kind: 'server', id: r.id })}>
      <span className='srvTitle'>
        <b>{r.name}</b>
        <Badge level={health(r)} />
      </span>
      <span className='machine' aria-hidden>
        <i />
        {Array.from({ length: 7 }, (_, i) => (
          <em key={i} />
        ))}
        <strong />
        <i />
      </span>
      <span className='lights'>
        {lights.map((x) => (
          <span key={x.label} className={x.level} title={x.label} aria-label={x.label + ' ' + x.value}>
            <Icon name={x.icon} />
            {x.value}
          </span>
        ))}
      </span>
      <span className='srvBottom'>
        <span>{model(r)}</span>
        <b>{measured(watts(r), ' W')}</b>
      </span>
    </button>
  )
}

export function ServerDetail({ r, disks, fmt, select }: { r: Server; disks: Disk[]; fmt: Format; select: Select }) {
  const t = useLabels()
  const st = r.status
  const related = disks.filter((d) => matches(r, d) && alarm(d))
  return (
    <div className='serverDetails'>
      <div>
        <h3>{t('alarms')}</h3>
        {r.error && <p className='Critical ink'>{r.error}</p>}
        {st?.issues?.map((issue, i) => (
          <p key={i}>• {issue}</p>
        ))}
        {!r.error && !st?.issues?.length && t('noAlarms')}
        {related.map((d) => (
          <p key={d.id}>
            <button className='link' onClick={() => select({ kind: 'disk', id: d.id })}>
              SMART · {d.node} · {d.devpath} <Icon name='arrow-right-s' />
            </button>
          </p>
        ))}
        {!!st?.log?.length && (
          <>
            <h3>{t('log')}</h3>
            <pre>{st.log.join('\n')}</pre>
          </>
        )}
        <h3>{t('info')}</h3>
        <Fields
          rows={[
            [t('node'), <NodeLink {...r} />],
            [t('checked'), fmt(r.checkedAt)],
            [t('model'), model(r)],
            [t('host'), r.host],
            [t('firmware'), [st?.vendor, st?.bmcModel, st?.bmcFirmware].filter(Boolean).join(' ')],
            ['BIOS', st?.biosVersion],
            [t('serial'), st?.serial],
            [t('powerState'), st?.powerState],
            [t('watts'), measured(watts(r), ' W')],
          ]}
        />
      </div>
      {st && (
        <div>
          {(['temps', 'fans'] as const).map((key) => (
            <Fragment key={key}>
              <h3>{t(key)}</h3>
              {st[key]?.map((x, i) => (
                <div className='sensor' key={i}>
                  <span>{x.name}</span>
                  <b>{measured(x.value, x.unit || (key === 'temps' ? '°C' : ''))}</b>
                  <Badge level={x.health} />
                </div>
              ))}
              {!st[key]?.length && '—'}
            </Fragment>
          ))}
          <h3>{t('psus')}</h3>
          {st.psus?.map((x, i) => (
            <div className='sensor' key={i}>
              <span>{x.name}</span>
              <b>{x.present === false ? t('absent') : measured(x.watts, ' W')}</b>
              <Badge level={x.health} />
            </div>
          ))}
          {!st.psus?.length && '—'}
          {!!st.storage?.length && <h3>{t('storage')}</h3>}
          {st.storage?.map((x, i) => (
            <Fragment key={i}>
              <div className='sensor'>
                <span>{x.name}</span>
                {t('drives', { n: x.drives })}
                <Badge level={x.health} />
              </div>
              {x.bad?.map((b, j) => (
                <p key={j}>
                  • {b.kind === 'volume' && t('volume')} {b.name} <Badge level={b.health} /> {b.predicted && t('predicted')}
                </p>
              ))}
            </Fragment>
          ))}
          {!!st.nics?.length && <h3>{t('nics')}</h3>}
          {st.nics?.map((n) => (
            <div className='sensor' key={n.id}>
              <span>{n.name}</span>
              {t(n.link)} {n.link === 'up' && !!n.speedMbps && (n.speedMbps >= 1000 ? n.speedMbps / 1000 + 'G' : n.speedMbps + 'M')}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

type Props = { data: Snapshot; fmt: Format; select: Select }

export function Servers({
  data,
  fmt,
  select,
  configured,
  manage,
  failed,
}: Props & {
  configured?: boolean
  manage?: () => void
  failed: boolean
}) {
  const t = useLabels()
  const [table, setTable] = useState(false)
  const [only, setOnly] = useState(false)
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const { servers, disks } = data
  const bad = servers.filter((r) => health(r) !== 'OK')
  const shown = only ? bad : servers
  const ordered = [...shown].sort((a, b) => rank[health(a)] - rank[health(b)])
  return (
    <section id='bmc' tabIndex={-1} className={table ? 'wide' : ''}>
      <Head icon={table ? 'file-list-3' : 'layout-grid'} title={table ? t('servers') : t('mapTitle')} hint={!table && t('ratio')}>
        <Filter value={only} change={setOnly} total={servers.length} count={bad.length} />
        <div className='segment view-switch'>
          <button aria-label={t('map')} title={t('map')} aria-pressed={!table} onClick={() => setTable(false)}>
            <Icon name='layout-grid' />
            <span>{t('map')}</span>
          </button>
          <button aria-label={t('table')} title={t('table')} aria-pressed={table} onClick={() => setTable(true)}>
            <Icon name='file-list-3' />
            <span>{t('table')}</span>
          </button>
        </div>
      </Head>
      {failed ? (
        <Empty title={t('failed')} />
      ) : !servers.length ? (
        <Empty title={configured ? t('noAccess') : t('noServers')} hint={manage ? t('addServer') : t('ask', { name: 'BMC' })}>
          {manage && (
            <button className='btn primary' onClick={manage}>
              {t('register')}
            </button>
          )}
        </Empty>
      ) : !shown.length ? (
        <Empty title={t('noProblems')} />
      ) : !table ? (
        <div className='racks'>
          {shown.map((r) => (
            <Rack r={r} disks={disks} select={select} key={r.id} />
          ))}
        </div>
      ) : (
        <table className='responsive'>
          <thead>
            <tr>
              <th />
              {(['status', 'server', 'node', 'model', 'maxTemp', 'fans', 'power', 'powerShort', 'checked'] as const).map((key) => (
                <th key={key}>{t(key)}</th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {ordered.map((r) => {
              const { psu, fan, temp } = components(r, disks)
              const issues = r.status?.issues || []
              const show = () => select({ kind: 'server', id: r.id })
              return (
                <Fragment key={r.id}>
                  <tr className='clickable' onClick={show}>
                    <td>
                      <button
                        aria-expanded={!!open[r.id]}
                        aria-label={t('expand', { name: r.name })}
                        onClick={(e) => {
                          e.stopPropagation()
                          setOpen((v) => ({ ...v, [r.id]: !v[r.id] }))
                        }}
                      >
                        <Icon name={open[r.id] ? 'arrow-down-s' : 'arrow-right-s'} />
                      </button>
                    </td>
                    <td>
                      <Badge level={health(r)} />
                    </td>
                    <td>
                      <b>{r.name}</b>
                      <small>
                        {issues[0] || r.error}
                        {issues.length > 1 && ' +' + (issues.length - 1)}
                      </small>
                    </td>
                    <td data-label={t('node')}>
                      <NodeLink {...r} />
                    </td>
                    <td data-label={t('model')}>{model(r)}</td>
                    <td data-label={t('maxTemp')}>{temp.value}</td>
                    <td data-label={t('fans')}>{fan.value}</td>
                    <td data-label={t('power')}>{psu.value}</td>
                    <td data-label={t('powerShort')}>{measured(watts(r), ' W')}</td>
                    <td data-label={t('checked')}>{fmt(r.checkedAt)}</td>
                    <td>
                      <button
                        aria-label={t('view', { name: r.name })}
                        onClick={(e) => {
                          e.stopPropagation()
                          show()
                        }}
                      >
                        <Icon name='eye' />
                      </button>
                    </td>
                  </tr>
                  {open[r.id] && (
                    <tr>
                      <td colSpan={11}>
                        <ServerDetail r={r} disks={disks} select={select} fmt={fmt} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              )
            })}
          </tbody>
        </table>
      )}
    </section>
  )
}

export function Events({ data, fmt, select }: Props) {
  const t = useLabels()
  return (
    <section id='events' tabIndex={-1}>
      <Head title={t('events')} icon='history' hint={t('recent', { n: data.events.length })} />
      {!data.events.length ? (
        <Empty title={t('noEvents')} />
      ) : (
        <Paged rows={data.events} size={4}>
          {(page) => (
            <table className='responsive'>
              <thead>
                <tr>
                  <th>{t('checked')}</th>
                  <th>{t('kind')}</th>
                  <th>{t('server')}</th>
                  <th>{t('text')}</th>
                </tr>
              </thead>
              <tbody>
                {page.map((e, i) => (
                  <tr key={i}>
                    <td>{fmt(e.at)}</td>
                    <td>
                      <Badge level={e.kind === 'recovered' ? 'OK' : e.severity === 'critical' ? 'Critical' : 'Warning'}>
                        {t(e.kind)}
                      </Badge>
                    </td>
                    <td>
                      {data.servers.some((r) => r.id === e.serverId) ? (
                        <button className='link' onClick={() => select({ kind: 'server', id: e.serverId })}>
                          {e.name}
                        </button>
                      ) : (
                        e.name
                      )}
                    </td>
                    <td>{e.text}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Paged>
      )}
    </section>
  )
}
