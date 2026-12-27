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
const editorStyle = import.meta.resolve('@shelamkoff/rector-toc-plugin/styles.css')
const rendererStyle = import.meta.resolve('@shelamkoff/rector-renderer-toc/styles.css')
assert.notEqual(editorStyle, rendererStyle)
assert.deepEqual(plugin.styles.map(url => url.split('?')[0]), [editorStyle])
assert.deepEqual(renderer.styles.map(url => url.split('?')[0]), [rendererStyle])
assert.equal(typeof renderedSource.bindEditor, 'undefined')
assert.equal('createTocRenderer' in await import('@shelamkoff/rector-toc-plugin'), false)
assert.ok((await stat(fileURLToPath(rendererStyle))).isFile())
assert.ok((await stat(fileURLToPath(editorStyle))).isFile())
renderedSource.destroy()
source.destroy()
console.log('packed consumer: runtime exports and style path are valid')
