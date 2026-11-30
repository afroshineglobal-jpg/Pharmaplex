import type { WorkerContext } from '../worker-context';
import { PingLoggerSubscriber } from './ping-logger.subscriber';

/** The diagnostics context in the worker: logs every ping it receives. */
export const diagnosticsWorker: WorkerContext = {
  name: 'diagnostics',
  subscribers: ({ logger }) => [new PingLoggerSubscriber(logger.child({ context: 'diagnostics' }))],
};
