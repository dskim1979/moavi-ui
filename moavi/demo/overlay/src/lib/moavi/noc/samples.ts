// MOAVI 관제 화면의 예시 장면 (데모 전용) — 본사·지사 / 해외 센터 / 전산실 한 곳. 아래 단추 줄에서 고름
// moavi/demo/apply-demo.py 가 제품의 빈 파일(moavi/overlay/src/lib/moavi/noc/samples.ts)을 이 파일로 바꿉니다.

import type { NocAlert, NocHost, NocSample, NocSite, NocTone } from './model'

const MIN = 60_000
const toneOf = (cpu: number, mem: number): NocTone => (cpu >= 80 || mem >= 80 ? 'warn' : 'ok')
const spread = (v: number, i: number) => Math.max(3, Math.min(97, v + [0, -6, 4, -3, 7, -8][i % 6]))

function site(id: string, name: string, at: [number, number] | null, hosts: number, vms: number, cpu: number, mem: number, more: Partial<NocSite> = {}): NocSite {
  const off = more.tone === 'off'
  const list: NocHost[] = Array.from({ length: hosts }, (_, i) => {
    const c = spread(cpu, i), m = hosts === 1 ? mem : Math.min(spread(mem, i), mem < 80 ? 79 : 97)

    return { name: `${id}-${String(i + 1).padStart(2, '0')}`, cpu: off ? null : c, mem: off ? null : m, tone: off ? 'off' : toneOf(c, m) }
  })

  return {
    id, name, kind: 'pve', lat: at?.[0] ?? null, lng: at?.[1] ?? null, place: '', tone: toneOf(cpu, mem), hosts: list,
    vms, running: off ? 0 : Math.round(vms * 0.82), cpu: off ? null : cpu, mem: off ? null : mem, main: false, ...more,
  }
}

const alert = (id: string, siteId: string, severity: NocAlert['severity'], state: NocAlert['state'], minAgo: number, who: string, what: string, now: number): NocAlert =>
  ({ id, siteId, severity, state, who, what, since: now - minAgo * MIN, last: now - (state === 'done' ? Math.max(0, minAgo - 20) : 0) * MIN, canAck: state === 'open' })

export function nocSamples(ko = true): NocSample[] {
  const now = Date.now()
  const L = (k: string, e: string) => (ko ? k : e)
  const branch = (n: string, e: string) => L(`${n}지사`, `${e} branch`)

  const branches = [
    site('hq', L('본사', 'Head office'), [37.56, 126.98], 6, 180, 46, 61, { main: true }),
    site('suw', branch('수원', 'Suwon'), [37.26, 127.03], 2, 24, 30, 44), site('inc', branch('인천', 'Incheon'), [37.45, 126.55], 2, 21, 35, 52),
    site('chn', branch('춘천', 'Chuncheon'), [37.88, 127.73], 1, 8, 12, 30), site('gan', branch('강릉', 'Gangneung'), [37.75, 128.9], 1, 6, 10, 25),
    site('chj', branch('청주', 'Cheongju'), [36.64, 127.49], 1, 9, 22, 38), site('dae', branch('대전', 'Daejeon'), [36.35, 127.38], 2, 31, 41, 55),
    site('jeo', branch('전주', 'Jeonju'), [35.82, 127.15], 1, 11, 71, 86), site('gwa', branch('광주', 'Gwangju'), [35.16, 126.85], 2, 26, 33, 47),
    site('mok', branch('목포', 'Mokpo'), [34.81, 126.39], 1, 5, 0, 0, { tone: 'off' }), site('dag', branch('대구', 'Daegu'), [35.87, 128.6], 2, 28, 38, 51),
    site('poh', branch('포항', 'Pohang'), [36.02, 129.34], 1, 7, 15, 28), site('uls', branch('울산', 'Ulsan'), [35.54, 129.31], 1, 10, 24, 41),
    site('bus', branch('부산', 'Busan'), [35.18, 129.07], 2, 35, 44, 58), site('jej', branch('제주', 'Jeju'), [33.5, 126.53], 1, 10, 18, 33),
  ]
  const abroad = [
    site('sel', L('서울 본사', 'Seoul HQ'), [37.56, 126.98], 6, 180, 46, 61, { main: true, place: L('한국', 'Korea') }),
    site('han', L('하노이', 'Hanoi'), [21.03, 105.85], 2, 24, 40, 55, { place: L('베트남', 'Vietnam') }),
    site('sgp', L('싱가포르', 'Singapore'), [1.35, 103.82], 3, 41, 38, 52, { place: L('싱가포르', 'Singapore') }),
    site('fra', L('프랑크푸르트', 'Frankfurt'), [50.1, 8.7], 3, 40, 33, 44, { place: L('독일', 'Germany') }),
    site('dal', L('댈러스', 'Dallas'), [32.8, -96.8], 3, 50, 52, 60, { place: L('미국', 'United States') }),
    site('syd', L('시드니', 'Sydney'), [-33.9, 151.2], 2, 12, 20, 30, { place: L('호주', 'Australia') }),
  ]
  const room = [
    site('prod', L('운영', 'Production'), null, 5, 92, 48, 60), site('esx', L('업무', 'Office systems'), null, 3, 54, 55, 68, { kind: 'vmware' }),
    site('dev', L('개발', 'Development'), null, 3, 38, 36, 58, { tone: 'warn' }), site('hv', L('영상', 'Video'), null, 3, 16, 41, 45, { kind: 'hyperv' }),
  ]
  room[2].hosts[1] = { name: 'dev-02', cpu: 41, mem: 86, tone: 'warn' }

  return [
    {
      key: 'branches', label: { ko: '예시: 본사와 지사', en: 'Sample: branches' }, sites: branches, links: [],
      alerts: [
        alert('s1', 'mok', 'critical', 'open', 3, 'mok-01', L('연결 끊김 · 서버 1대 응답 없음 · VM 5대 확인 불가', 'Disconnected · 1 server not responding · 5 VMs unknown'), now),
        alert('s2', 'jeo', 'warning', 'open', 24, 'jeo-01', L('메모리 86% (기준 80%)', 'Memory 86% (limit 80%)'), now),
        alert('s3', 'dae', 'warning', 'acked', 95, 'dae-02', L('디스크 sdb 남은 수명 12%', 'Disk sdb has 12% life left'), now),
        alert('s4', 'bus', 'warning', 'done', 480, 'bus-01', L('백업 저장소 사용량 81%', 'Backup storage 81% used'), now),
        alert('s5', 'gwa', 'critical', 'done', 905, 'gwa-02', L('서버 응답 없음 (4분)', 'Server not responding (4 min)'), now),
        alert('s6', 'inc', 'warning', 'done', 960, 'inc-01', L('CPU 91% (기준 80%)', 'CPU 91% (limit 80%)'), now),
      ],
    },
    {
      key: 'abroad', label: { ko: '예시: 해외 센터', en: 'Sample: overseas' }, sites: abroad,
      links: [{ from: 'sel', to: 'sgp', kind: 'dr', jobs: 4, state: 'ok' }],
      alerts: [
        alert('a1', 'dal', 'warning', 'done', 900, 'dal-02', L('메모리 83% (기준 80%)', 'Memory 83% (limit 80%)'), now),
        alert('a2', 'han', 'warning', 'done', 1260, 'han-01', L('백업 지연 25분', 'Backup 25 min late'), now),
      ],
    },
    {
      key: 'room', label: { ko: '예시: 전산실 한 곳', en: 'Sample: one server room' }, sites: room, links: [],
      alerts: [
        alert('r1', 'dev', 'warning', 'open', 24, 'dev-02', L('메모리 86% (기준 80%)', 'Memory 86% (limit 80%)'), now),
        alert('r2', 'esx', 'warning', 'done', 800, 'esx-01', L('데이터스토어 남은 공간 14%', 'Datastore 14% free'), now),
      ],
    },
  ]
}
