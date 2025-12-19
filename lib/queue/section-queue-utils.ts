/**
 * Section Queue Utilities
 * 
 * Production-grade utility functions for section queue management.
 * Implements world-class patterns for state management, error handling, and observability.
 */

import type { EducationArtifact, EducationSection, EducationModule } from '../../types';

/**
 * Section status for queue management
 */
export interface SectionStatus {
  hasContent: boolean;
  isProcessing: boolean;
  isCompleted: boolean;
  section: EducationSection | null;
}

/**
 * Next section candidate for auto-queue
 */
export interface NextSectionCandidate {
  moduleIndex: number;
  sectionIndex: number;
  section: EducationSection;
}

/**
 * Find the next section that needs content generation
 * Implements efficient traversal with early termination
 * 
 * @param layout Current education layout
 * @param startModuleIndex Starting module index
 * @param startSectionIndex Starting section index
 * @param isProcessing Check function for processing status
 * @param isCompleted Check function for completed status
 * @returns Next section candidate or null if none found
 */
export function findNextSectionNeedingGeneration(
  layout: EducationArtifact | null,
  startModuleIndex: number,
  startSectionIndex: number,
  isProcessing: (mIdx: number, sIdx: number) => boolean,
  isCompleted: (mIdx: number, sIdx: number) => boolean
): NextSectionCandidate | null {
  if (!layout || !layout.modules || layout.modules.length === 0) {
    return null;
  }

  // Start from the next section after the completed one
  let currentMIdx = startModuleIndex;
  let currentSIdx = startSectionIndex + 1;

  // Handle module boundary
  if (currentSIdx >= layout.modules[currentMIdx]?.sections.length) {
    currentMIdx++;
    currentSIdx = 0;
  }

  // Traverse all modules and sections
  const totalModules = layout.modules.length;
  let iterations = 0;
  const maxIterations = totalModules * 50; // Safety limit to prevent infinite loops

  while (currentMIdx < totalModules && iterations < maxIterations) {
    iterations++;
    const module = layout.modules[currentMIdx];
    
    if (!module || !module.sections || currentSIdx >= module.sections.length) {
      // Move to next module
      currentMIdx++;
      currentSIdx = 0;
      continue;
    }

    const section = module.sections[currentSIdx];
    if (!section) {
      currentSIdx++;
      continue;
    }

    // Check section status
    const hasContent = section.content_blocks && section.content_blocks.length > 0;
    const processing = isProcessing(currentMIdx, currentSIdx);
    const completed = isCompleted(currentMIdx, currentSIdx);

    // Found a section that needs generation
    if (!hasContent && !processing && !completed) {
      return {
        moduleIndex: currentMIdx,
        sectionIndex: currentSIdx,
        section,
      };
    }

    // Move to next section
    currentSIdx++;
    if (currentSIdx >= module.sections.length) {
      currentMIdx++;
      currentSIdx = 0;
    }
  }

  return null;
}

/**
 * Get comprehensive status for a section
 */
export function getSectionStatus(
  section: EducationSection | null,
  isProcessing: (mIdx: number, sIdx: number) => boolean,
  isCompleted: (mIdx: number, sIdx: number) => boolean,
  mIdx: number,
  sIdx: number
): SectionStatus {
  return {
    hasContent: Boolean(section?.content_blocks && section.content_blocks.length > 0),
    isProcessing: isProcessing(mIdx, sIdx),
    isCompleted: isCompleted(mIdx, sIdx),
    section: section || null,
  };
}

/**
 * Immutably update a section in the layout
 * Uses structural sharing for optimal performance
 */
export function updateSectionInLayout(
  layout: EducationArtifact,
  moduleIndex: number,
  sectionIndex: number,
  updater: (section: EducationSection) => EducationSection
): EducationArtifact {
  if (!layout || !layout.modules) {
    return layout;
  }

  const modules = [...layout.modules];
  const module = modules[moduleIndex];
  
  if (!module || !module.sections) {
    return layout;
  }

  const sections = [...module.sections];
  const section = sections[sectionIndex];
  
  if (!section) {
    return layout;
  }

  sections[sectionIndex] = updater(section);
  modules[moduleIndex] = { ...module, sections };
  
  return {
    ...layout,
    modules,
  };
}

/**
 * Immutably update multiple sections in a batch
 * More efficient than multiple individual updates
 */
export function updateSectionsInLayout(
  layout: EducationArtifact,
  updates: Array<{
    moduleIndex: number;
    sectionIndex: number;
    updater: (section: EducationSection) => EducationSection;
  }>
): EducationArtifact {
  if (!layout || !layout.modules || updates.length === 0) {
    return layout;
  }

  // Group updates by module for efficiency
  const moduleUpdates = new Map<number, Map<number, (section: EducationSection) => EducationSection>>();
  
  for (const { moduleIndex, sectionIndex, updater } of updates) {
    if (!moduleUpdates.has(moduleIndex)) {
      moduleUpdates.set(moduleIndex, new Map());
    }
    moduleUpdates.get(moduleIndex)!.set(sectionIndex, updater);
  }

  const modules = [...layout.modules];
  
  for (const [mIdx, sectionUpdates] of moduleUpdates.entries()) {
    const module = modules[mIdx];
    if (!module || !module.sections) continue;

    const sections = [...module.sections];
    
    for (const [sIdx, updater] of sectionUpdates.entries()) {
      const section = sections[sIdx];
      if (section) {
        sections[sIdx] = updater(section);
      }
    }
    
    modules[mIdx] = { ...module, sections };
  }

  return {
    ...layout,
    modules,
  };
}

/**
 * Validate section data before queueing
 */
export function validateSectionForGeneration(
  layout: EducationArtifact | null,
  moduleIndex: number,
  sectionIndex: number
): { valid: boolean; error?: string } {
  if (!layout) {
    return { valid: false, error: 'Layout not available' };
  }

  if (!layout.modules || moduleIndex >= layout.modules.length) {
    return { valid: false, error: `Invalid module index: ${moduleIndex}` };
  }

  const module = layout.modules[moduleIndex];
  if (!module || !module.sections || sectionIndex >= module.sections.length) {
    return { valid: false, error: `Invalid section index: ${sectionIndex} in module ${moduleIndex}` };
  }

  const section = module.sections[sectionIndex];
  if (!section) {
    return { valid: false, error: `Section ${sectionIndex} not found in module ${moduleIndex}` };
  }

  return { valid: true };
}

/**
 * Calculate queue progress metrics
 */
export function calculateQueueProgress(
  layout: EducationArtifact | null,
  completedSections: Set<string>
): {
  total: number;
  completed: number;
  pending: number;
  percentage: number;
} {
  if (!layout || !layout.modules) {
    return { total: 0, completed: 0, pending: 0, percentage: 0 };
  }

  let total = 0;
  let completed = 0;

  for (let mIdx = 0; mIdx < layout.modules.length; mIdx++) {
    const module = layout.modules[mIdx];
    if (!module || !module.sections) continue;

    for (let sIdx = 0; sIdx < module.sections.length; sIdx++) {
      total++;
      const sectionKey = `${mIdx}-${sIdx}`;
      if (completedSections.has(sectionKey)) {
        completed++;
      }
    }
  }

  const pending = total - completed;
  const percentage = total > 0 ? Math.round((completed / total) * 100) : 0;

  return { total, completed, pending, percentage };
}

