/**
 * Type-Safe EventEmitter Implementation
 * Browser-compatible with full TypeScript support
 */

type Listener<T extends any[] = any[]> = (...args: T) => void | Promise<void>;

interface EventMap {
  [event: string]: any[];
}

export class TypedEventEmitter<T extends EventMap = {}> {
  private eventListeners = new Map<keyof T, Set<Listener>>();
  private maxListeners = 10;

  /**
   * Set the maximum number of listeners for a single event
   */
  setMaxListeners(n: number): this {
    this.maxListeners = n;
    return this;
  }

  /**
   * Add an event listener
   */
  on<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    if (!this.eventListeners.has(event)) {
      this.eventListeners.set(event, new Set());
    }

    const listeners = this.eventListeners.get(event)!;
    
    if (listeners.size >= this.maxListeners) {
      console.warn(
        `MaxListenersExceededWarning: Possible EventEmitter memory leak detected. ` +
        `${String(event)} has ${listeners.size} listeners. Use setMaxListeners() to increase limit.`
      );
    }

    listeners.add(listener);
    return this;
  }

  /**
   * Add a one-time event listener
   */
  once<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    const wrapped = ((...args: T[K]) => {
      this.off(event, wrapped);
      return listener(...args);
    }) as Listener<T[K]>;
    
    return this.on(event, wrapped);
  }

  /**
   * Remove an event listener
   */
  off<K extends keyof T>(event: K, listener: Listener<T[K]>): this {
    const listeners = this.eventListeners.get(event);
    if (listeners) {
      listeners.delete(listener);
      if (listeners.size === 0) {
        this.eventListeners.delete(event);
      }
    }
    return this;
  }

  /**
   * Remove all listeners for an event, or all events
   */
  removeAllListeners<K extends keyof T>(event?: K): this {
    if (event !== undefined) {
      this.eventListeners.delete(event);
    } else {
      this.eventListeners.clear();
    }
    return this;
  }

  /**
   * Emit an event
   */
  emit<K extends keyof T>(event: K, ...args: T[K]): boolean {
    const listeners = this.eventListeners.get(event);
    
    if (!listeners || listeners.size === 0) {
      return false;
    }

    // Create a copy to avoid issues if listeners modify the set during iteration
    const listenersCopy = Array.from(listeners);
    
    for (const listener of listenersCopy) {
      try {
        const result = listener(...args);
        
        // Handle async listeners
        if (result instanceof Promise) {
          result.catch((error) => {
            console.error(`Unhandled error in async listener for event "${String(event)}":`, error);
          });
        }
      } catch (error) {
        console.error(`Error in event listener for "${String(event)}":`, error);
        // Emit error event if available (if error event is defined in type)
        if (event !== 'error' && this.eventListeners.has('error' as any)) {
          const errorListeners = this.eventListeners.get('error' as any);
          if (errorListeners) {
            for (const listener of errorListeners) {
              try {
                listener(error);
              } catch {
                // Ignore errors when emitting error events
              }
            }
          }
        }
      }
    }

    return true;
  }

  /**
   * Get the number of listeners for an event
   */
  listenerCount<K extends keyof T>(event: K): number {
    return this.eventListeners.get(event)?.size ?? 0;
  }

  /**
   * Get array of listeners for an event
   */
  listeners<K extends keyof T>(event: K): Listener<T[K]>[] {
    const eventListenersSet = this.eventListeners.get(event);
    return eventListenersSet ? Array.from(eventListenersSet) : [];
  }
}

