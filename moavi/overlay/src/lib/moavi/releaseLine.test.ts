// moavi/scripts/rebrand-moavi.py 가 frontend/src/lib/moavi/ 로 복사합니다. 수정은 moavi/overlay 에서.
import { describe, expect, it } from 'vitest'

import { releasesOnLine } from './releaseLine'

const R = (tag_name: string, extra = {}) => ({ tag_name, ...extra })
const tags = (list: { tag_name: string }[]) => list.map(r => r.tag_name)

describe('release line', () => {
  const all = [R('v1.1.9'), R('v1.2.2', { prerelease: true }), R('v1.2.10'), R('moavi-v1.2.0'), R('v1.2.11', { draft: true }), R('v1.3.0'), R('v2.2.0'), R('test-1')]

  it('keeps only published releases of the installed line, newest first', () => {
    expect(tags(releasesOnLine(all, '1.2.0'))).toEqual(['v1.2.10', 'v1.2.2', 'moavi-v1.2.0'])
    expect(tags(releasesOnLine(all, '1.1.0'))).toEqual(['v1.1.9'])
  })
  it('a build without a release number has no line', () => {
    expect(releasesOnLine(all, 'dev')).toEqual([])
  })
})
