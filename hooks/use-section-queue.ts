import { useRef, useEffect, useCallback } from 'react';
import { InMemoryQueue } from '../lib/queue/QueueService';

export interface SectionGenerationTask {
  moduleIndex: number;
  sectionIndex: number;
  sectionKey: string;
}

export interface UseSectionQueueOptions {
  onContentGenerated: (mIdx: number, sIdx: number, content: any) => Promise<void>;
  onVisualGenerated: (mIdx: number, sIdx: number, imageUrl: string) => void;
  onError: (mIdx: number, sIdx: number, error: Error) => void;
  onGenerationStart?: (mIdx: number, sIdx: number) => void;
  onGenerationComplete?: (mIdx: number, sIdx: number) => void;
}

/**
 * Hook to manage section generation tasks using a queue system
 * Prevents race conditions by ensuring only one section generates at a time
 */
export function useSectionQueue(options: UseSectionQueueOptions) {
  const { 
    onContentGenerated, 
    onVisualGenerated, 
    onError, 
    onGenerationStart,
    onGenerationComplete 
  } = options;

  // Content generation queue - one at a time to prevent race conditions
  const contentQueueRef = useRef<InMemoryQueue<SectionGenerationTask> | null>(null);
  
  // Visual generation queue - can run concurrently (2 at a time)
  const visualQueueRef = useRef<InMemoryQueue<{ mIdx: number; sIdx: number; prompt: string; styleModifier: string }> | null>(null);

  // Track which sections are currently being processed
  const activeGenerationsRef = useRef<Set<string>>(new Set());
  
  // Track completed sections to prevent duplicates
  const completedSectionsRef = useRef<Set<string>>(new Set());

  // Initialize queues
  useEffect(() => {
    // Content generation queue - sequential processing (concurrency: 1)
    if (!contentQueueRef.current) {
      const contentHandler = async (task: SectionGenerationTask, taskId: string) => {
        const { moduleIndex: mIdx, sectionIndex: sIdx, sectionKey } = task;
        
        try {
          activeGenerationsRef.current.add(sectionKey);
          onGenerationStart?.(mIdx, sIdx);
          
          // This will be provided by the component
          // For now, we just mark that generation is happening
        } catch (error) {
          activeGenerationsRef.current.delete(sectionKey);
          throw error;
        }
      };

      contentQueueRef.current = new InMemoryQueue<SectionGenerationTask>(contentHandler, {
        concurrency: 1, // Only one section at a time
        maxRetries: 2,
        retryDelay: 1000,
        maxQueueSize: 100
      });

      // Set up event listeners
      contentQueueRef.current.on('taskCompleted', (taskId) => {
        console.log(`[useSectionQueue] Content generation task completed: ${taskId}`);
      });

      contentQueueRef.current.on('taskFailed', (taskId, error) => {
        console.error(`[useSectionQueue] Content generation task failed: ${taskId}`, error);
      });
    }

    // Visual generation queue - can process 2 at a time
    if (!visualQueueRef.current) {
      const visualHandler = async (task: { mIdx: number; sIdx: number; prompt: string; styleModifier: string }, taskId: string) => {
        // This will be provided by the component's visual generation function
        // The actual implementation will be passed via setVisualHandler
      };

      visualQueueRef.current = new InMemoryQueue<{ mIdx: number; sIdx: number; prompt: string; styleModifier: string }>(visualHandler, {
        concurrency: 2, // Can generate 2 visuals concurrently
        maxRetries: 2,
        retryDelay: 2000,
        maxQueueSize: 50
      });
    }

    // Cleanup on unmount
    return () => {
      contentQueueRef.current?.shutdown();
      visualQueueRef.current?.shutdown();
    };
  }, [onGenerationStart]);

  /**
   * Queue a section for content generation
   * Returns false if already queued or processing
   */
  const queueSectionGeneration = useCallback((mIdx: number, sIdx: number): boolean => {
    const sectionKey = `${mIdx}-${sIdx}`;
    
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

    // Check if already in queue
    if (contentQueueRef.current?.hasTask(task => 
      task.moduleIndex === mIdx && task.sectionIndex === sIdx
    )) {
      console.log(`[useSectionQueue] Section ${sectionKey} already queued, skipping`);
      return false;
    }

    try {
      contentQueueRef.current?.add({
        moduleIndex: mIdx,
        sectionIndex: sIdx,
        sectionKey
      });
      console.log(`[useSectionQueue] Queued section generation: ${sectionKey}`);
      return true;
    } catch (error) {
      console.error(`[useSectionQueue] Failed to queue section ${sectionKey}:`, error);
      return false;
    }
  }, []);

  /**
   * Set the actual content generation handler
   */
  const setContentHandler = useCallback((handler: (task: SectionGenerationTask) => Promise<any>) => {
    if (!contentQueueRef.current) return;

    // Create a new queue with the actual handler
    const newHandler = async (task: SectionGenerationTask, taskId: string) => {
      const { moduleIndex: mIdx, sectionIndex: sIdx, sectionKey } = task;
      
      try {
        activeGenerationsRef.current.add(sectionKey);
        onGenerationStart?.(mIdx, sIdx);
        
        const result = await handler(task);
        
        await onContentGenerated(mIdx, sIdx, result);
        
        // Mark as completed
        completedSectionsRef.current.add(sectionKey);
        activeGenerationsRef.current.delete(sectionKey);
        onGenerationComplete?.(mIdx, sIdx);
        
      } catch (error) {
        activeGenerationsRef.current.delete(sectionKey);
        const err = error instanceof Error ? error : new Error(String(error));
        onError(mIdx, sIdx, err);
        throw error;
      }
    };

    const oldQueue = contentQueueRef.current;
    contentQueueRef.current = new InMemoryQueue<SectionGenerationTask>(newHandler, {
      concurrency: 1,
      maxRetries: 2,
      retryDelay: 1000,
      maxQueueSize: 100
    });

    // Preserve event listeners
    contentQueueRef.current.on('taskCompleted', (taskId) => {
      console.log(`[useSectionQueue] Content generation task completed: ${taskId}`);
    });
    contentQueueRef.current.on('taskFailed', (taskId, error) => {
      console.error(`[useSectionQueue] Content generation task failed: ${taskId}`, error);
    });

    oldQueue.shutdown();
  }, [onContentGenerated, onError, onGenerationStart, onGenerationComplete]);

  /**
   * Queue a visual generation
   */
  const queueVisualGeneration = useCallback((mIdx: number, sIdx: number, prompt: string, styleModifier: string): boolean => {
    try {
      visualQueueRef.current?.add({ mIdx, sIdx, prompt, styleModifier });
      console.log(`[useSectionQueue] Queued visual generation: ${mIdx}-${sIdx}`);
      return true;
    } catch (error) {
      console.error(`[useSectionQueue] Failed to queue visual ${mIdx}-${sIdx}:`, error);
      return false;
    }
  }, []);

  /**
   * Set the visual generation handler
   */
  const setVisualHandler = useCallback((handler: (mIdx: number, sIdx: number, prompt: string, styleModifier: string) => Promise<string>) => {
    if (!visualQueueRef.current) return;

    const newHandler = async (task: { mIdx: number; sIdx: number; prompt: string; styleModifier: string }, taskId: string) => {
      try {
        const imageUrl = await handler(task.mIdx, task.sIdx, task.prompt, task.styleModifier);
        onVisualGenerated(task.mIdx, task.sIdx, imageUrl);
      } catch (error) {
        console.error(`[useSectionQueue] Visual generation failed for ${task.mIdx}-${task.sIdx}:`, error);
        // Visual failures are non-blocking, so we don't throw
      }
    };

    const oldQueue = visualQueueRef.current;
    visualQueueRef.current = new InMemoryQueue<{ mIdx: number; sIdx: number; prompt: string; styleModifier: string }>(newHandler, {
      concurrency: 2,
      maxRetries: 2,
      retryDelay: 2000,
      maxQueueSize: 50
    });

    oldQueue.shutdown();
  }, [onVisualGenerated]);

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
   * Get queue status
   */
  const getQueueStatus = useCallback(() => {
    return {
      content: contentQueueRef.current?.getStatus() ?? { queued: 0, active: 0, isShuttingDown: false },
      visual: visualQueueRef.current?.getStatus() ?? { queued: 0, active: 0, isShuttingDown: false }
    };
  }, []);

  return {
    queueSectionGeneration,
    queueVisualGeneration,
    setContentHandler,
    setVisualHandler,
    markSectionCompleted,
    isProcessing,
    isCompleted,
    getQueueStatus
  };
}

