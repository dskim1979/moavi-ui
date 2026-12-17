'use client'

// MOAVI 쿠버네티스 — 구성도: 들어오는 길에서 물리 서버까지 한 줄로. 하나를 누르면 거기에 걸린 길만 남김
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { Alert, Box, Button, ButtonBase, FormControlLabel, Switch, Typography } from '@mui/material'

import { chain, COLUMNS, layout, MAX_APPS, narrow, withHosts, type Column, type Item, type Topology, type Why } from '@/lib/moavi/kube/topology'

import { NamespacePick } from './CorePanels'
import type { PanelProps } from './MoaviKube'
import { COLORS, Dot, Loading, Problem, useT, useView } from './shared'
import { usePlacement } from './StatusPanels'

const CARD = 58
const STEP = CARD + 10
/** 카드가 차지하는 너비(%). 남는 사이에 선을 그림 */
const WIDE = 15
const left = (i: number) => (i * (100 - WIDE)) / (COLUMNS.length - 1)

const HEAD: Record<Column, [string, string]> = { entry: ['들어오는 길', 'Way in'], service: ['서비스', 'Service'], app: ['앱', 'App'], node: ['노드 (VM)', 'Node (VM)'], host: ['물리 서버', 'Server'] }
const WHY: Record<Why, [string, string]> = {
  noService: ['가리키는 서비스가 없습니다', 'The service it points to does not exist'], noPods: ['연결된 파드가 없습니다', 'No pod behind it'], notReady: ['연결된 파드가 모두 비정상입니다', 'No pod behind it is ready'],
  down: ['뒤의 서비스가 응답할 수 없습니다', 'The service behind it cannot answer'], nodeDown: ['노드가 정상이 아닙니다', 'The node is not ready'], oneHost: ['모두 서버 한 대에 있습니다', 'All copies are on one server'],
}
const KIND: Record<string, [string, string]> = { Static: ['노드 기본 구성', 'Node component'], Host: ['물리 서버', 'Server'], Pod: ['파드', 'Pod'] }

/** 고른 것 하나를 말로: 무엇이 이리로 오고, 멈추면 어디까지인지 */
function Picked({ item, t: topo, go, onClose }: { item: Item; t: Topology; go: PanelProps['go']; onClose: () => void }) {
  const t = useT()
  const on = chain(topo, item.id)
  const at = (c: Column) => topo.items.filter(i => i.col === c && i.id !== item.id && on.has(i.id))
  const names = (list: Item[]) => list.slice(0, 5).map(titleOf).join(', ') + (list.length > 5 ? t(` 외 ${list.length - 5}개`, ` and ${list.length - 5} more`) : '')
  const lines = COLUMNS.filter(c => c !== item.col).map(c => [c, at(c)] as const).filter(([, l]) => l.length)
  const kind = KIND[item.kind]
  // 'LoadBalancer' 같은 입구는 그 서비스의 다른 모습
  const open = item.col === 'host' || item.kind === 'Static' || item.kind === 'HTTPRoute' ? null : { kind: item.col === 'entry' && item.kind !== 'Ingress' ? 'Service' : item.kind, name: item.name, ...(item.namespace ? { ns: item.namespace } : {}) }

  return (
    <Box role='status' sx={{ border: 1, borderColor: 'primary.main', borderRadius: 2, p: 4, mb: 4, bgcolor: 'background.paper' }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap' }}>
        <Dot level={item.level} /><Typography fontWeight={700}>{titleOf(item)}</Typography>
        <Typography variant='body2' color='text.secondary'>{[kind ? t(...kind) : item.kind, titleOf(item) !== item.name && item.name, item.namespace, item.want !== undefined && t(`파드 ${item.ready}/${item.want} 정상`, `${item.ready}/${item.want} pods ready`)].filter(Boolean).join(' · ')}</Typography>
        <Box sx={{ ml: 'auto', display: 'flex', gap: 2 }}>{open && <Button size='small' onClick={() => go('resources', open)}>{t('자세히', 'Details')}</Button>}<Button size='small' onClick={onClose}>{t('모두 보기', 'Show all')}</Button></Box>
      </Box>
      {item.why && <Typography variant='body2' sx={{ mt: 2 }}>{t(...WHY[item.why])}</Typography>}
      {lines.map(([c, l]) => <Typography key={c} variant='body2' sx={{ mt: 1 }}><b>{t(...HEAD[c])} {l.length}</b> · {names(l)}</Typography>)}
      {!!item.disks?.length && <Typography variant='body2' sx={{ mt: 1 }}><b>{t('저장 공간', 'Storage')} {item.disks.length}</b> · {item.disks.join(', ')}</Typography>}
      {!lines.length && <Typography variant='body2' color='text.secondary' sx={{ mt: 1 }}>{t('이어진 것이 없습니다.', 'Nothing is connected.')}</Typography>}
    </Box>
  )
}

/** 들어오는 길은 사람이 아는 주소로 부름 */
const titleOf = (i: Item) => (i.col === 'entry' && i.note ? i.note : i.name)

function Card({ item, y, col, dim, picked, withNs, onPick }: { item: Item; withNs: boolean; y: number; col: number; dim: boolean; picked: boolean; onPick: () => void }) {
  const t = useT()
  const count = item.want !== undefined ? t(`파드 ${item.ready}/${item.want}`, `${item.ready}/${item.want} pods`) : ''
  const disks = item.disks?.length ? t(`저장 공간 ${item.disks.length}`, `${item.disks.length} volumes`) : ''
  const title = titleOf(item)
  const note = [count, item.why && t(...WHY[item.why]), !item.why && disks, title === item.name ? !item.why && item.note : item.name, withNs && item.col === 'app' && item.namespace].filter(Boolean).join(' · ') || (KIND[item.kind] ? t(...KIND[item.kind]) : item.kind)

  return (
    <ButtonBase aria-pressed={picked} title={`${item.namespace ? `${item.namespace} / ` : ''}${title}\n${note}`} onClick={onPick}
      sx={{ position: 'absolute', top: y, left: `${left(col)}%`, width: `${WIDE}%`, height: CARD, display: 'block', textAlign: 'left', px: 3, borderRadius: 1.5, border: 1, borderLeft: 4, borderColor: picked ? 'primary.main' : 'divider', borderLeftColor: COLORS[item.level], bgcolor: 'background.paper', opacity: dim ? 0.25 : 1, transition: 'opacity .15s', '&:hover': { bgcolor: 'action.hover' }, '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main' } }}>
      <Typography variant='body2' fontWeight={600} noWrap>{title}</Typography>
      <Typography variant='caption' color='text.secondary' noWrap component='p'>{note}</Typography>
    </ButtonBase>
  )
}

export default function TopologyPanel({ cluster, go }: PanelProps) {
  const t = useT()
  const [ns, setNs] = useState('')
  const [system, setSystem] = useState<boolean | null>(null)
  const [badOnly, setBadOnly] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const { data, error, isLoading } = useView<Topology>(cluster.id, 'topology', {}, 30_000)
  const placement = usePlacement(cluster.id)
  const all = useMemo(() => data && withHosts(data, placement.data?.places ?? []), [data, placement.data])
  // 사용자 앱이 하나도 없으면 시스템 앱을 보임 (빈 화면 대신)
  const showSystem = system ?? (!!all && !all.items.some(i => i.col === 'app' && !i.system))
  const shown = useMemo(() => all && narrow(all, { ns, system: showSystem, badOnly }), [all, ns, showSystem, badOnly])
  const at = useMemo(() => shown && layout(shown, STEP), [shown])
  const item = shown?.items.find(i => i.id === picked)
  const on = useMemo(() => (shown && item ? chain(shown, item.id) : null), [shown, item])
  const columnOf = useMemo(() => new Map(shown?.items.map(i => [i.id, i])), [shown])
  const count = (c: Column) => shown?.items.filter(i => i.col === c).length ?? 0
  const broken = shown?.items.filter(i => i.level === 'bad' && i.col !== 'host').length ?? 0

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap', mb: 3 }}>
        <NamespacePick id={cluster.id} value={ns} onChange={setNs} />
        {!ns && <FormControlLabel control={<Switch checked={showSystem} onChange={e => setSystem(e.target.checked)} />} label={t('시스템 앱 포함', 'Include system apps')} />}
        <FormControlLabel control={<Switch checked={badOnly} onChange={e => setBadOnly(e.target.checked)} />} label={t('문제 있는 길만', 'Only paths with a problem')} />
        {shown && <Typography variant='body2' color='text.secondary'>{broken ? t(`끊긴 곳 ${broken}개 · `, `${broken} broken · `) : ''}{t('하나를 누르면 이어진 것만 남습니다.', 'Press one to keep only what it is connected to.')}</Typography>}
      </Box>
      <Loading on={isLoading} />
      <Problem error={error} />
      {placement.error && <Alert severity='info' sx={{ mb: 3 }}>{t('VM 과 물리 서버는 읽지 못해 노드까지만 보여 줍니다.', 'The VMs and servers could not be read, so the map ends at the nodes.')}</Alert>}
      {!!shown?.hidden && <Alert severity='info' sx={{ mb: 3 }}>{t(`앱이 많아 문제 있는 것부터 ${MAX_APPS}개만 보여 줍니다. 나머지 ${shown.hidden}개는 네임스페이스를 골라 보세요.`, `Showing ${MAX_APPS} apps, the ones with problems first. Pick a namespace for the other ${shown.hidden}.`)}</Alert>}
      {item && shown && <Picked item={item} t={shown} go={go} onClose={() => setPicked(null)} />}
      {shown && at && (
        <Box sx={{ overflowX: 'auto', border: 1, borderColor: 'divider', borderRadius: 2, p: 4 }}>
          <Box sx={{ minWidth: 980 }}>
            <Box sx={{ position: 'relative', height: 30 }}>
              {COLUMNS.map((c, i) => <Typography key={c} variant='subtitle2' component='h3' noWrap sx={{ position: 'absolute', left: `${left(i)}%`, width: `${WIDE}%` }}>{t(...HEAD[c])} <Box component='span' sx={{ color: 'text.secondary', fontWeight: 400 }}>{count(c)}</Box></Typography>)}
            </Box>
            <Box sx={{ position: 'relative', height: at.height }}>
              <Box component='svg' aria-hidden viewBox={`0 0 100 ${at.height}`} preserveAspectRatio='none' sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                {shown.links.map(([a, b]) => {
                  const [from, to] = [columnOf.get(a)!, columnOf.get(b)!]
                  const [x1, x2] = [left(COLUMNS.indexOf(from.col)) + WIDE, left(COLUMNS.indexOf(to.col))]
                  const [y1, y2] = [at.y.get(a)! + CARD / 2, at.y.get(b)! + CARD / 2]
                  const lit = !!on && on.has(a) && on.has(b)
                  const bad = from.level === 'bad' && (from.col === 'entry' || from.col === 'service')

                  return <Box key={`${a}\n${b}`} component='path' d={`M${x1} ${y1} C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`} vectorEffect='non-scaling-stroke' strokeDasharray={bad ? '5 4' : undefined} sx={{ fill: 'none', stroke: bad ? COLORS.bad : 'var(--mui-palette-primary-main, #3b82f6)', strokeWidth: lit ? 2.5 : 1.25, opacity: on ? (lit ? 1 : 0.08) : 0.45 }} />
                })}
              </Box>
              {shown.items.map(i => <Card key={i.id} item={i} y={at.y.get(i.id)!} col={COLUMNS.indexOf(i.col)} withNs={!ns} dim={!!on && !on.has(i.id)} picked={i.id === picked} onPick={() => setPicked(i.id === picked ? null : i.id)} />)}
              {count('entry') === 0 && <Typography variant='body2' color='text.secondary' sx={{ position: 'absolute', left: 0, top: 4, width: `${WIDE}%` }}>{t('밖에서 들어오는 길이 없습니다.', 'Nothing is open to the outside.')}</Typography>}
              {count('app') === 0 && <Typography variant='body2' color='text.secondary' sx={{ position: 'absolute', left: `${left(2)}%`, top: 4, width: `${WIDE}%` }}>{badOnly ? t('문제 있는 앱이 없습니다.', 'No app has a problem.') : t('앱이 없습니다.', 'No apps.')}</Typography>}
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  )
}
