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
            
            // Force a reflow to ensure React has rendered
            void container.offsetHeight;
            
            // Wait a bit more for React to fully render
            await new Promise(resolve => setTimeout(resolve, 200));
          }
        }
      }

      // Wait for content to render (images, etc.)
      await this.waitForContentReady();

      // Additional wait to ensure React has fully rendered all content
      await new Promise(resolve => setTimeout(resolve, 500));

      // Verify content is actually rendered
      const educationPages = this.printContainer?.querySelectorAll('.education-page');
      if (!educationPages || educationPages.length === 0) {
        throw new Error('No pages found. Content failed to render.');
      }
      
      // Check each page has content blocks
      let hasValidContent = false;
      educationPages.forEach((page) => {
        const contentBlocks = page.querySelectorAll('[data-block-type]');
        const textContent = page.textContent?.trim() || '';
        if (contentBlocks.length > 0 || textContent.length > 50) {
          hasValidContent = true;
        }
      });
      
      if (!hasValidContent) {
        console.warn('[PDF Export] Content blocks may not have rendered properly');
        // Don't throw, just warn - let print dialog open anyway
      }

      this.updateProgress(onProgress, {
        stage: 'printing',
        message: 'Opening print dialog...\n\nTip: In print settings, disable "Headers and footers" to remove URLs.',
      });

      // Small delay before print to ensure everything is ready
      await new Promise(resolve => setTimeout(resolve, 200));

      // Trigger browser print
      window.print();

      this.updateProgress(onProgress, {
        stage: 'complete',
        message: 'Print dialog opened.\n\nTo remove "localhost:3000" from footer:\n1. In print dialog, click "More settings"\n2. Uncheck "Headers and footers"\n3. Then select "Save as PDF"',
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
    // Ensure container can render content even when off-screen
    this.printContainer.style.width = '210mm';
    this.printContainer.style.minHeight = '100vh';

    // Add print-specific styles
    this.injectPrintStyles();

    // Create document structure
    const documentWrapper = document.createElement('div');
    documentWrapper.className = 'print-document';

    // Add all sections and collect containers (no title page)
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
      /* Hide print container from screen view but allow rendering */
      @media screen {
        #print-pdf-container {
          position: fixed;
          /* Use transform instead of left - doesn't affect rendering */
          transform: translateX(-9999px);
          top: 0;
          width: 210mm;
          min-height: 100vh;
          z-index: -9999;
          /* Keep visible for rendering, just move off-screen */
          opacity: 1;
          visibility: visible;
          pointer-events: none;
          /* Ensure container is rendered */
          will-change: transform;
        }
        
        /* Ensure all content is rendered even when container is off-screen */
        #print-pdf-container * {
          visibility: visible !important;
          opacity: 1 !important;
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
        
        /* Page setup for better printing - Production Quality */
        @page {
          size: A4 portrait;
          margin: 15mm 12mm 15mm 12mm;
          marks: none;
        }
        
        /* Remove browser-added URLs and page info from print */
        @page {
          @top-right-corner { content: none; }
          @top-right { content: none; }
          @bottom-right-corner { content: none; }
          @bottom-right { content: none; }
          @bottom-left-corner { content: none; }
          @bottom-left { content: none; }
          @top-left-corner { content: none; }
          @top-left { content: none; }
        }
        
        /* World-class Production-quality typography - Academic Excellence */
        body, .education-page {
          font-family: "Georgia", "Times New Roman", "Times", serif;
          font-size: 11pt;
          line-height: 1.65;
          color: #1a1a1a;
          text-rendering: optimizeLegibility;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          font-feature-settings: "kern" 1, "liga" 1, "onum" 1;
        }
        
        /* Professional document spacing */
        .education-page {
          padding: 0;
          margin: 0;
          background: white;
          box-shadow: none;
        }
        
        /* World-class header styling - matches rendered page exactly */
        .education-page header {
          padding: 2rem 3.5rem 1.5rem 3.5rem;
          background: white;
          border-bottom: none;
        }
        
        /* Decorative module title lines - exact match */
        .education-page header [data-section="header"] > div:first-child {
          display: flex !important;
          align-items: center !important;
          gap: 1rem !important;
          margin-bottom: 1rem !important;
        }
        
        .education-page header [data-section="header"] > div:first-child > div:first-child,
        .education-page header [data-section="header"] > div:first-child > div:last-child {
          flex: 1 !important;
          height: 1px !important;
          background: #e2e8f0 !important;
        }
        
        .education-page header [data-section="header"] > div:first-child span {
          font-size: 0.6875rem !important;
          font-weight: 700 !important;
          letter-spacing: 0.25em !important;
          text-transform: uppercase !important;
          color: #94a3b8 !important;
          white-space: nowrap !important;
        }
        
        /* Main heading - exact match to rendered */
        .education-page header h1 {
          font-family: "Georgia", "Times New Roman", serif !important;
          font-size: 1.875rem !important;
          font-weight: 700 !important;
          line-height: 1.2 !important;
          text-align: center !important;
          color: #000 !important;
          letter-spacing: -0.025em !important;
          margin: 1rem 0 1rem 0 !important;
        }
        
        /* Learning goal box - exact match to bg-slate-50/80 */
        .education-page header [itemType*="LearningResource"] {
          margin-top: 1rem !important;
          padding: 1rem 1.5rem !important;
          background: rgba(248, 250, 252, 0.8) !important;
          border: 1px solid #e2e8f0 !important;
          border-radius: 0.75rem !important;
          display: flex !important;
          gap: 1.25rem !important;
          align-items: flex-start !important;
        }
        
        .education-page header [itemType*="LearningResource"] > div:first-child {
          margin-top: 0.25rem !important;
          background: white !important;
          border: 1px solid #e2e8f0 !important;
          border-radius: 0.5rem !important;
          padding: 0.375rem !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
        }
        
        .education-page header [itemType*="LearningResource"] h3 {
          font-size: 0.625rem !important;
          font-weight: 700 !important;
          letter-spacing: 0.1em !important;
          text-transform: uppercase !important;
          margin-bottom: 0.5rem !important;
          color: #94a3b8 !important;
        }
        
        .education-page header [itemType*="LearningResource"] p {
          font-size: 0.75rem !important;
          font-weight: 500 !important;
          line-height: 1.625 !important;
          color: #475569 !important;
          margin: 0 !important;
        }

        #print-pdf-container {
          position: relative !important;
          transform: none !important;
          top: auto !important;
          width: auto !important;
          z-index: auto !important;
          opacity: 1 !important;
          visibility: visible !important;
          pointer-events: auto !important;
        }
        
        /* Ensure all content is visible in print */
        .education-page,
        .education-page * {
          visibility: visible !important;
          opacity: 1 !important;
          display: revert !important;
        }
        
        /* Ensure content blocks container is visible */
        .education-page main[data-section="content-blocks"],
        .education-page [data-section="content-blocks"] {
          display: flex !important;
          flex-direction: column !important;
          visibility: visible !important;
          opacity: 1 !important;
          overflow: visible !important;
          overflow-y: visible !important;
          overflow-x: visible !important;
          max-height: none !important;
          height: auto !important;
          min-height: auto !important;
        }
        
        /* Override any overflow-hidden classes in print */
        .education-page .overflow-hidden {
          overflow: visible !important;
        }
        
        /* Ensure the content section itself is visible */
        .education-page [data-section="content"] {
          overflow: visible !important;
          overflow-y: visible !important;
          max-height: none !important;
          height: auto !important;
        }
        
        /* World-class content blocks - optimized spacing */
        .education-page [data-block-type] {
          display: block !important;
          visibility: visible !important;
          opacity: 1 !important;
          page-break-inside: avoid;
          break-inside: avoid;
          overflow: visible !important;
          orphans: 3;
          widows: 3;
        }
        
        /* Optimize spacing between content blocks */
        .education-page [data-section="content-blocks"] > [data-block-type] {
          margin-bottom: 1rem !important;
          margin-top: 1rem !important;
        }
        
        .education-page [data-section="content-blocks"] > [data-block-type]:first-child {
          margin-top: 0 !important;
        }
        
        .education-page [data-section="content-blocks"] > [data-block-type]:last-child {
          margin-bottom: 0 !important;
        }
        
        /* World-class content section spacing - exact match */
        .education-page [data-section="content"] {
          padding: 0 3.5rem 3rem 3.5rem !important;
        }
        
        
        /* Ensure content blocks with overflow-hidden don't clip content */
        .education-page [data-block-type].overflow-hidden {
          overflow: visible !important;
        }
        
        /* Ensure images and diagrams inside content blocks are visible */
        .education-page [data-block-type] img,
        .education-page [data-block-type] figure,
        .education-page [data-block-type] svg {
          max-width: 100% !important;
          height: auto !important;
          visibility: visible !important;
          display: block !important;
        }
        
        /* World-class text content - ensure all text is visible */
        .education-page p,
        .education-page div[data-block-type="theory"],
        .education-page div[data-block-type="example"],
        .education-page div[data-block-type="historical_context"],
        .education-page div[data-block-type="code_snippet"] {
          display: block !important;
          visibility: visible !important;
          opacity: 1 !important;
          orphans: 3;
          widows: 3;
        }
        
        /* Ensure all text color classes work in print */
        .education-page .text-gray-900 {
          color: #111827 !important;
        }
        
        .education-page .text-gray-800 {
          color: #1e293b !important;
        }
        
        .education-page .text-gray-700 {
          color: #374151 !important;
        }
        
        .education-page .text-gray-600 {
          color: #475569 !important;
        }
        
        .education-page .text-black {
          color: #000 !important;
        }
        
        /* World-class paragraph spacing - exact match */
        .education-page p {
          margin-bottom: 0.5rem !important;
          margin-top: 0 !important;
          line-height: 1.625 !important;
          color: #111827 !important;
        }
        
        /* Markdown strong with yellow highlight - exact match */
        .education-page p strong,
        .education-page span.font-bold {
          font-weight: 700 !important;
          color: #000 !important;
          background: #fef08a !important;
          padding: 0.0625rem 0.25rem !important;
          border-radius: 0.125rem !important;
        }
        
        /* Markdown inline code - exact match */
        .education-page code:not(pre code) {
          font-family: "Courier New", "Monaco", monospace !important;
          font-size: 0.75rem !important;
          background: #f1f5f9 !important;
          padding: 0.125rem 0.375rem !important;
          border-radius: 0.25rem !important;
          color: #dc2626 !important;
        }
        
        /* Markdown blockquote - exact match */
        .education-page blockquote {
          border-left: 4px solid #bfdbfe !important;
          padding-left: 1rem !important;
          padding-right: 0.5rem !important;
          font-style: italic !important;
          color: #475569 !important;
          background: #f8fafc !important;
          padding-top: 0.5rem !important;
          padding-bottom: 0.5rem !important;
          border-radius: 0 0.375rem 0.375rem 0 !important;
          margin: 0.75rem 0 !important;
        }
        
        /* Markdown headings in content - exact match */
        .education-page h3 {
          font-family: "Georgia", serif !important;
          font-weight: 700 !important;
          color: #000 !important;
          border-bottom: 1px solid #f1f5f9 !important;
          padding-bottom: 0.5rem !important;
          font-size: 1.25rem !important;
          margin: 1rem 0 0.5rem 0 !important;
        }
        
        .education-page h4 {
          font-family: "Georgia", serif !important;
          font-weight: 700 !important;
          color: #1e293b !important;
          font-size: 1.125rem !important;
          margin: 1rem 0 0.75rem 0 !important;
        }
        
        .education-page h5 {
          font-weight: 700 !important;
          color: #1e293b !important;
          font-size: 1.125rem !important;
          margin: 0.75rem 0 0.5rem 0 !important;
        }
        
        /* Markdown lists - exact match */
        .education-page ul,
        .education-page ol {
          margin: 0.75rem 0 0.75rem 1.25rem !important;
          padding-left: 1.25rem !important;
          color: #111827 !important;
        }
        
        .education-page li {
          margin: 0.25rem 0 !important;
          line-height: 1.625 !important;
        }
        
        /* World-class Theory blocks - exact match to rendered */
        .education-page div[data-block-type="theory"] {
          font-family: "Georgia", "Times New Roman", serif !important;
          font-size: 0.9375rem !important;
          line-height: 1.75 !important;
          color: #111827 !important;
          margin-bottom: 1rem !important;
          text-align: left !important;
        }
        
        /* World-class heading hierarchy - optimized for academic documents */
        .education-page h1 {
          font-family: "Georgia", "Times New Roman", serif !important;
          font-size: 1.875rem !important;
          font-weight: 700 !important;
          line-height: 1.2 !important;
          margin-top: 2rem !important;
          margin-bottom: 1rem !important;
          page-break-after: avoid;
          break-after: avoid;
          color: #000 !important;
          letter-spacing: -0.025em !important;
        }
        
        .education-page h2 {
          font-family: "Georgia", "Times New Roman", serif !important;
          font-size: 1.5rem !important;
          font-weight: 700 !important;
          line-height: 1.3 !important;
          margin-top: 2rem !important;
          margin-bottom: 0.75rem !important;
          page-break-after: avoid;
          break-after: avoid;
          color: #1e293b !important;
        }
        
        /* Note: h3-h6 are handled in markdown section above */
        
        /* Ensure markdown content is visible */
        .education-page .text-gray-900,
        .education-page .text-gray-800,
        .education-page .text-gray-600 {
          color: #111827 !important;
          visibility: visible !important;
        }
        
        /* World-class Example blocks - exact match to bg-blue-50/50 */
        .education-page [data-block-type="example"] {
          border-radius: 0.75rem !important;
          padding: 0 !important;
          margin: 1rem 0 !important;
          background: rgba(239, 246, 255, 0.5) !important;
          border: 1px solid #dbeafe !important;
          overflow: hidden !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        
        .education-page [data-block-type="example"] > div:first-child {
          background: rgba(219, 234, 254, 0.5) !important;
          border-bottom: 1px solid #dbeafe !important;
          padding: 0.75rem 1rem !important;
          display: flex !important;
          align-items: center !important;
          gap: 0.5rem !important;
        }
        
        .education-page [data-block-type="example"] > div:first-child > div:first-child {
          background: #3b82f6 !important;
          color: white !important;
          padding: 0.25rem !important;
          border-radius: 0.375rem !important;
        }
        
        .education-page [data-block-type="example"] > div:first-child span {
          font-size: 0.75rem !important;
          font-weight: 700 !important;
          letter-spacing: 0.1em !important;
          text-transform: uppercase !important;
          color: #1e40af !important;
        }
        
        .education-page [data-block-type="example"] > div:last-child {
          font-family: system-ui, -apple-system, sans-serif !important;
          font-size: 0.875rem !important;
          line-height: 1.625 !important;
          color: #1e293b !important;
          padding: 1rem !important;
        }
        
        /* World-class Historical Context - exact match to bg-amber-50 */
        .education-page [data-block-type="historical_context"] {
          border-radius: 0.75rem !important;
          padding: 1rem !important;
          margin: 1rem 0 !important;
          background: #fffbeb !important;
          border: 1px solid #fde68a !important;
          overflow: hidden !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        
        .education-page [data-block-type="historical_context"] > div {
          display: flex !important;
          gap: 1.25rem !important;
        }
        
        .education-page [data-block-type="historical_context"] > div > div:first-child {
          flex-shrink: 0 !important;
          margin-top: 0.25rem !important;
        }
        
        .education-page [data-block-type="historical_context"] > div > div:first-child > div {
          background: #fde68a !important;
          color: #92400e !important;
          border-radius: 0.5rem !important;
          padding: 0.375rem !important;
        }
        
        .education-page [data-block-type="historical_context"] h4 {
          font-size: 0.75rem !important;
          font-weight: 700 !important;
          letter-spacing: 0.1em !important;
          text-transform: uppercase !important;
          margin-bottom: 0.5rem !important;
          color: #92400e !important;
        }
        
        .education-page [data-block-type="historical_context"] > div > div:last-child {
          font-family: "Georgia", serif !important;
          font-size: 0.875rem !important;
          line-height: 1.625 !important;
          color: rgba(146, 64, 14, 0.9) !important;
          font-style: italic !important;
        }
        
        /* World-class Critical Thinking - exact match to bg-emerald-50/30 */
        .education-page [data-block-type="critical_thinking"] {
          border-radius: 0.75rem !important;
          padding: 1rem !important;
          margin: 1rem 0 !important;
          background: rgba(236, 253, 245, 0.3) !important;
          border-left: 4px solid #10b981 !important;
          border-right: none !important;
          border-top: none !important;
          border-bottom: none !important;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        
        .education-page [data-block-type="critical_thinking"] h4 {
          font-size: 0.875rem !important;
          font-weight: 700 !important;
          margin-bottom: 0.75rem !important;
          color: #065f46 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.025em !important;
          display: flex !important;
          align-items: center !important;
          gap: 0.5rem !important;
        }
        
        .education-page [data-block-type="critical_thinking"] > div:last-child {
          font-size: 0.875rem !important;
          line-height: 1.625 !important;
          color: #1e293b !important;
          font-style: italic !important;
          font-weight: 500 !important;
        }
        
        /* World-class Code blocks - exact match to bg-slate-900 */
        .education-page [data-block-type="code_snippet"] {
          margin: 1rem 0 !important;
          border-radius: 0.5rem !important;
          border: 1px solid #1e293b !important;
          background: #0f172a !important;
          page-break-inside: avoid;
          break-inside: avoid;
          overflow: hidden !important;
          box-shadow: 0 4px 6px rgba(0,0,0,0.1) !important;
        }
        
        .education-page [data-block-type="code_snippet"] > div:first-child {
          background: #020617 !important;
          border-bottom: 1px solid #1e293b !important;
          padding: 0.5rem 1rem !important;
          display: flex !important;
          align-items: center !important;
          justify-content: space-between !important;
        }
        
        .education-page [data-block-type="code_snippet"] > div:first-child > div:first-child {
          display: flex !important;
          align-items: center !important;
          gap: 0.5rem !important;
        }
        
        .education-page [data-block-type="code_snippet"] > div:first-child span {
          font-family: "Courier New", monospace !important;
          font-size: 0.625rem !important;
          color: #94a3b8 !important;
        }
        
        .education-page [data-block-type="code_snippet"] > div:first-child > div:last-child {
          display: flex !important;
          gap: 0.375rem !important;
        }
        
        .education-page [data-block-type="code_snippet"] > div:first-child > div:last-child > div {
          width: 0.625rem !important;
          height: 0.625rem !important;
          border-radius: 50% !important;
        }
        
        .education-page [data-block-type="code_snippet"] pre {
          font-family: "Courier New", "Monaco", monospace !important;
          font-size: 0.75rem !important;
          line-height: 1.625 !important;
          color: #ecfdf5 !important;
          padding: 1rem !important;
          margin: 0 !important;
          white-space: pre-wrap !important;
          word-wrap: break-word !important;
          overflow-x: auto !important;
        }
        
        /* World-class Formula display - exact match with shadow offset */
        .education-page [data-block-type="formula"] {
          margin: 1.5rem 0 !important;
          page-break-inside: avoid;
          break-inside: avoid;
          text-align: center !important;
          display: flex !important;
          justify-content: center !important;
        }
        
        .education-page [data-block-type="formula"] > div {
          display: inline-block !important;
          padding: 1.5rem 2rem !important;
          background: white !important;
          border: 2px solid #e2e8f0 !important;
          border-radius: 0.75rem !important;
          box-shadow: 4px 4px 0px rgba(0,0,0,0.05) !important;
          min-width: 70% !important;
          position: relative !important;
        }
        
        .education-page [data-block-type="formula"] > div > div:first-child {
          position: absolute !important;
          top: 0 !important;
          left: 50% !important;
          transform: translateX(-50%) translateY(-50%) !important;
          background: white !important;
          border: 1px solid #cbd5e1 !important;
          padding: 0.25rem 0.75rem !important;
          border-radius: 9999px !important;
          font-size: 0.625rem !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.1em !important;
          color: #94a3b8 !important;
          display: flex !important;
          align-items: center !important;
          gap: 0.5rem !important;
        }
        
        .education-page [data-block-type="formula"] > div > div:last-child {
          font-family: "Georgia", serif !important;
          font-size: 1.5rem !important;
          font-weight: 700 !important;
          color: #111827 !important;
          letter-spacing: 0.025em !important;
        }
        
        /* Better table styling if present */
        .education-page table {
          width: 100% !important;
          border-collapse: collapse !important;
          margin: 1.5rem 0 !important;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        
        .education-page table th,
        .education-page table td {
          padding: 0.75rem !important;
          border: 1px solid #e5e7eb !important;
        }
        
        /* Production-quality text rendering */
        .education-page {
          text-rendering: optimizeLegibility;
          -webkit-font-smoothing: antialiased;
          -moz-osx-font-smoothing: grayscale;
          font-feature-settings: "kern" 1, "liga" 1;
        }
        
        /* Professional link styling for print */
        .education-page a {
          color: #1e40af;
          text-decoration: underline;
          text-decoration-color: #93c5fd;
        }
        
        .education-page a:visited {
          color: #7c3aed;
        }
        
        /* Production-quality image rendering */
        .education-page img {
          image-rendering: -webkit-optimize-contrast;
          image-rendering: crisp-edges;
          max-width: 100%;
          height: auto;
          display: block;
        }
        
        /* Professional code and inline code */
        .education-page code {
          font-family: "Courier New", "Monaco", monospace;
          font-size: 10pt;
          background: #f3f4f6;
          padding: 0.125rem 0.375rem;
          border-radius: 0.25rem;
          color: #dc2626;
        }
        
        /* Professional emphasis */
        .education-page strong, .education-page b {
          font-weight: 700;
          color: #000;
        }
        
        .education-page em, .education-page i {
          font-style: italic;
        }
        
        /* Professional horizontal rules */
        .education-page hr {
          border: none;
          border-top: 1px solid #e5e7eb;
          margin: 2rem 0;
        }
        
        /* Professional table styling */
        .education-page table {
          width: 100%;
          border-collapse: collapse;
          margin: 2rem 0;
          page-break-inside: avoid;
          font-size: 10pt;
        }
        
        .education-page table thead {
          background: #f9fafb;
          border-bottom: 2px solid #e5e7eb;
        }
        
        .education-page table th {
          padding: 0.75rem 1rem;
          text-align: left;
          font-weight: 600;
          color: #1f2937;
        }
        
        .education-page table td {
          padding: 0.75rem 1rem;
          border-bottom: 1px solid #e5e7eb;
        }
        
        .education-page table tbody tr:last-child td {
          border-bottom: none;
        }
        
        /* Professional print optimization */
        .education-page * {
          -webkit-print-color-adjust: exact;
          print-color-adjust: exact;
          color-adjust: exact;
        }
        
        /* Remove any overflow hidden that might hide content */
        .education-page [data-section="content"] {
          overflow: visible !important;
          max-height: none !important;
        }
        
        /* Allow page to expand to fit all content */
        .education-page {
          min-height: auto !important;
          height: auto !important;
          max-height: none !important;
          overflow: visible !important;
        }
        
        /* Override inline styles that constrain height */
        .education-page[style*="max-height"],
        .education-page[style*="overflow"] {
          max-height: none !important;
          overflow: visible !important;
        }
        
        /* Override activities section inline styles */
        .education-page [data-section="activities"][style*="max-height"],
        .education-page [data-section="activities"][style*="overflow"] {
          max-height: none !important;
          overflow: visible !important;
          height: auto !important;
        }
        
        /* Ensure activities section is visible */
        .education-page [data-section="activities"] {
          visibility: visible !important;
          display: block !important;
          overflow: visible !important;
        }
        
        /* Ensure image section doesn't clip */
        .education-page [data-section="image"] {
          overflow: visible !important;
          max-height: none !important;
        }
        
        .education-page [data-section="image"] figure {
          overflow: visible !important;
        }
        
        .education-page [data-section="image"] img {
          max-height: none !important;
          height: auto !important;
        }

        /* Hide everything except print container */
        body > *:not(#print-pdf-container) {
          display: none !important;
        }

        .print-page {
          page-break-after: auto;
          page-break-inside: avoid;
          break-after: auto;
          break-inside: avoid;
          /* Allow content to flow naturally across pages */
          min-height: 0;
        }

        .print-page:last-child {
          page-break-after: auto;
          break-after: auto;
        }
        
        /* Allow content to flow to next page if needed */
        .education-page {
          page-break-after: auto;
          break-after: auto;
          /* Better page break handling */
          orphans: 3;
          widows: 3;
        }
        
        /* Smart page breaks - avoid breaking right after headers */
        .education-page header + * {
          page-break-before: avoid;
          break-before: avoid;
        }
        
        /* Avoid breaking between closely related content */
        .education-page [data-section="image"] + [data-section="content-blocks"] {
          page-break-before: avoid;
          break-before: avoid;
        }
        
        /* Allow breaking between major sections if needed */
        .education-page [data-section="content-blocks"] + [data-section="activities"] {
          page-break-before: auto;
          break-before: auto;
        }
        
        /* Prevent breaking inside content blocks */
        .education-page [data-block-type] {
          page-break-inside: avoid;
          break-inside: avoid;
          orphans: 3;
          widows: 3;
        }
        
        /* Prevent breaking inside figures */
        .education-page figure {
          page-break-inside: avoid;
          break-inside: avoid;
          page-break-after: avoid;
          break-after: avoid;
        }
        
        /* World-class Figure styling - exact match to rendered */
        .education-page [data-section="image"] {
          margin: 1.5rem 0 !important;
          page-break-inside: avoid;
          break-inside: avoid;
        }
        
        .education-page figure {
          margin: 0 !important;
          padding: 0 !important;
          background: #f8fafc !important;
          border: 1px solid #e2e8f0 !important;
          border-radius: 0.75rem !important;
          overflow: hidden !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
        }
        
        .education-page figure img {
          display: block !important;
          width: 100% !important;
          height: auto !important;
          padding: 1rem !important;
          background: white !important;
          object-fit: contain !important;
        }
        
        .education-page figure figcaption {
          padding: 0.5rem 1rem !important;
          background: white !important;
          border-top: 1px solid #e2e8f0 !important;
          font-size: 0.625rem !important;
          font-weight: 500 !important;
          color: #64748b !important;
          text-align: center !important;
          line-height: 1.5 !important;
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 0.75rem !important;
        }
        
        .education-page figure figcaption span:first-child {
          font-weight: 700 !important;
          color: #0f172a !important;
          background: #f1f5f9 !important;
          padding: 0.125rem 0.5rem !important;
          border-radius: 0.25rem !important;
        }
        
        /* Production-quality list spacing */
        .education-page ul, .education-page ol {
          margin: 1.25rem 0 1.25rem 1.5rem;
          padding-left: 1.5rem;
        }
        
        .education-page li {
          margin: 0.75rem 0;
          line-height: 1.75;
          font-size: 11pt;
        }
        
        .education-page ul li {
          list-style-type: disc;
        }
        
        .education-page ol li {
          list-style-type: decimal;
        }
        
        /* Production-quality blockquote styling */
        .education-page blockquote {
          margin: 2rem 0;
          padding: 1.25rem 1.75rem;
          border-left: 4px solid #3b82f6;
          background: #f8fafc;
          border-radius: 0 0.375rem 0.375rem 0;
          page-break-inside: avoid;
          break-inside: avoid;
          font-style: italic;
          color: #4b5563;
          font-size: 10.5pt;
          line-height: 1.7;
        }
        
        /* Improve code block visibility */
        .education-page pre, .education-page code {
          page-break-inside: avoid;
          break-inside: avoid;
          font-family: "Courier New", monospace !important;
        }
        
        /* World-class Activities section - exact match to rendered */
        .education-page [data-section="activities"] {
          margin-top: 2rem !important;
          padding-top: 1.5rem !important;
          border-top: 2px solid #e2e8f0 !important;
          overflow: visible !important;
          max-height: none !important;
          height: auto !important;
          page-break-before: auto;
        }
        
        .education-page [data-section="activities"] > div:first-child {
          display: flex !important;
          align-items: center !important;
          justify-content: center !important;
          gap: 1rem !important;
          margin-bottom: 1.5rem !important;
        }
        
        .education-page [data-section="activities"] > div:first-child > div:first-child,
        .education-page [data-section="activities"] > div:first-child > div:last-child {
          height: 1px !important;
          background: #e2e8f0 !important;
          width: 4rem !important;
        }
        
        .education-page [data-section="activities"] h3 {
          font-size: 0.875rem !important;
          font-weight: 700 !important;
          letter-spacing: 0.15em !important;
          text-transform: uppercase !important;
          color: #94a3b8 !important;
          margin: 0 !important;
        }
        
        /* Activities container - exact match */
        .education-page [data-section="activities"] > div[role="list"] {
          display: grid !important;
          grid-template-columns: 1fr !important;
          gap: 0.75rem !important;
        }
        
        /* World-class activity items - exact match to rounded-2xl */
        .education-page [data-section="activities"] [role="listitem"] {
          display: block !important;
          visibility: visible !important;
          overflow: visible !important;
          page-break-inside: avoid;
          break-inside: avoid;
          margin-bottom: 0.75rem !important;
          padding: 1rem !important;
          border: 1px solid #cbd5e1 !important;
          border-radius: 1rem !important;
          background: white !important;
          box-shadow: 0 1px 2px rgba(0,0,0,0.05) !important;
        }
        
        .education-page [data-section="activities"] [role="listitem"]:last-child {
          margin-bottom: 0;
        }
        
        /* Fix activity header */
        .education-page [data-section="activities"] [role="listitem"] > div:first-child {
          display: flex !important;
          justify-content: space-between !important;
          align-items: flex-start !important;
          margin-bottom: 1rem !important;
        }
        
        /* Activity header - exact match */
        .education-page [data-section="activities"] [role="listitem"] > div:first-child {
          display: flex !important;
          justify-content: space-between !important;
          align-items: flex-start !important;
          margin-bottom: 1rem !important;
        }
        
        .education-page [data-section="activities"] [role="listitem"] > div:first-child > div {
          display: flex !important;
          align-items: center !important;
          gap: 0.75rem !important;
        }
        
        /* Activity number badge - exact match to bg-slate-900 */
        .education-page [data-section="activities"] [role="listitem"] > div:first-child > div > span:first-child {
          display: inline-flex !important;
          align-items: center !important;
          justify-content: center !important;
          width: 1.5rem !important;
          height: 1.5rem !important;
          border-radius: 50% !important;
          background: #0f172a !important;
          color: white !important;
          font-size: 0.75rem !important;
          font-weight: 700 !important;
        }
        
        /* Activity type label - exact match */
        .education-page [data-section="activities"] [role="listitem"] > div:first-child > div > span:nth-child(2) {
          font-size: 0.75rem !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.05em !important;
          color: #64748b !important;
        }
        
        /* Activity instruction text - exact match */
        .education-page [data-section="activities"] [role="listitem"] p {
          display: block !important;
          margin: 1rem 0 !important;
          padding-left: 2.25rem !important;
          line-height: 1.625 !important;
          color: #1e293b !important;
          font-weight: 500 !important;
          font-size: 0.875rem !important;
          text-align: left !important;
        }
        
        /* Reveal answer section - exact match */
        .education-page [data-section="activities"] [role="listitem"] > div:last-child {
          margin-top: 1rem !important;
          padding-top: 1rem !important;
          border-top: 1px solid #f1f5f9 !important;
          margin-left: 2.25rem !important;
          margin-right: 0 !important;
        }
        
        .education-page [data-section="activities"] [role="listitem"] > div:last-child > div {
          display: flex !important;
          flex-direction: row !important;
          align-items: center !important;
          gap: 0.5rem !important;
          font-size: 0.6875rem !important;
          line-height: 1.5 !important;
          flex-wrap: wrap !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          color: #94a3b8 !important;
        }
        
        /* Make reveal answer always visible in print */
        .education-page [data-section="activities"] [role="listitem"] .opacity-0 {
          opacity: 1 !important;
        }
        
        /* Reveal answer text - exact match */
        .education-page [data-section="activities"] [role="listitem"] > div:last-child > div > span:last-child {
          display: inline !important;
          margin-left: 0.5rem !important;
          color: #059669 !important;
          font-weight: 400 !important;
          text-transform: none !important;
          opacity: 1 !important;
        }
        
        /* World-class footer - exact match to rendered */
        .education-page footer {
          margin-top: auto !important;
          padding: 1rem 3.5rem !important;
          border-top: 1px solid #e2e8f0 !important;
          background: rgba(248, 250, 252, 0.5) !important;
          font-size: 0.75rem !important;
          font-weight: 700 !important;
          text-transform: uppercase !important;
          letter-spacing: 0.1em !important;
          color: #94a3b8 !important;
          display: flex !important;
          justify-content: space-between !important;
          align-items: center !important;
          height: 4rem !important;
          flex-shrink: 0 !important;
          position: relative;
          z-index: 1;
        }
        
        /* Hide any URLs or localhost references that might appear in footer */
        .education-page footer a,
        .education-page footer[href],
        .education-page footer a[href*="localhost"],
        .education-page footer a[href*="http"] {
          display: none !important;
          visibility: hidden !important;
        }
        
        /* Ensure footer only shows intended content */
        .education-page footer > * {
          display: block;
        }
        
        .education-page footer span {
          display: inline;
        }
        
        /* Hide any automatically added content */
        .education-page footer::before,
        .education-page footer::after {
          content: none !important;
          display: none !important;
        }
        
        /* Professional spacing rhythm */
        .education-page [data-section] + [data-section] {
          margin-top: 2rem;
        }
        
        .education-page [data-section="content-blocks"] {
          margin-top: 1.5rem;
        }
        
        /* Allow breaking between content blocks if needed */
        .education-page [data-section="content-blocks"] > * {
          page-break-inside: avoid;
          break-inside: avoid;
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
   * Waits for content to be ready (images loaded, content blocks rendered, etc.)
   */
  private async waitForContentReady(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.printContainer) {
        resolve();
        return;
      }

      // Wait for content blocks to be rendered
      const checkContentBlocks = () => {
        const contentBlocks = this.printContainer!.querySelectorAll('[data-block-type]');
        return contentBlocks.length > 0;
      };

      // Wait for images to load
      const images = this.printContainer.querySelectorAll('img');
      let imagesLoaded = images.length === 0; // If no images, consider them "loaded"

      if (images.length > 0) {
        let loadedCount = 0;
        const totalImages = images.length;

        const checkImageComplete = () => {
          loadedCount++;
          if (loadedCount >= totalImages) {
            imagesLoaded = true;
            if (checkContentBlocks()) {
              setTimeout(resolve, 200);
            }
          }
        };

        images.forEach((img) => {
          if (img.complete) {
            checkImageComplete();
          } else {
            img.addEventListener('load', checkImageComplete);
            img.addEventListener('error', checkImageComplete);
          }
        });
      }

      // Check if content blocks are ready
      if (checkContentBlocks() && imagesLoaded) {
        setTimeout(resolve, 200);
        return;
      }

      // Poll for content blocks
      let attempts = 0;
      const maxAttempts = 20; // 2 seconds max
      const pollInterval = setInterval(() => {
        attempts++;
        if (checkContentBlocks() && imagesLoaded) {
          clearInterval(pollInterval);
          setTimeout(resolve, 200);
        } else if (attempts >= maxAttempts) {
          clearInterval(pollInterval);
          console.warn('[PDF Export] Timeout waiting for content blocks, proceeding anyway');
          setTimeout(resolve, 200);
        }
      }, 100);

      // Timeout fallback
      setTimeout(() => {
        clearInterval(pollInterval);
        resolve();
      }, 3000);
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

