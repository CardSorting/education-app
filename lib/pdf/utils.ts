/**
 * PDF Utility Functions
 * Reusable utility functions for PDF operations
 */

import { PDF_CONFIG, PRINTABLE_AREA, PAGE_WIDTH_MM, PAGE_HEIGHT_MM } from './constants';
import type { PageDimensions, ScaledDimensions } from './types';

/**
 * Converts pixels to millimeters
 */
export const pixelsToMm = (pixels: number): number => {
  return pixels * PDF_CONFIG.PX_TO_MM;
};

/**
 * Converts millimeters to pixels
 */
export const mmToPixels = (mm: number): number => {
  return mm * PDF_CONFIG.MM_TO_PX;
};

/**
 * Converts canvas dimensions (scaled pixels) to actual pixels
 */
export const scaledPixelsToPixels = (scaledPixels: number, scale: number): number => {
  return scaledPixels / scale;
};

/**
 * Calculates scaling factor to fit content within printable area
 * Returns a scale factor that ensures content fits without scaling up
 */
export const calculateFitScale = (
  widthPx: number,
  heightPx: number
): number => {
  const widthMm = pixelsToMm(widthPx);
  const heightMm = pixelsToMm(heightPx);
  
  const widthScale = PRINTABLE_AREA.WIDTH_MM / widthMm;
  const heightScale = PRINTABLE_AREA.HEIGHT_MM / heightMm;
  
  // Use the smaller scale to ensure content fits, but don't scale up
  return Math.min(widthScale, heightScale, 1);
};

/**
 * Calculates scaled dimensions and centering offsets for PDF page
 * Ensures content fits within printable area without cropping
 */
export const calculateScaledDimensions = (
  canvasWidthPx: number,
  canvasHeightPx: number,
  scale: number,
  allowScaling: boolean = true
): ScaledDimensions => {
  const widthMm = pixelsToMm(canvasWidthPx);
  const heightMm = pixelsToMm(canvasHeightPx);
  
  // Calculate scale factor to fit within printable area
  // Only scale down if allowScaling is true, and never scale up
  const scaleFactor = allowScaling 
    ? Math.min(
        PRINTABLE_AREA.WIDTH_MM / widthMm,
        PRINTABLE_AREA.HEIGHT_MM / heightMm,
        1 // Never scale up
      )
    : 1;
  
  const scaledWidthMm = widthMm * scaleFactor;
  const scaledHeightMm = heightMm * scaleFactor;
  
  // Center the content on the page
  const xOffset = (PAGE_WIDTH_MM - scaledWidthMm) / 2;
  const yOffset = (PAGE_HEIGHT_MM - scaledHeightMm) / 2;
  
  return {
    widthMm: scaledWidthMm,
    heightMm: scaledHeightMm,
    xOffset,
    yOffset,
  };
};

/**
 * Crops a canvas to extract a specific region
 */
export const cropCanvas = (
  sourceCanvas: HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number
): HTMLCanvasElement => {
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = width;
  croppedCanvas.height = height;
  
  const ctx = croppedCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(
      sourceCanvas,
      x, y, width, height,
      0, 0, width, height
    );
  }
  
  return croppedCanvas;
};

/**
 * Sanitizes a title for use as a filename
 */
export const sanitizeFilename = (title: string): string => {
  return title.replace(/\s+/g, '-').toLowerCase() || 'education';
};

/**
 * Formats file size in KB
 */
export const formatFileSizeKB = (bytes: number): string => {
  return (bytes / 1024).toFixed(2);
};

/**
 * Formats file size in MB
 */
export const formatFileSizeMB = (bytes: number): string => {
  return (bytes / 1024 / 1024).toFixed(2);
};

/**
 * Checks if content height fits within a single page
 */
export const contentFitsOnOnePage = (contentHeightPx: number): boolean => {
  return contentHeightPx <= PRINTABLE_AREA.HEIGHT_MM * PDF_CONFIG.MM_TO_PX;
};

