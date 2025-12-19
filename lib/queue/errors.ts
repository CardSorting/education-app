/**
 * Queue Error Types - Comprehensive error handling
 */

export class QueueError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'QueueError';
    // Maintains proper stack trace for where our error was thrown (only available on V8)
    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, QueueError);
    }
  }
}

export class QueueShutdownError extends QueueError {
  constructor(message = 'Queue is shutting down, cannot add new tasks') {
    super(message, 'QUEUE_SHUTDOWN');
    this.name = 'QueueShutdownError';
  }
}

export class QueueFullError extends QueueError {
  constructor(maxSize: number) {
    super(`Queue limit reached (${maxSize})`, 'QUEUE_FULL');
    this.name = 'QueueFullError';
  }
}

export class TaskTimeoutError extends QueueError {
  constructor(taskId: string, timeout: number) {
    super(`Task ${taskId} timed out after ${timeout}ms`, 'TASK_TIMEOUT');
    this.name = 'TaskTimeoutError';
  }
}

export class TaskCancelledError extends QueueError {
  constructor(taskId: string) {
    super(`Task ${taskId} was cancelled`, 'TASK_CANCELLED');
    this.name = 'TaskCancelledError';
  }
}

export class TaskHandlerError extends QueueError {
  constructor(taskId: string, cause: Error) {
    super(`Task handler failed for ${taskId}: ${cause.message}`, 'TASK_HANDLER_ERROR', cause);
    this.name = 'TaskHandlerError';
  }
}

