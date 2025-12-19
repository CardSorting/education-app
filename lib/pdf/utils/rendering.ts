/**
 * Rendering Utilities
 * Utilities for waiting for React rendering and image loading
 */

import { TimeoutError } from '../errors';
import { PDF_CONFIG } from '../constants';
import PDFLoggerService from '../services/logger';

/**
 * Waits for React to render elements by polling
 */
export const waitForReactRender = async (
  container: HTMLElement,
  selector: string,
  expectedCount: number,
  timeoutMs: number = PDF_CONFIG.REACT_RENDER_DELAY_MS * 2
): Promise<void> => {
  const startTime = Date.now();
  const pollInterval = 100; // Check every 100ms

  return new Promise((resolve, reject) => {
    const checkRender = () => {
      const elements = container.querySelectorAll(selector);
      const foundCount = elements.length;

      if (foundCount >= expectedCount) {
        PDFLoggerService.info(`React render complete: found ${foundCount} element(s)`);
        resolve();
        return;
      }

      const elapsed = Date.now() - startTime;
      if (elapsed >= timeoutMs) {
        PDFLoggerService.warn(
          `React render timeout: found ${foundCount}/${expectedCount} elements after ${elapsed}ms`
        );
        // Resolve anyway if we found at least some elements
        if (foundCount > 0) {
          PDFLoggerService.warn(`Proceeding with ${foundCount} elements instead of ${expectedCount}`);
          resolve();
        } else {
          reject(
            new TimeoutError(
              `React render timeout: expected ${expectedCount} elements, found ${foundCount}`,
              timeoutMs
            )
          );
        }
        return;
      }

      setTimeout(checkRender, pollInterval);
    };

    // Start checking after initial delay
    setTimeout(checkRender, pollInterval);
  });
};

/**
 * Waits for images to load within a container
 */
export const waitForImagesToLoad = async (
  container: HTMLElement,
  timeoutMs: number = PDF_CONFIG.IMAGE_LOAD_DELAY_MS * 3
): Promise<void> => {
  const images = Array.from(container.querySelectorAll('img')) as HTMLImageElement[];
  
  if (images.length === 0) {
    PDFLoggerService.info('No images found, skipping image load wait');
    return;
  }

  PDFLoggerService.info(`Waiting for ${images.length} image(s) to load...`);

  const imagePromises = images.map((img) => {
    return new Promise<void>((resolve, reject) => {
      if (img.complete && img.naturalHeight !== 0) {
        // Image already loaded
        resolve();
        return;
      }

      const timeout = setTimeout(() => {
        PDFLoggerService.warn(`Image load timeout for: ${img.src.substring(0, 50)}...`);
        resolve(); // Resolve anyway to not block export
      }, timeoutMs);

      img.onload = () => {
        clearTimeout(timeout);
        resolve();
      };

      img.onerror = () => {
        clearTimeout(timeout);
        PDFLoggerService.warn(`Image load error for: ${img.src.substring(0, 50)}...`);
        resolve(); // Resolve anyway to not block export
      };
    });
  });

  await Promise.all(imagePromises);
  PDFLoggerService.info('All images loaded or timed out');
};

/**
 * Waits for both React rendering and image loading
 */
export const waitForContentReady = async (
  container: HTMLElement,
  selector: string,
  expectedCount: number
): Promise<void> => {
  PDFLoggerService.info('Waiting for React to render...');
  await waitForReactRender(container, selector, expectedCount);
  
  PDFLoggerService.info('Waiting for images to load...');
  await waitForImagesToLoad(container);
  
  PDFLoggerService.info('Content ready for PDF export');
};

