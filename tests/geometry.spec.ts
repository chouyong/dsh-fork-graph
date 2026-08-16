import { describe, expect, it } from 'vitest'
import {
  DEFAULT_METRICS, edgePath, laneColorIndex, nodeCenter, railSize,
} from '../src/client/geometry.ts'
import { buildSessionGraph, type SessionNode } from '../src/client/topology.ts'

function session(id: string, parentId?: string): SessionNode {
  return {
    id,
    label: id,
    running: false,
    blank: false,
    updatedAt: 0,
    ...(parentId === undefined ? {} : { parentId }),
  }
}

/** Every numeric coordinate that appears in an SVG path. */
function numbersIn(path: string): number[] {
  return (path.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
}

describe('nodeCenter', () => {
  it('places row 0 lane 0 inside the padding, at the row midpoint', () => {
    expect(nodeCenter({ row: 0, lane: 0 }, DEFAULT_METRICS)).toEqual({
      x: DEFAULT_METRICS.paddingX,
      y: DEFAULT_METRICS.paddingY + DEFAULT_METRICS.rowHeight / 2,
    })
  })

  it('advances one laneWidth per lane and one rowHeight per row', () => {
    const a = nodeCenter({ row: 1, lane: 1 }, DEFAULT_METRICS)
    const b = nodeCenter({ row: 2, lane: 3 }, DEFAULT_METRICS)
    expect(b.x - a.x).toBe(DEFAULT_METRICS.laneWidth * 2)
    expect(b.y - a.y).toBe(DEFAULT_METRICS.rowHeight)
  })
})

describe('edgePath', () => {
  it('draws a straight segment when parent and child share a lane', () => {
    const path = edgePath(
      { fromId: 'a', toId: 'b', fromRow: 0, fromLane: 0, toRow: 1, toLane: 0 },
      DEFAULT_METRICS,
    )
    expect(path).toContain('L')
    expect(path).not.toContain('C')
  })

  it('curves into the child lane when the branch moves across', () => {
    const path = edgePath(
      { fromId: 'a', toId: 'c', fromRow: 0, fromLane: 0, toRow: 3, toLane: 1 },
      DEFAULT_METRICS,
    )
    expect(path).toContain('C')
  })

  it('settles into the child lane before descending, never the parent lane', () => {
    // The tail of a cross-lane path must be a vertical run at the CHILD's x.
    // Descending in the parent's lane first would cross the parent's earlier
    // children, which sit on that lane at the rows in between.
    const metrics = DEFAULT_METRICS
    const path = edgePath(
      { fromId: 'a', toId: 'c', fromRow: 0, fromLane: 0, toRow: 4, toLane: 2 },
      metrics,
    )
    const childX = nodeCenter({ row: 4, lane: 2 }, metrics).x
    const tail = path.slice(path.lastIndexOf('L'))
    expect(tail).toBe(`L ${String(childX)} ${String(nodeCenter({ row: 4, lane: 2 }, metrics).y)}`)
  })

  it('descends monotonically, so a branch line never hooks back upwards', () => {
    // A cross-lane edge is a cubic whose y control points are not themselves
    // monotonic (they are y1, y1+bend, mid, y1+bend by construction). That is
    // fine — a Bézier is a smooth convex blend of its controls — but it means
    // the property that actually matters visually has to be asserted on the
    // CURVE, not on the control points: if y ever decreases the line visibly
    // hooks back up out of the parent before descending.
    const sample = (p0: number, p1: number, p2: number, p3: number, t: number): number => {
      const u = 1 - t
      return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3
    }
    for (const edge of [
      { fromId: 'a', toId: 'b', fromRow: 0, fromLane: 0, toRow: 5, toLane: 2 },
      { fromId: 'a', toId: 'c', fromRow: 0, fromLane: 0, toRow: 1, toLane: 1 },
      { fromId: 'a', toId: 'd', fromRow: 3, fromLane: 1, toRow: 9, toLane: 4 },
    ]) {
      const path = edgePath(edge, DEFAULT_METRICS)
      const curve = /C ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+)/.exec(path)
      expect(curve).not.toBeNull()
      const start = nodeCenter({ row: edge.fromRow, lane: edge.fromLane }, DEFAULT_METRICS)
      const ys = [start.y, Number(curve?.[2]), Number(curve?.[4]), Number(curve?.[6])]
      let previous = -Infinity
      for (let step = 0; step <= 24; step += 1) {
        const y = sample(ys[0] ?? 0, ys[1] ?? 0, ys[2] ?? 0, ys[3] ?? 0, step / 24)
        expect(y).toBeGreaterThanOrEqual(previous - 1e-9)
        previous = y
      }
    }
  })

  it('produces only finite coordinates', () => {
    for (const edge of [
      { fromId: 'a', toId: 'b', fromRow: 0, fromLane: 0, toRow: 1, toLane: 0 },
      { fromId: 'a', toId: 'c', fromRow: 0, fromLane: 0, toRow: 9, toLane: 4 },
      { fromId: 'a', toId: 'd', fromRow: 2, fromLane: 3, toRow: 3, toLane: 1 },
    ]) {
      for (const value of numbersIn(edgePath(edge, DEFAULT_METRICS))) {
        expect(Number.isFinite(value)).toBe(true)
      }
    }
  })

  it('keeps every real graph edge inside the rail bounds', () => {
    const graph = buildSessionGraph([
      session('a'), session('b', 'a'), session('c', 'a'), session('d', 'b'), session('e', 'a'),
    ])
    const { width, height } = railSize(graph, DEFAULT_METRICS)
    for (const edge of graph.edges) {
      const values = numbersIn(edgePath(edge, DEFAULT_METRICS))
      for (const [index, value] of values.entries()) {
        // Path data alternates x, y from the first coordinate onward.
        const limit = index % 2 === 0 ? width : height
        expect(value).toBeGreaterThanOrEqual(0)
        expect(value).toBeLessThanOrEqual(limit)
      }
    }
  })
})

describe('railSize', () => {
  it('reserves height per row and width per extra lane', () => {
    const graph = buildSessionGraph([session('a'), session('b', 'a'), session('c', 'a')])
    const size = railSize(graph, DEFAULT_METRICS)
    expect(size.height).toBe(DEFAULT_METRICS.paddingY * 2 + 3 * DEFAULT_METRICS.rowHeight)
    expect(size.width).toBe(DEFAULT_METRICS.paddingX * 2 + DEFAULT_METRICS.laneWidth)
  })

  it('keeps a positive width for a single-lane graph', () => {
    const size = railSize(buildSessionGraph([session('a')]), DEFAULT_METRICS)
    expect(size.width).toBeGreaterThan(0)
  })

  it('keeps a positive width for an empty graph', () => {
    const size = railSize(buildSessionGraph([]), DEFAULT_METRICS)
    expect(size.width).toBeGreaterThan(0)
    expect(size.height).toBe(DEFAULT_METRICS.paddingY * 2)
  })
})

describe('laneColorIndex', () => {
  it('is stable per lane and wraps around the palette', () => {
    expect(laneColorIndex(0, 5)).toBe(0)
    expect(laneColorIndex(4, 5)).toBe(4)
    expect(laneColorIndex(5, 5)).toBe(0)
    expect(laneColorIndex(7, 5)).toBe(2)
  })

  it('never returns a negative or out-of-range index', () => {
    for (const lane of [-3, -1, 0, 1, 99]) {
      const index = laneColorIndex(lane, 5)
      expect(index).toBeGreaterThanOrEqual(0)
      expect(index).toBeLessThan(5)
    }
  })

  it('degrades to 0 for an empty palette instead of dividing by zero', () => {
    expect(laneColorIndex(3, 0)).toBe(0)
  })
})
