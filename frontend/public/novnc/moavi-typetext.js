/* MOAVI 콘솔 텍스트 입력 — 글자를 키 입력으로 바꿔 VNC 로 하나씩 보냄 (로그인 화면·텍스트 콘솔처럼 클립보드 붙여넣기가 안 되는 곳용)
 *  · 미국 자판(US) 기준: 대문자·윗글쇠 기호는 Shift 를 누른 채로 보냄
 *  · 보낼 수 없는 글자(한글 등 자판에 없는 글자)는 건너뛰고 개수를 알려 줌
 *  · 브라우저에서는 window.MoaviTypeText, 시험에서는 require 로 씀
 * moavi/scripts/rebrand-moavi.py 가 frontend/public/novnc/ 로 복사합니다. 수정은 moavi/overlay 에서. */
(function (root) {
  'use strict'

  var XK_SHIFT_L = 0xffe1
  var XK_RETURN = 0xff0d
  var XK_TAB = 0xff09

  // US 자판: 윗글쇠 기호 → 같은 키의 아랫글쇠 글자
  var SHIFTED = { '~': '`', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5', '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': '-', '+': '=', '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/' }
  // 아랫글쇠 글자 → KeyboardEvent.code (QEMU 확장 키 이벤트를 쓰는 서버용, 나머지는 keysym 으로 충분)
  var CODE = { '`': 'Backquote', '-': 'Minus', '=': 'Equal', '[': 'BracketLeft', ']': 'BracketRight', '\\': 'Backslash', ';': 'Semicolon', "'": 'Quote', ',': 'Comma', '.': 'Period', '/': 'Slash', ' ': 'Space' }

  /** 한 글자 → { keysym, code, shift } (보낼 수 없으면 null) */
  function keyFor(ch) {
    if (ch === '\n') return { keysym: XK_RETURN, code: 'Enter', shift: false }
    if (ch === '\t') return { keysym: XK_TAB, code: 'Tab', shift: false }
    var c = ch.charCodeAt(0)
    if (ch.length !== 1 || c < 0x20 || c > 0x7e) return null
    if (ch >= 'a' && ch <= 'z') return { keysym: c, code: 'Key' + ch.toUpperCase(), shift: false }
    if (ch >= 'A' && ch <= 'Z') return { keysym: c, code: 'Key' + ch, shift: true }
    if (ch >= '0' && ch <= '9') return { keysym: c, code: 'Digit' + ch, shift: false }
    if (SHIFTED[ch]) {
      var base = SHIFTED[ch]
      return { keysym: c, code: base >= '0' && base <= '9' ? 'Digit' + base : CODE[base], shift: true }
    }
    if (CODE[ch]) return { keysym: c, code: CODE[ch], shift: false }
    return null
  }

  /** 텍스트 → 글자마다 키 누름·뗌 묶음 (\r\n 과 \r 은 Enter 하나로) */
  function plan(text) {
    var groups = []
    var skipped = 0
    var s = String(text || '').replace(/\r\n?/g, '\n')
    for (var i = 0; i < s.length; i++) {
      var k = keyFor(s[i])
      if (!k) { skipped++; continue }
      var g = []
      if (k.shift) g.push({ keysym: XK_SHIFT_L, code: 'ShiftLeft', down: true })
      g.push({ keysym: k.keysym, code: k.code, down: true })
      g.push({ keysym: k.keysym, code: k.code, down: false })
      if (k.shift) g.push({ keysym: XK_SHIFT_L, code: 'ShiftLeft', down: false })
      groups.push(g)
    }
    return { groups: groups, skipped: skipped }
  }

  /**
   * rfb.sendKey 로 차례대로 보냄 — 게스트가 놓치지 않게 글자 사이를 조금 띄움.
   * 돌려주는 객체의 cancel() 로 중간에 멈춤, done 은 끝나면 보낸 글자 수로 풀림.
   */
  function type(rfb, text, opts) {
    opts = opts || {}
    var delay = typeof opts.delayMs === 'number' ? opts.delayMs : 8
    var p = plan(text)
    var cancelled = false
    var sent = 0
    var done = new Promise(function (resolve) {
      function step() {
        if (cancelled || sent >= p.groups.length) { resolve(sent); return }
        var g = p.groups[sent]
        for (var j = 0; j < g.length; j++) rfb.sendKey(g[j].keysym, g[j].code, g[j].down)
        sent++
        if (opts.onProgress) opts.onProgress(sent, p.groups.length)
        setTimeout(step, delay)
      }
      step()
    })
    return { done: done, total: p.groups.length, skipped: p.skipped, cancel: function () { cancelled = true } }
  }

  var api = { keyFor: keyFor, plan: plan, type: type, MAX_CHARS: 4000 }
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.MoaviTypeText = api
})(typeof window !== 'undefined' ? window : this)
