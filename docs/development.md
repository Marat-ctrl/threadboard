# Development

Threadboard uses TypeScript for the board, linked notes and tables. The macOS shell is Swift/AppKit and serves bundled resources in WKWebView. It does not start a local HTTP server. The browser development mode uses a loopback Node.js server and keeps its IndexedDB separate from the macOS app.

## Storage and recovery

Backups are JSON version 1. They contain notes, boards, placements, edges and drawing marks. New optional text settings and shapes are supported in 0.2.4 and later. View position, theme, and recovery history do not travel in a workspace export.

Deleting a board removes the layout, arrows and drawings for that board. The underlying notes remain in **All notes**. The deletion and its checkpoint are written in one transaction. Recovery can restore just the removed boards, without replacing current notes or other boards. Existing note IDs are kept, and deleted notes are not resurrected by board recovery. Up to ten checkpoints are kept. Export important work separately before making broad changes.

## Offline and optional providers

Core features work offline. The AI panel can copy a prompt without contacting a provider. Optional sends go to the chosen OpenAI API or to Ollama listening on loopback; only the selected note and task are sent. The key is used in memory for the request. Use Ollama without cloud features if the inference itself must stay on-device.

## Build and QA

- `npm ci` and `./scripts/build-macos.sh` to produce the Mac bundle. An ad hoc signature is applied locally; public notarization is not part of the build.
- `npm test` for model, recovery, and mocked AI tests.
- `npm run test:browser` for Chrome interaction tests.
- `./scripts/test-macos.sh` for a packaged test app with a separate identifier and a new test data profile. It verifies reopening saved work, import/export, sample drawing and note flows, and board deletion/recovery. Screenshots use synthetic notes.
- `npm run dev` for loopback browser development. The browser development view is not distributed as a website.
