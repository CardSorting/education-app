/**
 * Queue Types - Comprehensive type definitions for the queue system
 */

export interface QueueConfig {
  /** Maximum number of concurrent tasks (default: 1) */
  concurrency?: number;
  /** Maximum retry attempts (default: 3) */
  maxRetries?: number;
  /** Initial delay before retry in ms (default: 1000) */
  retryDelay?: number;
  /** Maximum queue size to prevent OOM (default: 2000) */
  maxQueueSize?: number;
  /** Task timeout in ms (default: no timeout) */
  timeout?: number;
  /** Enable priority queue (default: false) */
  priority?: boolean;
  /** Jitter factor for retry delays (0-1, default: 0.1) */
  retryJitter?: number;
}

export interface Task<T> {
  id: string;
  data: T;
  retries: number;
  priority?: number;
  createdAt: number;
  startedAt?: number;
  completedAt?: number;
  cancelled?: boolean;
}

export type TaskHandler<T> = (data: T, taskId: string, signal?: AbortSignal) => Promise<void>;

export interface QueueMetrics {
  totalTasks: number;
  completedTasks: number;
  failedTasks: number;
  retriedTasks: number;
  averageTaskDuration: number;
  currentThroughput: number; // tasks per second
}

export interface QueueStatus {
  queued: number;
  active: number;
  isShuttingDown: boolean;
  metrics: QueueMetrics;
}

export type QueueEventType = 
  | 'taskAdded'
  | 'taskStarted'
  | 'taskCompleted'
  | 'taskFailed'
  | 'taskRetried'
  | 'taskCancelled'
  | 'taskTimeout'
  | 'drain'
  | 'error';

export interface QueueEventMap<T> {
  taskAdded: [id: string, data: T];
  taskStarted: [id: string];
  taskCompleted: [id: string, duration: number];
  taskFailed: [id: string, error: Error];
  taskRetried: [id: string, error: Error, attempt: number];
  taskCancelled: [id: string];
  taskTimeout: [id: string];
  drain: [];
  error: [error: Error];
}

