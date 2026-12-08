import { buildTocTree, normalizeTocData, tocAnchorId } from './model.js'

const HEADING_ROOTS = '[data-block-type="heading"][data-block-id]'
const fragmentRequests = new WeakMap()

function belongsToDocumentScope(heading, scope) {
  const parentBlock = heading.parentElement?.closest?.('[data-block-type][data-block-id]')
  return !parentBlock || parentBlock === scope || !scope.contains(parentBlock)
}

function findHeadingInScope(nav, id) {
  const editor = nav.closest?.('.oe-editor')
  const scope = editor ?? nav.parentElement
  if (!scope?.querySelectorAll) return null
  for (const element of scope.querySelectorAll(HEADING_ROOTS)) {
    if (element.dataset.blockId === id && belongsToDocumentScope(element, scope)
      && (!editor || element.closest('.oe-editor') === editor)) {
      return element
    }
  }
  return null
}

function scrollOffsets(heading) {
  const offsets = []
  for (let element = heading.parentElement; element; element = element.parentElement) {
    if (element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth) {
      offsets.push({ element, top: element.scrollTop, left: element.scrollLeft })
    }
  }
  return offsets
}

function watchScrolling(window, offsets, finish) {
  const { document } = window
  const tracked = new Map(offsets.map(offset => [
    offset.element === document.scrollingElement ? document : offset.element,
    offset,
  ]))
  const moving = new Set()
  let active = true
  let idleTimer
  let deadlineTimer
  const stop = () => {
    if (!active) return
    active = false
    window.clearTimeout(idleTimer)
    window.clearTimeout(deadlineTimer)
    document.removeEventListener('scroll', scroll, true)
    document.removeEventListener('scrollend', scrollEnd, true)
  }
  const complete = () => {
    if (!active) return
    stop()
    finish()
  }
  const scroll = event => {
    if (!active) return
    // The host may have positioned the link just before activation. Its
    // queued events still see our starting offset and aren't our movement.
    const offset = tracked.get(event.target)
    if (offset && (offset.element.scrollTop !== offset.top || offset.element.scrollLeft !== offset.left)) {
      moving.add(event.target)
    }
  }
  const scrollEnd = event => {
    if (active && moving.delete(event.target) && moving.size === 0) complete()
  }
  document.addEventListener('scroll', scroll, true)
  document.addEventListener('scrollend', scrollEnd, true)
  // An already visible or clamped target can require no motion at all.
  idleTimer = window.setTimeout(() => { if (moving.size === 0) complete() }, 100)
  // Interrupted scrolling or a missing scrollend must not keep the document
  // listeners and pending fragment indefinitely. Finish through the same
  // ownership checks as a normal scrollend, at most once.
  deadlineTimer = window.setTimeout(complete, 2000)
  return stop
}

export function createTocView(document, { anchorPrefix, navigate } = {}) {
  const nav = document.createElement('nav')
  nav.className = 'rector-toc'
  // A block can be focused programmatically without adding a redundant Tab stop;
  // its links remain in the regular keyboard navigation order.
  nav.tabIndex = -1
  nav.contentEditable = 'false'
  let destroyed = false
  let cancelFragmentScroll = null
  const handleClick = event => {
    const target = event.target?.closest?.('a[data-toc-target]')
    if (!target || !nav.contains(target)) return
    const blockId = target.dataset.tocTarget
    if (typeof navigate === 'function') {
      const handled = navigate(blockId, { event, nav })
      if (handled !== false) event.preventDefault()
      return
    }
    if (event.defaultPrevented || event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const ownerDocument = target.ownerDocument
    const targetContext = target.target || ownerDocument.querySelector?.('base[target]')?.target
    if (target.hasAttribute('download') || (targetContext && targetContext.toLowerCase() !== '_self')) return
    fragmentRequests.get(ownerDocument)?.()
    // The editor owns heading wrappers, which intentionally lack HTML IDs.
    // The standalone renderer can add permanent fragment IDs separately.
    const heading = findHeadingInScope(nav, blockId)
    if (!heading) return
    const fragment = '#' + tocAnchorId(blockId, anchorPrefix)
    const window = ownerDocument.defaultView
    const reducedMotion = window?.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if ('#' + heading.id !== fragment || heading.getRootNode?.() !== ownerDocument) {
      // Browser fragments only address the document tree. A shadow root
      // needs the same scoped scroll as an editor without fragment IDs.
      event.preventDefault()
      heading.scrollIntoView?.({
        block: 'start',
        behavior: event.isTrusted ? (reducedMotion ? 'instant' : 'smooth') : 'auto',
      })
      return
    }

    if (!event.isTrusted || !window
      || typeof heading.scrollIntoView !== 'function' || target.getAttribute('href') !== fragment) return
    const address = window.location
    const previousUrl = address.href
    if (target.href.split('#')[0] !== previousUrl.split('#')[0]) return

    if (reducedMotion) {
      event.preventDefault()
      if (address.hash !== target.hash) address.hash = target.hash
      // Native fragment scrolling can inherit smooth scrolling from the host.
      heading.scrollIntoView({ block: 'start', behavior: 'instant' })
      return
    }
    if (!('onscrollend' in ownerDocument)) return

    const offsets = scrollOffsets(heading)
    const stopWatching = watchScrolling(window, offsets, () => {
      cancel()
      if (destroyed || address.href !== previousUrl
        || !target.isConnected || target.ownerDocument !== ownerDocument || !nav.contains(target)
        || target.getAttribute('href') !== fragment || '#' + heading.id !== fragment
        || heading.getRootNode() !== ownerDocument || findHeadingInScope(nav, blockId) !== heading) return
      if (address.hash === target.hash) return
      // Native navigation records the click's original position for Back,
      // then moves to the heading and publishes the real fragment in this turn.
      for (const { element, top, left } of offsets) {
        if (element.scrollTop !== top || element.scrollLeft !== left) {
          element.scrollTo({ top, left, behavior: 'instant' })
        }
      }
      address.hash = target.hash
      heading.scrollIntoView({ block: 'start', behavior: 'instant' })
    })
    const cancel = () => {
      stopWatching()
      if (fragmentRequests.get(ownerDocument) === cancel) fragmentRequests.delete(ownerDocument)
      if (cancelFragmentScroll === cancel) cancelFragmentScroll = null
    }
    cancelFragmentScroll = cancel
    fragmentRequests.set(ownerDocument, cancel)
    event.preventDefault()
    try {
      heading.scrollIntoView({ block: 'start', behavior: 'smooth' })
    } catch (error) {
      cancel()
      throw error
    }
  }
  nav.addEventListener('click', handleClick)

  let previousLayout = null
  let previousVisible = []
  let renderedLinks = new Map()
  let rendering = false
  let pending = null

  const project = ({ config, visible }) => {
    const layout = JSON.stringify([config.title, config.minLevel, config.maxLevel, config.numbered])
    const stable = previousLayout === layout
      && previousVisible.length === visible.length
      && visible.every((item, index) => item.id === previousVisible[index].id
        && item.level === previousVisible[index].level
        && renderedLinks.has(item.id))
    if (stable) {
      // A single heading edit changes only its text. Retain every link,
      // nested list, focus owner, listener and structural DOM node.
      for (let index = 0; index < visible.length && !destroyed; index++) {
        const entry = visible[index]
        if (entry.text !== previousVisible[index].text) {
          renderedLinks.get(entry.id).textContent = entry.text
        }
      }
      if (!destroyed) previousVisible = visible
      return
    }
    const children = []
    const links = new Map()
    if (config.title) {
      const title = document.createElement('div')
      title.className = 'rector-toc__title'
      title.textContent = config.title
      children.push(title)
    }
    const buildList = nodes => {
      const list = document.createElement(config.numbered ? 'ol' : 'ul')
      list.className = 'rector-toc__list'
      for (const node of nodes) {
        const item = document.createElement('li')
        item.className = 'rector-toc__item'
        item.dataset.headingLevel = String(node.level)
        const link = document.createElement('a')
        link.className = 'rector-toc__link'
        link.dataset.tocTarget = node.id
        link.setAttribute('href', '#' + tocAnchorId(node.id, anchorPrefix))
        link.textContent = node.text
        links.set(node.id, link)
        item.appendChild(link)
        if (node.children.length) item.appendChild(buildList(node.children))
        list.appendChild(item)
      }
      return list
    }
    const roots = buildTocTree(visible, config)
    if (roots.length) children.push(buildList(roots))
    else {
      const empty = document.createElement('p')
      empty.className = 'rector-toc__empty'
      empty.textContent = 'No headings'
      children.push(empty)
    }
    nav.replaceChildren()
    if (!destroyed) {
      nav.append(...children)
      nav.setAttribute('aria-label', config.title || 'Table of contents')
      previousLayout = layout
      previousVisible = visible
      renderedLinks = links
    }
  }

  const activeElement = () => nav.getRootNode?.()?.activeElement ?? document.activeElement
  const render = (data, headings) => {
    if (destroyed) return
    const config = normalizeTocData(data)
    const visible = []
    for (const entry of headings) {
      const level = entry.level
      if (level >= config.minLevel && level <= config.maxLevel) {
        // A custom source can keep mutable heading records between notifications.
        visible.push({ id: entry.id, level, text: entry.text })
      }
    }
    pending = { config, visible }
    if (rendering) return

    const active = activeElement()
    const focusedId = active && nav.contains(active)
      ? active.closest?.('a[data-toc-target]')?.dataset.tocTarget
      : null
    let restoredByHost = false
    const watchFocus = event => {
      const { target } = event
      if (target !== active && target !== document.body && target !== document.documentElement) {
        restoredByHost = true
      }
    }
    // A host can focus another control and deliberately blur it before the
    // replacement finishes. A neutral activeElement alone misses that transfer.
    if (focusedId) document.addEventListener('focusin', watchFocus, true)
    rendering = true
    try {
      // Replacing a focused node can synchronously publish a new source from
      // blur. Apply that snapshot after the current DOM replacement finishes.
      while (pending && !destroyed) {
        const next = pending
        pending = null
        project(next)
      }
    } finally {
      rendering = false
      pending = null
      if (focusedId) document.removeEventListener('focusin', watchFocus, true)
    }
    const currentFocus = activeElement()
    if (!destroyed && focusedId && !restoredByHost
      && (!currentFocus || currentFocus === document.body || currentFocus === document.documentElement)) {
      const target = renderedLinks.get(focusedId) ?? nav
      target.focus({ preventScroll: true })
    }
  }

  return {
    element: nav,
    render,
    destroy() {
      if (destroyed) return
      destroyed = true
      cancelFragmentScroll?.()
      nav.removeEventListener('click', handleClick)
      renderedLinks.clear()
      previousVisible = []
      pending = null
    },
  }
}

/** Add permanent fragment targets after EditorRenderer.renderTo or render(). */
export function applyTocAnchors(container, { anchorPrefix } = {}) {
  if (!container || typeof container.querySelectorAll !== 'function') {
    throw new TypeError('applyTocAnchors requires an element container')
  }
  let count = 0
  for (const heading of container.querySelectorAll(HEADING_ROOTS)) {
    // A block can render an independent nested article with its own prefix.
    if (!belongsToDocumentScope(heading, container)) continue
    heading.id = tocAnchorId(heading.dataset.blockId, anchorPrefix)
    count++
  }
  return count
}
