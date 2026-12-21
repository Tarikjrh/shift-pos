# Shift POS desktop app (Electron, Windows + macOS)

The desktop app is the same React app, bundled, in an Electron shell that adds silent printing,
ESC/POS thermal printers, the cash drawer and serial barcode scanners. PLAN.md §11.

```
electron/
  main.js            window, app:// protocol (serves dist-electron/app), IPC, single instance
  preload.cjs        window.shiftpos: the only bridge (sandboxed, contextIsolation, no node)
  printing.js        driver (silent) printing, ESC/POS raster printing, drawer kick
  raw-print.js       raw bytes → network printer (TCP 9100), CUPS `lp -o raw`, Windows spooler
  escpos.js          ESC/POS byte building (unit-tested)
  scanner.js         serial scanner (serialport), reconnects when unplugged
  serial-lines.js    turns scanner bytes into codes (unit-tested)
  settings-store.js  hardware settings in <userData>/hardware.json
  secure-store.js    the till token in <userData>/secure-store.bin, encrypted with the OS keychain
  content-security-policy.js  the CSP (also the web's, in vercel.json); sent on every app:// response
  receipt-csp.js     receipts print with a CSP of their own (no scripts)
  tenant.js          reads <address>/tenant.json for the first-launch setup
  updater.js         electron-updater
  resources/         app icon, macOS entitlements (electron-builder buildResources)
electron-builder.config.cjs
scripts/electron/dev.mjs
```

The app side never checks which shell it runs in: it uses `src/hardware` (`printReceipt`,
`openDrawer`, `onScan`, `getSettings`…) and `src/tenant`. Shared pure helpers the main process
imports from `src/`: `src/hardware/settings.js` (settings validation) and
`src/tenant/tenant-address.js` (address + tenant.json checks). Keep them free of `src/` aliases.

**Security.** The page is sandboxed (contextIsolation, no node, no webviews, navigation and new
windows locked to the app) and every IPC call checks it comes from our own page. Packaged (and
whenever no dev server is used) every app:// response carries the Content-Security-Policy from
`content-security-policy.js`: own scripts only, so injected `<script>`s don't run. A new external
host the app needs (a CDN, an error monitoring service…) must be added there; the unit test keeps
the web's copy in `vercel.json` equal. The till token is kept by `secure-store.js` (Electron
`safeStorage`: macOS Keychain / Windows DPAPI) and read by `src/tenant/till-device.js` through
`window.shiftpos.secureStore`; a token left in localStorage by an older version moves there on
the next start. Copying the app's data folder to another computer or user doesn't carry it.

## Develop

```bash
yarn dev            # the web app on :3030 (serves your dev tenant's /tenant.json)
yarn electron:dev   # the desktop app on a second Vite server (:3040) in electron mode
```

`electron:dev` builds no tenant in (`vite --mode electron`), so the first launch shows the
**device setup**: type `localhost:3030` to connect it to your dev tenant. Then sign in and register
the computer as a till (Settings > Tills), and set up its hardware (Settings > Hardware).

Useful environment for development:

| Variable | Effect |
|---|---|
| `SHIFTPOS_PRINT_TO_DIR=/some/folder` | print jobs are written there instead of printed: driver mode → PDF; ESC/POS → `.bin` (exact bytes) + `.png` (the rendered image); drawer → `.bin` |
| `SHIFTPOS_USER_DATA=/some/folder` | a separate profile (try the first-launch setup again); development only |
| `SHIFTPOS_ELECTRON_PORT=3040` | port of the electron-mode dev server |

Arguments after `yarn electron:dev` go to Electron (`--remote-debugging-port=9222`).
Restart `electron:dev` after changing files in `electron/` (the React app hot-reloads).

## Build

```bash
yarn electron:pack        # unpacked app in release/ (quick local check)
yarn electron:build:mac   # DMG + zip, arm64 and x64
yarn electron:build:win   # NSIS installer, x64
```

All three run `vite build --mode electron` (→ `dist-electron/app`) then electron-builder.
Only `electron-updater` and `serialport` are runtime `dependencies`; everything the React app uses
is bundled by Vite and lives in `devDependencies`, so it isn't packed again into the app.
**Keep it that way:** a new runtime package for the React app goes in `devDependencies`.

**Native module:** `serialport` ships N-API prebuilds for macOS (x64 + arm64) and Windows
(x64, ia32, arm64), which load in Electron as is. `npmRebuild` is off: no compiler is needed and
Windows installers can be built from a Mac. If `node_modules/@serialport/bindings-cpp/build/`
ever appears (a manual `electron-rebuild`), delete it: it would take precedence over the prebuilds.
Building the Windows installer on a Mac downloads the Windows Electron zip and NSIS tools on the
first run.

## Sign, notarize, update

Nothing secret is in the repo. electron-builder reads these from the environment; without them
the build is unsigned (fine for testing, but macOS Gatekeeper and Windows SmartScreen will warn).

### macOS (Developer ID + notarization)

Needs an Apple Developer account (Team ID) and a **Developer ID Application** certificate.

| Variable | What |
|---|---|
| `CSC_LINK` | the certificate exported as .p12 (path or base64); or leave unset to use the keychain |
| `CSC_KEY_PASSWORD` | the .p12 password |
| `APPLE_TEAM_ID` | your team ID |
| `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD` | notarize with an Apple ID (app-specific password from appleid.apple.com) |
| or `APPLE_API_KEY` (path to .p8) + `APPLE_API_KEY_ID` + `APPLE_API_ISSUER` | notarize with an App Store Connect API key |

Notarization turns on automatically when `APPLE_TEAM_ID` and one of the two credential sets are
present. Hardened runtime is on; entitlements are in `electron/resources/entitlements.mac.plist`.

### Windows (code signing)

A code-signing certificate (OV or EV) stops SmartScreen warnings. Since 2023 most certificates
live on a hardware token or in a cloud HSM, which changes how signing is wired:

| Variable | What |
|---|---|
| `WIN_CSC_LINK` + `WIN_CSC_KEY_PASSWORD` | a .pfx certificate (when the provider allows a file) |
| `WIN_PUBLISHER_NAME` | the certificate's subject name; electron-updater checks updates against it |

For a token / cloud HSM (e.g. Azure Trusted Signing, DigiCert KeyLocker), add the provider's
options to `win` in `electron-builder.config.cjs` (`azureSignOptions`, or a custom `sign` script)
when the certificate is chosen.

### Auto-update

Set `SHIFTPOS_UPDATE_URL` when building: an https folder that will hold the release files
(e.g. `https://downloads.example.com/shiftpos`). electron-builder writes `app-update.yml` into the
app, and the build produces `latest.yml` (Windows) / `latest-mac.yml` (macOS). Upload the installer,
the `.zip` (macOS), the `.blockmap` files and the `latest*.yml` files to that folder.

Installed apps check at start and every 4 hours, download in the background and install when the
app quits (a till is never restarted mid-sale). Without `SHIFTPOS_UPDATE_URL` updates are off.
macOS only applies updates to a **signed** app.

## Hardware notes

- **Driver mode** (default): the receipt HTML is printed silently to the chosen printer on a page
  as long as the receipt. Works with any installed printer; thermal printers need their driver
  and a roll paper size.
- **ESC/POS mode**: the same HTML is rendered at 203 dpi (576 dots for 80 mm, 384 for 58 mm) and
  sent as a raster image with a partial cut. Arabic, logos and layout match the driver output.
  Raw bytes go to the network printer address when set (TCP, port 9100), otherwise to the named
  printer: CUPS `lp -o raw` on macOS, the Windows spooler (RAW datatype, via PowerShell).
- **Cash drawer**: ESC `p` pulse (pin 2 or 5, 50 ms on) through the receipt printer, by the same
  raw path. The till opens it after each sale and cash move.
- **Scanners**: keyboard-wedge scanners work everywhere; serial scanners (COM / USB-CDC) are read
  by the main process at the configured port and speed, codes end at CR/LF or after a short pause.
