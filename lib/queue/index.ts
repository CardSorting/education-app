/**
 * Queue System Exports
 * Production-grade task queue implementation
 */

export { InMemoryQueue } from './QueueService';
export { TypedEventEmitter } from './EventEmitter';
export type {
  QueueConfig,
  Task,
  TaskHandler,
  QueueMetrics,
  QueueStatus,
  QueueEventType,
  QueueEventMap,
} from './types';
export {
  QueueError,
  QueueShutdownError,
  QueueFullError,
  TaskTimeoutError,
  TaskCancelledError,
  TaskHandlerError,
} from './errors';
