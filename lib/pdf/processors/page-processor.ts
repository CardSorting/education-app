/**
 * Page Processor
 * Handles processing of individual pages and page chunks
 */

import { captureElement } from '../canvas-capture';
import { PDFDocumentService } from '../services/pdf-document';
import { CanvasProcessorService } from '../services/canvas-processor';
import { calculateMaxPageHeight } from '../page-splitter';
import { calculateMaxChunkHeightScaled, scaledCanvasToPixels, canvasToPrintableDimensions } from '../utils/dimensions';
import { validateCanvas } from '../utils/validation';
import { PDFGenerationError } from '../errors';
import PDFLoggerService from '../services/logger';

export interface PageProcessResult {
  doc: PDFDocumentService;
  imageSizeKB: number;
}

export interface SectionProcessResult {
  doc: PDFDocumentService;
  totalImageSizeKB: number;
  pageCount: number;
}

/**
 * Processes a single page element
 */
export const processSinglePage = async (
  element: HTMLElement,
  doc: PDFDocumentService,
  sectionIndex: number,
  pageNum: number
): Promise<PageProcessResult> => {
  try {
    const canvas = await captureElement(element);
    validateCanvas(canvas);
    
    const dimensions = CanvasProcessorService.canvasToDimensions(canvas);
    const imgData = CanvasProcessorService.canvasToImage(canvas);
    const imageSizeKB = CanvasProcessorService.getImageSizeKB(imgData);

    if (!doc.isInitialized()) {
      doc.initialize();
    } else {
      doc.addPage();
    }

    doc.addImage(imgData, dimensions);

    return { doc, imageSizeKB };
  } catch (error) {
    throw new PDFGenerationError(
      `Failed to process page ${pageNum + 1} of section ${sectionIndex + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      error instanceof Error ? error : undefined
    );
  }
};

/**
 * Processes a content section that may span multiple pages
 */
export const processContentSection = async (
  element: HTMLElement,
  doc: PDFDocumentService,
  sectionIndex: number
): Promise<SectionProcessResult> => {
  const elementHeight = element.scrollHeight;
  const maxPageHeight = calculateMaxPageHeight();

  // Check if content fits on one page
  if (elementHeight <= maxPageHeight) {
    PDFLoggerService.info(`Section ${sectionIndex + 1} fits on one PDF page`);
    const result = await processSinglePage(element, doc, sectionIndex, 0);
    return {
      doc: result.doc,
      totalImageSizeKB: result.imageSizeKB,
      pageCount: 1,
    };
  }

  // Content is too tall - split at canvas level
  PDFLoggerService.info(`Section ${sectionIndex + 1} is too tall. Capturing and splitting at canvas level...`);

  let fullCanvas: HTMLCanvasElement;
  try {
    fullCanvas = await captureElement(element);
    validateCanvas(fullCanvas);
  } catch (error) {
    throw new PDFGenerationError(
      `Failed to capture section ${sectionIndex + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      error instanceof Error ? error : undefined
    );
  }

  const chunkHeightScaled = calculateMaxChunkHeightScaled(maxPageHeight);
  const chunks = CanvasProcessorService.splitCanvasIntoChunks(fullCanvas, chunkHeightScaled);

  let totalImageSizeKB = 0;
  let pageCount = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    PDFLoggerService.chunkCreated(sectionIndex + 1, i + 1, chunk.y, chunk.height);

    const { widthPx, heightPx } = scaledCanvasToPixels(chunk.canvas.width, chunk.canvas.height);
    const dimensions = canvasToPrintableDimensions(widthPx, heightPx);

    const imgData = CanvasProcessorService.canvasToImage(chunk.canvas);
    const imageSizeKB = CanvasProcessorService.getImageSizeKB(imgData);
    totalImageSizeKB += imageSizeKB;

    if (!doc.isInitialized()) {
      doc.initialize();
    } else {
      doc.addPage();
    }

    doc.addImage(imgData, dimensions);
    pageCount++;

    PDFLoggerService.pageCreated(sectionIndex + 1, pageCount, imageSizeKB);
  }

  return { doc, totalImageSizeKB, pageCount };
};

