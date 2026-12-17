# JSON Helper

English | [简体中文](./README.zh-CN.md)

A Manifest V3 Chrome extension for inspecting JSON. When a page responds with JSON, JSON Helper renders it automatically; you can also open the workbench from the toolbar to paste, format, and decode escaped text by hand.

## Features

### Automatic rendering

- GET endpoints keep their original address-bar URL while being rendered by the JSON Helper page.
- Auto-takeover only applies when the visible page text is itself JSON: parsing must succeed and the top-level value must be a non-empty object or array.
- Fragment detection scans candidate `{` / `[` occurrences in the body, so placeholders such as `{name}` before the real payload do not break detection.
- Mixed-content pages (prose plus a small JSON fragment) are never taken over automatically; click the extension icon to extract the longest JSON fragment manually.
- After takeover, an exit button appears at the top right of the toolbar; `Esc` also exits at any time, including while focus is inside the rendered area.
- Clicking the toolbar icon opens JSON Helper; repeated clicks reuse the same tab instead of spawning new ones.

### Viewer

- Syntax highlighting for keys, strings, numbers, booleans, and `null`.
- Collapse and expand objects and arrays, including level-based folding (collapse all, expand levels 1–4, expand all).
- Click a key to copy its JSONPath, or a value to copy its value.
- Overlong strings are truncated by default and can be expanded to their full text.
- Status bar reports payload size, node count, depth, and render time.
- 10-digit and 13-digit numbers are recognized as timestamps; hover to see the local date and time.
- When `JSON.parse` fails, the cursor is moved to the offending character.
- Search across keys, values, and paths: matches are highlighted, non-matching nodes are filtered out, and clearing the search restores the previous collapse state.
- Nodes not yet rendered by batched rendering are excluded from search; the status bar notes this, and continuing the render re-applies the filter.
- Toggling "decode escapes" re-renders in place while preserving the scroll position.
- Copy formatted JSON; in Raw mode, copy the original text verbatim.
- Switch between Tree and Raw views.
- Dark and light themes, with the last choice remembered.
- Escape decoding and nested-JSON parsing for string fields, controlled by the "decode escapes" toolbar toggle on the input side.
- Accepts manually pasted JSON, JSON strings, and text containing escape sequences.

### Input

- Paste prompt, drag-and-drop import, and shortcut hints in the empty state, hidden once input arrives.
- Drag a `.json` file into the main area to read and render it (32 MB limit).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `⌘/Ctrl + Enter` | Render the JSON in the input area |
| `⌘/Ctrl + F` | Focus the search box |
| `Enter` / `Shift + Enter` | Jump to the next / previous search match |
| `Esc` | Clear the search; press again to exit the takeover view (embedded mode) |

## Installation

1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode** in the top-right corner.
3. Click **Load unpacked**.
4. Select this project directory.
5. Open an endpoint that returns JSON and confirm it renders automatically.
6. Alternatively, click the extension icon, paste JSON, and render it manually.

## Project structure

```
manifest.json                  Extension manifest (MV3)
icons/                         Toolbar and store icons (16/32/48/128 px)
src/
  background/open-workbench.js Service worker: opens or focuses the workbench tab
  content/extract-json.js      Content script: detects JSON pages and takes them over
  shared/json-helper-core.js   Shared core library under window.JSONHelper
  workbench/workbench.html     Workbench page (three sections: toolbar / main / status bar)
  workbench/workbench.js       Workbench logic (render, search, copy, theme)
  workbench/workbench.css      Workbench styles
  styles/json-viewer.css       Shared viewer styles
```

The workbench layout is split into a toolbar (brand, search, tools), a main area (input or rendered tree), and a status bar. It degrades across three breakpoints (1080 / 780 / 480 px); tool groups wrap as a whole without breaking labels.

## Design and security constraints

- No `eval`: all JSON parsing goes through `JSON.parse`.
- Rendered values are written with `textContent` so response content is never executed as HTML.
- Extraction inspects visible text only; JavaScript source inside `<script>` tags is ignored, preventing pages such as Next.js apps from being misclassified as JSON.
- A fragment must account for at least 90% of visible text to count as a whole-page JSON document, reducing false positives on ordinary pages.
- Auto-takeover performs a cheap `textContent` length check first: if the content has not changed, `innerText` is not read again; bodies over 8 MB are skipped entirely.
- Large payloads render in batches (4000 nodes per batch by default). Reaching the limit shows a **Continue rendering** button; nesting beyond 400 levels is truncated and marked.
- Single strings over 400 characters are truncated for display; above 100,000 characters, inline escape analysis is skipped and only the toolbar's **Decode escapes** action applies.
- Takeover does not lock page scrolling and always offers an exit button and `Esc`.
- Settings (theme, escape toggle) live in `localStorage` only, shared between the extension page and the embedded iframe, so they are read synchronously without flashing.
- Search text is stored in a `WeakMap` rather than `data-*` attributes, avoiding a duplicate copy in the DOM.
- Formatted JSON is only stringified when **Copy** is pressed; the render path parses once.
- No third-party dependencies; the extension stays static.

## Roadmap

- JSONPath queries and locate-by-path.
- Virtual scrolling for large payloads (currently batched rendering).
- Options page: site allowlist, default theme, auto-render thresholds.
- Richer error reporting with line and column numbers.

## License

[MIT](./LICENSE)
