import { EditorRenderer } from '../../rector/renderer/index.js'
import { createTocRenderer, createTocSource, renderTocDocument, tocAnchorId, tocSchema } from '../../src/index.js'

const heading = (id, text) => ({ id, type: 'heading', dataVersion: 2, data: { level: 2, text } })
const toc = { id: 'toc', type: 'toc', ...tocSchema.encode(tocSchema.createDefault()) }
const doc = (...blocks) => ({ version: '2.0.0', blocks })
const headingSelector = '[data-block-type="heading"][data-block-id]'

function registerToc(renderer, source, anchorPrefix) {
  renderer.registerRenderer(createTocRenderer({ source, anchorPrefix, injectStyles: false }))
}

function articleRenderer(source, anchorPrefix) {
  const renderer = new EditorRenderer({ injectStyles: false, blockTypes: ['heading'] })
  registerToc(renderer, source, anchorPrefix)
  return renderer
}

function checkReentrantRender(equal) {
  const source = createTocSource()
  const renderer = articleRenderer(source, 'old-')
  const article = document.body.appendChild(document.createElement('article'))
  try {
    let firstTarget
    source.subscribe(headings => {
      if (headings[0]?.text !== 'Older publication') return
      firstTarget = article.querySelector(headingSelector).id
      registerToc(renderer, source, 'new-')
      renderTocDocument(renderer, doc(toc, heading('latest', 'Latest publication')), article,
        { source, anchorPrefix: 'new-' })
    })
    renderTocDocument(renderer, doc(toc, heading('older', 'Older publication')), article,
      { source, anchorPrefix: 'old-' })
    equal(firstTarget, tocAnchorId('older', 'old-'), 'source observers see the accepted heading fragment')
    equal(article.querySelector('nav a').textContent, 'Latest publication', 'reentrant render publishes the latest label')
    const id = tocAnchorId('latest', 'new-')
    equal(article.querySelector(headingSelector).id, id, 'reentrant render keeps the latest heading fragment')
    equal(article.querySelector('nav a').getAttribute('href'), `#${id}`, 'the latest link points to its heading')
  } finally {
    renderer.destroy()
    source.destroy()
    article.remove()
  }
}

function checkNestedArticleNavigation(equal) {
  const innerSource = createTocSource()
  const outerSource = createTocSource()
  const inner = articleRenderer(innerSource, 'inner-')
  const outer = articleRenderer(outerSource, 'outer-')
  const host = document.body.appendChild(document.createElement('div'))
  const article = host.attachShadow({ mode: 'open' }).appendChild(document.createElement('article'))
  try {
    outer.registerRenderer({
      type: 'embedded-article',
      schema: tocSchema,
      render(_block, _parseInline, { ownerDocument }) {
        const section = ownerDocument.createElement('section')
        renderTocDocument(inner, doc(toc, heading('shared', 'Inner title')), section,
          { source: innerSource, anchorPrefix: 'inner-' })
        return section
      },
    })
    const embed = { ...toc, id: 'embed', type: 'embedded-article' }
    renderTocDocument(outer, doc(toc, embed, heading('shared', 'Outer title')), article,
      { source: outerSource, anchorPrefix: 'outer-' })
    const section = article.querySelector('section')
    const innerHeading = section.querySelector(headingSelector)
    const outerHeading = [...article.querySelectorAll(headingSelector)].find(node => !section.contains(node))
    equal(innerHeading.id, tocAnchorId('shared', 'inner-'), 'the nested article keeps its separate fragment prefix')
    equal(outerHeading.id, tocAnchorId('shared', 'outer-'), 'the outer article assigns its own fragment prefix')

    const scrolled = []
    innerHeading.scrollIntoView = () => scrolled.push('inner')
    outerHeading.scrollIntoView = () => scrolled.push('outer')
    const hash = location.hash
    article.querySelector('nav a').click()
    section.querySelector('nav a').click()
    equal(scrolled, ['outer', 'inner'], 'each TOC scrolls to the matching heading inside its shadow article')
    equal(location.hash, hash, 'shadow article navigation leaves the document fragment alone')
  } finally {
    outer.destroy()
    inner.destroy()
    outerSource.destroy()
    innerSource.destroy()
    host.remove()
  }
}

export function checkTocStability(equal) {
  checkReentrantRender(equal)
  checkNestedArticleNavigation(equal)
}
