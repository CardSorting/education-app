
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { EducationState, EducationArtifact, EducationSection, EducationModule, EducationStyleId } from '../types';
import { generateStructuredLayout, generateVisualAsset } from '../services/gemini';
import { exportToPDFViaPrint } from '../lib/pdf-print-service';
import { calculateContentConstraints } from '../lib/print-utils';
import { useMedia } from '../hooks/use-media';
import { useSectionQueue, type SectionGenerationTask } from '../hooks/use-section-queue';
import { 
  findNextSectionNeedingGeneration,
  updateSectionInLayout,
  validateSectionForGeneration,
  calculateQueueProgress,
  type NextSectionCandidate,
} from '../lib/queue/section-queue-utils';
import {
  handleErrorWithCircuitBreaker,
  canProceedWithOperation,
  recordOperationSuccess,
  type ClassifiedError,
} from '../lib/queue/error-handler';
import { 
  EDUCATION_STYLES, 
  SINGLE_SECTION_SCHEMA, 
  SUBSECTION_ANALYSIS_SCHEMA,
  getSectionExpansionPrompt, 
  getSubsectionAnalysisPrompt,
  getEducationStyleById 
} from '../prompts/education';
import { Button } from './ui/Button';
import { LessonRenderer } from './education/LessonRenderer';
import { 
  FileText, Image as ImageIcon, LayoutTemplate, ArrowRight, ArrowLeft, 
  CheckCircle2, Sparkles, Download, X, Upload, Palette, Library, 
  Lock, RefreshCw, ChevronRight, GraduationCap, Layers, Plus, Trash2, GripVertical, Beaker,
  BookOpen, Info, FileJson, AlertCircle, RotateCcw
} from 'lucide-react';

// Calculate content constraints once at module level for UI display
const CONTENT_CONSTRAINTS = calculateContentConstraints();

const STEPS = [
  { id: 1, title: 'Curriculum', icon: FileText, desc: 'Scope' },
  { id: 2, title: 'Pedagogy', icon: Palette, desc: 'Method' },
  { id: 3, title: 'Materials', icon: ImageIcon, desc: 'Assets' },
  { id: 4, title: 'Publisher', icon: LayoutTemplate, desc: 'Build' },
];

export const EducationGenerator: React.FC = () => {
  const [step, setStep] = useState(1);
  const [state, setState] = useState<EducationState>({
    transcript: '',
    images: [],
    selectedStyleId: 'textbook',
    isGeneratingPlan: false,
    layout: null,
    error: null,
  });
  
  // Step 1 Form State
  interface ChapterSubsection {
    title: string;
    content: string;
  }
  
  interface ChapterData {
    title: string;
    subsections: ChapterSubsection[];
  }

  const [formData, setFormData] = useState({
    title: '',
    subject: 'History',
    audience: 'University Undergrad',
    difficulty: 'Intermediate',
    chapters: [
      { title: 'Table of Contents', subsections: [{ title: 'Content', content: '' }] },
      { title: 'Foundations & Theory', subsections: [{ title: 'Content', content: '' }] },
      { title: 'Practical Applications', subsections: [{ title: 'Content', content: '' }] },
      { title: 'Glossary', subsections: [{ title: 'Content', content: '' }] },
      { title: 'Index', subsections: [{ title: 'Content', content: '' }] }
    ] as ChapterData[]
  });

  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{
    message: string;
    percentage: number;
    current: number;
    total: number;
    stage?: string;
  } | null>(null);
  const [exportStats, setExportStats] = useState<{
    startTime: number;
    endTime?: number;
    sectionsRendered: number;
    errors: number;
  } | null>(null);
  
  // JSON Import Modal State
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  
  // Interactive Generation State
  const [activeModuleIndex, setActiveModuleIndex] = useState(0);
  const [activeSectionIndex, setActiveSectionIndex] = useState(0);
  const [isGeneratingSection, setIsGeneratingSection] = useState(false);
  
  // Refs to track current state values without causing dependency issues
  const stateRef = useRef(state);
  
  // Keep stateRef in sync with state
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const { media, fileInputRef, handleFileChange, removeMedia, triggerUpload, clearMedia } = useMedia(true);

  useEffect(() => {
    setState(prev => ({ ...prev, images: media }));
  }, [media]);

  // Track completed sections for progress calculation
  const completedSectionsRef = useRef<Set<string>>(new Set());

  // Queue system for section generation - prevents race conditions
  // Uses world-class patterns: error handling, circuit breakers, immutable updates
  const sectionQueue = useSectionQueue({
    onContentGenerated: async (mIdx, sIdx, contentData) => {
      try {
        // Record success for circuit breaker
        recordOperationSuccess('content-generation');
        
        const { uniqueContentBlocks, activities, visual_prompt, figure_caption, visualPrompt, styleModifier } = contentData;
        
        // Use immutable update utility for better performance
        setState(prev => {
          if (!prev.layout) return prev;
          
          return {
            ...prev,
            layout: updateSectionInLayout(prev.layout, mIdx, sIdx, (section) => ({
              ...section,
              content_blocks: uniqueContentBlocks,
              activities: [...(activities || [])],
              layout_description: visual_prompt,
              figure_caption: figure_caption,
              generatedImageUrl: undefined,
              isGeneratingImage: true,
            })),
          };
        });

        // Queue visual generation separately (non-blocking)
        if (visualPrompt && styleModifier) {
          sectionQueue.queueVisualGeneration(mIdx, sIdx, visualPrompt, styleModifier);
        }
      } catch (error) {
        // Handle errors with circuit breaker
        const classified = handleErrorWithCircuitBreaker('content-generation', error, {
          moduleIndex: mIdx,
          sectionIndex: sIdx,
        });
        
        setState(prev => ({
          ...prev,
          error: classified.userMessage,
        }));
      }
    },
    onVisualGenerated: (mIdx, sIdx, imageUrl) => {
      try {
        // Record success for circuit breaker
        recordOperationSuccess('visual-generation');
        
        // Use immutable update utility
        setState(prev => {
          if (!prev.layout) return prev;
          
          return {
            ...prev,
            layout: updateSectionInLayout(prev.layout, mIdx, sIdx, (section) => ({
              ...section,
              generatedImageUrl: imageUrl,
              isGeneratingImage: false,
            })),
          };
        });
      } catch (error) {
        const classified = handleErrorWithCircuitBreaker('visual-generation', error, {
          moduleIndex: mIdx,
          sectionIndex: sIdx,
        });
        
        console.error(`[SectionQueue] Error updating visual for ${mIdx}-${sIdx}:`, classified.error);
      }
    },
    onError: (mIdx, sIdx, error) => {
      // Classify and handle error with circuit breaker
      const classified = handleErrorWithCircuitBreaker('section-generation', error, {
        moduleIndex: mIdx,
        sectionIndex: sIdx,
      });
      
      setState(prev => {
        const updatedState = {
          ...prev,
          error: classified.userMessage,
        };
        
        // Reset generating state on error using immutable update
        if (prev.layout) {
          updatedState.layout = updateSectionInLayout(prev.layout, mIdx, sIdx, (section) => ({
            ...section,
            isGeneratingImage: false,
          }));
        }
        
        return updatedState;
      });
    },
    onGenerationStart: (mIdx, sIdx) => {
      setIsGeneratingSection(true);
      console.log(`[SectionQueue] Starting generation for section ${mIdx}-${sIdx}`);
    },
    onGenerationComplete: (mIdx, sIdx) => {
      setIsGeneratingSection(false);
      
      // Mark section as completed
      const sectionKey = `${mIdx}-${sIdx}`;
      completedSectionsRef.current.add(sectionKey);
      
      // Automatically queue the next unprocessed section using optimized utility
      const currentLayout = stateRef.current.layout;
      if (!currentLayout) {
        console.warn('[onGenerationComplete] No layout available for auto-queue');
        return;
      }
      
      // Use optimized utility function to find next section
      const nextCandidate = findNextSectionNeedingGeneration(
        currentLayout,
        mIdx,
        sIdx,
        (nextMIdx, nextSIdx) => sectionQueue.isProcessing(nextMIdx, nextSIdx),
        (nextMIdx, nextSIdx) => sectionQueue.isCompleted(nextMIdx, nextSIdx)
      );
      
      if (nextCandidate) {
        // Validate before queueing
        const validation = validateSectionForGeneration(
          currentLayout,
          nextCandidate.moduleIndex,
          nextCandidate.sectionIndex
        );
        
        if (validation.valid) {
          console.log(
            `[onGenerationComplete] Auto-queuing next section: ${nextCandidate.moduleIndex}-${nextCandidate.sectionIndex}`
          );
          sectionQueue.queueSectionGeneration(nextCandidate.moduleIndex, nextCandidate.sectionIndex);
        } else {
          console.warn(
            `[onGenerationComplete] Cannot queue invalid section: ${validation.error}`
          );
        }
      } else {
        // Calculate and log progress
        const progress = calculateQueueProgress(currentLayout, completedSectionsRef.current);
        console.log(
          `[onGenerationComplete] All sections processed. Progress: ${progress.completed}/${progress.total} (${progress.percentage}%)`
        );
      }
    },
    onStatusChange: (status) => {
      // Optional: Add observability/metrics tracking here
      // Could integrate with analytics, monitoring services, etc.
      console.log('[SectionQueue] Status update:', {
        queued: status.queued,
        active: status.active,
        completed: status.metrics.completedTasks,
        failed: status.metrics.failedTasks,
        total: status.metrics.totalTasks,
      });
      
      if (status.active === 0 && status.queued === 0) {
        console.log('[SectionQueue] Queue drained - all tasks completed');
        
        // Calculate final progress
        const currentLayout = stateRef.current.layout;
        if (currentLayout) {
          const progress = calculateQueueProgress(currentLayout, completedSectionsRef.current);
          console.log(
            `[SectionQueue] Final progress: ${progress.completed}/${progress.total} sections (${progress.percentage}%)`
          );
        }
      }
    },
  });

  const handleNextStep = () => {
    // Build structured transcript from individual chapter subsections
    const chaptersText = formData.chapters.map((chapter, chIdx) => {
      const subsectionsText = chapter.subsections
        .map((sub, subIdx) => {
          if (!sub.content.trim()) return null;
          return `  ${subIdx + 1}. ${sub.title || 'Untitled Subsection'}:\n${sub.content}`;
        })
        .filter(Boolean)
        .join('\n\n');
      
      return `Chapter ${chIdx + 1}: ${chapter.title || 'Untitled Chapter'}\n${subsectionsText || '  (No content provided)'}`;
    }).join('\n\n');

    const structuredTranscript = `
      Course Title: ${formData.title}
      Subject Domain: ${formData.subject}
      Target Audience: ${formData.audience}
      Difficulty Level: ${formData.difficulty}
      
      === SOURCE MATERIAL BY CHAPTER ===
      ${chaptersText || "No specific source text provided. Generate content based on the chapter titles."}
      === END SOURCE MATERIAL ===
    `;
    setState(prev => ({ ...prev, transcript: structuredTranscript }));
    setStep(prev => prev + 1);
  };

  const addChapter = () => {
    setFormData(prev => ({ 
      ...prev, 
      chapters: [...prev.chapters, { title: '', subsections: [{ title: 'Content', content: '' }] }] 
    }));
  };

  const updateChapterTitle = (index: number, value: string) => {
    setFormData(prev => {
      const newChapters = [...prev.chapters];
      newChapters[index] = { ...newChapters[index], title: value };
      return { ...prev, chapters: newChapters };
    });
  };

  const removeChapter = (index: number) => {
    if (formData.chapters.length <= 1) return;
    setFormData(prev => ({
      ...prev,
      chapters: prev.chapters.filter((_, i) => i !== index)
    }));
  };

  const addSubsection = (chapterIndex: number) => {
    setFormData(prev => {
      const newChapters = [...prev.chapters];
      newChapters[chapterIndex] = {
        ...newChapters[chapterIndex],
        subsections: [...newChapters[chapterIndex].subsections, { title: '', content: '' }]
      };
      return { ...prev, chapters: newChapters };
    });
  };

  const updateSubsection = (chapterIndex: number, subsectionIndex: number, field: 'title' | 'content', value: string) => {
    setFormData(prev => {
      const newChapters = [...prev.chapters];
      const newSubsections = [...newChapters[chapterIndex].subsections];
      newSubsections[subsectionIndex] = { ...newSubsections[subsectionIndex], [field]: value };
      newChapters[chapterIndex] = { ...newChapters[chapterIndex], subsections: newSubsections };
      return { ...prev, chapters: newChapters };
    });
  };

  const removeSubsection = (chapterIndex: number, subsectionIndex: number) => {
    setFormData(prev => {
      const newChapters = [...prev.chapters];
      if (newChapters[chapterIndex].subsections.length <= 1) return prev; // Keep at least one
      newChapters[chapterIndex] = {
        ...newChapters[chapterIndex],
        subsections: newChapters[chapterIndex].subsections.filter((_, i) => i !== subsectionIndex)
      };
      return { ...prev, chapters: newChapters };
    });
  };

  // JSON Import Functions
  const handleOpenImportModal = () => {
    setIsImportModalOpen(true);
    setJsonInput('');
    setImportError(null);
  };

  const handleCloseImportModal = () => {
    setIsImportModalOpen(false);
    setJsonInput('');
    setImportError(null);
  };

  const validateAndParseJson = (jsonString: string): ChapterData[] | null => {
    try {
      const parsed = JSON.parse(jsonString);
      
      // Handle both array format and object with chapters property
      let chapters: any[] = [];
      if (Array.isArray(parsed)) {
        chapters = parsed;
      } else if (parsed && typeof parsed === 'object' && Array.isArray(parsed.chapters)) {
        chapters = parsed.chapters;
      } else {
        throw new Error('JSON must be an array of chapters or an object with a "chapters" array');
      }

      // Validate structure
      const validatedChapters: ChapterData[] = chapters.map((chapter, idx) => {
        if (!chapter || typeof chapter !== 'object') {
          throw new Error(`Chapter ${idx + 1} is not a valid object`);
        }

        const title = typeof chapter.title === 'string' ? chapter.title : '';
        
        let subsections: ChapterSubsection[] = [];
        if (Array.isArray(chapter.subsections)) {
          subsections = chapter.subsections.map((sub: any, subIdx: number) => {
            if (!sub || typeof sub !== 'object') {
              throw new Error(`Subsection ${subIdx + 1} in chapter ${idx + 1} is not a valid object`);
            }
            return {
              title: typeof sub.title === 'string' ? sub.title : '',
              content: typeof sub.content === 'string' ? sub.content : ''
            };
          });
        }

        // Ensure at least one subsection
        if (subsections.length === 0) {
          subsections = [{ title: 'Content', content: '' }];
        }

        return { title, subsections };
      });

      if (validatedChapters.length === 0) {
        throw new Error('At least one chapter is required');
      }

      return validatedChapters;
    } catch (error) {
      if (error instanceof SyntaxError) {
        throw new Error('Invalid JSON format. Please check your JSON syntax.');
      }
      throw error;
    }
  };

  const handleImportJson = () => {
    setImportError(null);
    
    if (!jsonInput.trim()) {
      setImportError('Please paste JSON data');
      return;
    }

    try {
      const importedChapters = validateAndParseJson(jsonInput);
      
      if (importedChapters) {
        setFormData(prev => ({
          ...prev,
          chapters: importedChapters
        }));
        handleCloseImportModal();
      }
    } catch (error) {
      setImportError(error instanceof Error ? error.message : 'Failed to import JSON');
    }
  };

  // Function to analyze and create subsections for a chapter
  const analyzeChapterSubsections = async (moduleTitle: string, sourceMaterial: string): Promise<Array<{title: string, learning_goal: string, content_summary: string}>> => {
    if (!sourceMaterial || sourceMaterial.trim().length < 500) {
      // If source material is too short, just create a single section
      return [{
        title: "Content",
        learning_goal: "Key concepts",
        content_summary: "Main content for this chapter"
      }];
    }

    try {
      const systemPrompt = getSubsectionAnalysisPrompt(state.selectedStyleId, moduleTitle, sourceMaterial);
      
      const analysis = await generateStructuredLayout<{subsections: Array<{title: string, learning_goal: string, content_summary: string, estimated_length: string}>}>(
        `Analyze the source material for Chapter: "${moduleTitle}" and identify logical subsections.
        
        Source Material:
        ${sourceMaterial}
        
        Break this chapter into 3-6 logical subsections. Each subsection should:
        - Have a clear, descriptive title (e.g., "Introduction to X", "Historical Context", "Practical Applications")
        - Cover a distinct topic or concept that can be taught independently
        - Have a specific learning goal
        - Include a content_summary that describes what specific content/topics this subsection should cover
        - Be sized appropriately: 'short' (1-2 pages), 'medium' (2-4 pages), or 'long' (4+ pages)
        
        Consider natural breaks in the content: topic shifts, concept boundaries, chronological divisions, or thematic groupings.`,
        [],
        systemPrompt,
        SUBSECTION_ANALYSIS_SCHEMA,
        "SUBSECTION ANALYSIS"
      );

      if (analysis.subsections && analysis.subsections.length > 0) {
        console.log(`[analyzeChapterSubsections] Identified ${analysis.subsections.length} subsections for "${moduleTitle}":`, 
          analysis.subsections.map(s => s.title).join(', '));
        return analysis.subsections.map(sub => ({
          title: sub.title,
          learning_goal: sub.learning_goal,
          content_summary: sub.content_summary
        }));
      }
    } catch (error) {
      console.error('[analyzeChapterSubsections] Error analyzing subsections:', error);
    }

    // Fallback: single section
    return [{
      title: "Content",
      learning_goal: "Key concepts",
      content_summary: "Main content for this chapter"
    }];
  };

  // STEP 1: BLUEPRINT (USING USER-PROVIDED SUBSECTIONS)
  const handleGenerateBlueprint = async () => {
    setState(prev => ({ ...prev, isGeneratingPlan: true }));
    
    try {
      // Use the user-provided subsections directly
      const modules: EducationModule[] = formData.chapters.map((chapter, index) => {
        // Create sections from the user's subsection entries
        const sections = chapter.subsections.map((subsection, sIdx) => ({
          section_number: sIdx + 1,
          title: subsection.title || `Section ${sIdx + 1}`,
          learning_goal: "Key concepts", // Can be enhanced later
          content_blocks: [],
          activities: [],
          isGeneratingImage: false,
          // Store the user-provided content for focused generation
          content_summary: subsection.content.trim() || undefined
        }));

        // If no subsections provided, create a default one
        if (sections.length === 0) {
          sections.push({
            section_number: 1,
            title: "Content",
            learning_goal: "Key concepts",
            content_blocks: [],
            activities: [],
            isGeneratingImage: false,
            content_summary: undefined
          });
        }

        return {
          module_number: index + 1,
          title: chapter.title || `Chapter ${index + 1}`,
          description: "",
          sections
        };
      });
      
      // Check if any content was provided
      const hasContent = formData.chapters.some(ch => 
        ch.subsections.some(sub => sub.content.trim().length > 0)
      );
    
    const manualArtifact: EducationArtifact = {
      metadata: {
        title: formData.title,
        subject: formData.subject,
        target_audience: formData.audience,
        difficulty_level: formData.difficulty
      },
        course_overview: hasContent ? "Derived from user-provided source material." : "User defined curriculum.",
        modules
      };

      setState(prev => ({ 
        ...prev, 
        layout: manualArtifact, 
        isGeneratingPlan: false 
      }));
      
      setStep(4);
      setActiveModuleIndex(0);
      setActiveSectionIndex(0);
    } catch (error) {
      console.error('[handleGenerateBlueprint] Error:', error);
      setState(prev => ({...prev, error: "Failed to analyze subsections. Using default structure.", isGeneratingPlan: false}));
      
      // Fallback to simple structure
    const manualArtifact: EducationArtifact = {
      metadata: {
        title: formData.title,
        subject: formData.subject,
        target_audience: formData.audience,
        difficulty_level: formData.difficulty
      },
        course_overview: "User defined curriculum.",
        modules: formData.chapters.map((chapter, index) => ({
        module_number: index + 1,
          title: chapter.title || `Chapter ${index + 1}`,
        description: "",
          sections: chapter.subsections.length > 0
            ? chapter.subsections.map((sub, sIdx) => ({
                section_number: sIdx + 1,
                title: sub.title || `Section ${sIdx + 1}`,
                learning_goal: "Key concepts",
                content_blocks: [],
                activities: [],
                isGeneratingImage: false,
                content_summary: sub.content.trim() || undefined
              }))
            : [{
            section_number: 1,
                title: "Content",
            learning_goal: "Key concepts",
            content_blocks: [],
            activities: [],
            isGeneratingImage: false
              }]
      }))
    };

    setState(prev => ({ 
      ...prev, 
      layout: manualArtifact, 
      isGeneratingPlan: false 
    }));
    
    setStep(4);
    setActiveModuleIndex(0);
    setActiveSectionIndex(0);
    }
  };

  // STEP 2: BUILD SECTION - Task handler for queue
  // Production-grade handler with comprehensive error handling and validation
  const sectionContentHandler = useCallback(async (task: SectionGenerationTask) => {
    const { moduleIndex: mIdx, sectionIndex: sIdx } = task;
    
    // Check circuit breaker before proceeding
    if (!canProceedWithOperation('content-generation')) {
      throw new Error('Content generation is temporarily unavailable due to repeated failures. Please try again later.');
    }
    
    // Access current state via ref to avoid dependency issues
    const currentLayout = stateRef.current.layout;
    const currentTranscript = stateRef.current.transcript;
    const currentStyleId = stateRef.current.selectedStyleId;
    
    // Validate layout and section with utility function
    const validation = validateSectionForGeneration(currentLayout, mIdx, sIdx);
    if (!validation.valid) {
      throw new Error(validation.error || 'Invalid section for generation');
    }
    
    const module = currentLayout!.modules[mIdx];
    const section = module.sections[sIdx];

    // Build focused context for this specific subsection
    const sectionContext = section.content_summary 
      ? `This subsection should focus on: ${section.content_summary}`
      : '';
    
    // Use the subsection's specific content if available, otherwise use full transcript
    const sourceMaterialForSection = section.content_summary 
      ? section.content_summary 
      : currentTranscript;
    
    // Use content constraints to prevent page cropping
    const contentConstraints = CONTENT_CONSTRAINTS;
    
    const courseContext = `
      Course: ${currentLayout.metadata.title}
      Subject: ${currentLayout.metadata.subject}
      Audience: ${currentLayout.metadata.target_audience}
      Chapter: ${module.title}
      Section: ${section.title}
      ${sectionContext}
      
      SOURCE MATERIAL FOR THIS SECTION:
      ${sourceMaterialForSection}
    `;

    const systemPrompt = getSectionExpansionPrompt(currentStyleId, courseContext, contentConstraints);

    // Generate Content - focused on this specific subsection, formatted to fit within page constraints
    const generationPrompt = section.content_summary
      ? `Transform the content for Section: "${section.title}" in Chapter: "${module.title}".
      FOCUS: This section should cover: ${section.content_summary}
      
      CRITICAL PAGE SIZE CONSTRAINTS:
      - Maximum total content: ${contentConstraints.maxCharacters.toLocaleString()} characters (approximately ${contentConstraints.maxWords.toLocaleString()} words)
      - Maximum content blocks: ${contentConstraints.maxContentBlocks} blocks
      - Maximum paragraphs: ${contentConstraints.maxParagraphs} paragraphs
      - ALL content MUST fit on a single page without cropping
      
      IMPORTANT INSTRUCTIONS: 
      - Transform ONLY the relevant portion of the Source Material that relates to this subsection.
      - If source material is too long, intelligently summarize and condense while preserving all key concepts.
      - Transform into structured 'theory' and 'example' blocks that fit within the character limit.
      - Do NOT output the raw source material text verbatim - transform and condense it.
      - Do NOT include content that belongs to other subsections.
      - Format the text completely using Markdown, but stay within the character limit.
      - Prioritize clarity and completeness over verbosity - be concise but comprehensive.
      - Each content block should be focused: 2-4 sentences per paragraph, max 3-4 paragraphs per block.
      - Ensure all key concepts, examples, and explanations are included within the constraints.`
      : `Transform the content for Chapter: "${module.title}", Section: "${section.title}". 
      
      CRITICAL PAGE SIZE CONSTRAINTS:
      - Maximum total content: ${contentConstraints.maxCharacters.toLocaleString()} characters (approximately ${contentConstraints.maxWords.toLocaleString()} words)
      - Maximum content blocks: ${contentConstraints.maxContentBlocks} blocks
      - Maximum paragraphs: ${contentConstraints.maxParagraphs} paragraphs
      - ALL content MUST fit on a single page without cropping
      
      IMPORTANT INSTRUCTIONS: 
      - Transform the Source Material into structured 'theory' and 'example' blocks.
      - If source material is too long, intelligently summarize and condense while preserving all key concepts.
      - Do NOT output the raw source material text verbatim - transform and condense it.
      - Format the text completely using Markdown, but stay within the character limit.
      - Prioritize clarity and completeness over verbosity - be concise but comprehensive.
      - Each content block should be focused: 2-4 sentences per paragraph, max 3-4 paragraphs per block.
      - Ensure all content fits within the constraints and will render completely on the page.`;

    // Generate content with error handling
    let content;
    try {
      // Cast to 'any' to handle the mapping between schema field 'visual_prompt' and type field 'layout_description'
      content = await generateStructuredLayout<any>(
        generationPrompt,
        [],
        systemPrompt,
        SINGLE_SECTION_SCHEMA,
        "SECTION CONTENT"
      );
    } catch (error) {
      // Classify and re-throw with better context
      const classified = handleErrorWithCircuitBreaker('content-generation', error, {
        moduleIndex: mIdx,
        sectionIndex: sIdx,
        sectionTitle: section.title,
      });
      throw new Error(`${classified.userMessage} (Section: ${section.title})`);
    }

    // Validate content to ensure no duplicates and proper structure
    if (!content || typeof content !== 'object') {
      throw new Error('Invalid content structure from AI');
    }
    
    if (!content.content_blocks || !Array.isArray(content.content_blocks)) {
      throw new Error('Invalid content_blocks from AI: expected array');
    }
    
    if (content.content_blocks.length === 0) {
      throw new Error('No content blocks generated');
    }
    
    // Deduplicate content blocks by content string (in case AI returns duplicates)
    const seenContents = new Set<string>();
    const uniqueContentBlocks = content.content_blocks.filter((block: any) => {
      const contentKey = `${block.block_type}-${block.content?.substring(0, 100)}`;
      if (seenContents.has(contentKey)) {
        console.warn('[sectionContentHandler] Duplicate block detected and removed:', contentKey);
        return false;
      }
      seenContents.add(contentKey);
      return true;
    });
    
    console.log(`[sectionContentHandler] Generated ${uniqueContentBlocks.length} unique blocks (${content.content_blocks.length} total)`);

    const totalChars = uniqueContentBlocks.reduce((sum: number, block: any) => 
      sum + (block.content?.length || 0), 0
    );
    
    console.log(`[sectionContentHandler] Content size: ${totalChars.toLocaleString()} chars, ${uniqueContentBlocks.length} blocks - formatting as single complete page`);

    // Generate Diagram Prompt
    const style = getEducationStyleById(currentStyleId);
    const visualPrompt = `Academic diagram: ${content.visual_prompt}. 
    Caption: ${content.figure_caption}.
    Style: Clean, professional, textbook illustration, white background. High resolution.
    Subject: ${currentLayout.metadata.subject}.`;

    // Return data for the queue callback to handle state updates
    return {
      uniqueContentBlocks,
      activities: content.activities || [],
      visual_prompt: content.visual_prompt,
      figure_caption: content.figure_caption,
      visualPrompt,
      styleModifier: style.imagePromptModifier
    };
  }, []);

  // Set up the content generation handler
  useEffect(() => {
    sectionQueue.setContentHandler(sectionContentHandler);
  }, [sectionQueue, sectionContentHandler]);

  // Set up visual generation handler
  useEffect(() => {
    const visualHandler = async (mIdx: number, sIdx: number, prompt: string, styleModifier: string, signal?: AbortSignal): Promise<string> => {
      console.log(`[visualHandler] Starting visual generation for ${mIdx}-${sIdx}...`);
      const assetUrl = await generateVisualAsset(prompt, styleModifier, '4:3', signal);
      console.log(`[visualHandler] Image generated successfully for ${mIdx}-${sIdx}`);
      return assetUrl;
    };
    
    sectionQueue.setVisualHandler(visualHandler);
  }, [sectionQueue]);

  // Public method to trigger section generation (uses queue)
  const handleGenerateSection = useCallback((mIdx: number, sIdx: number) => {
    sectionQueue.queueSectionGeneration(mIdx, sIdx);
  }, [sectionQueue]);

  // Auto-Generate Content Hook - uses queue system to prevent race conditions
  // Optimized with validation and circuit breaker checks
  useEffect(() => {
    if (step !== 4 || !state.layout || isGeneratingSection) {
      return;
    }

    // Validate section before processing
    const validation = validateSectionForGeneration(state.layout, activeModuleIndex, activeSectionIndex);
    if (!validation.valid) {
      console.warn(`[Auto-Generate] Invalid section: ${validation.error}`);
      return;
    }

    const activeModule = state.layout.modules[activeModuleIndex];
    const activeSection = activeModule?.sections[activeSectionIndex];
    
    if (!activeSection) {
      return;
    }

    const hasContent = activeSection?.content_blocks && activeSection.content_blocks.length > 0;
    
    // If section already has content, mark it as completed in the queue
    if (hasContent) {
      sectionQueue.markSectionCompleted(activeModuleIndex, activeSectionIndex);
      const sectionKey = `${activeModuleIndex}-${activeSectionIndex}`;
      completedSectionsRef.current.add(sectionKey);
      return;
    }
    
    // Check if already processing or completed
    const isCurrentlyProcessing = sectionQueue.isProcessing(activeModuleIndex, activeSectionIndex);
    const isCompleted = sectionQueue.isCompleted(activeModuleIndex, activeSectionIndex);
    
    // Check circuit breaker before queueing
    if (!hasContent && !isCurrentlyProcessing && !isCompleted) {
      if (canProceedWithOperation('content-generation')) {
        console.log('[useEffect] Queuing section generation for', `${activeModuleIndex}-${activeSectionIndex}`);
        sectionQueue.queueSectionGeneration(activeModuleIndex, activeSectionIndex);
      } else {
        console.warn('[useEffect] Circuit breaker open, skipping queue for', `${activeModuleIndex}-${activeSectionIndex}`);
      }
    }
  }, [step, activeModuleIndex, activeSectionIndex, isGeneratingSection, state.layout, sectionQueue]);
  
  // Mark sections with existing content as completed when layout loads
  useEffect(() => {
    if (!state.layout || step !== 4) return;
    
    state.layout.modules.forEach((module, mIdx) => {
      module.sections.forEach((section, sIdx) => {
        if (section.content_blocks && section.content_blocks.length > 0) {
          sectionQueue.markSectionCompleted(mIdx, sIdx);
        }
      });
    });
  }, [state.layout, step, sectionQueue]);

  const handleApproveAndNext = () => {
    if (!state.layout) return;
    const currentModule = state.layout.modules[activeModuleIndex];
    
    if (activeSectionIndex < currentModule.sections.length - 1) {
      setActiveSectionIndex(prev => prev + 1);
    } else if (activeModuleIndex < state.layout.modules.length - 1) {
      setActiveModuleIndex(prev => prev + 1);
      setActiveSectionIndex(0);
    }
  };

  const handleResetApp = async () => {
    if (!confirm('Are you sure you want to reset the app? This will clear all generated content and return to the beginning.')) {
      return;
    }

    // Reset queue system
    await sectionQueue.resetQueue();

    // Reset all state to initial values
    setState({
      transcript: '',
      images: [],
      selectedStyleId: 'textbook',
      isGeneratingPlan: false,
      layout: null,
      error: null,
    });

    // Reset form data to initial values
    setFormData({
      title: '',
      subject: 'History',
      audience: 'University Undergrad',
      difficulty: 'Intermediate',
      chapters: [
        { title: 'Table of Contents', subsections: [{ title: 'Content', content: '' }] },
        { title: 'Foundations & Theory', subsections: [{ title: 'Content', content: '' }] },
        { title: 'Practical Applications', subsections: [{ title: 'Content', content: '' }] },
        { title: 'Glossary', subsections: [{ title: 'Content', content: '' }] },
        { title: 'Index', subsections: [{ title: 'Content', content: '' }] }
      ],
    });

    // Reset step
    setStep(1);

    // Reset active module/section indices
    setActiveModuleIndex(0);
    setActiveSectionIndex(0);

    // Reset export state
    setIsExporting(false);
    setExportProgress(null);
    setExportStats(null);

    // Reset import modal state
    setIsImportModalOpen(false);
    setJsonInput('');
    setImportError(null);

    // Reset generation state
    setIsGeneratingSection(false);

    // Clear completed sections ref
    completedSectionsRef.current.clear();

    // Clear media/images
    clearMedia();
  };

  const handleExportPDF = async () => {
    // Prevent multiple simultaneous exports
    if (isExporting) {
      console.warn('[PDF Export] Export already in progress');
      return;
    }

    if (!state.layout) {
      alert('No layout available. Please generate a blueprint first.');
      return;
    }

    setIsExporting(true);
    
    try {
      // Collect all sections with content from all modules
      const allSections: Array<{ module: typeof state.layout.modules[0], section: typeof state.layout.modules[0]['sections'][0] }> = [];
      
      state.layout.modules.forEach((module) => {
        if (!module || !module.sections) {
          console.warn('[PDF Export] Module missing sections:', module);
          return;
        }
        
        module.sections.forEach((section) => {
          // Only include sections that have content
          if (section && section.content_blocks && section.content_blocks.length > 0) {
            allSections.push({ module, section });
          }
        });
      });

      if (allSections.length === 0) {
        throw new Error('No sections with content found to export. Please generate some content first.');
      }

      // Validate sections before export
      const validationResults = allSections.map(({ section, module }) => {
        const issues: string[] = [];
        
        if (!section.title) {
          issues.push('Missing title');
        }
        if (!section.content_blocks || section.content_blocks.length === 0) {
          issues.push('No content blocks');
        } else {
          const emptyBlocks = section.content_blocks.filter(block => !block.content || block.content.trim().length === 0);
          if (emptyBlocks.length > 0) {
            issues.push(`${emptyBlocks.length} empty content block(s)`);
          }
        }
        if (!module.title) {
          issues.push('Module missing title');
        }

        return { section, module, issues };
      });

      const sectionsWithIssues = validationResults.filter(r => r.issues.length > 0);
      if (sectionsWithIssues.length > 0) {
        const issueCount = sectionsWithIssues.length;
        const proceed = confirm(
          `Found ${issueCount} section(s) with potential issues:\n\n` +
          sectionsWithIssues.slice(0, 5).map(({ section, issues }) => 
            `• "${section.title}": ${issues.join(', ')}`
          ).join('\n') +
          (sectionsWithIssues.length > 5 ? `\n... and ${sectionsWithIssues.length - 5} more` : '') +
          `\n\nThese sections may not export correctly. Continue anyway?`
        );
        if (!proceed) {
          setIsExporting(false);
          return;
        }
      }

      console.log(`[PDF Export] Starting export of ${allSections.length} section(s)`);
      
      // Calculate estimated time (rough estimate: 2-3 seconds per section)
      const estimatedSeconds = Math.ceil(allSections.length * 2.5);
      const estimatedMinutes = Math.floor(estimatedSeconds / 60);
      const estimatedTimeStr = estimatedMinutes > 0 
        ? `~${estimatedMinutes}m ${estimatedSeconds % 60}s`
        : `~${estimatedSeconds}s`;
      
      setExportProgress({
        message: `Starting export... Estimated time: ${estimatedTimeStr}`,
        percentage: 0,
        current: 0,
        total: allSections.length,
        stage: 'preparing'
      });

      // Initialize export stats
      const exportStartTime = Date.now();
      setExportStats({
        startTime: exportStartTime,
        sectionsRendered: 0,
        errors: 0
      });

      // Progress tracking callback with detailed progress
      const handleProgress = (message: string, progress?: { current: number; total: number; percentage: number }) => {
        if (progress) {
          const stage = message.toLowerCase().includes('rendering') ? 'rendering' :
                       message.toLowerCase().includes('validating') ? 'validating' :
                       message.toLowerCase().includes('printing') ? 'printing' :
                       message.toLowerCase().includes('preparing') ? 'preparing' : 'processing';
          
          setExportProgress({
            message,
            percentage: progress.percentage,
            current: progress.current,
            total: progress.total,
            stage
          });

          // Update stats
          setExportStats(prev => prev ? {
            ...prev,
            sectionsRendered: progress.current
          } : null);

          console.log(`[PDF Export] ${progress.percentage}% - ${message} (${progress.current}/${progress.total})`);
        } else {
          setExportProgress(prev => prev ? {
            ...prev,
            message
          } : null);
          console.log('[PDF Export]', message);
        }
      };

      // Render function for React components
      const renderSection = async (
        container: HTMLElement,
        module: typeof state.layout.modules[0],
        section: typeof state.layout.modules[0]['sections'][0]
      ) => {
        // Validate inputs
        if (!container || !container.isConnected) {
          throw new Error(`Container for section "${section?.title || 'unknown'}" is not valid`);
        }

        if (!section) {
          throw new Error('Section is missing');
        }

        if (!module) {
          throw new Error('Module is missing');
        }

        try {
          const ReactDOM = await import('react-dom/client');
          
          // Verify container is still valid before creating root
          if (!container.isConnected) {
            throw new Error('Container was disconnected before rendering');
          }

          const root = ReactDOM.createRoot(container);
          
          // Verify root was created
          if (!root) {
            throw new Error('Failed to create React root');
          }

          root.render(
            React.createElement(LessonRenderer, {
              section: section,
              moduleTitle: module.title || 'Untitled Module',
              isLoading: false,
              isPdfExport: true
            })
          );
          
          // Wait for React to render and verify content appears
          await new Promise(resolve => setTimeout(resolve, 500));
          
          // Verify container is still connected
          if (!container.isConnected) {
            throw new Error('Container was disconnected during rendering');
          }
          
          // Force a reflow
          void container.offsetHeight;
          
          // Verify content blocks are rendered
          const contentBlocks = container.querySelectorAll('[data-block-type]');
          const contentBlocksContainer = container.querySelector('[data-section="content-blocks"]');
          const textContent = container.textContent || '';
          
          console.log(`[PDF Export] Section "${section.title}":`, {
            contentBlocksCount: contentBlocks.length,
            expectedBlocks: section.content_blocks?.length || 0,
            hasContentContainer: !!contentBlocksContainer,
            textLength: textContent.length,
            hasImage: !!container.querySelector('img')
          });
          
          if (contentBlocks.length === 0 && section.content_blocks && section.content_blocks.length > 0) {
            console.warn(`[PDF Export] Section "${section.title}" has no rendered content blocks!`, {
              expected: section.content_blocks.length,
              found: 0,
              containerHTML: container.innerHTML.substring(0, 500)
            });
            // Don't throw - let it continue, but log the warning
          }
          
          // Return root for cleanup
          return root;
        } catch (error) {
          const errorMessage = error instanceof Error ? error.message : 'Unknown rendering error';
          console.error(`[PDF Export] Error rendering section "${section.title}":`, errorMessage);
          throw new Error(`Failed to render section "${section.title}": ${errorMessage}`);
        }
      };

      // Warn user about large exports
      if (allSections.length > 50) {
        const proceed = confirm(
          `You are about to export ${allSections.length} sections. This may take several minutes and use significant memory.\n\n` +
          `For best results with large documents:\n` +
          `- Close other browser tabs\n` +
          `- Ensure you have sufficient memory\n` +
          `- Don't navigate away during export\n\n` +
          `Continue with export?`
        );
        if (!proceed) {
          setIsExporting(false);
          return;
        }
      }

      await exportToPDFViaPrint(allSections, {
        title: state.layout.metadata.title,
        onProgress: handleProgress,
        renderSection,
        maxRetries: 2, // Retry failed sections up to 2 times
        batchSize: 1, // Render sequentially for stability (prevents crashes)
        enableCancellation: false, // Can be enabled for future cancellation support
        onSectionComplete: (sectionTitle, success, error) => {
          if (!success) {
            setExportStats(prev => prev ? {
              ...prev,
              errors: (prev.errors || 0) + 1
            } : null);
            console.warn(`[PDF Export] Section "${sectionTitle}" failed:`, error);
          }
        },
        onValidationComplete: (stats) => {
          console.log(`[PDF Export] Validation complete: ${stats.valid}/${stats.total} pages valid`);
          if (stats.invalid > 0) {
            console.warn(`[PDF Export] ${stats.invalid} page(s) may have issues`);
          }
        }
      });

      // Update final stats
      const exportEndTime = Date.now();
      const duration = ((exportEndTime - exportStartTime) / 1000).toFixed(1);
      setExportStats(prev => prev ? {
        ...prev,
        endTime: exportEndTime,
        sectionsRendered: allSections.length
      } : null);

      setExportProgress({
        message: `Export completed successfully in ${duration}s`,
        percentage: 100,
        current: allSections.length,
        total: allSections.length,
        stage: 'complete'
      });

      // Clear progress after a delay
      setTimeout(() => {
        setExportProgress(null);
        setExportStats(null);
      }, 3000);

    } catch (error) {
      // Update stats with error
      setExportStats(prev => prev ? {
        ...prev,
        endTime: Date.now(),
        errors: (prev?.errors || 0) + 1
      } : null);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      console.error('[PDF Export] Failed:', errorMessage, error);
      
      // Provide more helpful error messages
      let userMessage = `Failed to export PDF: ${errorMessage}`;
      
      if (errorMessage.includes('timeout')) {
        userMessage += '\n\nThe export took too long. Please try with fewer sections or check your internet connection.';
      } else if (errorMessage.includes('render')) {
        userMessage += '\n\nSome sections failed to render. Please try again or regenerate the content.';
      } else if (errorMessage.includes('container')) {
        userMessage += '\n\nThe page structure was modified during export. Please try again.';
      } else {
        userMessage += '\n\nPlease try again. If the problem persists, try refreshing the page.';
      }
      
      alert(userMessage);
    } finally {
      // Always reset exporting state, even if there was an error
      setIsExporting(false);
    }
  };

  // --- RENDERERS ---

  const renderStep1 = () => (
    <div className="bg-white rounded-xl shadow-lg border border-blue-100 animate-in fade-in slide-in-from-right-4 duration-300 overflow-hidden flex flex-col md:flex-row min-h-[600px]">
      
      {/* LEFT PANE: Metadata */}
      <div className="flex-1 p-8 md:p-10 border-b md:border-b-0 md:border-r border-blue-100 flex flex-col">
        <div className="mb-8">
           <div className="w-12 h-12 bg-blue-600 rounded-lg flex items-center justify-center mb-4 shadow-md">
              <Library className="w-6 h-6 text-white" />
           </div>
           <h2 className="text-3xl font-serif font-bold text-gray-900">Academic Producer</h2>
           <p className="text-gray-500 mt-2 text-sm leading-relaxed max-w-md">
             Design a comprehensive curriculum. Enter source material for each chapter subsection individually to preserve key text.
           </p>
        </div>
        
        <div className="space-y-6 flex-1">
           <div className="group">
             <label className="block text-xs font-bold text-blue-400 mb-1.5 uppercase tracking-widest font-serif">Course Title</label>
             <input 
               className="w-full p-4 bg-blue-50/50 border border-blue-100 rounded-lg focus:ring-2 focus:ring-blue-200 focus:bg-white transition-all font-serif text-xl placeholder:text-blue-200 outline-none text-gray-900"
               placeholder="Introduction to Astrophysics"
               value={formData.title}
               onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
             />
           </div>
           <div className="grid grid-cols-2 gap-4">
             <div>
                <label className="block text-xs font-bold text-blue-400 mb-1.5 uppercase tracking-widest font-serif">Subject Domain</label>
                <input 
                  className="w-full p-3 bg-white border border-blue-100 rounded-lg focus:ring-2 focus:ring-blue-200 outline-none font-sans text-sm h-[52px]"
                  placeholder="e.g. Physics, History, Code"
                  value={formData.subject}
                  onChange={(e) => setFormData(prev => ({ ...prev, subject: e.target.value }))}
                />
             </div>
             <div>
                <label className="block text-xs font-bold text-blue-400 mb-1.5 uppercase tracking-widest font-serif">Level</label>
                <select 
                  className="w-full p-3 bg-white border border-blue-100 rounded-lg focus:ring-2 focus:ring-blue-200 outline-none font-sans text-sm h-[52px]"
                  value={formData.difficulty}
                  onChange={(e) => setFormData(prev => ({ ...prev, difficulty: e.target.value }))}
                >
                  <option value="Beginner">Beginner (101)</option>
                  <option value="Intermediate">Intermediate (Undergrad)</option>
                  <option value="Advanced">Advanced (Masters/PhD)</option>
                  <option value="Professional">Professional Development</option>
                  <option value="K-12">K-12 Education</option>
                </select>
             </div>
           </div>
           
        </div>

        <div className="mt-8 pt-6 border-t border-blue-100">
           <Button onClick={handleNextStep} disabled={!formData.title.trim()} className="w-full bg-blue-600 hover:bg-blue-700 text-white rounded-lg shadow-lg">
              Generate Syllabus <ArrowRight className="w-4 h-4 ml-2" />
           </Button>
        </div>
      </div>

      {/* RIGHT PANE: Chapters with Subsections */}
      <div className="w-full md:w-[600px] bg-slate-50 p-8 flex flex-col border-l border-blue-100">
         <div className="flex justify-between items-end mb-6">
           <div>
              <h3 className="font-bold text-blue-900 font-serif uppercase tracking-wider text-sm">Chapters & Subsections</h3>
              <p className="text-xs text-gray-400 mt-1">Enter content for each subsection</p>
           </div>
           <span className="bg-white border border-blue-200 px-3 py-1 rounded-full text-[10px] font-bold text-blue-600 font-mono">
              {formData.chapters.length} CHAPS
           </span>
         </div>
         
         {/* Print Production Guidelines - Visual Instructions */}
         <div className="mb-4 bg-gradient-to-br from-blue-50 to-indigo-50 border-2 border-blue-200 rounded-xl p-4 shadow-sm">
           <div className="flex items-start gap-3 mb-3">
             <div className="bg-blue-600 p-2 rounded-lg shadow-sm">
               <Info className="w-5 h-5 text-white" />
             </div>
             <div className="flex-1">
               <h4 className="font-bold text-blue-900 text-sm mb-1 uppercase tracking-wide">Print Production Guidelines</h4>
               <p className="text-xs text-blue-700 mb-3">Follow these recommendations for optimal printed output</p>
               
               <div className="grid grid-cols-3 gap-3 mb-3">
                 {/* Optimal Range */}
                 <div className="bg-white rounded-lg p-3 border-2 border-green-300 shadow-sm">
                   <div className="flex items-center gap-2 mb-2">
                     <div className="w-2 h-2 rounded-full bg-green-500"></div>
                     <span className="text-[10px] font-bold text-green-700 uppercase">Optimal</span>
                   </div>
                   <div className="text-lg font-bold text-green-800 mb-1">2-4</div>
                   <div className="text-[10px] text-green-600">subsections</div>
                   <div className="text-[9px] text-gray-500 mt-1">8-12 pages</div>
                 </div>

                 {/* Acceptable Range */}
                 <div className="bg-white rounded-lg p-3 border-2 border-blue-300 shadow-sm">
                   <div className="flex items-center gap-2 mb-2">
                     <div className="w-2 h-2 rounded-full bg-blue-500"></div>
                     <span className="text-[10px] font-bold text-blue-700 uppercase">Acceptable</span>
                   </div>
                   <div className="text-lg font-bold text-blue-800 mb-1">4-6</div>
                   <div className="text-[10px] text-blue-600">subsections</div>
                   <div className="text-[9px] text-gray-500 mt-1">12-18 pages</div>
                 </div>

                 {/* Maximum Range */}
                 <div className="bg-white rounded-lg p-3 border-2 border-amber-300 shadow-sm">
                   <div className="flex items-center gap-2 mb-2">
                     <div className="w-2 h-2 rounded-full bg-amber-500"></div>
                     <span className="text-[10px] font-bold text-amber-700 uppercase">Maximum</span>
                   </div>
                   <div className="text-lg font-bold text-amber-800 mb-1">6+</div>
                   <div className="text-[10px] text-amber-600">subsections</div>
                   <div className="text-[9px] text-gray-500 mt-1">18+ pages</div>
                 </div>
               </div>

               {/* Content Limits */}
               <div className="bg-white rounded-lg p-3 border border-blue-200">
                 <div className="flex items-center gap-2 mb-2">
                   <div className="w-1 h-4 bg-blue-500 rounded"></div>
                   <span className="text-[10px] font-bold text-blue-800 uppercase">Content Size Limits</span>
                 </div>
                 <div className="space-y-1.5 text-[11px] text-blue-700">
                   <div className="flex items-start gap-2">
                     <span className="text-blue-500">•</span>
                     <span>Each subsection generates <strong>one complete page</strong> (no cropping)</span>
                   </div>
                   <div className="flex items-start gap-2">
                     <span className="text-blue-500">•</span>
                     <span>Maximum: <strong>{CONTENT_CONSTRAINTS.maxCharacters.toLocaleString()} characters</strong> (~{CONTENT_CONSTRAINTS.maxWords.toLocaleString()} words)</span>
                   </div>
                   <div className="flex items-start gap-2">
                     <span className="text-blue-500">•</span>
                     <span>Recommended: <strong>{CONTENT_CONSTRAINTS.maxContentBlocks} content blocks</strong> max</span>
                   </div>
                   <div className="flex items-start gap-2">
                     <span className="text-blue-500">•</span>
                     <span>AI will intelligently condense if source material exceeds limits</span>
                   </div>
                   <div className="text-[10px] text-gray-500 mt-2 pt-2 border-t border-blue-100">
                     💡 Content is optimized to fit perfectly on one page without cropping
                   </div>
                 </div>
               </div>
             </div>
           </div>
         </div>
         
         <div className="flex-1 overflow-y-auto pr-2 -mr-2 space-y-4 custom-scrollbar">
           {formData.chapters.map((chapter, chIdx) => (
             <div key={chIdx} className="bg-white border border-blue-100 shadow-sm rounded-lg overflow-hidden group">
               {/* Chapter Header */}
               <div className="p-4 border-b border-blue-50 bg-blue-50/30 flex gap-3 items-center">
               <div className="text-slate-300 cursor-grab active:cursor-grabbing hover:text-slate-500">
                  <GripVertical className="w-4 h-4" />
               </div>
               <div className="flex-1">
                    <div className="flex items-center justify-between mb-1">
                      <div className="text-[10px] font-mono text-blue-300 uppercase">Chapter {String(chIdx + 1).padStart(2, '0')}</div>
                      {/* Status Indicator */}
                      {(() => {
                        const subCount = chapter.subsections.length;
                        const pageCount = subCount; // Each subsection = 1 page
                        let statusColor = 'text-green-600';
                        let statusBg = 'bg-green-100';
                        let statusText = 'Optimal';
                        
                        if (subCount >= 6) {
                          statusColor = 'text-amber-600';
                          statusBg = 'bg-amber-100';
                          statusText = 'Maximum';
                        } else if (subCount >= 4) {
                          statusColor = 'text-blue-600';
                          statusBg = 'bg-blue-100';
                          statusText = 'Acceptable';
                        }
                        
                        return (
                          <div className={`${statusBg} ${statusColor} px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wide flex items-center gap-1`}>
                            <div className={`w-1.5 h-1.5 rounded-full ${statusColor.replace('text-', 'bg-')}`}></div>
                            {subCount} subsections • {pageCount} page{pageCount !== 1 ? 's' : ''}
                          </div>
                        );
                      })()}
                    </div>
                  <input 
                    className="w-full text-sm font-medium text-gray-900 bg-transparent border-none p-0 focus:ring-0 placeholder:text-slate-300"
                    placeholder="Chapter Title..."
                      value={chapter.title}
                      onChange={(e) => updateChapterTitle(chIdx, e.target.value)}
                  />
               </div>
               <button 
                   onClick={() => removeChapter(chIdx)}
                 className="text-slate-300 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-all p-1 hover:bg-red-50 rounded"
                   disabled={formData.chapters.length <= 1}
               >
                 <Trash2 className="w-4 h-4" />
               </button>
               </div>

               {/* Subsections */}
               <div className="p-4 space-y-3">
                 {chapter.subsections.length > 6 && (
                   <div className="mb-2 p-2 bg-amber-50 border border-amber-200 rounded text-[10px] text-amber-800">
                     <strong>⚠️ Warning:</strong> This chapter has {chapter.subsections.length} subsections, which will generate {chapter.subsections.length} pages. 
                     Consider consolidating subsections for better print layout (optimal: 2-4 subsections per chapter).
                   </div>
                 )}
                 {chapter.subsections.map((subsection, subIdx) => {
                   const charCount = subsection.content.length;
                   
                   return (
                     <div key={subIdx} className="bg-slate-50 rounded-lg p-3 border border-slate-200">
                       <div className="flex items-center gap-2 mb-2">
                         <input
                           type="text"
                           className="flex-1 text-xs font-medium text-gray-700 bg-white border border-slate-200 rounded px-2 py-1.5 focus:ring-1 focus:ring-blue-300 focus:border-blue-300 outline-none"
                           placeholder="Subsection title (e.g., Introduction, Theory, Examples)..."
                           value={subsection.title}
                           onChange={(e) => updateSubsection(chIdx, subIdx, 'title', e.target.value)}
                         />
                         {chapter.subsections.length > 1 && (
                           <button
                             onClick={() => removeSubsection(chIdx, subIdx)}
                             className="text-slate-400 hover:text-red-500 p-1 rounded transition-colors"
                             title="Remove subsection"
                           >
                             <X className="w-3 h-3" />
                           </button>
                         )}
                       </div>
                       <textarea
                         className="w-full text-xs font-mono bg-white border border-slate-200 rounded px-2 py-1.5 focus:ring-1 focus:ring-blue-300 focus:border-blue-300 outline-none resize-y min-h-[80px] max-h-[200px] placeholder:text-slate-300"
                         placeholder="Enter source material for this subsection (will be formatted as one complete page)..."
                         value={subsection.content}
                         onChange={(e) => updateSubsection(chIdx, subIdx, 'content', e.target.value)}
                         rows={4}
                       />
                       <div className="mt-1 flex items-center justify-between">
                         <div className="text-[10px] text-slate-400">
                           {charCount.toLocaleString()} characters → 1 complete page
                           {charCount > CONTENT_CONSTRAINTS.maxCharacters && (
                             <span className="ml-2 text-amber-600 font-bold">
                               ⚠️ Exceeds limit ({CONTENT_CONSTRAINTS.maxCharacters.toLocaleString()} max)
                             </span>
                           )}
                           {charCount > 0 && charCount <= CONTENT_CONSTRAINTS.maxCharacters && (
                             <span className="ml-2 text-green-600 font-medium">
                               ✓ Within limits
                             </span>
                           )}
                         </div>
                         {charCount > 0 && charCount <= CONTENT_CONSTRAINTS.maxCharacters && (
                           <span className="text-[10px] text-blue-600 font-medium">
                             ✓ Will fit perfectly
                           </span>
                         )}
                       </div>
                     </div>
                   );
                 })}
                 <button
                   onClick={() => addSubsection(chIdx)}
                   className="w-full py-2 border border-dashed border-blue-300 rounded text-blue-500 text-xs font-medium hover:bg-blue-50 transition-all flex items-center justify-center gap-1"
                 >
                   <Plus className="w-3 h-3" /> Add Subsection
                 </button>
               </div>
             </div>
           ))}
         </div>
         
         <div className="mt-4 flex gap-2">
           <button 
             onClick={handleOpenImportModal}
             className="flex-1 py-3 border border-blue-300 rounded-lg text-blue-600 font-bold text-xs uppercase hover:bg-blue-50 transition-all flex items-center justify-center gap-2 bg-white"
           >
             <FileJson className="w-4 h-4" /> Import JSON
           </button>
           <button 
             onClick={addChapter}
             className="flex-1 py-3 border border-dashed border-blue-300 rounded-lg text-blue-500 font-bold text-xs uppercase hover:bg-blue-50 transition-all flex items-center justify-center gap-2"
           >
             <Plus className="w-4 h-4" /> Add Chapter
           </button>
         </div>
      </div>

      {/* JSON Import Modal */}
      {isImportModalOpen && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-xl shadow-2xl max-w-2xl w-full max-h-[90vh] flex flex-col animate-in zoom-in-95 duration-200">
            {/* Modal Header */}
            <div className="p-6 border-b border-gray-200 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-blue-600 rounded-lg flex items-center justify-center">
                  <FileJson className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h3 className="text-xl font-serif font-bold text-gray-900">Import Chapters from JSON</h3>
                  <p className="text-sm text-gray-500 mt-1">Paste your JSON data to import chapters and subsections</p>
                </div>
              </div>
              <button
                onClick={handleCloseImportModal}
                className="text-gray-400 hover:text-gray-600 p-2 hover:bg-gray-100 rounded-lg transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-6 space-y-4">
              {/* JSON Format Example */}
              <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
                <div className="flex items-start gap-2 mb-2">
                  <Info className="w-4 h-4 text-blue-600 mt-0.5 shrink-0" />
                  <div className="flex-1">
                    <h4 className="text-sm font-bold text-blue-900 mb-1">Expected JSON Format:</h4>
                    <pre className="text-xs text-blue-800 bg-white p-3 rounded border border-blue-100 overflow-x-auto">
{`[
  {
    "title": "Chapter Title",
    "subsections": [
      {
        "title": "Subsection Title",
        "content": "Subsection content..."
      }
    ]
  }
]`}
                    </pre>
                    <p className="text-xs text-blue-700 mt-2">
                      Or use an object with a "chapters" array: <code className="bg-white px-1 rounded">{"{ \"chapters\": [...] }"}</code>
                    </p>
                  </div>
                </div>
              </div>

              {/* Error Message */}
              {importError && (
                <div className="bg-red-50 border border-red-200 rounded-lg p-4 flex items-start gap-3">
                  <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <h4 className="text-sm font-bold text-red-900 mb-1">Import Error</h4>
                    <p className="text-sm text-red-700">{importError}</p>
                  </div>
                </div>
              )}

              {/* JSON Input */}
              <div>
                <label className="block text-sm font-bold text-gray-700 mb-2">
                  JSON Data
                </label>
                <textarea
                  value={jsonInput}
                  onChange={(e) => {
                    setJsonInput(e.target.value);
                    setImportError(null);
                  }}
                  className="w-full h-64 font-mono text-sm bg-gray-50 border border-gray-300 rounded-lg p-4 focus:ring-2 focus:ring-blue-500 focus:border-blue-500 outline-none resize-none"
                  placeholder='Paste your JSON here...'
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-6 border-t border-gray-200 flex items-center justify-end gap-3">
              <Button
                variant="secondary"
                onClick={handleCloseImportModal}
              >
                Cancel
              </Button>
              <Button
                onClick={handleImportJson}
                disabled={!jsonInput.trim()}
              >
                Import Chapters
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  const renderStep2 = () => (
    <div className="bg-white p-8 rounded-xl shadow-sm border border-blue-100 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex items-center justify-between mb-8">
        <div>
           <h2 className="text-2xl font-serif font-bold text-gray-900">Pedagogical Method</h2>
           <p className="text-gray-500 mt-1">Select the teaching style best suited for this subject.</p>
        </div>
        <Palette className="w-8 h-8 text-blue-500" />
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        {Object.values(EDUCATION_STYLES).map((style) => (
          <div 
            key={style.id}
            onClick={() => setState(prev => ({ ...prev, selectedStyleId: style.id as EducationStyleId }))}
            className={`p-6 rounded-lg border-2 cursor-pointer transition-all hover:scale-[1.02] ${
              state.selectedStyleId === style.id 
                ? 'border-blue-500 bg-blue-50' 
                : 'border-gray-200 hover:border-gray-300'
            }`}
          >
            <div className={`w-full h-24 mb-4 rounded-md ${style.visualPreviewColor} opacity-20`} />
            <h3 className="font-serif font-bold text-lg text-gray-900 mb-2">{style.name}</h3>
            <p className="text-sm text-gray-600 leading-relaxed">{style.description}</p>
          </div>
        ))}
      </div>

      <div className="flex justify-between mt-8">
         <Button variant="secondary" onClick={() => setStep(1)}>
            <ArrowLeft className="w-4 h-4" /> Back
         </Button>
         <Button onClick={() => setStep(3)}>
            Next: Materials <ArrowRight className="w-4 h-4" />
         </Button>
      </div>
    </div>
  );

  const renderStep3 = () => (
    <div className="bg-white p-8 rounded-xl shadow-sm border border-blue-100 animate-in fade-in slide-in-from-right-4 duration-300">
      <div className="flex items-center justify-between mb-6">
        <div>
           <h2 className="text-2xl font-serif font-bold text-gray-900">Contextual Assets</h2>
           <p className="text-gray-500 mt-1">Optional: Upload diagrams, primary sources, or reference photos.</p>
        </div>
        <div className="text-right">
          <Button variant="outline" onClick={triggerUpload}>
            <Upload className="w-4 h-4" /> Upload
          </Button>
        </div>
      </div>
      
      <input
        type="file"
        ref={fileInputRef}
        className="hidden"
        multiple
        accept="image/*"
        onChange={handleFileChange}
      />

      {state.images.length === 0 ? (
        <div 
          onClick={triggerUpload}
          className="border-2 border-dashed border-gray-300 rounded-lg h-64 flex flex-col items-center justify-center text-gray-400 cursor-pointer hover:bg-gray-50 transition-colors"
        >
          <Sparkles className="w-12 h-12 mb-3 text-blue-500" />
          <span className="font-medium text-gray-900">AI Context Generation</span>
          <span className="text-sm mt-2 text-gray-500 max-w-sm text-center">
            The AI will generate academic diagrams, historical recreations, or scientific illustrations based on the syllabus.
          </span>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 max-h-[400px] overflow-y-auto pr-2">
          {state.images.map((img, idx) => (
            <div key={idx} className="relative group aspect-square rounded-lg overflow-hidden shadow-sm">
              <img src={img.previewUrl} alt="upload" className="w-full h-full object-cover" />
              <button
                onClick={() => removeMedia(idx)}
                className="absolute top-2 right-2 bg-white text-red-500 rounded-full p-1.5 opacity-0 group-hover:opacity-100 transition-opacity shadow-sm hover:bg-red-50"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="flex justify-between mt-8">
         <Button variant="secondary" onClick={() => setStep(2)}>
            <ArrowLeft className="w-4 h-4" /> Back
         </Button>
         <Button onClick={handleGenerateBlueprint} isLoading={state.isGeneratingPlan}>
            <Layers className="w-4 h-4" /> Compile Course
         </Button>
      </div>
    </div>
  );

  const renderStep4 = () => {
    if (!state.layout) return null;
    
    const activeModule = state.layout.modules[activeModuleIndex];
    const activeSection = activeModule?.sections[activeSectionIndex];
    
    return (
      <div className="max-w-7xl mx-auto animate-in zoom-in-95 duration-500 h-[calc(100vh-140px)] flex gap-6">
          
          {/* SIDEBAR NAVIGATION */}
          <div className="w-80 shrink-0 bg-white rounded-xl shadow-lg border border-gray-100 flex flex-col overflow-hidden">
             <div className="p-4 border-b border-gray-100 bg-blue-50">
                <h3 className="font-serif font-bold text-gray-900">{state.layout.metadata.title}</h3>
                <p className="text-xs text-blue-700 mt-1 uppercase tracking-wider">{state.layout.metadata.difficulty_level}</p>
             </div>
             
             <div className="flex-1 overflow-y-auto p-2 space-y-4">
               {state.layout.modules.map((mod, mIdx) => (
                 <div key={mIdx}>
                    <div className="px-3 py-2 text-xs font-bold text-blue-600 uppercase tracking-widest sticky top-0 bg-white z-10 flex items-center justify-between">
                       <span>Chapter {mod.module_number}</span>
                       <GraduationCap className="w-3 h-3 opacity-50" />
                    </div>
                    <div className="space-y-1">
                      {mod.sections.map((section, sIdx) => {
                        const isActive = mIdx === activeModuleIndex && sIdx === activeSectionIndex;
                        const hasContent = section.content_blocks?.length > 0;
                        
                        return (
                          <button
                            key={sIdx}
                            onClick={() => { setActiveModuleIndex(mIdx); setActiveSectionIndex(sIdx); }}
                            className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-all flex items-center justify-between group ${
                              isActive 
                                ? 'bg-blue-600 text-white shadow-md' 
                                : 'hover:bg-gray-100 text-gray-600'
                            }`}
                          >
                            <span className="truncate font-serif">{section.title}</span>
                            {hasContent ? (
                              <CheckCircle2 className={`w-3 h-3 ${isActive ? 'text-blue-200' : 'text-green-500'}`} />
                            ) : (
                              <div className={`w-2 h-2 rounded-full ${isActive ? 'bg-blue-400' : 'bg-gray-200'}`} />
                            )}
                          </button>
                        );
                      })}
                    </div>
                 </div>
               ))}
             </div>

             <div className="p-4 border-t border-gray-100 bg-gray-50 flex flex-col gap-2">
                {/* Export Progress Indicator */}
                {exportProgress && (
                  <div className="mb-3 p-3 bg-blue-50 border border-blue-200 rounded-lg">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-xs font-medium text-blue-900">
                        {exportProgress.stage === 'rendering' && '🔄 Rendering sections...'}
                        {exportProgress.stage === 'validating' && '✓ Validating content...'}
                        {exportProgress.stage === 'printing' && '🖨️ Opening print dialog...'}
                        {exportProgress.stage === 'preparing' && '⚙️ Preparing export...'}
                        {exportProgress.stage === 'complete' && '✅ Export complete!'}
                        {!exportProgress.stage && 'Processing...'}
                      </span>
                      <span className="text-xs font-bold text-blue-700">
                        {exportProgress.percentage}%
                      </span>
                    </div>
                    <div className="w-full bg-blue-200 rounded-full h-2 mb-1">
                      <div 
                        className="bg-blue-600 h-2 rounded-full transition-all duration-300"
                        style={{ width: `${exportProgress.percentage}%` }}
                      />
                    </div>
                    <p className="text-xs text-blue-700 mt-1">
                      {exportProgress.message}
                      {exportProgress.current > 0 && exportProgress.total > 0 && (
                        <span className="ml-2 text-blue-600">
                          ({exportProgress.current}/{exportProgress.total} sections)
                        </span>
                      )}
                    </p>
                    {exportStats && exportStats.endTime && (
                      <p className="text-xs text-blue-600 mt-1">
                        Duration: {((exportStats.endTime - exportStats.startTime) / 1000).toFixed(1)}s
                        {exportStats.errors > 0 && (
                          <span className="ml-2 text-orange-600">
                            • {exportStats.errors} error(s)
                          </span>
                        )}
                      </p>
                    )}
                  </div>
                )}

                <Button 
                    onClick={handleExportPDF} 
                    disabled={isExporting}
                    isLoading={isExporting}
                    className="w-full text-xs h-9 bg-gray-900"
                >
                    <Download className="w-3 h-3" /> {isExporting ? 'Exporting...' : 'Export PDF'}
                </Button>
                <Button 
                    variant="outline"
                    onClick={() => setStep(1)} 
                    className="w-full text-xs h-9"
                >
                    Back to Blueprint
                </Button>
                <Button 
                    variant="outline"
                    onClick={handleResetApp}
                    className="w-full text-xs h-9 text-red-600 border-red-300 hover:bg-red-50 hover:border-red-400"
                >
                    <RotateCcw className="w-3 h-3 mr-2" /> Reset App
                </Button>
             </div>
          </div>

          {/* MAIN CONTENT AREA */}
          <div className="flex-1 flex flex-col gap-4 h-full">
             
             {/* Toolbar */}
             <div className="bg-white p-4 rounded-xl shadow-sm border border-gray-100 flex items-center justify-between shrink-0">
                <div className="flex items-center gap-2">
                   <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded text-xs font-bold uppercase">
                      Chapter {activeModule.module_number}
                   </span>
                   <span className="text-gray-400 text-sm">/</span>
                   <span className="font-bold text-gray-900 text-sm font-serif">{activeSection.title}</span>
                </div>

                <div className="flex gap-2">
                  {isGeneratingSection && (
                    <div className="flex items-center gap-2 text-blue-600 text-sm font-bold bg-blue-50 px-4 py-2 rounded-lg animate-pulse">
                       <RefreshCw className="w-4 h-4 animate-spin" />
                       Formatting Content...
                    </div>
                  )}

                  {!isGeneratingSection && (
                    <>
                      <Button 
                        variant="secondary"
                        onClick={() => handleGenerateSection(activeModuleIndex, activeSectionIndex)}
                        className="h-9 text-xs"
                      >
                        <RefreshCw className="w-3 h-3" /> Regenerate
                      </Button>
                      <Button 
                        onClick={handleApproveAndNext}
                        className="bg-green-600 hover:bg-green-700 h-9 text-xs"
                      >
                        Next Chapter <ChevronRight className="w-3 h-3" />
                      </Button>
                    </>
                  )}
                </div>
             </div>

             {/* Viewport */}
             <div className="flex-1 overflow-y-auto bg-gray-100 rounded-xl p-8 border border-gray-200 flex justify-center">
                 {activeSection ? (
                    <div className="transition-all">
                        <LessonRenderer 
                          key={`${activeModuleIndex}-${activeSectionIndex}`} 
                          section={activeSection} 
                          moduleTitle={activeModule.title}
                          isLoading={isGeneratingSection}
                        />
                    </div>
                 ) : (
                    <div className="flex items-center justify-center text-gray-400">Select a section</div>
                 )}
             </div>

          </div>
      </div>
    );
  };

  return (
    <div className="max-w-full mx-auto px-6 h-full">
      {step < 4 && (
        <div className="max-w-6xl mx-auto mb-12">
            <div className="flex justify-between items-center relative max-w-3xl mx-auto">
                <div className="absolute top-1/2 left-0 right-0 h-0.5 bg-gray-100 -z-10" />
                {STEPS.map((s) => {
                    const isActive = step === s.id;
                    const isCompleted = step > s.id;
                    return (
                        <div key={s.id} className="flex flex-col items-center bg-transparent group cursor-default">
                            <div 
                                className={`w-12 h-12 rounded-2xl flex items-center justify-center border-2 transition-all duration-500 shadow-sm ${
                                    isActive ? 'bg-blue-600 border-blue-600 text-white scale-110 shadow-blue-200' : 
                                    isCompleted ? 'bg-emerald-500 border-emerald-500 text-white' : 
                                    'bg-white border-gray-200 text-gray-400'
                                }`}
                            >
                                {isCompleted ? <CheckCircle2 className="w-6 h-6" /> : <s.icon className="w-5 h-5" />}
                            </div>
                            <span className={`mt-3 text-xs font-bold uppercase tracking-wider transition-colors ${isActive ? 'text-blue-900' : 'text-gray-400'}`}>
                                {s.title}
                            </span>
                        </div>
                    );
                })}
            </div>
        </div>
      )}

      <div className={step === 4 ? "h-full" : "min-h-[600px] mb-20 max-w-6xl mx-auto"}>
        {step === 1 && renderStep1()}
        {step === 2 && renderStep2()}
        {step === 3 && renderStep3()}
        {step === 4 && renderStep4()}
      </div>
    </div>
  );
};


