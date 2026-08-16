/**
 * dsh-fork-graph, node half.
 *
 * This is a browser-only plugin: the whole feature ships through
 * `exports["./client"]`, which the host discovers from the `dsh.client`
 * declaration in package.json. The empty `apply` exists so the package appears
 * as a Loader entry — that is what makes the client-module scan see it at all —
 * and so composing the plugin has no host-side effect whatsoever.
 */

/** Host plugin body — deliberately empty; no host-side behavior exists. */
export function apply(): void {}

/** Plugin display name, used in cordis diagnostics. */
export const name = 'dsh-fork-graph'
