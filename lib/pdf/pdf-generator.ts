/**
 * PDF Generator Service
 * Core logic for generating PDF documents from HTML elements
 */

import { jsPDF } from 'jspdf';
import { PDF_CONFIG, PAGE_WIDTH_MM, PAGE_HEIGHT_MM, MAX_CONTENT_DIMENSIONS, PRINTABLE_AREA } from './constants';
import { captureElement } from './canvas-capture';
import {
  scaledPixelsToPixels,
  calculateScaledDimensions,
  cropCanvas,
  contentFitsOnOnePage,
  sanitizeFilename,
  formatFileSizeKB,
  formatFileSizeMB,
} from './utils';
import type { PDFExportOptions, PDFGenerationStats } from './types';

/**
 * Logger utility for PDF export operations
 */
class PDFLogger {
  private static log(level: 'info' | 'warn' | 'error', message: string, ...args: any[]) {
    const prefix = '[PDF Export]';
    const method = level === 'info' ? console.log : level === 'warn' ? console.warn : console.error;
    method(`${prefix} ${message}`, ...args);
  }

  static info(message: string, ...args: any[]) {
    this.log('info', message, ...args);
  }

  static warn(message: string, ...args: any[]) {
    this.log('warn', message, ...args);
  }

  static error(message: string, ...args: any[]) {
    this.log('error', message, ...args);
  }
}

/**
 * Processes a single content element that fits on one page
 */
const processSinglePageContent = async (
  element: HTMLElement,
  doc: jsPDF | null,
  sectionIndex: number
): Promise<{ doc: jsPDF; imageSizeKB: number }> => {
  PDFLogger.info(`Section ${sectionIndex + 1} fits on one PDF page`);

  const canvas = await captureElement(element);
  const elementWidth = element.offsetWidth || 800;
  const elementHeight = element.scrollHeight;

  // Convert canvas dimensions to pixels
  const canvasWidthPx = scaledPixelsToPixels(canvas.width, PDF_CONFIG.PRINT_SCALE);
  const canvasHeightPx = scaledPixelsToPixels(canvas.height, PDF_CONFIG.PRINT_SCALE);

  // Calculate scaled dimensions and positioning
  const dimensions = calculateScaledDimensions(canvasWidthPx, canvasHeightPx, PDF_CONFIG.PRINT_SCALE);

  // Convert canvas to image
  const imgData = canvas.toDataURL('image/jpeg', PDF_CONFIG.JPEG_QUALITY);
  const imageSizeKB = parseFloat(formatFileSizeKB(imgData.length));

  // Create or add page to PDF
  if (!doc) {
    doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [PAGE_WIDTH_MM, PAGE_HEIGHT_MM],
    });
  } else {
    doc.addPage([PAGE_WIDTH_MM, PAGE_HEIGHT_MM], 'portrait');
  }

  doc.addImage(
    imgData,
    'JPEG',
    dimensions.xOffset,
    dimensions.yOffset,
    dimensions.widthMm,
    dimensions.heightMm
  );

  return { doc, imageSizeKB };
};

/**
 * Processes a tall content element by splitting it into multiple pages
 * Ensures no content is cropped by properly sizing chunks
 */
const processMultiPageContent = async (
  element: HTMLElement,
  doc: jsPDF | null,
  sectionIndex: number
): Promise<{ doc: jsPDF; totalImageSizeKB: number; pageCount: number }> => {
  PDFLogger.info(`Section ${sectionIndex + 1} is too tall. Capturing full content and splitting into multiple PDF pages...`);

  // Capture the entire element once
  const fullCanvas = await captureElement(element);
  const elementWidth = element.offsetWidth || 800;
  const elementHeight = element.scrollHeight;

  // Calculate dimensions in scaled pixels
  const scaledWidth = fullCanvas.width;
  const scaledHeight = fullCanvas.height;
  
  // Calculate the actual content width in pixels (unscaled)
  const contentWidthPx = scaledPixelsToPixels(scaledWidth, PDF_CONFIG.PRINT_SCALE);
  const contentWidthMm = contentWidthPx * PDF_CONFIG.PX_TO_MM;
  
  // Calculate width scaling factor (content may need to be scaled to fit printable width)
  const widthScaleFactor = Math.min(PRINTABLE_AREA.WIDTH_MM / contentWidthMm, 1);
  
  // Calculate maximum chunk height that will fit in printable area
  // Account for width scaling: if content is scaled down to fit width, height is also scaled
  // maxChunkHeightMm = PRINTABLE_AREA.HEIGHT_MM
  // maxChunkHeightPx = maxChunkHeightMm / (PX_TO_MM * widthScaleFactor)
  // maxChunkHeightScaled = maxChunkHeightPx * PRINT_SCALE
  const maxChunkHeightPx = PRINTABLE_AREA.HEIGHT_MM / (PDF_CONFIG.PX_TO_MM * widthScaleFactor);
  const chunkHeightScaled = maxChunkHeightPx * PDF_CONFIG.PRINT_SCALE;

  // Split the canvas into chunks
  let currentY = 0;
  let pageNum = 0;
  let totalImageSizeKB = 0;

  while (currentY < scaledHeight) {
    const remainingHeight = scaledHeight - currentY;
    // Use the smaller of: remaining height or max chunk height
    // For the last chunk, use all remaining content
    const chunkHeight = Math.min(remainingHeight, chunkHeightScaled);

    PDFLogger.info(
      `Section ${sectionIndex + 1}, chunk ${pageNum + 1}: cropping canvas from ${currentY}px, height ${chunkHeight}px`
    );

    // Crop the canvas to this chunk
    const chunkCanvas = cropCanvas(fullCanvas, 0, currentY, scaledWidth, chunkHeight);

    // Convert to printable dimensions (unscaled pixels)
    const chunkWidthPx = scaledPixelsToPixels(chunkCanvas.width, PDF_CONFIG.PRINT_SCALE);
    const chunkHeightPx = scaledPixelsToPixels(chunkCanvas.height, PDF_CONFIG.PRINT_SCALE);

    // Calculate scaled dimensions and positioning
    // The chunk should already fit, but we allow scaling to ensure it fits perfectly
    const dimensions = calculateScaledDimensions(chunkWidthPx, chunkHeightPx, PDF_CONFIG.PRINT_SCALE, true);
    
    // Verify the dimensions fit within printable area
    if (dimensions.heightMm > PRINTABLE_AREA.HEIGHT_MM + 0.1) { // Small tolerance for floating point
      PDFLogger.warn(
        `Chunk ${pageNum + 1} height (${dimensions.heightMm.toFixed(2)}mm) exceeds printable area (${PRINTABLE_AREA.HEIGHT_MM}mm). This may cause cropping.`
      );
    }

    // Convert to image
    const imgData = chunkCanvas.toDataURL('image/jpeg', PDF_CONFIG.JPEG_QUALITY);
    const imageSizeKB = parseFloat(formatFileSizeKB(imgData.length));
    totalImageSizeKB += imageSizeKB;

    // Create or add page to PDF
    if (!doc) {
      doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: [PAGE_WIDTH_MM, PAGE_HEIGHT_MM],
      });
    } else {
      doc.addPage([PAGE_WIDTH_MM, PAGE_HEIGHT_MM], 'portrait');
    }

    doc.addImage(
      imgData,
      'JPEG',
      dimensions.xOffset,
      dimensions.yOffset,
      dimensions.widthMm,
      dimensions.heightMm
    );

    pageNum++;
    PDFLogger.info(`Section ${sectionIndex + 1}, chunk ${pageNum} → PDF page (${imageSizeKB.toFixed(2)} KB)`);

    // Move to next chunk
    // For the last chunk, we've already processed all remaining content
    if (currentY + chunkHeight >= scaledHeight) {
      break;
    }
    
    // Move forward, but account for potential overlap to ensure no gaps
    // Since we're using exact chunk heights, we can move by the chunk height
    currentY += chunkHeight;
  }

  return { doc, totalImageSizeKB, pageCount: pageNum };
};

/**
 * Generates PDF statistics for logging
 */
const generateStats = (
  totalImageSizeKB: number,
  totalPdfPages: number
): PDFGenerationStats => {
  return {
    totalPages: totalPdfPages,
    totalImageSizeKB,
    averageSizeKB: parseFloat((totalImageSizeKB / totalPdfPages).toFixed(2)),
    totalSizeMB: formatFileSizeMB(totalImageSizeKB * 1024),
  };
};

/**
 * Logs PDF generation statistics
 */
const logGenerationStats = (stats: PDFGenerationStats, title: string): void => {
  PDFLogger.info('Export complete!');
  PDFLogger.info(`Total PDF pages: ${stats.totalPages}`);
  PDFLogger.info(`Total image data: ${stats.totalSizeMB} MB (avg ${stats.averageSizeKB} KB per page)`);
  PDFLogger.info(
    `Settings: Scale ${PDF_CONFIG.PRINT_SCALE}x, JPEG Quality ${(PDF_CONFIG.JPEG_QUALITY * 100).toFixed(0)}%`
  );
  PDFLogger.info(`Page size: ${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`);
  PDFLogger.info(`Saving as ${sanitizeFilename(title)}.pdf`);
};

/**
 * Main PDF generation function
 */
export const generatePDF = async ({ title, elements }: PDFExportOptions): Promise<void> => {
  if (elements.length === 0) {
    PDFLogger.warn('No pages found to export');
    alert('No pages found to export. Please generate some content first.');
    return;
  }

  PDFLogger.info(`Starting export of ${elements.length} content section(s)`);
  PDFLogger.info(`Using standard print size: ${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`);
  PDFLogger.info(`Printable area: ${PRINTABLE_AREA.WIDTH_MM}mm x ${PRINTABLE_AREA.HEIGHT_MM}mm`);

  let doc: jsPDF | null = null;
  let totalImageSizeKB = 0;
  let totalPdfPages = 0;

  // Process each content element
  for (let i = 0; i < elements.length; i++) {
    PDFLogger.info(`Processing content section ${i + 1} of ${elements.length}...`);
    const pageElement = elements[i] as HTMLElement;

    const elementWidth = pageElement.offsetWidth || 800;
    const elementHeight = pageElement.scrollHeight;

    PDFLogger.info(`Section ${i + 1} dimensions: ${elementWidth}x${elementHeight}px`);

    // Determine if content fits on one page or needs splitting
    if (contentFitsOnOnePage(elementHeight)) {
      const result = await processSinglePageContent(pageElement, doc, i);
      doc = result.doc;
      totalImageSizeKB += result.imageSizeKB;
      totalPdfPages++;
      PDFLogger.info(`Section ${i + 1} → PDF page ${totalPdfPages} (${result.imageSizeKB.toFixed(2)} KB)`);
    } else {
      const result = await processMultiPageContent(pageElement, doc, i);
      doc = result.doc;
      totalImageSizeKB += result.totalImageSizeKB;
      totalPdfPages += result.pageCount;
    }
  }

  if (doc) {
    const stats = generateStats(totalImageSizeKB, totalPdfPages);
    logGenerationStats(stats, title);

    const safeTitle = sanitizeFilename(title);
    doc.save(`${safeTitle}.pdf`);
  } else {
    throw new Error('Failed to create PDF document');
  }
};

