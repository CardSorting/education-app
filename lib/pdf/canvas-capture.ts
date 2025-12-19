/**
 * Canvas Capture Service
 * Handles capturing HTML elements as canvas images
 */

import html2canvas from 'html2canvas';
import { PDF_CONFIG } from './constants';
import type { CanvasCaptureOptions } from './types';

/**
 * Creates a callback to clean up hidden elements during canvas capture
 */
const createCloneCleanup = () => {
  return (clonedDoc: Document) => {
    const clonedElement = clonedDoc.querySelector('.education-page');
    if (clonedElement) {
      const hiddenElements = clonedElement.querySelectorAll(
        '[style*="display: none"], [style*="visibility: hidden"]'
      );
      hiddenElements.forEach(el => el.remove());
    }
  };
};

/**
 * Captures an HTML element as a canvas
 */
export const captureElement = async (
  element: HTMLElement,
  options: Partial<CanvasCaptureOptions> = {}
): Promise<HTMLCanvasElement> => {
  const {
    scale = PDF_CONFIG.PRINT_SCALE,
    backgroundColor = '#ffffff',
  } = options;

  const elementWidth = element.offsetWidth || 800;
  const elementHeight = element.scrollHeight;

  // Scroll element into view to ensure it's fully rendered
  element.scrollIntoView({ behavior: 'instant', block: 'start' });
  await new Promise(resolve => setTimeout(resolve, PDF_CONFIG.RENDER_DELAY_MS));

  return html2canvas(element, {
    scale,
    useCORS: true,
    logging: false,
    allowTaint: false,
    backgroundColor,
    windowWidth: elementWidth,
    windowHeight: elementHeight,
    removeContainer: false,
    imageTimeout: PDF_CONFIG.IMAGE_TIMEOUT_MS,
    onclone: createCloneCleanup(),
  });
};

