import { describe, expect, it } from 'vitest'

import { jobParts } from './buildSteps'

const nodes = [{ name: 'm1', role: 'server' }, { name: 'w1', role: 'worker' }]
const ids = (offline: boolean, lbRestart: boolean) => jobParts({ kind: 'lb' }, nodes, ko => ko, offline, lbRestart).map(([id]) => id)

describe('외부 주소를 정하는 단계', () => {
  it('k3s 에서 처음 정할 때만 관리 노드를 다시 시작하는 단계가 보임', () => {
    expect(ids(false, true)).toEqual(['check', 'node:m1', 'metallb', 'pool'])
    expect(ids(false, false)).toEqual(['check', 'metallb', 'pool'])
  })
  it('인터넷 없는 곳에서는 노드마다 이미지 보내는 단계가 보임', () => {
    expect(ids(true, false)).toEqual(['check', 'images:m1', 'images:w1', 'metallb', 'pool'])
  })
})
