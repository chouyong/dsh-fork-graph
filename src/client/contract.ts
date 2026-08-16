/**
 * The DSH surface this plugin depends on, declared locally.
 *
 * WHY THIS FILE EXISTS. The natural move would be to import these types from
 * `@deepseek-ai/dsh-client-runtime`. That package cannot be installed from npm
 * at the time of writing: `dsh-client-runtime@0.0.1-rc.1` lists
 * `@deepseek-ai/dsh-compact@^0.0.1-rc.1` as a hard dependency and that package
 * is not published (registry returns 404), so `npm install` of the runtime
 * fails outright. Rather than vendor a broken dependency or pin a private
 * checkout, this plugin declares the narrow slice it actually reads.
 *
 * Everything below mirrors the published `0.0.1-rc.1` type surface:
 *   - `SessionSummary` / `SessionListState`
 *     → dsh-client-runtime/lib/types/client/sessions/service.d.ts
 *   - `ISessions.list` / `ISessions.open`
 *     → dsh-client-runtime/lib/types/client/contract/sessions.d.ts
 *   - `SlotsService.register` is literally `SlotCore['register']`, so it is
 *     reused from ui-slots instead of being copied
 *     → dsh-client-runtime/lib/types/client/slots.d.ts
 *   - the `conversation.session.header.actions` slot contract
 *     → dsh-client-ui-conversation/lib/types/client/contract/slots.d.ts
 *
 * Two deliberate constraints keep this from becoming a liability:
 *
 * 1. Services are reached through `ctx.get(name)`, never through a
 *    `declare module '@deepseek-ai/cordis'` augmentation of `Context`. The real
 *    runtime augments `Context.sessions` with its own `ISessions`; a second,
 *    narrower declaration of the same member would be a merge conflict for
 *    anyone type-checking both packages together.
 * 2. The component takes every value it renders from this plugin's own inject
 *    face, so `SessionStandardProps` / `GlobalStandardProps` are left untouched.
 *    The only global merge here is the one slot key, whose declaration is
 *    identical to the official one.
 *
 * Only the fields this plugin reads are declared. A partial mirror is safe
 * because these types are consumed (read off a snapshot), never constructed:
 * the host keeps sending every other field, this plugin simply does not name it.
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { HostObservable, SlotCore } from '@deepseek-ai/dsh-client-ui-slots'

/** A session id. Uses the official brand so the type is identical to the host's. */
export type SessionId = Branded<'SessionId'>

/**
 * Brand a string as a {@link SessionId} — the same compile-time-only cast the
 * runtime's own `SessionId()` factory performs. Needed because this plugin
 * reads ids as plain strings out of its inject face (it does not merge
 * `SessionStandardProps`, where the host's branded id would arrive).
 * @param id - the raw session id string.
 * @returns the same string, branded.
 */
export function SessionId(id: string): SessionId {
  return id as SessionId
}

/**
 * One session list row, as `SessionListState.byId` carries it.
 *
 * Note the field names: this is `SessionSummary` (`id` / `parentId`), NOT the
 * `SessionListEntry` shape used by the sidebar's lineage flattening
 * (`sessionId` / `parentSessionId`). Both exist in the runtime and reading the
 * wrong one yields `undefined` parents and a graph with no edges at all.
 */
export interface SessionSummary {
  readonly id: SessionId
  /** Human-facing label: durable title, project basename, then session id. */
  readonly displayTitle: string
  /** Latest durable log-backed title; absent until the host projects one. */
  readonly title?: string
  /** The session this one was forked from (durable header lineage). */
  readonly parentId?: SessionId
  /** Coarse durable origin; a subagent child is not a user-made fork. */
  readonly origin?: 'subagent'
  readonly running: boolean
  /** Empty-log bit: the session exists but holds no conversation yet. */
  readonly blank: boolean
  readonly updatedAt: number
}

/** The `useSessions` snapshot: every known row plus the current selection. */
export interface SessionListState {
  readonly ids: readonly SessionId[]
  readonly byId: Readonly<Record<string, SessionSummary>>
  readonly current: SessionId | undefined
}

/** The slice of `ctx.sessions` this plugin uses. */
export interface SessionsFace {
  /** Live list feed; structurally the `HostObservable` the slot kit consumes. */
  readonly list: HostObservable<SessionListState>
  /**
   * Select a session as current.
   * @param id - session id; the host fails loud on an unknown one.
   */
  open(id: SessionId): void
}

/** One synchronous effect installed while an injected slot declaration is live. */
export type SlotInjectionEffect = () => void

/** The slice of `ctx.slots` this plugin uses. */
export interface SlotsFace {
  /** Reused verbatim from the core, exactly as `SlotsService` does. */
  readonly register: SlotCore['register']
  /**
   * Install an effect for each declaration lifetime of a slot — the graceful
   * path when the conversation UI is absent: the callback simply never runs.
   * @param key - declared slot key to depend on.
   * @param callback - creates the disposer for the contribution.
   * @returns disposer for the wait and the active contribution.
   */
  inject(key: 'conversation.session.header.actions', callback: () => SlotInjectionEffect): () => void
}

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface SlotMap {
    /**
     * Session-header actions contributed by feature plugins. Entries render by
     * ascending `order`. Declared identically to ui-conversation's own
     * declaration so the two merge cleanly if both are ever compiled together.
     */
    'conversation.session.header.actions': {
      kind: 'list'
      scope: 'session'
      owner: ConversationHeaderActionOwnerProps
    }
  }
}

/** Header actions derive their state from the standard kit; the owner passes nothing. */
export interface ConversationHeaderActionOwnerProps {}
