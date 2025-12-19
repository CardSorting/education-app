/**
 * Canvas Processor Service
 * Handles canvas operations and conversions
 */

import { PDF_CONFIG, PAGE_WIDTH_MM, PAGE_HEIGHT_MM } from '../constants';
import { pixelsToMm, scaledPixelsToPixels, cropCanvas } from '../utils';
import type { ScaledDimensions } from '../types';

export class CanvasProcessorService {
  /**
   * Converts a canvas to image data URL
   */
  static canvasToImage(canvas: HTMLCanvasElement): string {
    return canvas.toDataURL('image/jpeg', PDF_CONFIG.JPEG_QUALITY);
  }

  /**
   * Converts canvas dimensions to millimeters with 1:1 pixel mapping
   */
  static canvasToDimensions(canvas: HTMLCanvasElement): ScaledDimensions {
    const canvasWidthPx = scaledPixelsToPixels(canvas.width, PDF_CONFIG.PRINT_SCALE);
    const canvasHeightPx = scaledPixelsToPixels(canvas.height, PDF_CONFIG.PRINT_SCALE);

    const widthMm = pixelsToMm(canvasWidthPx);
    const heightMm = pixelsToMm(canvasHeightPx);

    // Center on page
    const xOffset = (PAGE_WIDTH_MM - widthMm) / 2;
    const yOffset = (PAGE_HEIGHT_MM - heightMm) / 2;

    return {
      widthMm,
      heightMm,
      xOffset,
      yOffset,
    };
  }

  /**
   * Crops a canvas to a specific region
   */
  static cropCanvasRegion(
    sourceCanvas: HTMLCanvasElement,
    x: number,
    y: number,
    width: number,
    height: number
  ): HTMLCanvasElement {
    return cropCanvas(sourceCanvas, x, y, width, height);
  }

  /**
   * Splits a tall canvas into page-sized chunks
   */
  static splitCanvasIntoChunks(
    canvas: HTMLCanvasElement,
    maxChunkHeightScaled: number
  ): Array<{ canvas: HTMLCanvasElement; y: number; height: number }> {
    const chunks: Array<{ canvas: HTMLCanvasElement; y: number; height: number }> = [];
    const scaledWidth = canvas.width;
    const scaledHeight = canvas.height;

    let currentY = 0;

    while (currentY < scaledHeight) {
      const remainingHeight = scaledHeight - currentY;
      const chunkHeight = Math.min(remainingHeight, maxChunkHeightScaled);

      const chunkCanvas = this.cropCanvasRegion(
        canvas,
        0,
        currentY,
        scaledWidth,
        chunkHeight
      );

      chunks.push({
        canvas: chunkCanvas,
        y: currentY,
        height: chunkHeight,
      });

      currentY += maxChunkHeightScaled;
    }

    return chunks;
  }

  /**
   * Calculates the size of image data in KB
   */
  static getImageSizeKB(imageData: string): number {
    return parseFloat((imageData.length / 1024).toFixed(2));
  }
}

