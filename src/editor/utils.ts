import {
  CURVE_GRAPH_SAMPLES,
  CURVE_POINT_MIN_GAP,
  CURVE_SCALE,
  STORAGE_KEY_PREFIX,
  controlGroups,
  defaultState,
} from './constants'
import type { ControlConfig, CurveGraphTab, CurvePoint, CropState, EditorState, BlemishSpot, PatchStamp } from './types'

export function clamp(value: number): number {
  return Math.max(0, Math.min(255, value))
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

export function applyCurve(value: number, shadows: number, mids: number, highlights: number): number {
  const x = value / 255
  const s = shadows / CURVE_SCALE.shadows
  const m = mids / CURVE_SCALE.midtones
  const h = highlights / CURVE_SCALE.highlights
  const curved = x + s * (1 - x) ** 2 + m * 4 * x * (1 - x) + h * x ** 2
  return clamp(Math.round(curved * 255))
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255
  g /= 255
  b /= 255

  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  let h = 0
  let s = 0
  const l = (max + min) / 2

  if (max !== min) {
    const d = max - min
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min)

    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0)
        break
      case g:
        h = (b - r) / d + 2
        break
      default:
        h = (r - g) / d + 4
    }

    h /= 6
  }

  return [h * 360, s, l]
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360
  const hueNorm = hue / 360

  if (s === 0) {
    const value = Math.round(l * 255)
    return [value, value, value]
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q

  const hueToChannel = (t: number): number => {
    let wrapped = t
    if (wrapped < 0) wrapped += 1
    if (wrapped > 1) wrapped -= 1

    if (wrapped < 1 / 6) return p + (q - p) * 6 * wrapped
    if (wrapped < 1 / 2) return q
    if (wrapped < 2 / 3) return p + (q - p) * (2 / 3 - wrapped) * 6
    return p
  }

  return [
    Math.round(hueToChannel(hueNorm + 1 / 3) * 255),
    Math.round(hueToChannel(hueNorm) * 255),
    Math.round(hueToChannel(hueNorm - 1 / 3) * 255),
  ]
}

export function getRegionAdjustment(
  hue: number,
  state: EditorState,
): {
  sat: number
  lum: number
} {
  if (hue < 60 || hue >= 300) return { sat: state.redSat / 100, lum: state.redLum / 100 }
  if (hue < 180) return { sat: state.greenSat / 100, lum: state.greenLum / 100 }
  return { sat: state.blueSat / 100, lum: state.blueLum / 100 }
}

export function getCurveGraphValues(tab: CurveGraphTab, state: EditorState): [number, number, number] {
  if (tab === 'master') return [state.curveShadows, state.curveMidtones, state.curveHighlights]
  if (tab === 'red') return [state.curveRed, state.curveRed, state.curveRed]
  if (tab === 'green') return [state.curveGreen, state.curveGreen, state.curveGreen]
  return [state.curveBlue, state.curveBlue, state.curveBlue]
}

export function createDefaultCurvePoints(): Record<CurveGraphTab, CurvePoint[]> {
  return {
    master: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    red: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    green: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
    blue: [
      { x: 0, y: 0 },
      { x: 1, y: 1 },
    ],
  }
}

export function cloneCurvePoints(pointsByTab: Record<CurveGraphTab, CurvePoint[]>): Record<CurveGraphTab, CurvePoint[]> {
  return {
    master: pointsByTab.master.map((point) => ({ ...point })),
    red: pointsByTab.red.map((point) => ({ ...point })),
    green: pointsByTab.green.map((point) => ({ ...point })),
    blue: pointsByTab.blue.map((point) => ({ ...point })),
  }
}

export function sanitizeNumber(value: unknown, fallback: number, min?: number, max?: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) return fallback
  const withMin = min === undefined ? value : Math.max(min, value)
  return max === undefined ? withMin : Math.min(max, withMin)
}

export function sanitizeEditorState(value: unknown): EditorState {
  const source = typeof value === 'object' && value !== null ? (value as Partial<EditorState>) : {}
  return {
    exposure: sanitizeNumber(source.exposure, defaultState.exposure, -100, 100),
    brightness: sanitizeNumber(source.brightness, defaultState.brightness, -100, 100),
    contrast: sanitizeNumber(source.contrast, defaultState.contrast, -100, 100),
    saturation: sanitizeNumber(source.saturation, defaultState.saturation, -100, 100),
    temperature: sanitizeNumber(source.temperature, defaultState.temperature, -100, 100),
    tint: sanitizeNumber(source.tint, defaultState.tint, -100, 100),
    curveShadows: sanitizeNumber(source.curveShadows, defaultState.curveShadows, -100, 100),
    curveMidtones: sanitizeNumber(source.curveMidtones, defaultState.curveMidtones, -100, 100),
    curveHighlights: sanitizeNumber(source.curveHighlights, defaultState.curveHighlights, -100, 100),
    curveRed: sanitizeNumber(source.curveRed, defaultState.curveRed, -100, 100),
    curveGreen: sanitizeNumber(source.curveGreen, defaultState.curveGreen, -100, 100),
    curveBlue: sanitizeNumber(source.curveBlue, defaultState.curveBlue, -100, 100),
    hueShift: sanitizeNumber(source.hueShift, defaultState.hueShift, -180, 180),
    redSat: sanitizeNumber(source.redSat, defaultState.redSat, -100, 100),
    greenSat: sanitizeNumber(source.greenSat, defaultState.greenSat, -100, 100),
    blueSat: sanitizeNumber(source.blueSat, defaultState.blueSat, -100, 100),
    redLum: sanitizeNumber(source.redLum, defaultState.redLum, -100, 100),
    greenLum: sanitizeNumber(source.greenLum, defaultState.greenLum, -100, 100),
    blueLum: sanitizeNumber(source.blueLum, defaultState.blueLum, -100, 100),
    vignette: sanitizeNumber(source.vignette, defaultState.vignette, 0, 100),
    grain: sanitizeNumber(source.grain, defaultState.grain, 0, 100),
    sharpen: sanitizeNumber(source.sharpen, defaultState.sharpen, 0, 100),
  }
}

export function sanitizeCurvePoints(value: unknown): CurvePoint[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => ({
      x: sanitizeNumber((item as CurvePoint)?.x, 0, 0, 1),
      y: sanitizeNumber((item as CurvePoint)?.y, 0, 0, 1),
    }))
    .sort((left, right) => left.x - right.x)
}

export function sanitizeCurvePointsByTab(value: unknown): Record<CurveGraphTab, CurvePoint[]> {
  const fallback = createDefaultCurvePoints()
  if (typeof value !== 'object' || value === null) return fallback
  const source = value as Partial<Record<CurveGraphTab, CurvePoint[]>>
  const sanitizeTab = (tab: CurveGraphTab): CurvePoint[] => {
    const points = sanitizeCurvePoints(source[tab])
    const withEndpoints = [
      { x: 0, y: points.find((point) => point.x === 0)?.y ?? 0 },
      ...points.filter((point) => point.x > 0 && point.x < 1),
      { x: 1, y: points.find((point) => point.x === 1)?.y ?? 1 },
    ]
    return withEndpoints.sort((left, right) => left.x - right.x)
  }
  return {
    master: sanitizeTab('master'),
    red: sanitizeTab('red'),
    green: sanitizeTab('green'),
    blue: sanitizeTab('blue'),
  }
}

export function sanitizeBlemishes(value: unknown): BlemishSpot[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => ({
    x: sanitizeNumber((item as BlemishSpot)?.x, 0.5, 0, 1),
    y: sanitizeNumber((item as BlemishSpot)?.y, 0.5, 0, 1),
    size: sanitizeNumber((item as BlemishSpot)?.size, 25, 1, 100),
  }))
}

export function sanitizePatches(value: unknown): PatchStamp[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => ({
    source: {
      x: sanitizeNumber((item as PatchStamp)?.source?.x, 0.5, 0, 1),
      y: sanitizeNumber((item as PatchStamp)?.source?.y, 0.5, 0, 1),
    },
    target: {
      x: sanitizeNumber((item as PatchStamp)?.target?.x, 0.5, 0, 1),
      y: sanitizeNumber((item as PatchStamp)?.target?.y, 0.5, 0, 1),
    },
    size: sanitizeNumber((item as PatchStamp)?.size, 25, 1, 100),
  }))
}

export function sanitizeCropState(value: unknown): CropState {
  const source = typeof value === 'object' && value !== null ? (value as Partial<CropState>) : {}
  const x = sanitizeNumber(source.x, 0, 0, 99)
  const y = sanitizeNumber(source.y, 0, 0, 99)
  const maxWidth = Math.max(1, 100 - x)
  const maxHeight = Math.max(1, 100 - y)
  const width = sanitizeNumber(source.width, 100, 1, maxWidth)
  const height = sanitizeNumber(source.height, 100, 1, maxHeight)
  return { x, y, width, height }
}

export async function buildPhotoStorageKey(file: File): Promise<string> {
  const fallbackParts = [file.name, `${file.size}`, `${file.lastModified}`, file.type]
  const fallbackKey = `${STORAGE_KEY_PREFIX}${fallbackParts
    .map((part) => encodeURIComponent(part))
    .join('|')}`
  if (!window.crypto?.subtle) return fallbackKey
  try {
    const bytes = await file.arrayBuffer()
    const digest = await window.crypto.subtle.digest('SHA-256', bytes)
    const hash = Array.from(new Uint8Array(digest))
      .map((value) => value.toString(16).padStart(2, '0'))
      .join('')
    return `${STORAGE_KEY_PREFIX}${hash}`
  } catch {
    return fallbackKey
  }
}

export function applyCurvePoints(value: number, points: CurvePoint[]): number {
  if (points.length < 2) return clamp(value)
  const x = clamp01(value / 255)
  for (let i = 1; i < points.length; i += 1) {
    const start = points[i - 1]
    const end = points[i]
    if (x <= end.x) {
      const span = end.x - start.x
      if (span <= 0) return clamp(Math.round(clamp01(end.y) * 255))
      const t = (x - start.x) / span
      const y = start.y + (end.y - start.y) * t
      return clamp(Math.round(clamp01(y) * 255))
    }
  }
  return clamp(Math.round(clamp01(points[points.length - 1].y) * 255))
}

export function isIdentityCurve(points: CurvePoint[]): boolean {
  if (points.length !== 2) return false
  const epsilon = 0.0001
  return (
    Math.abs(points[0].x) < epsilon &&
    Math.abs(points[0].y) < epsilon &&
    Math.abs(points[1].x - 1) < epsilon &&
    Math.abs(points[1].y - 1) < epsilon
  )
}

export function buildCurvePath(shadows: number, midtones: number, highlights: number, points: CurvePoint[]): string {
  const pointsByX = points.slice().sort((left, right) => left.x - right.x)
  const pointsByXPath = pointsByX.map(
    (point, index) => `${index === 0 ? 'M' : 'L'} ${(point.x * 100).toFixed(2)} ${(100 - point.y * 100).toFixed(2)}`,
  )
  if (pointsByXPath.length > 1) return pointsByXPath.join(' ')

  const sampledPoints: string[] = []
  for (let i = 0; i <= CURVE_GRAPH_SAMPLES; i += 1) {
    const ratio = i / CURVE_GRAPH_SAMPLES
    const input = ratio * 255
    const output = applyCurve(input, shadows, midtones, highlights)
    const x = ratio * 100
    const y = 100 - (output / 255) * 100
    sampledPoints.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return sampledPoints.join(' ')
}

export function getCurveControlsForTab(tab: CurveGraphTab): ControlConfig[] {
  if (tab === 'master') return controlGroups.curvesControls.slice(0, 3)
  const controlKey: keyof EditorState =
    tab === 'red' ? 'curveRed' : tab === 'green' ? 'curveGreen' : 'curveBlue'
  return controlGroups.curvesControls.filter((control) => control.key === controlKey)
}

export function dedupeCurvePoints(points: CurvePoint[]): CurvePoint[] {
  return points.filter(
    (point, index, all) =>
      index === 0 || index === all.length - 1 || Math.abs(point.x - all[index - 1].x) > CURVE_POINT_MIN_GAP,
  )
}
