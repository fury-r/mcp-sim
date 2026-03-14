import { useEffect, useMemo, useRef, useState } from 'react'
import './App.css'

import {
  CURVE_POINT_MIN_GAP,
  MAX_EDIT_HISTORY,
  controlGroups,
  curveGraphTabColors,
  curveGraphTabs,
  defaultState,
  guideSteps,
} from './editor/constants'
import { processImageFrame } from './editor/imageProcessing'
import type {
  BlemishSpot,
  CropInteraction,
  CropState,
  CurveGraphTab,
  CurvePoint,
  CurvesViewMode,
  EditSnapshot,
  EditorState,
  MobileEditorTab,
  RetouchMode,
  ControlConfig,
  PatchStamp,
} from './editor/types'
import {
  buildCurvePath,
  buildPhotoStorageKey,
  clamp01,
  cloneCurvePoints,
  createDefaultCurvePoints,
  dedupeCurvePoints,
  getCurveControlsForTab,
  getCurveGraphValues,
  sanitizeBlemishes,
  sanitizeCropState,
  sanitizeCurvePointsByTab,
  sanitizeEditorState,
  sanitizeNumber,
  sanitizePatches,
} from './editor/utils'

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

      processImageFrame({
        canvas,
        sourceCanvas,
        editorState,
        curvePointsByTab,
        cropState,
        blemishes,
        patches,
      })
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
    const deduped = dedupeCurvePoints(nextPoints)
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
