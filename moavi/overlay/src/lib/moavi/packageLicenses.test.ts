// AGPL 화면과 함께 배포하면 안 맞는 라이선스가 다시 들어오지 않게 (upstream 을 합칠 때 특히)
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const FORBIDDEN = /hippocratic|SSPL|BUSL|commons-clause|UNLICENSED|CC-BY-NC/i

// Prisma Studio 화면만 쓰는 EPL-2.0 — Dockerfile 이 이미지에서 지움
const REMOVED_IN_IMAGE = new Set(['node_modules/elkjs'])

describe('npm 패키지 라이선스', () => {
  it('AGPL 과 맞지 않는 라이선스가 없다', () => {
    const lock = JSON.parse(readFileSync(path.resolve(process.cwd(), 'package-lock.json'), 'utf8'))
    const bad = Object.entries<{ license?: string; dev?: boolean }>(lock.packages)
      .filter(([name, p]) => !p.dev && !REMOVED_IN_IMAGE.has(name) && (FORBIDDEN.test(p.license || '') || p.license === 'EPL-2.0'))
      .map(([name, p]) => `${name}: ${p.license}`)

    expect(bad).toEqual([])
  })

  it('이미지에서 지우기로 한 패키지를 Dockerfile 이 지운다', () => {
    const dockerfile = readFileSync(path.resolve(process.cwd(), 'Dockerfile'), 'utf8')

    for (const name of REMOVED_IN_IMAGE) expect(dockerfile).toContain(name)
  })
})
