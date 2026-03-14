export type EditorState = {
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

export type ControlConfig = {
  key: keyof EditorState
  label: string
  min: number
  max: number
  step: number
}

export type GuideStep = {
  text: string
  focus: string
}

export type CurvesViewMode = 'sliders' | 'graph'
export type CurveGraphTab = 'master' | 'red' | 'green' | 'blue'
export type RetouchMode = 'none' | 'blemish' | 'patch'
export type MobileEditorTab = 'adjustments' | 'curves' | 'hsl' | 'effects' | 'crop' | 'retouch'

export type CurvePoint = {
  x: number
  y: number
}

export type CropState = {
  x: number
  y: number
  width: number
  height: number
}

export type BlemishSpot = {
  x: number
  y: number
  size: number
}

export type PatchStamp = {
  source: { x: number; y: number }
  target: { x: number; y: number }
  size: number
}

export type CropInteraction = 'draw' | 'move' | 'resize'

export type EditSnapshot = {
  editorState: EditorState
  curvePointsByTab: Record<CurveGraphTab, CurvePoint[]>
  blemishes: BlemishSpot[]
  patches: PatchStamp[]
  cropState: CropState
  blemishSize: number
  patchSize: number
}
