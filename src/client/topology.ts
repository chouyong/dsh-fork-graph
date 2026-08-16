/**
 * Pure conversation-fork topology: session rows in, git-graph layout out.
 *
 * DSH forks a session by seeding a child with a prefix of the parent's event
 * log, and the child's durable header records `parentSession` (surfaced to the
 * browser as `SessionSummary.parentId`). That single edge is everything this
 * module needs: the fork tree is derived, never stored, so nothing here writes
 * or persists anything.
 *
 * Layout follows git-graph convention. A node keeps its parent's lane when it
 * is that parent's FIRST child (the trunk continues); every other child opens a
 * new branch on a lane of its own. Lanes are deliberately NOT recycled, which
 * buys one guarantee worth more than a narrow graph: a lane holds exactly one
 * branch chain for the whole height of the graph, so two nodes adjacent on the
 * same lane are always parent and child. Recycling would place unrelated
 * siblings on the same lane at neighbouring rows, drawing what reads as a
 * connection between sessions that have none — and because a pre-order walk
 * keeps each subtree contiguous, a freed lane is ALWAYS available to the next
 * branch, which collapsed the whole graph to two lanes and erased the parallel
 * branch picture the view exists to show.
 *
 * Ordering is deliberately inherited from the caller, not recomputed: the host
 * list order is authoritative in DSH, and re-sorting by mutable timestamps
 * would make the graph jump around while a session runs.
 */

/** One session as the graph needs it — the projection of a host list row. */
export interface SessionNode {
  /** Stable session id. */
  readonly id: string
  /** The session this one was forked from, when the header recorded one. */
  readonly parentId?: string | undefined
  /** Human-facing label (DSH supplies `displayTitle`, always non-empty). */
  readonly label: string
  /** Whether a turn is currently running in this session. */
  readonly running: boolean
  /** Empty-log bit: a session that exists but holds no conversation yet. */
  readonly blank: boolean
  /** Coarse durable origin; a subagent child is drawn differently from a user fork. */
  readonly origin?: 'subagent' | undefined
  /** Last activity, epoch ms. Carried through for display only — never sorted on. */
  readonly updatedAt: number
}

/** One placed node: the input row plus its resolved position in the graph. */
export interface GraphNode extends SessionNode {
  /** Vertical position, 0-based and contiguous across the whole graph. */
  readonly row: number
  /** Horizontal track, 0-based. Lane 0 is the leftmost trunk. */
  readonly lane: number
  /** Lineage depth: a root is 0, each fork level adds one. */
  readonly depth: number
  /** Direct children in this graph. Above 1 means the fork visibly splits here. */
  readonly childCount: number
  /** Whether this node opens a new branch (a non-first child of its parent). */
  readonly branchStart: boolean
}

/** One parent → child fork edge, pre-resolved to grid coordinates. */
export interface GraphEdge {
  readonly fromId: string
  readonly toId: string
  readonly fromRow: number
  readonly fromLane: number
  readonly toRow: number
  readonly toLane: number
}

/** The laid-out graph, plus an honest account of what was dropped or repaired. */
export interface SessionGraph {
  /** Placed nodes in row order (index === row). */
  readonly nodes: readonly GraphNode[]
  /** Fork edges; every endpoint is present in {@link nodes}. */
  readonly edges: readonly GraphEdge[]
  /** Number of lanes actually used (>= 1 for a non-empty graph). */
  readonly laneCount: number
  /** Blank leaf sessions omitted from the graph — reported, never silently dropped. */
  readonly hiddenBlankCount: number
  /**
   * Sessions whose parent chain formed a cycle. Impossible from `fork()` (a
   * child is always newer than its parent), so this only guards against a
   * corrupted or hand-edited list; members are emitted as roots rather than
   * lost, matching how DSH's own lineage flattening fails soft.
   */
  readonly cycleIds: readonly string[]
}

/** Layout inputs that are policy rather than data. */
export interface BuildGraphOptions {
  /**
   * Keep only the lineage family containing this session (its root ancestor and
   * every descendant of that root). This is the default view inside a session
   * header, where "which branches does THIS conversation have" is the question;
   * omitted, every session is laid out.
   */
  readonly focusId?: string | undefined
  /**
   * Never hide this session even when it is a blank leaf. A freshly created
   * session is blank until its first turn, and dropping the one the user is
   * looking at would draw a graph that does not contain them.
   */
  readonly currentId?: string | undefined
}

/** An empty graph — the shared value for "nothing to draw". */
const EMPTY_GRAPH: SessionGraph = {
  nodes: [],
  edges: [],
  laneCount: 0,
  hiddenBlankCount: 0,
  cycleIds: [],
}

/**
 * Resolve each node's effective parent: a `parentId` pointing outside the
 * supplied set degrades to a root instead of dropping the node, so a truncated
 * or filtered list never loses sessions.
 */
function childrenOf(nodes: readonly SessionNode[]): {
  children: Map<string, SessionNode[]>
  roots: SessionNode[]
} {
  const present = new Set(nodes.map(node => node.id))
  const children = new Map<string, SessionNode[]>()
  const roots: SessionNode[] = []
  for (const node of nodes) {
    const parentId = node.parentId
    // A self-parent is the degenerate cycle; treat it as a root here so the
    // walk below never has to guard against an immediate self-loop.
    if (parentId !== undefined && parentId !== node.id && present.has(parentId)) {
      const siblings = children.get(parentId)
      if (siblings === undefined) children.set(parentId, [node])
      else siblings.push(node)
    } else {
      roots.push(node)
    }
  }
  return { children, roots }
}

/**
 * Drop blank leaf sessions — the sidebar hides blank rows too, and an empty
 * session carries no conversation to branch. A blank session that HAS children
 * is kept: it is load-bearing structure, and removing it would orphan a real
 * branch. The focused/current session is always kept.
 */
function withoutBlankLeaves(
  nodes: readonly SessionNode[],
  options: BuildGraphOptions,
): { kept: SessionNode[]; hiddenBlankCount: number } {
  const { children } = childrenOf(nodes)
  const kept: SessionNode[] = []
  let hiddenBlankCount = 0
  for (const node of nodes) {
    const keep = !node.blank
      || (children.get(node.id)?.length ?? 0) > 0
      || node.id === options.currentId
      || node.id === options.focusId
    if (keep) kept.push(node)
    else hiddenBlankCount += 1
  }
  return { kept, hiddenBlankCount }
}

/**
 * Restrict the set to one lineage family: walk up from `focusId` to its root
 * ancestor (stopping on a cycle), then keep that root's whole subtree. Input
 * order is preserved.
 */
function focusFamily(nodes: readonly SessionNode[], focusId: string): SessionNode[] {
  const byId = new Map(nodes.map(node => [node.id, node]))
  if (!byId.has(focusId)) return [...nodes]

  let rootId = focusId
  const climbed = new Set<string>([rootId])
  for (;;) {
    const parentId = byId.get(rootId)?.parentId
    if (parentId === undefined || !byId.has(parentId) || climbed.has(parentId)) break
    rootId = parentId
    climbed.add(rootId)
  }

  const { children } = childrenOf(nodes)
  const family = new Set<string>([rootId])
  const queue = [rootId]
  while (queue.length > 0) {
    // Breadth-first over a set-guarded frontier: a cycle cannot loop forever
    // because an id already in `family` is never queued again.
    const id = queue.shift() as string
    for (const child of children.get(id) ?? []) {
      if (family.has(child.id)) continue
      family.add(child.id)
      queue.push(child.id)
    }
  }
  return nodes.filter(node => family.has(node.id))
}

/** One node during the walk, before lanes are assigned. */
interface WalkedNode {
  readonly node: SessionNode
  readonly row: number
  readonly depth: number
  /** Index among its parent's kept children; 0 continues the parent's lane. */
  readonly childIndex: number
  readonly parentId: string | undefined
}

/**
 * Pre-order walk assigning contiguous rows. Pre-order is what keeps a subtree
 * on one unbroken row range, so a branch reads as a continuous vertical run
 * instead of being interleaved with its siblings.
 */
function walk(
  roots: readonly SessionNode[],
  children: Map<string, SessionNode[]>,
): { walked: WalkedNode[]; cycleIds: string[] } {
  const walked: WalkedNode[] = []
  const visited = new Set<string>()
  const cycleIds: string[] = []

  const visit = (node: SessionNode, depth: number, childIndex: number, parentId: string | undefined): void => {
    if (visited.has(node.id)) return
    visited.add(node.id)
    walked.push({ node, row: walked.length, depth, childIndex, parentId })
    for (const [index, kid] of (children.get(node.id) ?? []).entries()) {
      visit(kid, depth + 1, index, node.id)
    }
  }

  // Every root opens its own lane, so no root inherits a trunk: childIndex 1
  // marks them all as branch openers for the lane allocator.
  for (const root of roots) visit(root, 0, 1, undefined)

  // Anything unreachable from a root is a cycle member. Emit it as a root so
  // the graph stays complete, and report it rather than hiding the repair.
  for (const [, kids] of children) {
    for (const kid of kids) {
      if (visited.has(kid.id)) continue
      cycleIds.push(kid.id)
      visit(kid, 0, 1, undefined)
    }
  }
  return { walked, cycleIds }
}

/**
 * Build the fork-topology layout for a set of sessions.
 *
 * Pure and total: it never throws, never mutates its input, and returns every
 * supplied session except blank leaves (counted in `hiddenBlankCount`).
 * @param sessions - host list rows, in the order they should be drawn.
 * @param options - focus and current-session policy.
 * @returns the laid-out graph.
 */
export function buildSessionGraph(
  sessions: readonly SessionNode[],
  options: BuildGraphOptions = {},
): SessionGraph {
  if (sessions.length === 0) return EMPTY_GRAPH

  const { kept, hiddenBlankCount } = withoutBlankLeaves(sessions, options)
  const scoped = options.focusId === undefined ? kept : focusFamily(kept, options.focusId)
  if (scoped.length === 0) {
    return hiddenBlankCount === 0 ? EMPTY_GRAPH : { ...EMPTY_GRAPH, hiddenBlankCount }
  }

  const { children, roots } = childrenOf(scoped)
  const { walked, cycleIds } = walk(roots, children)

  // Lane assignment, in row order: one lane per branch chain, never recycled
  // (see the module doc for why reuse is wrong here rather than merely wide).
  let nextLane = 0
  const laneById = new Map<string, number>()
  const nodes: GraphNode[] = []

  for (const entry of walked) {
    const parentLane = entry.parentId === undefined ? undefined : laneById.get(entry.parentId)
    // Trunk continuation vs. a new branch. A root has no parent lane to
    // inherit, so it always opens one.
    const lane = entry.childIndex === 0 && parentLane !== undefined ? parentLane : nextLane++
    laneById.set(entry.node.id, lane)
    nodes.push({
      ...entry.node,
      row: entry.row,
      lane,
      depth: entry.depth,
      childCount: children.get(entry.node.id)?.length ?? 0,
      branchStart: entry.childIndex > 0 && entry.parentId !== undefined,
    })
  }

  const rowById = new Map(nodes.map(node => [node.id, node.row]))
  const edges: GraphEdge[] = []
  for (const node of nodes) {
    const parentId = node.parentId
    if (parentId === undefined) continue
    const fromRow = rowById.get(parentId)
    const fromLane = laneById.get(parentId)
    // A cycle member was re-emitted as a root; its edge would point backwards
    // through the repair, so it is deliberately not drawn.
    if (fromRow === undefined || fromLane === undefined || fromRow >= node.row) continue
    edges.push({
      fromId: parentId,
      toId: node.id,
      fromRow,
      fromLane,
      toRow: node.row,
      toLane: node.lane,
    })
  }

  return {
    nodes,
    edges,
    laneCount: nextLane,
    hiddenBlankCount,
    cycleIds,
  }
}

/** Whether a graph is worth showing: at least one real fork edge exists. */
export function hasFork(graph: SessionGraph): boolean {
  return graph.edges.length > 0
}
