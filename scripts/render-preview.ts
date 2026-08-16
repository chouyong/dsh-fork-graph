/**
 * Render the panel preview used in the README.
 *
 * The point of generating it instead of drawing one by hand: the picture is
 * produced by the SAME layout code the plugin ships (`buildSessionGraph`,
 * `edgePath`, `nodeCenter`, the lane palette), so it cannot drift away from what
 * the plugin actually draws. If the layout changes, re-running this updates the
 * image, and a wrong layout shows up here too.
 *
 * Output is a self-contained SVG using presentation attributes only — no CSS
 * classes and no <style> block — because GitHub sanitises embedded stylesheets.
 *
 * Run: node scripts/render-preview.ts
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildSessionGraph, type SessionNode } from '../src/client/topology.ts'
import { DEFAULT_METRICS, edgePath, laneColorIndex, nodeCenter } from '../src/client/geometry.ts'
import { LANE_PALETTE } from '../src/client/styles.ts'

/** A realistic lineage: a root that forked twice, one branch forking again. */
const SCENARIO: readonly SessionNode[] = [
  { id: 's1', label: 'Fix flaky auth test', running: false, blank: false, updatedAt: 6 },
  { id: 's2', label: 'Try mocking the clock', parentId: 's1', running: false, blank: false, updatedAt: 5 },
  { id: 's3', label: 'Narrow to a race in refresh', parentId: 's2', running: false, blank: false, updatedAt: 4 },
  { id: 's4', label: 'Audit token refresh', parentId: 's3', origin: 'subagent', running: false, blank: false, updatedAt: 3 },
  { id: 's5', label: 'Instead: widen the timeout', parentId: 's2', running: true, blank: false, updatedAt: 2 },
  { id: 's6', label: 'Rewrite as integration test', parentId: 's1', running: false, blank: false, updatedAt: 1 },
]

/** Which node renders as the open session. */
const CURRENT = 's5'

/** Theme-specific colours; the plugin itself takes these from DSH theme tokens. */
interface Theme {
  readonly name: string
  readonly panel: string
  readonly border: string
  readonly label: string
  readonly muted: string
  readonly rowHover: string
  readonly tagBg: string
}

const THEMES: readonly Theme[] = [
  {
    name: 'light',
    panel: '#ffffff',
    border: 'rgba(127,127,127,0.24)',
    label: '#1f2329',
    muted: '#8b919b',
    rowHover: 'rgba(127,127,127,0.10)',
    tagBg: 'rgba(127,127,127,0.14)',
  },
  {
    name: 'dark',
    panel: '#1c1f24',
    border: 'rgba(255,255,255,0.16)',
    label: '#e8eaed',
    muted: '#9aa0aa',
    rowHover: 'rgba(255,255,255,0.07)',
    tagBg: 'rgba(255,255,255,0.10)',
  },
]

const metrics = { ...DEFAULT_METRICS, laneWidth: 18, rowHeight: 34, paddingX: 18, paddingY: 14 }
const WIDTH = 460
const LABEL_X = metrics.paddingX * 2 + 3 * metrics.laneWidth
const FONT = "'SF Pro Text', -apple-system, 'Segoe UI', 'Noto Sans SC', sans-serif"

/** Escape the five XML-significant characters in text content. */
function xml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;')
}

/** Colour of one lane. */
function laneColor(lane: number): string {
  return LANE_PALETTE[laneColorIndex(lane, LANE_PALETTE.length)] ?? '#4d6bfe'
}

/** One pill badge; returns the markup and the width it consumed. */
function badge(text: string, x: number, y: number, fill: string, color: string): { markup: string; width: number } {
  const width = text.length * 6.4 + 10
  return {
    width,
    markup: [
      `<rect x="${x.toFixed(1)}" y="${(y - 8).toFixed(1)}" width="${width.toFixed(1)}" height="16" rx="4" fill="${fill}"/>`,
      `<text x="${(x + width / 2).toFixed(1)}" y="${(y + 3.5).toFixed(1)}" font-family="${FONT}" font-size="10.5"`
      + ` fill="${color}" text-anchor="middle">${xml(text)}</text>`,
    ].join(''),
  }
}

/** Render the whole panel for one theme. */
function render(theme: Theme): string {
  const graph = buildSessionGraph(SCENARIO, { focusId: CURRENT, currentId: CURRENT })
  const height = metrics.paddingY * 2 + graph.nodes.length * metrics.rowHeight + 34
  const parts: string[] = []

  parts.push(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${String(WIDTH)}" height="${String(height)}"`
    + ` viewBox="0 0 ${String(WIDTH)} ${String(height)}" role="img"`
    + ` aria-label="dsh-fork-graph panel preview (${theme.name})">`,
    `<rect x="0.5" y="0.5" width="${String(WIDTH - 1)}" height="${String(height - 1)}" rx="10"`
    + ` fill="${theme.panel}" stroke="${theme.border}"/>`,
    `<text x="${String(metrics.paddingX)}" y="22" font-family="${FONT}" font-size="12"`
    + ` fill="${theme.muted}">Conversation branches</text>`,
  )

  const offsetY = 30

  // Current row highlight, behind everything else.
  for (const node of graph.nodes) {
    if (node.id !== CURRENT) continue
    const top = offsetY + metrics.paddingY + node.row * metrics.rowHeight
    parts.push(
      `<rect x="6" y="${top.toFixed(1)}" width="${String(WIDTH - 12)}" height="${String(metrics.rowHeight)}"`
      + ` rx="6" fill="${theme.rowHover}"/>`,
    )
  }

  parts.push(`<g transform="translate(0 ${String(offsetY)})">`)
  for (const edge of graph.edges) {
    parts.push(
      `<path d="${edgePath(edge, metrics)}" fill="none" stroke="${laneColor(edge.toLane)}"`
      + ' stroke-width="1.8" stroke-linecap="round"/>',
    )
  }
  for (const node of graph.nodes) {
    const center = nodeCenter(node, metrics)
    const isCurrent = node.id === CURRENT
    parts.push(
      `<circle cx="${center.x.toFixed(1)}" cy="${center.y.toFixed(1)}"`
      + ` r="${String(isCurrent ? metrics.nodeRadius + 1.5 : metrics.nodeRadius)}"`
      + ` fill="${node.running ? laneColor(node.lane) : theme.panel}" stroke="${laneColor(node.lane)}"`
      + ` stroke-width="${String(isCurrent ? 2.4 : 1.7)}"/>`,
    )
  }
  parts.push('</g>')

  // Labels and badges.
  for (const node of graph.nodes) {
    const baseline = offsetY + metrics.paddingY + node.row * metrics.rowHeight + metrics.rowHeight / 2 + 4
    const isCurrent = node.id === CURRENT
    let cursor = LABEL_X
    const label = node.label.length > 30 ? `${node.label.slice(0, 29)}…` : node.label
    parts.push(
      `<text x="${String(cursor)}" y="${baseline.toFixed(1)}" font-family="${FONT}" font-size="12.5"`
      + ` font-weight="${isCurrent ? '600' : '400'}" fill="${theme.label}">${xml(label)}</text>`,
    )
    cursor = LABEL_X + label.length * 6.6 + 8
    if (isCurrent) {
      const pill = badge('current', cursor, baseline - 4, 'rgba(77,107,254,0.16)', '#4d6bfe')
      parts.push(pill.markup)
      cursor += pill.width + 4
    }
    if (node.running) {
      const pill = badge('running', cursor, baseline - 4, 'rgba(47,162,127,0.16)', '#2fa27f')
      parts.push(pill.markup)
      cursor += pill.width + 4
    }
    if (node.origin === 'subagent') {
      const pill = badge('subagent', cursor, baseline - 4, theme.tagBg, theme.muted)
      parts.push(pill.markup)
      cursor += pill.width + 4
    }
    if (node.childCount > 1) {
      parts.push(badge(`forks into ${String(node.childCount)}`, cursor, baseline - 4, theme.tagBg, theme.muted).markup)
    }
  }

  parts.push('</svg>')
  return parts.join('\n')
}

const outDir = resolve(dirname(fileURLToPath(import.meta.url)), '../assets')
mkdirSync(outDir, { recursive: true })
for (const theme of THEMES) {
  const file = resolve(outDir, `preview-${theme.name}.svg`)
  writeFileSync(file, `${render(theme)}\n`, 'utf8')
  console.log(`wrote ${file}`)
}

const graph = buildSessionGraph(SCENARIO, { focusId: CURRENT, currentId: CURRENT })
console.log(`scenario: ${String(graph.nodes.length)} sessions, ${String(graph.laneCount)} lanes, ${String(graph.edges.length)} edges`)
