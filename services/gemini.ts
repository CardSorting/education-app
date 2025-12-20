
import { GoogleGenAI, Part } from "@google/genai";
import { MODEL_NAMES } from "../constants";
import { ImageAttachment } from "../types";
import { cleanBase64 } from "../lib/file-utils";
import { AsyncQueue } from "../lib/queue";

// Initialize a queue for image generation tasks to ensure sequential processing
const imageQueue = new AsyncQueue(1);

// Backend API endpoint for image generation (proxy to Replicate)
// Defaults to localhost:3001 for development
const API_BASE_URL = (import.meta as any).env?.VITE_API_BASE_URL || 'http://localhost:3001';

// Helper for exponential backoff retries to handle transient errors or timeouts
const withRetry = async <T>(fn: () => Promise<T>, retries = 2, delay = 2000): Promise<T> => {
  try {
    return await fn();
  } catch (error: any) {
    if (retries > 0) {
      console.warn(`Replicate API Request failed. Retrying in ${delay}ms...`, error.message);
      await new Promise(resolve => setTimeout(resolve, delay));
      return withRetry(fn, retries - 1, delay * 2);
    }
    throw error;
  }
};

/**
 * GENERIC LAYOUT GENERATOR
 * Handles structured content generation by accepting dynamic schemas and prompts.
 */
export const generateStructuredLayout = async <T>(
  transcript: string,
  images: ImageAttachment[],
  systemInstruction: string,
  schema: any,
  contextLabel: string = "CONTENT"
): Promise<T> => {
  if (!process.env.API_KEY) throw new Error("API Key is missing");

  // Log transcript length for debugging
  const transcriptLength = transcript.length;
  console.log(`[generateStructuredLayout] Processing transcript: ${transcriptLength.toLocaleString()} characters`);
  
  if (transcriptLength > 100000) {
    console.warn(`[generateStructuredLayout] Very long transcript (${transcriptLength.toLocaleString()} chars). This may take longer to process.`);
  }

  return withRetry(async () => {
    const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
    
    const imageParts: Part[] = images.map((img) => ({
      inlineData: {
        data: cleanBase64(img.base64),
        mimeType: img.mimeType,
      },
    }));

    const textPart: Part = {
      text: `${contextLabel}:\n${transcript}\n\nPlease generate the JSON layout plan.`,
    };

    const response = await ai.models.generateContent({
      model: MODEL_NAMES.COMPLEX_TASK,
      contents: {
        role: 'user',
        parts: [...imageParts, textPart],
      },
      config: {
        systemInstruction: systemInstruction,
        responseMimeType: "application/json",
        responseSchema: schema
      },
    });

    if (response.text) {
      // Sanitize: Remove markdown code blocks if present
      const jsonString = response.text.replace(/```json\n?|```/g, '').trim();
      try {
        return JSON.parse(jsonString) as T;
      } catch (e) {
        console.error("JSON Parse Error", e);
        throw new Error("Received malformed JSON from AI");
      }
    }
    
    throw new Error("Failed to generate layout plan");
  });
};

/**
 * GENERIC VISUAL ASSET GENERATOR
 * Handles image generation for educational content using Replicate FLUX.2 [max].
 * Uses backend API proxy to avoid CORS issues.
 */
export const generateVisualAsset = async (
  prompt: string,
  styleModifier: string = "",
  aspectRatio: '1:1' | '3:4' | '4:3' | '16:9' | '9:16' = '1:1'
): Promise<string> => {
  // Queue image generation to prevent overwhelming the model/browser
  return imageQueue.add(() => withRetry(async () => {
    // Combine specific prompt with style modifier
    const fullPrompt = styleModifier ? `${prompt}. ${styleModifier}` : prompt;

    // Map aspect ratios to Replicate format
    const aspectRatioMap: Record<string, string> = {
      '1:1': '1:1',
      '3:4': '3:4',
      '4:3': '4:3',
      '16:9': '16:9',
      '9:16': '9:16',
    };

    const replicateAspectRatio = aspectRatioMap[aspectRatio] || '1:1';

    // Call backend API to generate image using Replicate FLUX.2 [max]
    const response = await fetch(`${API_BASE_URL}/api/generate-image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: fullPrompt,
        aspectRatio: replicateAspectRatio,
        resolution: "1 MP",
        outputFormat: "webp",
        outputQuality: 80,
        safetyTolerance: 2,
      }),
    });

    if (!response.ok) {
      let errorData;
      try {
        errorData = await response.json();
      } catch (e) {
        errorData = { error: `HTTP ${response.status}: ${response.statusText}` };
      }
      const errorMessage = errorData.error || errorData.message || `HTTP error! status: ${response.status}`;
      console.error('[generateVisualAsset] API error:', errorMessage, errorData);
      throw new Error(errorMessage);
    }

    const data = await response.json();
    
    // Log the response for debugging
    if (!data.imageUrl) {
      console.error('[generateVisualAsset] Response missing imageUrl:', JSON.stringify(data));
    }
    
    const imageUrl = data.imageUrl;

    if (!imageUrl || typeof imageUrl !== 'string') {
      console.error('[generateVisualAsset] Invalid imageUrl:', imageUrl, 'Type:', typeof imageUrl);
      throw new Error(`No image URL returned from API. Response: ${JSON.stringify(data)}`);
    }

    // Fetch the image from the URL and convert to data URL for compatibility
    const imageResponse = await fetch(imageUrl);
    if (!imageResponse.ok) {
      throw new Error(`Failed to fetch generated image: ${imageResponse.statusText}`);
    }

    const imageBlob = await imageResponse.blob();
    const imageArrayBuffer = await imageBlob.arrayBuffer();
    const imageBase64 = btoa(
      String.fromCharCode(...new Uint8Array(imageArrayBuffer))
    );

    // Determine MIME type from blob or default to webp
    const mimeType = imageBlob.type || 'image/webp';

    return `data:${mimeType};base64,${imageBase64}`;
  }));
};

