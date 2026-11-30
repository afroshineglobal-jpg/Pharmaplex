import type { EventSubscriber } from '@pharmaplex/platform';
import type { Logger } from 'pino';

/** What a context gives the worker when it starts. */
export interface WorkerContextDeps {
  logger: Logger;
}

/**
 * The worker side of one bounded context (ADR 0008): its event subscribers
 * and, as phases add them, its repeatable jobs. Each context lives in
 * src/contexts/<context>/ and shares its rules with the API through
 * @pharmaplex/domain and @pharmaplex/contracts.
 */
export interface WorkerContext {
  /** The bounded context, for example "diagnostics" or "cd". */
  readonly name: string;
  subscribers(deps: WorkerContextDeps): EventSubscriber[];
}
