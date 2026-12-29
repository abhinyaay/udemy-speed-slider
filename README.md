# Udemy Speed Slider

A small Chrome and Brave extension that replaces Udemy's fixed playback speeds (max 2x) with a smooth slider from **0.25x to 4x**.

![Speed panel set to 2.5x, showing 9 minutes left, on a demo player](docs/screenshot.png)

*The speed panel, shown on a demo player.*

## Features

- Slider in 0.05x steps, − / + buttons, and presets for 1x, 1.5x, 2x, 2.5x, 3x and 4x
- Opens from Udemy's own speed button on lecture pages
- Shows the time left in the video at your chosen speed
- Remembers your speed across lectures
- Shortcuts: `Shift + >` faster, `Shift + <` slower
- No tracking and no network requests; only your chosen speed is saved, locally

## Install

1. Download or clone this repository.
2. Open `chrome://extensions` (or `brave://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.
4. Refresh any open Udemy tabs.

## Files

- `manifest.json`: extension manifest (Manifest V3)
- `content.js`: slider UI and playback speed control
- `icons/`: extension icons

---

Not affiliated with or endorsed by Udemy.
