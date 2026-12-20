# EDWARDS ESCALE — Student Desktop App

A standalone desktop wrapper for **EDWARDS ESCALE — Tiered Exam Generator & AI Tutor** (Windows, macOS, and Linux).

## Requirements
- [Node.js 20+](https://nodejs.org/)

## Quick Run
```bash
npm install
npm start
```

## Build an Installer for Your Computer
- **Windows (.exe installer):** `npm run build:win`
- **macOS (.dmg installer):** `npm run build:mac`
- **Linux (.AppImage):** `npm run build:linux`

Built installers are placed in the `dist/` folder.

## Optional: Custom Server URL
Set `EDWARDS_ESCALE_STUDENT_URL` before launching if you deploy the web app to a custom domain.
