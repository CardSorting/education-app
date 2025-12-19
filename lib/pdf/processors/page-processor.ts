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
    PDFLoggerService.info(`Capturing section ${sectionIndex + 1}, page ${pageNum + 1}...`);
    const canvas = await captureElement(element);
    PDFLoggerService.info(`Canvas captured: ${canvas.width}x${canvas.height}px`);
    
    validateCanvas(canvas);
    
    const dimensions = CanvasProcessorService.canvasToDimensions(canvas);
    PDFLoggerService.info(`Converting canvas to image...`);
    const imgData = CanvasProcessorService.canvasToImage(canvas);
    const imageSizeKB = CanvasProcessorService.getImageSizeKB(imgData);
    PDFLoggerService.info(`Image created: ${imageSizeKB}KB`);

    if (!doc.isInitialized()) {
      PDFLoggerService.info('Initializing PDF document...');
      doc.initialize();
    } else {
      PDFLoggerService.info('Adding new page to PDF...');
      doc.addPage();
    }

    PDFLoggerService.info(`Adding image to PDF (${dimensions.widthMm.toFixed(2)}x${dimensions.heightMm.toFixed(2)}mm)...`);
    doc.addImage(imgData, dimensions);
    PDFLoggerService.info(`Page added successfully`);

    return { doc, imageSizeKB };
  } catch (error) {
    PDFLoggerService.error(`Error processing page ${pageNum + 1} of section ${sectionIndex + 1}:`, error);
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
    PDFLoggerService.info(`Capturing full section ${sectionIndex + 1}...`);
    fullCanvas = await captureElement(element);
    PDFLoggerService.info(`Full canvas captured: ${fullCanvas.width}x${fullCanvas.height}px`);
    validateCanvas(fullCanvas);
  } catch (error) {
    PDFLoggerService.error(`Failed to capture section ${sectionIndex + 1}:`, error);
    throw new PDFGenerationError(
      `Failed to capture section ${sectionIndex + 1}: ${error instanceof Error ? error.message : 'Unknown error'}`,
      error instanceof Error ? error : undefined
    );
  }

  PDFLoggerService.info(`Splitting canvas into chunks...`);
  const chunkHeightScaled = calculateMaxChunkHeightScaled(maxPageHeight);
  const chunks = CanvasProcessorService.splitCanvasIntoChunks(fullCanvas, chunkHeightScaled);
  PDFLoggerService.info(`Split into ${chunks.length} chunk(s)`);

  let totalImageSizeKB = 0;
  let pageCount = 0;

  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    PDFLoggerService.chunkCreated(sectionIndex + 1, i + 1, chunk.y, chunk.height);

    PDFLoggerService.info(`Processing chunk ${i + 1}/${chunks.length}...`);
    const { widthPx, heightPx } = scaledCanvasToPixels(chunk.canvas.width, chunk.canvas.height);
    const dimensions = canvasToPrintableDimensions(widthPx, heightPx);

    PDFLoggerService.info(`Converting chunk to image...`);
    const imgData = CanvasProcessorService.canvasToImage(chunk.canvas);
    const imageSizeKB = CanvasProcessorService.getImageSizeKB(imgData);
    totalImageSizeKB += imageSizeKB;

    if (!doc.isInitialized()) {
      PDFLoggerService.info('Initializing PDF document...');
      doc.initialize();
    } else {
      PDFLoggerService.info('Adding new page to PDF...');
      doc.addPage();
    }

    PDFLoggerService.info(`Adding chunk image to PDF...`);
    doc.addImage(imgData, dimensions);
    pageCount++;

    PDFLoggerService.pageCreated(sectionIndex + 1, pageCount, imageSizeKB);
  }

  return { doc, totalImageSizeKB, pageCount };
};

