/**
 * PDF Generator Service
 * Orchestrates PDF generation using modular services
 */

import { PDF_CONFIG, PAGE_WIDTH_MM, PAGE_HEIGHT_MM, PRINTABLE_AREA } from './constants';
import { PDFDocumentService } from './services/pdf-document';
import PDFLoggerService from './services/logger';
import { processContentSection } from './processors/page-processor';
import { generatePDFStats } from './utils/stats';
import { validateExportOptions } from './utils/validation';
import { withTimeout } from './utils/timeout';
import { sanitizeFilename } from './utils';
import { PDFGenerationError } from './errors';
import type { PDFExportOptions, PDFExportProgress } from './types';

/**
 * Updates progress callback if provided
 */
const updateProgress = (
  onProgress: PDFExportOptions['onProgress'],
  progress: PDFExportProgress
): void => {
  if (onProgress) {
    try {
      onProgress(progress);
    } catch (error) {
      PDFLoggerService.warn('Progress callback error:', error);
    }
  }
};

/**
 * Main PDF generation function
 * Orchestrates the PDF export process using modular services
 * @throws {PDFGenerationError} If PDF generation fails
 */
export const generatePDF = async (options: PDFExportOptions): Promise<void> => {
  const { title, elements, onProgress, timeout = PDF_CONFIG.EXPORT_TIMEOUT_MS } = options;

  try {
    // Validate inputs
    PDFLoggerService.info('Starting PDF generation validation...');
    updateProgress(onProgress, {
      currentSection: 0,
      totalSections: elements.length,
      currentPage: 0,
      totalPages: 0,
      percentage: 0,
      stage: 'validating',
      message: 'Validating export options...',
    });

    try {
      validateExportOptions({ title, elements });
      PDFLoggerService.info('Validation complete');
    } catch (validationError) {
      PDFLoggerService.error('Validation failed:', validationError);
      throw validationError;
    }

    // Log export start
    PDFLoggerService.exportStart(
      elements.length,
      `${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`,
      `${PRINTABLE_AREA.WIDTH_MM}mm x ${PRINTABLE_AREA.HEIGHT_MM}mm`
    );

    updateProgress(onProgress, {
      currentSection: 0,
      totalSections: elements.length,
      currentPage: 0,
      totalPages: 0,
      percentage: 5,
      stage: 'rendering',
      message: 'Initializing PDF document...',
    });

    // Initialize PDF document service
    const docService = new PDFDocumentService();
    let totalImageSizeKB = 0;
    let totalPdfPages = 0;

    // Process each content element
    for (let i = 0; i < elements.length; i++) {
      const pageElement = elements[i] as HTMLElement;
      const elementWidth = pageElement.offsetWidth || 800;
      const elementHeight = pageElement.scrollHeight;

      const sectionProgress = ((i + 1) / elements.length) * 90; // 90% for processing, 10% for finalizing

      updateProgress(onProgress, {
        currentSection: i + 1,
        totalSections: elements.length,
        currentPage: totalPdfPages,
        totalPages: totalPdfPages, // Will be updated after processing
        percentage: Math.round(sectionProgress),
        stage: 'processing',
        message: `Processing section ${i + 1} of ${elements.length}...`,
      });

      PDFLoggerService.sectionStart(i + 1, elements.length);
      PDFLoggerService.sectionDimensions(i + 1, elementWidth, elementHeight);

      // Process section with timeout
      const sectionPromise = processContentSection(pageElement, docService, i);
      const result = await withTimeout(
        sectionPromise,
        PDF_CONFIG.SECTION_TIMEOUT_MS,
        `Section ${i + 1} processing timed out`
      );

      totalImageSizeKB += result.totalImageSizeKB;
      totalPdfPages += result.pageCount;
    }

    updateProgress(onProgress, {
      currentSection: elements.length,
      totalSections: elements.length,
      currentPage: totalPdfPages,
      totalPages: totalPdfPages,
      percentage: 95,
      stage: 'finalizing',
      message: 'Finalizing PDF...',
    });

    // Generate and log statistics
    const stats = generatePDFStats(totalImageSizeKB, totalPdfPages);
    const safeTitle = sanitizeFilename(title);

    PDFLoggerService.exportComplete({
      totalPages: stats.totalPages,
      totalSizeMB: stats.totalSizeMB,
      averageSizeKB: stats.averageSizeKB,
      scale: PDF_CONFIG.PRINT_SCALE,
      quality: Math.round(PDF_CONFIG.JPEG_QUALITY * 100),
      pageSize: `${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`,
      filename: `${safeTitle}.pdf`,
    });

    updateProgress(onProgress, {
      currentSection: elements.length,
      totalSections: elements.length,
      currentPage: totalPdfPages,
      totalPages: totalPdfPages,
      percentage: 100,
      stage: 'finalizing',
      message: 'Saving PDF...',
    });

    // Save PDF
    docService.save(`${safeTitle}.pdf`);

    updateProgress(onProgress, {
      currentSection: elements.length,
      totalSections: elements.length,
      currentPage: totalPdfPages,
      totalPages: totalPdfPages,
      percentage: 100,
      stage: 'finalizing',
      message: 'Export complete!',
    });
  } catch (error) {
    const errorMessage =
      error instanceof Error
        ? error.message
        : 'Unknown error occurred during PDF generation';

    PDFLoggerService.error('PDF generation failed:', errorMessage);

    if (error instanceof PDFGenerationError) {
      throw error;
    }

    throw new PDFGenerationError(
      `Failed to generate PDF: ${errorMessage}`,
      error instanceof Error ? error : undefined
    );
  }
};

