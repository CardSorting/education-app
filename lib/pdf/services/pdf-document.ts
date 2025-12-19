/**
 * PDF Document Service
 * Manages PDF document creation and page operations
 */

import { jsPDF } from 'jspdf';
import { PAGE_WIDTH_MM, PAGE_HEIGHT_MM } from '../constants';
import type { ScaledDimensions } from '../types';

export class PDFDocumentService {
  private doc: jsPDF | null = null;

  /**
   * Initializes a new PDF document
   */
  initialize(): void {
    this.doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [PAGE_WIDTH_MM, PAGE_HEIGHT_MM],
    });
  }

  /**
   * Adds a new page to the PDF
   */
  addPage(): void {
    if (!this.doc) {
      this.initialize();
    } else {
      this.doc.addPage([PAGE_WIDTH_MM, PAGE_HEIGHT_MM], 'portrait');
    }
  }

  /**
   * Adds an image to the current page
   */
  addImage(
    imageData: string,
    dimensions: ScaledDimensions,
    format: 'JPEG' | 'PNG' = 'JPEG'
  ): void {
    if (!this.doc) {
      this.initialize();
    }

    this.doc!.addImage(
      imageData,
      format,
      dimensions.xOffset,
      dimensions.yOffset,
      dimensions.widthMm,
      dimensions.heightMm
    );
  }

  /**
   * Saves the PDF with the given filename
   */
  save(filename: string): void {
    if (!this.doc) {
      throw new Error('PDF document not initialized');
    }
    this.doc.save(filename);
  }

  /**
   * Gets the current document instance
   */
  getDocument(): jsPDF {
    if (!this.doc) {
      this.initialize();
    }
    return this.doc!;
  }

  /**
   * Checks if document is initialized
   */
  isInitialized(): boolean {
    return this.doc !== null;
  }
}

