import { createTranslator } from 'next-intl'
import { describe, expect, it } from 'vitest'

import en from '@/messages/en.json'
import ko from '@/messages/ko.json'

import { drsReasonText, pinnedReasonText } from './drsReason'

const LOCALES = { en, ko } as Record<string, any>

const translator = (locale: string) => createTranslator({ locale, messages: LOCALES[locale] }) as unknown as
  (key: string, values?: Record<string, string | number>) => string

describe('drsReasonText', () => {
  it('translates a recommendation reason from its code, numbers in the user locale', () => {
    const rec = {
      reason: 'Homogenization: reduce load from 69.7% to 52.4%',
      reason_code: 'homogenization',
      reason_params: { from: '69.7', to: '52.4' },
    }

    expect(drsReasonText(rec, translator('ko'))).toBe('균등화: 부하 69.7% → 52.4%')
    expect(drsReasonText(rec, translator('en'))).toBe('Homogenization: reduce load from 69.7% to 52.4%')
  })

  it('names the rule of an affinity reason', () => {
    const rec = { reason: 'x', reason_code: 'nodeAffinity', reason_params: { rule: 'db-on-pve1', node: 'pve1' } }

    expect(drsReasonText(rec, translator('ko'))).toBe('노드 선호도 규칙 “db-on-pve1”: VM은 pve1에서 실행 필요')
  })

  it('translates the English text of a history row written before the codes', () => {
    const t = translator('ko')

    expect(drsReasonText({ reason: 'Load balancing optimization' }, t)).toBe('부하 분산 최적화')
    expect(drsReasonText({ reason: 'Homogenization: reduce load from 69.7% to 52.4%' }, t)).toBe('균등화: 부하 69.7% → 52.4%')
    expect(drsReasonText({ reason: 'Node affinity rule \'db\': VM should run on pve1' }, t)).toBe('노드 선호도 규칙 “db”: VM은 pve1에서 실행 필요')
    expect(drsReasonText({ reason: 'Anti-affinity rule \'web\': VMs should be on different nodes' }, t)).toBe('반선호도 규칙 “web”: VM이 서로 다른 노드에 있어야 합니다')
  })

  it('falls back to the English text for an unknown reason or code', () => {
    const t = translator('ko')

    expect(drsReasonText({ reason: 'Load balancing: memory 71% on pve1-dr' }, t)).toBe('Load balancing: memory 71% on pve1-dr')
    expect(drsReasonText({ reason: 'Something new', reason_code: 'futureCode' }, t)).toBe('Something new')
    expect(drsReasonText({}, t)).toBe('')
  })

  it('renders every code in every locale', () => {
    const params = { from: '70', to: '50', rule: 'r', node: 'n', resource: 'vmbr1' }

    for (const locale of Object.keys(LOCALES)) {
      const t = translator(locale)

      for (const code of Object.keys(en.drsPage.reasons)) {
        const text = drsReasonText({ reason: 'fallback', reason_code: code, reason_params: params }, t)

        expect(text, `${locale} ${code}`).not.toMatch(/fallback|drsPage\.|\{/)
      }
      for (const code of Object.keys(en.drsPage.pinnedReasons)) {
        const text = pinnedReasonText({ reason: 'fallback', reason_code: code, reason_params: params }, t)

        expect(text, `${locale} ${code}`).not.toMatch(/fallback|drsPage\.|\{/)
      }
    }
  })
})

describe('pinnedReasonText', () => {
  it('names the missing network or storage and the node', () => {
    const guest = { reason: 'network "vdmz" unavailable on node "n2": x', reason_code: 'network', reason_params: { resource: 'vdmz', node: 'n2' } }

    expect(pinnedReasonText(guest, translator('ko'))).toBe('노드 n2에서 네트워크 vdmz 사용 불가')
    expect(pinnedReasonText({ reason_code: 'noTarget' }, translator('en'))).toBe('No other node carries this guest\'s network or storage')
  })
})
