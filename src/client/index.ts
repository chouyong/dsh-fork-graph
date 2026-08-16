/**
 * dsh-fork-graph, browser half: contributes one session-header action that
 * draws the current conversation's fork topology as a git-style branch graph.
 *
 * Purely derived. The fork edges already exist in the session list the host
 * maintains (`SessionSummary.parentId`, written into a child's durable header by
 * `SessionStore.fork`), so this plugin reads a snapshot and draws it. It issues
 * no RPC, appends no session event, adds no prompt content, and writes nothing
 * durable — composing it out removes the button and nothing else.
 *
 * Every effect has an exact inverse: the stylesheet tag is removed on unload,
 * and the slot contribution rides `slots.inject`, whose controller belongs to
 * this fiber.
 */

import type { Context } from '@deepseek-ai/cordis'
import { ForkGraph } from './ForkGraph.tsx'
import { SessionId, type SessionsFace, type SlotsFace } from './contract.ts'
import { createTranslate } from './locales.ts'
import { installStyles } from './styles.ts'

export type { ForkGraphProps } from './ForkGraph.tsx'
export type {
  BuildGraphOptions, GraphEdge, GraphNode, SessionGraph, SessionNode,
} from './topology.ts'
export { buildSessionGraph, hasFork } from './topology.ts'

/** Plugin display name, used in cordis diagnostics. */
export const name = 'dsh-fork-graph'

/**
 * Required services. `slots` carries the registration API and `sessions` the
 * list feed plus navigation; cordis withholds `apply` until both exist, so a
 * deployment without them simply never loads this plugin.
 */
export const inject = ['sessions', 'slots']

/**
 * Client plugin body: install the stylesheet and the header contribution.
 *
 * Services are resolved through `ctx.get` rather than `ctx.sessions` /
 * `ctx.slots` so this package never augments cordis's `Context` interface — the
 * real runtime already declares those members, and a second narrower
 * declaration would collide for anyone compiling both.
 * @param ctx - client root context.
 */
export function apply(ctx: Context): void {
  const sessions = ctx.get('sessions') as SessionsFace
  const slots = ctx.get('slots') as SlotsFace
  const t = createTranslate()

  ctx.effect(() => installStyles(), 'dsh-fork-graph: stylesheet')

  // `inject` waits for ui-conversation to declare the slot and re-runs on every
  // declaration lifetime, so this degrades to a no-op (rather than a throw) in a
  // profile composed without the conversation UI.
  slots.inject('conversation.session.header.actions', () => slots.register({
    name: 'conversation.session.header.actions',
    id: 'fork-graph',
    // After the subagent catalog (10), before process-oriented actions (20):
    // lineage belongs with the other session-context controls.
    order: 15,
    registrant: name,
    inject: (sessionId: string) => ({
      sessionId,
      // The host's own list store, handed over as the hooks source — the render
      // side binds it into the `useSessionList` selector hook. No copy, no
      // second subscription, nothing to keep in sync.
      hooks: { sessionList: sessions.list },
      open: (id: SessionId) => { sessions.open(id) },
      t,
    }),
  }, ForkGraph))
}
