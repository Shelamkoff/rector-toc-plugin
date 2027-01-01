import { createTocSourceState, sameHeadings } from '@shelamkoff/rector-renderer-toc/shared'

/** Bind one live heading source to the application-owned editor. */
export function createTocSource(options = {}) {
  let binding = null
  const { source, assertLive, captureProjection, projectDocument, publishHeadings, report } =
    createTocSourceState(options, () => binding?.())

  // The common case is one canonical update to an existing visible Heading.
  // Use the immutable transaction payload rather than serializing the entire
  // document on every native keystroke. Structural/multi-block changes and
  // stale external snapshots deliberately fall back to editor.save().
  const applySingleHeadingUpdate = (changes, assertActive, publish) => {
    if (!Array.isArray(changes) || changes.length !== 1) return false
    const change = changes[0]
    if (change.kind !== 'block.update' || change.before?.type !== 'heading'
      || change.after?.type !== 'heading' || change.after.id !== change.id) return false
    const headings = source.getHeadings()
    const index = headings.findIndex(item => item.id === change.id)
    if (index === -1) return false
    const { next: [before, after] } = captureProjection(() => {
      const previous = projectDocument({ blocks: [change.before] })[0]
      assertActive()
      const updated = projectDocument({ blocks: [change.after] })[0]
      assertActive()
      return [previous, updated]
    })
    if (!before || !after || !sameHeadings([headings[index]], [before])) return false
    const next = [...headings]
    next[index] = after
    publish(Object.freeze(next))
    return true
  }

  const bindEditor = editor => {
    assertLive()
    if (binding) throw new Error('TOC source is already bound to an editor')
    if (!editor || typeof editor.save !== 'function' || typeof editor.on !== 'function') {
      throw new TypeError('bindEditor requires a Rector editor handle')
    }
    let active = true
    let offCommitted = () => {}
    let offDestroyed = () => {}
    const assertActive = () => {
      if (!active) throw new Error('TOC source retired during editor binding')
    }
    // Only patch the last successful editor projection. A subscriber can
    // replace the snapshot or trigger a nested edit during publication.
    let projected = null
    const publish = next => {
      const current = source.getHeadings()
      projected = sameHeadings(current, next) ? current : next
      publishHeadings(next)
    }
    const publishEditorDocument = () => {
      const { next } = captureProjection(() => {
        const documentData = editor.save()
        assertActive()
        const projection = projectDocument(documentData)
        assertActive()
        return projection
      })
      publish(next)
    }
    const unbind = () => {
      if (!active) return
      active = false
      if (binding === unbind) binding = null
      const releases = [offCommitted, offDestroyed]
      offCommitted = () => {}
      offDestroyed = () => {}
      for (const release of releases) {
        try { release() } catch (error) { report(error) }
      }
    }
    // Claim this source before calling application-owned save/observers.
    // They can synchronously destroy it, attempt a second binding, or throw.
    binding = unbind
    try {
      // Observe commits BEFORE publishing the initial snapshot. Subscribers
      // may synchronously edit the document in response to that publication;
      // registering afterward would drop their committed changes.
      const committed = editor.on('transaction:committed', event => {
        if (!active) return
        const relevant = event.changes.some(change =>
          change.kind === 'document.replace' || change.kind === 'block.move'
          || (change.kind === 'block.insert' || change.kind === 'block.remove')
            && change.block?.type === 'heading'
          || change.kind === 'block.update'
            && (change.before?.type === 'heading' || change.after?.type === 'heading'))
        if (relevant) {
          try {
            if (source.getHeadings() !== projected || !applySingleHeadingUpdate(event.changes, assertActive, publish)) {
              publishEditorDocument()
            }
          } catch (error) {
            projected = null
            report(error)
          }
        }
      })
      if (typeof committed !== 'function') throw new TypeError('Editor event subscription must return an unsubscribe function')
      if (!active) { committed(); throw new Error('TOC source retired during editor binding') }
      offCommitted = committed
      const destroyed = editor.on('editor:destroyed', unbind)
      if (typeof destroyed !== 'function') throw new TypeError('Editor event subscription must return an unsubscribe function')
      if (!active) { destroyed(); throw new Error('TOC source retired during editor binding') }
      offDestroyed = destroyed
      // Re-read the canonical model after both observers are installed.
      // A nested update during notification will now be delivered normally.
      publishEditorDocument()
      assertLive()
      assertActive()
      return unbind
    } catch (error) {
      unbind()
      throw error
    }
  }

  return Object.freeze({ ...source, bindEditor })
}
