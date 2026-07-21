# Graph Styler

An open-source, **vibe-coded** 2D and 3D knowledge-graph explorer for [Obsidian](https://obsidian.md/). Turn a vault into a colorful, navigable graph—or wrap its clusters around an animated globe.

![Graph Styler's 3D knowledge globe](screenshots/knowledge-globe.png)

## What it does

- Opens a dedicated Graph Styler view directly from Obsidian's ribbon or command palette.
- Reads your real Markdown files, resolved links, tags, folders, backlinks, and optional linked attachments.
- Provides both a draggable 2D graph and an interactive Three.js globe with orbit controls, depth-aware labels, glow, stars, and optional auto-rotation.
- Groups related notes into color-coded clusters automatically, with custom tag/folder color rules when you want them.
- Includes live controls for spacing, repulsion, link length, node size and shape, edge treatment, labels, text fade threshold, surface stretch, glow, and more.
- Keeps the graph usable in large vaults with a visual safety cap and label culling.

## Installation

1. Download `main.js`, `manifest.json`, and `styles.css` from a release (or build them locally).
2. Put them in `<your-vault>/.obsidian/plugins/graph-styler/`.
3. In Obsidian, enable **Graph Styler** under **Settings → Community plugins**.
4. Use the ribbon icon or run **Open Graph Styler** from the command palette.

> This is a desktop-only plugin because the 3D renderer relies on desktop WebGL capabilities.

## Build from source

```bash
npm install
npm run build
```

The build writes the installable `main.js` bundle at the project root. The distributable plugin files are:

- `main.js`
- `manifest.json`
- `styles.css`

## Vibe coded

This project was built collaboratively with Codex through fast visual iteration—starting from a graph-style concept and pushing it into a colorful, surface-clustered 3D globe. The code is here in full so anyone can inspect it, remix it, improve it, or make their own vault look a little more alive.

## Development notes

- `src/` contains the Obsidian plugin and renderers.
- `Graph Styler.dc.html` is an early visual design reference, not runtime code.
- The plugin uses Obsidian's public APIs plus Three.js; it does not patch or replace Obsidian's built-in Graph View.

## License

MIT. See [LICENSE](LICENSE).
