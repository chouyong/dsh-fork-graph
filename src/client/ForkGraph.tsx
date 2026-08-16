/**
 * The session-header branch view: a git-graph rail beside one row per session
 * in the current conversation's fork lineage.
 *
 * The component is a pure reader. Everything it draws comes from the session
 * list snapshot the host already maintains; it issues no RPC, writes no session
 * event, and holds no state beyond whether its own popover is open.
 */

import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import type { SnapshotSelectorHook } from '@deepseek-ai/dsh-client-ui-slots'
import { SessionId, type SessionListState, type SessionSummary } from './contract.ts'
import type { Translate } from './locales.ts'
import { buildSessionGraph, hasFork, type GraphNode, type SessionNode } from './topology.ts'
import { DEFAULT_METRICS, edgePath, laneColorIndex, nodeCenter, railSize } from './geometry.ts'
import { CSS_PREFIX, LANE_PALETTE } from './styles.ts'

/**
 * Props delivered by this plugin's own inject face. Nothing is taken from the
 * framework standard kit, which is what keeps the package free of global
 * declaration merges — see `contract.ts`.
 */
export interface ForkGraphProps {
  /** The session this header belongs to; the graph is focused on its lineage. */
  readonly sessionId: string
  /** Selector hook over the host's live session list. */
  readonly useSessionList: SnapshotSelectorHook<SessionListState>
  /** Navigate to another session. */
  readonly open: (id: SessionId) => void
  /** Namespace-free translate (this plugin owns its copy). */
  readonly t: Translate
}

/** Project one host list row onto the graph's input shape. */
function toNode(summary: SessionSummary): SessionNode {
  return {
    id: summary.id,
    label: summary.displayTitle,
    running: summary.running,
    blank: summary.blank,
    updatedAt: summary.updatedAt,
    ...(summary.parentId === undefined ? {} : { parentId: summary.parentId }),
    ...(summary.origin === undefined ? {} : { origin: summary.origin }),
  }
}

/** Colour for one lane, wrapping the palette. */
function laneColor(lane: number): string {
  return LANE_PALETTE[laneColorIndex(lane, LANE_PALETTE.length)] ?? LANE_PALETTE[0] ?? '#4d6bfe'
}

/** The branch glyph on the trigger — drawn here so the package needs no icon dependency. */
function BranchGlyph() {
  return (
    <svg
      className={`${CSS_PREFIX}__glyph`}
      width="14"
      height="14"
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="4" cy="3" r="1.6" />
      <circle cx="4" cy="11" r="1.6" />
      <circle cx="10.5" cy="7" r="1.6" />
      <path d="M4 4.6v4.8" />
      <path d="M4 7h3.2a1.8 1.8 0 0 0 1.8-1.8V8.6" transform="translate(0 -1.2)" />
    </svg>
  )
}

/**
 * Session-header entry point for the conversation's fork topology. Renders
 * nothing at all until the current session's lineage actually contains a fork,
 * so an ordinary linear conversation grows no control it cannot use.
 * @param props - the inject face described by {@link ForkGraphProps}.
 * @returns the trigger and its popover, or null when there is no fork to show.
 */
export function ForkGraph({ sessionId, useSessionList, open, t }: ForkGraphProps) {
  // Three narrow selections instead of one mapped array: each returns a
  // reference the host already owns, so the snapshot stays stable between
  // changes. Selecting a freshly-mapped array here would hand useSyncExternal-
  // Store a new value on every read and re-render forever.
  const ids = useSessionList(state => state.ids)
  const byId = useSessionList(state => state.byId)
  const current = useSessionList(state => state.current)

  const [openPanel, setOpenPanel] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  const graph = useMemo(() => {
    const rows: SessionNode[] = []
    for (const id of ids) {
      const summary = byId[id]
      if (summary !== undefined) rows.push(toNode(summary))
    }
    return buildSessionGraph(rows, {
      focusId: sessionId,
      ...(current === undefined ? {} : { currentId: current }),
    })
  }, [ids, byId, current, sessionId])

  const metrics = DEFAULT_METRICS
  const rail = useMemo(() => railSize(graph, metrics), [graph, metrics])

  useEffect(() => {
    if (!openPanel) return
    const closeOutside = (event: PointerEvent): void => {
      if (event.target instanceof Node && rootRef.current?.contains(event.target) !== true) {
        setOpenPanel(false)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    return () => { document.removeEventListener('pointerdown', closeOutside) }
  }, [openPanel])

  // The control disappears when the last fork does (a lineage can shrink while
  // the panel is open); close first so focus does not vanish with the node.
  const forked = hasFork(graph)
  useEffect(() => {
    if (!forked && openPanel) setOpenPanel(false)
  }, [forked, openPanel])

  if (!forked) return null

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || !openPanel) return
    event.preventDefault()
    setOpenPanel(false)
    triggerRef.current?.focus()
  }

  const branchCount = graph.laneCount
  const countLabel = t('trigger.count', { count: branchCount })

  return (
    <div ref={rootRef} className={CSS_PREFIX} onKeyDown={onKeyDown}>
      <button
        ref={triggerRef}
        type="button"
        className={`${CSS_PREFIX}__trigger`}
        aria-expanded={openPanel}
        aria-label={t('trigger.aria', { count: graph.nodes.length })}
        onClick={() => { setOpenPanel(value => !value) }}
      >
        <BranchGlyph />
        <span>{countLabel}</span>
      </button>
      {openPanel
        ? (
          <div className={`${CSS_PREFIX}__panel`}>
            <div className={`${CSS_PREFIX}__heading`}>{t('panel.title')}</div>
            <div className={`${CSS_PREFIX}__body`}>
              <svg
                className={`${CSS_PREFIX}__rail`}
                width={rail.width}
                height={rail.height}
                viewBox={`0 0 ${String(rail.width)} ${String(rail.height)}`}
                aria-hidden="true"
              >
                {graph.edges.map((edge) => (
                  <path
                    key={`${edge.fromId}->${edge.toId}`}
                    d={edgePath(edge, metrics)}
                    fill="none"
                    stroke={laneColor(edge.toLane)}
                    strokeWidth={1.6}
                    strokeLinecap="round"
                  />
                ))}
                {graph.nodes.map((node) => {
                  const center = nodeCenter(node, metrics)
                  const isCurrent = node.id === current
                  return (
                    <circle
                      key={node.id}
                      cx={center.x}
                      cy={center.y}
                      r={isCurrent ? metrics.nodeRadius + 1.5 : metrics.nodeRadius}
                      fill={node.running ? laneColor(node.lane) : 'var(--dsw-alias-bg-layer-1, #ffffff)'}
                      stroke={laneColor(node.lane)}
                      strokeWidth={isCurrent ? 2.4 : 1.6}
                    />
                  )
                })}
              </svg>
              <div
                className={`${CSS_PREFIX}__rows`}
                role="list"
                style={{ paddingTop: metrics.paddingY, paddingBottom: metrics.paddingY }}
              >
                {graph.nodes.map(node => (
                  <SessionRow
                    key={node.id}
                    node={node}
                    isCurrent={node.id === current}
                    rowHeight={metrics.rowHeight}
                    t={t}
                    onOpen={() => {
                      setOpenPanel(false)
                      open(SessionId(node.id))
                    }}
                  />
                ))}
              </div>
            </div>
            {graph.hiddenBlankCount > 0
              ? (
                <div className={`${CSS_PREFIX}__note`}>
                  {t('panel.hiddenBlank', { count: graph.hiddenBlankCount })}
                </div>
              )
              : null}
            {graph.cycleIds.length > 0
              ? (
                <div className={`${CSS_PREFIX}__note`}>
                  {t('panel.cycle', { count: graph.cycleIds.length })}
                </div>
              )
              : null}
          </div>
        )
        : null}
    </div>
  )
}

/** Props of one row in the branch list. */
interface SessionRowProps {
  readonly node: GraphNode
  readonly isCurrent: boolean
  readonly rowHeight: number
  readonly t: Translate
  readonly onOpen: () => void
}

/** One session row: its label plus the few facts that change how it reads. */
function SessionRow({ node, isCurrent, rowHeight, t, onOpen }: SessionRowProps) {
  const style: CSSProperties = { height: rowHeight }
  const className = isCurrent
    ? `${CSS_PREFIX}__row ${CSS_PREFIX}__row--current`
    : `${CSS_PREFIX}__row`
  return (
    <button
      type="button"
      role="listitem"
      className={className}
      style={style}
      aria-current={isCurrent ? 'true' : undefined}
      aria-label={t('node.open', { title: node.label })}
      title={node.label}
      onClick={onOpen}
    >
      <span className={`${CSS_PREFIX}__label`}>{node.label}</span>
      {isCurrent
        ? <span className={`${CSS_PREFIX}__tag ${CSS_PREFIX}__tag--current`}>{t('node.current')}</span>
        : null}
      {node.running
        ? <span className={`${CSS_PREFIX}__tag ${CSS_PREFIX}__tag--running`}>{t('node.running')}</span>
        : null}
      {node.origin === 'subagent'
        ? <span className={`${CSS_PREFIX}__tag`}>{t('node.subagent')}</span>
        : null}
      {node.childCount > 1
        ? <span className={`${CSS_PREFIX}__tag`}>{t('node.forkCount', { count: node.childCount })}</span>
        : null}
    </button>
  )
}
