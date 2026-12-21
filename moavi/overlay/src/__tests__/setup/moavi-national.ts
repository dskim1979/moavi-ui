// MOAVI: 시험의 기본은 국가용 모드 꺼짐 (DB 없이 도는 시험은 상태를 읽을 수 없어 '켜짐'으로 막히므로)
// 켜짐 시험은 lib/moavi/national/mode.test.ts 처럼 (globalThis as any).__moaviNational 을 바꿔서 함
// moavi/scripts/rebrand-moavi.py 가 frontend/src/__tests__/setup/ 로 복사합니다.
import tls from 'node:tls'

;(globalThis as any).__moaviNational = {
  known: false, nextReadAt: Number.POSITIVE_INFINITY, reading: null, originalCiphers: tls.DEFAULT_CIPHERS, sockets: new Set(),
}
