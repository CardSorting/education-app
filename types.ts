
// ==========================================
// SHARED CORE TYPES
// ==========================================

export type StyleId = string;
export type UrlString = string;
export type Base64String = string;

export interface PublicationStyle {
  id: StyleId;
  name: string;
  description: string;
  visualPreviewColor: string;
  systemInstruction: string;
  imagePromptModifier: string;
}

export interface ImageAttachment {
  file: File;
  previewUrl: UrlString;
  base64: Base64String;
  mimeType: string;
}

/**
 * Generic State for all Generative Tools
 */
export interface GeneratorState<TArtifact, TStyleId extends string> {
  transcript: string;
  images: ImageAttachment[];
  selectedStyleId: TStyleId;
  isGeneratingPlan: boolean;
  layout: TArtifact | null;
  error: string | null;
}

export interface BaseArtifact<TMeta> {
  metadata: TMeta;
}

// ==========================================
// DOMAIN: ACADEMIC / EDUCATION
// ==========================================

export type EducationStyleId = 'textbook' | 'socratic' | 'case_study' | 'lab_manual' | 'visual_guide';

export interface EducationContentBlock {
  block_type: 'theory' | 'example' | 'diagram_desc' | 'historical_context' | 'code_snippet' | 'formula' | 'critical_thinking';
  content: string;
}

export interface EducationActivity {
  activity_type: 'quiz' | 'discussion' | 'experiment' | 'coding_challenge' | 'essay_prompt';
  instruction: string;
  solution_key?: string;
}

export interface EducationSection {
  section_number: number;
  title: string;
  learning_goal: string;
  content_blocks: EducationContentBlock[];
  activities: EducationActivity[];
  layout_description?: string; // For image generation
  figure_caption?: string;
  generatedImageUrl?: UrlString;
  isGeneratingImage?: boolean;
  content_summary?: string; // Summary of what content this subsection should cover (for focused generation)
}

export interface EducationModule {
  module_number: number;
  title: string;
  description: string;
  sections: EducationSection[];
}

export interface EducationMetadata {
  title: string;
  subject: string;
  target_audience: string;
  difficulty_level: string;
}

export interface EducationArtifact extends BaseArtifact<EducationMetadata> {
  course_overview: string;
  modules: EducationModule[];
}

export type EducationState = GeneratorState<EducationArtifact, EducationStyleId>;

