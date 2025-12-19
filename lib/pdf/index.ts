/**
 * PDF Export Module - Public API
 * Centralized exports for PDF functionality
 */

export { generatePDF as generateMagazinePDF } from './pdf-generator';
export { captureElement } from './canvas-capture';
export { calculateOptimalContentWidth, calculateMaxPageHeight } from './page-splitter';
export { PDFDocumentService } from './services/pdf-document';
export { CanvasProcessorService } from './services/canvas-processor';
export { default as PDFLoggerService } from './services/logger';
export * from './errors';
export * from './constants';
export * from './types';
export * from './utils';
export * from './utils/dimensions';
export * from './utils/stats';
export * from './utils/validation';
export * from './utils/timeout';
export * from './utils/rendering';
export * from './utils/css-injector';

