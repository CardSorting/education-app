
import { Type } from "@google/genai";
import { PublicationStyle, EducationStyleId } from "../types";
import { buildSystemPrompt } from "./base";

// --- STYLES ---

export const EDUCATION_STYLES: Record<EducationStyleId, PublicationStyle> = {
  textbook: {
    id: 'textbook',
    name: 'Academic Textbook',
    description: 'Structured, authoritative, definition-focused. Classic university layout.',
    visualPreviewColor: 'bg-blue-100',
    systemInstruction: `INSTRUCTIONAL VOICE: Formal, objective, comprehensive.\nSTRUCTURE: Definitions -> Explanations -> Examples.\nVISUALS: Clean diagrams, maps, charts.`,
    imagePromptModifier: "Style: Educational diagram, clean vector lines, white background, textbook illustration, schematic, clear labels."
  },
  socratic: {
    id: 'socratic',
    name: 'Socratic Dialogue',
    description: 'Learning through questioning, conversation, and debate.',
    visualPreviewColor: 'bg-emerald-100',
    systemInstruction: `INSTRUCTIONAL VOICE: Inquisitive, conversational, guiding.\nSTRUCTURE: Dialogue format, Q&A, reflective pauses.\nVISUALS: Character illustrations talking, thought bubbles.`,
    imagePromptModifier: "Style: Classical engraving style illustration, philosophical scene, etching, black and white, highly detailed, white background."
  },
  case_study: {
    id: 'case_study',
    name: 'Case Study',
    description: 'Real-world scenarios, business/law focus, problem-solving.',
    visualPreviewColor: 'bg-slate-200',
    systemInstruction: `INSTRUCTIONAL VOICE: Professional, analytical, scenario-based.\nSTRUCTURE: Situation -> Complication -> Analysis.\nVISUALS: Data charts, corporate photography, document facsimiles.`,
    imagePromptModifier: "Style: Business infographic, data chart, clean professional visualization, corporate colors, white background, presentation quality."
  },
  lab_manual: {
    id: 'lab_manual',
    name: 'Lab / Workshop',
    description: 'Hands-on, step-by-step instructions, safety focus (STEM/Coding).',
    visualPreviewColor: 'bg-orange-100',
    systemInstruction: `INSTRUCTIONAL VOICE: Imperative, precise, safety-conscious.\nSTRUCTURE: Materials -> Method -> Observation.\nVISUALS: Technical schematics, code snippets, warning icons.`,
    imagePromptModifier: "Style: Technical schematic, blueprint diagram, white background, precise line art, engineering drawing, clear instructional visual."
  },
  visual_guide: {
    id: 'visual_guide',
    name: 'Visual Guide',
    description: 'Image-heavy, minimal text, "DK Witness" style.',
    visualPreviewColor: 'bg-purple-100',
    systemInstruction: `INSTRUCTIONAL VOICE: Concise labels, caption-heavy.\nSTRUCTURE: Central image -> exploded details.\nVISUALS: High-fidelity 3D renders, cross-sections.`,
    imagePromptModifier: "Style: Photorealistic cutaway illustration, 3D render, white background, detailed object isolation, scientific visualization."
  }
};

export const getEducationStyleById = (id: EducationStyleId): PublicationStyle => {
  return EDUCATION_STYLES[id] || EDUCATION_STYLES.textbook;
};

// --- SCHEMAS ---

// 1. BLUEPRINT SCHEMA
export const EDUCATION_BLUEPRINT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    metadata: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING },
        subject: { type: Type.STRING },
        target_audience: { type: Type.STRING },
        difficulty_level: { type: Type.STRING }
      },
      required: ["title", "subject", "target_audience", "difficulty_level"]
    },
    pedagogy: {
      type: Type.OBJECT,
      properties: {
        teaching_method: { type: Type.STRING },
        prerequisites: { type: Type.STRING },
        learning_outcomes: { type: Type.ARRAY, items: { type: Type.STRING } }
      },
      required: ["teaching_method", "learning_outcomes"]
    },
    modules: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          module_number: { type: Type.INTEGER },
          title: { type: Type.STRING },
          description: { type: Type.STRING },
          sections: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                section_number: { type: Type.INTEGER },
                title: { type: Type.STRING },
                learning_goal: { type: Type.STRING }
              },
              required: ["section_number", "title", "learning_goal"]
            }
          }
        },
        required: ["module_number", "title", "sections"]
      }
    }
  },
  required: ["metadata", "pedagogy", "modules"]
};

// 2. SUBSECTION ANALYSIS SCHEMA - for breaking down chapters into logical subsections
export const SUBSECTION_ANALYSIS_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    subsections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { 
            type: Type.STRING,
            description: "A clear, descriptive title for this subsection (e.g., 'Introduction to Quantum Mechanics', 'Historical Context', 'Practical Applications')"
          },
          learning_goal: {
            type: Type.STRING,
            description: "The specific learning objective for this subsection"
          },
          content_summary: {
            type: Type.STRING,
            description: "A brief summary of what content this subsection should cover (used to identify relevant source material)"
          },
          estimated_length: {
            type: Type.STRING,
            enum: ['short', 'medium', 'long'],
            description: "Estimated length: 'short' (1-2 pages), 'medium' (2-4 pages), 'long' (4+ pages)"
          }
        },
        required: ["title", "learning_goal", "content_summary", "estimated_length"]
      }
    }
  },
  required: ["subsections"]
};

// 3. SINGLE SECTION SCHEMA
export const SINGLE_SECTION_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    content_blocks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          block_type: { type: Type.STRING, enum: ['theory', 'example', 'diagram_desc', 'historical_context', 'code_snippet', 'formula', 'critical_thinking'] },
          content: { 
            type: Type.STRING,
            description: "The content text. MUST use Markdown. Keep paragraphs short (max 4-5 sentences). Use Headers (###) to separate ideas within blocks."
          }
        },
        required: ["block_type", "content"]
      }
    },
    activities: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          activity_type: { type: Type.STRING, enum: ['quiz', 'discussion', 'experiment', 'coding_challenge', 'essay_prompt'] },
          instruction: { type: Type.STRING },
          solution_key: { type: Type.STRING }
        },
        required: ["activity_type", "instruction"]
      }
    },
    visual_prompt: {
       type: Type.STRING,
       description: "A detailed description of a specific scientific diagram, chart, or historical illustration that clarifies the text. Do NOT describe a full page of text."
    },
    figure_caption: {
      type: Type.STRING,
      description: "A caption for the generated figure (e.g., 'Figure 1: Diagram showing...')."
    }
  },
  required: ["content_blocks", "activities", "visual_prompt", "figure_caption"]
};

// --- SYSTEM PROMPTS ---

export const getEducationBlueprintSystemPrompt = (styleId: EducationStyleId): string => {
  const style = getEducationStyleById(styleId);
  return buildSystemPrompt(
    "Academic Curriculum Designer",
    [
      "Analyze the subject, audience, and provided source material.",
      "Design a comprehensive curriculum blueprint.",
      "Break down into Chapters (Modules) and specific Sections.",
      "If source material is provided, structure the blueprint to cover that material efficiently."
    ],
    style,
    "Ensure the curriculum follows a logical progression from foundational to advanced."
  );
};

export const getSectionExpansionPrompt = (
  styleId: EducationStyleId, 
  context: string,
  constraints?: { maxCharacters: number; maxWords: number; maxContentBlocks: number; maxParagraphs: number }
): string => {
  const style = getEducationStyleById(styleId);
  
  const constraintInstructions = constraints 
    ? [
        `CRITICAL PAGE SIZE CONSTRAINTS:`,
        `- Maximum total content: ${constraints.maxCharacters.toLocaleString()} characters (approximately ${constraints.maxWords.toLocaleString()} words)`,
        `- Maximum content blocks: ${constraints.maxContentBlocks} blocks`,
        `- Maximum paragraphs: ${constraints.maxParagraphs} paragraphs`,
        `- IMPORTANT: All content MUST fit on a single page. If source material is too long, summarize and condense intelligently.`,
        `- Prioritize clarity and completeness over verbosity. Use concise, well-structured explanations.`,
        `- Each content block should be focused and concise (2-4 sentences per paragraph, max 3-4 paragraphs per block).`
      ]
    : [];
  
  return buildSystemPrompt(
    "Academic Editor & Illustrator",
    [
      "You are an 'Interpreter' for the learner. Your goal is to make dense source material accessible and engaging.",
      "FORMATTING IS CRITICAL: Do NOT output long walls of text. Break content into short paragraphs.",
      "STRUCTURE: Use Markdown headers (###), bold text (**bold**), and bullet lists (-) to structure the 'content'.",
      "BLOCK VARIETY: Interleave 'theory' blocks with 'example' or 'historical_context' blocks to break up the visual flow.",
      "VISUALIZATION: Create a 'visual_prompt' describing a specific diagram/chart that simplifies a concept from the text.",
      ...constraintInstructions
    ],
    style,
    `CONTEXT:\n${context}\n\nBalance the density of the source material with abstract, helpful breakdowns. Keep it readable.${constraints ? `\n\nREMEMBER: All content must fit within ${constraints.maxCharacters.toLocaleString()} characters total. Be concise and comprehensive.` : ''}`
  );
};

export const getSubsectionAnalysisPrompt = (styleId: EducationStyleId, chapterTitle: string, sourceMaterial: string): string => {
  const style = getEducationStyleById(styleId);
  return buildSystemPrompt(
    "Academic Curriculum Analyst",
    [
      "Analyze the provided source material for this chapter.",
      "Identify logical subsections or topics that naturally emerge from the content.",
      "Each subsection should be a coherent, teachable unit that can stand alone.",
      "Consider: natural topic breaks, concept groupings, chronological flow, or thematic organization.",
      "Aim for 3-6 subsections per chapter, depending on content length and complexity."
    ],
    style,
    `CHAPTER: ${chapterTitle}\n\nSOURCE MATERIAL:\n${sourceMaterial}\n\nIdentify distinct subsections that would help learners progress through this chapter systematically.`
  );
};

