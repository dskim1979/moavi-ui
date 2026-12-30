'use client'

// MOAVI: 설정 > 하드웨어(BMC) — 대시보드 '하드웨어 상태' 위젯이 읽을 BMC(Redfish) 등록·시험·수정·삭제 (한국어·영문)
//  API: /api/v1/moavi/hardware/servers (비밀번호는 서버에서 암호화 저장, 화면으로 돌려주지 않음)
//  화면 문구는 TEXT(ko/en), API 오류 문구는 서버가 화면 언어에 맞춰 돌려줌
//  아래에 하드웨어 감시·알림 카드(BmcMonitorCard) — 이상 시 대시보드 알림·메일
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useConfirm } from '@/components/common/useConfirm' // MOAVI: 브라우저 확인 창 대신 화면 확인 창 (TTA-26-03298)
import { useCallback, useEffect, useRef, useState } from 'react'

import { useLocale } from 'next-intl'
import {
  Alert, Box, Button, Chip, CircularProgress, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel,
  Grid, IconButton, ListSubheader, MenuItem, Switch, Table, TableBody, TableCell, TableHead, TableRow, TextField, Tooltip, Typography,
} from '@mui/material'

import { usePVEConnections } from '@/hooks/useConnections'

import BmcMonitorCard from './BmcMonitorCard'
import MoaviUpsCard from './MoaviUpsCard'
import MoaviDiskCard from './MoaviDiskCard'
import { useNationalMode } from '@/components/moavi/useNationalMode'
import TlsTrustPrompt, { type TlsPrompt } from './TlsTrustPrompt' // 국가용 ③ BMC 인증서 지문 확인

type Server = {
  id: string; name: string; host: string; username: string; insecureTLS: boolean
  connId?: string | null; node?: string | null; hasPassword: boolean
}

const EMPTY = { id: '', name: '', host: '', username: '', password: '', insecureTLS: true, connId: '', node: '' }
const API = '/api/v1/moavi/hardware/servers'

const TEXT = {
  ko: {
    title: '하드웨어(BMC)',
    intro: '서버 관리 포트(Dell iDRAC, HPE iLO, Lenovo XCC, Supermicro 등)를 등록하면 \'하드웨어 상태\' 위젯에 상태·온도·팬·전원·소비 전력 표시, 하드웨어 감시를 켜면 이상 시 알림·메일. Redfish API(HTTPS 443) 읽기 전용, 서버 제어 안 함.',
    add: 'BMC 등록', edit: 'BMC 수정',
    readOnly: 'BMC 계정은 읽기 전용 권장(iDRAC: Read Only, iLO: Login 권한만). 비밀번호는 암호화 저장.',
    empty: '등록된 BMC 가 없습니다',
    colName: '이름', colHost: 'BMC 주소', colUser: '계정', colNode: '연결 노드', colCert: '인증서',
    adminOnly: '관리자만 표시', certOff: '검증 안 함', certOn: '검증', editTip: '수정', deleteTip: '삭제',
    confirmDelete: (n: string) => `'${n}' BMC 등록을 삭제할까요?`,
    name: '이름', namePh: '예: pve01 (R750)', host: 'BMC 주소', hostPh: '예: 10.0.0.101', hostHelp: 'IP 또는 호스트명 (포트가 443이 아니면 :포트)',
    user: '계정', password: '비밀번호', keepPw: '비워 두면 기존 비밀번호 유지',
    conn: '연결 노드 (선택)', noConn: '연결 안 함', node: '노드 이름', nodePh: '예: pve01', nodeHelp: '해당 노드 조회 권한자에게 표시',
    autoBy: { bmcip: 'BMC IP 일치', uuid: '서버 UUID 일치', serial: '일련번호 일치' } as Record<string, string>,
    autoOk: (c: string, n: string, by: string) => `노드 자동 연결: ${c} / ${n} (${by} — 노드에서 직접 확인)`,
    autoNone: '같은 서버의 노드를 못 찾음 — 연결 노드 직접 선택',
    autoNoSsh: '노드 SSH 접속 불가로 자동 연결 실패 (연결 설정 > SSH 사용) — 연결 노드 직접 선택',
    autoAll: '노드 자동 연결', autoAllTip: '모든 BMC 를 Proxmox 노드의 서버 UUID·일련번호·BMC IP 와 비교해 자동 연결 (노드 SSH 필요)',
    autoAllDone: (changed: number, found: number, total: number) => `자동 연결: ${total}대 중 ${found}대 찾음, ${changed}대 변경`,
    connGone: '삭제된 연결', connGoneTip: '저장된 클러스터 연결이 삭제됨 (재등록 시 연결 ID 변경). 다음 점검 때 자동 재연결, 즉시 하려면 ‘노드 자동 연결’ 또는 수정에서 노드 선택.',
    nodePick: '노드 선택', nodeLoading: '노드 목록을 읽는 중…', nodeNone: '노드 목록을 읽지 못했습니다', nodeMissing: '클러스터에 없는 노드',
    nodeMissingTip: (n: string) => `클러스터에 '${n}' 노드 없음 — 수정에서 다시 선택 (알림에서 노드 화면 안 열림)`,
    nodeInvalid: (n: string) => `'${n}' 은(는) 이 클러스터 노드가 아님. 목록에서 선택.`,
    insecure: '인증서 검증 안 함', insecureHelp: 'BMC 자체 서명 인증서용 (대부분 출하 상태)',
    test: '연결 시험', cancel: '취소', save: '저장', saveAnyway: '그래도 저장',
    diagnose: 'Redfish 진단', diagTitle: 'Redfish 진단', diagNone: '없음',
    diagResult: (r: any) => `읽은 결과: 저장 장치 ${r.storage} · NIC ${r.nics}(링크 상태 ${r.nicLinkKnown}) · 이벤트 로그 경고·위험 ${r.sel} · 온도 센서 ${r.temps} · 전원공급장치 ${r.psus}`,
    diagLegend: '● 사용 중 · ○ 있지만 사용 안 함 · ✕ 이 BMC 에 없음. 저장 장치·NIC 가 모두 ✕ 이면 BMC 펌웨어가 Redfish 로 제공하지 않는 것입니다.',
    saveFailed: '연결 시험 실패. 원인 해결 후 다시 저장하거나 ‘그래도 저장’으로 등록만 가능 (해결 전까지 위젯·감시에 오류 표시).',
    testOk: (vendor: string, model: string, serial: string, health: string) => `연결 성공 — ${vendor} · ${model}${serial ? ` · S/N ${serial}` : ''} · 상태 ${health}`,
    testFail: '연결 실패', err: '오류',
  },
  en: {
    title: 'Hardware (BMC)',
    intro: 'Register server management ports (Dell iDRAC, HPE iLO, Lenovo XCC, Supermicro and others) to show health, temperatures, fans, PSUs and power in the \'Hardware status\' widget; hardware monitoring sends alerts and mail on problems. Read only via Redfish API (HTTPS 443), no server control.',
    add: 'Add BMC', edit: 'Edit BMC',
    readOnly: 'We recommend a read-only BMC account (iDRAC: Read Only, iLO: Login privilege only). Passwords are stored encrypted.',
    empty: 'No BMCs registered',
    colName: 'Name', colHost: 'BMC address', colUser: 'Account', colNode: 'Linked node', colCert: 'Certificate',
    adminOnly: 'Administrators only', certOff: 'Not verified', certOn: 'Verified', editTip: 'Edit', deleteTip: 'Delete',
    confirmDelete: (n: string) => `Delete the BMC '${n}'?`,
    name: 'Name', namePh: 'e.g. pve01 (R750)', host: 'BMC address', hostPh: 'e.g. 10.0.0.101', hostHelp: 'IP or host name (add :port if not 443)',
    user: 'Account', password: 'Password', keepPw: 'Leave empty to keep the current password',
    conn: 'Linked node (optional)', noConn: 'Not linked', node: 'Node name', nodePh: 'e.g. pve01', nodeHelp: 'When linked, users who can view that node see this server',
    autoBy: { bmcip: 'BMC IP match', uuid: 'server UUID match', serial: 'serial number match' } as Record<string, string>,
    autoOk: (c: string, n: string, by: string) => `Linked automatically: ${c} / ${n} (${by} — checked on the node)`,
    autoNone: 'Could not find the node of the same server — pick the linked node yourself',
    autoNoSsh: 'Could not reach the nodes over SSH (connection settings > SSH), so no automatic link — pick the linked node yourself',
    autoAll: 'Link nodes automatically', autoAllTip: 'Matches each BMC to a Proxmox node by server UUID, serial number and BMC IP (needs node SSH)',
    autoAllDone: (changed: number, found: number, total: number) => `Automatic link: found ${found} of ${total}, changed ${changed}`,
    connGone: 'Deleted connection', connGoneTip: 'The saved cluster connection was deleted (re-adding changes its ID). It relinks at the next check; to do it now use ‘Link nodes automatically’ or edit and pick the node.',
    nodePick: 'Select a node', nodeLoading: 'Loading nodes…', nodeNone: 'Could not read the node list', nodeMissing: 'Node not in cluster',
    nodeMissingTip: (n: string) => `The cluster has no node '${n}' — edit and pick the node again (alerts cannot open the node page)`,
    nodeInvalid: (n: string) => `'${n}' is not a node of this cluster. Pick one from the list.`,
    insecure: 'Skip certificate check', insecureHelp: 'For BMCs with self-signed certificates (most factory defaults)',
    test: 'Test connection', cancel: 'Cancel', save: 'Save', saveAnyway: 'Save anyway',
    diagnose: 'Redfish diagnosis', diagTitle: 'Redfish diagnosis', diagNone: 'none',
    diagResult: (r: any) => `Read: ${r.storage} storage · ${r.nics} NIC(s) (${r.nicLinkKnown} with link state) · ${r.sel} event log warning/critical · ${r.temps} temperature sensors · ${r.psus} PSUs`,
    diagLegend: '● used · ○ present but not used · ✕ not on this BMC. If storage and NICs are all ✕, the BMC firmware does not provide them over Redfish.',
    saveFailed: 'Connection test failed. Fix and save again, or ‘Save anyway’ to register now (shown as an error until fixed).',
    testOk: (vendor: string, model: string, serial: string, health: string) => `Connected — ${vendor} · ${model}${serial ? ` · S/N ${serial}` : ''} · health ${health}`,
    testFail: 'Connection failed', err: 'Error',
  },
}

export default function HardwareTab({ bmcOnly = false, editId }: { bmcOnly?: boolean; editId?: string }) {
  const pendingEdit = useRef(editId)
  const { confirm, confirmDialog } = useConfirm()
  const national = useNationalMode()
  const L = TEXT[useLocale() === 'ko' ? 'ko' : 'en']
  const { data: connData } = usePVEConnections()
  const connections: any[] = (connData as any)?.data || []

  const [servers, setServers] = useState<Server[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [form, setForm] = useState<typeof EMPTY | null>(null)
  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [formError, setFormError] = useState('')
  const [rev, setRev] = useState(0)
  const [needForce, setNeedForce] = useState(false)
  // 클러스터별 실제 노드 이름 (연결 노드를 손으로 쓰다 틀리면 알림을 눌러도 노드 화면이 열리지 않음 → 목록에서 고르게)
  const [nodesByConn, setNodesByConn] = useState<Record<string, string[] | null>>({})
  const loadNodes = useCallback(async (connId: string) => {
    if (!connId || connId in nodesByConn) return
    setNodesByConn(m => ({ ...m, [connId]: null }))
    try {
      const res = await fetch(`/api/v1/connections/${encodeURIComponent(connId)}/nodes`)
      const j = await res.json()
      const names = (Array.isArray(j?.data) ? j.data : []).map((n: any) => String(n.node || n.name || '')).filter(Boolean).sort()
      setNodesByConn(m => ({ ...m, [connId]: res.ok ? names : [] }))
    } catch {
      setNodesByConn(m => ({ ...m, [connId]: [] }))
    }
  }, [nodesByConn])
  // 목록을 읽지 못했으면(빈 배열) 확인하지 않음
  const nodeMissing = (connId?: string | null, node?: string | null) => {
    const list = connId ? nodesByConn[connId] : null
    return !!(node && list && list.length && !list.includes(node))
  }
  // 등록에 저장된 연결이 지워진 경우 (클러스터 연결을 지웠다 다시 등록하면 ID 가 바뀜)
  const connGone = (connId?: string | null) => !!(connId && connections.length && !connections.some(c => String(c.id) === connId))

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const res = await fetch(API)
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setServers(j.servers || [])
      setRev(r => r + 1)
      setError('')
    } catch (e: any) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [L])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    // 목록의 경고 표시용 + 등록 창이 열리면 모든 클러스터의 노드
    const ids = [...servers.map(s => s.connId || ''), ...(form ? connections.map(c => String(c.id)) : [])]
    for (const c of new Set(ids)) if (c) loadNodes(c)
  }, [servers, form, connections, loadNodes])

  const open = useCallback((s?: Server) => {
    setForm(s ? { ...EMPTY, ...s, password: '', connId: s.connId || '', node: s.node || '' } : { ...EMPTY })
    setTestResult(null)
    setDiag(null)
    setFormError('')
    setNeedForce(false)
    setAutoMsg(null)
    setAutoLink(null)
  }, [])

  // 상태 화면에서는 관리 목록을 읽은 뒤 해당 서버의 수정 창을 한 번만 연다.
  useEffect(() => {
    if (!pendingEdit.current || loading) return
    const server = servers.find(s => s.id === pendingEdit.current)
    pendingEdit.current = undefined
    if (server) open(server)
  }, [loading, servers, open])
  const set = (k: keyof typeof EMPTY, v: any) => { setForm(f => (f ? { ...f, [k]: v } : f)); setNeedForce(false) }

  // 국가용 ③ — '인증서 검증 안 함'을 켜면 예전처럼 바로 쓰고 안에서 자동 고정(확인 필요 알림), 끈 채로 자체 서명이면 시험할 때 지문을 확인해 고정
  const [tlsPrompt, setTlsPrompt] = useState<TlsPrompt | null>(null)
  const payload = (tlsFingerprint?: string) => ({
    id: form!.id || undefined, name: form!.name, host: form!.host, username: form!.username,
    password: form!.password, insecureTLS: form!.insecureTLS, connId: form!.connId || null, node: form!.node || null,
    ...(tlsFingerprint ? { tlsFingerprint } : {}),
  })

  // 연결 시험 — 저장할 때도 먼저 실행해 라이선스·권한·인증 문제를 등록 단계에서 보여 줌
  // 시험이 성공하면 같은 물리 서버의 노드를 자동으로 찾아 연결 노드에 넣음 (노드에서 UUID·일련번호·BMC IP 확인)
  const [autoMsg, setAutoMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [autoLink, setAutoLink] = useState<{ connId: string; node: string } | null>(null)
  // Redfish 진단 — 이 BMC 가 저장 장치·NIC·로그를 어디에 두는지 (조회만)
  const [diag, setDiag] = useState<any>(null)
  const [diagBusy, setDiagBusy] = useState(false)
  const diagnose = async () => {
    setDiagBusy(true)
    setDiag(null)
    try {
      const res = await fetch(`${API}?action=diagnose`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload()) })
      setDiag(await res.json())
    } catch (e: any) {
      setDiag({ ok: false, error: e?.message || String(e) })
    } finally {
      setDiagBusy(false)
    }
  }

  const test = async (trustFp?: string): Promise<boolean> => {
    setTesting(true)
    setTestResult(null)
    setAutoMsg(null)
    let ok = false
    try {
      const res = await fetch(`${API}?action=test`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload(trustFp)) })
      const j = await res.json()
      if (j.code === 'TLS_UNTRUSTED' && j.tls) { // 국가용 ③ — 지문을 보여 주고 확인받음
        setTlsPrompt(j.tls)
        return false
      }
      setTlsPrompt(null)
      ok = !!j.ok
      setTestResult(j.ok
        ? { ok: true, text: L.testOk(j.vendor, [j.manufacturer, j.model].filter(Boolean).join(' '), j.serial || '', j.health) }
        : { ok: false, text: j.error || L.testFail })
      if (j.ok && j.match) {
        setForm(f => (f ? { ...f, connId: j.match.connId, node: j.match.node } : f))
        setAutoLink({ connId: j.match.connId, node: j.match.node })
        setAutoMsg({ ok: true, text: L.autoOk(j.match.connName, j.match.node, L.autoBy[j.match.by] || j.match.by) })
      } else if (j.ok) {
        setAutoLink(null)
        setAutoMsg({ ok: false, text: j.nodes?.ssh ? L.autoNone : L.autoNoSsh })
      }
    } catch (e: any) {
      setTestResult({ ok: false, text: e?.message || String(e) })
    } finally {
      setTesting(false)
    }
    return ok
  }

  const save = async () => {
    setFormError('')
    if (form!.connId && nodeMissing(form!.connId, form!.node) && !autoLink) {
      setFormError(L.nodeInvalid(form!.node))
      return
    }
    if (!needForce && !(await test())) {
      setNeedForce(true)
      setFormError(L.saveFailed)
      return
    }
    setSaving(true)
    try {
      const res = await fetch(form!.id ? `${API}?id=${encodeURIComponent(form!.id)}` : API, {
        // 방금 시험에서 자동으로 찾은 노드는 상태 반영 전이어도 함께 저장
        method: form!.id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload(), ...(autoLink || {}) }),
      })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      setForm(null)
      load()
    } catch (e: any) {
      setFormError(e?.message || String(e))
    } finally {
      setSaving(false)
    }
  }

  const remove = async (s: Server) => {
    if (!(await confirm({ message: L.confirmDelete(s.name) }))) return
    await fetch(`${API}?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' })
    load()
  }

  // 등록된 모든 BMC 의 연결 노드를 자동으로 맞춤
  const [autoAllBusy, setAutoAllBusy] = useState(false)
  const [autoAllMsg, setAutoAllMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const autoAll = async () => {
    setAutoAllBusy(true)
    setAutoAllMsg(null)
    try {
      const res = await fetch(`${API}?action=automatch`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
      const j = await res.json()
      if (!res.ok) throw new Error(j.error || `${L.err} (${res.status})`)
      const rs: any[] = j.results || []
      setAutoAllMsg(!j.nodes?.ssh
        ? { ok: false, text: L.autoNoSsh }
        : { ok: true, text: L.autoAllDone(rs.filter(r => r.changed).length, rs.filter(r => r.match).length, rs.length) })
      load()
    } catch (e: any) {
      setAutoAllMsg({ ok: false, text: e?.message || String(e) })
    } finally {
      setAutoAllBusy(false)
    }
  }

  const connName = (id?: string | null) => connections.find(c => c.id === id)?.name || ''

  return (
    <Box sx={{ p: 3, ...(!bmcOnly && { overflow: 'auto', height: '100%' }), display: 'flex', flexDirection: 'column', gap: 2 }}>
      {confirmDialog}
      <Box sx={{ display: 'flex', alignItems: 'flex-start', flexWrap: 'wrap', gap: 2 }}>
        <Box sx={{ flex: 1 }}>
          <Typography variant='h6'>{L.title}</Typography>
          <Typography variant='body2' color='text.secondary'>{L.intro}</Typography>
        </Box>
        <Tooltip title={L.autoAllTip}>
          <span>
            <Button variant='outlined' disabled={autoAllBusy || servers.length === 0} onClick={autoAll}
              startIcon={autoAllBusy ? <CircularProgress size={16} /> : <i className='ri-links-line' />}>{L.autoAll}</Button>
          </span>
        </Tooltip>
        <Button variant='contained' startIcon={<i className='ri-add-line' />} onClick={() => open()}>{L.add}</Button>
      </Box>

      <Alert severity='info' icon={<i className='ri-shield-user-line' />}>{L.readOnly}</Alert>

      {error && <Alert severity='error'>{error}</Alert>}
      {autoAllMsg && <Alert severity={autoAllMsg.ok ? 'success' : 'warning'} onClose={() => setAutoAllMsg(null)}>{autoAllMsg.text}</Alert>}

      {loading ? (
        <CircularProgress size={24} />
      ) : servers.length === 0 ? (
        <Box sx={{ textAlign: 'center', py: 6, opacity: 0.7 }}>
          <i className='ri-server-line' style={{ fontSize: 32, opacity: 0.5 }} />
          <Typography sx={{ mt: 1 }}>{L.empty}</Typography>
        </Box>
      ) : (
        <Table size='small'>
          <TableHead>
            <TableRow>
              <TableCell>{L.colName}</TableCell>
              <TableCell>{L.colHost}</TableCell>
              <TableCell>{L.colUser}</TableCell>
              <TableCell>{L.colNode}</TableCell>
              <TableCell>{L.colCert}</TableCell>
              <TableCell align='right' />
            </TableRow>
          </TableHead>
          <TableBody>
            {servers.map(s => (
              <TableRow key={s.id} hover>
                <TableCell sx={{ fontWeight: 600 }}>{s.name}</TableCell>
                <TableCell sx={{ fontFamily: 'monospace' }}>{s.host}</TableCell>
                <TableCell>{s.username}</TableCell>
                <TableCell>
                  {s.node ? `${connName(s.connId)} / ${s.node}` : <Typography variant='caption' color='text.secondary'>{L.adminOnly}</Typography>}
                  {connGone(s.connId) && (
                    <Tooltip title={L.connGoneTip}>
                      <Chip size='small' color='warning' variant='outlined' sx={{ ml: 1 }} icon={<i className='ri-error-warning-line' />} label={L.connGone} />
                    </Tooltip>
                  )}
                  {nodeMissing(s.connId, s.node) && (
                    <Tooltip title={L.nodeMissingTip(s.node!)}>
                      <Chip size='small' color='warning' variant='outlined' sx={{ ml: 1 }} icon={<i className='ri-error-warning-line' />} label={L.nodeMissing} />
                    </Tooltip>
                  )}
                </TableCell>
                <TableCell>{s.insecureTLS && !national ? <Chip size='small' label={L.certOff} variant='outlined' /> : <Chip size='small' color='success' label={L.certOn} variant='outlined' />}</TableCell>
                <TableCell align='right' sx={{ whiteSpace: 'nowrap' }}>
                  <Tooltip title={L.editTip}><IconButton size='small' onClick={() => open(s)}><i className='ri-edit-line' /></IconButton></Tooltip>
                  <Tooltip title={L.deleteTip}><IconButton size='small' color='error' onClick={() => remove(s)}><i className='ri-delete-bin-line' /></IconButton></Tooltip>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {!bmcOnly && <>
        <BmcMonitorCard refreshKey={rev} />
        <MoaviUpsCard />
        <MoaviDiskCard />
      </>}

      <Dialog scroll='body' open={!!form} onClose={() => setForm(null)} maxWidth='sm' fullWidth>
        <DialogTitle>{form?.id ? L.edit : L.add}</DialogTitle>
        {form && (
          <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
            <Grid container spacing={1.5}>
              <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.name} placeholder={L.namePh} value={form.name} onChange={e => set('name', e.target.value)} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.host} placeholder={L.hostPh} value={form.host} onChange={e => set('host', e.target.value)} helperText={L.hostHelp} /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}><TextField fullWidth size='small' label={L.user} value={form.username} onChange={e => set('username', e.target.value)} autoComplete='off' /></Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField fullWidth size='small' type='password' label={L.password} value={form.password} onChange={e => set('password', e.target.value)}
                  autoComplete='new-password' helperText={form.id ? L.keepPw : ' '} />
              </Grid>
              <Grid size={{ xs: 12 }}>
                {/* 연결 노드: 모든 클러스터의 실제 노드를 '클러스터 / 노드' 로 한 번에 고름 (손으로 쓰지 않음 — 이름이 틀리면 알림에서 노드 화면이 열리지 않음) */}
                <TextField select fullWidth size='small' label={L.conn} value={form.connId && form.node ? `${form.connId}|${form.node}` : ''}
                  onChange={e => { const [c, ...n] = String(e.target.value).split('|'); set('connId', c || ''); set('node', n.join('|')); setAutoLink(null) }}
                  error={nodeMissing(form.connId, form.node)}
                  helperText={nodeMissing(form.connId, form.node) ? L.nodeInvalid(form.node) : L.nodeHelp}
                  slotProps={{ inputLabel: { shrink: true }, select: { displayEmpty: true, MenuProps: { slotProps: { paper: { sx: { maxHeight: 420 } } } } } }}>
                  <MenuItem value=''>{L.noConn}</MenuItem>
                  {nodeMissing(form.connId, form.node) && (
                    <MenuItem value={`${form.connId}|${form.node}`} disabled>{connName(form.connId)} / {form.node} ({L.nodeMissing})</MenuItem>
                  )}
                  {connections.flatMap(c => {
                    const list = nodesByConn[c.id]
                    return [
                      <ListSubheader key={`h-${c.id}`}>{c.name}</ListSubheader>,
                      ...(list === undefined || list === null
                        ? [<MenuItem key={`l-${c.id}`} disabled>{L.nodeLoading}</MenuItem>]
                        : list.length
                          ? list.map(n => <MenuItem key={`${c.id}|${n}`} value={`${c.id}|${n}`} sx={{ pl: 4 }}>{c.name} / {n}</MenuItem>)
                          : [<MenuItem key={`e-${c.id}`} disabled>{L.nodeNone}</MenuItem>]),
                    ]
                  })}
                </TextField>
              </Grid>
            </Grid>
            {!national && <FormControlLabel
              control={<Switch checked={form.insecureTLS} onChange={e => set('insecureTLS', e.target.checked)} />}
              label={<Box><Typography variant='body2'>{L.insecure}</Typography><Typography variant='caption' color='text.secondary'>{L.insecureHelp}</Typography></Box>}
            />}
            {tlsPrompt && <TlsTrustPrompt tls={tlsPrompt} busy={testing} onTrust={() => test(tlsPrompt.fingerprint)} onCancel={() => setTlsPrompt(null)} />}
            {testResult && <Alert severity={testResult.ok ? 'success' : 'error'}>{testResult.text}</Alert>}
            {autoMsg && <Alert severity={autoMsg.ok ? 'success' : 'info'} icon={<i className={autoMsg.ok ? 'ri-links-line' : 'ri-information-line'} />}>{autoMsg.text}</Alert>}
            {formError && <Alert severity='error'>{formError}</Alert>}
            {diag && (diag.ok ? (
              <Box>
                <Typography variant='subtitle2' fontWeight={700}>{L.diagTitle} — {diag.vendor} {diag.model}</Typography>
                <Typography variant='caption' color='text.secondary' component='div' sx={{ mb: 0.5 }}>
                  {L.diagResult(diag.result)}
                </Typography>
                <Table size='small'>
                  <TableBody>
                    {diag.rows.map((r: any, i: number) => (
                      <TableRow key={i}>
                        <TableCell sx={{ width: 24, px: 0.5 }}>
                          <i className={r.used ? 'ri-checkbox-circle-fill' : r.path ? 'ri-checkbox-blank-circle-line' : 'ri-close-circle-line'}
                            style={{ color: r.used ? 'var(--mui-palette-success-main)' : r.path ? 'var(--mui-palette-text-disabled)' : 'var(--mui-palette-error-main)' }} />
                        </TableCell>
                        <TableCell sx={{ fontSize: 12 }}>{r.label}</TableCell>
                        <TableCell sx={{ fontSize: 12, fontFamily: 'monospace', wordBreak: 'break-all' }}>
                          {r.path || L.diagNone}{r.count != null ? ` (${r.count})` : ''}{r.detail ? ` · ${r.detail}` : ''}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Typography variant='caption' color='text.secondary'>{L.diagLegend}</Typography>
              </Box>
            ) : <Alert severity='error'>{diag.error || L.testFail}</Alert>)}
          </DialogContent>
        )}
        <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
          <Button onClick={() => { test() }} disabled={testing || saving} startIcon={testing ? <CircularProgress size={16} /> : <i className='ri-plug-line' />}>{L.test}</Button>
          <Button onClick={diagnose} disabled={diagBusy || testing || saving} startIcon={diagBusy ? <CircularProgress size={16} /> : <i className='ri-stethoscope-line' />}>{L.diagnose}</Button>
          <Box sx={{ flex: 1 }} />
          <Button onClick={() => setForm(null)}>{L.cancel}</Button>
          <Button variant='contained' color={needForce ? 'warning' : 'primary'} onClick={save} disabled={saving || testing}
            startIcon={saving || testing ? <CircularProgress size={16} color='inherit' /> : <i className='ri-save-line' />}>{needForce ? L.saveAnyway : L.save}</Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
