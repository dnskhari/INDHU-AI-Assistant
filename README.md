# INDHU — Gemini AI HUD & Windows PC Control Unit

A futuristic Peacock-Feather 3D HUD personal assistant named **INDHU**, powered by **Google Gemini** (`@google/genai`), **Edge Neural TTS**, **Voice Activity Detection (VAD) + Wake Word (`INDHU`)**, **Windows PC Control Tools**, and an **Electron Desktop App** with an **Always-On-Top Top-Right Dynamic Island Bar**.

## Features
- **Full-Screen Peacock Feather 3D Orb**: Interactive particle sphere, broad glowing filaments, expanding pulse rings, orbiting energy nodes, and 60fps equalizer bars.
- **Hands-Free Voice & Auto-Stop VAD**: Tap once to speak (auto-stops when you pause), or enable **WAKE** mode to say `"INDHU..."` hands-free.
- **Neural Girlfriend & Personal Assistant Voice**: Warm, natural `en-US-AvaNeural` voice (`msedge-tts`) that addresses you as **Boss** without reading markdown symbols aloud.
- **Windows PC Control Unit**: Ask INDHU to open apps (`Chrome`, `VS Code`, `Notepad`, `Calculator`, `Explorer`, `Settings`, `Spotify`), open websites, control volume/media, check battery/CPU/RAM, search files, or lock your PC.
- **iPhone-Style Top-Right Dynamic Island (`/island`) & Windows `.exe`**: Runs persistently in the background with an always-on-top black status pill at the top-right of your PC screen (`Ctrl+Shift+Space` toggles the full HUD).

## Running Locally & Desktop App

1. Install dependencies:
   ```bash
   npm install
   ```

2. Add your Gemini API key in `.env.local`:
   ```bash
   copy .env.example .env.local
   ```

3. Run in Browser (`http://localhost:3000`):
   ```bash
   npm run dev
   ```

4. Run as **Desktop App + Top-Right Dynamic Island**:
   ```bash
   npm run desktop
   ```

5. Build **Standalone Windows `.exe` Installer & Portable App** (`dist/`):
   ```bash
   npm run dist:win
   ```
   When running the standalone `.exe`, place your `.env.local` in `%APPDATA%\indhu-ai-assistant\.env.local` (or next to the portable `.exe`).
