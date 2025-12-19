/**
 * Dimension Calculation Utilities
 * Centralized dimension conversion and calculation functions
 */

import { PDF_CONFIG, PRINTABLE_AREA, PAGE_WIDTH_MM, PAGE_HEIGHT_MM } from '../constants';
import { pixelsToMm } from '../utils';

/**
 * Converts canvas dimensions to printable dimensions with 1:1 mapping
 */
export const canvasToPrintableDimensions = (
  canvasWidthPx: number,
  canvasHeightPx: number
): { widthMm: number; heightMm: number; xOffset: number; yOffset: number } => {
  const widthMm = pixelsToMm(canvasWidthPx);
  const heightMm = pixelsToMm(canvasHeightPx);

  // Center on page
  const xOffset = (PAGE_WIDTH_MM - widthMm) / 2;
  const yOffset = (PAGE_HEIGHT_MM - heightMm) / 2;

  return { widthMm, heightMm, xOffset, yOffset };
};

/**
 * Calculates maximum chunk height in scaled pixels
 */
export const calculateMaxChunkHeightScaled = (maxPageHeightPx: number): number => {
  return maxPageHeightPx * PDF_CONFIG.PRINT_SCALE;
};

/**
 * Converts scaled canvas dimensions to actual pixels
 */
export const scaledCanvasToPixels = (
  scaledWidth: number,
  scaledHeight: number
): { widthPx: number; heightPx: number } => {
  return {
    widthPx: scaledWidth / PDF_CONFIG.PRINT_SCALE,
    heightPx: scaledHeight / PDF_CONFIG.PRINT_SCALE,
  };
};

