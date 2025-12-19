import { v4 as uuidv4 } from 'uuid';

// Simple browser-compatible EventEmitter
class EventEmitter {
  private listeners: Map<string, Set<Function>> = new Map();

  on(event: string, listener: Function): this {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event)!.add(listener);
    return this;
  }

  off(event: string, listener: Function): this {
    this.listeners.get(event)?.delete(listener);
    return this;
  }

  emit(event: string, ...args: any[]): boolean {
    const listeners = this.listeners.get(event);
    if (listeners && listeners.size > 0) {
      listeners.forEach(listener => {
        try {
          listener(...args);
        } catch (error) {
          console.error(`Error in event listener for ${event}:`, error);
        }
      });
      return true;
    }
    return false;
  }

  removeAllListeners(event?: string): this {
    if (event) {
      this.listeners.delete(event);
    } else {
      this.listeners.clear();
    }
    return this;
  }
}

export interface QueueConfig {
    concurrency?: number;
    maxRetries?: number;
    retryDelay?: number; // ms
    maxQueueSize?: number; // Prevent OOM
}

export interface Task<T> {
    id: string;
    data: T;
    retries: number;
}

export type TaskHandler<T> = (data: T, taskId: string) => Promise<void>;

// Typed events for better DX
export declare interface InMemoryQueue<T> {
    on(event: 'taskAdded', listener: (id: string, data: T) => void): this;
    on(event: 'taskStarted', listener: (id: string) => void): this;
    on(event: 'taskCompleted', listener: (id: string) => void): this;
    on(event: 'taskFailed', listener: (id: string, error: Error) => void): this;
    on(event: 'taskRetried', listener: (id: string, error: Error, attempt: number) => void): this;
    on(event: 'drain', listener: () => void): this;
    on(event: 'error', listener: (error: Error) => void): this;
}

export class InMemoryQueue<T> extends EventEmitter {
    private queue: Task<T>[] = [];
    private activeCount = 0;
    private config: Required<QueueConfig>;
    private handler: TaskHandler<T>;
    private isShuttingDown = false;

    constructor(handler: TaskHandler<T>, config: QueueConfig = {}) {
        super();
        this.handler = handler;
        this.config = {
            concurrency: Math.max(1, config.concurrency || 1),
            maxRetries: config.maxRetries ?? 3,
            retryDelay: config.retryDelay || 1000,
            maxQueueSize: config.maxQueueSize || 2000,
        };
    }

    /**
     * Add a task to the queue safely.
     * Throws if shutting down or execution limit reached.
     */
    public add(data: T): string {
        if (this.isShuttingDown) {
            throw new Error('Queue is shutting down, cannot add new tasks');
        }
        if (this.queue.length >= this.config.maxQueueSize) {
            const error = new Error('Queue limit reached');
            this.emit('error', error);
            throw error;
        }

        const task: Task<T> = { id: uuidv4(), data, retries: 0 };
        this.queue.push(task);
        this.emit('taskAdded', task.id, data);
        this.process();
        return task.id;
    }

    /**
     * Check if a task with matching data already exists in queue or is active
     */
    public hasTask(matcher: (data: T) => boolean): boolean {
        // Check active tasks (we don't store active task data, so we can't check active)
        // But we can check queued tasks
        return this.queue.some(task => matcher(task.data));
    }

    /**
     * Remove a task from queue if it matches
     */
    public removeTask(matcher: (data: T) => boolean): boolean {
        const index = this.queue.findIndex(task => matcher(task.data));
        if (index >= 0) {
            this.queue.splice(index, 1);
            return true;
        }
        return false;
    }

    /**
     * Gracefully shutdown: stops accepting tasks, waits for active to finish?
     * Note: This implementation stops accepting and returns check status.
     * Caller should await until activeCount is 0 if they want full drain.
     */
    public shutdown() {
        this.isShuttingDown = true;
        // Clear waiting queue to prevent new work? 
        // User constraint: "Process restarts may lose queued tasks".
        // But for graceful shutdown, we typically want to finish what's running.
        // We will keep the queue intact but not accept new adds.
        // If the process dies, they die.
    }

    private process() {
        if (this.isShuttingDown && this.queue.length === 0) return;

        while (
            this.activeCount < this.config.concurrency &&
            this.queue.length > 0 &&
            !this.isShuttingDown // Optionally stop processing queued items on shutdown? 
            // Usually we want to drain. Let's process.
        ) {
            const task = this.queue.shift();
            if (task) {
                this.activeCount++;
                this.executeTask(task).catch(err => {
                    // Should be caught in executeTask, but just in case
                    console.error('Critical queue error', err);
                });
            }
        }
    }

    private async executeTask(task: Task<T>) {
        try {
            this.emit('taskStarted', task.id);
            await this.handler(task.data, task.id);
            this.emit('taskCompleted', task.id);
        } catch (error: any) {
            if (task.retries < this.config.maxRetries && !this.isShuttingDown) {
                task.retries++;
                const delay = this.config.retryDelay * Math.pow(2, task.retries - 1);

                this.emit('taskRetried', task.id, error, task.retries);

                // Don't block the loop, but re-queue later
                setTimeout(() => {
                    this.queue.push(task);
                    this.process();
                }, delay);
            } else {
                this.emit('taskFailed', task.id, error);
            }
        } finally {
            this.activeCount--;
            this.process();

            if (this.activeCount === 0 && this.queue.length === 0) {
                this.emit('drain');
            }
        }
    }

    public getStatus() {
        return {
            queued: this.queue.length,
            active: this.activeCount,
            isShuttingDown: this.isShuttingDown
        };
    }
}

