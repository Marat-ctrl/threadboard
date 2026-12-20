# Threadboard on macOS

1. Package the web build in a dedicated AppKit window. Serve only app resources over a private WKWebView scheme. Verify JavaScript modules, localStorage, IndexedDB, and persistence across launches before relying on it.
2. Keep the JSON migration path unchanged. Wire file opening and saving to standard macOS panels and pass imported text through the existing preview and recovery transaction.
3. Add app menus, an icon, and a narrowly scoped bridge for optional AI. Test malformed import, roundtrip export, offline editing, and a larger board in the packaged WebKit app. Keep the Safari installation and its data separate.

## 0.2.1: guide cards and canvas updates

The guide is a separate read-only view. It uses the board background and real expandable card controls. It does not seed the workspace or overwrite the active board's view or camera. Search, appearance, workspace actions and table shortcuts leave the guide before opening their tools.

The canvas retains unchanged cards and SVG edges. Typing refreshes only affected card content; dragging computes paths only for edges touching moved cards. While a drag is active, the lower toolbar temporarily uses a solid surface. The HTML guide has no effects or animations that run while idle.

With 200 cards in the same packaged WebKit workflow, a series of 36 editor input events produced 20,736 subtree child-list mutation records before the change and 360 after it. This counts structural work; it does not measure CPU savings or FPS. The same workflow checks pan/zoom, drag, Undo, installed-style persistence, import/export and invalid input handling.

## 0.2.2: the guide is the start board

The macOS app opens the guide after local data loads, without resetting the remembered board or camera. New board opens the usual name prompt and creates an empty board. My boards lists the actual saved boards, and Last view returns to the view saved before opening the guide. The bundled desktop launch path is separate from Safari.
