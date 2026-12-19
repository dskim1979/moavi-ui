import { describe, expect, it } from 'vitest'

import {
  DEFAULT_BASEMAP_SETTINGS,
  MAP_UNAVAILABLE_OFFLINE,
  OSM_ATTRIBUTION,
  OSM_TILE_URL,
  isTileTemplate,
  normalizeBasemapSettings,
  resolveBasemap,
  usesMoaviMap,
} from './basemap'

describe('basemap settings normalisation', () => {
  it('falls back to the MOAVI map on anything that is not an object', () => {
    for (const raw of [null, undefined, 'osm', 42, []]) {
      expect(normalizeBasemapSettings(raw)).toEqual(DEFAULT_BASEMAP_SETTINGS)
    }
  })

  it('keeps a stored custom configuration and trims the strings', () => {
    expect(
      normalizeBasemapSettings({
        provider: 'custom',
        lightUrl: '  https://tiles.lan/{z}/{x}/{y}.png  ',
        darkUrl: '',
        attribution: ' Internal tiles ',
      }),
    ).toEqual({
      provider: 'custom',
      lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png',
      darkUrl: '',
      attribution: 'Internal tiles',
      vworldKey: '',
      hubId: '',
    })
  })

  it('keeps the attribution links and shows any other markup as text (roadmap#229)', () => {
    expect(
      normalizeBasemapSettings({
        provider: 'custom',
        lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png',
        attribution: '&copy; <a href="https://tiles.lan">Tiles</a> <img src="x">',
      }).attribution,
    ).toBe('&copy; <a href="https://tiles.lan">Tiles</a> &lt;img src="x">')
  })

  it('treats an unknown provider as the MOAVI map rather than trusting the row', () => {
    expect(normalizeBasemapSettings({ provider: 'carto' }).provider).toBe('moavi')
  })
})

// What an operator picked before the MOAVI map existed stays picked.
const OSM = normalizeBasemapSettings({ provider: 'osm' })

describe('tile template detection', () => {
  it('requires the three Leaflet placeholders', () => {
    expect(isTileTemplate('https://tiles.lan/{z}/{x}/{y}.png')).toBe(true)
    expect(isTileTemplate('https://tiles.lan/{z}/{x}.png')).toBe(false)
    expect(isTileTemplate('https://tiles.lan/preview.png')).toBe(false)
  })
})

describe('basemap resolution', () => {
  it('serves OSM in both themes by default, inverted in dark (issue #960)', () => {
    const light = resolveBasemap(OSM, false)
    const dark = resolveBasemap(OSM, true)

    expect(light).toEqual({ url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION, darkFilter: false, unavailable: false })
    expect(dark).toEqual({ url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION, darkFilter: true, unavailable: false })
  })

  it('never points at a keyless CARTO basemap, which is watermarked', () => {
    for (const isDark of [false, true]) {
      expect(resolveBasemap(OSM, isDark).url).not.toContain('cartocdn')
    }
  })

  it('inverts the single custom template when no dark one is given', () => {
    const settings = normalizeBasemapSettings({
      provider: 'custom',
      lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png',
      attribution: 'Internal tiles',
    })

    expect(resolveBasemap(settings, true)).toEqual({
      url: 'https://tiles.lan/{z}/{x}/{y}.png',
      attribution: 'Internal tiles',
      darkFilter: true,
      unavailable: false,
    })
  })

  it('uses a dedicated dark template as-is, without the CSS filter', () => {
    const settings = normalizeBasemapSettings({
      provider: 'custom',
      lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png',
      darkUrl: 'https://tiles.lan/dark/{z}/{x}/{y}.png',
      attribution: 'Internal tiles',
    })

    expect(resolveBasemap(settings, true)).toEqual({
      url: 'https://tiles.lan/dark/{z}/{x}/{y}.png',
      attribution: 'Internal tiles',
      darkFilter: false,
      unavailable: false,
    })
  })

  it('draws the MOAVI map by default, and for any choice that cannot draw tiles', () => {
    expect(usesMoaviMap(DEFAULT_BASEMAP_SETTINGS)).toBe(true)
    expect(usesMoaviMap(normalizeBasemapSettings({ provider: 'custom', lightUrl: 'https://tiles.lan/preview.png' }))).toBe(true)
    expect(usesMoaviMap(normalizeBasemapSettings({ provider: 'vworld' }))).toBe(true)
    expect(usesMoaviMap(normalizeBasemapSettings({ provider: 'vworld', vworldKey: 'a/../b?x=1' }))).toBe(true)
    expect(usesMoaviMap(OSM)).toBe(false)
    expect(usesMoaviMap(normalizeBasemapSettings({ provider: 'custom', lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png' }))).toBe(false)
  })

  it('serves VWorld with the key of the customer, its own dark layer and its real zoom levels', () => {
    const settings = normalizeBasemapSettings({ provider: 'vworld', vworldKey: ' ABCD-1234-EFGH ' })

    expect(usesMoaviMap(settings)).toBe(false)
    expect(resolveBasemap(settings, false)).toMatchObject({
      url: 'https://api.vworld.kr/req/wmts/1.0.0/ABCD-1234-EFGH/Base/{z}/{y}/{x}.png', darkFilter: false, unavailable: false,
      nativeZoom: { minNativeZoom: 6, maxNativeZoom: 19 },
    })
    expect(resolveBasemap(settings, true).url).toContain('/midnight/')
    expect(resolveBasemap(settings, true, { offline: true }).unavailable).toBe(true)
  })
})

describe('resolveBasemap on an air-gapped instance', () => {
  it('flags the OSM default as unavailable', () => {
    const r = resolveBasemap(OSM, false, { offline: true })
    expect(r.unavailable).toBe(true)
    expect(r.url).toBe(OSM_TILE_URL)
  })

  it('keeps a custom internal tile server usable', () => {
    const r = resolveBasemap(
      { provider: 'custom', lightUrl: 'https://tiles.lan/{z}/{x}/{y}.png', darkUrl: '', attribution: 'Internal', vworldKey: '', hubId: '' },
      true,
      { offline: true },
    )
    expect(r.unavailable).toBe(false)
    expect(r.url).toBe('https://tiles.lan/{z}/{x}/{y}.png')
  })

  it('points the offline message at the card that actually holds the setting', () => {
    expect(MAP_UNAVAILABLE_OFFLINE).toBe(
      'Map tiles are not reachable on an air-gapped instance. Choose the MOAVI map or set a custom tile server in Settings > Appearance (Map basemap).',
    )
  })

  it('is never unavailable on a connected instance', () => {
    expect(resolveBasemap(OSM, false).unavailable).toBe(false)
    expect(resolveBasemap(OSM, false, {}).unavailable).toBe(false)
  })
})
