import {
  createTocSource, createTocPlugin,
  tocSchema, collectTocHeadings,
  type TocData, type TocSource, type TocHeading,
} from '../src/index.js'
import { createTocRenderer, renderTocDocument } from '@shelamkoff/rector-renderer-toc'
import type { EditorOutputData } from '@shelamkoff/rector-model/types'
import type { IEditor } from '@shelamkoff/rector-model/core/publicTypes.js'
import type { BlockPluginDefinition, InlinePluginDefinition } from '@shelamkoff/rector-model/plugin-kit/types'
import type { BlockRendererDefinition } from '@shelamkoff/rector-model/renderer/runtimeTypes.js'

const source: TocSource = createTocSource()
const options: TocData = tocSchema.createDefault()
const plugin: BlockPluginDefinition<TocData> = createTocPlugin({ source })
const renderer: BlockRendererDefinition = createTocRenderer({ source })
const documentData: EditorOutputData = { version: '2.0.0', blocks: [] }
const headings: readonly TocHeading[] = collectTocHeadings(documentData)
const saved: Readonly<TocData> = tocSchema.decode({ dataVersion: 1, data: options }).data
const inlineDefinitions: readonly InlinePluginDefinition[] = []
const sourceWithInlineDefinitions: TocSource = createTocSource({ inlinePlugins: inlineDefinitions })
const derived = collectTocHeadings(documentData, { inlinePlugins: inlineDefinitions })
void [plugin, renderer, headings, saved, sourceWithInlineDefinitions, derived]
void renderTocDocument
const bind = (editor: IEditor) => source.bindEditor(editor)
void bind
