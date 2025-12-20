import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import Replicate from 'replicate';
import { v4 as uuidv4 } from 'uuid';

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 3001;

// Constants
const MAX_PROMPT_LENGTH = 5000;
const MIN_PROMPT_LENGTH = 10;
const MAX_WAIT_TIME = 5 * 60 * 1000; // 5 minutes
const INITIAL_POLL_INTERVAL = 1000; // 1 second
const MAX_POLL_INTERVAL = 5000; // 5 seconds
const POLL_BACKOFF_MULTIPLIER = 1.5;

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

// Initialize Replicate client
const replicate = new Replicate({
  auth: process.env.REPLICATE_API_TOKEN || process.env.API_KEY,
});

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

function createInputParams(
  prompt: string,
  aspectRatio: string,
  resolution: string,
  outputFormat: string,
  outputQuality: number,
  safetyTolerance: number
) {
  return {
    prompt,
    aspect_ratio: validateAspectRatio(aspectRatio) ? aspectRatio : '1:1',
    resolution: validateResolution(resolution) ? resolution : '1 MP',
    output_format: outputFormat || 'webp',
    output_quality: Math.max(0, Math.min(100, outputQuality || 80)),
    safety_tolerance: Math.max(1, Math.min(5, safetyTolerance || 2)),
  };
}

// Health check endpoint
app.get('/health', (req, res) => {
  const hasApiKey = !!(process.env.REPLICATE_API_TOKEN || process.env.API_KEY);
  res.json({ 
    status: 'ok',
    timestamp: new Date().toISOString(),
    apiKeyConfigured: hasApiKey,
    uptime: process.uptime()
  });
});

// Image generation endpoint
app.post('/api/generate-image', async (req, res) => {
  const requestId = (req as any).requestId || 'unknown';
  const startTime = Date.now();
  
  try {
    const { prompt, aspectRatio, resolution, outputFormat, outputQuality, safetyTolerance } = req.body;

    // Validate API key
    if (!process.env.REPLICATE_API_TOKEN && !process.env.API_KEY) {
      console.error(`[${requestId}] Replicate API token not configured`);
      return res.status(500).json({ 
        error: 'Replicate API token is not configured',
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
    const inputParams = createInputParams(
      cleanedPrompt,
      aspectRatio || '1:1',
      resolution || '1 MP',
      outputFormat || 'webp',
      outputQuality || 80,
      safetyTolerance || 2
    );

    console.log(`[${requestId}] Starting image generation`);
    console.log(`[${requestId}] Prompt length: ${cleanedPrompt.length} chars (cleaned from ${prompt.length})`);
    console.log(`[${requestId}] Params:`, {
      aspectRatio: inputParams.aspect_ratio,
      resolution: inputParams.resolution,
      outputFormat: inputParams.output_format,
      outputQuality: inputParams.output_quality,
      safetyTolerance: inputParams.safety_tolerance
    });

    // Try using replicate.run() first - it handles polling automatically
    let output: any;
    try {
      console.log(`[${requestId}] Attempting replicate.run() with automatic polling...`);
      
      const result = await replicate.run(
        "black-forest-labs/flux-2-max",
        { input: inputParams }
      );
      
      // Check if result is an empty object before processing
      if (result && typeof result === 'object' && !Array.isArray(result) && Object.keys(result).length === 0) {
        console.warn(`[${requestId}] replicate.run() returned empty object, falling back to manual polling`);
        throw new Error('Empty object returned from replicate.run()');
      }
      
      // Extract output from result
      if (typeof result === 'string') {
        output = result;
      } else if (Array.isArray(result) && result.length > 0) {
        output = result[0];
      } else if (typeof result === 'object' && result !== null) {
        output = (result as any).output || (result as any).url || (result as any).image || result;
      } else {
        output = result;
      }
      
      console.log(`[${requestId}] replicate.run() succeeded. Output type: ${typeof output}`);
    } catch (runError: any) {
      // If replicate.run() fails, fall back to manual polling
      console.warn(`[${requestId}] replicate.run() failed: ${runError.message}, using manual polling`);
      
      const prediction = await replicate.predictions.create({
        model: "black-forest-labs/flux-2-max",
        input: inputParams,
      });

      console.log(`[${requestId}] Prediction created: ${prediction.id}, status: ${prediction.status}`);

      // Poll with exponential backoff
      let pollInterval = INITIAL_POLL_INTERVAL;
      const pollStartTime = Date.now();
      let currentPrediction = prediction;

      while (['starting', 'processing'].includes(currentPrediction.status)) {
        // Check timeout
        if (Date.now() - pollStartTime > MAX_WAIT_TIME) {
          console.error(`[${requestId}] Prediction ${currentPrediction.id} timed out after ${MAX_WAIT_TIME}ms`);
          return res.status(504).json({ 
            error: 'Image generation timed out',
            predictionId: currentPrediction.id,
            requestId
          });
        }

        // Wait with exponential backoff
        await new Promise(resolve => setTimeout(resolve, pollInterval));
        pollInterval = Math.min(pollInterval * POLL_BACKOFF_MULTIPLIER, MAX_POLL_INTERVAL);

        // Fetch updated prediction status
        try {
          currentPrediction = await replicate.predictions.get(currentPrediction.id);
          console.log(`[${requestId}] Polling ${currentPrediction.id}, status: ${currentPrediction.status}, next poll in ${pollInterval}ms`);
        } catch (pollError: any) {
          console.error(`[${requestId}] Error polling prediction:`, pollError.message);
          throw new Error(`Failed to poll prediction: ${pollError.message}`);
        }
      }

      // Check final status
      if (currentPrediction.status === 'failed' || currentPrediction.status === 'canceled') {
        const errorMsg = (currentPrediction as any).error || `Prediction ${currentPrediction.status}`;
        console.error(`[${requestId}] Prediction failed:`, errorMsg);
        return res.status(500).json({ 
          error: `Image generation ${currentPrediction.status}`,
          details: errorMsg,
          predictionId: currentPrediction.id,
          requestId
        });
      }

      if (currentPrediction.status !== 'succeeded') {
        console.error(`[${requestId}] Unexpected prediction status: ${currentPrediction.status}`);
        return res.status(500).json({ 
          error: `Unexpected prediction status: ${currentPrediction.status}`,
          predictionId: currentPrediction.id,
          requestId
        });
      }

      // Get output from successful prediction
      output = (currentPrediction as any).output;
      console.log(`[${requestId}] Manual polling completed. Output type: ${typeof output}`);
    }
    
    // Validate and extract image URL from output
    if (!output) {
      console.error(`[${requestId}] Output is null/undefined`);
      return res.status(500).json({ 
        error: 'No output was returned from Replicate',
        requestId
      });
    }

    // Check for empty object
    if (typeof output === 'object' && !Array.isArray(output) && Object.keys(output).length === 0) {
      console.error(`[${requestId}] Output is an empty object`);
      return res.status(500).json({ 
        error: 'Replicate returned an empty object',
        details: 'Prediction may have failed silently. Check Replicate dashboard.',
        requestId
      });
    }

    // Extract image URL
    let imageUrl: string | undefined;
    
    if (typeof output === 'string') {
      imageUrl = output;
    } else if (Array.isArray(output)) {
      if (output.length === 0) {
        return res.status(500).json({ 
          error: 'Replicate returned an empty array',
          requestId
        });
      }
      imageUrl = typeof output[0] === 'string' ? output[0] : undefined;
    } else if (typeof output === 'object' && output !== null) {
      // Try common property names
      const urlKeys = ['url', 'image', 'imageUrl', 'output', 'file', 'fileUrl'];
      for (const key of urlKeys) {
        const value = (output as any)[key];
        if (typeof value === 'string') {
          imageUrl = value;
          break;
        }
        if (Array.isArray(value) && value.length > 0 && typeof value[0] === 'string') {
          imageUrl = value[0];
          break;
        }
      }
    }

    if (!imageUrl) {
      console.error(`[${requestId}] Could not extract image URL from output:`, JSON.stringify(output, null, 2));
      return res.status(500).json({ 
        error: 'Could not extract image URL from Replicate response',
        details: `Output type: ${typeof output}`,
        requestId
      });
    }

    const duration = Date.now() - startTime;
    console.log(`[${requestId}] Successfully generated image in ${duration}ms: ${imageUrl.substring(0, 100)}...`);
    
    res.json({ 
      imageUrl,
      requestId,
      duration: `${duration}ms`
    });
  } catch (error: any) {
    const duration = Date.now() - startTime;
    const requestId = (req as any).requestId || 'unknown';
    
    console.error(`[${requestId}] Error after ${duration}ms:`, error);
    
    // Determine appropriate status code
    let statusCode = 500;
    if (error.message?.includes('timeout')) {
      statusCode = 504;
    } else if (error.message?.includes('validation') || error.message?.includes('required')) {
      statusCode = 400;
    }
    
    res.status(statusCode).json({ 
      error: 'Failed to generate image', 
      message: error.message || 'Unknown error',
      requestId,
      duration: `${duration}ms`
    });
  }
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
  console.log(`Health check: http://localhost:${PORT}/health`);
});

