import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createTocPlugin, createTocRenderer, createTocSource, applyTocAnchors, tocAnchorId,
  renderTocDocument,
} from '../src/index.js'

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

test('settings panel commits schema-compatible single transactions', () => {
  const source = createTocSource()
  const def = createTocPlugin({ source })
  let current = def.schema.createDefault()
  const panel = def.capabilities.settings.render({
    ownerDocument: document,
    getData: () => current,
    updateData: producer => { current = def.schema.encode(producer(current)).data },
  })
  const [title, minLevel, maxLevel, numbered] = panel.children.map(label => label.children[1])
  title.value = 'Navigation'; title.emit('change', {})
  minLevel.value = '5'; minLevel.emit('change', {})
  maxLevel.value = '3'; maxLevel.emit('change', {})
  numbered.checked = true; numbered.emit('change', {})
  assert.deepEqual(current, { title: 'Navigation', minLevel: 3, maxLevel: 3, numbered: true })
  assert.equal(minLevel.value, '3', 'panel must reflect auto-adjusted minimum')
  assert.equal(maxLevel.value, '3', 'panel must reflect canonical maximum')
  source.destroy()
})

test('renderer subscriptions clean up and headings get stable anchors', () => {
  const source = createTocSource({ document: documentData })
  const renderer = createTocRenderer({ source, injectStyles: false })
  assert.equal(renderer.type, 'toc')
  const toc = renderer.render(documentData.blocks[1], null, { ownerDocument: document })
  assert.equal(toc.textContent, 'ContentsStartChild')
  source.setDocument({ version: '2.0.0', blocks: documentData.blocks.slice(1) })
  assert.equal(toc.textContent, 'ContentsChild')
  renderer.destroy(toc)
  source.setDocument(documentData)
  assert.equal(toc.textContent, 'ContentsChild')
  const root = document.createElement('div')
  const heading = document.createElement('h2')
  heading.dataset.blockType = 'heading'
  heading.dataset.blockId = 'h2'
  root.append(heading)
  assert.equal(applyTocAnchors(root), 1)
  assert.equal(heading.id, tocAnchorId('h2'))
  const mockRenderer = { renderTo(_doc, container) { container.appendChild(document.createElement('nav')) } }
  renderTocDocument(mockRenderer, documentData, root, { source })
  assert.deepEqual(source.getHeadings().map(h => h.id), ['h2', 'h3'])
  source.destroy()
})

test('a custom source can update its heading record without replacing the mounted link', () => {
  const entry = { id: 'h2', level: 2, text: 'Previous title' }
  const entries = [entry]
  let notify
  const source = {
    getHeadings: () => entries,
    subscribe(callback) {
      notify = callback
      return () => { notify = undefined }
    },
  }
  const renderer = createTocRenderer({ source, injectStyles: false })
  const view = renderer.render(documentData.blocks[1], null, { ownerDocument: document })
  const link = view.children[1].children[0].children[0]
  assert.equal(link.textContent, 'Previous title')

  entry.text = 'Updated title'
  notify(entries)

  assert.equal(view.children[1].children[0].children[0], link)
  assert.equal(link.textContent, 'Updated title')
  renderer.destroy(view)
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

test('a rejected output render must not publish headings from the failed document', () => {
  const source = createTocSource({ document: documentData })
  const invalid = { version: '2.0.0', blocks: [
    { id: 'invalid', type: 'heading', dataVersion: 99, data: { text: 'Rejected heading', level: 2 } },
  ] }
  assert.throws(() => renderTocDocument({
    renderTo() { throw new Error('invalid document') },
  }, invalid, document.createElement('div'), { source }), /invalid document/)
  assert.deepEqual(source.getHeadings().map(item => item.text), ['Start', 'Child'])
  source.destroy()
})

test('TOC source observers receive a snapshot after the matching fragment targets exist', () => {
  const source = createTocSource()
  const container = document.createElement('div')
  const heading = document.createElement('h2')
  heading.dataset.blockType = 'heading'
  heading.dataset.blockId = 'h2'
  const renderer = { renderTo(_doc, target) { target.append(heading) } }
  const seen = []
  source.subscribe(() => { seen.push(heading.id) })

  renderTocDocument(renderer, documentData, container, { source, anchorPrefix: 'article-' })

  assert.deepEqual(seen, ['article-00680032'])
  source.destroy()
})

for (const [label, blocks] of [
  ['a replacement heading', [{ id: 'next', type: 'heading', dataVersion: 2, data: { text: 'Next', level: 2 } }]],
  ['an empty document', []],
]) {
  test(`invalid TOC anchor prefix leaves the prior output intact for ${label}`, () => {
    const source = createTocSource({ document: documentData })
    const root = document.createElement('div')
    const previousHeading = document.createElement('h2')
    root.append(previousHeading)
    const renderer = {
      renderTo(data, target) {
        target.replaceChildren(...data.blocks.map(block => {
          const element = document.createElement('h2')
          element.dataset.blockType = 'heading'
          element.dataset.blockId = block.id
          return element
        }))
      },
    }

    assert.throws(() => renderTocDocument(renderer, { version: '2.0.0', blocks }, root, {
      source, anchorPrefix: 'invalid prefix',
    }), /anchor prefix/)
    assert.equal(root.children.length, 1)
    assert.equal(root.children[0], previousHeading)
    assert.deepEqual(source.getHeadings().map(item => item.text), ['Start', 'Child'])
    source.destroy()
  })
}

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


test('a failing TOC heading projection must not change the mounted renderer output', () => {
  const documentBefore = {
    version: '2.0.0',
    blocks: [{ id: 'before', type: 'heading', dataVersion: 2, data: { text: 'Before', level: 2 } }],
  }
  const source = createTocSource({
    document: documentBefore,
    textFromBlock(block) {
      if (block.id === 'bad') throw new Error('Cannot extract heading')
      return block.data.text
    },
  })
  const requested = {
    version: '2.0.0',
    blocks: [{ id: 'bad', type: 'heading', dataVersion: 2, data: { text: 'After', level: 2 } }],
  }
  let rendered = false
  assert.throws(() => renderTocDocument({
    renderTo() { rendered = true },
  }, requested, document.createElement('div'), { source }), /Cannot extract heading/)
  assert.equal(rendered, false, 'renderer must not mutate output after invalid TOC projection')
  assert.deepEqual(source.getHeadings().map(entry => entry.text), ['Before'])
  source.destroy()
})

test('a source retired while preparing headings leaves the mounted document in place', () => {
  const source = createTocSource({
    textFromBlock(block) {
      source.destroy()
      return block.data.text
    },
  })
  const container = document.createElement('div')
  const oldHeading = document.createElement('h2')
  container.append(oldHeading)
  const renderer = { renderTo(_doc, target) { target.replaceChildren() } }

  assert.throws(() => renderTocDocument(renderer, documentData, container, { source }), /source is destroyed/)
  assert.equal(container.children[0], oldHeading)
})


test('a failed TOC renderer subscription releases its detached navigation listeners', () => {
  let nav
  const ownerDocument = {
    createElement(tag) {
      const element = document.createElement(tag)
      if (tag === 'nav') nav = element
      return element
    },
  }
  const renderer = createTocRenderer({
    injectStyles: false,
    source: {
      getHeadings: () => [],
      subscribe() { throw new Error('subscription rejected') },
    },
  })
  assert.throws(
    () => renderer.render(documentData.blocks[1], null, { ownerDocument }),
    /subscription rejected/,
  )
  assert.ok(nav)
  assert.equal(nav.events.get('click')?.size ?? 0, 0,
    'a discarded TOC view must not retain listeners')
})

test('a failing renderer unsubscribe cannot prevent navigation cleanup', () => {
  let calls = 0
  const renderer = createTocRenderer({
    injectStyles: false,
    source: {
      getHeadings: () => [],
      subscribe() {
        return () => { calls++; throw new Error('unsubscribe rejected') }
      },
    },
  })
  const nav = renderer.render(documentData.blocks[1], null, { ownerDocument: document })
  assert.equal(nav.events.get('click')?.size, 1)
  assert.throws(() => renderer.destroy(nav), /unsubscribe rejected/)
  assert.equal(nav.events.get('click')?.size, 0,
    'renderer must release own DOM listeners independently of source cleanup')
  assert.doesNotThrow(() => renderer.destroy(nav))
  assert.equal(calls, 1)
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

function pendingFragmentFixture({ throwOnScroll = false } = {}) {
  const events = new Map()
  const timers = new Map()
  let timerId = 0
  let fragment = ''
  let fragmentWrites = 0
  const location = {
    get href() { return 'https://example.test/article' + fragment },
    get hash() { return fragment },
    set hash(value) { fragmentWrites++; fragment = value },
  }
  const doc = {
    createElement(tag) { return new FakeElement(this, tag) },
    onscrollend: null,
    addEventListener(type, fn) {
      const group = events.get(type) ?? new Set()
      group.add(fn)
      events.set(type, group)
    },
    removeEventListener(type, fn) { events.get(type)?.delete(fn) },
    defaultView: {
      location,
      setTimeout(fn, delay) { const id = ++timerId; timers.set(id, { fn, delay }); return id },
      clearTimeout(id) { timers.delete(id) },
      matchMedia() { return { matches: false } },
    },
  }
  doc.defaultView.document = doc
  const source = createTocSource({ document: documentData })
  const renderer = createTocRenderer({ source, injectStyles: false })
  const root = doc.createElement('article')
  root.scrollHeight = 1200
  root.clientHeight = 200
  root.scrollWidth = root.clientWidth = 400
  root.scrollTop = root.scrollLeft = 0
  root.scrollTo = ({ top, left }) => { root.scrollTop = top; root.scrollLeft = left }
  doc.scrollingElement = root
  const nav = renderer.render(documentData.blocks[1], null, { ownerDocument: doc })
  const heading = doc.createElement('h2')
  heading.dataset.blockType = 'heading'
  heading.dataset.blockId = 'h2'
  heading.getRootNode = () => doc
  heading.scrollIntoView = ({ behavior }) => {
    if (behavior === 'smooth' && throwOnScroll) throw new Error('scroll failed')
    root.scrollTop = behavior === 'smooth' ? 100 : 800
    if (behavior === 'smooth') {
      for (const fn of events.get('scroll') ?? []) fn({ target: doc })
    }
  }
  root.append(nav, heading)
  applyTocAnchors(root)
  const link = nav.children[1].children[0].children[0]
  link.isConnected = true
  link.hash = link.getAttribute('href')
  link.href = location.href + link.hash
  const click = () => nav.emit('click', {
    button: 0, isTrusted: true, target: { closest() { return link } },
    preventDefault() {},
  })
  const timer = delay => [...timers.values()].find(entry => entry.delay === delay)?.fn
  const destroy = () => { renderer.destroy(nav); source.destroy() }
  const clean = () => {
    assert.equal(timers.size, 0)
    assert.equal(events.get('scroll')?.size ?? 0, 0)
    assert.equal(events.get('scrollend')?.size ?? 0, 0)
  }
  return { click, timer, destroy, clean, location, link, root, writes: () => fragmentWrites }
}

test('published TOC completes and releases scrolling when scrollend never arrives', () => {
  const fixture = pendingFragmentFixture()
  try {
    fixture.click()
    fixture.timer(100)()
    assert.equal(fixture.location.hash, '')
    const deadline = fixture.timer(2000)
    assert.ok(deadline, 'incomplete scrolling must have a finite deadline')
    deadline()
    fixture.clean()
    assert.equal(fixture.location.hash, fixture.link.hash)
    assert.equal(fixture.root.scrollTop, 800)
    deadline()
    assert.equal(fixture.writes(), 1, 'a retired timeout cannot publish the fragment twice')
  } finally { fixture.destroy() }
})

test('retiring a TOC with unfinished scrolling revokes the deadline callback', () => {
  const fixture = pendingFragmentFixture()
  fixture.click()
  const deadline = fixture.timer(2000)
  assert.ok(deadline)
  fixture.destroy()
  fixture.clean()
  deadline()
  assert.equal(fixture.writes(), 0)
})

test('a failed smooth scroll releases the pending fragment operation', () => {
  const fixture = pendingFragmentFixture({ throwOnScroll: true })
  try {
    assert.throws(fixture.click, /scroll failed/)
    fixture.clean()
    assert.equal(fixture.writes(), 0)
  } finally { fixture.destroy() }
})
