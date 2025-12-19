/**
 * Error Handler with Circuit Breaker Pattern
 * 
 * Implements production-grade error handling with:
 * - Circuit breaker for repeated failures
 * - Exponential backoff
 * - Error classification and recovery strategies
 * - Comprehensive logging
 */

export enum ErrorSeverity {
  LOW = 'low',
  MEDIUM = 'medium',
  HIGH = 'high',
  CRITICAL = 'critical',
}

export enum ErrorCategory {
  NETWORK = 'network',
  VALIDATION = 'validation',
  TIMEOUT = 'timeout',
  RATE_LIMIT = 'rate_limit',
  AUTHENTICATION = 'authentication',
  UNKNOWN = 'unknown',
}

export interface ClassifiedError {
  error: Error;
  severity: ErrorSeverity;
  category: ErrorCategory;
  isRetryable: boolean;
  retryDelay?: number;
  userMessage: string;
}

/**
 * Circuit Breaker State
 */
enum CircuitState {
  CLOSED = 'closed',      // Normal operation
  OPEN = 'open',          // Failing, reject requests
  HALF_OPEN = 'half_open', // Testing if service recovered
}

interface CircuitBreakerConfig {
  failureThreshold: number;      // Failures before opening
  successThreshold: number;      // Successes before closing
  timeout: number;                // Time before attempting half-open
  resetTimeout: number;            // Time before resetting failure count
}

class CircuitBreaker {
  private state: CircuitState = CircuitState.CLOSED;
  private failureCount = 0;
  private successCount = 0;
  private lastFailureTime = 0;
  private config: CircuitBreakerConfig;

  constructor(config: Partial<CircuitBreakerConfig> = {}) {
    this.config = {
      failureThreshold: config.failureThreshold ?? 5,
      successThreshold: config.successThreshold ?? 2,
      timeout: config.timeout ?? 60000, // 1 minute
      resetTimeout: config.resetTimeout ?? 300000, // 5 minutes
    };
  }

  /**
   * Record a successful operation
   */
  recordSuccess(): void {
    if (this.state === CircuitState.HALF_OPEN) {
      this.successCount++;
      if (this.successCount >= this.config.successThreshold) {
        this.state = CircuitState.CLOSED;
        this.failureCount = 0;
        this.successCount = 0;
        console.log('[CircuitBreaker] Circuit closed - service recovered');
      }
    } else if (this.state === CircuitState.CLOSED) {
      // Reset failure count on success
      const timeSinceLastFailure = Date.now() - this.lastFailureTime;
      if (timeSinceLastFailure > this.config.resetTimeout) {
        this.failureCount = 0;
      }
    }
  }

  /**
   * Record a failed operation
   */
  recordFailure(): void {
    this.failureCount++;
    this.lastFailureTime = Date.now();

    if (this.state === CircuitState.CLOSED && this.failureCount >= this.config.failureThreshold) {
      this.state = CircuitState.OPEN;
      console.warn(`[CircuitBreaker] Circuit opened after ${this.failureCount} failures`);
    } else if (this.state === CircuitState.HALF_OPEN) {
      this.state = CircuitState.OPEN;
      this.successCount = 0;
    }
  }

  /**
   * Check if operation should be allowed
   */
  canExecute(): boolean {
    if (this.state === CircuitState.CLOSED) {
      return true;
    }

    if (this.state === CircuitState.OPEN) {
      const timeSinceLastFailure = Date.now() - this.lastFailureTime;
      if (timeSinceLastFailure >= this.config.timeout) {
        this.state = CircuitState.HALF_OPEN;
        this.successCount = 0;
        console.log('[CircuitBreaker] Circuit half-open - testing recovery');
        return true;
      }
      return false;
    }

    // HALF_OPEN state
    return true;
  }

  /**
   * Get current state
   */
  getState(): CircuitState {
    return this.state;
  }

  /**
   * Get failure count
   */
  getFailureCount(): number {
    return this.failureCount;
  }

  /**
   * Reset circuit breaker
   */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.failureCount = 0;
    this.successCount = 0;
    this.lastFailureTime = 0;
  }
}

/**
 * Global circuit breaker instances per operation type
 */
const circuitBreakers = new Map<string, CircuitBreaker>();

function getCircuitBreaker(operation: string): CircuitBreaker {
  if (!circuitBreakers.has(operation)) {
    circuitBreakers.set(operation, new CircuitBreaker());
  }
  return circuitBreakers.get(operation)!;
}

/**
 * Classify error and determine recovery strategy
 */
export function classifyError(error: unknown): ClassifiedError {
  const err = error instanceof Error ? error : new Error(String(error));
  const message = err.message.toLowerCase();

  // Network errors
  if (message.includes('network') || message.includes('fetch') || message.includes('connection')) {
    return {
      error: err,
      severity: ErrorSeverity.HIGH,
      category: ErrorCategory.NETWORK,
      isRetryable: true,
      retryDelay: 2000,
      userMessage: 'Network error. Please check your connection and try again.',
    };
  }

  // Timeout errors
  if (message.includes('timeout') || message.includes('timed out')) {
    return {
      error: err,
      severity: ErrorSeverity.MEDIUM,
      category: ErrorCategory.TIMEOUT,
      isRetryable: true,
      retryDelay: 3000,
      userMessage: 'Request timed out. The operation is taking longer than expected.',
    };
  }

  // Rate limit errors
  if (message.includes('rate limit') || message.includes('429') || message.includes('quota')) {
    return {
      error: err,
      severity: ErrorSeverity.MEDIUM,
      category: ErrorCategory.RATE_LIMIT,
      isRetryable: true,
      retryDelay: 10000, // Longer delay for rate limits
      userMessage: 'Rate limit exceeded. Please wait a moment and try again.',
    };
  }

  // Validation errors
  if (message.includes('validation') || message.includes('invalid') || message.includes('required')) {
    return {
      error: err,
      severity: ErrorSeverity.LOW,
      category: ErrorCategory.VALIDATION,
      isRetryable: false,
      userMessage: 'Invalid input. Please check your data and try again.',
    };
  }

  // Authentication errors
  if (message.includes('auth') || message.includes('unauthorized') || message.includes('401') || message.includes('403')) {
    return {
      error: err,
      severity: ErrorSeverity.HIGH,
      category: ErrorCategory.AUTHENTICATION,
      isRetryable: false,
      userMessage: 'Authentication error. Please check your credentials.',
    };
  }

  // Default/unknown errors
  return {
    error: err,
    severity: ErrorSeverity.MEDIUM,
    category: ErrorCategory.UNKNOWN,
    isRetryable: true,
    retryDelay: 1000,
    userMessage: 'An unexpected error occurred. Please try again.',
  };
}

/**
 * Handle error with circuit breaker and logging
 */
export function handleErrorWithCircuitBreaker(
  operation: string,
  error: unknown,
  context?: Record<string, unknown>
): ClassifiedError {
  const classified = classifyError(error);
  const circuitBreaker = getCircuitBreaker(operation);

  // Log error with context
  const logData = {
    operation,
    error: classified.error.message,
    severity: classified.severity,
    category: classified.category,
    isRetryable: classified.isRetryable,
    circuitState: circuitBreaker.getState(),
    ...context,
  };

  if (classified.severity === ErrorSeverity.CRITICAL || classified.severity === ErrorSeverity.HIGH) {
    console.error(`[ErrorHandler] ${operation} failed:`, logData);
  } else {
    console.warn(`[ErrorHandler] ${operation} failed:`, logData);
  }

  // Record failure in circuit breaker
  circuitBreaker.recordFailure();

  return classified;
}

/**
 * Check if operation can proceed with circuit breaker
 */
export function canProceedWithOperation(operation: string): boolean {
  const circuitBreaker = getCircuitBreaker(operation);
  return circuitBreaker.canExecute();
}

/**
 * Record successful operation
 */
export function recordOperationSuccess(operation: string): void {
  const circuitBreaker = getCircuitBreaker(operation);
  circuitBreaker.recordSuccess();
}

/**
 * Reset circuit breaker for an operation
 */
export function resetCircuitBreaker(operation: string): void {
  const circuitBreaker = getCircuitBreaker(operation);
  circuitBreaker.reset();
}

/**
 * Get circuit breaker state for monitoring
 */
export function getCircuitBreakerState(operation: string): {
  state: string;
  failureCount: number;
} {
  const circuitBreaker = getCircuitBreaker(operation);
  return {
    state: circuitBreaker.getState(),
    failureCount: circuitBreaker.getFailureCount(),
  };
}

