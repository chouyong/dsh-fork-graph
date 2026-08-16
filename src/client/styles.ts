/**
 * Stylesheet injection with an exact inverse.
 *
 * A DSH client bundle can import `*.module.css` and let the build inject a
 * `<style data-plugin>` tag, but that path is a monorepo build preset. An
 * out-of-tree bundle keeps its own build trivial by shipping the stylesheet as
 * a string and owning the tag: installation is reference-counted and returns
 * the disposer that removes it, so unloading the plugin leaves no trace in the
 * document — the same "uninstall is exact" contract cordis effects expect.
 *
 * Colours come from DSH theme tokens with literal fallbacks, so the panel still
 * renders correctly if a token is missing; the lane palette is this plugin's
 * own, chosen to stay distinguishable in both light and dark themes.
 */

/** Identifies this plugin's single style tag. */
const STYLE_ID = 'dsh-fork-graph-style'

/** Class-name prefix; every selector below is scoped under it. */
export const CSS_PREFIX = 'dsh-fork-graph'

/**
 * Branch colours, indexed by lane. Six is enough for the fork depth a
 * conversation realistically reaches, and {@link laneColorIndex} wraps beyond it.
 */
export const LANE_PALETTE: readonly string[] = [
  '#4d6bfe',
  '#e0724a',
  '#2fa27f',
  '#a969d9',
  '#d4a72c',
  '#3ba4c7',
]

const STYLESHEET = `
.${CSS_PREFIX} {
  position: relative;
  display: inline-flex;
  align-items: center;
}
.${CSS_PREFIX}__trigger {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 8px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--dsw-alias-label-secondary, #5c6370);
  font: inherit;
  font-size: var(--dsw-font-xs-13, 13px);
  line-height: 1.4;
  cursor: pointer;
}
.${CSS_PREFIX}__trigger:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
  color: var(--dsw-alias-label-primary, #1f2329);
}
.${CSS_PREFIX}__trigger:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: 1px;
}
.${CSS_PREFIX}__glyph {
  flex: none;
}
.${CSS_PREFIX}__panel {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  min-width: 260px;
  max-width: 420px;
  max-height: 60vh;
  overflow: auto;
  padding: 8px 0;
  border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.24));
  border-radius: 10px;
  background: var(--dsw-alias-bg-layer-1, #ffffff);
  box-shadow: var(--dsw-shadow-lv3, 0 8px 24px rgba(0, 0, 0, 0.16));
  color: var(--dsw-alias-label-primary, #1f2329);
  font-size: var(--dsw-font-xs-13, 13px);
}
.${CSS_PREFIX}__heading {
  padding: 2px 12px 8px;
  color: var(--dsw-alias-label-tertiary, #8b919b);
  font-size: 12px;
}
.${CSS_PREFIX}__body {
  position: relative;
  display: flex;
  align-items: stretch;
}
.${CSS_PREFIX}__rail {
  flex: none;
  pointer-events: none;
}
.${CSS_PREFIX}__rows {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
}
.${CSS_PREFIX}__row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 0 12px 0 4px;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.${CSS_PREFIX}__row:hover {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
}
.${CSS_PREFIX}__row:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary, #4d6bfe);
  outline-offset: -2px;
}
.${CSS_PREFIX}__row--current {
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.1));
  font-weight: 600;
}
.${CSS_PREFIX}__label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.${CSS_PREFIX}__tag {
  flex: none;
  padding: 0 5px;
  border-radius: 4px;
  background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.14));
  color: var(--dsw-alias-label-tertiary, #8b919b);
  font-size: 11px;
  font-weight: 400;
}
.${CSS_PREFIX}__tag--current {
  background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #4d6bfe) 16%, transparent);
  color: var(--dsw-alias-state-business-primary, #4d6bfe);
}
.${CSS_PREFIX}__tag--running {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #2fa27f) 16%, transparent);
  color: var(--dsw-alias-state-success-primary, #2fa27f);
}
.${CSS_PREFIX}__note {
  padding: 6px 12px 0;
  color: var(--dsw-alias-label-tertiary, #8b919b);
  font-size: 11px;
}
.${CSS_PREFIX}__empty {
  padding: 4px 12px;
  color: var(--dsw-alias-label-tertiary, #8b919b);
}
`

/** Where the holder count lives: on the tag itself, as a data attribute. */
const HOLDERS_ATTRIBUTE = 'dshForkGraphHolders'

/**
 * Install the stylesheet, once per document.
 *
 * The holder count is kept ON the tag rather than in a module variable, so the
 * count and the thing it counts share one lifetime. A module-level counter can
 * outlive the element (anything that clears `<head>` — a shell remount, a test
 * reset — leaves the counter claiming holders for a tag that no longer exists),
 * after which the last real disposer refuses to remove the reinstalled tag and
 * the stylesheet leaks for good.
 * @returns the exact inverse: the tag goes away when its last holder disposes.
 */
export function installStyles(): () => void {
  if (typeof document === 'undefined') return () => {}
  let tag = document.getElementById(STYLE_ID) as HTMLStyleElement | null
  if (tag === null) {
    tag = document.createElement('style')
    tag.id = STYLE_ID
    tag.textContent = STYLESHEET
    tag.dataset[HOLDERS_ATTRIBUTE] = '0'
    document.head.append(tag)
  }
  tag.dataset[HOLDERS_ATTRIBUTE] = String(holdersOf(tag) + 1)

  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    const live = document.getElementById(STYLE_ID) as HTMLStyleElement | null
    if (live === null) return
    const remaining = holdersOf(live) - 1
    if (remaining > 0) live.dataset[HOLDERS_ATTRIBUTE] = String(remaining)
    else live.remove()
  }
}

/** Current holder count of a tag; a missing or malformed value reads as one. */
function holdersOf(tag: HTMLStyleElement): number {
  const parsed = Number.parseInt(tag.dataset[HOLDERS_ATTRIBUTE] ?? '', 10)
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 1
}
