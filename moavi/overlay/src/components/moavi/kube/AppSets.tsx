'use client'

// MOAVI 쿠버네티스 — 앱을 한 번에 설치: 묶음 고르기, 물어볼 값, 확인, 진행 상황
//  고르는 부분(SetPicker)은 클러스터 만들기 마법사도 씀
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/kube/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useEffect, useRef, useState } from 'react'

import useSWR from 'swr'
import { Alert, Box, Button, ButtonBase, Checkbox, Chip, Dialog, DialogActions, DialogContent, LinearProgress, Step, StepLabel, Stepper, TextField, Typography } from '@mui/material'

import AppDialogTitle from '@/components/ui/AppDialogTitle'
import { answerOk, appOf, asksOf, CATALOG, fill, inOrder, SETS, startAnswers, unanswered, type Answers, type AppSet, type Ask, type CatalogApp } from '@/lib/moavi/kube/helm/catalog'
import type { AppRunPublic, Checked, ItemState } from '@/lib/moavi/kube/helm/sets'

import AppLogo from './AppLogo'
import { helmError, warnText } from './helmText'
import { api, ApiError, BASE, explain, Loading, Section, State, useT } from './shared'

type T = ReturnType<typeof useT>
const said = (code: string, detail: string | undefined, t: T) => { const own = helmError(code, t); return own ? `${own.text}${own.detail && detail ? ` (${detail})` : ''}` : detail || code }
const sayError = (e: ApiError, t: T) => (e.code?.startsWith('helm.') ? said(e.code.slice(5), e.body?.detail, t) : explain(e, t))

// ---------- 물어볼 값 ----------

const HELP: Record<Ask['kind'], [string, string]> = {
  host: ['영문 소문자로 된 이름 (예: app.example.com)', 'A name such as app.example.com'], server: ['이름이나 IP 주소', 'A name or an IP address'], url: ['http:// 나 https:// 로 시작', 'Starts with http:// or https://'],
  word: ['영문 소문자·숫자·-·.', 'a-z, 0-9, - and .'], path: ['/ 로 시작하는 경로', 'A path starting with /'], key: ['영문·숫자와 + / = _ . - 만', 'Letters, digits and + / = _ . -'],
}
export function AskFields({ app, asks, answers, onChange }: { app: CatalogApp; asks: Ask[]; answers: Answers; onChange: (v: Answers) => void }) {
  const t = useT()
  if (!asks.length) return null

  return (
    <Box>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
        {asks.map(q => { const v = answers[q.key] ?? ''; const bad = !!v && !answerOk(q, v); return (
          <TextField key={q.key} size='small' sx={{ width: 260 }} label={t(...q.label)} value={v} placeholder={q.hint} type={q.secret ? 'password' : 'text'} error={bad} helperText={bad ? t(...HELP[q.kind]) : undefined} onChange={e => onChange({ ...answers, [q.key]: e.target.value.trim() })}
            slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'aria-label': `${app.product} ${t(...q.label)}`, spellCheck: false, autoComplete: 'off' } }} />
        ) })}
      </Box>
      {asks.some(q => q.key === 'password') && <Typography variant='caption' color='warning.main' component='p' sx={{ mt: 1 }}>{t('새로 만든 비밀번호입니다. 설치 뒤에는 보이지 않으니 지금 적어 두세요.', 'A new password. It is hidden after the installation: note it down now.')}</Typography>}
    </Box>
  )
}

// ---------- 고르기 ----------

export interface Choice { charts: string[]; answers: Record<string, Answers> }
export const startChoice = (charts: string[] = []): Choice => ({ charts, answers: Object.fromEntries(CATALOG.map(a => [a.chart, startAnswers(a)])) })
/** 실제로 설치할 것: 필요한 앱을 더하고 이미 있는 것은 뺌 */
export const toInstall = (c: Choice, installed: string[]) => inOrder(c.charts).filter(a => !installed.includes(a.chart))
export const choiceReady = (c: Choice, installed: string[]) => toInstall(c, installed).every(a => !unanswered(a, a.values, c.answers[a.chart] ?? {}).length)
export const wantedOf = (c: Choice, installed: string[]) => toInstall(c, installed).map(a => ({ chart: a.chart, values: fill(a, a.values, c.answers[a.chart] ?? {}) }))

export function SetCard({ set: s, on, note, onClick }: { set: AppSet; on?: boolean; note?: string; onClick: () => void }) {
  const t = useT()

  return (
    <ButtonBase aria-pressed={on} onClick={onClick} sx={{ display: 'flex', flexDirection: 'column', alignItems: 'stretch', justifyContent: 'flex-start', textAlign: 'left', gap: 3, p: 4, borderRadius: 2, border: 2, borderColor: on ? s.color : 'divider', background: `linear-gradient(150deg, ${s.color}${on ? '44' : '26'}, transparent 70%)`, '&:hover, &:focus-visible': { borderColor: s.color } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <Box sx={{ width: 36, height: 36, borderRadius: 1.5, bgcolor: s.color, color: '#fff', display: 'grid', placeItems: 'center', fontSize: 20 }}><i className={s.icon} aria-hidden /></Box>
        <Typography fontWeight={700}>{t(...s.title)}</Typography>
        {note && <Typography variant='caption' color='text.secondary' sx={{ ml: 'auto' }}>{note}</Typography>}
      </Box>
      <Typography variant='body2'>{t(...s.what)}</Typography>
      <Box sx={{ display: 'flex', gap: 1.5 }}>{s.charts.map(c => <AppLogo key={c} chart={c} size={30} />)}</Box>
    </ButtonBase>
  )
}

export function SetPicker({ value: c, installed, onChange }: { value: Choice; installed: string[]; onChange: (c: Choice) => void }) {
  const t = useT()
  /** 묶음에 없는 앱을 골라 들어온 경우도 줄에 나오게 */
  const [extra] = useState(c.charts)
  const [seen, setSeen] = useState<string[]>(() => SETS.filter(s => s.charts.some(x => c.charts.includes(x))).map(s => s.id))
  const all = inOrder([...extra, ...SETS.filter(s => seen.includes(s.id)).flatMap(s => s.charts)])
  const needed = new Set(inOrder(c.charts).map(a => a.chart))
  /** 다 골라져 있으면 빼고, 일부만(예: 기본으로 고른 백업만) 골라져 있으면 나머지를 채움 */
  const pick = (s: AppSet) => {
    const full = s.charts.every(x => c.charts.includes(x))
    setSeen(v => (full ? v.filter(x => x !== s.id) : [...new Set([...v, s.id])]))
    onChange({ ...c, charts: full ? c.charts.filter(x => !s.charts.includes(x)) : [...new Set([...c.charts, ...s.charts])] })
  }
  const toggle = (a: CatalogApp) => {
    if (!c.charts.includes(a.chart)) return onChange({ ...c, charts: [...c.charts, a.chart] })
    // 이 앱이 필요한 앱도 함께 뺌
    onChange({ ...c, charts: c.charts.filter(x => !inOrder([x]).includes(a)) })
  }

  return (
    <Box sx={{ display: 'grid', gap: 5 }}>
      <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}>{SETS.map(s => <SetCard key={s.id} set={s} on={s.charts.every(x => c.charts.includes(x))} onClick={() => pick(s)} />)}</Box>
      {all.length > 0 && (
        <Box component='ul' sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {all.map(a => {
            const has = installed.includes(a.chart)
            const on = needed.has(a.chart)

            return (
              <Box component='li' key={a.chart} sx={{ py: 3, borderTop: 1, borderColor: 'divider' }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                  <Checkbox size='small' checked={has || on} disabled={has || (on && !c.charts.includes(a.chart))} onChange={() => toggle(a)} slotProps={{ input: { 'aria-label': a.part ? `${a.product} (${t(...a.title)})` : a.product } }} sx={{ p: 0 }} />
                  <AppLogo chart={a.chart} size={36} />
                  <Box sx={{ minWidth: 0, flex: 1 }}><Typography fontWeight={600}>{a.product} <Typography component='span' variant='body2' color='text.secondary'>{t(...a.title)}</Typography></Typography><Typography variant='body2' color='text.secondary'>{t(...a.what)}</Typography></Box>
                  {has ? <Chip size='small' color='success' label={t('설치됨', 'Installed')} /> : <Typography variant='caption' color='text.secondary'>{a.version}</Typography>}
                </Box>
                {on && !has && (a.needs || asksOf(a).length > 0) && <Box sx={{ ml: { xs: 0, sm: 22 }, mt: 2, display: 'grid', gap: 3 }}>
                  {a.needs && <Typography variant='body2' color='text.secondary'><i className='ri-information-line' aria-hidden style={{ fontSize: 15, verticalAlign: 'text-bottom' }} /> {t(...a.needs)}</Typography>}
                  <AskFields app={a} asks={asksOf(a)} answers={c.answers[a.chart] ?? {}} onChange={v => onChange({ ...c, answers: { ...c.answers, [a.chart]: v } })} />
                </Box>}
              </Box>
            )
          })}
        </Box>
      )}
    </Box>
  )
}

// ---------- 설치 창 ----------

const run = <R,>(id: string, body: object) => api<R>(`${BASE}/${id}/apps`, { method: 'POST', body: JSON.stringify(body) })
const PARTS = (t: T, rows: Checked[]) => {
  const plans = rows.flatMap(r => (r.plan ? [{ r, p: r.plan }] : []))
  const name = (r: Checked) => appOf(r.chart)?.product ?? r.chart
  const warns = new Map<string, Set<string>>()
  for (const { r, p } of plans) for (const w of p.warnings) warns.set(w.code, (warns.get(w.code) ?? new Set()).add(name(r)))

  return {
    warns: [...warns].map(([code, who]) => `${warnText(code as Parameters<typeof warnText>[0], t)}: ${[...who].join(', ')}`),
    disks: plans.flatMap(({ r, p }) => p.disks.map(d => `${name(r)} · ${d.size}${d.each ? t(' (파드마다)', ' (each pod)') : ''}`)),
    open: plans.flatMap(({ r, p }) => p.open.map(o => `${name(r)} · ${o.kind}${o.detail ? ` · ${o.detail}` : ''}`)),
    images: new Set(plans.flatMap(({ p }) => p.images)).size,
  }
}

export default function AppSetDialog({ id, installed, start, onClose, onStarted }: { id: string; installed: string[]; start: string[]; onClose: () => void; onStarted: () => void }) {
  const t = useT()
  const [choice, setChoice] = useState<Choice>(() => startChoice(start))
  const [rows, setRows] = useState<Checked[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const work = async (fn: () => Promise<void>) => { setBusy(true); setError(null); try { await fn() } catch (e) { setError(e as ApiError) } finally { setBusy(false) } }
  const body = () => ({ apps: wantedOf(choice, installed) })
  const count = toInstall(choice, installed).length
  const bad = rows?.some(r => r.error)
  const sum = rows && PARTS(t, rows)
  const list = (title: string, lines: string[]) => lines.length > 0 && <Box><Typography variant='subtitle2'>{title}</Typography>{lines.map(x => <Typography key={x} variant='body2'>{x}</Typography>)}</Box>

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth='md' fullWidth>
      <AppDialogTitle onClose={busy ? undefined : onClose} icon={<i className='ri-stack-line' />}>{t('앱 한 번에 설치', 'Install apps together')}</AppDialogTitle>
      <DialogContent>
        <Stepper activeStep={rows ? 1 : 0} sx={{ my: 4 }}>{[t('고르기', 'Choose'), t('확인', 'Check')].map(x => <Step key={x}><StepLabel>{x}</StepLabel></Step>)}</Stepper>
        <Loading on={busy} />
        {error && <Alert severity='error' sx={{ mb: 4 }}>{sayError(error, t)}</Alert>}
        {!rows && <Box inert={busy}><SetPicker value={choice} installed={installed} onChange={setChoice} /></Box>}
        {rows && sum && (
          <Box sx={{ display: 'grid', gap: 4 }}>
            <Typography variant='body2' color='text.secondary'>{t('아직 아무것도 바꾸지 않았습니다. 위에서부터 차례로 설치하고, 앱이 준비된 뒤에 다음으로 넘어갑니다.', 'Nothing has been changed yet. Apps are installed from top to bottom, each once the one before is ready.')}</Typography>
            <Box component='ol' sx={{ listStyle: 'none', p: 0, m: 0, display: 'grid', gap: 2 }}>
              {rows.map(r => <Box component='li' key={r.chart} sx={{ display: 'flex', alignItems: 'center', gap: 3, flexWrap: 'wrap' }}>
                <AppLogo chart={r.chart} size={28} /><Typography variant='body2' fontWeight={600}>{appOf(r.chart)?.product ?? r.chart}</Typography><Typography variant='body2' color='text.secondary'>{r.namespace} · {r.version}</Typography>
                <Box sx={{ ml: 'auto' }}>{r.error ? <State level='bad'>{t('설치할 수 없음', 'Cannot be installed')}</State> : r.installed ? <State level='idle'>{t(`이미 있음 (${r.installed})`, `Already there (${r.installed})`)}</State> : <State level='ok'>{t(`자원 ${r.plan!.rows.length}개`, `${r.plan!.rows.length} resources`)}</State>}</Box>
                {r.error && <Alert severity='error' sx={{ width: '100%', wordBreak: 'break-word' }}>{said(r.error.code, r.error.detail, t)}</Alert>}
              </Box>)}
            </Box>
            {sum.warns.length > 0 && <Alert severity='warning'><Typography variant='subtitle2'>{t('알고 설치하세요', 'Know before you install')}</Typography>{sum.warns.map(w => <Typography key={w} variant='body2'>{w}</Typography>)}</Alert>}
            {rows.some(r => r.checked === false) && <Alert severity='info' sx={{ '& .MuiAlert-message': { color: 'text.primary' } }}>{t('새 자원 종류를 함께 가져오는 앱은, 클러스터가 모두 받아들이는지 설치할 때 확인됩니다', 'For apps that bring their own resource kinds, whether the cluster accepts everything is known when they are installed')}: {rows.filter(r => r.checked === false).map(r => appOf(r.chart)?.product).join(', ')}</Alert>}
            <Box sx={{ display: 'grid', gap: 4, gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' } }}>{list(t('밖에서 들어오는 길', 'Open to the outside'), sum.open)}{list(t('저장 공간', 'Storage'), sum.disks)}</Box>
            <Typography variant='body2' color='text.secondary'>{t(`이미지 ${sum.images}개를 내려받습니다. 창을 닫아도 계속 진행됩니다.`, `${sum.images} images will be fetched. It goes on if you close this window.`)}</Typography>
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button disabled={busy} onClick={rows ? () => { setRows(null); setError(null) } : onClose}>{rows ? t('이전', 'Back') : t('취소', 'Cancel')}</Button>
        {rows ? <Button variant='contained' disabled={busy || bad} onClick={() => work(async () => { await run(id, { op: 'install', ...body() }); onStarted() })}>{t('설치', 'Install')}</Button>
          : <Button variant='contained' disabled={busy || !count || !choiceReady(choice, installed)} onClick={() => work(async () => setRows(await run<Checked[]>(id, { op: 'check', ...body() })))}>{count ? t(`앱 ${count}개 확인`, `Check ${count} apps`) : t('확인', 'Check')}</Button>}
      </DialogActions>
    </Dialog>
  )
}

// ---------- 진행 상황 ----------

const STATES: Record<ItemState, [string, string, string]> = { wait: ['기다림', 'Waiting', 'idle'], installing: ['설치 중', 'Installing', 'warn'], done: ['설치됨', 'Installed', 'ok'], kept: ['원래 있음', 'Was there', 'ok'], failed: ['실패', 'Failed', 'bad'], skipped: ['건너뜀', 'Skipped', 'bad'] }

export function AppRunCard({ id, canManage, onChanged }: { id: string; canManage: boolean; onChanged: () => void }) {
  const t = useT()
  const { data: r, mutate } = useSWR<AppRunPublic | null, ApiError>(`${BASE}/${id}/apps`, (url: string) => api<AppRunPublic | null>(url), { refreshInterval: d => (d?.status === 'running' && !d.stalled ? 3000 : 60_000), keepPreviousData: true })
  const [error, setError] = useState<ApiError | null>(null)
  const ended = r ? r.items.filter(i => i.state === 'done').length : 0
  const before = useRef(ended)
  // 앱이 하나 끝날 때마다 열어 둔 목록도 새로
  useEffect(() => { if (ended > before.current) onChanged(); before.current = ended }, [ended, onChanged])
  if (!r || (r.status === 'done' && !canManage)) return null
  const act = async (method: string, body?: object) => { setError(null); try { await api(`${BASE}/${id}/apps`, { method, ...(body ? { body: JSON.stringify(body) } : {}) }); await mutate() } catch (e) { setError(e as ApiError) } }
  const over = r.items.filter(i => i.state === 'done' || i.state === 'kept').length
  const stopped = r.status === 'failed' || r.stalled

  return (
    <Section title={r.status === 'done' ? t('앱을 모두 설치했습니다', 'All apps are installed') : stopped ? t('앱 설치가 끝나지 않았습니다', 'Some apps were not installed') : t('앱을 설치하는 중', 'Installing apps')} note={`${over}/${r.items.length}`}
      action={canManage && (stopped || r.status === 'done') ? <Box sx={{ display: 'flex', gap: 2 }}><Button size='small' onClick={() => act('DELETE')}>{t('닫기', 'Dismiss')}</Button>{stopped && <Button size='small' variant='contained' onClick={() => act('POST', { op: 'resume' })}>{t('이어서 하기', 'Continue')}</Button>}</Box> : undefined}>
      {r.status === 'running' && !r.stalled && <LinearProgress variant='determinate' value={Math.max(4, (over / r.items.length) * 100)} aria-label={t('진행률', 'Progress')} sx={{ mb: 3 }} />}
      {error && <Alert severity='error' sx={{ mb: 3 }}>{sayError(error, t)}</Alert>}
      {r.stalled && <Alert severity='warning' sx={{ mb: 3 }}>{t('진행이 멈췄습니다 (MOAVI 를 다시 시작한 경우). 이어서 하면 하던 앱부터 계속합니다.', 'It stopped (MOAVI was restarted). Continue picks up where it was.')}</Alert>}
      <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))' }}>
        {r.items.map(i => { const [ko, en, level] = STATES[i.state]; return (
          <Box key={i.chart} sx={{ bgcolor: 'action.hover', borderRadius: 1, p: 3, display: 'flex', gap: 3, alignItems: 'center' }}>
            <AppLogo chart={i.chart} size={32} /><Box sx={{ minWidth: 0 }}><Typography variant='body2' fontWeight={600}>{appOf(i.chart)?.product ?? i.chart}</Typography><Typography variant='body2' component='div'><State level={level}>{t(ko, en)}</State></Typography></Box>
          </Box>
        ) })}
      </Box>
      {r.items.filter(i => i.error).map(i => <Alert key={i.chart} severity={i.state === 'skipped' ? 'warning' : 'error'} sx={{ mt: 3, wordBreak: 'break-word' }}><strong>{appOf(i.chart)?.product ?? i.chart}: </strong>{said(i.error!.code, i.error!.detail, t)}</Alert>)}
    </Section>
  )
}
