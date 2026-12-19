// src/lib/map/basemap.ts
//
// Basemap (tile layer) resolution for the two Leaflet maps of the product:
// the geographic topology view and the vDC datacenter card.
//
// Why this file exists (issue #960): both maps used to point straight at
// CARTO's keyless basemaps. CARTO closed that door and now BAKES an
// "API KEY REQUIRED" watermark into every tile it serves without a key. The
// tile still answers HTTP 200 with a valid PNG, so nothing fails, logs stay
// clean and only the eye catches it.
//
// The shipped default is therefore OpenStreetMap, which needs no key and no
// account. OSM publishes no dark style, so dark mode inverts the tiles with a
// CSS filter instead of switching provider (see DARK_TILE_FILTER). Operators
// who own a key, or who run their own tile server on an air-gapped site, pick
// 'custom' and give their own URL templates.
//
// MOAVI: the default is now MOAVI's own drawn map (components/moavi/map), which
// needs no tile server at all. 'vworld' is the Korean government's map, with
// the customer's own key. A row saved as 'osm' or 'custom' keeps its choice.

import { sanitizeAttribution } from './attribution'

export type BasemapProvider = 'moavi' | 'vworld' | 'osm' | 'custom'

export interface BasemapSettings {
  provider: BasemapProvider
  /** Tile URL template used in light mode (and in dark mode when darkUrl is empty). */
  lightUrl: string
  /** Optional dedicated dark tile URL template. Empty = invert the light one. */
  darkUrl: string
  /** Attribution shown in the map corner: text, entities and http(s) links only (see sanitizeAttribution). */
  attribution: string
  /** VWorld (vworld.kr) key of this customer, for the 'vworld' provider. It travels in every tile URL: not a secret. */
  vworldKey: string
  /** Connection drawn as the head office: the MOAVI map links every other site to it. Empty = chosen automatically. */
  hubId: string
}

export const DEFAULT_BASEMAP_SETTINGS: BasemapSettings = {
  provider: 'moavi',
  lightUrl: '',
  darkUrl: '',
  attribution: '',
  vworldKey: '',
  hubId: '',
}

// No {s} subdomain: OSM deprecated a/b/c and serves everything from the single
// host over HTTP/2.
export const OSM_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'

export const VWORLD_ATTRIBUTION = '&copy; <a href="https://www.vworld.kr">VWorld</a>'

/** VWorld serves Korea only, zoom 6 to 19: outside that range Leaflet scales the nearest level. */
export const VWORLD_ZOOM = { minNativeZoom: 6, maxNativeZoom: 19 } as const

export function isVworldKey(key: string): boolean {
  return /^[A-Za-z0-9-]{8,64}$/.test(key)
}

export const OSM_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

// Applied to .leaflet-tile-pane only, so markers, popups and controls keep
// their own colours. hue-rotate puts the inverted blues back to blue; the
// brightness/contrast/saturate trim was picked against the product's dark
// background (#25293c) out of four candidates, the lighter ones reading as a
// washed-out light map rather than a dark basemap.
export const DARK_TILE_FILTER = 'invert(1) hue-rotate(180deg) brightness(0.95) contrast(0.92) saturate(0.5)'

export interface ResolvedBasemap {
  url: string
  attribution: string
  /** True when the tiles must be inverted by CSS to read as a dark basemap. */
  darkFilter: boolean
  /**
   * True on an air-gapped instance still pointed at the public OSM tiles:
   * the map would render a grey canvas. The two map components show a
   * message instead (ui#956).
   */
  unavailable: boolean
  /** Zoom levels the tile server really has, when it lacks some. */
  nativeZoom?: { minNativeZoom: number; maxNativeZoom: number }
}

export interface ResolveBasemapOptions {
  offline?: boolean
}

/** Shown by both maps when `unavailable` is set. Hard-coded English, like the neighbouring empty states. */
export const MAP_UNAVAILABLE_OFFLINE =
  'Map tiles are not reachable on an air-gapped instance. Choose the MOAVI map or set a custom tile server in Settings > Appearance (Map basemap).'

/** A usable raster template has the three Leaflet placeholders. */
export function isTileTemplate(url: string): boolean {
  return /\{z\}/.test(url) && /\{x\}/.test(url) && /\{y\}/.test(url)
}

const PROVIDERS: readonly BasemapProvider[] = ['moavi', 'vworld', 'osm', 'custom']

/**
 * Coerce whatever the settings row (or the demo-mode safety net, which answers
 * `{"data":[]}` to routes it does not know) holds into a complete object, so
 * callers never render a map with an undefined URL.
 */
export function normalizeBasemapSettings(raw: unknown): BasemapSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ...DEFAULT_BASEMAP_SETTINGS }

  const row = raw as Record<string, unknown>
  const str = (key: string) => (typeof row[key] === 'string' ? (row[key] as string).trim() : '')

  return {
    provider: PROVIDERS.find(p => p === row.provider) ?? DEFAULT_BASEMAP_SETTINGS.provider,
    lightUrl: str('lightUrl'),
    darkUrl: str('darkUrl'),
    attribution: sanitizeAttribution(str('attribution')),
    vworldKey: str('vworldKey'),
    hubId: str('hubId').slice(0, 100),
  }
}

/**
 * True when the map is MOAVI's own drawing, which asks nobody for tiles. Also
 * the fallback of a provider that cannot draw (custom without a usable light
 * template, VWorld without a key): a half-filled form must never cost the
 * operator the whole screen, nor send them to a public server they did not pick.
 */
export function usesMoaviMap(settings: BasemapSettings): boolean {
  if (settings.provider === 'custom') return !isTileTemplate(settings.lightUrl)
  if (settings.provider === 'vworld') return !isVworldKey(settings.vworldKey)

  return settings.provider !== 'osm'
}

/** Pick the tile URL and attribution for the current theme. Only for settings where `usesMoaviMap` is false. */
export function resolveBasemap(
  settings: BasemapSettings,
  isDark: boolean,
  options: ResolveBasemapOptions = {},
): ResolvedBasemap {
  if (settings.provider === 'custom' && isTileTemplate(settings.lightUrl)) {
    const hasDark = isTileTemplate(settings.darkUrl)

    return {
      url: isDark && hasDark ? settings.darkUrl : settings.lightUrl,
      attribution: settings.attribution,
      ...(settings.lightUrl.includes('//api.vworld.kr/') ? { nativeZoom: VWORLD_ZOOM } : {}),

      // A dedicated dark template is already dark; a single template is not.
      darkFilter: isDark && !hasDark,
      unavailable: false,
    }
  }

  if (settings.provider === 'vworld' && isVworldKey(settings.vworldKey)) {
    const layer = isDark ? 'midnight' : 'Base'

    return {
      url: `https://api.vworld.kr/req/wmts/1.0.0/${settings.vworldKey}/${layer}/{z}/{y}/{x}.png`,
      attribution: VWORLD_ATTRIBUTION,
      darkFilter: false,
      unavailable: options.offline === true,
      nativeZoom: VWORLD_ZOOM,
    }
  }

  return { url: OSM_TILE_URL, attribution: OSM_ATTRIBUTION, darkFilter: isDark, unavailable: options.offline === true }
}
