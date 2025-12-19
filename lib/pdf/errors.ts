/**
 * PDF Export Error Classes
 * Custom error types for better error handling and recovery
 */

export class PDFExportError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly cause?: Error
  ) {
    super(message);
    this.name = 'PDFExportError';
    Object.setPrototypeOf(this, PDFExportError.prototype);
  }
}

export class PDFGenerationError extends PDFExportError {
  constructor(message: string, cause?: Error) {
    super(message, 'PDF_GENERATION_ERROR', cause);
    this.name = 'PDFGenerationError';
    Object.setPrototypeOf(this, PDFGenerationError.prototype);
  }
}

export class CanvasCaptureError extends PDFExportError {
  constructor(message: string, cause?: Error) {
    super(message, 'CANVAS_CAPTURE_ERROR', cause);
    this.name = 'CanvasCaptureError';
    Object.setPrototypeOf(this, CanvasCaptureError.prototype);
  }
}

export class ValidationError extends PDFExportError {
  constructor(message: string, public readonly field?: string) {
    super(message, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
    Object.setPrototypeOf(this, ValidationError.prototype);
  }
}

export class TimeoutError extends PDFExportError {
  constructor(message: string, public readonly timeoutMs: number) {
    super(message, 'TIMEOUT_ERROR');
    this.name = 'TimeoutError';
    Object.setPrototypeOf(this, TimeoutError.prototype);
  }
}

