'use client'

// MOAVI 흐름 지도 오른쪽 '정책 및 경로 검색' — 출발지 · 도착지 · 서비스를 넣으면 지나가는지, 어디서 막히는지, 어떤 허용 흐름 때문인지
//  계산은 pathCheck (정책만, 서버에 묻지 않음). 막히는데 같은 통신이 관찰돼 있으면 바로 허용(적용 대기), 아니면 정책에서 만들기
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/enterprise/network/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useMemo, useState } from 'react'

import { NetPanel, netBorder, useNetText } from './NetPanels'
import NetObserved from './NetObserved'
import { useLocale, useTranslations } from 'next-intl'

import { Box, Button, Dialog, DialogContent, IconButton, MenuItem, TextField, Typography, alpha, useTheme } from '@mui/material'

import type { MicrosegFlow, MicrosegSuggestion, MicrosegZone } from '@/lib/microseg/types'

import { parseService, pathCheck, type HopVerdict, type PathEnd, type PathResult } from './pathCheck'
import { pulseService } from './flowPulse'

const TEXT = {
  ko: {
    title: '정책 및 경로 검색',
    sub: '정책을 기준으로 통신 허용 여부와 차단 지점을 확인합니다.',
    empty: '왼쪽에 출발지·도착지·서비스를 넣고 검색을 누르면 지나가는지, 어디서 막히는지가 여기에 나옵니다.',
    close: '닫기',
    src: '출발지',
    dst: '도착지',
    svc: '서비스',
    svcHint: '입력 예시 443 또는 udp/53',
    addr: 'IP 주소 직접 입력',
    ip: 'IP 주소',
    search: '검색',
    badSvc: '서비스를 알아볼 수 없습니다',
    badIp: 'IP 주소를 입력하세요.',
    pass: '지나감',
    would: '지금은 지나감 · 적용하면 막힘',
    block: '막힘',
    path: '경로',
    total: (n: number) => `${n}곳`,
    colNo: '#',
    colWhere: '지나는 곳',
    colState: '상태',
    colVerdict: '판정',
    out: (z: string) => `${z} 나가기`,
    members: (z: string) => `${z} 구성원끼리`,
    inbound: (z: string) => `${z} 들어오기`,
    st: { off: '꺼짐', observe: '관찰', enforce: '적용' } as Record<string, string>,
    v: { pass: '통과', allow: '허용', log: '기록만', block: '막힘' } as Record<HopVerdict, string>,
    why: (f: MicrosegFlow, name: (id: string) => string) =>
      `허용 흐름: ${f.src_zone_id ? name(f.src_zone_id) : f.src_cidr || '모두'} → ${f.dst_zone_id ? name(f.dst_zone_id) : f.dst_cidr || '모두'} ${pulseService(f.proto, f.dport)}${f.comment ? ` (${f.comment})` : ''}`,
    noFlow: '맞는 허용 흐름 없음',
    isoNote: '구성원끼리 막는 영역 — VM 끼리 예외는 정책에서 확인',
    offNote: '이 방향은 막지 않음',
    allowSeen: (n: number) => `관찰된 이 통신 허용 (${n.toLocaleString()}회 · 적용 대기)`,
    allowed: '허용함 · 적용 대기',
    toPolicy: '정책에서 허용 흐름 만들기',
    noZone: '영역 없음',
    note: '영역 예외(특정 VM 끼리)와 Proxmox 의 다른 방화벽 규칙은 검색 결과에 포함되지 않습니다.'
  },
  en: {
    title: 'Policy & path search',
    sub: 'Check which policy allows or blocks the traffic.',
    empty: 'Enter a source, destination and service on the left, then search: whether it passes and where it stops shows here.',
    close: 'Close',
    src: 'From',
    dst: 'To',
    svc: 'Service',
    svcHint: 'e.g. 443 or udp/53',
    addr: 'Enter IP address',
    ip: 'IP address',
    search: 'Search',
    badSvc: 'Unknown service',
    badIp: 'Enter an IP address',
    pass: 'Gets through',
    would: 'Gets through now · blocked once enforced',
    block: 'Blocked',
    path: 'Path',
    total: (n: number) => `${n} hops`,
    colNo: '#',
    colWhere: 'Through',
    colState: 'State',
    colVerdict: 'Verdict',
    out: (z: string) => `${z} outbound`,
    members: (z: string) => `${z} members`,
    inbound: (z: string) => `${z} inbound`,
    st: { off: 'off', observe: 'observe', enforce: 'enforce' } as Record<string, string>,
    v: { pass: 'pass', allow: 'allowed', log: 'logged only', block: 'blocked' } as Record<HopVerdict, string>,
    why: (f: MicrosegFlow, name: (id: string) => string) =>
      `Allowed flow: ${f.src_zone_id ? name(f.src_zone_id) : f.src_cidr || 'any'} → ${f.dst_zone_id ? name(f.dst_zone_id) : f.dst_cidr || 'any'} ${pulseService(f.proto, f.dport)}${f.comment ? ` (${f.comment})` : ''}`,
    noFlow: 'No allowed flow matches',
    isoNote: 'Members isolated — exceptions between VMs are in the Policy',
    offNote: 'Not filtered this way',
    allowSeen: (n: number) => `Allow this observed traffic (${n.toLocaleString()}× · waits to apply)`,
    allowed: 'allowed · waiting to apply',
    toPolicy: 'Create an allowed flow in the Policy',
    noZone: 'No zone',
    note: 'Zone exceptions (between given VMs) and the other Proxmox firewall rules are not part of this search.'
  }
}

const ADDR = '__addr'

export type PathSearchProps = {
  zones: MicrosegZone[]
  flows: MicrosegFlow[]
  suggestions?: MicrosegSuggestion[]
  canWrite?: boolean
  onResolve?: (ids: string[]) => Promise<boolean>
  onOpenPolicy: () => void
  onClose: () => void
  /** 검색한 출발 · 도착 영역 (지도에 표시할 때) */
  onResult?: (src: string | null, dst: string | null, result: PathResult) => void
}

export default function MoaviPathSearch({
  zones,
  flows,
  suggestions,
  canWrite,
  onResolve,
  onOpenPolicy,
  onClose,
  onResult
}: PathSearchProps) {
  const theme = useTheme()
  const admin = useTranslations('networkAdmin')
  const L = TEXT[useLocale() !== 'ko' ? 'en' : 'ko']
  const [srcSel, setSrcSel] = useState(zones[0]?.id ?? ADDR)
  const [dstSel, setDstSel] = useState(zones[1]?.id ?? zones[0]?.id ?? ADDR)
  const [srcIp, setSrcIp] = useState('')
  const [dstIp, setDstIp] = useState('')
  const [svc, setSvc] = useState('')
  const [err, setErr] = useState<'ip' | 'service' | null>(null)
  const [shown, setShown] = useState<{
    src: PathEnd
    dst: PathEnd
    svcText: string
    result: PathResult
    seen: MicrosegSuggestion[]
  } | null>(null)
  const [allowed, setAllowed] = useState(false)
  const name = useMemo(() => {
    const m = new Map(zones.map((z) => [z.id, z.name]))
    return (id: string) => m.get(id) ?? id
  }, [zones])

  const tr = useNetText()
  const related = (suggestions ?? []).filter(
    (s) =>
      shown &&
      s.status === 'pending' &&
      (shown.src.zoneId
        ? s.src_zone_id === shown.src.zoneId
        : s.src_ip === shown.src.ip || s.src_key === shown.src.ip) &&
      (shown.dst.zoneId ? s.dst_zone_id === shown.dst.zoneId : s.dst_ip === shown.dst.ip)
  )
  const search = () => {
    const service = parseService(svc)
    if (!service) return setErr('service')
    const src: PathEnd = srcSel === ADDR ? { ip: srcIp.trim() } : { zoneId: srcSel, ip: srcIp.trim() || undefined }
    const dst: PathEnd = dstSel === ADDR ? { ip: dstIp.trim() } : { zoneId: dstSel, ip: dstIp.trim() || undefined }
    if ((srcSel === ADDR && !src.ip) || (dstSel === ADDR && !dst.ip)) return setErr('ip')
    setErr(null)
    const result = pathCheck({ zones, flows, src, dst, service })
    const port = service.port === null ? '' : String(service.port)
    const seen = (suggestions ?? []).filter(
      (s) =>
        s.status === 'pending' &&
        s.proto === service.proto &&
        s.dport === port &&
        (src.zoneId ? s.src_zone_id === src.zoneId : !!src.ip && (s.src_ip === src.ip || s.src_key === src.ip)) &&
        (dst.zoneId ? s.dst_zone_id === dst.zoneId : s.dst_ip === dst.ip)
    )
    setAllowed(false)
    setShown({ src, dst, svcText: svc.trim(), result, seen })
    onResult?.(src.zoneId ?? null, dst.zoneId ?? null, result)
  }

  const endField = (
    label: string,
    sel: string,
    setSel: (v: string) => void,
    ip: string,
    setIp: (v: string) => void,
    testid: string
  ) => (
    <Box sx={{ minWidth: 0 }}>
      <TextField
        select
        size="small"
        fullWidth
        label={label}
        value={sel}
        onChange={(e) => setSel(e.target.value)}
        inputProps={{ 'data-testid': `${testid}-zone` }}
        SelectProps={{ native: false }}
      >
        {zones.map((z) => (
          <MenuItem key={z.id} value={z.id} sx={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
            <Box
              component="span"
              sx={{ display: 'inline-block', width: 9, height: 9, borderRadius: '50%', bgcolor: z.color, mr: 1 }}
            />
            {z.name}
          </MenuItem>
        ))}
        <MenuItem value={ADDR}>{L.addr}</MenuItem>
      </TextField>
      {sel === ADDR && (
        <TextField
          size="small"
          fullWidth
          label={L.ip}
          value={ip}
          error={err === 'ip' && !ip.trim()}
          helperText={err === 'ip' && !ip.trim() ? L.badIp : undefined}
          onChange={(e) => setIp(e.target.value)}
          sx={{ mt: 1 }}
          inputProps={{ 'data-testid': `${testid}-ip` }}
        />
      )}
    </Box>
  )

  const shade = theme.palette.mode === 'dark' ? 'light' : 'dark'
  const tone = (v: PathResult['verdict']) =>
    v === 'block'
      ? theme.palette.error[shade]
      : v === 'would_block'
        ? theme.palette.warning[shade]
        : theme.palette.success[shade]
  const hopTone = (v: HopVerdict) =>
    v === 'block'
      ? theme.palette.error[shade]
      : v === 'log'
        ? theme.palette.warning[shade]
        : theme.palette.success[shade]
  const endText = (e: PathEnd) => (e.zoneId ? name(e.zoneId) : (e.ip ?? ''))

  // MOAVI: 지도 위에 반쯤 걸치던 옆 판 대신 화면 가운데 대화 상자 — 다른 팝업과 같은 모양, 뒤 화면은 어둡게
  return (
    <Dialog
      open
      onClose={onClose}
      maxWidth="lg"
      fullWidth
      aria-labelledby="path-search-title"
      PaperProps={{ 'data-testid': 'path-search', sx: { containerType: 'inline-size' } } as any}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, px: 2.5, pt: 2, pb: 1.5, borderBottom: netBorder }}>
        <i className="ri-route-line" style={{ fontSize: 18, color: theme.palette.primary.main }} />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography id="path-search-title" sx={{ fontWeight: 700, fontSize: 16 }}>{admin('path')}</Typography>
          <Typography sx={{ fontSize: 12, color: 'text.secondary' }}>{L.sub}</Typography>
        </Box>
        <IconButton size="small" aria-label={L.close} onClick={onClose}>
          <i className="ri-close-line" />
        </IconButton>
      </Box>
      <DialogContent sx={{ p: 2.5 }}>
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: '300px minmax(0,1fr)',
          gap: 1.5,
          alignItems: 'start',
          '@container (max-width: 720px)': { gridTemplateColumns: 'minmax(0,1fr)' },
          '& .MuiOutlinedInput-root, & .MuiButton-root': { borderRadius: '3px' }
        }}
      >
        <NetPanel
          title={tr('통신 조건', 'Conditions')}
          icon="search-line"
          action={
            <Button
              size="small"
              onClick={() => {
                setSrcSel(ADDR)
                setDstSel(ADDR)
                setShown(null)
                setErr(null)
              }}
            >
              {L.addr}
            </Button>
          }
        >
          <Box sx={{ p: 2 }}>
            <Box sx={{ display: 'grid', gap: 2 }}>
              {endField(`${L.src} *`, srcSel, setSrcSel, srcIp, setSrcIp, 'path-src')}
              {endField(`${L.dst} *`, dstSel, setDstSel, dstIp, setDstIp, 'path-dst')}
            </Box>
            <TextField
              size="small"
              fullWidth
              label={`${L.svc} *`}
              placeholder={L.svcHint}
              value={svc}
              onChange={(e) => setSvc(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') search()
              }}
              sx={{ mt: 1.5 }}
              inputProps={{ 'data-testid': 'path-svc' }}
              error={err === 'service'}
              helperText={err === 'service' ? L.badSvc : L.svcHint}
            />
            <Box sx={{ textAlign: 'right', mt: 1 }}>
              <Button
                variant="contained"
                disableElevation
                onClick={search}
                startIcon={<i className="ri-route-line" />}
                sx={{ textTransform: 'none' }}
                data-testid="path-go"
              >
                {L.search}
              </Button>
            </Box>
          </Box>
        </NetPanel>
        <NetPanel title={tr('정책 판정', 'Policy verdict')} icon="route-line">
          {!shown && (
            <Box sx={{ p: 3, display: 'flex', alignItems: 'center', gap: 1.5, color: 'text.secondary' }}>
              <i className="ri-route-line" style={{ fontSize: 28, opacity: 0.6 }} />
              <Typography sx={{ fontSize: 13 }}>{L.empty}</Typography>
            </Box>
          )}
          {shown && (
            <Box
              data-testid="path-result"
              aria-live="polite"
              sx={{ p: 1.5, overflowWrap: 'anywhere', '& th, & td:not(:nth-of-type(2))': { whiteSpace: 'nowrap' } }}
            >
              <Box
                data-verdict={shown.result.verdict}
                sx={{
                  borderRadius: '3px',
                  px: 1.5,
                  py: 1.25,
                  fontWeight: 700,
                  fontSize: 13.5,
                  color: tone(shown.result.verdict),
                  bgcolor: alpha(tone(shown.result.verdict), 0.1)
                }}
              >
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: '1fr minmax(120px,1.5fr) 1fr',
                    alignItems: 'center',
                    textAlign: 'center',
                    gap: 1
                  }}
                >
                  <Box>
                    {endText(shown.src)}
                    <Typography variant="body2">{L.src}</Typography>
                  </Box>
                  <Box>
                    {shown.svcText}
                    <Box aria-hidden>━━ {shown.result.verdict === 'block' ? '⊘' : '→'} ━━</Box>
                    {shown.result.verdict === 'block'
                      ? L.block
                      : shown.result.verdict === 'would_block'
                        ? L.would
                        : L.pass}
                  </Box>
                  <Box>
                    {endText(shown.dst)}
                    <Typography variant="body2">{L.dst}</Typography>
                  </Box>
                </Box>
              </Box>
              <Typography sx={{ fontWeight: 700, mt: 2, mb: 0.5 }}>
                {L.path}{' '}
                <Box component="span" sx={{ color: 'text.secondary', fontWeight: 400, fontSize: 12 }}>
                  {L.total(shown.result.hops.length)}
                </Box>
              </Typography>
              {shown.result.hops.length === 0 ? (
                <Typography sx={{ fontSize: 12.5, color: 'text.secondary' }}>{L.noZone}</Typography>
              ) : (
                <Box
                  component="table"
                  sx={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: 12.5,
                    '& th': {
                      textAlign: 'left',
                      color: 'text.secondary',
                      fontWeight: 600,
                      bgcolor: alpha(theme.palette.text.primary, 0.04),
                      p: 0.75
                    },
                    '& td': { p: 0.75, borderTop: 1, borderColor: 'divider', verticalAlign: 'top' }
                  }}
                >
                  <thead>
                    <tr>
                      <th>{L.colNo}</th>
                      <th>{L.colWhere}</th>
                      <th>{L.colState}</th>
                      <th>{L.colVerdict}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.result.hops.map((h, i) => (
                      <tr key={`${h.where}-${h.zoneId}`} data-testid="path-hop">
                        <td>{i + 1}</td>
                        <td>
                          {h.where === 'out'
                            ? L.out(name(h.zoneId))
                            : h.where === 'members'
                              ? L.members(name(h.zoneId))
                              : L.inbound(name(h.zoneId))}
                          <Typography sx={{ fontSize: 11.5, color: 'text.secondary' }}>
                            {h.flow
                              ? L.why(h.flow, name)
                              : h.where === 'members'
                                ? L.isoNote
                                : h.state === 'off'
                                  ? L.offNote
                                  : L.noFlow}
                          </Typography>
                        </td>
                        <td>{L.st[h.state]}</td>
                        <td>
                          <Box
                            component="span"
                            sx={{
                              px: 1,
                              py: 0.1,
                              borderRadius: '3px',
                              fontSize: 11.5,
                              fontWeight: 700,
                              color: hopTone(h.verdict),
                              bgcolor: alpha(hopTone(h.verdict), 0.12),
                              whiteSpace: 'nowrap'
                            }}
                          >
                            {L.v[h.verdict]}
                          </Box>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Box>
              )}
              {shown.result.verdict !== 'pass' && (
                <Box sx={{ mt: 1.5, display: 'flex', flexDirection: 'column', gap: 1 }}>
                  {allowed ? (
                    <Typography sx={{ fontWeight: 700, color: 'success.main', fontSize: 13 }}>{L.allowed}</Typography>
                  ) : shown.seen.length > 0 && canWrite && onResolve ? (
                    <Button
                      variant="contained"
                      disableElevation
                      startIcon={<i className="ri-check-line" />}
                      sx={{ textTransform: 'none' }}
                      data-testid="path-allow"
                      onClick={async () => {
                        if (await onResolve(shown.seen.map((s) => s.id))) setAllowed(true)
                      }}
                    >
                      {L.allowSeen(shown.seen.reduce((n, s) => n + (s.hits || 0), 0))}
                    </Button>
                  ) : null}
                  <Button
                    variant="outlined"
                    startIcon={<i className="ri-add-line" />}
                    sx={{ textTransform: 'none' }}
                    onClick={onOpenPolicy}
                  >
                    {L.toPolicy}
                  </Button>
                </Box>
              )}
              <Typography sx={{ fontSize: 11.5, color: 'text.secondary', mt: 1.5 }}>{L.note}</Typography>
            </Box>
          )}
        </NetPanel>
      </Box>
      {shown && related.length > 0 && (
        <Box sx={{ mt: 1.5 }}>
          <NetObserved rows={related} name={name} />
        </Box>
      )}
      </DialogContent>
    </Dialog>
  )
}
