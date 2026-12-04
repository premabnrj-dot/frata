import 'server-only'
import type { MicroUsd } from '@/domains/money/usd'

// =============================================================================
// FILE: src/lib/studio/runtime.ts — THE ONE DOOR TO STUDIO'S AGENT RUNTIME (ADR-0020 point 2; plan
// docs/plans/2026-11-22-v3a-runtime.md R3). Nothing else calls Anthropic for a session. Today one implementation,
// Managed Agents (runtime-managed.ts); the Agent SDK path would be a second one behind this same interface, built only on
// ADR-0020 point 7's switch signal. Callers never hold a transaction across any of these calls (check:studio).
// Every event the runtime answers is turned into StudioEvent, our own small shape: ids, times, names, text, tool inputs
// as data. Never a vendor's error words (they can quote content): failures surface as RuntimeError with our code.
// =============================================================================

/** `at`: when the runtime created the event (the list's filter); `processed`: the runtime has taken it (a queued message
 *  is listed before it is). */
type Stamp = { id: string; at: string; processed: boolean }
export type StudioEvent = Stamp & (
  | { kind: 'user_message' }
  | { kind: 'tool_use'; name: string; input: unknown }
  | { kind: 'agent_message'; text: string }
  | { kind: 'request_end'; cost: MicroUsd }
  | { kind: 'idle'; stop: 'end_turn' | 'requires_action' | 'budget_reached' | 'refusal' | 'retries_exhausted'; pending: string[] }
  | { kind: 'error' }
  | { kind: 'terminated' }
  | { kind: 'other' })

export type ToolAnswer = { toolUseId: string; text: string; isError: boolean }

/** A site repository mounted read-only at a commit (V2a 1·6, src/lib/studio/mount.ts): the token goes to Anthropic's git
 *  proxy, never into the sandbox. */
export type RepoMount = { url: string; token: string; sha: string; path: string }

export type StartInput = {
  title: string
  budgetCents: number
  vaultId: string
  /** Starter 0's file, for a store without a registered site. */
  fileId: string | null
  /** The site repository, for a store with one (in place of the file). */
  repo?: RepoMount | null
}

export type RuntimeErrorCode = 'unconfigured' | 'refused' | 'not_found' | 'budget' | 'limited' | 'unavailable' | 'timeout'
export class RuntimeError extends Error {
  override name = 'RuntimeError'
  constructor(readonly code: RuntimeErrorCode) { super(code) }
}

export interface StudioRuntime {
  /** The live agent matches the committed agent file (model, geo, tools, network): binding change 1. */
  agentMatches(): Promise<boolean>
  /** A vault holding the build key as a header credential for exactly api.frrata.shop. */
  createVault(buildKey: string): Promise<string>
  deleteVault(vaultId: string): Promise<void>
  /** Starter 0 as a session file (the stand-in for the site repository until V3a·7). */
  uploadStarter(bytes: Uint8Array, sha256: string): Promise<string>
  deleteFile(fileId: string): Promise<void>
  /** A session, always with a budget (a budget can never be added later). Returns the runtime's session id. */
  start(input: StartInput): Promise<string>
  setBudget(runtimeId: string, cents: number): Promise<void>
  /** A new token on the session's repository mount (V2a 1·6, each turn). False when the session has no mount. */
  rotateMount(runtimeId: string, token: string): Promise<boolean>
  /** The newest file of that exact name the session wrote to /mnt/session/outputs/ (V2a 1·7): its bytes, `null` when
   *  there is none, `too_large` when it is over `maxBytes` (never downloaded then). `peek` lists only: true or null.
   *  `newerThan`: the newest file counts only when it was created after that moment (the Studio pilot, 2026-12-04: an
   *  output is listed seconds after it is written, so the archive a build reads must be newer than the last build). */
  outputFile(runtimeId: string, name: string, maxBytes: number, peek?: boolean, newerThan?: Date | null): Promise<Uint8Array | true | null | 'too_large'>
  send(runtimeId: string, text: string): Promise<void>
  /** Every pending call of a round in ONE send (spike: answering one by one raises an extra idle each). */
  answer(runtimeId: string, answers: ToolAnswer[]): Promise<void>
  interrupt(runtimeId: string): Promise<void>
  /** Events created at or after `since` (in processing order), at most `limit`; the caller skips ids it already stored. */
  events(runtimeId: string, since: string | null, limit: number): Promise<StudioEvent[]>
  /** The session's cumulative list cost (whole cents, as micro-dollars) and whether it still runs. */
  usage(runtimeId: string): Promise<{ listCost: MicroUsd; status: 'running' | 'idle' | 'terminated' | 'other' }>
  archive(runtimeId: string): Promise<void>
  remove(runtimeId: string): Promise<void>
}
