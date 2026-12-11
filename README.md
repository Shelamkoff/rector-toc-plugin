# Rector TOC plugin

A live table of contents block for Rector. It follows committed edits, including Undo and Redo, and stores the title, heading range and numbering in the Rector document.

[Live demo](https://shelamkoff.github.io/editor/#demo)

## Install

~~~sh
npm install @shelamkoff/rector-core @shelamkoff/rector-plugin-paragraph @shelamkoff/rector-plugin-heading @shelamkoff/rector-toc-plugin
~~~

The plugin uses the shared Rector model and the heading and navigation utilities from `@shelamkoff/rector-renderer-toc`.

## Register the block

~~~js
import { createEditor } from '@shelamkoff/rector-core'
import { createParagraphPlugin } from '@shelamkoff/rector-plugin-paragraph'
import { createHeadingPlugin } from '@shelamkoff/rector-plugin-heading'
import { createTocSource, createTocPlugin } from '@shelamkoff/rector-toc-plugin'

const source = createTocSource()
const editor = createEditor({
  holder: document.querySelector('#editor'),
  plugins: [createParagraphPlugin(), createHeadingPlugin(), createTocPlugin({ source })],
})
source.bindEditor(editor)
editor.blocks.insert({ type: 'toc' })
~~~

Use one source per editor. Pass the same `inlinePlugins` list to the source and editor when headings contain inline widgets. Destroy the editor and source when removing the view.

If a bundler manages your styles, set `injectStyles: false` and import `@shelamkoff/rector-core/styles.css`, the styles of your block plugins and `@shelamkoff/rector-toc-plugin/styles.css`.

## Render saved documents

Use the [separate TOC renderer](https://github.com/Shelamkoff/rector-renderer-toc) for `createTocRenderer()`, `renderTocDocument()` and `applyTocAnchors()`. Update their import paths when moving from 0.1.x.

[MIT license](LICENSE)
