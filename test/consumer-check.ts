import { createTocPlugin, createTocSource, type TocData } from '@shelamkoff/rector-toc-plugin'
import type { BlockPluginDefinition } from '@shelamkoff/rector-model/plugin-kit/types'
import type { EditorOutputData } from '@shelamkoff/rector-model/types'
import { createTocRenderer } from '@shelamkoff/rector-renderer-toc'
const source = createTocSource()
const definition: BlockPluginDefinition<TocData> = createTocPlugin({ source })
const document: EditorOutputData = { version: '2.0.0', blocks: [] }
const renderer = createTocRenderer({ source })
void [definition, renderer, document]
