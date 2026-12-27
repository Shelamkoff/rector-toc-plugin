import test from 'node:test'
import assert from 'node:assert/strict'
import { createTocPlugin, createTocSource, tocAnchorId } from '../src/index.js'

class FakeElement {
  constructor(doc, tag) {
    this.ownerDocument = doc
    this.tagName = tag.toUpperCase()
    this.children = []
    this.parentElement = null
    this.dataset = {}
    this.className = ''
    this.id = ''
    this.attributes = new Map()
    this.events = new Map()
    this.value = ''
    this.checked = false
    this._text = ''
    this.contentEditable = ''
  }
  set textContent(value) { this.children = []; this._text = String(value) }
  get textContent() { return this._text + this.children.map(child => child.textContent).join('') }
  appendChild(child) { this.children.push(child); child.parentElement = this; return child }
  append(...children) { children.forEach(child => this.appendChild(child)) }
  replaceChildren(...children) { this.children.forEach(c => { c.parentElement = null }); this.children = []; this._text = ''; this.append(...children) }
  setAttribute(name, value) { this.attributes.set(name, String(value)) }
  getAttribute(name) { return this.attributes.get(name) ?? null }
  hasAttribute(name) { return this.attributes.has(name) }
  addEventListener(type, callback) { const group = this.events.get(type) ?? new Set(); group.add(callback); this.events.set(type, group) }
  removeEventListener(type, callback) { this.events.get(type)?.delete(callback) }
  emit(type, event) { for (const callback of this.events.get(type) ?? []) callback(event) }
  contains(node) { return node === this || this.children.some(child => child.contains(node)) }
  closest(selector) {
    if (selector === '.oe-editor' && this.className.split(' ').includes('oe-editor')) return this
    return this.parentElement?.closest(selector) ?? null
  }
  querySelectorAll(selector) {
    const result = []
    const walk = node => {
      for (const child of node.children) {
        if (selector === '[data-block-type="heading"][data-block-id]'
          && child.dataset.blockType === 'heading' && child.dataset.blockId) result.push(child)
        walk(child)
      }
    }
    walk(this)
    return result
  }
  scrollIntoView() { this.scrolled = true }
  focus() { this.focused = true }
}
const document = { createElement(tag) { return new FakeElement(this, tag) } }
const documentData = {
  version: '2.0.0', blocks: [
    { id: 'h2', type: 'heading', dataVersion: 2, data: { level: 2, text: 'Start' } },
    { id: 'toc', type: 'toc', dataVersion: 1, data: { title: 'Contents', minLevel: 2, maxLevel: 6, numbered: false } },
    { id: 'h3', type: 'heading', dataVersion: 2, data: { level: 3, text: 'Child' } },
  ],
}

test('block plugin produces a usable Rector v2 contract and updates a live view', () => {
  const source = createTocSource({ document: documentData })
  const definition = createTocPlugin({ source, injectStyles: false })
  assert.equal(definition.type, 'toc')
  assert.equal(definition.schema.currentVersion, 1)
  assert.ok(Object.isFrozen(definition) && Object.isFrozen(definition.styles))
  assert.deepEqual(definition.styles, [])
  const runtime = definition.setup({ ownerDocument: document, signal: new AbortController().signal })
  const controller = new AbortController()
  const block = runtime.create(definition.schema.createDefault(), {
    ownerDocument: document, signal: controller.signal, isReadOnly: () => false,
  })
  assert.equal(block.element.tagName, 'NAV')
  assert.equal(block.element.children[1].tagName, 'UL')
  assert.equal(block.element.children[1].children[0].children[1].tagName, 'UL')
  assert.equal(block.element.children[1].children[0].children[0].getAttribute('href'), '#'+tocAnchorId('h2'))
  source.setDocument({ version: '2.0.0', blocks: documentData.blocks.slice(1) })
  assert.equal(block.element.children[1].children[0].children[0].textContent, 'Child')
  assert.deepEqual(block.read(), definition.schema.createDefault())
  block.update({ title: '', minLevel: 3, maxLevel: 4, numbered: true })
  assert.equal(block.element.children.length, 1)
  assert.equal(block.element.children[0].tagName, 'OL')
  assert.deepEqual(block.read(), { title: '', minLevel: 3, maxLevel: 4, numbered: true })
  controller.abort()
  block.destroy()
  source.setDocument({ version: '2.0.0', blocks: documentData.blocks })
  assert.equal(block.element.children.length, 1) // retired view not touched
  runtime.destroy()
  source.destroy()
})

test('tune settings commit schema-compatible single transactions', t => {
  const source = createTocSource()
  const def = createTocPlugin({ source })
  const controller = new AbortController()
  const translations = { settingsTitle: 'Titel', minLevel: 'Erste Ebene', maxLevel: 'Letzte Ebene', numbered: 'Nummeriert' }
  const runtime = def.setup({ t: (key, fallback) => translations[key] ?? fallback })
  let current = def.schema.createDefault()
  let readOnly = false
  const block = runtime.create(current, {
    ownerDocument: document,
    signal: controller.signal,
    isReadOnly: () => readOnly,
    getData: () => current,
    updateData: producer => { current = def.schema.encode(producer(current)).data },
  })
  t.after(() => { controller.abort(); block.destroy(); runtime.destroy(); source.destroy() })
  assert.equal(def.capabilities.settings, undefined)
  const [settings] = block.tuneItems()
  assert.equal(settings.id, 'toc-settings')
  const panel = settings.render()
  panel.isConnected = true
  assert.deepEqual(panel.children.map(label => label.children[0].textContent), Object.values(translations))
  const [title, minLevel, maxLevel, numbered] = panel.children.map(label => label.children[1])
  title.value = 'Navigation'; title.emit('change', {})
  minLevel.value = '5'; minLevel.emit('change', {})
  maxLevel.value = '3'; maxLevel.emit('change', {})
  numbered.checked = true; numbered.emit('change', {})
  assert.deepEqual(current, { title: 'Navigation', minLevel: 3, maxLevel: 3, numbered: true })
  assert.equal(minLevel.value, '3', 'panel must reflect auto-adjusted minimum')
  assert.equal(maxLevel.value, '3', 'panel must reflect canonical maximum')
  assert.equal(settings.render().children[0].children[1].value, current.title)
  panel.isConnected = false
  title.value = 'Retired'; title.emit('change', {})
  assert.equal(current.title, 'Navigation')
  readOnly = true
  assert.deepEqual(block.tuneItems(), [])
})

test('navigation inside editor scrolls only its own target and cleans click handlers', () => {
  const source = createTocSource({ document: documentData })
  const plugin = createTocPlugin({ source, injectStyles: false })
  const controller = new AbortController()
  const instance = plugin.setup({}).create(plugin.schema.createDefault(), {
    ownerDocument: document, signal: controller.signal, isReadOnly: () => true,
  })
  const editorRoot = document.createElement('div'); editorRoot.className = 'oe-editor'
  const heading = document.createElement('h2'); heading.dataset.blockType = 'heading'; heading.dataset.blockId = 'h2'
  const nestedEditor = document.createElement('div'); nestedEditor.className = 'oe-editor'
  const nestedHeading = document.createElement('h2'); nestedHeading.dataset.blockType = 'heading'; nestedHeading.dataset.blockId = 'h2'
  nestedEditor.append(nestedHeading)
  editorRoot.append(nestedEditor, instance.element, heading)
  const link = instance.element.children[1].children[0].children[0]
  let prevented = false
  instance.element.emit('click', { button: 0, target: { closest() { return link } }, preventDefault() { prevented = true } })
  assert.equal(prevented, true)
  assert.equal(heading.scrolled, true)
  assert.equal(nestedHeading.scrolled, undefined)
  instance.destroy()
  assert.equal(instance.element.events.get('click').size, 0)
  source.destroy()
})

test('aborting during TOC registration immediately releases the source subscription', () => {
  const controller = new AbortController()
  let releases = 0
  const source = {
    getHeadings: () => [],
    subscribe() {
      controller.abort()
      return () => { releases++ }
    },
  }
  const plugin = createTocPlugin({ source, injectStyles: false })
  const runtime = plugin.setup({})
  const instance = runtime.create(plugin.schema.createDefault(), {
    ownerDocument: document, signal: controller.signal, isReadOnly: () => false,
  })
  assert.equal(releases, 1, 'a retired block cannot retain an active TOC subscription')
  instance.destroy()
  assert.equal(releases, 1, 'cleanup must not release the same subscription twice')
  runtime.destroy()
})

test('block abort followed by destroy releases an external TOC subscription exactly once', () => {
  const controller = new AbortController()
  let releases = 0
  const source = {
    getHeadings: () => [],
    subscribe: () => () => { releases++ },
  }
  const plugin = createTocPlugin({ source, injectStyles: false })
  const runtime = plugin.setup({})
  const instance = runtime.create(plugin.schema.createDefault(), {
    ownerDocument: document, signal: controller.signal, isReadOnly: () => false,
  })
  controller.abort()
  assert.equal(releases, 1, 'abort releases the source subscription')
  instance.destroy()
  assert.equal(releases, 1, 'block destruction is idempotent after abort')
  runtime.destroy()
})

test('a failed TOC block initialization releases its detached navigation listener', () => {
  let navigation
  const ownerDocument = {
    createElement(tag) {
      const element = document.createElement(tag)
      if (tag === 'nav') navigation = element
      return element
    },
  }
  const plugin = createTocPlugin({
    injectStyles: false,
    source: {
      getHeadings() { throw new Error('Cannot get heading snapshot') },
      subscribe() { throw new Error('Must not subscribe after failed snapshot') },
    },
  })
  assert.throws(() => plugin.setup({}).create(plugin.schema.createDefault(), {
    ownerDocument,
    signal: new AbortController().signal,
  }), /Cannot get heading snapshot/)
  assert.ok(navigation, 'a navigation view was allocated before the source failure')
  assert.equal(navigation.events.get('click')?.size ?? 0, 0,
    'failed TOC block construction must retire its DOM click listener')
})

test('a rejected initial TOC block data releases its detached navigation listener', () => {
  let navigation
  const ownerDocument = {
    createElement(tag) {
      const element = document.createElement(tag)
      if (tag === 'nav') navigation = element
      return element
    },
  }
  const source = { getHeadings() { return [] }, subscribe() { return () => {} } }
  const plugin = createTocPlugin({ source, injectStyles: false })
  assert.throws(() => plugin.setup({}).create({ title: null }, {
    ownerDocument,
    signal: new AbortController().signal,
  }), /title/)
  assert.ok(navigation)
  assert.equal(navigation.events.get('click')?.size ?? 0, 0,
    'invalid initial TOC data must not leak a view event listener')
})

test('an empty outline remains a focusable block and receives new headings while read-only', () => {
  const source = createTocSource({ document: { version: '2.0.0', blocks: [] } })
  const definition = createTocPlugin({ source, injectStyles: false })
  const controller = new AbortController()
  const runtime = definition.setup({ ownerDocument: document, signal: controller.signal })
  const initial = definition.schema.createDefault()
  const block = runtime.create(initial, {
    ownerDocument: document, signal: controller.signal, isReadOnly: () => false,
  })
  try {
    assert.equal(definition.capabilities.empty.isEmpty(initial), false)
    block.setReadOnly(true)
    block.focus()
    assert.equal(block.element.focused, true)
    source.setDocument(documentData)
    assert.equal(block.element.children[1].children[0].children[0].textContent, 'Start')
    assert.deepEqual(block.read(), initial)
  } finally {
    controller.abort()
    block.destroy()
    runtime.destroy()
    source.destroy()
  }
})

test('the TOC rejects incomplete adapters and preserves an explicitly supplied stylesheet', () => {
  const source = createTocSource()
  try {
    assert.throws(() => source.bindEditor({ save() {} }), /editor handle/)
    assert.throws(() => createTocPlugin({ source: {} }), /source/)
    assert.throws(() => createTocPlugin({ source, navigate: true }), /navigate/)
    assert.throws(() => createTocPlugin({ source, css: 42 }), /css/)
    const custom = createTocPlugin({ source, css: 'local-toc.css', injectStyles: false })
    assert.deepEqual(custom.styles, ['local-toc.css'])
    const broken = createTocPlugin({ source: { getHeadings: () => [], subscribe() {} } })
    const runtime = broken.setup({})
    try {
      assert.throws(() => runtime.create(broken.schema.createDefault(), {
        ownerDocument: document, signal: new AbortController().signal,
      }), /unsubscribe/)
    } finally { runtime.destroy() }
  } finally { source.destroy() }
})

test('the editor localizes the empty outline and preserves an authored title', () => {
  const source = createTocSource({ document: { version: '2.0.0', blocks: [] } })
  const definition = createTocPlugin({ source, injectStyles: false })
  const controller = new AbortController()
  const t = (key, fallback) => ({ title: 'Inhalt', noHeadings: 'Keine Überschriften' })[key] ?? fallback
  const context = { ownerDocument: document, signal: controller.signal, t }
  const runtime = definition.setup(context)
  const data = { ...definition.schema.createDefault(), title: '' }
  const block = runtime.create(data, { ...context, isReadOnly: () => false })
  try {
    assert.equal(block.element.textContent, 'Keine Überschriften')
    assert.equal(block.element.getAttribute('aria-label'), 'Inhalt')
    block.update({ ...data, title: 'Overview' })
    assert.equal(block.element.getAttribute('aria-label'), 'Overview')
  } finally { controller.abort(); block.destroy(); runtime.destroy(); source.destroy() }
})
