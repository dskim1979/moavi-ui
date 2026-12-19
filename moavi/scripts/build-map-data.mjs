// MOAVI 지도 자료 만들기 (지도를 바꿀 때만 한 번 실행, 결과는 저장소에 넣음)
//  원자료: npm world-atlas 2.0.2 (ISC) 의 countries-50m.json · countries-10m.json — Natural Earth(공개 자료, 저작권 제한 없음)
//  실행: cd frontend && node ../moavi/scripts/build-map-data.mjs <원자료 폴더>
//  결과: moavi/overlay/src/lib/moavi/map/land/{world,east}.json — 메르카토르로 미리 펼친 나라별 SVG path
//   가운데 경도 150°(한국이 가운데 가까이, 대서양에서 자름). 좌표 단위 = 라디안 × s
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const { geoMercator, geoPath } = await import(pathToFileURL(createRequire(join(process.cwd(), 'x.js')).resolve('d3-geo')))
const src = process.argv[2]
const out = join(import.meta.dirname, '../overlay/src/lib/moavi/map/land')
const LON0 = 150
const ANTARCTICA = '010'
const EAST = { 410: 'kr', 408: 'kp', 392: 'jp' }

function features(file) {
  const t = JSON.parse(readFileSync(join(src, file), 'utf8'))
  const { scale, translate } = t.transform
  const arcs = t.arcs.map(a => {
    let x = 0, y = 0
    return a.map(([dx, dy]) => [(x += dx) * scale[0] + translate[0], (y += dy) * scale[1] + translate[1]])
  })
  const ring = ids => ids.flatMap((i, n) => {
    const a = i < 0 ? [...arcs[~i]].reverse() : arcs[i]
    return n ? a.slice(1) : a
  })
  return t.objects.countries.geometries.filter(g => g.type && g.id !== ANTARCTICA).map(g => ({
    id: g.id,
    geometry: { type: g.type, coordinates: g.type === 'Polygon' ? g.arcs.map(ring) : g.arcs.map(p => p.map(ring)) },
  }))
}

/** 절대 좌표 path → 정수 상대 좌표 (크기를 줄임). 같은 점과 점이 3개 안 되는 섬은 뺌 */
function compact(d) {
  let res = ''
  for (const sub of d.split('M').slice(1)) {
    const pts = sub.replace('Z', '').split('L').map(p => p.split(',').map(v => Math.round(Number(v))))
    const keep = pts.filter((p, i) => i === 0 || p[0] !== pts[i - 1][0] || p[1] !== pts[i - 1][1])
    const last = keep.at(-1)
    if (keep.length > 1 && last[0] === keep[0][0] && last[1] === keep[0][1]) keep.pop()
    if (keep.length < 3) continue
    res += `M${keep[0].join(' ')}l` + keep.slice(1).map((p, i) => `${p[0] - keep[i][0]} ${p[1] - keep[i][1]}`).join(' ') + 'z'
  }
  return res.replace(/ -/g, '-')
}

function build(list, s) {
  const path = geoPath(geoMercator().rotate([-LON0, 0]).scale(s).translate([0, 0])).digits(0)
  return list.map(f => {
    const [[x0, y0], [x1, y1]] = path.bounds(f.geometry)
    return { id: EAST[f.id] ?? '', b: [x0, y0, x1, y1].map(Math.round), d: compact(path(f.geometry) ?? '') }
  }).filter(c => c.d)
}

const save = (name, s, countries) => {
  const text = JSON.stringify({ lon0: LON0, s, countries })
  writeFileSync(join(out, name), text + '\n')
  console.log(name, countries.length, Math.round(text.length / 1024) + 'KB')
}
save('world.json', 10000, build(features('countries-50m.json'), 10000))
save('east.json', 40000, build(features('countries-10m.json').filter(f => EAST[f.id]), 40000))
