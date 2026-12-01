# Rector TOC plugin

Automatic, nested and live-updating Table of Contents for [Rector v2](https://github.com/Shelamkoff/editor). Implemented as an external `toc` block plugin with a matching document renderer. Does not modify Rector core, history or the v2 JSON envelope.

## Features

- Builds a nested list of H2–H6 headings, including skipped levels, in document order.
- Live heading edits, inserts, moves, conversions, deletes and Undo/Redo; TOC updates are presentation-only (no extra history actions).
- Configurable title, heading range and numbered/bulleted mode, stored as versioned JSON.
- Anchors use stable block IDs rather than title-derived slugs, so renaming headings preserves links.
- Canonical inline labels through registered definitions' toText contract, with no per-type branches or HTML injection.
- Complete HTML5 entity decoding (using the pinned `entities` dependency); literal escaped inline tokens remain literal.
- Per-editor source lifecycle, cancellable subscriptions, custom navigation and separate renderer.

## Install

TOC `0.1.0` uses `@shelamkoff/rector@^2.0.0` as a peer dependency. The supported
Node range is `^20.19.0 || >=22.12.0`. The verified source pair is Rector `e6538e60` and TOC
`ebd0ba3b`. [Rector source](https://github.com/Shelamkoff/editor/tree/e6538e60c6d30f93a94734a6b644d269e1477da2) ·
[TOC source](https://github.com/Shelamkoff/rector-toc-plugin/tree/ebd0ba3bfd4c84477fc18fd1d55b77e9d8a8e11a)

Build the two npm archives from the source checkouts and install them together.
Run these commands from your application directory with the two checkouts at
`../editor` and `../rector-toc-plugin`.

~~~sh
npm ci --prefix ../editor --ignore-scripts
mkdir -p packages
npm pack --pack-destination "$PWD/packages" ../editor
npm pack --pack-destination "$PWD/packages" ../rector-toc-plugin
npm install ./packages/shelamkoff-rector-2.0.0.tgz ./packages/shelamkoff-rector-toc-plugin-0.1.0.tgz
~~~

Keep the application's lockfile and use `npm ci` for repeat installations. If a
fresh install returns `E404` for the registry archive of
`@shelamkoff/infinite-scroll@1.0.2`, add this entry to the application's
`package.json` and repeat the same `npm install` command. This override pins
only the dependency selected through Masonry. Version `1.0.1` was verified in
a new application with both archives.

~~~json
{
  "overrides": {
    "@shelamkoff/masonry": {
      "@shelamkoff/infinite-scroll": "1.0.1"
    }
  }
}
~~~

### Vite styles

With Vite's default development dependency optimizer, let the application
import both stylesheets. Set `injectStyles: false` on `createEditor()` and
`new EditorRenderer()`.

~~~js
import '@shelamkoff/rector/styles.css'
import '@shelamkoff/rector-toc-plugin/styles.css'
~~~

If you prefer automatic injection in the Vite development server, add
`@shelamkoff/rector` and `@shelamkoff/rector-toc-plugin` to `optimizeDeps.exclude`.
Keep `injectStyles` enabled in that mode. With the default Vite production
build, automatic injection uses an emitted local TOC stylesheet, so it can
load with a `style-src 'self'` policy. With automatic injection, Rector shares
the stylesheet while editors or rendered outputs use it and releases it after
the last owner. Imported styles belong to the application.

## Editor usage

~~~js
import { createEditor } from '@shelamkoff/rector'
import { createHeadingPlugin } from '@shelamkoff/rector/plugins/heading'
import { createParagraphPlugin } from '@shelamkoff/rector/plugins/paragraph'
import { createMentionPlugin } from '@shelamkoff/rector/inline-plugins/mention'
import { createColorSwatchPlugin } from '@shelamkoff/rector/inline-plugins/color'
import { createTocPlugin, createTocSource } from '@shelamkoff/rector-toc-plugin'

// Use one inline definition list in both Rector and the TOC source.
const inlinePlugins = [createMentionPlugin(), createColorSwatchPlugin()]
const source = createTocSource({ inlinePlugins })
const editor = createEditor({
  holder: document.querySelector('#editor'),
  inlinePlugins,
  plugins: [createParagraphPlugin(), createHeadingPlugin(), createTocPlugin({ source })],
})
source.bindEditor(editor)

// When the application disposes the editor:
editor.destroy()
source.destroy()
~~~

Pass the same `inlinePlugins` array to Rector and the TOC source. The source
uses each registered definition's versioned schema and `toText(data)` to read
the canonical label, including Mention's trigger, without mounting widgets.
Unknown types remain literal tokens. Use `inlineToText(widget, block)` as a
fallback for a definition without `toText`, or `textFromBlock(block)` to supply
the entire heading label.

Use one source per live editor. `bindEditor(editor)` starts observing commits,
publishes the initial heading snapshot and returns an unbind function. Manual
unbind stops following the editor and retains the last snapshot on the source.
`editor.destroy()` also unbinds the source and disposes the mounted TOC
instances. Dispose of the previous views before binding a retained source to
another editor. Call `source.destroy()` when the application has finished with
it. This releases its remaining subscriptions and ends its lifetime.

Use Rector's block insertion menu or `editor.blocks.insert({ type: 'toc' })`.
The settings panel edits the title, heading range and list numbering. A new
source starts empty unless you supply an initial `document`. Binding lets it
follow the editor through public APIs.

## Document rendering

Use the snapshot from `editor.save()` as `savedDocument` and pass the same
`inlinePlugins` definition list used by the editor. Rector's default renderer
set includes built-in blocks such as Heading and Paragraph. Register the TOC
renderer and any other custom block renderers used by your document.

~~~js
import { EditorRenderer } from '@shelamkoff/rector/renderer'
import {
  createTocSource, createTocRenderer, renderTocDocument,
} from '@shelamkoff/rector-toc-plugin'

const publicationSource = createTocSource({ inlinePlugins })
const renderer = new EditorRenderer()
const anchorPrefix = 'article-'
renderer.registerRenderer(createTocRenderer({ source: publicationSource, anchorPrefix }))
renderTocDocument(renderer, savedDocument, document.querySelector('#article'), {
  source: publicationSource,
  anchorPrefix,
})
// For a new document: call renderTocDocument again. Stable renderer block IDs
// are reused while the live TOC source updates its presentation separately.

// On disposal:
renderer.destroy()
publicationSource.destroy()
~~~

Use a separate source for each independently rendered document. The source
uses the inline definitions to extract TOC labels. To display the widgets in the
published body, provide the corresponding `inlineRenderers` with matching
schemas to `EditorRenderer`.

`renderTocDocument()` prepares the heading snapshot, asks Rector to mount the
document, assigns the heading IDs in that output, then publishes the snapshot.
This lets subscribers observe the anchors as soon as the new headings arrive.
`renderer.destroy()` releases the output's TOC subscriptions and styles.
Dispose of the source separately when it is no longer needed.

If you call `renderer.render()` or `renderer.renderTo()` directly, use
`applyTocAnchors(container, { anchorPrefix })` on the returned or mounted output
and keep the source's document in sync with that output. Use the same
`anchorPrefix` for the renderer and anchor helper. Give each independent
article its own prefix starting with an ASCII letter and containing only
ASCII letters, digits and hyphens. Anchors are stable when a heading's text
changes. Nested articles keep their own anchors.

Editor links scroll within their editor. Published links use native fragments
in the document tree and local scrolling inside a shadow root. For custom
navigation, pass `navigate(blockId, { event, nav })` to the plugin or renderer.
Return `false` to let the browser follow the link normally. The `css` option
accepts an additional stylesheet URL.

The renderer uses browser DOM. A server application can use
`collectTocHeadings()`, `buildTocTree()` and `tocAnchorId()` to produce its own
markup.

## Canonical JSON

~~~json
{
  "id": "toc-1",
  "type": "toc",
  "dataVersion": 1,
  "data": {
    "title": "Contents",
    "minLevel": 2,
    "maxLevel": 4,
    "numbered": false
  }
}
~~~

Entries are *derived* from `heading` blocks. Only appearance options are persisted; heading IDs, titles and levels are not duplicated into TOC block data. An empty title hides the visual title. H1 is intentionally excluded because Rector's native Heading supports H2–H6.

## Runtime/source contract

Use `getHeadings()` for the current immutable snapshot. `subscribe(listener)`
returns an unsubscribe function and delivers changes after registration. Read
the current snapshot separately if you need it at registration time. Subscriber
exceptions and rejected promises go to `onError` when provided. Other
subscribers continue receiving the update.

An editor binding follows heading and document-order changes through `save()`
and the public `transaction:committed` and `editor:destroyed` events. A single
heading update can use the committed block change directly. Structural changes
read a new document snapshot.

`setDocument(data)` projects and publishes a document synchronously.
`prepareDocument(data)` validates the projection and returns a one-use commit
for publishing after a successful mount. A failed extraction throws before
publishing, and a newer accepted document supersedes an uncommitted snapshot.
The `renderTocDocument()` helper uses this preparation when the source provides
it. With a custom source that provides only `setDocument()`, the helper calls
it after mounting and anchoring the output.

For custom heading types, provide a source with `getHeadings()` and
`subscribe()`. Each mounted TOC owns its subscription until disposal.

If a custom source or navigation callback executes network operations, the application owns authorization, request cancellation and error handling. This plugin never fetches URLs, writes user-supplied HTML or creates new document transactions for heading updates.

## Development

Install the pinned HTML5 decoder before running tests in a source checkout. The
Rector v2 peer dependency is provided separately by the host application.

~~~sh
npm install --no-audit --no-fund --ignore-scripts --legacy-peer-deps
npm run check
~~~

For integration checks, place the Rector checkout in `rector/` inside this
repository and install Chrome or Chromium. Run the same type, browser and packed
consumer checks used by CI.

~~~sh
npm ci --prefix rector
node rector/node_modules/typescript/bin/tsc -p tsconfig.integration.json
node test/browser/run.mjs
node test/package-consumer.mjs
~~~

The verified pair passed 56 TOC tests on each of Node 20, 22 and 24, 76 real
Chromium checks, strict types and installation of both npm archives. The packed
consumer also passed the three Vite styles modes above. [Final CI run](https://github.com/Shelamkoff/editor/actions/runs/46724298092/attempts/2)
