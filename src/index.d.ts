import type { IEditor } from '@shelamkoff/rector-model/core/publicTypes.js'
import type { BlockPluginDefinition } from '@shelamkoff/rector-model/plugin-kit/types'
import type { TocData, TocOptions, TocSource as DocumentSource, TocSourceOptions } from '@shelamkoff/rector-renderer-toc/shared'

export { TOC_TYPE, DEFAULT_TOC_DATA, tocSchema, normalizeTocData, htmlToText, collectTocHeadings, buildTocTree, tocAnchorId } from '@shelamkoff/rector-renderer-toc/shared'
export type { TocBlock, TocData, TocExtractionOptions, TocHeading, TocOptions, TocSourceOptions, TocTreeNode } from '@shelamkoff/rector-renderer-toc/shared'

export interface TocSource extends DocumentSource {
  bindEditor(editor: IEditor): () => void
}
export declare function createTocSource(options?: TocSourceOptions): TocSource
export declare function createTocPlugin(options: TocOptions): BlockPluginDefinition<TocData>
