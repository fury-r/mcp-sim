import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

type ControlConfig = {
  key: keyof EditorState
  label: string
  min: number
  max: number
  step: number
}

type EditorState = {
  exposure: number
  brightness: number
  contrast: number
  saturation: number
  temperature: number
  tint: number
  curveShadows: number
  curveMidtones: number
  curveHighlights: number
  curveRed: number
  curveGreen: number
  curveBlue: number
  hueShift: number
  redSat: number
  greenSat: number
  blueSat: number
  redLum: number
  greenLum: number
  blueLum: number
  vignette: number
  grain: number
  sharpen: number
}

type GuideStep = {
  text: string
  focus: string
}

type CurvesViewMode = 'sliders' | 'graph'
type CurveGraphTab = 'master' | 'red' | 'green' | 'blue'
type RetouchMode = 'none' | 'blemish' | 'patch'
type MobileEditorTab = 'adjustments' | 'curves' | 'hsl' | 'effects' | 'crop' | 'retouch'

type CurvePoint = {
  x: number
  y: number
}

type CropState = {
  x: number
  y: number
  width: number
  height: number
}

type BlemishSpot = {
  x: number
  y: number
  size: number
}

type PatchStamp = {
  source: { x: number; y: number }
  target: { x: number; y: number }
  size: number
}

type CropInteraction = 'draw' | 'move' | 'resize'
type EditSnapshot = {
  editorState: EditorState
  curvePointsByTab: Record<CurveGraphTab, CurvePoint[]>
  blemishes: BlemishSpot[]
  patches: PatchStamp[]
  cropState: CropState
  blemishSize: number
  patchSize: number
}

const controlGroups: Record<string, ControlConfig[]> = {
  basicControls: [
    { key: 'exposure', label: 'Exposure', min: -100, max: 100, step: 1 },
    { key: 'brightness', label: 'Brightness', min: -100, max: 100, step: 1 },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1 },
    { key: 'temperature', label: 'Temperature', min: -100, max: 100, step: 1 },
    { key: 'tint', label: 'Tint', min: -100, max: 100, step: 1 },
  ],
  curvesControls: [
    { key: 'curveShadows', label: 'Master Shadows', min: -100, max: 100, step: 1 },
    { key: 'curveMidtones', label: 'Master Midtones', min: -100, max: 100, step: 1 },
    { key: 'curveHighlights', label: 'Master Highlights', min: -100, max: 100, step: 1 },
    { key: 'curveRed', label: 'Red Channel', min: -100, max: 100, step: 1 },
    { key: 'curveGreen', label: 'Green Channel', min: -100, max: 100, step: 1 },
    { key: 'curveBlue', label: 'Blue Channel', min: -100, max: 100, step: 1 },
  ],
  hslControls: [
    { key: 'hueShift', label: 'Hue Shift', min: -180, max: 180, step: 1 },
    { key: 'redSat', label: 'Red Saturation', min: -100, max: 100, step: 1 },
    { key: 'greenSat', label: 'Green Saturation', min: -100, max: 100, step: 1 },
    { key: 'blueSat', label: 'Blue Saturation', min: -100, max: 100, step: 1 },
    { key: 'redLum', label: 'Red Luminance', min: -100, max: 100, step: 1 },
    { key: 'greenLum', label: 'Green Luminance', min: -100, max: 100, step: 1 },
    { key: 'blueLum', label: 'Blue Luminance', min: -100, max: 100, step: 1 },
  ],
  effectsControls: [
    { key: 'vignette', label: 'Vignette', min: 0, max: 100, step: 1 },
    { key: 'grain', label: 'Grain', min: 0, max: 100, step: 1 },
    { key: 'sharpen', label: 'Sharpen', min: 0, max: 100, step: 1 },
  ],
}

const defaultState: EditorState = {
  exposure: 0,
  brightness: 0,
  contrast: 0,
  saturation: 0,
  temperature: 0,
  tint: 0,
  curveShadows: 0,
  curveMidtones: 0,
  curveHighlights: 0,
  curveRed: 0,
  curveGreen: 0,
  curveBlue: 0,
  hueShift: 0,
  redSat: 0,
  greenSat: 0,
  blueSat: 0,
  redLum: 0,
  greenLum: 0,
  blueLum: 0,
  vignette: 0,
  grain: 0,
  sharpen: 0,
}

const guideSteps: GuideStep[] = [
  {
    text: '1/7 Upload your photo. All processing runs fully in your browser.',
    focus: 'uploadTrigger',
  },
  {
    text: '2/7 Use Basic Adjustments for exposure, contrast, and white balance.',
    focus: 'basicSection',
  },
  {
    text: '3/7 Refine tones using Curves controls for shadows, midtones, and highlights.',
    focus: 'curvesSection',
  },
  {
    text: '4/7 Use HSL to target specific colors while keeping other regions untouched.',
    focus: 'hslSection',
  },
  {
    text: '5/7 Open Crop and drag directly on the image to select the crop area.',
    focus: 'cropSection',
  },
  {
    text: '6/7 Open Retouch and click the image to place blemish or patch source/destination points.',
    focus: 'retouchSection',
  },
  {
    text: '7/7 Add creative effects, then save your final edited image.',
    focus: 'downloadButton',
  },
]

const CURVE_SCALE = {
  shadows: 180,
  midtones: 160,
  highlights: 180,
}

const GRAIN_INTENSITY_SCALE = 0.9
// Keep this a power of two because we wrap hash indices with `& (GRAIN_NOISE_LUT_SIZE - 1)`.
const GRAIN_NOISE_LUT_SIZE = 1024
const GRAIN_HASH_X_PRIME = 73856093
const GRAIN_HASH_Y_PRIME = 19349663
const GRAIN_NOISE_LUT = new Float32Array(GRAIN_NOISE_LUT_SIZE)
for (let index = 0; index < GRAIN_NOISE_LUT_SIZE; index += 1) {
  GRAIN_NOISE_LUT[index] = Math.random() - 0.5
}
const MAX_EDIT_HISTORY = 100
const CURVE_GRAPH_SAMPLES = 32
const CURVE_POINT_MIN_GAP = 0.02
const BLEMISH_RADIUS_SCALE = 0.1
const PATCH_SIZE_SCALE = 0.08
const STORAGE_KEY_PREFIX = 'photo-editor:draft:'
const curveGraphTabs: { key: CurveGraphTab; label: string; color: string }[] = [
  { key: 'master', label: 'Master', color: '#e5e7eb' },
  { key: 'red', label: 'R', color: '#ef4444' },
  { key: 'green', label: 'G', color: '#22c55e' },
  { key: 'blue', label: 'B', color: '#3b82f6' },
]
const curveGraphTabColors = Object.fromEntries(
  curveGraphTabs.map((tab) => [tab.key, tab.color]),
) as Record<CurveGraphTab, string>

function clamp(value: number): number {
  return Math.max(0, Math.min(255, value))
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function applyCurve(value: number, shadows: number, mids: number, highlights: number): number {
  const x = value / 255
  const s = shadows / CURVE_SCALE.shadows
  const m = mids / CURVE_SCALE.midtones
  const h = highlights / CURVE_SCALE.highlights
  const curved = x + s * (1 - x) ** 2 + m * 4 * x * (1 - x) + h * x ** 2
  return clamp(Math.round(curved * 255))
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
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

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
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

function getRegionAdjustment(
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

function getCurveGraphValues(tab: CurveGraphTab, state: EditorState): [number, number, number] {
  if (tab === 'master') return [state.curveShadows, state.curveMidtones, state.curveHighlights]
  if (tab === 'red') return [state.curveRed, state.curveRed, state.curveRed]
  if (tab === 'green') return [state.curveGreen, state.curveGreen, state.curveGreen]
  return [state.curveBlue, state.curveBlue, state.curveBlue]
}

function createDefaultCurvePoints(): Record<CurveGraphTab, CurvePoint[]> {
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

function cloneCurvePoints(pointsByTab: Record<CurveGraphTab, CurvePoint[]>): Record<CurveGraphTab, CurvePoint[]> {
  return {
    master: pointsByTab.master.map((point) => ({ ...point })),
    red: pointsByTab.red.map((point) => ({ ...point })),
    green: pointsByTab.green.map((point) => ({ ...point })),
    blue: pointsByTab.blue.map((point) => ({ ...point })),
  }
}

function sanitizeNumber(value: unknown, fallback: number, min?: number, max?: number): number {
  if (typeof value !== 'number' || Number.isNaN(value) || !Number.isFinite(value)) return fallback
  const withMin = min === undefined ? value : Math.max(min, value)
  return max === undefined ? withMin : Math.min(max, withMin)
}

function sanitizeEditorState(value: unknown): EditorState {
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

function sanitizeCurvePoints(value: unknown): CurvePoint[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => ({
      x: sanitizeNumber((item as CurvePoint)?.x, 0, 0, 1),
      y: sanitizeNumber((item as CurvePoint)?.y, 0, 0, 1),
    }))
    .sort((left, right) => left.x - right.x)
}

function sanitizeCurvePointsByTab(value: unknown): Record<CurveGraphTab, CurvePoint[]> {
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

function sanitizeBlemishes(value: unknown): BlemishSpot[] {
  if (!Array.isArray(value)) return []
  return value.map((item) => ({
    x: sanitizeNumber((item as BlemishSpot)?.x, 0.5, 0, 1),
    y: sanitizeNumber((item as BlemishSpot)?.y, 0.5, 0, 1),
    size: sanitizeNumber((item as BlemishSpot)?.size, 25, 1, 100),
  }))
}

function sanitizePatches(value: unknown): PatchStamp[] {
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

function sanitizeCropState(value: unknown): CropState {
  const source = typeof value === 'object' && value !== null ? (value as Partial<CropState>) : {}
  const x = sanitizeNumber(source.x, 0, 0, 99)
  const y = sanitizeNumber(source.y, 0, 0, 99)
  const maxWidth = Math.max(1, 100 - x)
  const maxHeight = Math.max(1, 100 - y)
  const width = sanitizeNumber(source.width, 100, 1, maxWidth)
  const height = sanitizeNumber(source.height, 100, 1, maxHeight)
  return { x, y, width, height }
}

async function buildPhotoStorageKey(file: File): Promise<string> {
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

function applyCurvePoints(value: number, points: CurvePoint[]): number {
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

function isIdentityCurve(points: CurvePoint[]): boolean {
  if (points.length !== 2) return false
  const epsilon = 0.0001
  return (
    Math.abs(points[0].x) < epsilon &&
    Math.abs(points[0].y) < epsilon &&
    Math.abs(points[1].x - 1) < epsilon &&
    Math.abs(points[1].y - 1) < epsilon
  )
}

function buildCurvePath(shadows: number, midtones: number, highlights: number, points: CurvePoint[]): string {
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

function getCurveControlsForTab(tab: CurveGraphTab): ControlConfig[] {
  if (tab === 'master') return controlGroups.curvesControls.slice(0, 3)
  const controlKey: keyof EditorState =
    tab === 'red' ? 'curveRed' : tab === 'green' ? 'curveGreen' : 'curveBlue'
  return controlGroups.curvesControls.filter((control) => control.key === controlKey)
}

function smoothBlemishes(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  blemishes: BlemishSpot[],
): void {
  if (blemishes.length === 0) return
  const source = new Uint8ClampedArray(data)
  for (const spot of blemishes) {
    const cx = Math.round(clamp01(spot.x) * (width - 1))
    const cy = Math.round(clamp01(spot.y) * (height - 1))
    const radius = Math.max(2, Math.round((spot.size / 100) * Math.min(width, height) * BLEMISH_RADIUS_SCALE))
    const radiusSquared = radius * radius
    for (let y = cy - radius; y <= cy + radius; y += 1) {
      if (y < 0 || y >= height) continue
      for (let x = cx - radius; x <= cx + radius; x += 1) {
        if (x < 0 || x >= width) continue
        const dx = x - cx
        const dy = y - cy
        if (dx * dx + dy * dy > radiusSquared) continue
        let r = 0
        let g = 0
        let b = 0
        let count = 0
        for (let kernelOffsetY = -1; kernelOffsetY <= 1; kernelOffsetY += 1) {
          const ny = y + kernelOffsetY
          if (ny < 0 || ny >= height) continue
          for (let kernelOffsetX = -1; kernelOffsetX <= 1; kernelOffsetX += 1) {
            const nx = x + kernelOffsetX
            if (nx < 0 || nx >= width) continue
            const idx = (ny * width + nx) * 4
            r += source[idx]
            g += source[idx + 1]
            b += source[idx + 2]
            count += 1
          }
        }
        if (count === 0) continue
        const targetIdx = (y * width + x) * 4
        data[targetIdx] = Math.round(r / count)
        data[targetIdx + 1] = Math.round(g / count)
        data[targetIdx + 2] = Math.round(b / count)
      }
    }
  }
}

function applyPatchStamps(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  patches: PatchStamp[],
): void {
  if (patches.length === 0) return
  const source = new Uint8ClampedArray(data)
  for (const patch of patches) {
    const sourceX = Math.round(clamp01(patch.source.x) * (width - 1))
    const sourceY = Math.round(clamp01(patch.source.y) * (height - 1))
    const targetX = Math.round(clamp01(patch.target.x) * (width - 1))
    const targetY = Math.round(clamp01(patch.target.y) * (height - 1))
    const halfSize = Math.max(2, Math.round((patch.size / 100) * Math.min(width, height) * PATCH_SIZE_SCALE))
    for (let dy = -halfSize; dy <= halfSize; dy += 1) {
      const sy = sourceY + dy
      const ty = targetY + dy
      if (sy < 0 || sy >= height || ty < 0 || ty >= height) continue
      for (let dx = -halfSize; dx <= halfSize; dx += 1) {
        const sx = sourceX + dx
        const tx = targetX + dx
        if (sx < 0 || sx >= width || tx < 0 || tx >= width) continue
        const sourceIdx = (sy * width + sx) * 4
        const targetIdx = (ty * width + tx) * 4
        data[targetIdx] = source[sourceIdx]
        data[targetIdx + 1] = source[sourceIdx + 1]
        data[targetIdx + 2] = source[sourceIdx + 2]
      }
    }
  }
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sourceCanvasRef = useRef<HTMLCanvasElement>(document.createElement('canvas'))
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [editorState, setEditorState] = useState<EditorState>(defaultState)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [guideIndex, setGuideIndex] = useState(0)
  const [noticeMessage, setNoticeMessage] = useState('')
  const [curvesViewMode, setCurvesViewMode] = useState<CurvesViewMode>('sliders')
  const [curveGraphTab, setCurveGraphTab] = useState<CurveGraphTab>('master')
  const [curvePointsByTab, setCurvePointsByTab] = useState<Record<CurveGraphTab, CurvePoint[]>>(
    createDefaultCurvePoints(),
  )
  const [dragPointIndex, setDragPointIndex] = useState<number | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [retouchMode, setRetouchMode] = useState<RetouchMode>('none')
  const [blemishSize, setBlemishSize] = useState(25)
  const [patchSize, setPatchSize] = useState(25)
  const [blemishes, setBlemishes] = useState<BlemishSpot[]>([])
  const [patches, setPatches] = useState<PatchStamp[]>([])
  const [pendingPatchSource, setPendingPatchSource] = useState<{ x: number; y: number } | null>(null)
  const [cropState, setCropState] = useState<CropState>({ x: 0, y: 0, width: 100, height: 100 })
  const [isCropToolActive, setIsCropToolActive] = useState(false)
  const [activeCropInteraction, setActiveCropInteraction] = useState<CropInteraction | null>(null)
  const [photoStorageKey, setPhotoStorageKey] = useState<string | null>(null)
  const [mobileEditorTab, setMobileEditorTab] = useState<MobileEditorTab>('adjustments')
  const [isMobileSheetOpen, setIsMobileSheetOpen] = useState(false)
  const [historyState, setHistoryState] = useState<{ entries: EditSnapshot[]; index: number }>({
    entries: [],
    index: -1,
  })
  const cropInteractionRef = useRef<{
    mode: CropInteraction
    startX: number
    startY: number
    startCrop: CropState
  } | null>(null)
  const cropEditStartSnapshotRef = useRef<EditSnapshot | null>(null)
  const curveEditStartSnapshotRef = useRef<EditSnapshot | null>(null)
  const sliderEditStartSnapshotRef = useRef<EditSnapshot | null>(null)

  const currentGuide = useMemo(() => guideSteps[guideIndex], [guideIndex])
  const [curveShadows, curveMidtones, curveHighlights] = useMemo(
    () => getCurveGraphValues(curveGraphTab, editorState),
    [curveGraphTab, editorState],
  )
  const curvePoints = useMemo(() => curvePointsByTab[curveGraphTab], [curveGraphTab, curvePointsByTab])
  const curvePath = useMemo(
    () => buildCurvePath(curveShadows, curveMidtones, curveHighlights, curvePoints),
    [curveShadows, curveMidtones, curveHighlights, curvePoints],
  )
  const curveControls = useMemo(() => getCurveControlsForTab(curveGraphTab), [curveGraphTab])
  const retouchModeOptions: { key: RetouchMode; label: string }[] = [
    { key: 'none', label: 'Off' },
    { key: 'blemish', label: 'Blemish' },
    { key: 'patch', label: 'Patch' },
  ]
  const buildSnapshot = (overrides: Partial<EditSnapshot> = {}): EditSnapshot => {
    const snapshotEditorState = overrides.editorState ?? editorState
    const snapshotCurves = overrides.curvePointsByTab ?? curvePointsByTab
    const snapshotBlemishes = overrides.blemishes ?? blemishes
    const snapshotPatches = overrides.patches ?? patches
    const snapshotCrop = overrides.cropState ?? cropState
    return {
      editorState: { ...snapshotEditorState },
      curvePointsByTab: cloneCurvePoints(snapshotCurves),
      blemishes: snapshotBlemishes.map((spot) => ({ ...spot })),
      patches: snapshotPatches.map((patch) => ({
        source: { ...patch.source },
        target: { ...patch.target },
        size: patch.size,
      })),
      cropState: { ...snapshotCrop },
      blemishSize: overrides.blemishSize ?? blemishSize,
      patchSize: overrides.patchSize ?? patchSize,
    }
  }
  const restoreSnapshot = (snapshot: EditSnapshot) => {
    setEditorState({ ...snapshot.editorState })
    setCurvePointsByTab(cloneCurvePoints(snapshot.curvePointsByTab))
    setBlemishes(snapshot.blemishes.map((spot) => ({ ...spot })))
    setPatches(
      snapshot.patches.map((patch) => ({
        source: { ...patch.source },
        target: { ...patch.target },
        size: patch.size,
      })),
    )
    setCropState({ ...snapshot.cropState })
    setBlemishSize(snapshot.blemishSize)
    setPatchSize(snapshot.patchSize)
    setPendingPatchSource(null)
    setIsCropToolActive(false)
    setActiveCropInteraction(null)
    cropInteractionRef.current = null
  }
  const commitSnapshot = (snapshot: EditSnapshot) => {
    const snapshotsEqual = (left: EditSnapshot, right: EditSnapshot): boolean => {
      const editorKeys = Object.keys(left.editorState) as (keyof EditorState)[]
      if (editorKeys.some((key) => left.editorState[key] !== right.editorState[key])) return false
      for (const tab of curveGraphTabs.map((curveTab) => curveTab.key)) {
        const leftPoints = left.curvePointsByTab[tab]
        const rightPoints = right.curvePointsByTab[tab]
        if (leftPoints.length !== rightPoints.length) return false
        for (let index = 0; index < leftPoints.length; index += 1) {
          if (leftPoints[index].x !== rightPoints[index].x || leftPoints[index].y !== rightPoints[index].y) {
            return false
          }
        }
      }
      if (left.blemishes.length !== right.blemishes.length || left.patches.length !== right.patches.length) {
        return false
      }
      for (let index = 0; index < left.blemishes.length; index += 1) {
        const leftSpot = left.blemishes[index]
        const rightSpot = right.blemishes[index]
        if (leftSpot.x !== rightSpot.x || leftSpot.y !== rightSpot.y || leftSpot.size !== rightSpot.size) {
          return false
        }
      }
      for (let index = 0; index < left.patches.length; index += 1) {
        const leftPatch = left.patches[index]
        const rightPatch = right.patches[index]
        if (
          leftPatch.source.x !== rightPatch.source.x ||
          leftPatch.source.y !== rightPatch.source.y ||
          leftPatch.target.x !== rightPatch.target.x ||
          leftPatch.target.y !== rightPatch.target.y ||
          leftPatch.size !== rightPatch.size
        ) {
          return false
        }
      }
      return (
        left.cropState.x === right.cropState.x &&
        left.cropState.y === right.cropState.y &&
        left.cropState.width === right.cropState.width &&
        left.cropState.height === right.cropState.height &&
        left.blemishSize === right.blemishSize &&
        left.patchSize === right.patchSize
      )
    }
    setHistoryState((prev) => {
      const entries = prev.entries.slice(0, prev.index + 1)
      const lastSnapshot = entries[entries.length - 1]
      if (lastSnapshot && snapshotsEqual(lastSnapshot, snapshot)) return prev
      entries.push(snapshot)
      if (entries.length > MAX_EDIT_HISTORY) entries.shift()
      return { entries, index: entries.length - 1 }
    })
  }
  const undo = () => {
    if (historyState.index <= 0) return
    const nextIndex = historyState.index - 1
    const snapshot = historyState.entries[nextIndex]
    if (!snapshot) return
    restoreSnapshot(snapshot)
    setHistoryState((prev) => ({ ...prev, index: nextIndex }))
  }
  const redo = () => {
    if (historyState.index >= historyState.entries.length - 1) return
    const nextIndex = historyState.index + 1
    const snapshot = historyState.entries[nextIndex]
    if (!snapshot) return
    restoreSnapshot(snapshot)
    setHistoryState((prev) => ({ ...prev, index: nextIndex }))
  }
  const canUndo = historyState.index > 0
  const canRedo = historyState.index >= 0 && historyState.index < historyState.entries.length - 1
  const beginSliderEdit = () => {
    if (!sliderEditStartSnapshotRef.current) sliderEditStartSnapshotRef.current = buildSnapshot()
  }
  const endSliderEdit = () => {
    if (!sliderEditStartSnapshotRef.current) return
    commitSnapshot(buildSnapshot())
    sliderEditStartSnapshotRef.current = null
  }
  const renderControlRows = (controls: ControlConfig[], idPrefix = '') =>
    controls.map((control) => (
      <div className="control-row" key={`${idPrefix}${control.key}`}>
        <label htmlFor={`${idPrefix}${control.key}`}>{control.label}</label>
        <strong>{editorState[control.key]}</strong>
        <input
          id={`${idPrefix}${control.key}`}
          type="range"
          min={control.min}
          max={control.max}
          step={control.step}
          value={editorState[control.key]}
          onChange={(event) => updateControl(control.key, Number(event.target.value))}
          onPointerDown={beginSliderEdit}
          onPointerUp={endSliderEdit}
          onPointerCancel={endSliderEdit}
        />
      </div>
    ))
  const renderRetouchModeButtons = () => (
    <div className="retouch-actions" role="tablist" aria-label="Retouch mode">
      {retouchModeOptions.map((option) => (
        <button
          key={option.key}
          type="button"
          className={`mini-tab ${retouchMode === option.key ? 'active' : ''}`}
          onClick={() => setRetouchModeAndResetPatch(option.key)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )

  useEffect(() => {
    const focusTarget = document.getElementById(currentGuide.focus)
    document.querySelectorAll('.is-focused').forEach((element) => element.classList.remove('is-focused'))
    if (focusTarget) {
      focusTarget.classList.add('is-focused')
      focusTarget.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
  }, [currentGuide])

  useEffect(() => {
    if (!imageLoaded) return

    const frameId = window.requestAnimationFrame(() => {
      const canvas = canvasRef.current
      const sourceCanvas = sourceCanvasRef.current
      if (!canvas) return

      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
      if (!ctx || !sourceCtx) return

      const cropX = clamp01(cropState.x / 100)
      const cropY = clamp01(cropState.y / 100)
      const cropWidth = clamp01(cropState.width / 100)
      const cropHeight = clamp01(cropState.height / 100)
      const sx = Math.round(cropX * sourceCanvas.width)
      const sy = Math.round(cropY * sourceCanvas.height)
      const sw = Math.max(1, Math.round(cropWidth * sourceCanvas.width))
      const sh = Math.max(1, Math.round(cropHeight * sourceCanvas.height))

      ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height)
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const data = imageData.data

      const exposureFactor = Math.pow(2, editorState.exposure / 100)
      const contrastFactor = (259 * (editorState.contrast + 255)) / (255 * (259 - editorState.contrast))
      const saturationFactor = 1 + editorState.saturation / 100
      const hasBrightness = editorState.brightness !== 0
      const hasContrast = editorState.contrast !== 0
      const hasExposure = editorState.exposure !== 0
      const hasTempOrTint = editorState.temperature !== 0 || editorState.tint !== 0
      const hasSaturation = editorState.saturation !== 0
      const hasMasterCurvePoints = !isIdentityCurve(curvePointsByTab.master)
      const hasRedCurvePoints = !isIdentityCurve(curvePointsByTab.red)
      const hasGreenCurvePoints = !isIdentityCurve(curvePointsByTab.green)
      const hasBlueCurvePoints = !isIdentityCurve(curvePointsByTab.blue)
      const hasMasterCurve =
        editorState.curveShadows !== 0 ||
        editorState.curveMidtones !== 0 ||
        editorState.curveHighlights !== 0 ||
        hasMasterCurvePoints
      const hasChannelCurve =
        editorState.curveRed !== 0 ||
        editorState.curveGreen !== 0 ||
        editorState.curveBlue !== 0 ||
        hasRedCurvePoints ||
        hasGreenCurvePoints ||
        hasBlueCurvePoints
      const hasHueOrRegionAdjustments =
        editorState.hueShift !== 0 ||
        editorState.redSat !== 0 ||
        editorState.greenSat !== 0 ||
        editorState.blueSat !== 0 ||
        editorState.redLum !== 0 ||
        editorState.greenLum !== 0 ||
        editorState.blueLum !== 0
      const hasSharpen = editorState.sharpen > 0
      const hasGrain = editorState.grain > 0

      for (let i = 0; i < data.length; i += 4) {
        let r = data[i]
        let g = data[i + 1]
        let b = data[i + 2]

        if (hasExposure) {
          r *= exposureFactor
          g *= exposureFactor
          b *= exposureFactor
        }

        if (hasBrightness) {
          r += editorState.brightness
          g += editorState.brightness
          b += editorState.brightness
        }

        if (hasContrast) {
          r = contrastFactor * (r - 128) + 128
          g = contrastFactor * (g - 128) + 128
          b = contrastFactor * (b - 128) + 128
        }

        if (hasTempOrTint) {
          r += editorState.temperature * 0.55
          b -= editorState.temperature * 0.55
          g += editorState.tint * 0.3
        }

        if (hasSaturation) {
          const avg = (r + g + b) / 3
          r = avg + (r - avg) * saturationFactor
          g = avg + (g - avg) * saturationFactor
          b = avg + (b - avg) * saturationFactor
        }

        if (hasMasterCurve) {
          r = applyCurve(r, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)
          g = applyCurve(g, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)
          b = applyCurve(b, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)
          if (hasMasterCurvePoints) {
            r = applyCurvePoints(r, curvePointsByTab.master)
            g = applyCurvePoints(g, curvePointsByTab.master)
            b = applyCurvePoints(b, curvePointsByTab.master)
          }
        }

        if (hasChannelCurve) {
          if (editorState.curveRed !== 0) r = applyCurve(r, editorState.curveRed, editorState.curveRed, editorState.curveRed)
          if (editorState.curveGreen !== 0)
            g = applyCurve(g, editorState.curveGreen, editorState.curveGreen, editorState.curveGreen)
          if (editorState.curveBlue !== 0)
            b = applyCurve(b, editorState.curveBlue, editorState.curveBlue, editorState.curveBlue)
          if (hasRedCurvePoints) r = applyCurvePoints(r, curvePointsByTab.red)
          if (hasGreenCurvePoints) g = applyCurvePoints(g, curvePointsByTab.green)
          if (hasBlueCurvePoints) b = applyCurvePoints(b, curvePointsByTab.blue)
        }

        if (hasHueOrRegionAdjustments) {
          let [h, s, l] = rgbToHsl(clamp(r), clamp(g), clamp(b))
          h += editorState.hueShift

          const region = getRegionAdjustment(h, editorState)
          s = Math.max(0, Math.min(1, s * (1 + region.sat)))
          l = Math.max(0, Math.min(1, l + region.lum * 0.2))

          ;[r, g, b] = hslToRgb(h, s, l)
        }

        if (hasSharpen) {
          const sharpenAvg = (r + g + b) / 3
          const sharpenFactor = 1 + editorState.sharpen / 200
          r = clamp((r - sharpenAvg) * sharpenFactor + sharpenAvg)
          g = clamp((g - sharpenAvg) * sharpenFactor + sharpenAvg)
          b = clamp((b - sharpenAvg) * sharpenFactor + sharpenAvg)
        }

        if (hasGrain) {
          const pixelIndex = i >> 2
          const x = pixelIndex % canvas.width
          const y = (pixelIndex / canvas.width) | 0
          const noiseLutIndex = ((x * GRAIN_HASH_X_PRIME) ^ (y * GRAIN_HASH_Y_PRIME)) & (GRAIN_NOISE_LUT_SIZE - 1)
          const noise = GRAIN_NOISE_LUT[noiseLutIndex] * editorState.grain * GRAIN_INTENSITY_SCALE
          r += noise
          g += noise
          b += noise
        }

        data[i] = clamp(r)
        data[i + 1] = clamp(g)
        data[i + 2] = clamp(b)
      }

      smoothBlemishes(data, canvas.width, canvas.height, blemishes)
      applyPatchStamps(data, canvas.width, canvas.height, patches)

      if (editorState.vignette > 0) {
        const gradient = ctx.createRadialGradient(
          canvas.width / 2,
          canvas.height / 2,
          canvas.width * 0.1,
          canvas.width / 2,
          canvas.height / 2,
          canvas.width * 0.75,
        )
        gradient.addColorStop(0, 'rgba(0,0,0,0)')
        gradient.addColorStop(1, `rgba(0,0,0,${editorState.vignette / 100})`)

        ctx.putImageData(imageData, 0, 0)
        ctx.fillStyle = gradient
        ctx.fillRect(0, 0, canvas.width, canvas.height)
      } else {
        ctx.putImageData(imageData, 0, 0)
      }
    })
    return () => window.cancelAnimationFrame(frameId)
  }, [blemishes, cropState, curvePointsByTab, editorState, imageLoaded, patches])

  useEffect(() => {
    if (!imageLoaded || !photoStorageKey) return
    const payload = {
      editorState,
      curvePointsByTab,
      blemishes,
      patches,
      cropState,
      blemishSize,
      patchSize,
    }
    try {
      window.localStorage.setItem(photoStorageKey, JSON.stringify(payload))
    } catch {
      // Ignore storage errors.
    }
  }, [
    blemishSize,
    blemishes,
    cropState,
    curvePointsByTab,
    editorState,
    imageLoaded,
    patchSize,
    patches,
    photoStorageKey,
  ])

  const loadImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setNoticeMessage('Please upload an image file.')
      return
    }
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)

    image.onload = async () => {
      const sourceCanvas = sourceCanvasRef.current
      const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
      const canvas = canvasRef.current
      if (!sourceCtx || !canvas) {
        URL.revokeObjectURL(objectUrl)
        return
      }

      sourceCanvas.width = image.width
      sourceCanvas.height = image.height
      sourceCtx.drawImage(image, 0, 0)

      const maxWidth = 1280
      const scale = Math.min(1, maxWidth / image.width)
      canvas.width = Math.round(image.width * scale)
      canvas.height = Math.round(image.height * scale)
      const storageKey = await buildPhotoStorageKey(file)

      const fallbackCurvePoints = createDefaultCurvePoints()
      let restoredState = defaultState
      let restoredCurvePoints = fallbackCurvePoints
      let restoredBlemishes: BlemishSpot[] = []
      let restoredPatches: PatchStamp[] = []
      let restoredCrop: CropState = { x: 0, y: 0, width: 100, height: 100 }
      let restoredBlemishSize = 25
      let restoredPatchSize = 25
      try {
        const stored = window.localStorage.getItem(storageKey)
        if (stored) {
          const parsed = JSON.parse(stored) as {
            editorState?: EditorState
            curvePointsByTab?: Record<CurveGraphTab, CurvePoint[]>
            blemishes?: BlemishSpot[]
            patches?: PatchStamp[]
            cropState?: CropState
            blemishSize?: number
            patchSize?: number
          }
          if (parsed.editorState) restoredState = sanitizeEditorState(parsed.editorState)
          if (parsed.curvePointsByTab) restoredCurvePoints = sanitizeCurvePointsByTab(parsed.curvePointsByTab)
          restoredBlemishes = sanitizeBlemishes(parsed.blemishes)
          restoredPatches = sanitizePatches(parsed.patches)
          restoredCrop = sanitizeCropState(parsed.cropState)
          restoredBlemishSize = sanitizeNumber(parsed.blemishSize, restoredBlemishSize, 1, 100)
          restoredPatchSize = sanitizeNumber(parsed.patchSize, restoredPatchSize, 1, 100)
        }
      } catch {
        // Ignore invalid persisted drafts.
      }

      setEditorState(restoredState)
      setCurvePointsByTab(cloneCurvePoints(restoredCurvePoints))
      setBlemishes(restoredBlemishes)
      setPatches(restoredPatches)
      setCropState(restoredCrop)
      setBlemishSize(restoredBlemishSize)
      setPatchSize(restoredPatchSize)
      setHistoryState({
        entries: [
          buildSnapshot({
            editorState: restoredState,
            curvePointsByTab: restoredCurvePoints,
            blemishes: restoredBlemishes,
            patches: restoredPatches,
            cropState: restoredCrop,
            blemishSize: restoredBlemishSize,
            patchSize: restoredPatchSize,
          }),
        ],
        index: 0,
      })
      setPendingPatchSource(null)
      setPhotoStorageKey(storageKey)
      setImageLoaded(true)
      setGuideIndex(1)
      URL.revokeObjectURL(objectUrl)
    }

    image.onerror = () => {
      URL.revokeObjectURL(objectUrl)
      setNoticeMessage('Could not load image. Please choose another file.')
    }

    image.src = objectUrl
  }

  const graphPointFromEvent = (event: React.PointerEvent<SVGSVGElement>): CurvePoint | null => {
    const graph = event.currentTarget
    const rect = graph.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    const x = clamp01((event.clientX - rect.left) / rect.width)
    const y = clamp01(1 - (event.clientY - rect.top) / rect.height)
    return { x, y }
  }

  const onGraphPointerDown = (event: React.PointerEvent<SVGCircleElement>, pointIndex: number) => {
    if (pointIndex === 0 || pointIndex === curvePoints.length - 1) return
    event.preventDefault()
    event.stopPropagation()
    curveEditStartSnapshotRef.current = buildSnapshot()
    setDragPointIndex(pointIndex)
  }

  const onGraphPointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (dragPointIndex === null) return
    const point = graphPointFromEvent(event)
    if (!point) return
    const list = curvePointsByTab[curveGraphTab].slice()
    const previous = list[dragPointIndex - 1]
    const next = list[dragPointIndex + 1]
    if (!previous || !next) return
    list[dragPointIndex] = {
      x: Math.max(previous.x + CURVE_POINT_MIN_GAP, Math.min(next.x - CURVE_POINT_MIN_GAP, point.x)),
      y: point.y,
    }
    setCurvePointsByTab({ ...curvePointsByTab, [curveGraphTab]: list })
  }

  const onGraphPointerUp = () => {
    if (dragPointIndex === null) return
    setDragPointIndex(null)
    commitSnapshot(buildSnapshot())
    curveEditStartSnapshotRef.current = null
  }

  const onGraphClick = (event: React.MouseEvent<SVGSVGElement>) => {
    if (dragPointIndex !== null) return
    if (event.target instanceof SVGCircleElement) return
    const graph = event.currentTarget
    const rect = graph.getBoundingClientRect()
    const x = clamp01((event.clientX - rect.left) / rect.width)
    const y = clamp01(1 - (event.clientY - rect.top) / rect.height)
    const nextPoints = [...curvePointsByTab[curveGraphTab], { x, y }].sort((left, right) => left.x - right.x)
    const deduped = nextPoints.filter(
      (point, index, all) =>
        index === 0 || index === all.length - 1 || Math.abs(point.x - all[index - 1].x) > CURVE_POINT_MIN_GAP,
    )
    const nextCurvePointsByTab = { ...curvePointsByTab, [curveGraphTab]: deduped }
    setCurvePointsByTab(nextCurvePointsByTab)
    commitSnapshot(buildSnapshot({ curvePointsByTab: nextCurvePointsByTab }))
  }

  const onUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    loadImageFile(file)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const onDragOver = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    if (!isDragOver) setIsDragOver(true)
  }

  const onDragLeave = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
    setIsDragOver(false)
  }

  const onDrop = (event: React.DragEvent<HTMLElement>) => {
    event.preventDefault()
    setIsDragOver(false)
    const file = event.dataTransfer.files?.[0]
    if (!file) return
    loadImageFile(file)
  }

  const getCanvasPercentPoint = (
    event: Pick<React.PointerEvent<HTMLElement>, 'clientX' | 'clientY'>,
  ): { x: number; y: number } | null => {
    const canvas = canvasRef.current
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return null
    return {
      x: clamp01((event.clientX - rect.left) / rect.width) * 100,
      y: clamp01((event.clientY - rect.top) / rect.height) * 100,
    }
  }

  const beginCropInteraction = (mode: CropInteraction, x: number, y: number) => {
    if (!cropEditStartSnapshotRef.current) {
      cropEditStartSnapshotRef.current = buildSnapshot()
    }
    cropInteractionRef.current = {
      mode,
      startX: x,
      startY: y,
      startCrop: { ...cropState },
    }
    setActiveCropInteraction(mode)
  }

  const onCropOverlayPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imageLoaded || !isCropToolActive) return
    const point = getCanvasPercentPoint(event)
    if (!point) return
    event.preventDefault()
    beginCropInteraction('draw', point.x, point.y)
    setCropState({ x: point.x, y: point.y, width: 1, height: 1 })
  }

  const onCropBoxPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imageLoaded || !isCropToolActive) return
    const point = getCanvasPercentPoint(event)
    if (!point) return
    event.preventDefault()
    event.stopPropagation()
    beginCropInteraction('move', point.x, point.y)
  }

  const onCropResizeHandlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!imageLoaded || !isCropToolActive) return
    const point = getCanvasPercentPoint(event)
    if (!point) return
    event.preventDefault()
    event.stopPropagation()
    beginCropInteraction('resize', point.x, point.y)
  }

  const onCropOverlayPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const interaction = cropInteractionRef.current
    if (!interaction) return
    const point = getCanvasPercentPoint(event)
    if (!point) return
    event.preventDefault()
    const dx = point.x - interaction.startX
    const dy = point.y - interaction.startY

    if (interaction.mode === 'draw') {
      const x = Math.max(0, Math.min(interaction.startX, interaction.startX + dx))
      const y = Math.max(0, Math.min(interaction.startY, interaction.startY + dy))
      const width = Math.max(1, Math.min(100 - x, Math.abs(dx)))
      const height = Math.max(1, Math.min(100 - y, Math.abs(dy)))
      setCropState({ x, y, width, height })
      return
    }

    if (interaction.mode === 'move') {
      setCropState((prev) => ({
        ...prev,
        x: Math.max(0, Math.min(100 - prev.width, interaction.startCrop.x + dx)),
        y: Math.max(0, Math.min(100 - prev.height, interaction.startCrop.y + dy)),
      }))
      return
    }

    setCropState((prev) => ({
      ...prev,
      width: Math.max(1, Math.min(100 - prev.x, interaction.startCrop.width + dx)),
      height: Math.max(1, Math.min(100 - prev.y, interaction.startCrop.height + dy)),
    }))
  }

  const endCropInteraction = () => {
    cropInteractionRef.current = null
    if (activeCropInteraction) setActiveCropInteraction(null)
    commitSnapshot(buildSnapshot())
    cropEditStartSnapshotRef.current = null
  }

  const onCanvasClick = (event: React.MouseEvent<HTMLCanvasElement>) => {
    if (!imageLoaded || isCropToolActive || retouchMode === 'none') return
    const canvas = canvasRef.current
    if (!canvas) return
    const rect = canvas.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return
    const x = clamp01((event.clientX - rect.left) / rect.width)
    const y = clamp01((event.clientY - rect.top) / rect.height)
    if (retouchMode === 'blemish') {
      const nextBlemishes = [...blemishes, { x, y, size: blemishSize }]
      setBlemishes(nextBlemishes)
      commitSnapshot(buildSnapshot({ blemishes: nextBlemishes }))
      return
    }
    if (!pendingPatchSource) {
      setPendingPatchSource({ x, y })
      setNoticeMessage('Patch source selected. Click destination area next.')
      return
    }
    const nextPatches = [...patches, { source: pendingPatchSource, target: { x, y }, size: patchSize }]
    setPatches(nextPatches)
    setPendingPatchSource(null)
    setNoticeMessage('')
    commitSnapshot(buildSnapshot({ patches: nextPatches }))
  }

  const updateControl = (key: keyof EditorState, value: number) => {
    if (noticeMessage) setNoticeMessage('')
    const nextEditorState = { ...editorState, [key]: value }
    setEditorState(nextEditorState)
    if (!sliderEditStartSnapshotRef.current) {
      commitSnapshot(buildSnapshot({ editorState: nextEditorState }))
    }
  }

  const updateBlemishSize = (value: number) => {
    setBlemishSize(value)
    if (!sliderEditStartSnapshotRef.current) {
      commitSnapshot(buildSnapshot({ blemishSize: value }))
    }
  }

  const updatePatchSize = (value: number) => {
    setPatchSize(value)
    if (!sliderEditStartSnapshotRef.current) {
      commitSnapshot(buildSnapshot({ patchSize: value }))
    }
  }

  const resetCropSelection = () => {
    const nextCrop = { x: 0, y: 0, width: 100, height: 100 }
    setCropState(nextCrop)
    commitSnapshot(buildSnapshot({ cropState: nextCrop }))
  }

  const resetControls = () => {
    if (noticeMessage) setNoticeMessage('')
    const nextCurvePoints = createDefaultCurvePoints()
    const nextCrop = { x: 0, y: 0, width: 100, height: 100 }
    setEditorState(defaultState)
    setCurvePointsByTab(nextCurvePoints)
    setBlemishes([])
    setPatches([])
    setPendingPatchSource(null)
    setCropState(nextCrop)
    setIsCropToolActive(false)
    setActiveCropInteraction(null)
    cropInteractionRef.current = null
    setBlemishSize(25)
    setPatchSize(25)
    setGuideIndex(imageLoaded ? 1 : 0)
    if (imageLoaded) {
      commitSnapshot(
        buildSnapshot({
          editorState: defaultState,
          curvePointsByTab: nextCurvePoints,
          blemishes: [],
          patches: [],
          cropState: nextCrop,
          blemishSize: 25,
          patchSize: 25,
        }),
      )
    }
  }

  const setRetouchModeAndResetPatch = (mode: RetouchMode) => {
    setRetouchMode(mode)
    setIsCropToolActive(false)
    if (mode !== 'patch') setPendingPatchSource(null)
  }

  const toggleCropTool = () => {
    setIsCropToolActive((prev) => {
      const next = !prev
      if (next) {
        setRetouchMode('none')
        setPendingPatchSource(null)
      }
      return next
    })
  }

  const clearBlemishes = () => {
    setBlemishes([])
    commitSnapshot(buildSnapshot({ blemishes: [] }))
  }

  const clearPatches = () => {
    setPatches([])
    setPendingPatchSource(null)
    commitSnapshot(buildSnapshot({ patches: [] }))
  }

  const download = () => {
    const canvas = canvasRef.current
    if (!canvas || !imageLoaded) {
      setNoticeMessage('Please upload a photo first.')
      setGuideIndex(0)
      return
    }

    const link = document.createElement('a')
    link.href = canvas.toDataURL('image/png')
    link.download = `edited-photo-${Date.now()}.png`
    link.click()
    if (photoStorageKey) window.localStorage.removeItem(photoStorageKey)
    setNoticeMessage('Image saved. Draft cleared from browser storage for this photo.')
  }

  const nextGuide = () => setGuideIndex((prev) => (prev + 1) % guideSteps.length)
  const prevGuide = () => setGuideIndex((prev) => (prev - 1 + guideSteps.length) % guideSteps.length)

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Photo Editor Online</h1>
          <p className="subtitle">Free, fast and privacy-first photo editing in your browser.</p>
          <p className="persist-hint">
            Draft edits auto-save in your browser for this photo and are cleared when you click Save.
          </p>
        </div>
        <div className="actions">
          <label id="uploadTrigger" className="btn primary" htmlFor="imageUpload">
            Upload
          </label>
          <input id="imageUpload" ref={fileInputRef} type="file" accept="image/*" onChange={onUpload} />
          <button id="resetButton" className="btn" onClick={resetControls} type="button">
            Reset
          </button>
          <button className="btn" onClick={undo} type="button" disabled={!canUndo}>
            Undo
          </button>
          <button className="btn" onClick={redo} type="button" disabled={!canRedo}>
            Redo
          </button>
          <button id="downloadButton" className="btn success" onClick={download} type="button">
            Save
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="preview-panel card">
          <div className={`canvas-frame ${isDragOver ? 'is-drag-over' : ''}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
            <canvas
              ref={canvasRef}
              width={1280}
              height={720}
              aria-label="Photo preview canvas"
              onClick={onCanvasClick}
              style={{
                cursor:
                  imageLoaded && (retouchMode !== 'none' || isCropToolActive)
                    ? isCropToolActive && activeCropInteraction === 'move'
                      ? 'move'
                      : 'crosshair'
                    : 'default',
              }}
            />
            {imageLoaded && isCropToolActive && (
              <div
                className="crop-overlay is-active"
                onPointerDown={onCropOverlayPointerDown}
                onPointerMove={onCropOverlayPointerMove}
                onPointerUp={endCropInteraction}
                onPointerLeave={endCropInteraction}
                aria-hidden="true"
              >
                <div
                  className="crop-box"
                  style={{
                    left: `${cropState.x}%`,
                    top: `${cropState.y}%`,
                    width: `${cropState.width}%`,
                    height: `${cropState.height}%`,
                  }}
                  onPointerDown={onCropBoxPointerDown}
                >
                  <div className="crop-resize-handle" onPointerDown={onCropResizeHandlePointerDown} />
                </div>
              </div>
            )}
            {imageLoaded && (
              <div className="retouch-overlay" aria-hidden="true">
                {blemishes.map((spot, index) => (
                  <div
                    key={`blemish-${index}`}
                    className="retouch-marker blemish"
                    style={{
                      left: `${spot.x * 100}%`,
                      top: `${spot.y * 100}%`,
                      width: `${Math.max(8, spot.size)}px`,
                      height: `${Math.max(8, spot.size)}px`,
                    }}
                  />
                ))}
                {patches.map((patch, index) => (
                  <div key={`patch-${index}`}>
                    <div
                      className="retouch-marker patch-source"
                      style={{ left: `${patch.source.x * 100}%`, top: `${patch.source.y * 100}%` }}
                    />
                    <div
                      className="retouch-marker patch-target"
                      style={{ left: `${patch.target.x * 100}%`, top: `${patch.target.y * 100}%` }}
                    />
                  </div>
                ))}
                {pendingPatchSource && (
                  <div
                    className="retouch-marker patch-source pending"
                    style={{ left: `${pendingPatchSource.x * 100}%`, top: `${pendingPatchSource.y * 100}%` }}
                  />
                )}
              </div>
            )}
            {!imageLoaded && (
              <div className="empty-state">
                <h2>Start with a photo</h2>
                <p>Upload or drag and drop an image to begin making adjustments.</p>
              </div>
            )}
          </div>
          <div className="guide-strip" aria-live="polite">
            {noticeMessage || currentGuide.text}
          </div>
        </section>

        <aside className="controls-panel card desktop-controls">
          <details open id="basicSection">
            <summary>Basic Adjustments</summary>
            <div className="control-grid">{renderControlRows(controlGroups.basicControls)}</div>
          </details>

          <details id="curvesSection">
            <summary>Curves</summary>
            <div className="curves-view-toggle" role="tablist" aria-label="Curves view mode">
              <button
                type="button"
                role="tab"
                aria-selected={curvesViewMode === 'sliders'}
                className={`mini-tab ${curvesViewMode === 'sliders' ? 'active' : ''}`}
                onClick={() => setCurvesViewMode('sliders')}
              >
                Sliders
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={curvesViewMode === 'graph'}
                className={`mini-tab ${curvesViewMode === 'graph' ? 'active' : ''}`}
                onClick={() => setCurvesViewMode('graph')}
              >
                Graph
              </button>
            </div>
            {curvesViewMode === 'sliders' ? (
              <div className="control-grid">{renderControlRows(controlGroups.curvesControls)}</div>
            ) : (
              <div className="curves-graph-wrap">
                <div className="curves-tabs" role="tablist" aria-label="Curve channel tabs">
                  {curveGraphTabs.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={curveGraphTab === tab.key}
                      className={`mini-tab ${curveGraphTab === tab.key ? 'active' : ''}`}
                      onClick={() => setCurveGraphTab(tab.key)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <svg
                  className="curve-graph"
                  viewBox="0 0 100 100"
                  aria-label={`${curveGraphTab} curve graph`}
                  onClick={onGraphClick}
                  onPointerMove={onGraphPointerMove}
                  onPointerUp={onGraphPointerUp}
                  onPointerLeave={onGraphPointerUp}
                >
                  <rect x="0" y="0" width="100" height="100" fill="transparent" />
                  <line x1="0" y1="100" x2="100" y2="0" className="curve-graph-base" />
                  <path
                    d={curvePath}
                    className="curve-graph-line"
                    style={{ color: curveGraphTabColors[curveGraphTab] }}
                  />
                  {curvePoints.map((point, index) => (
                    <circle
                      key={`${curveGraphTab}-${index}`}
                      cx={point.x * 100}
                      cy={100 - point.y * 100}
                      r={index === 0 || index === curvePoints.length - 1 ? 1.2 : 1.8}
                      className="curve-point"
                      onPointerDown={(event) => onGraphPointerDown(event, index)}
                    />
                  ))}
                </svg>
                <p className="graph-help">Click to add curve points. Drag points to shape the curve.</p>
                <div className="control-grid">
                  {renderControlRows(curveControls, 'graph-')}
                </div>
              </div>
            )}
          </details>

          <details id="hslSection">
            <summary>HSL</summary>
            <div className="control-grid">{renderControlRows(controlGroups.hslControls)}</div>
          </details>

          <details>
            <summary>Creative Effects</summary>
            <div className="control-grid">{renderControlRows(controlGroups.effectsControls)}</div>
          </details>

          <details id="cropSection">
            <summary>Crop</summary>
            <div className="control-grid">
              <p className="graph-help">
                Enable crop mode, then drag on the image to draw the crop area. Drag inside the box to move it,
                or drag the corner handle to resize.
              </p>
              <div className="retouch-actions">
                <button id="cropToolButton" className="btn primary" type="button" onClick={toggleCropTool}>
                  {isCropToolActive ? 'Done Cropping' : 'Start Crop Selection'}
                </button>
                <button className="btn" type="button" onClick={resetCropSelection}>
                  Reset Crop
                </button>
              </div>
              <p className="graph-help">
                Selection: x {Math.round(cropState.x)}%, y {Math.round(cropState.y)}%, w{' '}
                {Math.round(cropState.width)}%, h {Math.round(cropState.height)}%
              </p>
            </div>
          </details>

          <details id="retouchSection">
            <summary>Retouch (Blemish / Patch)</summary>
            <div className="control-grid">
              {renderRetouchModeButtons()}
              <div className="control-row">
                <label htmlFor="blemishSize">Blemish Size</label>
                <strong>{blemishSize}</strong>
                <input
                  id="blemishSize"
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={blemishSize}
                  onChange={(event) => updateBlemishSize(Number(event.target.value))}
                  onPointerDown={beginSliderEdit}
                  onPointerUp={endSliderEdit}
                  onPointerCancel={endSliderEdit}
                />
              </div>
              <div className="control-row">
                <label htmlFor="patchSize">Patch Size</label>
                <strong>{patchSize}</strong>
                <input
                  id="patchSize"
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  value={patchSize}
                  onChange={(event) => updatePatchSize(Number(event.target.value))}
                  onPointerDown={beginSliderEdit}
                  onPointerUp={endSliderEdit}
                  onPointerCancel={endSliderEdit}
                />
              </div>
              <p className="graph-help">
                Select blemish or patch mode, then click directly on the image. Patch mode uses two clicks:
                source area first, then destination area.
              </p>
              <div className="retouch-actions">
                <button className="btn" type="button" onClick={clearBlemishes}>
                  Clear Blemishes ({blemishes.length})
                </button>
                <button className="btn" type="button" onClick={clearPatches}>
                  Clear Patches ({patches.length})
                </button>
              </div>
            </div>
          </details>

          <section className="guide-panel">
            <h2>Guided Editing</h2>
            <p>{currentGuide.text}</p>
            <div className="guide-actions">
              <button className="btn" type="button" onClick={prevGuide}>
                Back
              </button>
              <button className="btn primary" type="button" onClick={nextGuide}>
                Next
              </button>
            </div>
          </section>
        </aside>

        <section className="mobile-editor" aria-label="Mobile edit tabs">
          <div className="mobile-tab-strip" role="tablist" aria-label="Edit categories">
            {(
              [
                ['adjustments', 'Adjust'],
                ['curves', 'Curves'],
                ['hsl', 'HSL'],
                ['effects', 'Effects'],
                ['crop', 'Crop'],
                ['retouch', 'Retouch'],
              ] as [MobileEditorTab, string][]
            ).map(([tab, label]) => (
              <button
                key={tab}
                className={`mini-tab ${mobileEditorTab === tab ? 'active' : ''}`}
                type="button"
                role="tab"
                aria-selected={mobileEditorTab === tab}
                onClick={() => {
                  setMobileEditorTab(tab)
                  setIsMobileSheetOpen(true)
                }}
              >
                {label}
              </button>
            ))}
            <button className="mini-tab" type="button" onClick={() => setIsMobileSheetOpen((prev) => !prev)}>
              {isMobileSheetOpen ? 'Hide' : 'Show'}
            </button>
          </div>

          {isMobileSheetOpen && (
            <div
              className={`mobile-sheet card ${
                mobileEditorTab === 'curves' || mobileEditorTab === 'hsl' ? 'mobile-sheet-translucent' : ''
              }`}
            >
              {mobileEditorTab === 'adjustments' && (
                <>
                  <h2>Adjustments</h2>
                  <div className="control-grid">{renderControlRows(controlGroups.basicControls, 'm-')}</div>
                </>
              )}
              {mobileEditorTab === 'curves' && (
                <>
                  <h2>Curves</h2>
                  <div className="curves-tabs" role="tablist" aria-label="Curve channel tabs">
                    {curveGraphTabs.map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={curveGraphTab === tab.key}
                        className={`mini-tab ${curveGraphTab === tab.key ? 'active' : ''}`}
                        onClick={() => setCurveGraphTab(tab.key)}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                  <svg
                    className="curve-graph"
                    viewBox="0 0 100 100"
                    aria-label={`${curveGraphTab} curve graph`}
                    onClick={onGraphClick}
                    onPointerMove={onGraphPointerMove}
                    onPointerUp={onGraphPointerUp}
                    onPointerLeave={onGraphPointerUp}
                  >
                    <rect x="0" y="0" width="100" height="100" fill="transparent" />
                    <line x1="0" y1="100" x2="100" y2="0" className="curve-graph-base" />
                    <path d={curvePath} className="curve-graph-line" style={{ color: curveGraphTabColors[curveGraphTab] }} />
                    {curvePoints.map((point, index) => (
                      <circle
                        key={`mobile-${curveGraphTab}-${index}`}
                        cx={point.x * 100}
                        cy={100 - point.y * 100}
                        r={index === 0 || index === curvePoints.length - 1 ? 1.2 : 1.8}
                        className="curve-point"
                        onPointerDown={(event) => onGraphPointerDown(event, index)}
                      />
                    ))}
                  </svg>
                  <div className="control-grid">{renderControlRows(curveControls, 'm-graph-')}</div>
                </>
              )}
              {mobileEditorTab === 'hsl' && (
                <>
                  <h2>HSL</h2>
                  <div className="control-grid">{renderControlRows(controlGroups.hslControls, 'm-')}</div>
                </>
              )}
              {mobileEditorTab === 'effects' && (
                <>
                  <h2>Effects</h2>
                  <div className="control-grid">{renderControlRows(controlGroups.effectsControls, 'm-')}</div>
                </>
              )}
              {mobileEditorTab === 'crop' && (
                <>
                  <h2>Crop</h2>
                  <div className="control-grid">
                    <p className="graph-help">Use Start Crop Selection, then drag on the image to pick the crop area.</p>
                    <div className="retouch-actions">
                      <button className="btn primary" type="button" onClick={toggleCropTool}>
                        {isCropToolActive ? 'Done Cropping' : 'Start Crop Selection'}
                      </button>
                      <button
                        className="btn"
                        type="button"
                        onClick={resetCropSelection}
                      >
                        Reset Crop
                      </button>
                    </div>
                    <p className="graph-help">
                      Selection: x {Math.round(cropState.x)}%, y {Math.round(cropState.y)}%, w{' '}
                      {Math.round(cropState.width)}%, h {Math.round(cropState.height)}%
                    </p>
                  </div>
                </>
              )}
              {mobileEditorTab === 'retouch' && (
                <>
                  <h2>Retouch</h2>
                  <div className="control-grid">
                    {renderRetouchModeButtons()}
                    <div className="control-row">
                      <label htmlFor="m-blemishSize">Blemish Size</label>
                      <strong>{blemishSize}</strong>
                      <input
                        id="m-blemishSize"
                        type="range"
                        min={1}
                        max={100}
                        step={1}
                        value={blemishSize}
                        onChange={(event) => updateBlemishSize(Number(event.target.value))}
                        onPointerDown={beginSliderEdit}
                        onPointerUp={endSliderEdit}
                        onPointerCancel={endSliderEdit}
                      />
                    </div>
                    <div className="control-row">
                      <label htmlFor="m-patchSize">Patch Size</label>
                      <strong>{patchSize}</strong>
                      <input
                        id="m-patchSize"
                        type="range"
                        min={1}
                        max={100}
                        step={1}
                        value={patchSize}
                        onChange={(event) => updatePatchSize(Number(event.target.value))}
                        onPointerDown={beginSliderEdit}
                        onPointerUp={endSliderEdit}
                        onPointerCancel={endSliderEdit}
                      />
                    </div>
                    <div className="retouch-actions">
                      <button className="btn" type="button" onClick={clearBlemishes}>
                        Clear Blemishes ({blemishes.length})
                      </button>
                      <button className="btn" type="button" onClick={clearPatches}>
                        Clear Patches ({patches.length})
                      </button>
                    </div>
                    <p className="graph-help">
                      Tap directly on the photo to select blemish/patch areas. Patch requires source then
                      destination taps.
                    </p>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
      </main>
      <footer className="created-by">
        Created by{' '}
        <a href="https://github.com/fury-r" target="_blank" rel="noreferrer">
          fury-r
        </a>
      </footer>
    </div>
  )
}

export default App
