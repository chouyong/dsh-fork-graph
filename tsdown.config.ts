/**
 * Self-contained build for an out-of-tree DSH plugin.
 *
 * The browser artifact is NOT an ordinary ESM bundle. DSH loads plugin code
 * outside the page's module graph: the file must call
 * `window.__ModuleLoader__.load({ id, factory })` and resolve its externals
 * through the `require` the loader injects, which is how every plugin shares the
 * shell's single React instance and slot registry. The banner/footer/intro and
 * the external list below reproduce that contract — they mirror the in-repo
 * preset at `packages/client/tsdown.client.ts` and the module table at
 * `packages/client/web/src/platform.ts` (dsh 0.1.0-rc.5).
 *
 * Bundling `react` instead of externalising it would give the plugin a second
 * React instance and every hook would throw, so the external list is load-
 * bearing rather than an optimisation.
 */

import { defineConfig } from 'tsdown'

/** Plugin id: must equal the package name — the loader keys its module table by it. */
const ID = 'dsh-fork-graph'

/**
 * Specifiers the shell shares into its frozen module table. Anything not listed
 * here has to be inlined, because the injected `require` cannot answer it.
 */
const CLIENT_EXTERNALS: readonly string[] = [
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
]

const MODE = process.env.NODE_ENV ?? 'production'

export default defineConfig([
  {
    // Node half: the Loader row. Empty of behaviour, but it must exist for the
    // host's client-module scan to discover this package at all.
    name: ID,
    entry: ['src/index.ts'],
    outDir: 'lib',
    format: ['esm'],
    platform: 'node',
    target: 'es2024',
    fixedExtension: false,
    dts: false,
    clean: false,
  },
  {
    // Browser half: the closure-factory artifact served at
    // /plugins/dsh-fork-graph/client.js
    name: `${ID}/client`,
    entry: { client: 'src/client/index.ts' },
    outDir: 'lib',
    format: 'cjs',
    platform: 'browser',
    target: 'es2022',
    // Types come from tsc (lib/types); a dts pass here would wrap the
    // banner/footer into the declaration output and break it.
    dts: false,
    sourcemap: true,
    clean: false,
    external: [...CLIENT_EXTERNALS],
    // tsdown auto-externalises declared dependencies; anything the module table
    // cannot answer must be inlined instead, or the require throws at boot.
    noExternal: (id: string) => (CLIENT_EXTERNALS.includes(id) ? undefined : true),
    define: {
      'process.env.NODE_ENV': JSON.stringify(MODE),
      'import.meta.env.MODE': JSON.stringify(MODE),
      'import.meta.env': JSON.stringify({ MODE }),
    },
    outputOptions: {
      entryFileNames: 'client.js',
      banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(ID)}, factory: (require) => {`,
      footer: 'return module.exports; } });',
      intro: 'var module = { exports: {} }; var exports = module.exports;',
    },
  },
])
