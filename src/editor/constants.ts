import type { ControlConfig, CurveGraphTab, EditorState, GuideStep } from './types'

export const controlGroups: Record<string, ControlConfig[]> = {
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

export const defaultState: EditorState = {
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

export const guideSteps: GuideStep[] = [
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

export const CURVE_SCALE = {
  shadows: 180,
  midtones: 160,
  highlights: 180,
}

export const GRAIN_INTENSITY_SCALE = 0.9
// Keep this a power of two because we wrap hash indices with `& (GRAIN_NOISE_LUT_SIZE - 1)`.
export const GRAIN_NOISE_LUT_SIZE = 1024
export const GRAIN_HASH_X_PRIME = 73856093
export const GRAIN_HASH_Y_PRIME = 19349663
export const GRAIN_NOISE_LUT = new Float32Array(GRAIN_NOISE_LUT_SIZE)
for (let index = 0; index < GRAIN_NOISE_LUT_SIZE; index += 1) {
  GRAIN_NOISE_LUT[index] = Math.random() - 0.5
}

export const MAX_EDIT_HISTORY = 100
export const CURVE_GRAPH_SAMPLES = 32
export const CURVE_POINT_MIN_GAP = 0.02
export const BLEMISH_RADIUS_SCALE = 0.1
export const PATCH_SIZE_SCALE = 0.08
export const STORAGE_KEY_PREFIX = 'photo-editor:draft:'

export const curveGraphTabs: { key: CurveGraphTab; label: string; color: string }[] = [
  { key: 'master', label: 'Master', color: '#e5e7eb' },
  { key: 'red', label: 'R', color: '#ef4444' },
  { key: 'green', label: 'G', color: '#22c55e' },
  { key: 'blue', label: 'B', color: '#3b82f6' },
]

export const curveGraphTabColors = Object.fromEntries(
  curveGraphTabs.map((tab) => [tab.key, tab.color]),
) as Record<CurveGraphTab, string>
