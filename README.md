# Folio: Photobook Studio

Local-first automatic photobook designer using recursive slicing trees, adaptive pagination, colorful editorial presets, Google Fonts + custom font import, and lossless original-quality PDF export.

One shared codebase powers the **web app**, **portable desktop executables** (Windows, macOS, Linux via Go), and **Android APK** (via Capacitor). All photo processing and album storage happen directly on your device — no cloud accounts, servers, or API keys are required.

---

## Desktop Download & Run (No Developer Tools Needed)

Download the archive for your operating system from **GitHub Releases**:

| Platform | Download |
| :--- | :--- |
| Windows (x64) | `folio-vX.Y.Z-windows-amd64.zip` |
| Windows (ARM64) | `folio-vX.Y.Z-windows-arm64.zip` |
| macOS (Apple Silicon) | `folio-vX.Y.Z-darwin-arm64.tar.gz` |
| macOS (Intel) | `folio-vX.Y.Z-darwin-amd64.tar.gz` |
| Linux (x64) | `folio-vX.Y.Z-linux-amd64.tar.gz` |
| Linux (ARM64) | `folio-vX.Y.Z-linux-arm64.tar.gz` |

1. Extract the archive to any folder.
2. Run `folio.exe` (Windows) or `./folio` (macOS / Linux).
3. Your default browser opens automatically to **`http://127.0.0.1:41737`**.
4. Keep the terminal window open while editing. Press `Ctrl+C` when finished.

No Node.js, Python, Go, or package manager is required.

> **Why `127.0.0.1:41737` stays fixed:**  
> Albums and photos are stored in your browser's IndexedDB and `localStorage`, which are scoped to the exact origin (`scheme://host:port`). Keeping the loopback address and port constant ensures your saved projects stay intact across updates.

### First-Launch OS Notices
- **Windows SmartScreen:** Click **More info → Run anyway** (verify the hash in `SHA256SUMS.txt` first).
- **macOS Gatekeeper:** Right-click `folio` → **Open**, or run `xattr -d com.apple.quarantine ./folio`.
- **Linux:** Mark executable if needed (`chmod +x ./folio`).

---

## Android APK (Capacitor)

Download `folio-vX.Y.Z-android.apk` from **GitHub Releases** (verify with `SHA256SUMS-android.txt`).

- **Touch & Pinch-to-Zoom:** Two-finger pinch smoothly zooms pages/spreads; dragging selected photos or text uses enlarged corner handles without scrolling the canvas.
- **Collapsible Panels:** Tap the menu button (`≡`), **Pages**, **Edit** (Inspector), or **Filters** (Library) to slide drawers open/closed on phones and tablets.
- **Native File Save & PDF Sharing:** Save lossless PDFs, page images, and portable `.folio` backups directly to `Documents/Folio/` or share them straight through the Android share sheet.
- **Offline & Portable:** Works fully offline after install; `.folio` project files move seamlessly between web, desktop, and Android.

### Configuring Private Signing Secrets for GitHub Releases

The Android workflow (`.github/workflows/android-release.yml`) never stores signing credentials in the repository. Add these four **GitHub Repository Secrets** (*Settings → Secrets and variables → Actions*):

1. `ANDROID_KEYSTORE_BASE64` — Base64-encoded `.jks` release keystore (`base64 -w 0 folio-release.jks`).
2. `ANDROID_KEYSTORE_PASSWORD` — Password for the keystore.
3. `ANDROID_KEY_ALIAS` — Key alias inside the keystore.
4. `ANDROID_KEY_PASSWORD` — Password for the key alias.

When a `v*` tag is pushed, GitHub Actions decodes the keystore into runner temp storage, builds the signed APK, deletes the keystore in `if: always()`, creates `SHA256SUMS-android.txt`, and attaches both files to the GitHub Release.

---

## Verify Downloads (SHA-256 Checksums)

```powershell
# Windows (PowerShell)
Get-FileHash .\folio-vX.Y.Z-windows-amd64.zip -Algorithm SHA256
```

```bash
# macOS
shasum -a 256 -c SHA256SUMS.txt --ignore-missing

# Linux
sha256sum -c SHA256SUMS.txt --ignore-missing
```

---

## Desktop CLI Flags

```text
folio [flags]

  --port <number>         Loopback port (default: 41737). Keep default to preserve saved albums.
  --no-browser            Start the server without opening the default browser.
  --allow-fallback-port   Pick another free port if 41737 is occupied by a different app.
  --version               Print version info and exit.
```

---

## Building From Source

### Web Dev Server
```bash
npm ci
npm run dev
```

### Portable Desktop Executable (Go)
Requires **Node.js 22+** and **Go 1.22+**:
```bash
npm ci
npm run build
go test -v ./...
CGO_ENABLED=0 go build -trimpath -ldflags="-s -w -X main.version=dev" -o folio .
```

### Android APK (Capacitor)
Requires **Node.js 22+**, **Java 21**, and **Android SDK**:
```bash
npm ci
npm run build
npx cap sync android
cd android && ./gradlew assembleRelease
```

---

## Publishing Releases

Push any semantic version tag to trigger both desktop and Android release workflows:

```bash
git tag v1.0.0
git push origin v1.0.0
```

---

## Testing Checklists

### Clean Windows PC
- [ ] Download `folio-vX.Y.Z-windows-amd64.zip` and verify `SHA256SUMS.txt`.
- [ ] Extract and double-click `folio.exe`; confirm browser opens `http://127.0.0.1:41737`.
- [ ] Create an album, import photos, pick a colorful preset/font, close and reopen — verify data persists.
- [ ] Double-click `folio.exe` while already running; confirm it reopens the existing tab and exits cleanly.
- [ ] Disconnect from internet and confirm editing + lossless PDF export work offline.

### Physical Android Device
- [ ] Install `folio-vX.Y.Z-android.apk` and verify checksum first.
- [ ] Test importing a large album (50–150+ high-res photos) and check memory/scroll smoothness.
- [ ] Verify two-finger pinch-to-zoom, element drag/resize handles, and collapsible Pages/Inspector/Menu drawers.
- [ ] Test **Save PDF**, **Share PDF**, and saving/re-opening a portable `.folio` project file.
- [ ] Turn on Airplane Mode and confirm browsing, editing, layout regeneration, and PDF export work offline.

---

## License

Released under the [MIT License](./LICENSE).
