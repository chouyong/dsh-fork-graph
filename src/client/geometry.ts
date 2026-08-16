/**
 * Pure grid → SVG geometry. Kept separate from the component so the drawing
 * maths is testable without a DOM, and so the visual language is described in
 * one place.
 */

import type { GraphEdge, GraphNode, SessionGraph } from './topology.ts'

/** Pixel metrics of the graph grid. */
export interface GraphMetrics {
  /** Vertical distance between two adjacent rows. */
  readonly rowHeight: number
  /** Horizontal distance between two adjacent lanes. */
  readonly laneWidth: number
  /** Radius of a commit dot. */
  readonly nodeRadius: number
  /** Left/right inset so lane 0 and the last lane are not flush to the edge. */
  readonly paddingX: number
  /** Top/bottom inset. */
  readonly paddingY: number
}

/** Default metrics: compact enough for a header popover, legible at 100% zoom. */
export const DEFAULT_METRICS: GraphMetrics = {
  rowHeight: 30,
  laneWidth: 16,
  nodeRadius: 4.5,
  paddingX: 12,
  paddingY: 12,
}

/** A point in the SVG coordinate space. */
export interface Point {
  readonly x: number
  readonly y: number
}

/**
 * Centre of one node's dot.
 * @param cell - anything carrying a row and a lane.
 * @param metrics - grid metrics.
 * @returns the dot centre.
 */
export function nodeCenter(cell: Pick<GraphNode, 'row' | 'lane'>, metrics: GraphMetrics): Point {
  return {
    x: metrics.paddingX + cell.lane * metrics.laneWidth,
    y: metrics.paddingY + cell.row * metrics.rowHeight + metrics.rowHeight / 2,
  }
}

/**
 * SVG path for one fork edge.
 *
 * A same-lane edge is a straight vertical segment. A cross-lane edge leaves the
 * parent and settles into the CHILD's lane immediately, then runs straight down
 * to the child. The order matters: descending in the parent's lane first would
 * draw the line straight through the parent's earlier children, which occupy
 * that very lane on the rows in between.
 * @param edge - the edge to draw.
 * @param metrics - grid metrics.
 * @returns an SVG path `d` attribute.
 */
export function edgePath(edge: GraphEdge, metrics: GraphMetrics): string {
  const from = nodeCenter({ row: edge.fromRow, lane: edge.fromLane }, metrics)
  const to = nodeCenter({ row: edge.toRow, lane: edge.toLane }, metrics)
  if (edge.fromLane === edge.toLane) {
    return `M ${fmt(from.x)} ${fmt(from.y)} L ${fmt(to.x)} ${fmt(to.y)}`
  }
  // Bend within roughly one row of the parent, then hold the child's lane.
  const bend = Math.min(metrics.rowHeight, Math.max(metrics.rowHeight / 2, to.y - from.y))
  const controlY = from.y + bend
  return `M ${fmt(from.x)} ${fmt(from.y)} C ${fmt(from.x)} ${fmt(controlY)} ${fmt(to.x)} ${fmt(from.y + bend / 2)} ${fmt(to.x)} ${fmt(Math.min(to.y, from.y + bend))} L ${fmt(to.x)} ${fmt(to.y)}`
}

/**
 * Canvas size needed for a graph — the width covers the lane rail only; the
 * component lays labels out beside it in ordinary DOM.
 * @param graph - the laid-out graph.
 * @param metrics - grid metrics.
 * @returns pixel dimensions of the rail.
 */
export function railSize(graph: SessionGraph, metrics: GraphMetrics): { width: number; height: number } {
  const lanes = Math.max(graph.laneCount, 1)
  return {
    width: metrics.paddingX * 2 + (lanes - 1) * metrics.laneWidth,
    height: metrics.paddingY * 2 + graph.nodes.length * metrics.rowHeight,
  }
}

/**
 * Stable colour index for a lane, so a branch keeps its colour as the graph
 * grows. Wraps around the palette rather than running out.
 * @param lane - lane index.
 * @param paletteSize - number of available colours.
 * @returns index into the palette.
 */
export function laneColorIndex(lane: number, paletteSize: number): number {
  if (paletteSize <= 0) return 0
  return ((lane % paletteSize) + paletteSize) % paletteSize
}

/** Trim float noise out of path data (keeps the DOM diff-friendly). */
function fmt(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(2)
}
