const canvas = document.getElementById('editorCanvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const sourceCanvas = document.createElement('canvas');
const sourceCtx = sourceCanvas.getContext('2d', { willReadFrequently: true });

const emptyState = document.getElementById('emptyState');
const uploadInput = document.getElementById('imageUpload');
const resetButton = document.getElementById('resetButton');
const downloadButton = document.getElementById('downloadButton');
const guideText = document.getElementById('guideText');
const guideStrip = document.getElementById('guideStrip');

const controlGroups = {
  basicControls: [
    { key: 'exposure', label: 'Exposure', min: -100, max: 100, step: 1 },
    { key: 'brightness', label: 'Brightness', min: -100, max: 100, step: 1 },
    { key: 'contrast', label: 'Contrast', min: -100, max: 100, step: 1 },
    { key: 'saturation', label: 'Saturation', min: -100, max: 100, step: 1 },
    { key: 'temperature', label: 'Temperature', min: -100, max: 100, step: 1 },
    { key: 'tint', label: 'Tint', min: -100, max: 100, step: 1 }
  ],
  curvesControls: [
    { key: 'curveShadows', label: 'Master Shadows', min: -100, max: 100, step: 1 },
    { key: 'curveMidtones', label: 'Master Midtones', min: -100, max: 100, step: 1 },
    { key: 'curveHighlights', label: 'Master Highlights', min: -100, max: 100, step: 1 },
    { key: 'curveRed', label: 'Red Channel', min: -100, max: 100, step: 1 },
    { key: 'curveGreen', label: 'Green Channel', min: -100, max: 100, step: 1 },
    { key: 'curveBlue', label: 'Blue Channel', min: -100, max: 100, step: 1 }
  ],
  hslControls: [
    { key: 'hueShift', label: 'Hue Shift', min: -180, max: 180, step: 1 },
    { key: 'redSat', label: 'Red Saturation', min: -100, max: 100, step: 1 },
    { key: 'greenSat', label: 'Green Saturation', min: -100, max: 100, step: 1 },
    { key: 'blueSat', label: 'Blue Saturation', min: -100, max: 100, step: 1 },
    { key: 'redLum', label: 'Red Luminance', min: -100, max: 100, step: 1 },
    { key: 'greenLum', label: 'Green Luminance', min: -100, max: 100, step: 1 },
    { key: 'blueLum', label: 'Blue Luminance', min: -100, max: 100, step: 1 }
  ],
  effectsControls: [
    { key: 'vignette', label: 'Vignette', min: 0, max: 100, step: 1 },
    { key: 'grain', label: 'Grain', min: 0, max: 100, step: 1 },
    { key: 'sharpen', label: 'Sharpen', min: 0, max: 100, step: 1 }
  ]
};

const defaultState = Object.fromEntries(
  Object.values(controlGroups)
    .flat()
    .map((control) => [control.key, 0])
);

let state = { ...defaultState };
let imageLoaded = false;
const CONTRAST_BOUNDS = { min: -100, max: 100 };
const CURVE_SCALE = {
  // Tone-region weighting used for a smooth S-curve response.
  shadows: 180,
  midtones: 160,
  highlights: 180
};
const GRAIN_INTENSITY_SCALE = 0.9;

const guideSteps = [
  {
    text: '1/5 Upload your photo. This editor works fully on-device for privacy and speed.',
    focus: 'uploadTrigger'
  },
  {
    text: '2/5 Start with Basic Adjustments for exposure, contrast, white balance and saturation.',
    focus: 'basicSection'
  },
  {
    text: '3/5 Refine tones with Curves to shape shadows, midtones and highlights.',
    focus: 'curvesSection'
  },
  {
    text: '4/5 Use HSL to target colors (red/green/blue) independently without affecting the entire image.',
    focus: 'hslSection'
  },
  {
    text: '5/5 Add creative effects then export with Download when the preview looks right.',
    focus: 'downloadButton'
  }
];

let currentGuideIndex = 0;

function buildControls() {
  Object.entries(controlGroups).forEach(([containerId, controls]) => {
    const container = document.getElementById(containerId);
    controls.forEach((control) => {
      const row = document.createElement('div');
      row.className = 'control-row';

      const label = document.createElement('label');
      label.htmlFor = control.key;
      label.textContent = control.label;

      const valueText = document.createElement('strong');
      valueText.id = `${control.key}Value`;
      valueText.textContent = '0';

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.id = control.key;
      slider.min = String(control.min);
      slider.max = String(control.max);
      slider.step = String(control.step);
      slider.value = '0';
      slider.addEventListener('input', (event) => {
        const value = Number(event.target.value);
        state[control.key] = value;
        valueText.textContent = String(value);
        renderImage();
      });

      row.append(label, valueText, slider);
      container.appendChild(row);
    });
  });
}

function clamp(value) {
  return Math.max(0, Math.min(255, value));
}

function applyCurve(value, shadows, mids, highlights) {
  const x = value / 255;
  const s = shadows / CURVE_SCALE.shadows;
  const m = mids / CURVE_SCALE.midtones;
  const h = highlights / CURVE_SCALE.highlights;
  const curved = x + s * (1 - x) ** 2 + m * 4 * x * (1 - x) + h * x ** 2;
  return clamp(Math.round(curved * 255));
}

function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h;
  let s;
  const l = (max + min) / 2;

  if (max === min) {
    h = s = 0;
  } else {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
    }

    h /= 6;
  }

  return [h * 360, s, l];
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const hueNorm = hue / 360;

  if (s === 0) {
    const value = Math.round(l * 255);
    return [value, value, value];
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  const hueToChannel = (t) => {
    let wrapped = t;
    if (wrapped < 0) wrapped += 1;
    if (wrapped > 1) wrapped -= 1;

    if (wrapped < 1 / 6) return p + (q - p) * 6 * wrapped;
    if (wrapped < 1 / 2) return q;
    if (wrapped < 2 / 3) return p + (q - p) * (2 / 3 - wrapped) * 6;
    return p;
  };

  return [
    Math.round(hueToChannel(hueNorm + 1 / 3) * 255),
    Math.round(hueToChannel(hueNorm) * 255),
    Math.round(hueToChannel(hueNorm - 1 / 3) * 255)
  ];
}

function getRegionAdjustment(hue) {
  if (hue < 60 || hue >= 300) {
    return [state.redSat / 100, state.redLum / 100];
  }
  if (hue < 180) {
    return [state.greenSat / 100, state.greenLum / 100];
  }
  return [state.blueSat / 100, state.blueLum / 100];
}

function renderImage() {
  if (!imageLoaded) {
    return;
  }

  ctx.drawImage(sourceCanvas, 0, 0, canvas.width, canvas.height);
  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imageData.data;

  const exposureFactor = Math.pow(2, state.exposure / 100);
  const safeContrast = Math.max(CONTRAST_BOUNDS.min, Math.min(CONTRAST_BOUNDS.max, state.contrast));
  const contrastDenominator = 255 * (259 - safeContrast);
  const contrastFactor =
    contrastDenominator === 0 ? 1 : (259 * (safeContrast + 255)) / contrastDenominator;
  const satFactor = 1 + state.saturation / 100;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i] * exposureFactor;
    let g = data[i + 1] * exposureFactor;
    let b = data[i + 2] * exposureFactor;

    r += state.brightness;
    g += state.brightness;
    b += state.brightness;

    r = contrastFactor * (r - 128) + 128;
    g = contrastFactor * (g - 128) + 128;
    b = contrastFactor * (b - 128) + 128;

    r += state.temperature * 0.55;
    b -= state.temperature * 0.55;
    g += state.tint * 0.3;

    const avg = (r + g + b) / 3;
    r = avg + (r - avg) * satFactor;
    g = avg + (g - avg) * satFactor;
    b = avg + (b - avg) * satFactor;

    r = applyCurve(r, state.curveShadows, state.curveMidtones, state.curveHighlights + state.curveRed);
    g = applyCurve(g, state.curveShadows, state.curveMidtones, state.curveHighlights + state.curveGreen);
    b = applyCurve(b, state.curveShadows, state.curveMidtones, state.curveHighlights + state.curveBlue);

    let [h, s, l] = rgbToHsl(clamp(r), clamp(g), clamp(b));
    h += state.hueShift;

    const [regionSat, regionLum] = getRegionAdjustment(h);
    s = Math.max(0, Math.min(1, s * (1 + regionSat)));
    l = Math.max(0, Math.min(1, l + regionLum * 0.2));

    [r, g, b] = hslToRgb(h, s, l);

    if (state.sharpen > 0) {
      const sharpFactor = 1 + state.sharpen / 200;
      const sharpenAvg = (r + g + b) / 3;
      r = clamp((r - sharpenAvg) * sharpFactor + sharpenAvg);
      g = clamp((g - sharpenAvg) * sharpFactor + sharpenAvg);
      b = clamp((b - sharpenAvg) * sharpFactor + sharpenAvg);
    }

    if (state.grain > 0) {
      const noise = (Math.random() - 0.5) * state.grain * GRAIN_INTENSITY_SCALE;
      r += noise;
      g += noise;
      b += noise;
    }

    data[i] = clamp(r);
    data[i + 1] = clamp(g);
    data[i + 2] = clamp(b);
  }

  if (state.vignette > 0) {
    const gradient = ctx.createRadialGradient(
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.1,
      canvas.width / 2,
      canvas.height / 2,
      canvas.width * 0.75
    );
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, `rgba(0,0,0,${state.vignette / 100})`);

    ctx.putImageData(imageData, 0, 0);
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  } else {
    ctx.putImageData(imageData, 0, 0);
  }
}

function loadImage(file) {
  const reader = new FileReader();

  reader.onload = (event) => {
    const image = new Image();
    image.onload = () => {
      sourceCanvas.width = image.width;
      sourceCanvas.height = image.height;
      sourceCtx.drawImage(image, 0, 0);

      const maxWidth = 1280;
      const scale = Math.min(1, maxWidth / image.width);
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);

      imageLoaded = true;
      emptyState.style.display = 'none';
      renderImage();
      currentGuideIndex = 1;
      updateGuide(0);
    };

    image.src = event.target.result;
  };

  reader.readAsDataURL(file);
}

function resetControls() {
  state = { ...defaultState };

  Object.values(controlGroups)
    .flat()
    .forEach((control) => {
      const slider = document.getElementById(control.key);
      const valueText = document.getElementById(`${control.key}Value`);
      slider.value = '0';
      valueText.textContent = '0';
    });

  renderImage();
  updateGuide(0);
}

function updateGuide(indexDelta) {
  currentGuideIndex = (currentGuideIndex + indexDelta + guideSteps.length) % guideSteps.length;
  const step = guideSteps[currentGuideIndex];
  guideText.textContent = step.text;
  guideStrip.textContent = step.text;

  document.querySelectorAll('.is-focused').forEach((element) => {
    element.classList.remove('is-focused');
  });

  const target = document.getElementById(step.focus);
  if (target) {
    target.classList.add('is-focused');
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

uploadInput.addEventListener('change', (event) => {
  const [file] = event.target.files;
  if (file) {
    loadImage(file);
  }
});

resetButton.addEventListener('click', resetControls);

downloadButton.addEventListener('click', () => {
  if (!imageLoaded) {
    currentGuideIndex = 0;
    updateGuide(0);
    return;
  }

  const link = document.createElement('a');
  link.href = canvas.toDataURL('image/png');
  link.download = `edited-photo-${Date.now()}.png`;
  link.click();
});

document.getElementById('nextGuide').addEventListener('click', () => updateGuide(1));
document.getElementById('prevGuide').addEventListener('click', () => updateGuide(-1));

buildControls();
updateGuide(0);
