import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createEditor } from '@shelamkoff/rector-core'
import { EditorRenderer } from '@shelamkoff/rector-renderer'
import { createTocRenderer, createTocSource as createRenderSource } from '@shelamkoff/rector-renderer-toc'
import {
  createTocPlugin, createTocSource,
  collectTocHeadings, tocAnchorId,
} from '@shelamkoff/rector-toc-plugin'

assert.equal(typeof createEditor, 'function')
assert.equal(typeof EditorRenderer, 'function')
assert.equal(typeof tocAnchorId, 'function')
const documentData = {
  version: '2.0.0',
  blocks: [{ id: 'h', type: 'heading', dataVersion: 2, data: { text: 'Packed works', level: 2 } }],
}
const source = createTocSource({ document: documentData })
assert.deepEqual(collectTocHeadings(documentData).map(x => x.text), ['Packed works'])
const plugin = createTocPlugin({ source })
const renderedSource = createRenderSource({ document: documentData })
const renderer = createTocRenderer({ source: renderedSource })
assert.equal(plugin.type, renderer.type)
assert.equal(plugin.schema, renderer.schema)
assert.equal(plugin.styles[0], renderer.styles[0])
assert.equal(typeof renderedSource.bindEditor, 'undefined')
assert.equal('createTocRenderer' in await import('@shelamkoff/rector-toc-plugin'), false)
await stat(fileURLToPath(import.meta.resolve('@shelamkoff/rector-renderer-toc/styles.css')))
renderedSource.destroy()
await stat(fileURLToPath(import.meta.resolve('@shelamkoff/rector-toc-plugin/styles.css')))
source.destroy()
console.log('packed consumer: runtime exports and style path are valid')
