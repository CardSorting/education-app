/**
 * Browser Print API PDF Export Service
 * 
 * A reliable alternative to html2canvas/jsPDF that uses the browser's native
 * print functionality. This approach:
 * - Uses native browser rendering (no canvas conversion)
 * - Works with all modern CSS features
 * - Produces high-quality output
 * - No external dependencies
 * - Fast and memory-efficient
 */

import type { EducationSection, EducationModule } from '../types';

export interface PrintExportOptions {
  title: string;
  onProgress?: (message: string) => void;
  renderSection?: (
    container: HTMLElement,
    module: EducationModule,
    section: EducationSection
  ) => Promise<void>;
}

export interface PrintExportProgress {
  stage: 'preparing' | 'printing' | 'complete';
  message: string;
}

/**
 * Prepares the document for printing by:
 * 1. Collecting all sections to print
 * 2. Creating a print-optimized container
 * 3. Injecting print CSS
 * 4. Triggering browser print dialog
 */
export class PrintPDFService {
  private printContainer: HTMLElement | null = null;
  private originalBodyStyles: string = '';
  private cleanupFunctions: Array<() => void> = [];

  /**
   * Exports content to PDF using browser print functionality
   */
  async exportToPDF(
    sections: Array<{ module: EducationModule; section: EducationSection }>,
    options: PrintExportOptions
  ): Promise<void> {
    const { title, onProgress, renderSection } = options;

    try {
      this.updateProgress(onProgress, {
        stage: 'preparing',
        message: 'Preparing content for printing...',
      });

      // Create print container with all sections
      const sectionContainers = this.preparePrintContainer(sections, title);

      // Render React components into containers if render function provided
      if (renderSection) {
        this.updateProgress(onProgress, {
          stage: 'preparing',
          message: 'Rendering sections...',
        });

        for (let i = 0; i < sections.length; i++) {
          const { module, section } = sections[i];
          const container = sectionContainers[i];
          
          if (container) {
            await renderSection(container, module, section);
          }
        }
      }

      // Wait for content to render (images, etc.)
      await this.waitForContentReady();

      this.updateProgress(onProgress, {
        stage: 'printing',
        message: 'Opening print dialog...',
      });

      // Trigger browser print
      window.print();

      this.updateProgress(onProgress, {
        stage: 'complete',
        message: 'Print dialog opened. Select "Save as PDF" to export.',
      });

      // Clean up after a delay to allow print dialog to open
      setTimeout(() => {
        this.cleanup();
      }, 1000);
    } catch (error) {
      this.cleanup();
      throw error;
    }
  }

  /**
   * Creates a print-optimized container with all sections
   * Returns array of section containers for React rendering
   */
  private preparePrintContainer(
    sections: Array<{ module: EducationModule; section: EducationSection }>,
    title: string
  ): HTMLElement[] {
    // Store original body styles
    this.originalBodyStyles = document.body.getAttribute('style') || '';

    // Create print container
    this.printContainer = document.createElement('div');
    this.printContainer.id = 'print-pdf-container';
    this.printContainer.className = 'print-pdf-container';

    // Add print-specific styles
    this.injectPrintStyles();

    // Create document structure
    const documentWrapper = document.createElement('div');
    documentWrapper.className = 'print-document';

    // Add title page
    const titlePage = this.createTitlePage(title);
    documentWrapper.appendChild(titlePage);

    // Add all sections and collect containers
    const sectionContainers: HTMLElement[] = [];
    sections.forEach(({ module, section }, index) => {
      const sectionElement = this.createSectionElement(module, section, index);
      documentWrapper.appendChild(sectionElement);
      sectionContainers.push(sectionElement);
    });

    this.printContainer.appendChild(documentWrapper);

    // Hide everything else and show only print container
    this.prepareBodyForPrint();

    document.body.appendChild(this.printContainer);

    // Register cleanup
    this.cleanupFunctions.push(() => {
      if (this.printContainer && this.printContainer.parentNode) {
        this.printContainer.parentNode.removeChild(this.printContainer);
      }
    });

    return sectionContainers;
  }

  /**
   * Creates a title page for the document
   */
  private createTitlePage(title: string): HTMLElement {
    const titlePage = document.createElement('div');
    titlePage.className = 'print-page print-title-page';
    titlePage.innerHTML = `
      <div class="title-page-content">
        <h1 class="document-title">${this.escapeHtml(title)}</h1>
      </div>
    `;
    return titlePage;
  }

  /**
   * Creates a section element for printing
   * Returns a container that will be populated by React rendering
   */
  private createSectionElement(
    module: EducationModule,
    section: EducationSection,
    index: number
  ): HTMLElement {
    const sectionContainer = document.createElement('div');
    sectionContainer.className = 'print-page education-page';
    sectionContainer.setAttribute('data-module-title', module.title);
    sectionContainer.setAttribute('data-section-title', section.title);
    sectionContainer.setAttribute('data-section-index', index.toString());
    
    // Container will be populated by React rendering
    return sectionContainer;
  }

  /**
   * Prepares the body for printing by hiding non-print elements
   */
  private prepareBodyForPrint(): void {
    // Hide all body children except our print container
    Array.from(document.body.children).forEach((child) => {
      if (child.id !== 'print-pdf-container') {
        (child as HTMLElement).style.display = 'none';
      }
    });

    // Set body styles for print
    document.body.style.margin = '0';
    document.body.style.padding = '0';
    document.body.style.background = 'white';

    this.cleanupFunctions.push(() => {
      // Restore body children
      Array.from(document.body.children).forEach((child) => {
        if (child.id !== 'print-pdf-container') {
          (child as HTMLElement).style.display = '';
        }
      });

      // Restore original body styles
      if (this.originalBodyStyles) {
        document.body.setAttribute('style', this.originalBodyStyles);
      } else {
        document.body.removeAttribute('style');
      }
    });
  }

  /**
   * Injects print-optimized CSS
   * Uses minimal styles to work with existing print-styles.css
   */
  private injectPrintStyles(): void {
    const styleId = 'print-pdf-styles';
    
    // Check if styles already exist
    if (document.getElementById(styleId)) {
      return;
    }

    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      /* Hide print container from screen view */
      @media screen {
        #print-pdf-container {
          position: fixed;
          left: -9999px;
          top: 0;
          width: 210mm;
          z-index: -9999;
          visibility: hidden;
        }
      }

      /* Show print container in print view */
      @media print {
        * {
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }

        body {
          margin: 0 !important;
          padding: 0 !important;
          background: white !important;
        }

        #print-pdf-container {
          position: relative !important;
          left: auto !important;
          top: auto !important;
          width: auto !important;
          z-index: auto !important;
          visibility: visible !important;
        }

        /* Hide everything except print container */
        body > *:not(#print-pdf-container) {
          display: none !important;
        }

        .print-page {
          page-break-after: always;
          page-break-inside: avoid;
        }

        .print-page:last-child {
          page-break-after: auto;
        }

        .print-title-page {
          display: flex;
          align-items: center;
          justify-content: center;
          min-height: 100vh;
        }

        .title-page-content {
          text-align: center;
        }

        .document-title {
          font-size: 2.5rem;
          font-weight: bold;
          margin: 0;
          color: #111827;
        }
      }
    `;

    document.head.appendChild(style);

    this.cleanupFunctions.push(() => {
      const existingStyle = document.getElementById(styleId);
      if (existingStyle) {
        existingStyle.remove();
      }
    });
  }

  /**
   * Waits for content to be ready (images loaded, etc.)
   */
  private async waitForContentReady(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.printContainer) {
        resolve();
        return;
      }

      // Wait for images to load
      const images = this.printContainer.querySelectorAll('img');
      if (images.length === 0) {
        resolve();
        return;
      }

      let loadedCount = 0;
      const totalImages = images.length;

      const checkComplete = () => {
        loadedCount++;
        if (loadedCount >= totalImages) {
          // Additional delay to ensure rendering is complete
          setTimeout(resolve, 100);
        }
      };

      images.forEach((img) => {
        if (img.complete) {
          checkComplete();
        } else {
          img.addEventListener('load', checkComplete);
          img.addEventListener('error', checkComplete);
        }
      });

      // Timeout fallback
      setTimeout(resolve, 2000);
    });
  }

  /**
   * Cleans up temporary elements and styles
   */
  private cleanup(): void {
    this.cleanupFunctions.forEach((cleanup) => {
      try {
        cleanup();
      } catch (error) {
        console.warn('Error during cleanup:', error);
      }
    });
    this.cleanupFunctions = [];
    this.printContainer = null;
  }

  /**
   * Updates progress callback if provided
   */
  private updateProgress(
    onProgress: PrintExportOptions['onProgress'],
    progress: PrintExportProgress
  ): void {
    if (onProgress) {
      try {
        onProgress(progress.message);
      } catch (error) {
        console.warn('Progress callback error:', error);
      }
    }
  }

  /**
   * Escapes HTML to prevent XSS
   */
  private escapeHtml(text: string): string {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}

/**
 * Main export function for browser print-based PDF export
 */
export async function exportToPDFViaPrint(
  sections: Array<{ module: EducationModule; section: EducationSection }>,
  options: PrintExportOptions
): Promise<void> {
  const service = new PrintPDFService();
  return service.exportToPDF(sections, options);
}

