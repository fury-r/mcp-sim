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
    text: '1/5 Upload your photo. All processing runs fully in your browser.',
    focus: 'uploadTrigger',
  },
  {
    text: '2/5 Use Basic Adjustments for exposure, contrast, and white balance.',
    focus: 'basicSection',
  },
  {
    text: '3/5 Refine tones using Curves controls for shadows, midtones, and highlights.',
    focus: 'curvesSection',
  },
  {
    text: '4/5 Use HSL to target specific colors while keeping other regions untouched.',
    focus: 'hslSection',
  },
  {
    text: '5/5 Add creative effects, then download your final edited image.',
    focus: 'downloadButton',
  },
]

const CURVE_SCALE = {
  shadows: 180,
  midtones: 160,
  highlights: 180,
}

const GRAIN_INTENSITY_SCALE = 0.9
const CURVE_GRAPH_SAMPLES = 32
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

function buildCurvePath(shadows: number, midtones: number, highlights: number): string {
  const points: string[] = []
  for (let i = 0; i <= CURVE_GRAPH_SAMPLES; i += 1) {
    const ratio = i / CURVE_GRAPH_SAMPLES
    const input = ratio * 255
    const output = applyCurve(input, shadows, midtones, highlights)
    const x = ratio * 100
    const y = 100 - (output / 255) * 100
    points.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(2)} ${y.toFixed(2)}`)
  }
  return points.join(' ')
}

function getCurveControlsForTab(tab: CurveGraphTab): ControlConfig[] {
  if (tab === 'master') return controlGroups.curvesControls.slice(0, 3)
  const controlKey: keyof EditorState =
    tab === 'red' ? 'curveRed' : tab === 'green' ? 'curveGreen' : 'curveBlue'
  return controlGroups.curvesControls.filter((control) => control.key === controlKey)
}

function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const sourceCanvasRef = useRef<HTMLCanvasElement>(document.createElement('canvas'))
  const [editorState, setEditorState] = useState<EditorState>(defaultState)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [guideIndex, setGuideIndex] = useState(0)
  const [noticeMessage, setNoticeMessage] = useState('')
  const [curvesViewMode, setCurvesViewMode] = useState<CurvesViewMode>('sliders')
  const [curveGraphTab, setCurveGraphTab] = useState<CurveGraphTab>('master')
  const [isDragOver, setIsDragOver] = useState(false)

  const currentGuide = useMemo(() => guideSteps[guideIndex], [guideIndex])
  const [curveShadows, curveMidtones, curveHighlights] = useMemo(
    () => getCurveGraphValues(curveGraphTab, editorState),
    [curveGraphTab, editorState],
  )
  const curvePath = useMemo(
    () => buildCurvePath(curveShadows, curveMidtones, curveHighlights),
    [curveShadows, curveMidtones, curveHighlights],
  )
  const curveControls = useMemo(() => getCurveControlsForTab(curveGraphTab), [curveGraphTab])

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

    const canvas = canvasRef.current
    const sourceCanvas = sourceCanvasRef.current
    if (!canvas) return

    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true })
    if (!ctx || !sourceCtx) return

    ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height)
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height)
    const data = imageData.data

    const exposureFactor = Math.pow(2, editorState.exposure / 100)
    const contrastFactor = (259 * (editorState.contrast + 255)) / (255 * (259 - editorState.contrast))
    const saturationFactor = 1 + editorState.saturation / 100

    for (let i = 0; i < data.length; i += 4) {
      let r = data[i] * exposureFactor
      let g = data[i + 1] * exposureFactor
      let b = data[i + 2] * exposureFactor

      r += editorState.brightness
      g += editorState.brightness
      b += editorState.brightness

      r = contrastFactor * (r - 128) + 128
      g = contrastFactor * (g - 128) + 128
      b = contrastFactor * (b - 128) + 128

      r += editorState.temperature * 0.55
      b -= editorState.temperature * 0.55
      g += editorState.tint * 0.3

      const avg = (r + g + b) / 3
      r = avg + (r - avg) * saturationFactor
      g = avg + (g - avg) * saturationFactor
      b = avg + (b - avg) * saturationFactor

      r = applyCurve(r, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)
      g = applyCurve(g, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)
      b = applyCurve(b, editorState.curveShadows, editorState.curveMidtones, editorState.curveHighlights)

      r = applyCurve(r, editorState.curveRed, editorState.curveRed, editorState.curveRed)
      g = applyCurve(g, editorState.curveGreen, editorState.curveGreen, editorState.curveGreen)
      b = applyCurve(b, editorState.curveBlue, editorState.curveBlue, editorState.curveBlue)

      let [h, s, l] = rgbToHsl(clamp(r), clamp(g), clamp(b))
      h += editorState.hueShift

      const region = getRegionAdjustment(h, editorState)
      s = Math.max(0, Math.min(1, s * (1 + region.sat)))
      l = Math.max(0, Math.min(1, l + region.lum * 0.2))

      ;[r, g, b] = hslToRgb(h, s, l)

      if (editorState.sharpen > 0) {
        const sharpenAvg = (r + g + b) / 3
        const sharpenFactor = 1 + editorState.sharpen / 200
        r = clamp((r - sharpenAvg) * sharpenFactor + sharpenAvg)
        g = clamp((g - sharpenAvg) * sharpenFactor + sharpenAvg)
        b = clamp((b - sharpenAvg) * sharpenFactor + sharpenAvg)
      }

      if (editorState.grain > 0) {
        const noise = (Math.random() - 0.5) * editorState.grain * GRAIN_INTENSITY_SCALE
        r += noise
        g += noise
        b += noise
      }

      data[i] = clamp(r)
      data[i + 1] = clamp(g)
      data[i + 2] = clamp(b)
    }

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
  }, [editorState, imageLoaded])

  const loadImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setNoticeMessage('Please upload an image file.')
      return
    }
    const image = new Image()
    const objectUrl = URL.createObjectURL(file)

    image.onload = () => {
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

  const onUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return
    loadImageFile(file)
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

  const updateControl = (key: keyof EditorState, value: number) => {
    if (noticeMessage) setNoticeMessage('')
    setEditorState((prev) => ({ ...prev, [key]: value }))
  }

  const resetControls = () => {
    if (noticeMessage) setNoticeMessage('')
    setEditorState(defaultState)
    setGuideIndex(imageLoaded ? 1 : 0)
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
  }

  const nextGuide = () => setGuideIndex((prev) => (prev + 1) % guideSteps.length)
  const prevGuide = () => setGuideIndex((prev) => (prev - 1 + guideSteps.length) % guideSteps.length)

  return (
    <div className="app-shell">
      <header className="topbar">
        <div>
          <h1>Photo Editor</h1>
          <p className="subtitle">React + TypeScript. Fully client-side for privacy and speed.</p>
        </div>
        <div className="actions">
          <label id="uploadTrigger" className="btn primary" htmlFor="imageUpload">
            Upload
          </label>
          <input id="imageUpload" type="file" accept="image/*" onChange={onUpload} />
          <button id="resetButton" className="btn" onClick={resetControls} type="button">
            Reset
          </button>
          <button id="downloadButton" className="btn success" onClick={download} type="button">
            Download
          </button>
        </div>
      </header>

      <main className="workspace">
        <section className="preview-panel card">
          <div className={`canvas-frame ${isDragOver ? 'is-drag-over' : ''}`} onDragOver={onDragOver} onDragLeave={onDragLeave} onDrop={onDrop}>
            <canvas ref={canvasRef} width={1280} height={720} aria-label="Photo preview canvas" />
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

        <aside className="controls-panel card">
          <details open id="basicSection">
            <summary>Basic Adjustments</summary>
            <div className="control-grid">
              {controlGroups.basicControls.map((control) => (
                <div className="control-row" key={control.key}>
                  <label htmlFor={control.key}>{control.label}</label>
                  <strong>{editorState[control.key]}</strong>
                  <input
                    id={control.key}
                    type="range"
                    min={control.min}
                    max={control.max}
                    step={control.step}
                    value={editorState[control.key]}
                    onChange={(event) => updateControl(control.key, Number(event.target.value))}
                  />
                </div>
              ))}
            </div>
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
              <div className="control-grid">
                {controlGroups.curvesControls.map((control) => (
                  <div className="control-row" key={control.key}>
                    <label htmlFor={control.key}>{control.label}</label>
                    <strong>{editorState[control.key]}</strong>
                    <input
                      id={control.key}
                      type="range"
                      min={control.min}
                      max={control.max}
                      step={control.step}
                      value={editorState[control.key]}
                      onChange={(event) => updateControl(control.key, Number(event.target.value))}
                    />
                  </div>
                ))}
              </div>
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
                <svg className="curve-graph" viewBox="0 0 100 100" aria-label={`${curveGraphTab} curve graph`}>
                  <line x1="0" y1="100" x2="100" y2="0" className="curve-graph-base" />
                  <path d={curvePath} className="curve-graph-line" style={{ color: curveGraphTabColors[curveGraphTab] }} />
                </svg>
                <div className="control-grid">
                  {curveControls.map((control) => (
                    <div className="control-row" key={control.key}>
                      <label htmlFor={`graph-${control.key}`}>{control.label}</label>
                      <strong>{editorState[control.key]}</strong>
                      <input
                        id={`graph-${control.key}`}
                        type="range"
                        min={control.min}
                        max={control.max}
                        step={control.step}
                        value={editorState[control.key]}
                        onChange={(event) => updateControl(control.key, Number(event.target.value))}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </details>

          <details id="hslSection">
            <summary>HSL</summary>
            <div className="control-grid">
              {controlGroups.hslControls.map((control) => (
                <div className="control-row" key={control.key}>
                  <label htmlFor={control.key}>{control.label}</label>
                  <strong>{editorState[control.key]}</strong>
                  <input
                    id={control.key}
                    type="range"
                    min={control.min}
                    max={control.max}
                    step={control.step}
                    value={editorState[control.key]}
                    onChange={(event) => updateControl(control.key, Number(event.target.value))}
                  />
                </div>
              ))}
            </div>
          </details>

          <details>
            <summary>Creative Effects</summary>
            <div className="control-grid">
              {controlGroups.effectsControls.map((control) => (
                <div className="control-row" key={control.key}>
                  <label htmlFor={control.key}>{control.label}</label>
                  <strong>{editorState[control.key]}</strong>
                  <input
                    id={control.key}
                    type="range"
                    min={control.min}
                    max={control.max}
                    step={control.step}
                    value={editorState[control.key]}
                    onChange={(event) => updateControl(control.key, Number(event.target.value))}
                  />
                </div>
              ))}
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
      </main>
    </div>
  )
}

export default App
