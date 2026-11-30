import { diagnosticsWorker } from './diagnostics/diagnostics.worker';
import type { WorkerContext } from './worker-context';

/** Every context that runs code in the worker. A new context adds one line here. */
export const WORKER_CONTEXTS: readonly WorkerContext[] = [diagnosticsWorker];
