import { describe, expect, it } from 'vitest'
import { buildSessionGraph, hasFork, type SessionNode } from '../src/client/topology.ts'

/** Build one input row; every field a test does not care about gets a neutral value. */
function session(id: string, parentId?: string, extra: Partial<SessionNode> = {}): SessionNode {
  return {
    id,
    label: id.toUpperCase(),
    running: false,
    blank: false,
    updatedAt: 0,
    ...(parentId === undefined ? {} : { parentId }),
    ...extra,
  }
}

/** Compact `id:row/lane` view — the assertion currency for layout tests. */
function placed(graph: ReturnType<typeof buildSessionGraph>): string[] {
  return graph.nodes.map(node => `${node.id}:${String(node.row)}/${String(node.lane)}`)
}

describe('buildSessionGraph', () => {
  it('returns an empty graph for no sessions', () => {
    const graph = buildSessionGraph([])
    expect(graph.nodes).toEqual([])
    expect(graph.edges).toEqual([])
    expect(graph.laneCount).toBe(0)
    expect(hasFork(graph)).toBe(false)
  })

  it('places a lone session at the origin with no edges', () => {
    const graph = buildSessionGraph([session('a')])
    expect(placed(graph)).toEqual(['a:0/0'])
    expect(graph.edges).toEqual([])
    expect(graph.laneCount).toBe(1)
    expect(hasFork(graph)).toBe(false)
  })

  it('keeps a single child on the parent trunk', () => {
    const graph = buildSessionGraph([session('a'), session('b', 'a')])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0'])
    expect(graph.edges).toEqual([
      { fromId: 'a', toId: 'b', fromRow: 0, fromLane: 0, toRow: 1, toLane: 0 },
    ])
    expect(hasFork(graph)).toBe(true)
  })

  it('moves a second child onto a new lane', () => {
    const graph = buildSessionGraph([session('a'), session('b', 'a'), session('c', 'a')])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'c:2/1'])
    expect(graph.laneCount).toBe(2)
    const toC = graph.edges.find(edge => edge.toId === 'c')
    expect(toC).toEqual({ fromId: 'a', toId: 'c', fromRow: 0, fromLane: 0, toRow: 2, toLane: 1 })
  })

  it('gives every additional branch a lane of its own', () => {
    // a → b, c, d. b continues the trunk; c and d each open a branch. Lanes are
    // never recycled, so the three branches stay visually parallel.
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'a'),
    ])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'c:2/1', 'd:3/2'])
    expect(graph.laneCount).toBe(3)
    expect(graph.edges.map(edge => `${edge.fromId}->${edge.toId}`).sort())
      .toEqual(['a->b', 'a->c', 'a->d'])
  })

  it('keeps a branch and its own descendants on one lane', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('e', 'c'), session('d', 'a'),
    ])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'c:2/1', 'e:3/1', 'd:4/2'])
    expect(graph.laneCount).toBe(3)
  })

  it('lets a first-child chain inherit the trunk lane all the way down', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'b'), session('d', 'c'),
    ])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'c:2/0', 'd:3/0'])
    expect(graph.laneCount).toBe(1)
  })

  it('keeps a deep first-child subtree contiguous before a later sibling', () => {
    // a → (b → d), c : pre-order must emit d before c, and c takes lane 1.
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'b'),
    ])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'd:2/0', 'c:3/1'])
  })

  it('puts an unrelated root on its own lane, never sharing a family lane', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('z'),
    ])
    expect(placed(graph)).toEqual(['a:0/0', 'b:1/0', 'z:2/1'])
    expect(graph.laneCount).toBe(2)
  })

  it('guarantees that two nodes adjacent on one lane are parent and child', () => {
    // The whole point of not recycling lanes: a vertical run on one lane can be
    // drawn as a continuous line without ever implying a relation that is absent.
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'b'),
      session('e', 'b'), session('f'), session('g', 'f'),
    ])
    const edgeKeys = new Set(graph.edges.map(edge => `${edge.fromId}->${edge.toId}`))
    for (const lane of new Set(graph.nodes.map(node => node.lane))) {
      const run = graph.nodes.filter(node => node.lane === lane)
      for (let index = 1; index < run.length; index += 1) {
        const above = run[index - 1]
        const below = run[index]
        if (above === undefined || below === undefined) continue
        expect(edgeKeys.has(`${above.id}->${below.id}`)).toBe(true)
      }
    }
  })

  it('records depth, child count and branch starts', () => {
    const graph = buildSessionGraph([session('a'), session('b', 'a'), session('c', 'a')])
    const byId = new Map(graph.nodes.map(node => [node.id, node]))
    expect(byId.get('a')).toMatchObject({ depth: 0, childCount: 2, branchStart: false })
    expect(byId.get('b')).toMatchObject({ depth: 1, childCount: 0, branchStart: false })
    expect(byId.get('c')).toMatchObject({ depth: 1, childCount: 0, branchStart: true })
  })

  it('preserves the supplied order instead of sorting by timestamp', () => {
    const graph = buildSessionGraph([
      session('a', undefined, { updatedAt: 10 }),
      session('b', 'a', { updatedAt: 5 }),
      session('c', 'a', { updatedAt: 99 }),
    ])
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'b', 'c'])
  })

  it('carries running and origin through to the placed node', () => {
    const graph = buildSessionGraph([
      session('a'),
      session('b', 'a', { running: true, origin: 'subagent' }),
    ])
    expect(graph.nodes[1]).toMatchObject({ running: true, origin: 'subagent' })
  })
})

describe('blank sessions', () => {
  it('hides a blank leaf and reports the count', () => {
    const graph = buildSessionGraph([session('a'), session('blank', undefined, { blank: true })])
    expect(graph.nodes.map(node => node.id)).toEqual(['a'])
    expect(graph.hiddenBlankCount).toBe(1)
  })

  it('keeps a blank session that carries children, so no branch is orphaned', () => {
    const graph = buildSessionGraph([
      session('root', undefined, { blank: true }),
      session('child', 'root'),
    ])
    expect(graph.nodes.map(node => node.id)).toEqual(['root', 'child'])
    expect(graph.hiddenBlankCount).toBe(0)
    expect(graph.edges).toHaveLength(1)
  })

  it('never hides the current session even when it is a blank leaf', () => {
    const graph = buildSessionGraph(
      [session('a'), session('fresh', undefined, { blank: true })],
      { currentId: 'fresh' },
    )
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'fresh'])
    expect(graph.hiddenBlankCount).toBe(0)
  })

  it('reports hidden blanks even when nothing is left to draw', () => {
    const graph = buildSessionGraph([session('blank', undefined, { blank: true })])
    expect(graph.nodes).toEqual([])
    expect(graph.hiddenBlankCount).toBe(1)
  })
})

describe('focus', () => {
  it('keeps only the lineage family of the focused session', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'),
      session('x'), session('y', 'x'),
    ], { focusId: 'b' })
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'b'])
  })

  it('includes siblings and cousins reachable from the focused root', () => {
    const graph = buildSessionGraph([
      session('root'), session('mid', 'root'), session('leaf', 'mid'), session('other', 'root'),
      session('unrelated'),
    ], { focusId: 'leaf' })
    expect(graph.nodes.map(node => node.id)).toEqual(['root', 'mid', 'leaf', 'other'])
  })

  it('falls back to the whole set when the focused id is absent', () => {
    const graph = buildSessionGraph([session('a'), session('b')], { focusId: 'missing' })
    expect(graph.nodes.map(node => node.id)).toEqual(['a', 'b'])
  })
})

describe('degraded input', () => {
  it('treats a parent outside the set as a root instead of dropping the node', () => {
    const graph = buildSessionGraph([session('orphan', 'gone')])
    expect(placed(graph)).toEqual(['orphan:0/0'])
    expect(graph.edges).toEqual([])
  })

  it('treats a self-parent as a root', () => {
    const graph = buildSessionGraph([session('loop', 'loop')])
    expect(placed(graph)).toEqual(['loop:0/0'])
    expect(graph.edges).toEqual([])
    expect(graph.cycleIds).toEqual([])
  })

  it('emits a two-node cycle as roots, loses nothing, and reports it', () => {
    const graph = buildSessionGraph([session('a', 'b'), session('b', 'a')])
    expect(graph.nodes.map(node => node.id).sort()).toEqual(['a', 'b'])
    expect(graph.cycleIds.length).toBeGreaterThan(0)
    // No edge may point backwards through the repair.
    for (const edge of graph.edges) expect(edge.fromRow).toBeLessThan(edge.toRow)
  })

  it('keeps every session present under a cycle plus a healthy tree', () => {
    const graph = buildSessionGraph([
      session('root'), session('kid', 'root'),
      session('p', 'q'), session('q', 'p'),
    ])
    expect(graph.nodes.map(node => node.id).sort()).toEqual(['kid', 'p', 'q', 'root'])
    expect(graph.nodes.map(node => node.row)).toEqual([0, 1, 2, 3])
  })

  it('assigns contiguous rows with no gaps or duplicates', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'b'), session('e'),
    ])
    expect(graph.nodes.map(node => node.row)).toEqual([0, 1, 2, 3, 4])
  })

  it('never mutates the caller/s input array or rows', () => {
    const input = [session('a'), session('b', 'a')]
    const snapshot = JSON.parse(JSON.stringify(input)) as unknown
    buildSessionGraph(input)
    expect(JSON.parse(JSON.stringify(input))).toEqual(snapshot)
  })

  it('places every node on a lane below the reported lane count', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'a'), session('e', 'c'),
    ])
    for (const node of graph.nodes) {
      expect(node.lane).toBeLessThan(graph.laneCount)
      expect(node.lane).toBeGreaterThanOrEqual(0)
    }
  })

  it('never overlaps two nodes on the same row and lane', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'b'),
      session('e', 'b'), session('f'), session('g', 'f'),
    ])
    const cells = graph.nodes.map(node => `${String(node.row)}/${String(node.lane)}`)
    expect(new Set(cells).size).toBe(cells.length)
  })
})
