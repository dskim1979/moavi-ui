'use client'

// MOAVI AI 운영 도우미 — 오른쪽 패널 (원본 AIChatDrawer 대체, 오른쪽 아래 떠 있는 버튼으로 열림)
//  - 화면을 가리는 모달이 아니라 옆 패널: 열어 둔 채 화면을 계속 조작 가능
//  - 보고 있는 화면(경로·제목)을 함께 보내 "이거 왜 느려?" 같은 질문에 답함
//  - 답변마다 AI 가 조회한 데이터(도구 호출) 표시, 보고서 요청 시 [보고서 열기]
//  - 대화는 이 브라우저 탭(sessionStorage)에만 보관
//  - 상단 바(NavbarContent) 안에서 쓰이지만 body 로 포털: 라이트 모드 + 반쯤 어두운 메뉴면 상단 바가 data-dark 범위라
//    persistent Drawer(포털 없음)가 다크 글자색(흰색)을 물려받아 흰 패널에서 글자가 안 보이던 문제
//  - 글자는 반투명(opacity) 대신 테마 보조 글자색(text.secondary) — 다크·라이트 모두 선명하게
// API: /api/v1/moavi/ai/chat  (설정 > 인공지능 탭의 연결을 사용)
// moavi/scripts/rebrand-moavi.py 가 frontend/src/components/layout/shared/ 로 복사합니다. 수정은 moavi/overlay 에서.

import { useCallback, useEffect, useRef, useState } from 'react'

import { usePathname, useRouter } from 'next/navigation'
import { useLocale } from 'next-intl'
import DOMPurify from 'dompurify'

import {
  Alert, Avatar, Box, Button, Chip, CircularProgress, Collapse, Drawer, IconButton, InputBase, Paper, Portal, Tooltip, Typography,
} from '@mui/material'
import { useTheme } from '@mui/material/styles'

import { copyToClipboard } from '@/lib/clipboard'

const STORE_KEY = 'moavi-ai-chat'

const TEXT = {
  ko: {
    title: 'AI 운영 도우미', thinking: '데이터를 조회하며 답변을 만드는 중…', placeholder: '질문을 입력하세요 (Enter 전송 · Shift+Enter 줄바꿈)',
    notEnabled: 'AI 어시스턴트가 꺼져 있습니다. 관리자가 설정 → 인공지능에서 AI 서버를 연결하면 사용할 수 있습니다.',
    welcome: '가상화 인프라에 대해 물어보세요.', welcomeSub: '필요한 데이터를 직접 조회해 근거와 함께 답합니다. 조회만 하며 서버를 제어하지 않습니다.',
    viewing: '보고 있는 화면', steps: n => `조회한 데이터 ${n}건`, count: n => `${n}건`, err: '오류', openReport: '보고서 열기', copy: '복사', copied: '복사됨',
    clear: '대화 지우기', close: '닫기', widen: '넓게', narrow: '좁게', fallback: '이 모델은 도구 호출을 지원하지 않아 요약 데이터로 답했습니다',
    readOnly: '조회 전용 · 대화는 감사 로그에 기록됩니다',
    suggestions: [
      { icon: 'ri-heart-pulse-line', q: '지금 인프라에 이상 있는 곳 있어?' },
      { icon: 'ri-archive-line', q: '어젯밤 백업 실패한 거 있어?' },
      { icon: 'ri-hard-drive-3-line', q: '사용률 80% 넘는 스토리지 알려줘' },
      { icon: 'ri-cpu-line', q: 'CPU 많이 쓰는 VM 상위 5개' },
      { icon: 'ri-stop-circle-line', q: '정지된 지 오래된 가상서버 목록' },
      { icon: 'ri-server-line', q: '하드웨어 이상 있는 서버 있어?' },
      { icon: 'ri-file-chart-line', q: '지난달 운영 현황 보고서 만들어줘' },
    ],
  },
  en: {
    title: 'AI Operations Assistant', thinking: 'Querying data and composing an answer…', placeholder: 'Ask a question (Enter to send · Shift+Enter for newline)',
    notEnabled: 'The AI assistant is off. An administrator can connect an AI server in Settings → Artificial Intelligence.',
    welcome: 'Ask about your virtualization infrastructure.', welcomeSub: 'Answers are based on data it queries directly. Read-only — it never controls servers.',
    viewing: 'Viewing', steps: n => `${n} data lookups`, count: n => `${n} items`, err: 'Error', openReport: 'Open report', copy: 'Copy', copied: 'Copied',
    clear: 'Clear conversation', close: 'Close', widen: 'Wider', narrow: 'Narrower', fallback: 'This model does not support tool calling; answered from summary data',
    readOnly: 'Read-only · conversations are audit-logged',
    suggestions: [
      { icon: 'ri-heart-pulse-line', q: 'Is anything wrong in the infrastructure right now?' },
      { icon: 'ri-archive-line', q: 'Did any backups fail last night?' },
      { icon: 'ri-hard-drive-3-line', q: 'Which storages are over 80% used?' },
      { icon: 'ri-cpu-line', q: 'Top 5 VMs by CPU' },
      { icon: 'ri-server-line', q: 'Any servers with hardware problems?' },
    ],
  },
}

// 굵게·목록·줄바꿈 정도의 간단한 서식 (HTML 은 DOMPurify 로 정리)
function formatText(text) {
  return String(text || '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/^#{1,4}\s+(.+)$/gm, '<strong>$1</strong>')
    .replace(/^[*-] /gm, '• ')
}

function StepList({ steps, L }) {
  const [open, setOpen] = useState(false)
  if (!steps?.length) return null
  return (
    <Box sx={{ mt: 1 }}>
      <Chip
        size='small' variant='outlined' onClick={() => setOpen(o => !o)}
        icon={<i className={open ? 'ri-arrow-down-s-line' : 'ri-arrow-right-s-line'} style={{ fontSize: 14 }} />}
        label={L.steps(steps.length)} sx={{ height: 22, fontSize: '0.7rem' }}
      />
      <Collapse in={open}>
        <Box sx={{ mt: 0.75, pl: 1, borderLeft: '2px solid', borderColor: 'divider' }}>
          {steps.map((s, i) => (
            <Typography key={i} sx={{ fontSize: '0.72rem', color: 'text.secondary', display: 'flex', gap: 0.75, alignItems: 'center' }}>
              <i className={s.ok ? 'ri-checkbox-circle-line' : 'ri-error-warning-line'} style={{ color: s.ok ? '#22c55e' : '#ef4444' }} />
              <span>{s.label}</span>
              {typeof s.count === 'number' && <span>· {L.count(s.count)}</span>}
              <span>· {(s.ms / 1000).toFixed(1)}s</span>
              {s.error && <span style={{ color: '#ef4444' }}>· {s.error}</span>}
            </Typography>
          ))}
        </Box>
      </Collapse>
    </Box>
  )
}

function Bubble({ msg, L, onAction }) {
  const isUser = msg.role === 'user'
  const [copied, setCopied] = useState(false)
  return (
    <Box sx={{ display: 'flex', justifyContent: isUser ? 'flex-end' : 'flex-start', mb: 1.75 }}>
      {!isUser && (
        <Avatar sx={{ width: 28, height: 28, mr: 1, mt: 0.25, bgcolor: 'primary.main', color: 'primary.contrastText', fontSize: 14, flexShrink: 0 }}>
          <i className='ri-sparkling-2-fill' />
        </Avatar>
      )}
      <Box sx={{ maxWidth: isUser ? '85%' : 'calc(100% - 36px)', minWidth: 0 }}>
        <Paper elevation={0} sx={{
          p: 1.25, px: 1.75, borderRadius: 2,
          bgcolor: isUser ? 'primary.main' : 'background.paper', // 답변: 본문 배경(background.default) 위 카드
          border: isUser ? 0 : 1, borderColor: 'divider',
          color: isUser ? 'primary.contrastText' : 'text.primary',
        }}>
          <Typography component='div' variant='body2'
            sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', lineHeight: 1.65, '& code': { bgcolor: 'rgba(127,127,127,0.18)', px: 0.5, borderRadius: 0.5, fontSize: '0.85em' } }}
            dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(formatText(msg.content)) }}
          />
        </Paper>
        {!isUser && (
          <>
            {msg.actions?.map((a, i) => (
              <Button key={i} size='small' variant='contained' sx={{ mt: 1, mr: 1 }} startIcon={<i className='ri-file-chart-line' />} onClick={() => onAction(a.url)}>
                {L.openReport} — {a.title}
              </Button>
            ))}
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1 }}>
              <Box sx={{ flex: 1 }}><StepList steps={msg.steps} L={L} /></Box>
              <Tooltip title={copied ? L.copied : L.copy}>
                <IconButton size='small' sx={{ mt: 0.5, color: 'text.secondary' }} onClick={async () => { await copyToClipboard(msg.content); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
                  <i className={copied ? 'ri-check-line' : 'ri-file-copy-line'} style={{ fontSize: 14 }} />
                </IconButton>
              </Tooltip>
            </Box>
            {msg.toolMode === false && <Typography sx={{ fontSize: '0.72rem', color: 'text.secondary', mt: 0.5 }}>{L.fallback}</Typography>}
          </>
        )}
      </Box>
    </Box>
  )
}

export default function AIChatDrawer({ open, onClose }) {
  const theme = useTheme()
  const locale = useLocale()
  const L = TEXT[String(locale).startsWith('ko') ? 'ko' : 'en']
  const pathname = usePathname()
  const router = useRouter()

  const [messages, setMessages] = useState([])
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [status, setStatus] = useState(null)
  const [error, setError] = useState(null)
  const [wide, setWide] = useState(false)
  const endRef = useRef(null)

  // 대화 복원·저장 (이 탭에서만)
  useEffect(() => {
    try { const s = JSON.parse(sessionStorage.getItem(STORE_KEY) || '[]'); if (Array.isArray(s)) setMessages(s) } catch {}
  }, [])
  useEffect(() => {
    try { sessionStorage.setItem(STORE_KEY, JSON.stringify(messages.slice(-40))) } catch {}
  }, [messages])

  useEffect(() => {
    if (!open) return
    fetch('/api/v1/moavi/ai/chat').then(r => r.json()).then(j => setStatus(j?.data || { enabled: false })).catch(() => setStatus({ enabled: false }))
  }, [open])

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, loading])

  useEffect(() => {
    if (!open) return
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onClose])

  const pageTitle = () => {
    if (typeof document === 'undefined') return ''
    return (document.querySelector('[data-page-title]')?.textContent || document.title || '').replace(/\s*[|·-]\s*MOAVI\s*$/i, '').trim()
  }

  const send = useCallback(async text => {
    const q = String(text || '').trim()
    if (!q || loading) return
    const history = [...messages, { role: 'user', content: q }]
    setMessages(history)
    setInput('')
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/v1/moavi/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: history.map(m => ({ role: m.role, content: m.content })),
          locale,
          page: { path: pathname, title: pageTitle() },
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j?.error || `${L.err} (${res.status})`)
      setMessages(prev => [...prev, { role: 'assistant', content: j.answer, steps: j.steps, actions: j.actions, toolMode: j.toolMode }])
    } catch (e) {
      setError(e?.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [messages, loading, locale, pathname])

  const enabled = status?.enabled

  return (
    <Portal>
      <Drawer
        anchor='right'
        variant='persistent'
        open={open}
        PaperProps={{
          sx: {
            width: { xs: '100%', sm: wide ? 680 : 440 }, maxWidth: '100%', display: 'flex', flexDirection: 'column',
            bgcolor: 'background.paper', color: 'text.primary',
            zIndex: theme.zIndex.drawer + 2, boxShadow: '-8px 0 24px rgba(0,0,0,0.18)', borderLeft: '1px solid', borderColor: 'divider',
            transition: 'width .2s',
            // 위 공지 배너·아래 작업 표시줄(TasksFooter)을 피해 그 사이만 차지 — 입력창이 가려지지 않게
            // (앱이 --top-banner-height·--taskbar-height 를 갱신, 작업 표시줄 크기를 끌어 바꿔도 따라감)
            top: 'var(--top-banner-height, 0px)',
            height: 'calc(100% - var(--top-banner-height, 0px) - var(--taskbar-height, 0px))',
          },
        }}
      >
        {/* 머리 */}
        <Box sx={{ px: 2, py: 1.5, display: 'flex', alignItems: 'center', gap: 1.25, borderBottom: 1, borderColor: 'divider', flexShrink: 0 }}>
          <Avatar sx={{ bgcolor: 'primary.main', color: 'primary.contrastText', width: 34, height: 34 }}>
            <i className='ri-sparkling-2-fill' style={{ fontSize: 18 }} />
          </Avatar>
          <Box sx={{ flex: 1, minWidth: 0 }}>
            <Typography variant='subtitle1' sx={{ fontWeight: 700, lineHeight: 1.2 }}>{L.title}</Typography>
            <Typography noWrap variant='caption' sx={{ display: 'block', color: 'text.secondary' }}>{status?.model || ''}</Typography>
          </Box>
          <Tooltip title={wide ? L.narrow : L.widen}>
            <IconButton size='small' onClick={() => setWide(w => !w)} sx={{ display: { xs: 'none', sm: 'inline-flex' } }}>
              <i className={wide ? 'ri-contract-right-line' : 'ri-expand-left-line'} style={{ fontSize: 18 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title={L.clear}>
            <span><IconButton size='small' disabled={loading || !messages.length} onClick={() => { setMessages([]); setError(null) }}><i className='ri-delete-bin-line' style={{ fontSize: 18 }} /></IconButton></span>
          </Tooltip>
          <Tooltip title={L.close}>
            <IconButton size='small' onClick={onClose}><i className='ri-close-line' style={{ fontSize: 20 }} /></IconButton>
          </Tooltip>
        </Box>

        {/* 본문 */}
        <Box sx={{ flex: 1, overflowY: 'auto', p: 2, bgcolor: 'background.default' }}>
          {status && !enabled && <Alert severity='warning' sx={{ mb: 2 }}>{L.notEnabled}</Alert>}

          {enabled && messages.length === 0 && (
            <Box sx={{ textAlign: 'center', pt: 3 }}>
              <Avatar sx={{ width: 56, height: 56, mx: 'auto', mb: 1.5, bgcolor: 'primary.main', color: 'primary.contrastText' }}>
                <i className='ri-sparkling-2-fill' style={{ fontSize: 28 }} />
              </Avatar>
              <Typography sx={{ fontWeight: 700, color: 'text.primary' }}>{L.welcome}</Typography>
              <Typography variant='body2' sx={{ color: 'text.secondary', mt: 0.5, mb: 2.5 }}>{L.welcomeSub}</Typography>
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, alignItems: 'stretch', textAlign: 'left' }}>
                {L.suggestions.map(s => (
                  <Button key={s.q} variant='outlined' size='small' color='inherit' onClick={() => send(s.q)} disabled={loading}
                    startIcon={<i className={s.icon} />} sx={{ justifyContent: 'flex-start', textTransform: 'none', borderColor: 'divider', color: 'text.primary', fontWeight: 500, bgcolor: 'background.paper', '&:hover': { borderColor: 'primary.main', bgcolor: 'action.hover' } }}>
                    {s.q}
                  </Button>
                ))}
              </Box>
            </Box>
          )}

          {messages.map((m, i) => <Bubble key={i} msg={m} L={L} onAction={url => router.push(url)} />)}

          {loading && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary', mb: 2 }}>
              <CircularProgress size={16} />
              <Typography variant='body2'>{L.thinking}</Typography>
            </Box>
          )}
          {error && <Alert severity='error' sx={{ mb: 2 }} onClose={() => setError(null)}>{error}</Alert>}
          <div ref={endRef} />
        </Box>

        {/* 입력 */}
        <Box sx={{ p: 1.5, borderTop: 1, borderColor: 'divider', flexShrink: 0 }}>
          {pathname && pathname !== '/' && (
            <Chip size='small' variant='outlined' icon={<i className='ri-map-pin-line' style={{ fontSize: 13 }} />}
              label={`${L.viewing}: ${pageTitle() || pathname}`} sx={{ mb: 1, maxWidth: '100%', height: 22, fontSize: '0.72rem', color: 'text.secondary' }} />
          )}
          <Paper elevation={0} sx={{ display: 'flex', alignItems: 'flex-end', p: 0.75, pl: 1.75, border: 1, borderColor: loading ? 'primary.main' : 'divider', borderRadius: 2.5, bgcolor: theme.palette.action.hover }}>
            <InputBase
              fullWidth multiline maxRows={5} value={input} disabled={!enabled || loading}
              placeholder={enabled ? L.placeholder : L.notEnabled}
              onChange={e => setInput(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(input) } }}
              sx={{ fontSize: 14, py: 0.5, color: 'text.primary', '& textarea::placeholder': { color: 'text.secondary', opacity: 1 } }}
            />
            <IconButton color='primary' disabled={!input.trim() || loading || !enabled} onClick={() => send(input)}>
              {loading ? <CircularProgress size={20} /> : <i className='ri-send-plane-2-fill' />}
            </IconButton>
          </Paper>
          <Typography variant='caption' sx={{ display: 'block', mt: 0.75, color: 'text.secondary', textAlign: 'center' }}>{L.readOnly}</Typography>
        </Box>
      </Drawer>
    </Portal>
  )
}
