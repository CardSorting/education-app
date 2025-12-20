/**
 * Production-Grade In-Memory Task Queue
 * 
 * Features:
 * - Concurrency control
 * - Automatic retries with exponential backoff and jitter
 * - Task cancellation support
 * - Task timeouts
 * - Priority queue support
 * - Comprehensive metrics
 * - Type-safe event system
 * - Graceful shutdown
 */

import { v4 as uuidv4 } from 'uuid';
import { TypedEventEmitter } from './EventEmitter';
import {
  QueueConfig,
  Task,
  TaskHandler,
  QueueMetrics,
  QueueStatus,
  QueueEventMap,
} from './types';
import {
  QueueError,
  QueueShutdownError,
  QueueFullError,
  TaskTimeoutError,
  TaskCancelledError,
} from './errors';

export class InMemoryQueue<T> extends TypedEventEmitter<QueueEventMap<T> & { [key: string]: any[] }> {
  private queue: Task<T>[] = [];
  private activeTasks = new Map<string, { task: Task<T>; controller: AbortController; startTime: number }>();
  private config: Required<QueueConfig>;
  private handler: TaskHandler<T>;
  private isShuttingDown = false;
  private shutdownPromise: Promise<void> | null = null;
  private shutdownResolve: (() => void) | null = null;

  // Metrics tracking
  private metrics: QueueMetrics = {
    totalTasks: 0,
    completedTasks: 0,
    failedTasks: 0,
    retriedTasks: 0,
    averageTaskDuration: 0,
    currentThroughput: 0,
  };

  private taskDurations: number[] = [];
  private readonly MAX_DURATION_SAMPLES = 100;
  private metricsCache: QueueMetrics | null = null;
  private metricsDirty = true;
  private durationWriteIndex = 0; // For circular buffer

  constructor(handler: TaskHandler<T>, config: QueueConfig = {}) {
    super();
    this.handler = handler;
    this.config = {
      concurrency: Math.max(1, config.concurrency ?? 1),
      maxRetries: config.maxRetries ?? 3,
      retryDelay: config.retryDelay ?? 1000,
      maxQueueSize: config.maxQueueSize ?? 2000,
      timeout: config.timeout ?? 0,
      priority: config.priority ?? false,
      retryJitter: Math.max(0, Math.min(1, config.retryJitter ?? 0.1)),
    };
  }

  /**
   * Add a task to the queue safely
   * @param data Task data
   * @param priority Priority (higher = executed first, only if priority queue enabled)
   * @returns Task ID
   */
  public add(data: T, priority = 0): string {
    if (this.isShuttingDown) {
      throw new QueueShutdownError();
    }

    if (this.queue.length >= this.config.maxQueueSize) {
      const error = new QueueFullError(this.config.maxQueueSize);
      this.emit('error', error);
      throw error;
    }

    const task: Task<T> = {
      id: uuidv4(),
      data,
      retries: 0,
      priority: this.config.priority ? priority : undefined,
      createdAt: Date.now(),
    };

    if (this.config.priority) {
      // Optimized priority insertion using binary search for O(log n) instead of O(n)
      const insertIndex = this.binarySearchInsertIndex(priority);
      if (insertIndex === -1) {
        this.queue.push(task);
      } else {
        this.queue.splice(insertIndex, 0, task);
      }
    } else {
      this.queue.push(task);
    }

    this.metrics.totalTasks++;
    this.metricsDirty = true; // Mark metrics as dirty

    this.emit('taskAdded', task.id, data);
    this.process();

    return task.id;
  }

  /**
   * Check if a task with matching data exists in queue or is active
   */
  public hasTask(matcher: (data: T) => boolean): boolean {
    // Check queued tasks
    if (this.queue.some((task) => matcher(task.data))) {
      return true;
    }

    // Check active tasks
    for (const { task } of this.activeTasks.values()) {
      if (matcher(task.data)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Remove a task from queue if it matches
   */
  public removeTask(matcher: (data: T) => boolean): boolean {
    const index = this.queue.findIndex((task) => matcher(task.data));
    if (index >= 0) {
      const task = this.queue[index];
      this.queue.splice(index, 1);
      this.metricsDirty = true; // Mark metrics as dirty
      return true;
    }
    return false;
  }

  /**
   * Cancel a task by ID
   */
  public cancelTask(taskId: string): boolean {
    // Check if in queue
    const queueIndex = this.queue.findIndex((t) => t.id === taskId);
    if (queueIndex >= 0) {
      const task = this.queue[queueIndex];
      task.cancelled = true;
      this.queue.splice(queueIndex, 1);
      this.emit('taskCancelled', taskId);
      this.metricsDirty = true; // Mark metrics as dirty
      return true;
    }

    // Check if active
    const active = this.activeTasks.get(taskId);
    if (active) {
      active.task.cancelled = true;
      active.controller.abort();
      this.activeTasks.delete(taskId);
      this.emit('taskCancelled', taskId);
      this.metricsDirty = true; // Mark metrics as dirty
      this.process(); // Process next task
      return true;
    }

    return false;
  }

  /**
   * Get queue status with metrics
   */
  public getStatus(): QueueStatus {
    this.ensureMetricsUpdated();
    return {
      queued: this.queue.length,
      active: this.activeTasks.size,
      isShuttingDown: this.isShuttingDown,
      metrics: { ...this.metrics },
    };
  }

  /**
   * Gracefully shutdown: stops accepting tasks and waits for active tasks to complete
   * @returns Promise that resolves when all active tasks complete
   */
  public async shutdown(): Promise<void> {
    if (this.isShuttingDown) {
      return this.shutdownPromise ?? Promise.resolve();
    }

    this.isShuttingDown = true;

    // Create shutdown promise if we have active tasks
    if (this.activeTasks.size > 0) {
      this.shutdownPromise = new Promise((resolve) => {
        this.shutdownResolve = resolve;

        // Set a timeout for shutdown (5 minutes max wait)
        const timeout = setTimeout(() => {
          console.warn('[InMemoryQueue] Shutdown timeout reached, forcing shutdown');
          this.forceShutdown();
          resolve();
        }, 5 * 60 * 1000);

        // Clear timeout if we finish before
        const checkDrain = () => {
          if (this.activeTasks.size === 0) {
            clearTimeout(timeout);
            resolve();
          }
        };

        this.on('drain', checkDrain);
      });
    } else {
      this.shutdownPromise = Promise.resolve();
    }

    return this.shutdownPromise;
  }

  /**
   * Force shutdown immediately (cancels all active tasks)
   */
  public forceShutdown(): void {
    this.isShuttingDown = true;

    // Cancel all active tasks
    for (const [taskId, { controller }] of this.activeTasks.entries()) {
      controller.abort();
      this.emit('taskCancelled', taskId);
    }

    this.activeTasks.clear();
    this.queue = [];

    if (this.shutdownResolve) {
      this.shutdownResolve();
      this.shutdownResolve = null;
    }
  }

  private updateMetrics(): void {
    // Mark metrics as dirty for lazy evaluation
    this.metricsDirty = true;
  }

  /**
   * Lazy evaluation of metrics - only recalculates when needed
   */
  private ensureMetricsUpdated(): void {
    if (!this.metricsDirty && this.metricsCache) {
      return;
    }

    // Calculate average task duration
    if (this.taskDurations.length > 0) {
      const sum = this.taskDurations.reduce((a, b) => a + b, 0);
      this.metrics.averageTaskDuration = sum / this.taskDurations.length;
    } else {
      this.metrics.averageTaskDuration = 0;
    }

    // Calculate throughput (tasks per second)
    if (this.metrics.completedTasks > 0 && this.metrics.averageTaskDuration > 0) {
      this.metrics.currentThroughput = 1000 / this.metrics.averageTaskDuration;
    } else {
      this.metrics.currentThroughput = 0;
    }

    this.metricsCache = { ...this.metrics };
    this.metricsDirty = false;
  }

  private process(): void {
    // Don't process if shutting down (unless we're waiting for active tasks to finish)
    if (this.isShuttingDown && this.queue.length === 0) {
      if (this.activeTasks.size === 0 && this.shutdownResolve) {
        this.shutdownResolve();
        this.shutdownResolve = null;
      }
      return;
    }

    // Process tasks up to concurrency limit
    while (
      this.activeTasks.size < this.config.concurrency &&
      this.queue.length > 0 &&
      !this.isShuttingDown
    ) {
      const task = this.queue.shift()!;

      // Skip cancelled tasks
      if (task.cancelled) {
        continue;
      }

      this.executeTask(task).catch((err) => {
        console.error('[InMemoryQueue] Critical queue error', err);
        this.emit('error', err instanceof Error ? err : new Error(String(err)));
        this.checkDrain();
      });
    }
  }

  /**
   * Binary search for priority queue insertion (O(log n) instead of O(n))
   */
  private binarySearchInsertIndex(priority: number): number {
    let left = 0;
    let right = this.queue.length;

    while (left < right) {
      const mid = Math.floor((left + right) / 2);
      const midPriority = this.queue[mid].priority ?? 0;
      
      if (midPriority < priority) {
        right = mid;
      } else {
        left = mid + 1;
      }
    }

    return left < this.queue.length ? left : -1;
  }

  /**
   * Check if queue is drained and emit drain event if so
   * Uses a flag to prevent multiple drain events in the same event cycle
   */
  private drainEmitted = false;
  private checkDrain(): void {
    if (this.activeTasks.size === 0 && this.queue.length === 0 && !this.isShuttingDown && !this.drainEmitted) {
      this.drainEmitted = true;
      this.emit('drain');
      // Reset flag after a microtask to allow new drain events in next cycle
      Promise.resolve().then(() => {
        this.drainEmitted = false;
      });
    }
  }

  private async executeTask(task: Task<T>): Promise<void> {
    const controller = new AbortController();
    const startTime = Date.now();

    // Set up timeout if configured
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    if (this.config.timeout > 0) {
      timeoutId = setTimeout(() => {
        controller.abort();
        this.activeTasks.delete(task.id);
        this.metrics.failedTasks++;
        this.metricsDirty = true; // Mark metrics as dirty

        const error = new TaskTimeoutError(task.id, this.config.timeout!);
        this.emit('taskTimeout', task.id);
        this.emit('taskFailed', task.id, error);
        this.process();
        this.checkDrain();
      }, this.config.timeout);
    }

    task.startedAt = startTime;
    this.activeTasks.set(task.id, { task, controller, startTime });

    this.emit('taskStarted', task.id);
    this.updateMetrics();

    try {
      await this.handler(task.data, task.id, controller.signal);

      // Task completed successfully
      const duration = Date.now() - startTime;
      if (timeoutId) clearTimeout(timeoutId);

      task.completedAt = Date.now();
      this.activeTasks.delete(task.id);

      // Update metrics
      this.metrics.completedTasks++;
      // Use circular buffer pattern for efficient duration tracking (O(1) instead of O(n) shift)
      if (this.taskDurations.length < this.MAX_DURATION_SAMPLES) {
        this.taskDurations.push(duration);
      } else {
        // Circular buffer: overwrite oldest entry
        this.taskDurations[this.durationWriteIndex] = duration;
        this.durationWriteIndex = (this.durationWriteIndex + 1) % this.MAX_DURATION_SAMPLES;
      }
      this.metricsDirty = true; // Mark metrics as dirty

      this.emit('taskCompleted', task.id, duration);
      this.process();

      // Check for drain after processing
      this.checkDrain();
    } catch (error) {
      if (timeoutId) clearTimeout(timeoutId);

      // Check if cancelled
      if (controller.signal.aborted || task.cancelled) {
        this.activeTasks.delete(task.id);
        this.metricsDirty = true; // Mark metrics as dirty
        this.process();
        this.checkDrain();
        return;
      }

      const err = error instanceof Error ? error : new Error(String(error));

      // Retry logic
      if (task.retries < this.config.maxRetries && !this.isShuttingDown) {
        // Remove from active tasks since this execution attempt is done
        this.activeTasks.delete(task.id);
        
        task.retries++;
        this.metrics.retriedTasks++;
        this.metricsDirty = true; // Mark metrics as dirty

        // Exponential backoff with jitter
        const baseDelay = this.config.retryDelay * Math.pow(2, task.retries - 1);
        const jitter = baseDelay * this.config.retryJitter * (Math.random() * 2 - 1);
        const delay = Math.max(0, baseDelay + jitter);

        this.emit('taskRetried', task.id, err, task.retries);

        // Re-queue with delay
        setTimeout(() => {
          if (!task.cancelled && !this.isShuttingDown) {
            this.queue.push(task);
            this.process();
            this.checkDrain();
          } else {
            // Task was cancelled or queue is shutting down, check drain
            this.checkDrain();
          }
        }, delay);
        
        // Check drain immediately since task is no longer active
        this.checkDrain();
      } else {
        // Max retries reached or shutting down
        this.activeTasks.delete(task.id);
        this.metrics.failedTasks++;
        this.metricsDirty = true; // Mark metrics as dirty

        this.emit('taskFailed', task.id, err);
        this.process();
        this.checkDrain();
      }
    }
  }

  /**
   * Clear all queued tasks (does not affect active tasks)
   */
  public clear(): void {
    this.queue = [];
    this.metricsDirty = true; // Mark metrics as dirty
  }

  /**
   * Get metrics (with lazy evaluation)
   */
  public getMetrics(): QueueMetrics {
    this.ensureMetricsUpdated();
    return { ...this.metrics };
  }
}
