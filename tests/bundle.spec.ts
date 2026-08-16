/**
 * Build-artifact contract, asserted against the real output.
 *
 * DSH does not load a plugin as an ordinary module: the file must hand itself to
 * `window.__ModuleLoader__.load` and resolve externals through the injected
 * `require`, which is how every plugin shares the shell's single React instance.
 * A build-config change that quietly drops the banner, or that bundles React
 * instead of externalising it, produces a file that still builds and still
 * passes every unit test — and then throws on load in the browser. These
 * assertions are the only place that failure mode is visible before shipping.
 *
 * Skipped when `lib/` has not been built, so `npm test` works on a clean clone.
 */

import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const clientBundle = resolve(root, 'lib/client.js')
const nodeBundle = resolve(root, 'lib/index.js')
const built = existsSync(clientBundle) && existsSync(nodeBundle)

/**
 * Specifiers the shell shares into its frozen module table. A `require` for
 * anything else cannot be answered and throws at plugin load.
 * Mirrors `PLATFORM_MODULES` in dsh `packages/client/web/src/platform.ts`, plus
 * the documented `dsh-client-runtime/client` exemption.
 */
const MODULE_TABLE = new Set([
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-web-react',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-attachment',
  '@deepseek-ai/dsh-client-schema-form',
  '@deepseek-ai/dsh-client-runtime/client',
])

describe.skipIf(!built)('client bundle', () => {
  const source = built ? readFileSync(clientBundle, 'utf8') : ''

  it('hands itself to the module loader under the package name', () => {
    expect(source.startsWith('window.__ModuleLoader__.load({')).toBe(true)
    expect(source).toContain('id: "dsh-fork-graph"')
    expect(source).toContain('factory: (require) =>')
  })

  it('provides the CommonJS seat the factory body expects', () => {
    expect(source).toContain('var module = { exports: {} };')
    expect(source).toContain('return module.exports;')
  })

  it('requires only specifiers the shell module table can answer', () => {
    const required = [...source.matchAll(/require\("([^"]+)"\)/g)].map(match => match[1])
    expect(required.length).toBeGreaterThan(0)
    for (const specifier of required) {
      expect(MODULE_TABLE.has(specifier ?? '')).toBe(true)
    }
  })

  it('externalises React instead of bundling a second instance', () => {
    expect(source).toContain('require("react")')
    // Internals that only appear in a bundled React build.
    for (const fingerprint of ['ReactCurrentDispatcher', 'react.production.min', '__SECRET_INTERNALS']) {
      expect(source).not.toContain(fingerprint)
    }
  })

  it('makes no cross-plugin value import of a DSH package', () => {
    // The in-repo purity gate forbids these; out of tree nothing enforces it, so
    // assert it here. Type-only imports are erased and never appear.
    const dshRequires = [...source.matchAll(/require\("(@deepseek-ai\/[^"]+)"\)/g)]
      .map(match => match[1] ?? '')
    for (const specifier of dshRequires) {
      expect(MODULE_TABLE.has(specifier)).toBe(true)
    }
  })

  it('exports the plugin body the loader row needs', () => {
    expect(source).toContain('exports.apply')
    expect(source).toContain('exports.inject')
  })

  it('ships a source map reference for browser debugging', () => {
    expect(source).toContain('sourceMappingURL=client.js.map')
    expect(existsSync(`${clientBundle}.map`)).toBe(true)
  })
})

describe.skipIf(!built)('node bundle', () => {
  const source = built ? readFileSync(nodeBundle, 'utf8') : ''

  it('exports an apply so the loader can mount the row', () => {
    expect(source).toMatch(/\bapply\b/)
  })

  it('stays free of browser globals — it runs in the host', () => {
    expect(source).not.toContain('window.')
    expect(source).not.toContain('document.')
  })
})
