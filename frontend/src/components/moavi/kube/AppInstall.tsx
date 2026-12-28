'use client'

// MOAVI 쿠버네티스 — 앱 설치·바꾸기(앱 고르기 → 설정 → 미리 보기)와 설치된 앱의 상세·되돌리기·삭제
//  설치 전에 생기는 것·밖으로 열리는 것·강한 권한을 먼저 보여 줌
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useState, type ReactNode } from 'react'

import useSWR from 'swr'
import { Alert, Autocomplete, Box, Button, ButtonBase, Chip, Dialog, DialogActions, DialogContent, Link as MuiLink, MenuItem, Step, StepLabel, Stepper, Tab, Tabs, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { asksOf, CATALOG, fill, SETS, startAnswers, unanswered, type Answers, type AppArea, type CatalogApp } from '@/lib/moavi/kube/helm/catalog'
import type { Change, Plan, PlanRow } from '@/lib/moavi/kube/helm/plan'
import { older } from '@/lib/moavi/kube/helm/version'

import AppLogo from './AppLogo'
import { AskFields, SetCard } from './AppSets'
import RepoLogins from './RepoLogins'
import { helmError, releaseState, warnText } from './helmText'
import { api, ApiError, BASE, Confirm, DiffView, Dot, explain, Loading, Problem, Rows, Section, State, useAgo, useT, useView } from './shared'

type Ref = { from: 'repo'; url: string; chart: string; version: string } | { from: 'oci'; url: string; version: string } | { from: 'file'; data: string }
interface Source { url: string; chart?: string; data?: string; file?: string }
interface ChartInfo { name: string; version: string; appVersion: string; description: string; home: string; library: boolean; values: string }
interface Current { name: string; namespace: string; chart: string; chartVersion: string; values: string; source: { url: string; chart?: string } | null; blocked: string }
export interface AppRef { namespace: string; name: string }

const NAME = /^[a-z0-9]([-a-z0-9]{0,51}[a-z0-9])?$/
const MAX_FILE = 5 * 1024 * 1024
export const helmApi = <T,>(id: string, op: string, body: object = {}) => api<T>(`${BASE}/${id}/helm`, { method: 'POST', body: JSON.stringify({ op, ...body }) })

export function HelmProblem({ error }: { error: unknown }) {
  const t = useT()
  const e = error as ApiError | null
  if (!e) return null
  const own = e.code?.startsWith('helm.') ? helmError(e.code.slice(5), t) : null

  return (
    <Alert severity='error' sx={{ my: 2 }}>
      {own?.text ?? explain(e, t)}
      {own?.detail && e.body?.detail && <Box component='pre' sx={{ m: 0, mt: 2, fontSize: 12, whiteSpace: 'pre-wrap', wordBreak: 'break-word', maxHeight: 200, overflow: 'auto' }}>{e.body.detail}</Box>}
    </Alert>
  )
}

/** 확인 창: 오류를 사람이 읽을 말로 바꿔 던짐 */
const spoken = async (run: Promise<unknown>, t: ReturnType<typeof useT>) => {
  try { await run } catch (e) {
    const own = (e as ApiError).code?.startsWith('helm.') ? helmError((e as ApiError).code!.slice(5), t) : null
    throw own ? new Error(`${own.text}${own.detail && (e as ApiError).body?.detail ? ` (${(e as ApiError).body.detail})` : ''}`) : e
  }
}

// ---------- 고르기 ----------

const AREAS: [AppArea | '', string, string, string][] = [
  ['', 'ri-apps-2-line', '전체', 'All'], ['watch', 'ri-line-chart-line', '모니터링·비용', 'Monitoring and cost'], ['secure', 'ri-shield-check-line', '보안', 'Security'], ['dev', 'ri-git-branch-line', '개발·배포', 'Development'],
  ['data', 'ri-database-2-line', '데이터·저장소', 'Data and storage'], ['net', 'ri-node-tree', '네트워크·확장', 'Network and scaling'], ['work', 'ri-team-line', '업무', 'Work'],
]

const Shelf = ({ title, note, children }: { title: string; note?: string; children: ReactNode }) => (
  <Box component='section' sx={{ mb: 6 }}>
    <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 3, mb: 3, flexWrap: 'wrap' }}><Typography variant='subtitle1' component='h3' fontWeight={700}>{title}</Typography>{note && <Typography variant='caption' color='text.secondary'>{note}</Typography>}</Box>
    <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))' }}>{children}</Box>
  </Box>
)

function AppCard({ app: a, has, onPick }: { app: CatalogApp; has: boolean; onPick: (s: Source, app: CatalogApp) => void }) {
  const t = useT()

  return (
    <ButtonBase onClick={() => onPick({ url: a.repo, chart: a.chart }, a)} sx={{
      display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', textAlign: 'left', gap: 3, p: 4, borderRadius: 2, border: 1, borderColor: 'divider',
      background: `linear-gradient(160deg, ${a.color}33, transparent 60%)`, transition: 'transform .15s, box-shadow .15s, border-color .15s',
      '&:hover, &:focus-visible': { borderColor: a.color, transform: 'translateY(-2px)', boxShadow: `0 8px 24px ${a.color}40` }, '@media (prefers-reduced-motion: reduce)': { transition: 'none', '&:hover, &:focus-visible': { transform: 'none' } },
    }}>
      <Box sx={{ display: 'flex', gap: 3, alignItems: 'center' }}>
        <AppLogo chart={a.chart} size={48} />
        <Box sx={{ minWidth: 0 }}><Typography fontWeight={700} lineHeight={1.3}>{a.product}</Typography><Typography variant='body2' color='text.secondary'>{t(...a.title)}</Typography></Box>
        {has && <Chip size='small' color='success' label={t('설치됨', 'Installed')} sx={{ ml: 'auto' }} />}
      </Box>
      <Typography variant='body2'>{t(...a.what)}</Typography>
      {a.gain && <Typography variant='body2' sx={{ display: 'flex', gap: 1.5, color: 'primary.main', '[data-dark] &': { color: 'color-mix(in srgb, #7db4ff 50%, var(--mui-palette-text-primary))' } }}><i className='ri-links-line' aria-hidden style={{ marginTop: 2, flexShrink: 0 }} />{t(...a.gain)}</Typography>}
    </ButtonBase>
  )
}

function Pick({ id, installed, onTogether, onPick }: { id: string; installed: string[]; onTogether?: (charts: string[]) => void; onPick: (s: Source, app?: CatalogApp) => void }) {
  const t = useT()
  const [tab, setTab] = useState('catalog')
  const [area, setArea] = useState<AppArea | ''>('')
  const [find, setFind] = useState('')
  const word = find.trim().toLowerCase()
  const shown = CATALOG.filter(a => !a.part && (!area || a.area === area) && (!word || [a.product, a.chart, ...a.title, ...a.what].some(x => x.toLowerCase().includes(word))))
  const [url, setUrl] = useState('')
  const [charts, setCharts] = useState<{ name: string; version: string; description: string }[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const open = async (pick?: string) => {
    const at = (pick ?? url).trim()
    if (pick) setUrl(pick)
    if (at.startsWith('oci://')) return onPick({ url: at })
    setBusy(true)
    setError(null)
    setCharts(null)
    try { setCharts((await helmApi<{ charts: any[] }>(id, 'list', { url: at })).charts) } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const upload = (f?: File) => {
    if (!f) return
    setError(null)
    if (f.size > MAX_FILE) return setError(new ApiError('', 400, 'helm.tooLarge'))
    const r = new FileReader()
    r.onload = () => onPick({ url: '', data: String(r.result).split(',')[1] ?? '', file: f.name })
    r.readAsDataURL(f)
  }

  return (
    <Box>
      <Tabs value={tab} onChange={(_, v) => { setTab(v); setError(null) }} sx={{ mb: 4 }}><Tab value='catalog' label={t('추천 앱', 'Suggested')} /><Tab value='repo' label={t('저장소 주소', 'Repository')} /><Tab value='file' label={t('차트 파일', 'Chart file')} /></Tabs>
      <Loading on={busy} />
      <HelmProblem error={error} />
      {tab === 'catalog' && (
        <>
          <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', mb: 5 }}>
            <TextField size='small' value={find} onChange={e => setFind(e.target.value)} placeholder={t('앱 찾기', 'Find an app')} sx={{ width: 240, mr: 2 }} slotProps={{ htmlInput: { 'aria-label': t('앱 찾기', 'Find an app') }, input: { startAdornment: <i className='ri-search-line' aria-hidden style={{ marginRight: 8, opacity: 0.6 }} /> } }} />
            {AREAS.map(([a, icon, ko, en]) => <Chip key={a} icon={<i className={icon} aria-hidden />} label={t(ko, en)} color={area === a ? 'primary' : 'default'} variant={area === a ? 'filled' : 'outlined'} aria-pressed={area === a} onClick={() => setArea(a)} />)}
          </Box>
          {onTogether && !area && !word && <Shelf title={t('한 번에 설치', 'Install together')} note={t('함께 쓰는 앱을 순서대로 설치합니다', 'Apps that belong together, in the right order')}>{SETS.map(s => <SetCard key={s.id} set={s} note={`${s.charts.filter(c => installed.includes(c)).length}/${s.charts.length}`} onClick={() => onTogether(s.charts)} />)}</Shelf>}
          {shown.some(a => a.gain) && <Shelf title={t('MOAVI 와 함께 쓰면 좋은 앱', 'Works with MOAVI')} note={t('설치하면 MOAVI 화면에 바로 이어집니다', 'Connected to the MOAVI screens once installed')}>{shown.filter(a => a.gain).map(a => <AppCard key={a.chart} app={a} has={installed.includes(a.chart)} onPick={onPick} />)}</Shelf>}
          {shown.some(a => !a.gain) && <Shelf title={t('더 많은 앱', 'More apps')}>{shown.filter(a => !a.gain).map(a => <AppCard key={a.chart} app={a} has={installed.includes(a.chart)} onPick={onPick} />)}</Shelf>}
          {!shown.length && <Typography color='text.secondary' sx={{ py: 10, textAlign: 'center' }}>{t("찾는 앱이 없습니다. '저장소 주소'에서 다른 차트를 설치할 수 있습니다.", "No such app here. Other charts can be installed from 'Repository'.")}</Typography>}
          <Typography variant='caption' color='text.secondary' component='p'>{t(`앱은 만든 곳이 직접 내는 차트로 설치합니다. 공식 차트가 없는 ${CATALOG.filter(a => a.by).map(a => `${a.product}(${a.by})`).join(', ')}는 괄호 안의 곳이 낸 차트를 씁니다. 로고는 각 프로젝트의 상표입니다.`, `Apps are installed from the charts of their makers. ${CATALOG.filter(a => a.by).map(a => `${a.product} (${a.by})`).join(', ')} have no official chart and use the one named in brackets. Logos are trademarks of their projects.`)}</Typography>
        </>
      )}
      {tab === 'repo' && (
        <Box component='form' onSubmit={e => { e.preventDefault(); void open() }}>
          <Box sx={{ display: 'flex', gap: 3, alignItems: 'flex-start' }}>
            <TextField fullWidth size='small' label={t('저장소 주소', 'Repository address')} placeholder='https://charts.example.com' value={url} onChange={e => setUrl(e.target.value)} helperText={t('https:// 저장소나 oci:// 로 시작하는 차트 주소', 'An https:// repository, or the oci:// address of a chart')} slotProps={{ htmlInput: { spellCheck: false, autoComplete: 'off' } }} />
            <Button type='submit' variant='contained' disabled={busy || !url.trim()}>{t('열기', 'Open')}</Button>
          </Box>
          <RepoLogins busy={busy} onOpen={u => void open(u)} />
          {charts && <Box sx={{ mt: 4 }}><Autocomplete options={charts} getOptionLabel={c => c.name} isOptionEqualToValue={(a, b) => a.name === b.name} onChange={(_, c) => c && onPick({ url: url.trim(), chart: c.name })} noOptionsText={t('차트가 없습니다.', 'No charts.')}
            renderOption={({ key, ...p }, c) => <li key={key} {...p}><AppLogo chart={c.name} size={32} /><Box sx={{ ml: 3, minWidth: 0 }}><Typography variant='body2'>{c.name} <Typography component='span' variant='caption' color='text.secondary'>{c.version}</Typography></Typography><Typography variant='caption' color='text.secondary'>{c.description}</Typography></Box></li>}
            renderInput={p => <TextField {...p} size='small' autoFocus label={t(`차트 고르기 (${charts.length}개)`, `Choose a chart (${charts.length})`)} />} /></Box>}
        </Box>
      )}
      {tab === 'file' && (
        <Box sx={{ border: 1, borderStyle: 'dashed', borderColor: 'divider', borderRadius: 1, p: 8, textAlign: 'center' }} onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); upload(e.dataTransfer.files[0]) }}>
          <Typography variant='body2' sx={{ mb: 3 }}>{t('인터넷이 안 되는 곳에서는 받아 둔 차트 파일(.tgz, 5MB 까지)을 올리세요. 앱 이미지는 클러스터가 받을 수 있는 곳에 따로 있어야 합니다.', 'Without internet access, upload a chart file (.tgz, up to 5 MB). The app images must be somewhere the cluster can fetch them.')}</Typography>
          <Button component='label' variant='outlined'>{t('파일 고르기', 'Choose a file')}<input hidden type='file' accept='.tgz,.gz' aria-label={t('차트 파일', 'Chart file')} onChange={e => upload(e.target.files?.[0])} /></Button>
        </Box>
      )}
    </Box>
  )
}

// ---------- 미리 보기 ----------

const CHANGES: [Change, string, string, string][] = [['add', '새로 만듦', 'Created', 'ok'], ['change', '바뀜', 'Changed', 'warn'], ['remove', '없어짐', 'Removed', 'bad'], ['same', '그대로', 'Unchanged', 'idle']]

function PlanView({ plan }: { plan: Plan }) {
  const t = useT()
  const [only, setOnly] = useState<Change | null>(null)
  const [diff, setDiff] = useState<PlanRow | null>(null)
  const rows = plan.rows.filter(r => (only ? r.change === only : r.change !== 'same'))
  const list = (title: string, lines: ReactNode[]) => lines.length > 0 && <Box><Typography variant='subtitle2'>{title}</Typography>{lines.map((x, i) => <Typography key={i} variant='body2' sx={{ wordBreak: 'break-all' }}>{x}</Typography>)}</Box>
  const label = (c: Change) => { const x = CHANGES.find(y => y[0] === c)!; return <State level={x[3]}>{t(x[1], x[2])}</State> }

  return (
    <Box sx={{ display: 'grid', gap: 4 }}>
      <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
        {CHANGES.map(([c, ko, en, level]) => {
          const n = plan.rows.filter(r => r.change === c).length

          return n > 0 && <ButtonBase key={c} aria-pressed={only === c} onClick={() => setOnly(only === c ? null : c)} sx={{ gap: 2, px: 4, py: 2, borderRadius: 1, border: 1, borderColor: only === c ? 'primary.main' : 'divider' }}><Dot level={level} /><Typography variant='body2'>{t(ko, en)}</Typography><Typography fontWeight={700}>{n}</Typography></ButtonBase>
        })}
      </Box>
      {plan.warnings.length > 0 && (
        <Alert severity='warning'>
          <Typography variant='subtitle2'>{t('알고 설치하세요', 'Know before you install')}</Typography>
          {[...new Set(plan.warnings.map(w => w.code))].map(code => <Typography key={code} variant='body2'>{warnText(code, t)}: {[...new Set(plan.warnings.filter(w => w.code === code).map(w => w.target))].join(', ')}</Typography>)}
        </Alert>
      )}
      {plan.crds > 0 && <Alert severity='info'>{t(`클러스터 전체에 새 자원 종류 ${plan.crds}개를 더합니다. 앱을 지워도 남을 수 있습니다.`, `Adds ${plan.crds} resource kinds to the whole cluster. They may stay after the app is removed.`)}</Alert>}
      {plan.crdsLeft > 0 && <Alert severity='info'>{t(`이 차트가 가져오는 자원 종류 ${plan.crdsLeft}개는 Helm 이 버전을 올릴 때 함께 바꾸지 않습니다. 차트 안내에 새 버전의 종류를 먼저 적용하라고 되어 있는지 확인하세요.`, `Helm does not update the ${plan.crdsLeft} resource kinds of this chart when the version changes. Check whether the chart asks you to apply the new ones first.`)}</Alert>}
      <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>
        {list(t('밖에서 들어오는 길', 'Open to the outside'), plan.open.map(o => `${o.name} · ${o.kind}${o.detail ? ` · ${o.detail}` : ''}`))}
        {list(t('저장 공간', 'Storage'), plan.disks.map(d => `${d.name} · ${d.size}${d.each ? t(' (파드마다)', ' (each pod)') : ''}${d.storageClass ? ` · ${d.storageClass}` : ''}`))}
      </Box>
      <Rows rows={rows} keyOf={(r, i) => `${r.kind}/${r.namespace}/${r.name}/${i}`} empty={t('바뀌는 것이 없습니다.', 'Nothing changes.')} max={260} onPick={rows.some(r => r.diff) ? r => setDiff(r.diff ? r : null) : undefined} columns={[
        { head: t('변화', 'Change'), cell: r => label(r.change), width: 110 }, { head: t('종류', 'Kind'), cell: r => <>{r.kind}{r.hook && <Typography variant='caption' color='text.secondary'> · {t('설치 중에 실행', 'runs during install')}</Typography>}</> },
        { head: t('이름', 'Name'), cell: r => r.name }, { head: t('네임스페이스', 'Namespace'), cell: r => r.namespace || t('클러스터 전체', 'Whole cluster') },
      ]} />
      {diff?.diff && <Box><Typography variant='subtitle2' sx={{ mb: 1 }}>{diff.kind} {diff.name}</Typography><DiffView lines={diff.diff} /></Box>}
      {list(t(`내려받을 이미지 ${plan.images.length}개`, `${plan.images.length} images to fetch`), plan.images)}
    </Box>
  )
}

// ---------- 설치·바꾸기 ----------

export default function AppInstall({ id, installed, app, onTogether, onClose, onDone }: { id: string; installed: string[]; app?: AppRef; onTogether?: (charts: string[]) => void; onClose: () => void; onDone: (a: AppRef) => void }) {
  const t = useT()
  const [at, setAt] = useState(0)
  const [busy, setBusy] = useState(!!app)
  const [error, setError] = useState<unknown>(null)
  const [source, setSource] = useState<Source | null>(null)
  const [picked, setPicked] = useState<CatalogApp>()
  const [answers, setAnswers] = useState<Answers>({})
  const [versions, setVersions] = useState<{ version: string; appVersion: string }[]>([])
  const [info, setInfo] = useState<ChartInfo | null>(null)
  const [now, setNow] = useState<Current | null>(null)
  const [v, setV] = useState({ ns: app?.namespace ?? '', release: app?.name ?? '', values: '' })
  const [preview, setPreview] = useState<{ sha: string; checked: boolean; plan: Plan } | null>(null)
  const refOf = (s: Source, version: string): Ref => (s.data ? { from: 'file', data: s.data } : s.url.startsWith('oci://') ? { from: 'oci', url: s.url, version } : { from: 'repo', url: s.url, chart: s.chart!, version })

  const work = async (run: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    try { await run() } catch (e) { setError(e) } finally { setBusy(false) }
  }
  const load = async (s: Source, version?: string, cur = now) => {
    let pick = version ?? ''
    if (!version && !s.data) {
      const list = (await helmApi<{ versions: { version: string; appVersion: string }[] }>(id, 'list', { url: s.url, chart: s.chart })).versions
      if (!list.length) throw new ApiError('', 400, 'helm.noVersion')
      setVersions(list)
      // 미리 내놓은 버전(-rc 등)은 직접 고를 때만
      const best = CATALOG.find(x => x.chart === s.chart && x.repo === s.url)?.version ?? CATALOG.find(x => x.repo === s.url && s.url.startsWith('oci://'))?.version
      const has = (v?: string) => !!v && list.some(x => x.version === v)
      // 권하는 버전 먼저. 이미 그보다 새 것을 쓰면 낮추지 않음
      pick = has(best) && !(cur && older(best!, cur.chartVersion)) ? best! : has(cur?.chartVersion) && best ? cur!.chartVersion : (list.find(x => !x.version.includes('-')) ?? list[0]).version
    } else if (s.data) setVersions([])
    const c = await helmApi<ChartInfo>(id, 'chart', { ref: refOf(s, pick) })
    if (app && now && c.name !== now.chart) throw new ApiError('', 400, 'helm.otherChart', { detail: `${now.chart} ≠ ${c.name}` })
    setInfo(c)
    setSource(s)
  }
  const choose = (s: Source, a?: CatalogApp) => {
    // 먼저 있어야 하는 앱이 없으면 함께 설치
    if (!app && onTogether && a?.with?.some(c => !installed.includes(c))) return onTogether([a.chart])
    void work(async () => {
      await load(s)
      setPicked(a)
      if (!app) setV(x => ({ ns: a?.namespace ?? x.ns, release: a?.release ?? '', values: a?.values ?? '' }))
      setAnswers(a ? startAnswers(a) : {})
      setAt(1)
    })
  }
  useEffect(() => {
    if (!app) return
    let live = true
    void (async () => {
      try {
        const c = await helmApi<Current>(id, 'current', { ns: app.namespace, release: app.name })
        if (!live) return
        setNow(c)
        setV({ ns: app.namespace, release: app.name, values: c.values })
        // 출처를 모르면(파일로 올렸거나 다른 곳에서 설치) 고르기부터
        if (c.source?.url) { await load(c.source, undefined, c); if (live) setAt(1) }
      } catch (e) { if (live) setError(e) } finally { if (live) setBusy(false) }
    })()

    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /** 추천 앱이면 우리 설명으로 (설정을 바꿀 때도) */
  const about = picked ?? CATALOG.find(a => a.chart === info?.name && a.repo === source?.url)
  const body = () => ({ ref: refOf(source!, info!.version), ns: v.ns, release: v.release, values: fill(picked, v.values, answers), upgrade: !!app })
  const look = () => work(async () => { setPreview(await helmApi(id, 'preview', body())); setAt(2) })
  const go = () => work(async () => { await helmApi(id, 'apply', { ...body(), sha: preview!.sha }); onDone({ namespace: v.ns, name: v.release }) })
  const ready = !!info && !info.library && NAME.test(v.release) && NAME.test(v.ns) && !unanswered(picked, v.values, answers).length
  const back = () => { setError(null); setPreview(null); setAt(at - 1) }

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth={at ? 'md' : 'lg'} fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-apps-2-add-line' />}>{app ? t(`${app.name} 설정·버전 바꾸기`, `Change ${app.name}`) : t('앱 설치', 'Install an app')}</AppDialogTitle>
      <DialogContent>
        <Stepper activeStep={at} sx={{ my: 4 }}>{[t('앱 고르기', 'App'), t('설정', 'Settings'), t('미리 보기', 'Preview')].map(x => <Step key={x}><StepLabel>{x}</StepLabel></Step>)}</Stepper>
        <Loading on={busy} />
        <HelmProblem error={error} />
        {at === 0 && (
          <>
            {app && now && !now.source?.url && <Alert severity='info' sx={{ mb: 4 }}>{t(`'${now.chart}' 차트를 어디서 받는지 모릅니다. 저장소 주소를 적거나 새 버전의 차트 파일을 올리세요.`, `MOAVI does not know where the '${now.chart}' chart comes from. Give its repository, or upload the file of the new version.`)}</Alert>}
            {(!app || now) && <Box inert={busy}><Pick id={id} installed={installed} onTogether={app ? undefined : onTogether} onPick={choose} /></Box>}
          </>
        )}
        {at === 1 && info && (
          <Box sx={{ display: 'grid', gap: 4 }}>
            <Box sx={{ display: 'flex', gap: 3, alignItems: 'center' }}><AppLogo chart={info.name} size={48} /><Box>
              <Typography fontWeight={700}>{about?.product ?? info.name}</Typography>
              <Typography variant='body2' color='text.secondary'>{about ? t(...about.what) : info.description} {info.home && <MuiLink href={info.home} target='_blank' rel='noreferrer noopener'>{t('홈페이지', 'Website')}</MuiLink>}</Typography>
            </Box></Box>
            {picked?.needs && <Alert severity='info'>{t(...picked.needs)}</Alert>}
            {picked && !app && <AskFields app={picked} asks={asksOf(picked).filter(q => v.values.includes(`{{${q.key}}}`))} answers={answers} onChange={setAnswers} />}
            {info.library && <Alert severity='error'>{t('다른 차트가 쓰는 부품이라 혼자 설치할 수 없습니다.', 'This is a library for other charts and cannot be installed.')}</Alert>}
            <Box sx={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {versions.length ? <TextField select size='small' sx={{ width: 240 }} label={t('차트 버전', 'Chart version')} value={info.version} disabled={busy} onChange={e => void work(() => load(source!, e.target.value))}>{(versions.some(x => x.version === info.version) ? versions : [{ version: info.version, appVersion: info.appVersion }, ...versions]).map(x => <MenuItem key={x.version} value={x.version}>{x.version}{x.appVersion && ` · ${t('앱', 'app')} ${x.appVersion}`}{now?.chartVersion === x.version && ` · ${t('지금', 'current')}`}{about?.version === x.version && ` · ${t('권장', 'advised')}`}</MenuItem>)}</TextField>
                : <TextField size='small' sx={{ width: 240 }} label={t('차트 버전', 'Chart version')} value={`${info.version} (${source?.file ?? ''})`} disabled />}
              <TextField size='small' sx={{ width: 220 }} label={t('앱 이름', 'App name')} value={v.release} disabled={!!app} error={!!v.release && !NAME.test(v.release)} helperText={app ? undefined : t('영문 소문자·숫자·-', 'a-z, 0-9 and -')} onChange={e => setV({ ...v, release: e.target.value.trim() })} />
              <TextField size='small' sx={{ width: 220 }} label={t('네임스페이스', 'Namespace')} value={v.ns} disabled={!!app} error={!!v.ns && !NAME.test(v.ns)} helperText={app ? undefined : t('없으면 새로 만듭니다', 'Created if missing')} onChange={e => setV({ ...v, ns: e.target.value.trim() })} />
            </Box>
            <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant='subtitle2' sx={{ mb: 1 }}>{t('바꿀 설정값만 적기', 'Only the values to change')}</Typography>
                <TextField multiline minRows={14} maxRows={14} fullWidth value={v.values} placeholder={t('비워 두면 기본값으로 설치합니다', 'Empty: the defaults')} onChange={e => setV({ ...v, values: e.target.value })} slotProps={{ htmlInput: { 'aria-label': t('설정값 (YAML)', 'Values (YAML)'), spellCheck: false, style: { fontFamily: 'monospace', fontSize: 12 } } }} />
                {app && v.values.includes('••') && <Typography variant='caption' color='text.secondary'>{t("'••••••' 는 가려 둔 비밀값입니다. 그대로 두면 지금 값을 씁니다.", "'••••••' is a hidden secret. Left as it is, the current value stays.")}</Typography>}
              </Box>
              <Box sx={{ minWidth: 0 }}>
                <Typography variant='subtitle2' sx={{ mb: 1 }}>{t('차트의 기본값 (참고)', 'Defaults of the chart')}</Typography>
                <Box component='pre' tabIndex={0} sx={{ m: 0, p: 3, height: 316, overflow: 'auto', fontSize: 12, fontFamily: 'monospace', bgcolor: 'action.hover', borderRadius: 1 }}>{info.values}</Box>
              </Box>
            </Box>
          </Box>
        )}
        {at === 2 && preview && (
          <>
            <Typography variant='body2' color='text.secondary' sx={{ mb: 4 }}>{v.ns}/{v.release} · {info!.name} {now && now.chartVersion !== info!.version ? `${now.chartVersion} → ` : ''}{info!.version} · {t('아직 아무것도 바꾸지 않았습니다.', 'Nothing has been changed yet.')}</Typography>
            {!preview.checked && <Alert severity='info' sx={{ mb: 4 }}>{t('새 자원 종류를 함께 가져오는 앱이라, 클러스터가 모두 받아들이는지는 설치할 때 확인됩니다.', 'This app brings its own resource kinds, so whether the cluster accepts everything is only known when it is installed.')}</Alert>}
            <PlanView plan={preview.plan} />
          </>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={at > (app && now?.source?.url ? 1 : 0) ? back : onClose} disabled={busy}>{at > (app && now?.source?.url ? 1 : 0) ? t('이전', 'Back') : t('취소', 'Cancel')}</Button>
        {at === 1 && <Button variant='contained' disabled={busy || !ready} onClick={look}>{t('미리 보기', 'Preview')}</Button>}
        {at === 2 && <Button variant='contained' disabled={busy} onClick={go}>{app ? t('바꾸기', 'Apply') : t('설치', 'Install')}</Button>}
      </DialogActions>
    </Dialog>
  )
}

// ---------- 설치된 앱 ----------

export function AppDetail({ id, app, canManage, onChange, onClose, onGone, onShow }: { id: string; app: AppRef; canManage: boolean; onChange: () => void; onClose: () => void; onGone: () => void; onShow: (kind: string, name: string) => void }) {
  const t = useT()
  const ago = useAgo()
  const [back, setBack] = useState<number | null>(null)
  const [remove, setRemove] = useState(false)
  const [poll, setPoll] = useState(4000)
  const { data: d, error, isLoading, mutate } = useView(id, 'helm', { ns: app.namespace, name: app.name }, poll)
  const own = useSWR<Current, ApiError>(canManage ? ['helm-own', id, app.namespace, app.name] : null, () => helmApi<Current>(id, 'current', { ns: app.namespace, release: app.name }), { revalidateOnFocus: false, shouldRetryOnError: false })
  const gone = useSWR<{ rows: PlanRow[]; kept: PlanRow[]; crds: string[]; disks: string[] }, ApiError>(remove ? ['helm-removal', id, app.namespace, app.name] : null, () => helmApi<any>(id, 'removal', { ns: app.namespace, release: app.name }), { revalidateOnFocus: false, shouldRetryOnError: false })
  const last = d?.history?.[0]
  const pending = /^(pending|uninstalling)/.test(last?.status ?? '')
  const workloads = (d?.workloads ?? []) as { kind: string; name: string; want: number; ready: number; level: string }[]
  const waiting = workloads.some(w => w.ready < w.want)
  useEffect(() => { setPoll(pending || waiting ? 4000 : 0) }, [pending, waiting])
  const old = last && Date.now() - Date.parse(last.updated) > 16 * 60_000
  const can = canManage && own.data && !own.data.blocked && (!pending || old)
  const state = (s: string) => { const [level, text] = releaseState(s, t); return <State level={level}>{text}</State> }

  return (
    <Dialog open onClose={onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={onClose}>{app.name} · {app.namespace}</AppDialogTitle>
      <DialogContent>
        <Loading on={isLoading || pending} />
        <Problem error={(error as ApiError)?.status === 404 && d ? null : error} />
        {own.data?.blocked && <Alert severity='info' sx={{ mb: 4 }}>{helmError(own.data.blocked, t)?.text}</Alert>}
        {d && last && (
          <>
            <Box sx={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', mb: 4 }}>
              <AppLogo chart={last.chart} size={40} />{state(last.status)}<Typography variant='body2'>{last.chart} {last.chartVersion}</Typography>
              {canManage && own.data && !own.data.blocked && <Box sx={{ ml: 'auto', display: 'flex', gap: 2 }}><Button size='small' variant='outlined' disabled={!can || pending} onClick={onChange}>{t('설정·버전 바꾸기', 'Change')}</Button><Button size='small' color='error' disabled={!can} onClick={() => setRemove(true)}>{t('삭제', 'Remove')}</Button></Box>}
            </Box>
            {last.status === 'failed' && <Alert severity='error' sx={{ mb: 4, wordBreak: 'break-word' }}>{last.description}</Alert>}
            {pending && old && <Alert severity='warning' sx={{ mb: 4 }}>{t('작업이 중간에 끊긴 것 같습니다. 이전 개정으로 되돌리거나 삭제한 뒤 다시 하세요.', 'This seems to have been cut off. Roll back to an earlier revision, or remove it and try again.')}</Alert>}
            {workloads.length > 0 && (
              <Section title={t('지금 상태', 'State now')} note={waiting ? t('이미지를 받고 시작하는 데 몇 분 걸릴 수 있습니다.', 'Fetching images and starting may take some minutes.') : t('모두 준비됐습니다.', 'Everything is ready.')}>
                <Rows rows={workloads} keyOf={w => `${w.kind}/${w.name}`} empty='' onPick={w => onShow(w.kind, w.name)} columns={[{ head: t('이름', 'Name'), cell: w => <State level={w.ready < w.want ? 'warn' : 'ok'}>{w.name}</State> }, { head: t('종류', 'Kind'), cell: w => w.kind }, { head: t('준비', 'Ready'), cell: w => `${w.ready}/${w.want}` }]} />
              </Section>
            )}
            <Typography variant='subtitle2' sx={{ mb: 1 }}>{t('지나온 개정', 'Revisions')}</Typography>
            <Rows rows={d.history as any[]} keyOf={r => String(r.revision)} empty='' columns={[{ head: t('개정', 'Revision'), cell: r => r.revision }, { head: t('상태', 'State'), cell: r => state(r.status) }, { head: t('차트', 'Chart'), cell: r => `${r.chart} ${r.chartVersion}` }, { head: t('바뀐 때', 'Updated'), cell: r => ago(r.updated) }, { head: t('내용', 'Description'), cell: r => r.description },
              ...(can ? [{ head: ' ', cell: (r: any) => r.revision !== last.revision && ['superseded', 'deployed'].includes(r.status) && <Button size='small' sx={{ whiteSpace: 'nowrap' }} onClick={() => setBack(r.revision)}>{t('이걸로 되돌리기', 'Roll back')}</Button> }] : [])]} />
            <Typography variant='subtitle2' sx={{ mt: 4 }}>{t('만든 자원', 'Resources')}</Typography>
            <Typography variant='body2'>{[...new Set(d.resources as string[])].map(x => `${x} ${(d.resources as string[]).filter(y => y === x).length}`).join(' · ')}</Typography>
            {d.notes && <><Typography variant='subtitle2' sx={{ mt: 4 }}>{t('차트의 안내', 'Notes of the chart')}</Typography><Box component='pre' sx={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{d.notes}</Box></>}
          </>
        )}
      </DialogContent>
      {back !== null && <Confirm title={t(`${app.name} 되돌리기`, `Roll back ${app.name}`)} text={t(`개정 ${back} 의 버전과 설정으로 되돌립니다. 새 개정이 만들어지며, 앱이 저장한 자료는 되돌아가지 않습니다.`, `Goes back to the version and values of revision ${back}, as a new revision. Data the app has stored does not go back.`)} button={t('되돌리기', 'Roll back')} onClose={() => setBack(null)} onRun={async () => { await spoken(helmApi(id, 'rollback', { ns: app.namespace, release: app.name, revision: back }), t); setPoll(4000); await mutate() }} />}
      {remove && (
        <Confirm danger typed={app.name} title={t(`${app.name} 삭제`, `Remove ${app.name}`)} button={t('삭제', 'Remove')} onClose={() => setRemove(false)} onRun={async () => { if (!gone.data) throw new Error(t('무엇이 없어지는지 아직 확인하지 못했습니다.', 'What will be removed is not known yet.')); await spoken(helmApi(id, 'uninstall', { ns: app.namespace, release: app.name }), t); onGone() }}>
          <Loading on={gone.isLoading} />
          <HelmProblem error={gone.error} />
          {gone.data && (
            <Box sx={{ display: 'grid', gap: 3, mb: 3 }}>
              <Typography variant='body2'>{t(`자원 ${gone.data.rows.length}개가 없어집니다. 되돌릴 수 없습니다.`, `${gone.data.rows.length} resources will be removed. This cannot be undone.`)}</Typography>
              {gone.data.disks.length > 0 && <Alert severity='error'>{t('저장 공간도 지워져 안의 자료가 없어집니다', 'Storage is removed with the data in it')}: {gone.data.disks.join(', ')}</Alert>}
              {gone.data.crds.length > 0 && <Alert severity='error'>{t('자원 종류가 없어지면서, 다른 네임스페이스에 만든 것까지 모두 지워집니다', 'Resource kinds are removed, with everything made of them in any namespace')}: {gone.data.crds.join(', ')}</Alert>}
              {gone.data.kept.length > 0 && <Typography variant='body2' color='text.secondary'>{t('남는 것', 'Kept')}: {gone.data.kept.map(x => `${x.kind}/${x.name}`).join(', ')}</Typography>}
              <Typography variant='body2' color='text.secondary'>{t('네임스페이스와, 앱이 실행되면서 만든 저장 공간은 남습니다.', 'The namespace stays, and so does storage the app made while running.')}</Typography>
            </Box>
          )}
        </Confirm>
      )}
    </Dialog>
  )
}
