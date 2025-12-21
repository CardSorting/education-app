
import { MODEL_NAMES } from "../constants";
import { ImageAttachment } from "../types";
import { AsyncQueue } from "../lib/queue";

// Initialize a queue for image generation tasks to ensure sequential processing
const imageQueue = new AsyncQueue(1);

// Backend API endpoint for image generation (proxy to fal.ai)
// Defaults to Cloud Run URL in production, localhost for development
const API_BASE_URL = (import.meta as any).env?.VITE_API_BASE_URL || 
  ((import.meta as any).env?.MODE === 'production' 
    ? 'https://education-app-server-ko73eq7jya-uc.a.run.app'
    : 'http://localhost:3001');

// Helper for exponential backoff retries to handle transient errors or timeouts
const withRetry = async <T>(fn: () => Promise<T>, retries = 2, delay = 2000): Promise<T> => {
  try {
    return await fn();
  } catch (error: any) {
    if (retries > 0) {
      console.warn(`fal.ai API Request failed. Retrying in ${delay}ms...`, error.message);
      await new Promise(resolve => setTimeout(resolve, delay));
      return withRetry(fn, retries - 1, delay * 2);
    }
    throw error;
  }
};

// Timeout for content generation (5 minutes - longer than image generation)
const CONTENT_GENERATION_TIMEOUT = 5 * 60 * 1000; // 5 minutes

/**
 * GENERIC LAYOUT GENERATOR
 * Handles structured content generation by calling the backend API.
 * This prevents client-side timeouts and keeps API keys secure.
 */
export const generateStructuredLayout = async <T>(
  transcript: string,
  images: ImageAttachment[],
  systemInstruction: string,
  schema: any,
  contextLabel: string = "CONTENT"
): Promise<T> => {
  // Log transcript length for debugging
  const transcriptLength = transcript.length;
  console.log(`[generateStructuredLayout] Processing transcript: ${transcriptLength.toLocaleString()} characters`);
  
  if (transcriptLength > 100000) {
    console.warn(`[generateStructuredLayout] Very long transcript (${transcriptLength.toLocaleString()} chars). This may take longer to process.`);
  }

  return withRetry(async () => {
    console.log('[generateStructuredLayout] Calling backend API for content generation...');

    // Call backend API to generate content
    let response: Response;
    try {
      response = await fetchWithTimeout(
        `${API_BASE_URL}/api/generate-content`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            transcript,
            images: images.map(img => ({
              base64: img.base64,
              mimeType: img.mimeType,
            })),
            systemInstruction,
            schema,
            contextLabel,
            model: MODEL_NAMES.COMPLEX_TASK,
          }),
        },
        CONTENT_GENERATION_TIMEOUT
      );
    } catch (error: any) {
      // Handle network errors, timeouts, and aborted requests
      if (error.name === 'AbortError' || error.message?.includes('aborted')) {
        console.warn('[generateStructuredLayout] Request was aborted');
        throw new Error('Content generation request was cancelled.');
      }
      if (error.message?.includes('timeout')) {
        console.error('[generateStructuredLayout] Request timed out');
        throw new Error('Content generation timed out. The server may still be processing the request.');
      }
      throw error;
    }

    if (!response.ok) {
      let errorData;
      try {
        errorData = await response.json();
      } catch (e) {
        errorData = { error: `HTTP ${response.status}: ${response.statusText}` };
      }
      const errorMessage = errorData.error || errorData.message || `HTTP error! status: ${response.status}`;
      console.error('[generateStructuredLayout] API error:', errorMessage, errorData);
      throw new Error(errorMessage);
    }

    const data = await response.json();
    
    if (!data.content) {
      console.error('[generateStructuredLayout] Response missing content:', JSON.stringify(data));
      throw new Error('No content returned from API');
    }
    
    console.log('[generateStructuredLayout] Content generated successfully');
    return data.content as T;
  });
};

// Timeout for image generation (10 minutes to allow for server's 9 minute max wait time + buffer)
const IMAGE_GENERATION_TIMEOUT = 10 * 60 * 1000; // 10 minutes
// Timeout for fetching the generated image
const IMAGE_FETCH_TIMEOUT = 30 * 1000; // 30 seconds

/**
 * Helper to create a fetch with timeout and optional abort signal
 */
async function fetchWithTimeout(
  url: string,
  options: RequestInit,
  timeout: number,
  abortSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeout);

  // Combine abort signals if provided
  let onAbort: (() => void) | null = null;
  if (abortSignal) {
    // If the external signal is already aborted, abort immediately
    if (abortSignal.aborted) {
      clearTimeout(timeoutId);
      throw new Error('Request was aborted');
    }
    
    // Listen to external abort signal and abort our controller when it fires
    onAbort = () => {
      clearTimeout(timeoutId);
      controller.abort();
    };
    abortSignal.addEventListener('abort', onAbort);
  }

  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);
    if (abortSignal && onAbort) {
      abortSignal.removeEventListener('abort', onAbort);
    }
    return response;
  } catch (error: any) {
    clearTimeout(timeoutId);
    if (abortSignal && onAbort) {
      abortSignal.removeEventListener('abort', onAbort);
    }
    if (error.name === 'AbortError' || controller.signal.aborted) {
      if (abortSignal?.aborted) {
        throw new Error('Request was aborted');
      }
      throw new Error(`Request timeout after ${timeout}ms`);
    }
    throw error;
  }
}

/**
 * GENERIC VISUAL ASSET GENERATOR
 * Handles image generation for educational content using fal.ai Nano Banana Pro.
 * Uses backend API proxy to avoid CORS issues.
 */
export const generateVisualAsset = async (
  prompt: string,
  styleModifier: string = "",
  aspectRatio: '1:1' | '3:4' | '4:3' | '16:9' | '9:16' = '1:1',
  abortSignal?: AbortSignal
): Promise<string> => {
  // Queue image generation to prevent overwhelming the model/browser
  return imageQueue.add(() => withRetry(async () => {
    // Combine specific prompt with style modifier
    const fullPrompt = styleModifier ? `${prompt}. ${styleModifier}` : prompt;

    // Map aspect ratios to fal.ai format
    const aspectRatioMap: Record<string, string> = {
      '1:1': '1:1',
      '3:4': '3:4',
      '4:3': '4:3',
      '16:9': '16:9',
      '9:16': '9:16',
    };

    const falAspectRatio = aspectRatioMap[aspectRatio] || '1:1';

    console.log('[generateVisualAsset] Starting image generation request...');

    // Call backend API to generate image using fal.ai nano-banana-pro
    // Use timeout to prevent hanging indefinitely
    let response: Response;
    try {
      // Check if already aborted before making request
      if (abortSignal?.aborted) {
        throw new Error('Request was aborted');
      }
      
      response = await fetchWithTimeout(
        `${API_BASE_URL}/api/generate-image`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            prompt: fullPrompt,
            aspectRatio: falAspectRatio,
            outputFormat: "webp",
          }),
        },
        IMAGE_GENERATION_TIMEOUT,
        abortSignal
      );
    } catch (error: any) {
      // Handle network errors, timeouts, and aborted requests
      if (error.name === 'AbortError' || error.message?.includes('aborted') || abortSignal?.aborted) {
        console.warn('[generateVisualAsset] Request was aborted');
        throw new Error('Image generation request was cancelled');
      }
      if (error.message?.includes('timeout')) {
        console.error('[generateVisualAsset] Request timed out');
        throw new Error('Image generation timed out. The server may still be processing the request.');
      }
      // Re-throw other errors
      throw error;
    }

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

    console.log('[generateVisualAsset] Image generated, fetching from URL...');

    // Check if aborted before fetching image
    if (abortSignal?.aborted) {
      throw new Error('Request was aborted');
    }

    // Fetch the image from the URL and convert to data URL for compatibility
    // Use timeout for image fetch as well
    const imageResponse = await fetchWithTimeout(imageUrl, {}, IMAGE_FETCH_TIMEOUT, abortSignal);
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

    console.log('[generateVisualAsset] Image successfully converted to data URL');
    return `data:${mimeType};base64,${imageBase64}`;
  }));
};

