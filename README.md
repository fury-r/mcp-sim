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

## Deploy on Netlify

### Option 1: Netlify UI (recommended)

1. Push this repository to GitHub.
2. In Netlify, choose **Add new site** → **Import an existing project**.
3. Select this repository.
4. Use the build settings:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
5. Deploy.

This repository already includes `netlify.toml` with these settings.

### Option 2: Netlify CLI

```bash
npm install -g netlify-cli
netlify login
netlify init
netlify deploy --build --prod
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
