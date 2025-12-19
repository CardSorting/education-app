/**
 * PDF Export Type Definitions
 */

export interface PDFExportOptions {
  title: string;
  elements: NodeListOf<Element>;
  onProgress?: (progress: PDFExportProgress) => void;
  timeout?: number;
}

export interface PDFExportProgress {
  currentSection: number;
  totalSections: number;
  currentPage: number;
  totalPages: number;
  percentage: number;
  stage: 'validating' | 'rendering' | 'capturing' | 'processing' | 'finalizing';
  message: string;
}

export interface PageDimensions {
  width: number;
  height: number;
}

export interface ScaledDimensions {
  widthMm: number;
  heightMm: number;
  xOffset: number;
  yOffset: number;
}

export interface CanvasCaptureOptions {
  element: HTMLElement;
  scale?: number;
  backgroundColor?: string;
}

export interface PDFGenerationStats {
  totalPages: number;
  totalImageSizeKB: number;
  averageSizeKB: number;
  totalSizeMB: string;
}

