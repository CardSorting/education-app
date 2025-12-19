/**
 * Validation Utilities
 * Input validation for PDF export operations
 */

import { ValidationError } from '../errors';
import { calculateMaxPageHeight } from '../page-splitter';

/**
 * Validates PDF export options
 */
export const validateExportOptions = (options: {
  title: string;
  elements: NodeListOf<Element>;
}): void => {
  if (!options.title || typeof options.title !== 'string' || options.title.trim().length === 0) {
    throw new ValidationError('Title is required and must be a non-empty string', 'title');
  }

  if (!options.elements) {
    throw new ValidationError('Elements are required for PDF export', 'elements');
  }

  if (options.elements.length === 0) {
    throw new ValidationError('At least one element is required for PDF export', 'elements');
  }

  // Validate each element (with timeout to prevent hanging)
  const maxValidationTime = 5000; // 5 seconds max for validation
  const startTime = Date.now();

  for (let i = 0; i < options.elements.length; i++) {
    if (Date.now() - startTime > maxValidationTime) {
      throw new ValidationError(
        `Validation timeout: took longer than ${maxValidationTime}ms to validate elements`,
        'elements'
      );
    }

    const element = options.elements[i] as HTMLElement;
    validateElement(element, i);
  }
};

/**
 * Validates a single element
 */
export const validateElement = (element: HTMLElement, index: number): void => {
  if (!element) {
    throw new ValidationError(`Element at index ${index} is null or undefined`, 'element');
  }

  if (!(element instanceof HTMLElement)) {
    throw new ValidationError(`Element at index ${index} is not an HTMLElement`, 'element');
  }

  // Try to get dimensions - use try/catch to handle edge cases
  let width = 0;
  let height = 0;

  try {
    width = element.offsetWidth || element.getBoundingClientRect().width || 0;
    height = element.scrollHeight || element.getBoundingClientRect().height || 0;
  } catch (error) {
    throw new ValidationError(
      `Element at index ${index} could not be measured: ${error instanceof Error ? error.message : 'Unknown error'}`,
      'element'
    );
  }

  // Allow elements with 0 dimensions if they're in the DOM (might be hidden)
  // But warn if they're completely invalid
  if (width < 0 || height < 0) {
    throw new ValidationError(
      `Element at index ${index} has invalid dimensions: ${width}x${height}px`,
      'element'
    );
  }

  // Warn about extremely large content
  const maxHeight = calculateMaxPageHeight();
  if (height > maxHeight * 10) {
    console.warn(
      `[PDF Export] Element at index ${index} is extremely tall (${height}px). This may cause performance issues.`
    );
  }
};

/**
 * Validates canvas dimensions
 */
export const validateCanvas = (canvas: HTMLCanvasElement): void => {
  if (!canvas) {
    throw new ValidationError('Canvas is null or undefined', 'canvas');
  }

  if (canvas.width <= 0 || canvas.height <= 0) {
    throw new ValidationError(
      `Canvas has invalid dimensions: ${canvas.width}x${canvas.height}`,
      'canvas'
    );
  }
};

