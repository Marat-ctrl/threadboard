# Threadboard

**A visual workspace for notes, sketches, and the threads between them.**

Arrange your thinking on a canvas, write it out in Markdown, or switch to a table. One note can appear on several boards without becoming several copies. Threadboard runs locally on your Mac, with no account or subscription.

**[Download Threadboard for Mac](https://github.com/Marat-ctrl/threadboard/releases/latest)** · Apple Silicon · macOS 14+

![Threadboard's Studio wall, showing linked project notes in a light workspace](docs/desktop/screenshots/10-studio-wall.png)

## Three ways to work

| Canvas | Notes | Table |
| --- | --- | --- |
| Arrange and connect cards. Add arrows, shapes, sketches, and text. | Edit Markdown, link to other notes, and follow backlinks. | Filter by status or tag and update fields directly. |

- **Find your place.** Press **⌘K** to search across notes and jump to a card on a board.
- **Start without a setup.** The app opens to a short guide laid out as cards. Create a clean board or switch to one you already have.
- **Declutter safely.** Delete one board or all of them without deleting the underlying notes. Recovery brings back the removed boards without rolling back newer edits.
- **Keep your work local.** Export a workspace as JSON or an individual note as Markdown. The optional AI panel can copy a prompt without contacting a provider.

![Dark theme with the Markdown inspector open](docs/desktop/screenshots/11-studio-dark.png)

[Start screen](docs/desktop/screenshots/01-start-board.png) · [Drawing palette](docs/desktop/screenshots/06-ink-palette.png) · [Table and filters](docs/desktop/screenshots/05-table-dropdown.png)

## Install

1. Download **Threadboard-0.3.0-mac-arm64.zip** from [Releases](https://github.com/Marat-ctrl/threadboard/releases/latest).
2. Unzip it, move **Threadboard.app** to **Applications**, and open it. It does not require Safari, Node.js, or a local server.
3. This preview is ad hoc signed, **not notarized by Apple**. macOS may block the first launch. Check the source and the SHA-256 checksum before deciding whether to use Apple’s [Open Anyway instructions](https://support.apple.com/en-us/102445). Do not disable Gatekeeper.

To move from the old browser version, export a **Workspace JSON** backup there, then select **File → Import from Threadboard…** in the Mac app.

**По-русски:** скачай ZIP, распакуй и перенеси приложение в «Программы». На старте откроется доска с подсказками. **New board** создаёт чистую доску, **My boards** открывает прежние.

## Build from source

On an Apple Silicon Mac with Xcode Command Line Tools and Node.js 24+:

```sh
npm ci
./scripts/build-macos.sh
```

The bundle is written to `build/macos/Threadboard.app`. Run `npm test` for unit tests, `npm run test:browser` with Google Chrome installed, and `./scripts/test-macos.sh` for the isolated packaged-app tests. See [development notes](docs/development.md) for the local architecture and data format.

Project by [Marat Vakilov](https://github.com/Marat-ctrl).
