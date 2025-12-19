/**
 * Timeout Utilities
 * Handles operation timeouts and cancellation
 */

import { TimeoutError } from '../errors';

/**
 * Creates a promise that rejects after a timeout
 */
export const withTimeout = <T>(
  promise: Promise<T>,
  timeoutMs: number,
  errorMessage: string = 'Operation timed out'
): Promise<T> => {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => {
        reject(new TimeoutError(errorMessage, timeoutMs));
      }, timeoutMs);
    }),
  ]);
};

/**
 * Creates a cancellable promise
 */
export class CancellablePromise<T> {
  private cancelled = false;
  private cancelReason?: string;

  constructor(
    private promise: Promise<T>,
    private onCancel?: () => void
  ) {}

  cancel(reason?: string): void {
    if (!this.cancelled) {
      this.cancelled = true;
      this.cancelReason = reason;
      this.onCancel?.();
    }
  }

  getPromise(): Promise<T> {
    if (this.cancelled) {
      return Promise.reject(new Error(this.cancelReason || 'Operation was cancelled'));
    }
    return this.promise;
  }

  isCancelled(): boolean {
    return this.cancelled;
  }
}

