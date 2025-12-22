import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { v4 as uuidv4 } from 'uuid';
import { GoogleGenAI, Part } from '@google/genai';
import { writeFile } from 'fs/promises';

// Load environment variables
dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || '3001', 10);

// Constants
const MAX_PROMPT_LENGTH = 5000;
const MIN_PROMPT_LENGTH = 10;
const MAX_WAIT_TIME = 5 * 60 * 1000; // 5 minutes
const INITIAL_POLL_INTERVAL = 1000; // 1 second
const MAX_POLL_INTERVAL = 5000; // 5 seconds
const POLL_BACKOFF_MULTIPLIER = 1.5;
const MAX_RETRIES = 3; // Maximum retries for API calls
const RETRY_DELAY = 1000; // Initial retry delay in ms
const CONNECTION_TIMEOUT = 30000; // 30 seconds for connection timeout
const MAX_POLL_RETRIES = 5; // Maximum retries for polling failures

// Valid aspect ratios
const VALID_ASPECT_RATIOS = ['1:1', '3:4', '4:3', '16:9', '9:16'] as const;
type AspectRatio = typeof VALID_ASPECT_RATIOS[number];

// Valid resolutions
const VALID_RESOLUTIONS = ['0.5 MP', '1 MP', '2 MP', '4 MP'] as const;
type Resolution = typeof VALID_RESOLUTIONS[number];

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Request logging middleware
app.use((req, res, next) => {
  const requestId = uuidv4();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-ID', requestId);
  console.log(`[${requestId}] ${req.method} ${req.path}`);
  next();
});

// Initialize Google GenAI client
const MODEL_NAMES = {
  COMPLEX_TASK: 'gemini-3-pro-preview',
  IMAGE_EDITING: 'gemini-2.5-flash-image',
  IMAGE_ANALYSIS: 'gemini-3-pro-preview',
  IMAGE_GENERATION: 'gemini-2.5-flash-image', // Updated to use the requested model
  IMAGE_GENERATION_PRO: 'gemini-3-pro-image-preview',
};

// Helper to clean base64 data URLs
function cleanBase64(base64: string): string {
  return base64.replace(/^data:image\/\w+;base64,/, "");
}

// Utility functions
function cleanPrompt(prompt: string): string {
  return prompt
    .replace(/\n\s*Style:\s*/g, ' ') // Remove duplicate "Style:" markers
    .replace(/\n\s*Caption:\s*/g, ' ') // Remove duplicate "Caption:" markers
    .replace(/\n\s*Subject:\s*/g, ' ') // Remove duplicate "Subject:" markers
    .replace(/\s{2,}/g, ' ') // Replace multiple spaces with single space
    .replace(/\n+/g, ' ') // Replace newlines with spaces
    .trim();
}

function validatePrompt(prompt: string): { valid: boolean; error?: string } {
  if (!prompt || typeof prompt !== 'string') {
    return { valid: false, error: 'Prompt must be a non-empty string' };
  }

  const trimmed = prompt.trim();
  if (trimmed.length < MIN_PROMPT_LENGTH) {
    return { valid: false, error: `Prompt must be at least ${MIN_PROMPT_LENGTH} characters` };
  }

  if (trimmed.length > MAX_PROMPT_LENGTH) {
    return { valid: false, error: `Prompt must be no more than ${MAX_PROMPT_LENGTH} characters` };
  }

  return { valid: true };
}

function validateAspectRatio(ratio: string): ratio is AspectRatio {
  return VALID_ASPECT_RATIOS.includes(ratio as AspectRatio);
}

function validateResolution(resolution: string): resolution is Resolution {
  return VALID_RESOLUTIONS.includes(resolution as Resolution);
}



// Retry utility with exponential backoff
async function withRetry<T>(
  fn: () => Promise<T>,
  maxRetries: number = MAX_RETRIES,
  delay: number = RETRY_DELAY,
  requestId: string = 'unknown'
): Promise<T> {
  let lastError: any;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;
      const errorMessage = error?.message || String(error);

      // Don't retry on certain errors
      if (
        errorMessage.includes('validation') ||
        errorMessage.includes('invalid') ||
        errorMessage.includes('authentication') ||
        errorMessage.includes('unauthorized') ||
        errorMessage.includes('forbidden') ||
        errorMessage.includes('not found') ||
        (error?.status && error.status >= 400 && error.status < 500)
      ) {
        throw error;
      }

      // If this was the last attempt, throw the error
      if (attempt === maxRetries) {
        break;
      }

      const retryDelay = delay * Math.pow(2, attempt);
      console.warn(
        `[${requestId}] Attempt ${attempt + 1}/${maxRetries + 1} failed: ${errorMessage}. Retrying in ${retryDelay}ms...`
      );
      await new Promise(resolve => setTimeout(resolve, retryDelay));
    }
  }

  throw lastError;
}

// Validate URL format
function isValidUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return ['http:', 'https:'].includes(parsed.protocol);
  } catch {
    return false;
  }
}

// Recursively search for URL strings in nested objects/arrays
function findUrlInObject(obj: any, visited = new Set()): string | null {
  if (obj === null || obj === undefined) {
    return null;
  }

  // Prevent circular references
  if (typeof obj === 'object' && visited.has(obj)) {
    return null;
  }
  if (typeof obj === 'object') {
    visited.add(obj);
  }

  // If it's a string, check if it's a valid URL
  if (typeof obj === 'string') {
    if (isValidUrl(obj)) {
      return obj;
    }
    return null;
  }

  // If it's an array, check each element
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const url = findUrlInObject(item, visited);
      if (url) return url;
    }
    return null;
  }

  // If it's an object, check all properties
  if (typeof obj === 'object') {
    // Check common URL property names first
    const urlKeys = ['output', 'url', 'image', 'imageUrl', 'file', 'fileUrl', 'image_url', 'file_url'];
    for (const key of urlKeys) {
      if (key in obj) {
        const url = findUrlInObject(obj[key], visited);
        if (url) return url;
      }
    }

    // Then check all other properties
    for (const key in obj) {
      if (!urlKeys.includes(key) && obj.hasOwnProperty(key)) {
        const url = findUrlInObject(obj[key], visited);
        if (url) return url;
      }
    }
  }

  return null;
}

// Check if error is a network/connection error
function isNetworkError(error: any): boolean {
  const message = error?.message?.toLowerCase() || '';
  return (
    message.includes('network') ||
    message.includes('timeout') ||
    message.includes('econnreset') ||
    message.includes('enotfound') ||
    message.includes('econnrefused') ||
    message.includes('fetch failed') ||
    error?.code === 'ETIMEDOUT' ||
    error?.code === 'ECONNRESET' ||
    error?.code === 'ENOTFOUND' ||
    error?.code === 'ECONNREFUSED'
  );
}

// Check if error is a rate limit error
function isRateLimitError(error: any): boolean {
  const message = error?.message?.toLowerCase() || '';
  const status = error?.status || error?.statusCode;
  return (
    status === 429 ||
    message.includes('rate limit') ||
    message.includes('too many requests') ||
    message.includes('quota')
  );
}



// Health check endpoint
app.get('/health', (req, res) => {
  const hasGeminiKey = !!(process.env.API_KEY || process.env.GEMINI_API_KEY);
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    geminiApiKeyConfigured: hasGeminiKey,
    uptime: process.uptime()
  });
});

// Content generation endpoint
app.post('/api/generate-content', async (req, res) => {
  const requestId = (req as any).requestId || 'unknown';
  const startTime = Date.now();

  // Handle client disconnection
  let clientDisconnected = false;
  req.on('close', () => {
    if (!res.headersSent) {
      clientDisconnected = true;
      console.warn(`[${requestId}] Client disconnected before response`);
    }
  });

  req.on('aborted', () => {
    if (!res.headersSent) {
      clientDisconnected = true;
      console.warn(`[${requestId}] Client aborted request`);
    }
  });

  try {
    const { transcript, images, systemInstruction, schema, contextLabel, model } = req.body;

    // Validate API key
    const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error(`[${requestId}] Gemini API key not configured`);
      return res.status(500).json({
        error: 'Gemini API key is not configured',
        requestId
      });
    }

    // Validate required fields
    if (!transcript) {
      return res.status(400).json({
        error: 'Transcript is required',
        requestId
      });
    }

    if (!systemInstruction) {
      return res.status(400).json({
        error: 'System instruction is required',
        requestId
      });
    }

    if (!schema) {
      return res.status(400).json({
        error: 'Schema is required',
        requestId
      });
    }

    const transcriptLength = transcript.length;
    console.log(`[${requestId}] Starting content generation`);
    console.log(`[${requestId}] Transcript length: ${transcriptLength.toLocaleString()} characters`);

    if (transcriptLength > 100000) {
      console.warn(`[${requestId}] Very long transcript (${transcriptLength.toLocaleString()} chars). This may take longer to process.`);
    }

    // Initialize Google GenAI
    const ai = new GoogleGenAI({ apiKey });

    // Process images
    const imageParts: Part[] = (images || []).map((img: any) => ({
      inlineData: {
        data: cleanBase64(img.base64),
        mimeType: img.mimeType || 'image/jpeg',
      },
    }));

    const textPart: Part = {
      text: `${contextLabel || 'CONTENT'}:\n${transcript}\n\nPlease generate the JSON layout plan.`,
    };

    // Generate content
    const response = await ai.models.generateContent({
      model: model || MODEL_NAMES.COMPLEX_TASK,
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

    if (!response.text) {
      console.error(`[${requestId}] No text in response`);
      return res.status(500).json({
        error: 'Failed to generate content - no response text',
        requestId
      });
    }

    // Sanitize: Remove markdown code blocks if present
    const jsonString = response.text.replace(/```json\n?|```/g, '').trim();

    let parsedContent;
    try {
      parsedContent = JSON.parse(jsonString);
    } catch (e) {
      console.error(`[${requestId}] JSON Parse Error:`, e);
      console.error(`[${requestId}] Response text (first 500 chars):`, jsonString.substring(0, 500));
      return res.status(500).json({
        error: 'Received malformed JSON from AI',
        requestId,
        details: e instanceof Error ? e.message : 'Unknown parse error'
      });
    }

    const duration = Date.now() - startTime;
    console.log(`[${requestId}] Successfully generated content in ${duration}ms`);

    // Try to send response even if client disconnected
    if (!res.headersSent) {
      if (clientDisconnected) {
        console.warn(`[${requestId}] Client was disconnected, but attempting to send response anyway`);
      }
      res.json({
        content: parsedContent,
        requestId,
        duration: `${duration}ms`
      });
    }
  } catch (error: any) {
    const duration = Date.now() - startTime;
    const requestId = (req as any).requestId || 'unknown';

    const errorDetails = {
      message: error?.message || 'Unknown error',
      stack: process.env.NODE_ENV === 'development' ? error?.stack : undefined,
      name: error?.name,
      code: error?.code,
      status: error?.status || error?.statusCode
    };

    console.error(`[${requestId}] Content generation error after ${duration}ms:`, errorDetails);

    // Don't send response if client already disconnected
    if (clientDisconnected || res.headersSent) {
      console.warn(`[${requestId}] Client disconnected or response already sent, skipping error response`);
      return;
    }

    let statusCode = 500;
    let errorMessage = error?.message || 'Unknown error';

    if (error?.message?.includes('API key') || error?.message?.includes('authentication')) {
      statusCode = 401;
      errorMessage = 'API authentication failed';
    } else if (error?.message?.includes('quota') || error?.message?.includes('rate limit')) {
      statusCode = 429;
      errorMessage = 'Rate limit exceeded. Please try again later.';
    } else if (error?.message?.includes('timeout')) {
      statusCode = 504;
      errorMessage = 'Request timed out. Please try again.';
    }

    const response: any = {
      error: 'Failed to generate content',
      message: errorMessage,
      requestId,
      duration: `${duration}ms`
    };

    if (process.env.NODE_ENV === 'development') {
      response.details = errorDetails;
    }

    res.status(statusCode).json(response);
  }
});

// Image generation endpoint
app.post('/api/generate-image', async (req, res) => {
  const requestId = (req as any).requestId || 'unknown';
  const startTime = Date.now();

  // Handle client disconnection
  let clientDisconnected = false;
  req.on('close', () => {
    if (!res.headersSent) {
      clientDisconnected = true;
      console.warn(`[${requestId}] Client disconnected before response (likely due to HMR, navigation, or page reload)`);
    }
  });

  // Also handle client abort
  req.on('aborted', () => {
    if (!res.headersSent) {
      clientDisconnected = true;
      console.warn(`[${requestId}] Client aborted request`);
    }
  });

  try {
    const { prompt, aspectRatio, outputFormat } = req.body;

    // Validate API key
    const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      console.error(`[${requestId}] Gemini API key not configured`);
      return res.status(500).json({
        error: 'Gemini API key is not configured',
        requestId
      });
    }

    // Validate prompt
    if (!prompt) {
      return res.status(400).json({
        error: 'Prompt is required',
        requestId
      });
    }

    const promptValidation = validatePrompt(prompt);
    if (!promptValidation.valid) {
      return res.status(400).json({
        error: promptValidation.error,
        requestId
      });
    }

    // Clean and prepare prompt
    const cleanedPrompt = cleanPrompt(prompt);
    // Append extra instructions for aspect ratio if needed, though gemini-2.5 might mostly follow instructions
    // For now we just pass the text as content.
    console.log(`[${requestId}] Starting image generation with Google GenAI`);
    console.log(`[${requestId}] Prompt length: ${cleanedPrompt.length}`);

    // Initialize Google GenAI
    const ai = new GoogleGenAI({ apiKey });

    // Handle aspect ratio by appending to prompt as a hint, since we are using content generation
    let promptText = cleanedPrompt;
    if (aspectRatio) {
      promptText += `\nAspect ratio: ${aspectRatio}`;
    }

    // Generate image using Google GenAI
    const response = await ai.models.generateContent({
      model: MODEL_NAMES.IMAGE_GENERATION,
      contents: promptText,
    });

    let imageBase64: string | null = null;
    let mimeType: string = 'image/png';

    // Extract image from response
    if (response.candidates && response.candidates.length > 0) {
      const candidate = response.candidates[0];
      if (candidate.content && candidate.content.parts) {
        for (const part of candidate.content.parts) {
          if (part.inlineData && part.inlineData.data) {
            imageBase64 = part.inlineData.data;
            if (part.inlineData.mimeType) {
              mimeType = part.inlineData.mimeType;
            }
            break;
          }
        }
      }
    }

    if (!imageBase64) {
      console.error(`[${requestId}] No image inlineData returned from Google GenAI`);
      return res.status(500).json({
        error: 'No image was generated',
        requestId
      });
    }

    const duration = Date.now() - startTime;
    console.log(`[${requestId}] Successfully generated image in ${duration}ms`);

    // Try to send response even if client disconnected (they might reconnect)
    if (!res.headersSent) {
      if (clientDisconnected) {
        console.warn(`[${requestId}] Client was disconnected, but attempting to send response anyway`);
      }
      res.json({
        imageBase64,
        mimeType,
        requestId,
        duration: `${duration}ms`
      });
    } else {
      console.warn(`[${requestId}] Response already sent, skipping`);
    }
  } catch (error: any) {
    const duration = Date.now() - startTime;
    const requestId = (req as any).requestId || 'unknown';

    // Enhanced error logging
    const errorDetails = {
      message: error?.message || 'Unknown error',
      stack: process.env.NODE_ENV === 'development' ? error?.stack : undefined,
      name: error?.name,
      code: error?.code,
      status: error?.status || error?.statusCode
    };

    console.error(`[${requestId}] Error after ${duration}ms:`, errorDetails);

    // Determine appropriate status code based on error type
    let statusCode = 500;
    let errorMessage = error?.message || 'Unknown error';

    if (isRateLimitError(error)) {
      statusCode = 429;
      errorMessage = 'Rate limit exceeded. Please try again later.';
    } else if (isNetworkError(error)) {
      statusCode = 503;
      errorMessage = 'Network error. Please try again.';
    } else if (error?.message?.includes('timeout') || error?.code === 'ETIMEDOUT') {
      statusCode = 504;
      errorMessage = 'Request timed out. Please try again.';
    } else if (error?.message?.includes('validation') || error?.message?.includes('required') || error?.message?.includes('invalid')) {
      statusCode = 400;
    } else if (error?.status && error.status >= 400 && error.status < 500) {
      statusCode = error.status;
    } else if (error?.statusCode && error.statusCode >= 400 && error.statusCode < 500) {
      statusCode = error.statusCode;
    }

    // Don't send response if client already disconnected
    if (clientDisconnected || res.headersSent) {
      console.warn(`[${requestId}] Client disconnected or response already sent, skipping error response`);
      return;
    }

    // Don't expose internal error details in production
    const response: any = {
      error: 'Failed to generate image',
      message: errorMessage,
      requestId,
      duration: `${duration}ms`
    };

    // Include additional details in development
    if (process.env.NODE_ENV === 'development') {
      response.details = errorDetails;
    }

    res.status(statusCode).json(response);
  }
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server running on http://0.0.0.0:${PORT}`);
  console.log(`Health check: http://0.0.0.0:${PORT}/health`);
});

