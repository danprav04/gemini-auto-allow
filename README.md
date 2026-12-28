# Gemini Auto Allow

A minimal Chrome MV3 extension that automatically clicks **Allow** when tool/connector permission cards (such as *"Let Gemini share info to complete your task?"*) appear on `https://gemini.google.com/`.

## Features

- **Targeted card detection:** Matches real, enabled `Allow` buttons paired with a rejection sibling (`Don't allow` / `Do not allow` / `Deny` / `Decline`) inside a Gemini confirmation card — including open Shadow DOM components.
- **Ignores chat text & user messages:** Never clicks your own messages (`user-query`), code blocks (`<pre>`, `<code>`), editable inputs, navbars, headers, disabled buttons, or standalone `Allow` text.
- **Deduplication & safe clicking:** Uses `WeakSet` / `WeakMap` tracking with a short cooldown per prompt fingerprint so each card is clicked once even while Gemini streams updates.
- **Configurable popup:**
  - Instant master toggle (`Active` / `Paused`) synced live across open Gemini tabs.
  - Toolbar badge showing total auto-allowed count (or `OFF` when paused).
  - Click delay selector (`0 ms`, `250 ms` default, `1 s`, `2 s`).
  - Optional **Strict wording check** requiring explicit Gemini confirmation text (*"Let Gemini share info"*, *"Review risks"*, *"Waiting for your input"*, or `Tool:`).
  - Local-only activity log (last 8 entries: app name, tool name, timestamp) and one-click Clear.
- **Minimal permissions:** Only requests `storage` and runs solely on `https://gemini.google.com/*`. No external requests or telemetry.

## Install

### Via ExtManager
Install from [tools.danprav.me](https://tools.danprav.me) once registered in the catalog.

### Unpacked (Developer Mode)
1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and select this repository folder.

## Development

```bash
# Run unit tests
npm test

# Regenerate icons (requires Pillow)
npm run icons
```

## Releasing (CRX3 + ExtManager)

1. Store your persistent RSA-2048 signing key as the `CRX_PRIVATE_KEY` GitHub Actions secret (keep an offline backup; the Chrome Extension ID is derived from this key).
2. Bump `"version"` in `manifest.json`, commit, and push a matching tag (e.g. `v1.0.1`).
3. GitHub Actions runs `npm test`, injects `update_url = "https://tools.danprav.me/api/extensions/update.xml"` into the packaged manifest, and publishes `.crx`, `.zip`, `update.xml`, and `SHA256SUMS.txt`.
