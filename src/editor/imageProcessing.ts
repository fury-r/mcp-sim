import {
  BLEMISH_RADIUS_SCALE,
  GRAIN_HASH_X_PRIME,
  GRAIN_HASH_Y_PRIME,
  GRAIN_INTENSITY_SCALE,
  GRAIN_NOISE_LUT,
  GRAIN_NOISE_LUT_SIZE,
  PATCH_SIZE_SCALE,
} from './constants'
import type { BlemishSpot, CropState, CurveGraphTab, CurvePoint, EditorState, PatchStamp } from './types'
import { applyCurve, applyCurvePoints, clamp, clamp01, getRegionAdjustment, hslToRgb, isIdentityCurve, rgbToHsl } from './utils'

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

type ProcessImageFrameArgs = {
  canvas: HTMLCanvasElement
  sourceCanvas: HTMLCanvasElement
  editorState: EditorState
  curvePointsByTab: Record<CurveGraphTab, CurvePoint[]>
  cropState: CropState
  blemishes: BlemishSpot[]
  patches: PatchStamp[]
}

export function processImageFrame({
  canvas,
  sourceCanvas,
  editorState,
  curvePointsByTab,
  cropState,
  blemishes,
  patches,
}: ProcessImageFrameArgs): void {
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
}
