# Photo Editor (React + TypeScript)

A fully client-side photo editor web app built with React + TypeScript + Vite.

## Run locally

```bash
npm install
npm run dev
```

Open the URL shown in terminal (usually `http://localhost:5173`).

## Build

```bash
npm run build
```

## Features

- Upload photo from local device (no backend service)
- Responsive desktop and mobile UI
- Basic adjustments: exposure, brightness, contrast, saturation, temperature, tint
- Curves controls: shadows, midtones, highlights, and RGB channel controls
- HSL controls: hue shift plus targeted red/green/blue saturation and luminance
- Creative effects: vignette, grain, sharpen
- Guided editing system with interactive step-by-step prompts
- Download edited output as PNG

All image processing happens in the browser.
