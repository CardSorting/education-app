/**
 * Statistics Utilities
 * Functions for calculating and formatting PDF generation statistics
 */

import { formatFileSizeMB } from '../utils';
import type { PDFGenerationStats } from '../types';

/**
 * Generates PDF generation statistics
 */
export const generatePDFStats = (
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
 * Formats statistics for logging
 */
export const formatStatsForLogging = (stats: PDFGenerationStats) => {
  return {
    totalPages: stats.totalPages,
    totalSizeMB: stats.totalSizeMB,
    averageSizeKB: stats.averageSizeKB,
  };
};

