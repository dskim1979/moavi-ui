'use client'

import { useState } from 'react'
import { diskHealth, measured, type Disk, type DiskData, type Select, type Snapshot } from './hardware/health'
import { Badge, Empty, Fields, Filter, Head, Icon, NodeLink, Paged, useLabels } from './hardware/parts'

type Limits = DiskData['thresholds']
const lifeLevel = (value?: number | null, th?: Limits) =>
  value == null ? 'Unknown' : value <= (th?.critPct ?? 10) ? 'Critical' : value <= (th?.warnPct ?? 20) ? 'Warning' : 'OK'

function Life({ disk: d, limits, detail }: { disk: Disk; limits?: Limits; detail?: boolean }) {
  const t = useLabels()
  if (d.lifePct == null) return <small>{d.smartRead ? '—' : t('noSmart')}</small>
  const tip =
    d.lifeSource === 'rule' ? t('ruleTip', { basis: d.lifeBasis || '—' }) : d.lifeSource === 'pve' ? t('pveTip') : t('smartTip')
  return (
    <div title={tip}>
      <div className={'life ' + lifeLevel(d.lifePct, limits)}>
        <span className='track'>
          <span style={{ width: d.lifePct + '%' }} />
        </span>
        <b>{d.lifePct}%</b>
        {d.lifeSource === 'rule' && <small>{t('est')}</small>}
      </div>
      {detail && <small>{tip}</small>}
    </div>
  )
}

function Alarms({ disk }: { disk: Disk }) {
  return disk.alarms?.length
    ? disk.alarms.map((a, i) => (
        <small key={i} className={a.severity === 'critical' ? 'ink Critical' : 'ink Warning'}>
          {a.severity === 'critical' ? '●' : '▲'} {a.text}
        </small>
      ))
    : '—'
}

function Hours({ disk }: { disk: Disk }) {
  const t = useLabels()
  return disk.hours != null ? t('years', { h: disk.hours.toLocaleString(), y: (disk.hours / 8760).toFixed(1) }) : '—'
}

export function DiskDetail({ disk: d, limits, manage }: { disk: Disk; limits?: Limits; manage?: () => void }) {
  const t = useLabels()
  return (
    <div className='hw detail'>
      <Fields
        rows={[
          [t('status'), <Badge level={diskHealth(d)} />],
          [t('diskNode'), <NodeLink {...d} />],
          [t('model'), d.model],
          [t('serial'), d.serial],
          [t('type'), d.type?.toUpperCase()],
          ['SMART', d.smartRead ? d.health : t('noSmart')],
          [t('life'), <Life disk={d} limits={limits} detail />],
          [t('hours'), <Hours disk={d} />],
          [t('temp'), measured(d.tempC, '°C')],
          [t('alarms'), <Alarms disk={d} />],
        ]}
      />
      {manage && (
        <button className='link' onClick={manage}>
          <Icon name='settings-3' />
          {t('rules')}
        </button>
      )}
    </div>
  )
}

export default function MoaviDiskPanel({
  data,
  response,
  select,
  expanded,
  toggle,
  manage,
}: {
  data: Snapshot
  response: DiskData | null
  select: Select
  expanded: boolean
  toggle: () => void
  manage?: () => void
}) {
  const t = useLabels()
  const [only, setOnly] = useState(false)
  const { disks, issues, lowest, nodes, maxDiskTemp } = data
  const limits = response?.thresholds
  const count = disks.length
  const critical = issues.filter((d) => d.state === 'critical').length
  const show = (d: Disk) => select({ kind: 'disk', id: d.id })
  return (
    <>
      <section id='disks' tabIndex={-1}>
        <Head title={t('disks')} icon='hard-drive-2' hint='SMART'>
          {!!count && (
            <button className='link' aria-expanded={expanded} onClick={toggle}>
              {expanded ? t('collapse') : t('showDisks', { n: count })}
              <Icon name={expanded ? 'arrow-up-s' : 'arrow-right-s'} />
            </button>
          )}
        </Head>
        {nodes
          .filter((n) => n.error && !n.disks?.length)
          .map((n) => (
            <p className='readError' key={n.connId + '/' + n.node}>
              {n.node} · {t('readErr')} · {n.error}
            </p>
          ))}
        {!count ? (
          <Empty
            title={!response ? t('failed') : !response.enabled ? t('diskOff') : t('noDisks')}
            hint={response && !nodes.length ? t('diskHint') : undefined}
          >
            {manage && (
              <button className='link' onClick={manage}>
                {t('rules')}
              </button>
            )}
          </Empty>
        ) : (
          <div className='diskBody'>
            <div className='disknums'>
              <div>
                <small>{t('smartOk')}</small>
                <b>{disks.filter((d) => d.state === 'ok').length}</b>
                <small> / {t('diskCount', { n: count })}</small>
              </div>
              <div>
                <small>{t('lowest')}</small>
                <b className={'ink ' + lifeLevel(lowest?.lifePct, limits)}>{measured(lowest?.lifePct, '%')}</b>
              </div>
              <div>
                <small>{t('maxTemp')}</small>
                <b>{measured(maxDiskTemp, '°C')}</b>
              </div>
            </div>
            <div className='blocks'>
              {disks.map((d) => (
                <button
                  key={d.id}
                  onClick={() => show(d)}
                  className={diskHealth(d)}
                  title={[d.node, d.devpath, t(diskHealth(d)), measured(d.lifePct, '%')].join(' · ')}
                />
              ))}
            </div>
            {issues.map((d) => (
              <button className='diskIssue' key={d.id} onClick={() => show(d)}>
                <Badge level={diskHealth(d)} /> {d.node} · {d.devpath}
                <span>
                  {d.lifePct == null ? d.alarms?.[0]?.text : t('life') + ' ' + d.lifePct + '%'}{' '}
                  {d.lifeSource === 'rule' && '(' + t('est') + ')'}
                </span>
                <Icon name='arrow-right-s' />
              </button>
            ))}
          </div>
        )}
      </section>
      {expanded && !!count && (
        <section className='wide' id='smart' tabIndex={-1}>
          <Head
            title={t('diskTitle')}
            icon='hard-drive-2'
            hint={
              t('diskCount', { n: count }) +
              ' · ' +
              t('Critical') +
              ' ' +
              critical +
              ' · ' +
              t('Warning') +
              ' ' +
              (issues.length - critical)
            }
          >
            <Filter value={only} change={setOnly} total={count} count={issues.length} />
            {manage && (
              <button className='link' onClick={manage}>
                <Icon name='settings-3' />
                {t('monitor')}
              </button>
            )}
            <button className='link' onClick={toggle}>
              {t('collapse')}
            </button>
          </Head>
          {only && !issues.length ? (
            <Empty title={t('noAlarms')} />
          ) : (
            <Paged key={String(only)} rows={only ? issues : disks} size={10}>
              {(page) => (
                <table className='responsive diskTable'>
                  <thead>
                    <tr>
                      {(['status', 'diskNode', 'disk', 'type', 'life', 'hours', 'temp', 'alarms'] as const).map((k) => (
                        <th key={k}>{t(k)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {page.map((d) => (
                      <tr key={d.id} onClick={() => show(d)} className='clickable'>
                        <td>
                          <Badge level={diskHealth(d)} />
                        </td>
                        <td>
                          <NodeLink {...d} />
                        </td>
                        <td>
                          <button
                            className='link'
                            onClick={(e) => {
                              e.stopPropagation()
                              show(d)
                            }}
                          >
                            {d.devpath}
                          </button>
                          <small>{[d.model, d.serial].filter(Boolean).join(' · ')}</small>
                        </td>
                        <td data-label={t('type')}>{d.type?.toUpperCase()}</td>
                        <td data-label={t('life')}>
                          <Life disk={d} limits={limits} />
                        </td>
                        <td data-label={t('hours')}>
                          <Hours disk={d} />
                        </td>
                        <td data-label={t('temp')}>{measured(d.tempC, '°C')}</td>
                        <td data-label={t('alarms')}>
                          <Alarms disk={d} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Paged>
          )}
        </section>
      )}
    </>
  )
}
