/**
 * PDF Export Hook
 * Manages PDF export state and operations
 */

import { useState, useCallback } from 'react';
import { generateMagazinePDF } from '../lib/pdf-service';
import { PDFExportError } from '../lib/pdf/errors';
import PDFLoggerService from '../lib/pdf/services/logger';
import type { PDFExportOptions, PDFExportProgress } from '../lib/pdf/types';

export interface UsePDFExportReturn {
  isExporting: boolean;
  error: string | null;
  progress: PDFExportProgress | null;
  exportPDF: (options: PDFExportOptions) => Promise<void>;
  clearError: () => void;
}

/**
 * Hook for managing PDF export operations
 */
export const usePDFExport = (): UsePDFExportReturn => {
  const [isExporting, setIsExporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<PDFExportProgress | null>(null);

  const exportPDF = useCallback(async (options: PDFExportOptions) => {
    setIsExporting(true);
    setError(null);
    setProgress(null);

    try {
      // Wrap progress callback to update state
      const optionsWithProgress: PDFExportOptions = {
        ...options,
        onProgress: (progressData) => {
          setProgress(progressData);
          // Also call original callback if provided
          if (options.onProgress) {
            options.onProgress(progressData);
          }
        },
      };

      await generateMagazinePDF(optionsWithProgress);
      setProgress(null); // Clear progress on success
    } catch (err) {
      let errorMessage = 'Unknown error occurred';
      
      if (err instanceof PDFExportError) {
        errorMessage = err.message;
        PDFLoggerService.error(`PDF export error [${err.code}]:`, err.message);
      } else if (err instanceof Error) {
        errorMessage = err.message;
        PDFLoggerService.error('PDF export failed:', err.message);
      } else {
        PDFLoggerService.error('PDF export failed with unknown error:', err);
      }
      
      setError(errorMessage);
      setProgress(null);
    } finally {
      setIsExporting(false);
    }
  }, []);

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    isExporting,
    error,
    progress,
    exportPDF,
    clearError,
  };
};

