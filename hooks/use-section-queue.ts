/**
 * useSectionQueue Hook
 * 
 * Production-grade hook for managing section generation tasks with queue system.
 * Prevents race conditions, handles errors gracefully, and provides comprehensive observability.
 */

import { useRef, useEffect, useCallback, useMemo } from 'react';
import { InMemoryQueue } from '../lib/queue/QueueService';
import type { QueueStatus } from '../lib/queue/types';

// Re-export types for public API
export type { SectionGenerationTask } from './use-section-queue.types';

import type { SectionGenerationTask } from './use-section-queue.types';

export interface SectionContentData {
  uniqueContentBlocks: any[];
  activities: any[];
  visual_prompt: string;
  figure_caption: string;
  visualPrompt: string;
  styleModifier: string;
}

export interface UseSectionQueueOptions {
  /** Called when content generation completes successfully */
  onContentGenerated: (mIdx: number, sIdx: number, content: SectionContentData) => Promise<void>;
  /** Called when visual generation completes successfully */
  onVisualGenerated: (mIdx: number, sIdx: number, imageUrl: string) => void;
  /** Called when generation fails */
  onError: (mIdx: number, sIdx: number, error: Error) => void;
  /** Called when generation starts (optional) */
  onGenerationStart?: (mIdx: number, sIdx: number) => void;
  /** Called when generation completes (optional) */
  onGenerationComplete?: (mIdx: number, sIdx: number) => void;
  /** Called when queue status changes (optional, for observability) */
  onStatusChange?: (status: QueueStatus) => void;
}

interface VisualGenerationTask {
  mIdx: number;
  sIdx: number;
  prompt: string;
  styleModifier: string;
}

/**
 * Hook to manage section generation tasks using a queue system
 * Prevents race conditions by ensuring only one section generates at a time
 * 
 * @param options Configuration and callbacks
 * @returns Queue management functions
 */
export function useSectionQueue(options: UseSectionQueueOptions) {
  const {
    onContentGenerated,
    onVisualGenerated,
    onError,
    onGenerationStart,
    onGenerationComplete,
    onStatusChange,
  } = options;

  // Content generation queue - one at a time to prevent race conditions
  const contentQueueRef = useRef<InMemoryQueue<SectionGenerationTask> | null>(null);
  
  // Visual generation queue - can run concurrently (2 at a time)
  const visualQueueRef = useRef<InMemoryQueue<VisualGenerationTask> | null>(null);

  // Track which sections are currently being processed (for fast lookups)
  const activeGenerationsRef = useRef<Set<string>>(new Set());
  
  // Track completed sections to prevent duplicates
  const completedSectionsRef = useRef<Set<string>>(new Set());

  // Store handlers to avoid recreating queues unnecessarily
  const contentHandlerRef = useRef<((task: SectionGenerationTask) => Promise<SectionContentData>) | null>(null);
  const visualHandlerRef = useRef<((mIdx: number, sIdx: number, prompt: string, styleModifier: string, signal?: AbortSignal) => Promise<string>) | null>(null);

  // Initialize queues with proper handlers
  useEffect(() => {
    // Content generation queue - sequential processing (concurrency: 1)
    const contentHandler = async (task: SectionGenerationTask, taskId: string, signal?: AbortSignal) => {
      const { moduleIndex: mIdx, sectionIndex: sIdx, sectionKey } = task;
      
      // Check if cancelled
      if (signal?.aborted) {
        throw new Error('Task cancelled');
      }

      try {
        activeGenerationsRef.current.add(sectionKey);
        onGenerationStart?.(mIdx, sIdx);

        // Call the actual content generation handler if set
        if (!contentHandlerRef.current) {
          throw new Error('Content handler not set');
        }

        const result = await contentHandlerRef.current(task);
        
        // Check cancellation again after async operation
        if (signal?.aborted) {
          throw new Error('Task cancelled');
        }

        await onContentGenerated(mIdx, sIdx, result);
        
        // Mark as completed
        completedSectionsRef.current.add(sectionKey);
        activeGenerationsRef.current.delete(sectionKey);
        onGenerationComplete?.(mIdx, sIdx);
        
      } catch (error) {
        activeGenerationsRef.current.delete(sectionKey);
        
        // Don't report cancellation as an error
        if (signal?.aborted || (error instanceof Error && error.message === 'Task cancelled')) {
          return; // Silently handle cancellation
        }

        const err = error instanceof Error ? error : new Error(String(error));
        onError(mIdx, sIdx, err);
        throw error;
      }
    };

    if (!contentQueueRef.current) {
      contentQueueRef.current = new InMemoryQueue<SectionGenerationTask>(contentHandler, {
        concurrency: 1, // Only one section at a time
        maxRetries: 2,
        retryDelay: 1000,
        maxQueueSize: 100,
        timeout: 120000, // 2 minutes timeout for content generation
        retryJitter: 0.1,
      });

      // Set up event listeners for observability
      contentQueueRef.current.on('taskCompleted', (taskId, duration) => {
        console.log(`[useSectionQueue] Content generation task completed: ${taskId} (${duration}ms)`);
        updateStatus();
      });

      contentQueueRef.current.on('taskFailed', (taskId, error) => {
        console.error(`[useSectionQueue] Content generation task failed: ${taskId}`, error);
        updateStatus();
      });

      contentQueueRef.current.on('taskRetried', (taskId, error, attempt) => {
        console.warn(`[useSectionQueue] Content generation task retried: ${taskId} (attempt ${attempt})`, error);
        updateStatus();
      });

      contentQueueRef.current.on('drain', () => {
        console.log('[useSectionQueue] Content queue drained - all tasks completed');
        updateStatusImmediate(); // Immediate update for drain events
      });
    }

    // Visual generation queue - can process 2 at a time
    const visualHandler = async (task: VisualGenerationTask, taskId: string, signal?: AbortSignal) => {
      const { mIdx, sIdx, prompt, styleModifier } = task;

      // Check if cancelled
      if (signal?.aborted) {
        return; // Silently handle cancellation for visuals
      }

      try {
        // Call the actual visual generation handler if set
        if (!visualHandlerRef.current) {
          console.warn(`[useSectionQueue] Visual handler not set for ${mIdx}-${sIdx}`);
          return;
        }

        const imageUrl = await visualHandlerRef.current(mIdx, sIdx, prompt, styleModifier, signal);
        
        // Check cancellation again
        if (signal?.aborted) {
          return;
        }

        onVisualGenerated(mIdx, sIdx, imageUrl);
      } catch (error) {
        // Visual failures are non-blocking, so we don't throw
        console.error(`[useSectionQueue] Visual generation failed for ${mIdx}-${sIdx}:`, error);
        
        // Still notify error handler for visibility
        const err = error instanceof Error ? error : new Error(String(error));
        onError(mIdx, sIdx, err);
      }
    };

    if (!visualQueueRef.current) {
      visualQueueRef.current = new InMemoryQueue<VisualGenerationTask>(visualHandler, {
        concurrency: 2, // Can generate 2 visuals concurrently
        maxRetries: 2,
        retryDelay: 2000,
        maxQueueSize: 50,
        timeout: 0, // No queue timeout - rely on fetch timeout in generateVisualAsset (IMAGE_GENERATION_TIMEOUT = 10min)
        // The fetch layer handles timeouts properly, and AbortSignal allows cancellation when needed.
        // Visual failures are non-blocking, so tasks can run as long as the fetch timeout allows.
        retryJitter: 0.1,
      });

      visualQueueRef.current.on('taskCompleted', (taskId, duration) => {
        console.log(`[useSectionQueue] Visual generation task completed: ${taskId} (${duration}ms)`);
        updateStatus();
      });

      visualQueueRef.current.on('taskFailed', (taskId, error) => {
        console.error(`[useSectionQueue] Visual generation task failed: ${taskId}`, error);
        updateStatus();
      });

      visualQueueRef.current.on('drain', () => {
        console.log('[useSectionQueue] Visual queue drained - all tasks completed');
        updateStatusImmediate(); // Immediate update for drain events
      });
    }

    // Status update helper with debouncing to reduce excessive re-renders
    let statusUpdateTimeout: ReturnType<typeof setTimeout> | null = null;
    const updateStatus = () => {
      if (!onStatusChange) return;
      
      // Debounce status updates to avoid excessive re-renders
      // Update immediately for drain events, debounce others
      if (statusUpdateTimeout) {
        clearTimeout(statusUpdateTimeout);
      }
      
      statusUpdateTimeout = setTimeout(() => {
        const contentStatus = contentQueueRef.current?.getStatus();
        const visualStatus = visualQueueRef.current?.getStatus();
        
        if (contentStatus && visualStatus) {
          // Combine metrics for comprehensive view
          onStatusChange({
            queued: contentStatus.queued + visualStatus.queued,
            active: contentStatus.active + visualStatus.active,
            isShuttingDown: contentStatus.isShuttingDown || visualStatus.isShuttingDown,
            metrics: {
              totalTasks: contentStatus.metrics.totalTasks + visualStatus.metrics.totalTasks,
              completedTasks: contentStatus.metrics.completedTasks + visualStatus.metrics.completedTasks,
              failedTasks: contentStatus.metrics.failedTasks + visualStatus.metrics.failedTasks,
              retriedTasks: contentStatus.metrics.retriedTasks + visualStatus.metrics.retriedTasks,
              averageTaskDuration: (contentStatus.metrics.averageTaskDuration + visualStatus.metrics.averageTaskDuration) / 2,
              currentThroughput: contentStatus.metrics.currentThroughput + visualStatus.metrics.currentThroughput,
            },
          });
        }
        statusUpdateTimeout = null;
      }, 100); // Debounce to 100ms
    };
    
    // Immediate status update for critical events (drain)
    const updateStatusImmediate = () => {
      if (statusUpdateTimeout) {
        clearTimeout(statusUpdateTimeout);
        statusUpdateTimeout = null;
      }
      
      const contentStatus = contentQueueRef.current?.getStatus();
      const visualStatus = visualQueueRef.current?.getStatus();
      
      if (contentStatus && visualStatus && onStatusChange) {
        onStatusChange({
          queued: contentStatus.queued + visualStatus.queued,
          active: contentStatus.active + visualStatus.active,
          isShuttingDown: contentStatus.isShuttingDown || visualStatus.isShuttingDown,
          metrics: {
            totalTasks: contentStatus.metrics.totalTasks + visualStatus.metrics.totalTasks,
            completedTasks: contentStatus.metrics.completedTasks + visualStatus.metrics.completedTasks,
            failedTasks: contentStatus.metrics.failedTasks + visualStatus.metrics.failedTasks,
            retriedTasks: contentStatus.metrics.retriedTasks + visualStatus.metrics.retriedTasks,
            averageTaskDuration: (contentStatus.metrics.averageTaskDuration + visualStatus.metrics.averageTaskDuration) / 2,
            currentThroughput: contentStatus.metrics.currentThroughput + visualStatus.metrics.currentThroughput,
          },
        });
      }
    };

    // Cleanup on unmount
    return () => {
      // Clear any pending status updates
      if (statusUpdateTimeout) {
        clearTimeout(statusUpdateTimeout);
        statusUpdateTimeout = null;
      }
      
      // Save references and clear refs immediately to prevent new code from using shutting-down queues
      const oldContentQueue = contentQueueRef.current;
      const oldVisualQueue = visualQueueRef.current;
      contentQueueRef.current = null;
      visualQueueRef.current = null;

      // Shutdown old queues
      const contentShutdown = oldContentQueue?.shutdown();
      const visualShutdown = oldVisualQueue?.shutdown();

      // Wait for graceful shutdown
      Promise.all([contentShutdown, visualShutdown]).catch((error) => {
        console.error('[useSectionQueue] Error during shutdown:', error);
      });
    };
  }, [onContentGenerated, onVisualGenerated, onError, onGenerationStart, onGenerationComplete, onStatusChange]);

  /**
   * Queue a section for content generation
   * Returns false if already queued or processing
   * Implements idempotency and comprehensive validation
   */
  const queueSectionGeneration = useCallback((mIdx: number, sIdx: number): boolean => {
    const sectionKey = `${mIdx}-${sIdx}`;
    
    // Comprehensive validation checks with early returns
    
    // Check if already completed
    if (completedSectionsRef.current.has(sectionKey)) {
      console.log(`[useSectionQueue] Section ${sectionKey} already completed, skipping`);
      return false;
    }

    // Check if already processing
    if (activeGenerationsRef.current.has(sectionKey)) {
      console.log(`[useSectionQueue] Section ${sectionKey} already processing, skipping`);
      return false;
    }

    // Check if already in queue (idempotency check)
    if (contentQueueRef.current?.hasTask(task => 
      task.moduleIndex === mIdx && task.sectionIndex === sIdx
    )) {
      console.log(`[useSectionQueue] Section ${sectionKey} already queued, skipping`);
      return false;
    }

    // Validate queue is initialized
    if (!contentQueueRef.current) {
      console.warn(`[useSectionQueue] Queue not initialized, cannot queue section ${sectionKey}`);
      return false;
    }

    // Validate indices are non-negative
    if (mIdx < 0 || sIdx < 0) {
      console.error(`[useSectionQueue] Invalid indices: ${sectionKey} (must be non-negative)`);
      return false;
    }

    try {
      const taskId = contentQueueRef.current.add({
        moduleIndex: mIdx,
        sectionIndex: sIdx,
        sectionKey
      });
      
      // Enhanced logging with task ID for observability
      console.log(`[useSectionQueue] Queued section generation: ${sectionKey} (task: ${taskId})`);
      
      // Update status if callback provided
      if (onStatusChange) {
        const status = contentQueueRef.current.getStatus();
        const visualStatus = visualQueueRef.current?.getStatus();
        if (status && visualStatus) {
          onStatusChange({
            queued: status.queued + visualStatus.queued,
            active: status.active + visualStatus.active,
            isShuttingDown: status.isShuttingDown || visualStatus.isShuttingDown,
            metrics: {
              totalTasks: status.metrics.totalTasks + visualStatus.metrics.totalTasks,
              completedTasks: status.metrics.completedTasks + visualStatus.metrics.completedTasks,
              failedTasks: status.metrics.failedTasks + visualStatus.metrics.failedTasks,
              retriedTasks: status.metrics.retriedTasks + visualStatus.metrics.retriedTasks,
              averageTaskDuration: (status.metrics.averageTaskDuration + visualStatus.metrics.averageTaskDuration) / 2,
              currentThroughput: status.metrics.currentThroughput + visualStatus.metrics.currentThroughput,
            },
          });
        }
      }
      
      return true;
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      console.error(`[useSectionQueue] Failed to queue section ${sectionKey}:`, errorMessage);
      
      // Emit error event if queue supports it
      if (contentQueueRef.current && 'emit' in contentQueueRef.current) {
        (contentQueueRef.current as any).emit('error', error);
      }
      
      return false;
    }
  }, [onStatusChange]);

  /**
   * Set the actual content generation handler
   * This should be called once when the component mounts with the actual generation logic
   */
  const setContentHandler = useCallback((handler: (task: SectionGenerationTask) => Promise<SectionContentData>) => {
    contentHandlerRef.current = handler;
    // Queue is already initialized with the wrapper handler
    // The wrapper will call this handler when tasks are processed
  }, []);

  /**
   * Queue a visual generation
   */
  const queueVisualGeneration = useCallback((mIdx: number, sIdx: number, prompt: string, styleModifier: string): boolean => {
    if (!visualQueueRef.current) {
      console.warn(`[useSectionQueue] Visual queue not initialized, cannot queue visual ${mIdx}-${sIdx}`);
      return false;
    }

    try {
      visualQueueRef.current.add({ mIdx, sIdx, prompt, styleModifier });
      console.log(`[useSectionQueue] Queued visual generation: ${mIdx}-${sIdx}`);
      return true;
    } catch (error) {
      console.error(`[useSectionQueue] Failed to queue visual ${mIdx}-${sIdx}:`, error);
      return false;
    }
  }, []);

  /**
   * Set the visual generation handler
   * This should be called once when the component mounts with the actual generation logic
   */
  const setVisualHandler = useCallback((handler: (mIdx: number, sIdx: number, prompt: string, styleModifier: string, signal?: AbortSignal) => Promise<string>) => {
    visualHandlerRef.current = handler;
    // Queue is already initialized with the wrapper handler
    // The wrapper will call this handler when tasks are processed
  }, []);

  /**
   * Cancel a section generation task
   */
  const cancelSectionGeneration = useCallback((mIdx: number, sIdx: number): boolean => {
    const sectionKey = `${mIdx}-${sIdx}`;
    
    // Try to find and cancel the task
    const cancelled = contentQueueRef.current?.hasTask(task => 
      task.moduleIndex === mIdx && task.sectionIndex === sIdx
    );

    if (cancelled && contentQueueRef.current) {
      // Find the task ID
      const status = contentQueueRef.current.getStatus();
      // Note: We'd need to expose a method to cancel by predicate or store task IDs
      // For now, we'll use removeTask
      contentQueueRef.current.removeTask(task => 
        task.moduleIndex === mIdx && task.sectionIndex === sIdx
      );
      activeGenerationsRef.current.delete(sectionKey);
      return true;
    }

    return false;
  }, []);

  /**
   * Mark a section as completed (when content already exists)
   */
  const markSectionCompleted = useCallback((mIdx: number, sIdx: number) => {
    const sectionKey = `${mIdx}-${sIdx}`;
    completedSectionsRef.current.add(sectionKey);
  }, []);

  /**
   * Check if a section is being processed
   */
  const isProcessing = useCallback((mIdx: number, sIdx: number): boolean => {
    const sectionKey = `${mIdx}-${sIdx}`;
    return activeGenerationsRef.current.has(sectionKey) || 
           (contentQueueRef.current?.hasTask(task => 
             task.moduleIndex === mIdx && task.sectionIndex === sIdx
           ) ?? false);
  }, []);

  /**
   * Check if a section is completed
   */
  const isCompleted = useCallback((mIdx: number, sIdx: number): boolean => {
    const sectionKey = `${mIdx}-${sIdx}`;
    return completedSectionsRef.current.has(sectionKey);
  }, []);

  /**
   * Get comprehensive queue status
   */
  const getQueueStatus = useCallback((): { content: QueueStatus; visual: QueueStatus } | null => {
    const contentStatus = contentQueueRef.current?.getStatus();
    const visualStatus = visualQueueRef.current?.getStatus();
    
    if (!contentStatus || !visualStatus) {
      return null;
    }

    return {
      content: contentStatus,
      visual: visualStatus,
    };
  }, []);

  /**
   * Reset completed sections (useful for regeneration)
   */
  const resetCompletedSection = useCallback((mIdx: number, sIdx: number) => {
    const sectionKey = `${mIdx}-${sIdx}`;
    completedSectionsRef.current.delete(sectionKey);
  }, []);

  /**
   * Clear all completed sections
   */
  const clearCompletedSections = useCallback(() => {
    completedSectionsRef.current.clear();
  }, []);

  /**
   * Reset the entire queue system - clears queues, completed sections, and active generations
   * Useful for resetting the app state
   */
  const resetQueue = useCallback(async () => {
    // Clear completed sections
    completedSectionsRef.current.clear();
    
    // Clear active generations
    activeGenerationsRef.current.clear();
    
    // Force shutdown queues to cancel any active tasks
    const contentQueue = contentQueueRef.current;
    const visualQueue = visualQueueRef.current;
    
    if (contentQueue) {
      contentQueue.forceShutdown();
    }
    
    if (visualQueue) {
      visualQueue.forceShutdown();
    }
    
    // Note: Queues will be recreated by useEffect when needed
  }, []);

  // Memoize return value to prevent unnecessary re-renders
  return useMemo(() => ({
    queueSectionGeneration,
    queueVisualGeneration,
    setContentHandler,
    setVisualHandler,
    cancelSectionGeneration,
    markSectionCompleted,
    resetCompletedSection,
    clearCompletedSections,
    resetQueue,
    isProcessing,
    isCompleted,
    getQueueStatus,
  }), [
    queueSectionGeneration,
    queueVisualGeneration,
    setContentHandler,
    setVisualHandler,
    cancelSectionGeneration,
    markSectionCompleted,
    resetCompletedSection,
    clearCompletedSections,
    resetQueue,
    isProcessing,
    isCompleted,
    getQueueStatus,
  ]);
}
