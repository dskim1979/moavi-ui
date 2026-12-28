'use client'

// MOAVI 한국형 보고서 화면 (기존 영문 보고서 화면 대체)
//  위: 보고서 종류 / 왼쪽: 기간·대상·양식·작성 정보 → [보고서 만들기] / 오른쪽: 만든 보고서 미리보기 → 내려받기
//  화면을 열거나 조건을 바꿔도 보고서를 만들지 않음 — [보고서 만들기]를 눌러야 만들고(감사 로그 기록), 조건이 바뀌면 다시 만들라고 표시
//  내려받기(PDF·한글·워드·엑셀)는 지금 조건으로 만든 미리보기가 있을 때만
//  양식(공공기관·민간기업)·분량(상세·요약)과 작성 정보(기관·부서·작성자)는 이 브라우저에 기억 (localStorage)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/app/(dashboard)/operations/reports/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import {
  Alert, Box, Button, Card, CardActionArea, CardContent, Checkbox, Chip, CircularProgress, Divider, FormControl,
  Grid, IconButton, InputLabel, LinearProgress, ListItemText, MenuItem, OutlinedInput, Select, TextField, Tooltip,
  Typography,
} from '@mui/material'

import { useLocale } from 'next-intl'

import { usePageTitle } from '@/contexts/PageTitleContext'
import { Features } from '@/contexts/LicenseContext'
import EnterpriseGuard from '@/components/guards/EnterpriseGuard'
import { usePVEConnections } from '@/hooks/useConnections'
import { REPORT_DETAILS, REPORT_STYLES, REPORT_TYPES, typeText } from '@/lib/moavi/reports/html'

type TypeKey = 'ops' | 'resource' | 'asset' | 'sizing'
type StyleKey = keyof typeof REPORT_STYLES
type DetailKey = keyof typeof REPORT_DETAILS

const TYPE_ICONS: Record<TypeKey, string> = {
  ops: 'ri-file-list-3-line',
  resource: 'ri-bar-chart-box-line',
  asset: 'ri-server-line',
  sizing: 'ri-cpu-line',
}

const META_KEY = 'moavi-report-meta'
const FORM_KEY = 'moavi-report-form'   // 양식·분량

// 화면 문구 (영어 화면이면 보고서도 영문으로 만듦)
const TEXT = {
  ko: {
    title: '보고서', subtitle: '공공기관·민간기업 양식의 가상화 인프라 보고서를 만듭니다', feature: '보고서',
    form: '보고서 양식', style: '양식', detail: '분량',
    presets: ['이번 달', '지난 달', '최근 7일', '최근 30일', '지난 분기', '올해'],
    period: '보고 기간 및 대상', from: '시작일', to: '종료일', clusters: '대상 클러스터', allClusters: '전체 클러스터',
    assetNote: '가상서버 대장은 기간과 관계없이 생성 시점의 현황을 담습니다.',
    sizing: '사이징 기준', headroom: '여유 (%)', nPlus: '장애 대비 노드 (N+)', nodeCores: '새 노드 코어', nodeMem: '새 노드 메모리 (GB)', nodeAuto: '비우면 지금 가장 큰 노드',
    sizingNote: 'MOAVI 가 1분마다 잰 실측값(IOPS 는 5분)으로 만듭니다 — 평균이 아니라 실제 최대·p95·p99·최대 시각·고부하 지속 시간. 하루치는 매일 미리 계산해 두고 보고서는 취합만 합니다 (1분 원자료 100일, 하루치 400일 보관).',
    meta: '작성 정보', metaNote: '(선택 · 이 브라우저에 기억됩니다)',
    org: '기관명', orgPh: '예: ○○시청', dept: '부서명', deptPh: '예: 정보통신과', author: '작성자', authorPh: '예: 홍길동 주무관',
    contact: '연락처', contactPh: '예: 02-000-0000', cls: '보안 등급 표시', clsNone: '표시 안 함', clsList: ['대외비', '내부용', '비공개'],
    making: '만드는 중…', hwpx: '한글 (HWPX)', docx: '워드 (DOCX)', xlsx: '엑셀 (XLSX)',
    hwpxNote: '한글은 한글 2014 이후에서 열리며 HWP 가 필요하면 한글에서 \'다른 이름으로 저장 → HWP\' · 엑셀은 표마다 시트로 나뉘고 숫자는 계산할 수 있는 값',
    preview: '미리보기', previewNote: 'PDF 는 나눔명조·나눔고딕, 쪽 나눔 적용', refresh: '다시 만들기',
    generate: '보고서 만들기', regenerate: '다시 만들기', generating: '보고서를 만드는 중…',
    emptyTitle: '보고서를 아직 만들지 않았습니다', emptyNote: '왼쪽에서 종류·기간·양식을 정한 뒤 [보고서 만들기]를 누르세요. 만든 보고서를 확인하고 내려받습니다.',
    stale: '조건이 바뀌었습니다 — [다시 만들기]를 눌러야 바뀐 조건으로 내려받을 수 있습니다', needPreview: '먼저 [보고서 만들기]로 미리보기를 확인하세요',
    loading: '보고서 자료를 모으는 중입니다…', frame: '보고서 미리보기', file: 'MOAVI-보고서', err: '오류',
  },
  en: {
    title: 'Reports', subtitle: 'Create virtualization infrastructure reports', feature: 'Reports',
    form: 'Report format', style: 'Style', detail: 'Length',
    presets: ['This month', 'Last month', 'Last 7 days', 'Last 30 days', 'Last quarter', 'This year'],
    period: 'Period and scope', from: 'From', to: 'To', clusters: 'Clusters', allClusters: 'All clusters',
    assetNote: 'The VM inventory shows the state at the time it is generated, regardless of the period.',
    sizing: 'Sizing basis', headroom: 'Headroom (%)', nPlus: 'Spare nodes (N+)', nodeCores: 'New node cores', nodeMem: 'New node memory (GB)', nodeAuto: 'empty: the largest current node',
    sizingNote: 'Built from what MOAVI measures every minute (IOPS every 5 minutes) — actual peaks, p95, p99, peak times and time under high load, not averages. Each day is summarized in advance and the report adds the days up (1-minute values kept 100 days, daily summaries 400 days).',
    meta: 'Report details', metaNote: '(optional · remembered in this browser)',
    org: 'Organization', orgPh: 'e.g. City Hall', dept: 'Department', deptPh: 'e.g. IT Division', author: 'Prepared by', authorPh: 'e.g. Jane Doe',
    contact: 'Contact', contactPh: 'e.g. +82-2-000-0000', cls: 'Classification mark', clsNone: 'None', clsList: ['Confidential', 'Internal', 'Restricted'],
    making: 'Generating…', hwpx: 'Hangul (HWPX)', docx: 'Word (DOCX)', xlsx: 'Excel (XLSX)',
    hwpxNote: 'HWPX opens in Hangul 2014 or later (save as HWP from Hangul if needed) · Excel puts each table on its own sheet with numbers as values',
    preview: 'Preview', previewNote: 'PDF uses Nanum fonts with page breaks', refresh: 'Regenerate',
    generate: 'Create report', regenerate: 'Regenerate', generating: 'Creating the report…',
    emptyTitle: 'No report created yet', emptyNote: 'Choose the type, period and format on the left, then press [Create report]. Review it, then download.',
    stale: 'Options changed — press [Regenerate] before downloading with the new options', needPreview: 'Create the report and review the preview first',
    loading: 'Collecting report data…', frame: 'Report preview', file: 'MOAVI-report', err: 'Error',
  },
}

// 민간기업 양식일 때 작성 정보 입력 예시 (한국어 화면)
const CORP_PH = { orgPh: '예: ○○주식회사', deptPh: '예: IT운영팀', authorPh: '예: 홍길동 과장' }

// 내려받기 형식: PDF(주 버튼) + 한글·워드·엑셀
type DownloadFormat = 'pdf' | 'hwpx' | 'docx' | 'xlsx'
const OFFICE_FORMATS: { format: 'hwpx' | 'docx' | 'xlsx'; icon: string; color: string }[] = [
  { format: 'hwpx', icon: 'ri-file-text-line', color: '#1E88E5' },
  { format: 'docx', icon: 'ri-file-word-2-line', color: '#2B579A' },
  { format: 'xlsx', icon: 'ri-file-excel-2-line', color: '#217346' },
]

// 한국 날짜(YYYY-MM-DD)
function ymd(d: Date) {
  const k = new Date(d.getTime() + 9 * 3600_000)
  return k.toISOString().slice(0, 10)
}

function presets(labels: string[]) {
  const now = new Date()
  const k = new Date(now.getTime() + 9 * 3600_000)
  const y = k.getUTCFullYear()
  const m = k.getUTCMonth()
  const first = (yy: number, mm: number) => new Date(Date.UTC(yy, mm, 1) - 9 * 3600_000)
  const last = (yy: number, mm: number) => new Date(Date.UTC(yy, mm + 1, 0) - 9 * 3600_000)
  const q = Math.floor(m / 3)
  const pq = q === 0 ? { y: y - 1, q: 3 } : { y, q: q - 1 }
  return [
    { label: labels[0], from: ymd(first(y, m)), to: ymd(now) },
    { label: labels[1], from: ymd(first(y, m - 1)), to: ymd(last(y, m - 1)) },
    { label: labels[2], from: ymd(new Date(now.getTime() - 6 * 86400_000)), to: ymd(now) },
    { label: labels[3], from: ymd(new Date(now.getTime() - 29 * 86400_000)), to: ymd(now) },
    { label: labels[4], from: ymd(first(pq.y, pq.q * 3)), to: ymd(last(pq.y, pq.q * 3 + 2)) },
    { label: labels[5], from: `${y}-01-01`, to: ymd(now) },
  ]
}

async function requestReport(body: any, signal?: AbortSignal, errLabel = "오류") {
  const res = await fetch('/api/v1/moavi/reports', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({}))
    throw new Error(j.error || `${errLabel} (${res.status})`)
  }
  return res
}

export default function MoaviReportsPage() {
  const { setPageInfo } = usePageTitle()
  const { data: connData } = usePVEConnections()
  const connections: any[] = (connData as any)?.data || []

  const locale = useLocale() === 'en' ? 'en' : 'ko'
  const L = TEXT[locale]
  const ranges = useMemo(() => presets(L.presets), [L])
  const [type, setType] = useState<TypeKey>('ops')
  const [from, setFrom] = useState(ranges[1].from)
  const [to, setTo] = useState(ranges[1].to)
  const [connIds, setConnIds] = useState<string[]>([])
  const [style, setStyle] = useState<StyleKey>('public')
  const [detail, setDetail] = useState<DetailKey>('full')
  const [meta, setMeta] = useState({ org: '', dept: '', author: '', contact: '', classification: '' })
  // 사이징 기준 (여유 %, N+, 새 노드 한 대 사양 — 비우면 지금 가장 큰 노드)
  const [sizing, setSizing] = useState({ headroom: '30', nPlus: '1', nodeCores: '', nodeMemGiB: '' })
  const [downloading, setDownloading] = useState<'' | DownloadFormat>('')
  const [error, setError] = useState('')
  const [preview, setPreview] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const [previewKey, setPreviewKey] = useState('')   // 미리보기를 만든 조건 (지금 조건과 다르면 '조건이 바뀜')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    setPageInfo(L.title, L.subtitle, 'ri-file-chart-line')
    return () => setPageInfo('', '', '')
  }, [setPageInfo, L])

  // AI 운영 도우미가 연 링크: /operations/reports?type=ops&from=YYYY-MM-DD&to=YYYY-MM-DD
  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    const tp = q.get('type')
    if (tp === 'ops' || tp === 'resource' || tp === 'asset' || tp === 'sizing') setType(tp)
    const f = q.get('from')
    const t = q.get('to')
    if (f && /^\d{4}-\d{2}-\d{2}$/.test(f)) setFrom(f)
    if (t && /^\d{4}-\d{2}-\d{2}$/.test(t)) setTo(t)
  }, [])

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(META_KEY) || 'null')
      if (saved && typeof saved === 'object') setMeta(m => ({ ...m, ...saved }))
    } catch {}
  }, [])

  useEffect(() => {
    try {
      const f = JSON.parse(localStorage.getItem(FORM_KEY) || 'null')
      if (f?.style && f.style in REPORT_STYLES) setStyle(f.style)
      if (f?.detail && f.detail in REPORT_DETAILS) setDetail(f.detail)
    } catch {}
  }, [])

  const setForm = (next: { style?: StyleKey; detail?: DetailKey }) => {
    if (next.style) setStyle(next.style)
    if (next.detail) setDetail(next.detail)
    try {
      localStorage.setItem(FORM_KEY, JSON.stringify({ style, detail, ...next }))
    } catch {}
  }

  const setMetaField = (k: keyof typeof meta, v: string) => {
    const next = { ...meta, [k]: v }
    setMeta(next)
    try {
      localStorage.setItem(META_KEY, JSON.stringify(next))
    } catch {}
  }

  const invalid = !from || !to || from > to
  const sizingBody = useMemo(() => ({ headroom: Number(sizing.headroom) || 0, nPlus: Number(sizing.nPlus) || 0, nodeCores: Number(sizing.nodeCores) || 0, nodeMemGiB: Number(sizing.nodeMemGiB) || 0 }), [sizing])
  const body = useMemo(() => ({ type, from, to, connectionIds: connIds, meta, locale, style, detail, ...(type === 'sizing' ? { sizing: sizingBody } : {}) }), [type, from, to, connIds, meta, locale, style, detail, sizingBody])
  const ph = style === 'corporate' && locale === 'ko' ? { ...L, ...CORP_PH } : L
  const label = (o: { label: string; desc: string; en: { label: string; desc: string } }) => (locale === 'en' ? o.en : o)

  // 보고서 만들기: 버튼을 눌렀을 때만 (자동으로 만들지 않음 — 서버가 감사 로그에 남김)
  const bodyKey = useMemo(() => JSON.stringify(body), [body])
  const stale = !!preview && previewKey !== bodyKey
  const ready = !!preview && !stale && !previewLoading
  const generate = useCallback(async () => {
    if (invalid) return
    abortRef.current?.abort()
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setPreviewLoading(true)
    setPreviewError('')
    const key = bodyKey
    try {
      const res = await requestReport({ ...body, format: 'html' }, ctrl.signal, L.err)
      setPreview(await res.text())
      setPreviewKey(key)
    } catch (e: any) {
      if (e?.name !== 'AbortError') setPreviewError(e?.message || String(e))
    } finally {
      if (abortRef.current === ctrl) setPreviewLoading(false)
    }
  }, [body, bodyKey, invalid, L])

  const download = useCallback(async (format: DownloadFormat) => {
    setDownloading(format)
    setError('')
    try {
      const res = await requestReport({ ...body, format }, undefined, L.err)
      const blob = await res.blob()
      const cd = res.headers.get('Content-Disposition') || ''
      const m = /filename\*=UTF-8''([^;]+)/.exec(cd)
      const name = m ? decodeURIComponent(m[1]) : `${L.file}.${format}`
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setDownloading('')
    }
  }, [body, L])

  return (
    <EnterpriseGuard requiredFeature={Features.REPORTS} featureName={L.feature}>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, height: '100%' }}>
        {/* 보고서 종류 */}
        <Grid container spacing={2}>
          {(Object.keys(REPORT_TYPES) as TypeKey[]).map(k => {
            const on = type === k
            return (
              <Grid size={{ xs: 12, sm: 6, lg: 3 }} key={k}>
                <Card variant='outlined' sx={{ height: '100%', borderColor: on ? 'primary.main' : 'divider', borderWidth: on ? 2 : 1, bgcolor: on ? 'action.selected' : undefined }}>
                  <CardActionArea onClick={() => setType(k)} sx={{ height: '100%', p: 2, display: 'flex', alignItems: 'flex-start', justifyContent: 'flex-start', gap: 1.5 }}>
                    <Box sx={{ width: 40, height: 40, flexShrink: 0, borderRadius: 1.5, display: 'grid', placeItems: 'center',
                      bgcolor: on ? 'primary.main' : 'action.hover', color: on ? 'primary.contrastText' : 'text.secondary' }}>
                      <i className={TYPE_ICONS[k]} style={{ fontSize: 22 }} />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 700, lineHeight: 1.4 }}>{typeText(k, locale).title}</Typography>
                      <Typography variant='caption' color='text.secondary' sx={{ display: 'block', lineHeight: 1.5, mt: 0.25 }}>{typeText(k, locale).desc}</Typography>
                    </Box>
                  </CardActionArea>
                </Card>
              </Grid>
            )
          })}
        </Grid>

        <Grid container spacing={2} sx={{ flex: 1, minHeight: 0 }}>
          {/* 왼쪽: 설정 */}
          <Grid size={{ xs: 12, lg: 4 }}>
            <Card variant='outlined' sx={{ height: '100%' }}>
              <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, p: 2.5 }}>
                <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.period}</Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  {ranges.map(r => {
                    const sel = from === r.from && to === r.to
                    return (
                      <Chip key={r.label} size='small' label={r.label} onClick={() => { setFrom(r.from); setTo(r.to) }}
                        color={sel ? 'primary' : 'default'} variant={sel ? 'filled' : 'outlined'} />
                    )
                  })}
                </Box>
                <Grid container spacing={1.5} sx={{ mt: 0.5 }}>
                  <Grid size={{ xs: 6 }}>
                    <TextField fullWidth size='small' type='date' label={L.from} value={from} onChange={e => setFrom(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} />
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <TextField fullWidth size='small' type='date' label={L.to} value={to} onChange={e => setTo(e.target.value)} slotProps={{ inputLabel: { shrink: true } }} error={invalid} />
                  </Grid>
                  <Grid size={{ xs: 12 }}>
                    <FormControl fullWidth size='small'>
                      <InputLabel shrink>{L.clusters}</InputLabel>
                      <Select
                        multiple
                        displayEmpty
                        value={connIds}
                        onChange={e => setConnIds(typeof e.target.value === 'string' ? e.target.value.split(',') : (e.target.value as string[]))}
                        input={<OutlinedInput notched label={L.clusters} />}
                        renderValue={sel => ((sel as string[]).length === 0
                          ? L.allClusters
                          : connections.filter(c => (sel as string[]).includes(c.id)).map(c => c.name).join(', '))}
                      >
                        {connections.map(c => (
                          <MenuItem key={c.id} value={c.id}>
                            <Checkbox checked={connIds.includes(c.id)} size='small' />
                            <ListItemText primary={c.name} />
                          </MenuItem>
                        ))}
                      </Select>
                    </FormControl>
                  </Grid>
                </Grid>
                {type === 'asset' && (
                  <Typography variant='caption' color='text.secondary'>{L.assetNote}</Typography>
                )}
                {type === 'sizing' && (
                  <>
                    <Typography variant='subtitle2' sx={{ fontWeight: 700, mt: 0.5 }}>{L.sizing}</Typography>
                    <Grid container spacing={1.5}>
                      {([['headroom', L.headroom, 0, 200], ['nPlus', L.nPlus, 0, 4], ['nodeCores', L.nodeCores, 0, 1024], ['nodeMemGiB', L.nodeMem, 0, 65536]] as const).map(([k, lab, min, max]) => (
                        <Grid size={{ xs: 6 }} key={k}>
                          <TextField fullWidth size='small' type='number' label={lab} value={sizing[k]} data-testid={`sizing-${k}`}
                            placeholder={k === 'nodeCores' || k === 'nodeMemGiB' ? L.nodeAuto : undefined}
                            onChange={e => setSizing(s => ({ ...s, [k]: e.target.value }))}
                            slotProps={{ inputLabel: { shrink: true }, htmlInput: { min, max } }} />
                        </Grid>
                      ))}
                    </Grid>
                    <Typography variant='caption' color='text.secondary'>{L.sizingNote}</Typography>
                  </>
                )}

                <Divider sx={{ my: 0.5 }} />

                {/* 양식·분량 */}
                <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.form}</Typography>
                <Grid container spacing={1.5}>
                  <Grid size={{ xs: 6 }}>
                    <TextField select fullWidth size='small' label={L.style} value={style} onChange={e => setForm({ style: e.target.value as StyleKey })}
                      helperText={label(REPORT_STYLES[style]).desc}>
                      {(Object.keys(REPORT_STYLES) as StyleKey[]).map(k => <MenuItem key={k} value={k}>{label(REPORT_STYLES[k]).label}</MenuItem>)}
                    </TextField>
                  </Grid>
                  <Grid size={{ xs: 6 }}>
                    <TextField select fullWidth size='small' label={L.detail} value={detail} onChange={e => setForm({ detail: e.target.value as DetailKey })}
                      helperText={label(REPORT_DETAILS[detail]).desc}>
                      {(Object.keys(REPORT_DETAILS) as DetailKey[]).map(k => <MenuItem key={k} value={k}>{label(REPORT_DETAILS[k]).label}</MenuItem>)}
                    </TextField>
                  </Grid>
                </Grid>

                <Divider sx={{ my: 0.5 }} />

                <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>
                  {L.meta} <Typography component='span' variant='caption' color='text.secondary'>{L.metaNote}</Typography>
                </Typography>
                <Grid container spacing={1.5}>
                  <Grid size={{ xs: 6 }}><TextField fullWidth size='small' label={L.org} placeholder={ph.orgPh} value={meta.org} onChange={e => setMetaField('org', e.target.value)} /></Grid>
                  <Grid size={{ xs: 6 }}><TextField fullWidth size='small' label={L.dept} placeholder={ph.deptPh} value={meta.dept} onChange={e => setMetaField('dept', e.target.value)} /></Grid>
                  <Grid size={{ xs: 6 }}><TextField fullWidth size='small' label={L.author} placeholder={ph.authorPh} value={meta.author} onChange={e => setMetaField('author', e.target.value)} /></Grid>
                  <Grid size={{ xs: 6 }}><TextField fullWidth size='small' label={L.contact} placeholder={L.contactPh} value={meta.contact} onChange={e => setMetaField('contact', e.target.value)} /></Grid>
                  <Grid size={{ xs: 12 }}>
                    <TextField select fullWidth size='small' label={L.cls} value={meta.classification}
                      onChange={e => setMetaField('classification', String(e.target.value))}
                      slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true } }}>
                      {['', ...L.clsList, ...(meta.classification && !L.clsList.includes(meta.classification) ? [meta.classification] : [])].map(c => <MenuItem key={c || 'none'} value={c}>{c || L.clsNone}</MenuItem>)}
                    </TextField>
                  </Grid>
                </Grid>

                {error && <Alert severity='error' onClose={() => setError('')}>{error}</Alert>}

                <Button fullWidth variant='contained' size='large' color={preview && !stale ? 'secondary' : 'primary'} disabled={invalid || previewLoading} onClick={generate} sx={{ mt: 0.5 }}
                  startIcon={previewLoading ? <CircularProgress size={18} color='inherit' /> : <i className={preview ? 'ri-refresh-line' : 'ri-file-chart-line'} />}>
                  {previewLoading ? L.generating : preview ? L.regenerate : L.generate}
                </Button>
                {!ready && !previewLoading && (
                  <Typography variant='caption' color={stale ? 'warning.main' : 'text.secondary'} sx={{ textAlign: 'center', mt: -1 }}>
                    {stale ? L.stale : L.needPreview}
                  </Typography>
                )}
                <Divider sx={{ my: 0.5 }} />

                <Button fullWidth variant='outlined' size='large' disabled={!ready || !!downloading} onClick={() => download('pdf')}
                  startIcon={downloading === 'pdf' ? <CircularProgress size={18} color='inherit' /> : <i className='ri-file-pdf-2-line' />}>
                  {downloading === 'pdf' ? L.making : 'PDF'}
                </Button>
                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 1 }}>
                  {OFFICE_FORMATS.map(f => (
                    <Button key={f.format} fullWidth variant='outlined' disabled={!ready || !!downloading} onClick={() => download(f.format)}
                      startIcon={downloading === f.format ? <CircularProgress size={16} /> : <i className={f.icon} style={{ color: f.color }} />}
                      sx={{ px: 1, whiteSpace: 'nowrap' }}>
                      {downloading === f.format ? L.making : L[f.format]}
                    </Button>
                  ))}
                </Box>
                <Typography variant='caption' color='text.secondary' sx={{ textAlign: 'center', mt: -1 }}>
                  {L.hwpxNote}
                </Typography>
              </CardContent>
            </Card>
          </Grid>

          {/* 오른쪽: 만든 보고서 미리보기 */}
          <Grid size={{ xs: 12, lg: 8 }}>
            <Card variant='outlined' sx={{ height: '100%', minHeight: { xs: 560, lg: 'calc(100vh - 300px)' }, display: 'flex', flexDirection: 'column' }}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2, py: 1.25 }}>
                <i className='ri-eye-line' style={{ fontSize: 18, opacity: 0.8 }} />
                <Typography variant='subtitle2' sx={{ fontWeight: 700 }}>{L.preview}</Typography>
                <Typography variant='caption' color='text.secondary' sx={{ flex: 1 }} noWrap>
                  {L.previewNote}
                </Typography>
                <Tooltip title={L.refresh}>
                  <span>
                    <IconButton size='small' disabled={invalid || previewLoading || !preview} onClick={generate}>
                      <i className='ri-refresh-line' />
                    </IconButton>
                  </span>
                </Tooltip>
              </Box>
              <Box sx={{ height: 3 }}>{previewLoading && <LinearProgress sx={{ height: 3 }} />}</Box>
              {stale && <Alert severity='warning' sx={{ borderRadius: 0, py: 0 }}>{L.stale}</Alert>}
              <Box sx={{ flex: 1, minHeight: 0, position: 'relative', bgcolor: '#e9ecf2' }}>
                {previewError ? (
                  <Box sx={{ p: 3 }}><Alert severity='warning'>{previewError}</Alert></Box>
                ) : preview ? (
                  <iframe title={L.frame} srcDoc={preview} sandbox=''
                    style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0, opacity: previewLoading || stale ? 0.55 : 1, transition: 'opacity .2s' }} />
                ) : previewLoading ? (
                  <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--mui-palette-text-secondary)' }}>
                    <Box sx={{ textAlign: 'center' }}>
                      <CircularProgress size={28} sx={{ mb: 1.5 }} />
                      <Typography variant='body2'>{L.loading}</Typography>
                    </Box>
                  </Box>
                ) : (
                  <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', color: 'var(--mui-palette-text-secondary)', p: 3 }}>
                    <Box sx={{ textAlign: 'center', maxWidth: 420 }}>
                      <i className='ri-file-chart-line' style={{ fontSize: 44, opacity: 0.55 }} />
                      <Typography sx={{ fontWeight: 700, mt: 1, color: 'var(--mui-palette-text-primary)' }}>{L.emptyTitle}</Typography>
                      <Typography variant='body2' sx={{ mt: 0.75, mb: 2 }}>{L.emptyNote}</Typography>
                      <Button variant='contained' disabled={invalid} onClick={generate} startIcon={<i className='ri-file-chart-line' />}>{L.generate}</Button>
                    </Box>
                  </Box>
                )}
              </Box>
            </Card>
          </Grid>
        </Grid>
      </Box>
    </EnterpriseGuard>
  )
}
