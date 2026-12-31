import { describe, expect, it } from 'vitest'

import { cpuPctText, GiB, judgeNow, overprovisioningFromPolicy, peakOver, policyLine, presetOf, RS_DEFAULT, RS_PRESETS, summarize, usageColLabel } from './model'

const vm = { connId: 'c', vmid: '101', name: 'web', node: 'n1', type: 'qemu', cpus: 8, memBytes: 64 * GiB, tags: ['db'], cpuNow: 1, memNow: 20 * GiB }

describe('줄일 수 있는 VM 정책 (화면)', () => {
  it('사용 기록이 없으면 지금 사용률로 같은 여유율·최소 절감량 적용', () => {
    const r = judgeNow({ ...vm, tags: [] }, RS_DEFAULT)
    expect(r).toMatchObject({ status: 'adjust', recCpu: 2, recMemGiB: 24, saveCpu: 6, saveMemGiB: 40 })
  })

  it('제외 태그·VM 은 제외됨, 사용률을 모르면 판단 보류', () => {
    expect(judgeNow(vm, { ...RS_DEFAULT, excludeTags: ['DB'] }).status).toBe('excluded')
    expect(judgeNow({ ...vm, tags: [], cpuNow: null }, RS_DEFAULT)).toMatchObject({ status: 'hold', saveCpu: 0 })
  })

  it('값이 미리 만든 정책과 같으면 그 이름, 고치면 사용자 지정', () => {
    expect(presetOf({ ...RS_DEFAULT, ...RS_PRESETS.conservative })).toBe('conservative')
    expect(presetOf({ ...RS_DEFAULT, cpuHeadroom: 31 })).toBe('custom')
  })

  it('개요·보고서 모양으로: 조정 대상만, 회수 합계는 조정 대상 전체', () => {
    const rows = [judgeNow({ ...vm, tags: [] }, RS_DEFAULT), judgeNow({ ...vm, vmid: '102', cpuNow: 7, memNow: 60 * GiB, tags: [] }, RS_DEFAULT)]
    const over = overprovisioningFromPolicy({ topOverprovisioned: [] as unknown[], recoverable: undefined }, rows)
    expect(over.topOverprovisioned).toHaveLength(1)
    expect(over.recoverable).toEqual({ ramGB: 40, cpu: 6, vms: 1 })
    expect(summarize(rows)).toMatchObject({ adjust: 1, keep: 1 })
  })

  it('판단 기준 한 줄에 기간·판단 값·여유율이 들어감', () => {
    expect(policyLine(RS_DEFAULT, 'history', false)).toContain('최근 30일 · 상위 5% 부하(p95)')
    expect(policyLine(RS_DEFAULT, 'now', false)).toContain('지금 사용률')
    expect(policyLine(RS_DEFAULT, 'history', true)).toContain('Standard policy')
  })

  it('사용률 열 이름은 정책의 판단 값, 기록이 없으면 지금 사용률', () => {
    expect(usageColLabel(RS_DEFAULT, 'history', false)).toBe('p95 사용률')
    expect(usageColLabel({ ...RS_DEFAULT, stat: 'avg' }, 'history', true)).toBe('Avg use')
    expect(usageColLabel(RS_DEFAULT, 'now', false)).toBe('지금 사용률')
  })

  it('최대 부하가 권장량을 넘으면 표시, CPU 100% 넘는 값은 100%+', () => {
    const r = { ...judgeNow({ ...vm, tags: [] }, RS_DEFAULT), cpuMax: 3, memMax: 10 * GiB }
    expect(peakOver(r)).toEqual({ cpu: true, mem: false })
    expect(cpuPctText(147)).toBe('100%+')
    expect(cpuPctText(61.4)).toBe('61%')
    expect(cpuPctText(null)).toBe('—')
  })
})
