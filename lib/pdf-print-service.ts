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
  onProgress?: (message: string, progress?: { current: number; total: number; percentage: number }) => void;
  renderSection?: (
    container: HTMLElement,
    module: EducationModule,
    section: EducationSection
  ) => Promise<any>; // Returns React root for cleanup
  maxRetries?: number; // Max retries for failed sections (default: 1)
  batchSize?: number; // Number of sections to render in parallel (default: 1, sequential)
  enableCancellation?: boolean; // Allow cancellation during export
  onSectionComplete?: (sectionTitle: string, success: boolean, error?: string) => void; // Callback for each section
  onValidationComplete?: (stats: { total: number; valid: number; invalid: number }) => void; // Validation stats
}

export interface PrintExportProgress {
  stage: 'preparing' | 'rendering' | 'validating' | 'printing' | 'complete' | 'cancelled';
  message: string;
  current?: number;
  total?: number;
  percentage?: number;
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
  private reactRoots: Array<{ root: any; container: HTMLElement }> = [];
  private isExporting: boolean = false;
  private renderTimeouts: Array<NodeJS.Timeout> = [];
  private isCleanedUp: boolean = false;
  private isCancelled: boolean = false;
  private abortController: AbortController | null = null;
  
  // Memory and performance management
  private readonly MAX_DOM_NODES = 50000; // Limit DOM nodes to prevent crashes
  private readonly MAX_MEMORY_MB = 200; // Warn if memory usage exceeds this
  private readonly CHUNK_DELAY_MS = 100; // Delay between rendering chunks
  private readonly RENDER_CHUNK_SIZE = 5; // Render 5 sections, then pause
  private readonly GC_HINT_INTERVAL = 10; // Suggest GC every N sections

  /**
   * Cancels the current export operation
   */
  cancel(): void {
    if (this.isExporting && !this.isCancelled) {
      this.isCancelled = true;
      if (this.abortController) {
        this.abortController.abort();
      }
      this.cleanup();
    }
  }

  /**
   * Exports content to PDF using browser print functionality
   */
  async exportToPDF(
    sections: Array<{ module: EducationModule; section: EducationSection }>,
    options: PrintExportOptions
  ): Promise<void> {
    // Prevent multiple simultaneous exports
    if (this.isExporting) {
      throw new Error('Export already in progress. Please wait for the current export to complete.');
    }

    // Validate inputs
    if (!sections || sections.length === 0) {
      throw new Error('No sections provided for export.');
    }

    if (!options || !options.title) {
      throw new Error('Export options must include a title.');
    }

    // Pre-flight checks
    this.validatePreFlightChecks(sections);

    // Reset state
    this.isExporting = true;
    this.isCleanedUp = false;
    this.isCancelled = false;
    this.reactRoots = [];
    this.renderTimeouts = [];
    this.abortController = new AbortController();

    const { 
      title, 
      onProgress, 
      renderSection,
      maxRetries = 1,
      batchSize = 1,
      enableCancellation = false,
      onSectionComplete,
      onValidationComplete
    } = options;

    const totalSections = sections.length;

    try {
      this.updateProgress(onProgress, {
        stage: 'preparing',
        message: `Preparing ${totalSections} section${totalSections > 1 ? 's' : ''} for printing...`,
      }, { current: 0, total: totalSections, percentage: 0 });

      // Check for cancellation
      if (this.isCancelled) {
        throw new Error('Export was cancelled');
      }

      // Create print container with all sections
      const sectionContainers = this.preparePrintContainer(sections, title);

      // Render React components into containers if render function provided
      if (renderSection) {
        await this.renderSectionsWithRetry(
          sections,
          sectionContainers,
          renderSection,
          onProgress,
          maxRetries,
          batchSize,
          onSectionComplete
        );
      }

      // Check for cancellation
      if (this.isCancelled) {
        throw new Error('Export was cancelled');
      }

      this.updateProgress(onProgress, {
        stage: 'validating',
        message: 'Waiting for content to be ready...',
      }, { current: totalSections, total: totalSections, percentage: 90 });

      // Wait for content to render (images, etc.)
      await this.waitForContentReady();

      // Allow browser to process and render
      await this.waitForNextFrame();

      // Additional wait to ensure React has fully rendered all content
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 300);
        this.renderTimeouts.push(timeout);
      });

      // Final memory check before print
      const finalMemoryCheck = this.checkMemoryUsage();
      if (finalMemoryCheck && finalMemoryCheck.percentage > 90) {
        console.warn(`[PDF Export] Very high memory usage before print: ${Math.round(finalMemoryCheck.percentage)}%`);
        this.suggestGarbageCollection();
        // Wait a bit more for GC to potentially run
        await new Promise(resolve => setTimeout(resolve, 500));
      }

      // Check for cancellation again
      if (this.isCancelled) {
        throw new Error('Export was cancelled');
      }

      // Verify print container still exists
      if (!this.printContainer || !this.printContainer.isConnected) {
        throw new Error('Print container was removed before export could complete.');
      }

      // Verify content is actually rendered
      const educationPages = this.printContainer?.querySelectorAll('.education-page');
      if (!educationPages || educationPages.length === 0) {
        // Check if any containers have render errors
        const errorContainers = this.printContainer?.querySelectorAll('[data-render-error="true"]');
        if (errorContainers && errorContainers.length > 0) {
          throw new Error(`Failed to render ${errorContainers.length} section(s). Please try again.`);
        }
        throw new Error('No pages found. Content failed to render.');
      }
      
      // Check each page has content blocks
      let hasValidContent = false;
      let pagesWithContent = 0;
      let pagesWithoutContent = 0;
      let totalContentBlocks = 0;
      const pageStats: Array<{ title: string; valid: boolean; blockCount: number }> = [];
      
      educationPages.forEach((page) => {
        const sectionTitle = page.getAttribute('data-section-title') || 'Unknown';
        const contentBlocks = page.querySelectorAll('[data-block-type]');
        const textContent = page.textContent?.trim() || '';
        const hasBlocks = contentBlocks.length > 0;
        const hasText = textContent.length > 50;
        const isValid = hasBlocks || hasText;
        
        pageStats.push({
          title: sectionTitle,
          valid: isValid,
          blockCount: contentBlocks.length
        });
        
        if (isValid) {
          hasValidContent = true;
          pagesWithContent++;
          totalContentBlocks += contentBlocks.length;
        } else {
          pagesWithoutContent++;
        }
      });
      
      // Report validation stats
      if (onValidationComplete) {
        onValidationComplete({
          total: educationPages.length,
          valid: pagesWithContent,
          invalid: pagesWithoutContent
        });
      }
      
      if (!hasValidContent) {
        throw new Error('No content found in any pages. Please ensure sections have content before exporting.');
      }

      // Warn if some pages are missing content
      if (pagesWithoutContent > 0) {
        console.warn(`[PDF Export] ${pagesWithoutContent} page(s) may be missing content:`, 
          pageStats.filter(s => !s.valid).map(s => s.title).join(', '));
      }

      console.log(`[PDF Export] Successfully rendered ${pagesWithContent}/${educationPages.length} pages with ${totalContentBlocks} content blocks`);
      
      // Log page-by-page stats
      pageStats.forEach(stat => {
        if (!stat.valid) {
          console.warn(`[PDF Export] Page "${stat.title}": ${stat.blockCount} blocks, may be empty`);
        }
      });

      this.updateProgress(onProgress, {
        stage: 'validating',
        message: 'Validating rendered content...',
      }, { current: totalSections, total: totalSections, percentage: 95 });

      // Check for cancellation
      if (this.isCancelled) {
        throw new Error('Export was cancelled');
      }

      this.updateProgress(onProgress, {
        stage: 'printing',
        message: 'Opening print dialog...\n\nTip: In print settings, disable "Headers and footers" to remove URLs.',
      }, { current: totalSections, total: totalSections, percentage: 98 });

      // Small delay before print to ensure everything is ready
      await new Promise(resolve => {
        const timeout = setTimeout(resolve, 200);
        this.renderTimeouts.push(timeout);
      });

      // Verify container still exists before printing
      if (!this.printContainer || !this.printContainer.isConnected) {
        throw new Error('Print container was removed before print dialog could open.');
      }

      // Trigger browser print with error handling
      try {
        window.print();
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : 'Unknown error';
        throw new Error(`Failed to open print dialog: ${errorMessage}`);
      }

      if (this.isCancelled) {
        this.updateProgress(onProgress, {
          stage: 'cancelled',
          message: 'Export was cancelled.',
        }, { current: 0, total: totalSections, percentage: 0 });
        throw new Error('Export was cancelled');
      }

      this.updateProgress(onProgress, {
        stage: 'complete',
        message: 'Print dialog opened.\n\nTo remove "localhost:3000" from footer:\n1. In print dialog, click "More settings"\n2. Uncheck "Headers and footers"\n3. Then select "Save as PDF"',
      }, { current: totalSections, total: totalSections, percentage: 100 });

      // Clean up after a delay to allow print dialog to open
      // Use longer delay to ensure print dialog has time to initialize
      setTimeout(() => {
        this.cleanup();
      }, 2000);
    } catch (error) {
      // Ensure cleanup happens even on error
      this.cleanup();
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      
      // Handle cancellation separately
      if (this.isCancelled || errorMessage.includes('cancelled')) {
        this.updateProgress(onProgress, {
          stage: 'cancelled',
          message: 'Export was cancelled.',
        }, { current: 0, total: totalSections, percentage: 0 });
        throw new Error('Export was cancelled');
      }
      
      throw new Error(`PDF export failed: ${errorMessage}`);
    } finally {
      // Always reset exporting flag and cleanup
      this.isExporting = false;
      this.isCancelled = false;
      this.abortController = null;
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
    // Clean up any existing print container first
    const existingContainer = document.getElementById('print-pdf-container');
    if (existingContainer) {
      console.warn('[PDF Export] Removing existing print container');
      try {
        existingContainer.remove();
      } catch (error) {
        console.warn('[PDF Export] Error removing existing container:', error);
      }
    }

    // Store original body styles
    this.originalBodyStyles = document.body.getAttribute('style') || '';

    // Create print container
    this.printContainer = document.createElement('div');
    this.printContainer.id = 'print-pdf-container';
    this.printContainer.className = 'print-pdf-container';
    // Ensure container can render content even when off-screen
    this.printContainer.style.width = '210mm';
    this.printContainer.style.minHeight = '100vh';
    
    // Add data attribute for tracking
    this.printContainer.setAttribute('data-export-timestamp', Date.now().toString());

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
   * Includes timeout protection
   */
  private async waitForContentReady(): Promise<void> {
    return new Promise((resolve, reject) => {
      if (!this.printContainer || !this.printContainer.isConnected) {
        reject(new Error('Print container not available'));
        return;
      }

      // Overall timeout (10 seconds)
      const overallTimeout = setTimeout(() => {
        clearInterval(pollInterval);
        console.warn('[PDF Export] Timeout waiting for content, proceeding with available content');
        resolve();
      }, 10000);
      
      this.renderTimeouts.push(overallTimeout);

      // Wait for content blocks to be rendered
      const checkContentBlocks = () => {
        const contentBlocks = this.printContainer!.querySelectorAll('[data-block-type]');
        return contentBlocks.length > 0;
      };

      // Wait for images to load (with memory management)
      const images = Array.from(this.printContainer.querySelectorAll('img')) as HTMLImageElement[];
      let imagesLoaded = images.length === 0; // If no images, consider them "loaded"

      if (images.length > 0) {
        // Limit concurrent image loading to prevent memory spikes
        const MAX_CONCURRENT_IMAGES = 10;
        let loadedCount = 0;
        const totalImages = images.length;
        let activeLoads = 0;

        const checkImageComplete = () => {
          loadedCount++;
          activeLoads--;
          if (loadedCount >= totalImages) {
            imagesLoaded = true;
            if (checkContentBlocks()) {
              setTimeout(resolve, 200);
            }
          } else if (activeLoads < MAX_CONCURRENT_IMAGES) {
            // Load next batch of images
            loadNextBatch();
          }
        };

        const loadNextBatch = () => {
          const remainingImages = images.filter((img, idx) => {
            // Only process images that haven't been handled yet
            return !img.hasAttribute('data-load-attempted');
          });

          for (let i = 0; i < Math.min(MAX_CONCURRENT_IMAGES - activeLoads, remainingImages.length); i++) {
            const img = remainingImages[i];
            if (!img) continue;

            img.setAttribute('data-load-attempted', 'true');
            activeLoads++;

            if (img.complete && img.naturalWidth > 0) {
              // Image already loaded
              checkImageComplete();
            } else {
              // Set loading="lazy" to help browser manage memory
              if (!img.loading) {
                img.loading = 'lazy';
              }

              // Use named function expressions to avoid TDZ issues
              // Both functions are declared before being used
              const cleanup = () => {
                checkImageComplete();
              };

              const onLoad = () => {
                img.removeEventListener('load', onLoad);
                img.removeEventListener('error', onError);
                cleanup();
              };

              const onError = () => {
                img.removeEventListener('load', onLoad);
                img.removeEventListener('error', onError);
                cleanup();
              };

              img.addEventListener('load', onLoad, { once: true });
              img.addEventListener('error', onError, { once: true });

              // Force load if src is set but not loading
              if (img.src && !img.complete) {
                // Image will load via event listeners
              }
            }
          }
        };

        // Start loading first batch
        loadNextBatch();
      }

      // Check if content blocks are ready
      if (checkContentBlocks() && imagesLoaded) {
        setTimeout(resolve, 200);
        return;
      }

      // Poll for content blocks (with memory checks)
      let attempts = 0;
      const maxAttempts = 50; // 5 seconds max
      const pollInterval = setInterval(() => {
        attempts++;
        
        // Check if container still exists
        if (!this.printContainer || !this.printContainer.isConnected) {
          clearInterval(pollInterval);
          clearTimeout(overallTimeout);
          reject(new Error('Print container was removed during content wait'));
          return;
        }

        // Check memory every 10 attempts
        if (attempts % 10 === 0) {
          const memoryInfo = this.checkMemoryUsage();
          if (memoryInfo && memoryInfo.percentage > 85) {
            clearInterval(pollInterval);
            clearTimeout(overallTimeout);
            reject(new Error(`Memory usage too high (${Math.round(memoryInfo.percentage)}%) during content wait`));
            return;
          }
        }
        
        if (checkContentBlocks() && imagesLoaded) {
          clearInterval(pollInterval);
          clearTimeout(overallTimeout);
          setTimeout(resolve, 200);
        } else if (attempts >= maxAttempts) {
          clearInterval(pollInterval);
          clearTimeout(overallTimeout);
          console.warn('[PDF Export] Timeout waiting for content blocks, proceeding anyway');
          setTimeout(resolve, 200);
        }
      }, 100);
    });
  }

  /**
   * Cleans up temporary elements and styles
   * Safe to call multiple times
   */
  private cleanup(): void {
    // Prevent double cleanup
    if (this.isCleanedUp) {
      return;
    }

    try {
      // Clear all pending timeouts first
      this.renderTimeouts.forEach(timeout => {
        try {
          clearTimeout(timeout);
        } catch (error) {
          console.warn('Error clearing timeout:', error);
        }
      });
      this.renderTimeouts = [];

      // Cancel abort controller
      if (this.abortController) {
        try {
          this.abortController.abort();
        } catch (error) {
          console.warn('Error aborting controller:', error);
        }
        this.abortController = null;
      }

      // Unmount all React roots first to prevent crashes
      // Do this in reverse order to handle dependencies
      for (let i = this.reactRoots.length - 1; i >= 0; i--) {
        const { root, container } = this.reactRoots[i];
        try {
          // Verify container still exists before unmounting
          if (container && container.isConnected) {
            if (root && typeof root === 'object' && typeof root.unmount === 'function') {
              root.unmount();
            }
          }
        } catch (error) {
          console.warn(`[PDF Export] Error unmounting React root ${i}:`, error);
        }
      }
      this.reactRoots = [];

      // Then run other cleanup functions
      // Run in reverse order in case there are dependencies
      for (let i = this.cleanupFunctions.length - 1; i >= 0; i--) {
        try {
          this.cleanupFunctions[i]();
        } catch (error) {
          console.warn(`[PDF Export] Error during cleanup function ${i}:`, error);
        }
      }
      this.cleanupFunctions = [];

      // Clear print container reference
      this.printContainer = null;
      this.isCleanedUp = true;
    } catch (error) {
      console.error('[PDF Export] Critical error during cleanup:', error);
      // Force reset state even if cleanup fails
      this.reactRoots = [];
      this.cleanupFunctions = [];
      this.printContainer = null;
      this.renderTimeouts = [];
      this.isCleanedUp = true;
    }
  }

  /**
   * Checks current memory usage (if available)
   */
  private checkMemoryUsage(): { usedMB: number; limitMB: number; percentage: number } | null {
    // @ts-ignore - performance.memory is not in all browsers
    if (typeof performance !== 'undefined' && performance.memory) {
      const memory = (performance as any).memory;
      const usedMB = memory.usedJSHeapSize / 1024 / 1024;
      const limitMB = memory.jsHeapSizeLimit / 1024 / 1024;
      const percentage = (usedMB / limitMB) * 100;
      return { usedMB, limitMB, percentage };
    }
    return null;
  }

  /**
   * Counts DOM nodes in the print container
   */
  private countDOMNodes(): number {
    if (!this.printContainer) return 0;
    return this.printContainer.querySelectorAll('*').length;
  }

  /**
   * Forces a garbage collection hint (browser may or may not honor it)
   */
  private suggestGarbageCollection(): void {
    // Request garbage collection if available (Chrome DevTools)
    // @ts-ignore - window.gc is only available in Chrome with --js-flags=--expose-gc
    if (typeof window !== 'undefined' && (window as any).gc) {
      try {
        (window as any).gc();
      } catch (e) {
        // Ignore - GC not available
      }
    }
  }

  /**
   * Waits for next animation frame to prevent blocking
   */
  private async waitForNextFrame(): Promise<void> {
    return new Promise<void>(resolve => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          resolve(); // Double RAF for better timing
        });
      });
    });
  }

  /**
   * Validates pre-flight checks before starting export
   */
  private validatePreFlightChecks(
    sections: Array<{ module: EducationModule; section: EducationSection }>
  ): void {
    const startTime = performance.now();

    // Check for very large documents
    if (sections.length > 100) {
      console.warn(`[PDF Export] Large document detected: ${sections.length} sections. Export may take longer.`);
      // Suggest splitting for very large documents
      if (sections.length > 200) {
        throw new Error(`Document is too large (${sections.length} sections). Please split into smaller documents (recommended: < 100 sections per export) to prevent browser crashes.`);
      }
    }

    // Check total content blocks
    const totalBlocks = sections.reduce((sum, { section }) => {
      return sum + (section.content_blocks?.length || 0);
    }, 0);

    if (totalBlocks > 500) {
      console.warn(`[PDF Export] Large number of content blocks: ${totalBlocks}. Export may take longer.`);
    }

    // Estimate memory usage (rough calculation)
    const estimatedMemoryMB = (totalBlocks * 0.5) + (sections.length * 0.1);
    if (estimatedMemoryMB > 50) {
      console.warn(`[PDF Export] Estimated memory usage: ~${Math.round(estimatedMemoryMB)}MB. Ensure sufficient memory.`);
    }

    // Check current memory usage
    const memoryInfo = this.checkMemoryUsage();
    if (memoryInfo) {
      if (memoryInfo.percentage > 80) {
        throw new Error(`Memory usage is too high (${Math.round(memoryInfo.percentage)}%). Please close other tabs and try again.`);
      }
      if (memoryInfo.percentage > 60) {
        console.warn(`[PDF Export] High memory usage detected: ${Math.round(memoryInfo.percentage)}% (${Math.round(memoryInfo.usedMB)}MB/${Math.round(memoryInfo.limitMB)}MB)`);
      }
    }

    // Validate sections have required data
    sections.forEach(({ module, section }, index) => {
      if (!section) {
        throw new Error(`Section at index ${index} is null or undefined`);
      }
      if (!module) {
        throw new Error(`Module for section "${section.title}" is null or undefined`);
      }
      if (!section.title) {
        throw new Error(`Section at index ${index} is missing a title`);
      }
    });

    const validationTime = performance.now() - startTime;
    if (validationTime > 100) {
      console.warn(`[PDF Export] Pre-flight validation took ${Math.round(validationTime)}ms`);
    }
  }

  /**
   * Renders sections with retry logic and batch processing
   */
  private async renderSectionsWithRetry(
    sections: Array<{ module: EducationModule; section: EducationSection }>,
    sectionContainers: HTMLElement[],
    renderSection: NonNullable<PrintExportOptions['renderSection']>,
    onProgress: PrintExportOptions['onProgress'],
    maxRetries: number,
    batchSize: number,
    onSectionComplete?: PrintExportOptions['onSectionComplete']
  ): Promise<void> {
    const startTime = performance.now();
    const totalSections = sections.length;
    let successfulRenders = 0;
    let failedSections: Array<{ index: number; section: EducationSection; error: string }> = [];
    const renderTimes: number[] = [];

    this.updateProgress(onProgress, {
      stage: 'rendering',
      message: `Rendering ${totalSections} section${totalSections > 1 ? 's' : ''}...`,
    }, { current: 0, total: totalSections, percentage: 5 });

    // Process sections in chunks to prevent browser crashes
    let renderedCount = 0;
    for (let batchStart = 0; batchStart < sections.length; batchStart += batchSize) {
      // Check for cancellation
      if (this.isCancelled) {
        throw new Error('Export was cancelled');
      }

      // Check memory and DOM size periodically
      if (renderedCount > 0 && renderedCount % this.GC_HINT_INTERVAL === 0) {
        await this.waitForNextFrame(); // Allow browser to breathe
        
        // Check DOM node count
        const nodeCount = this.countDOMNodes();
        if (nodeCount > this.MAX_DOM_NODES) {
          console.warn(`[PDF Export] High DOM node count: ${nodeCount}. Consider reducing document size.`);
        }

        // Check memory usage
        const memoryInfo = this.checkMemoryUsage();
        if (memoryInfo) {
          if (memoryInfo.percentage > 85) {
            throw new Error(`Memory usage too high (${Math.round(memoryInfo.percentage)}%). Export stopped to prevent browser crash.`);
          }
          if (memoryInfo.percentage > 70) {
            console.warn(`[PDF Export] High memory usage: ${Math.round(memoryInfo.percentage)}%`);
            this.suggestGarbageCollection();
          }
        }

        // Suggest GC every N sections
        if (renderedCount % (this.GC_HINT_INTERVAL * 2) === 0) {
          this.suggestGarbageCollection();
        }
      }

      // Render in smaller chunks with delays to prevent browser lockup
      const batchEnd = Math.min(batchStart + batchSize, sections.length);
      const batch = sections.slice(batchStart, batchEnd);
      const batchContainers = sectionContainers.slice(batchStart, batchEnd);

      // Process batch in smaller chunks
      for (let chunkStart = 0; chunkStart < batch.length; chunkStart += this.RENDER_CHUNK_SIZE) {
        const chunkEnd = Math.min(chunkStart + this.RENDER_CHUNK_SIZE, batch.length);
        const chunk = batch.slice(chunkStart, chunkEnd);
        const chunkContainers = batchContainers.slice(chunkStart, chunkEnd);

        // Render chunk (sequentially for stability)
        const chunkPromises = chunk.map(async ({ module, section }, chunkIndex) => {
          const globalIndex = batchStart + chunkStart + chunkIndex;
          const container = chunkContainers[chunkIndex];
          const sectionStartTime = performance.now();

          if (!container) {
            console.warn(`[PDF Export] Container missing for section "${section.title}"`);
            return null;
          }

          // Validate container is still in DOM
          if (!container.isConnected) {
            console.warn(`[PDF Export] Container for section "${section.title}" is not connected to DOM`);
            return null;
          }

          // Retry logic
          let lastError: Error | null = null;
          for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
              // Check for cancellation
              if (this.isCancelled) {
                throw new Error('Export was cancelled');
              }

            // Add timeout protection for rendering (30 seconds per section)
            const renderPromise = renderSection(container, module, section);
            const timeoutPromise = new Promise<never>((_, reject) => {
              const timeout = setTimeout(() => {
                reject(new Error(`Rendering timeout for section "${section.title}"`));
              }, 30000);
              this.renderTimeouts.push(timeout);
            });

            // Store React root if returned by renderSection
            const root = await Promise.race([renderPromise, timeoutPromise]) as any;

            if (root && typeof root === 'object') {
              // Validate root has unmount method
              if (typeof root.unmount === 'function') {
                this.reactRoots.push({ root, container });
              } else {
                console.warn(`[PDF Export] React root for section "${section.title}" does not have unmount method`);
              }
            }

            // Force a reflow to ensure React has rendered
            void container.offsetHeight;

            // Wait for next frame to allow browser to process
            await this.waitForNextFrame();
            
            // Additional small delay for React to fully render
            await new Promise(resolve => {
              const timeout = setTimeout(resolve, 100);
              this.renderTimeouts.push(timeout);
            });

            // Success - update progress
            successfulRenders++;
            const renderTime = performance.now() - sectionStartTime;
            renderTimes.push(renderTime);
            const percentage = Math.floor((successfulRenders / totalSections) * 90) + 5; // 5-95%
            this.updateProgress(onProgress, {
              stage: 'rendering',
              message: `Rendered ${successfulRenders}/${totalSections} sections...`,
            }, { current: successfulRenders, total: totalSections, percentage });

            // Notify section completion
            if (onSectionComplete) {
              onSectionComplete(section.title, true);
            }

            // Log slow renders
            if (renderTime > 5000) {
              console.warn(`[PDF Export] Section "${section.title}" took ${Math.round(renderTime)}ms to render`);
            }

            return root;
          } catch (error) {
            lastError = error instanceof Error ? error : new Error('Unknown error');
            
            if (attempt < maxRetries) {
              console.warn(`[PDF Export] Retry ${attempt + 1}/${maxRetries} for section "${section.title}"`);
              // Wait before retry (exponential backoff)
              await new Promise(resolve => setTimeout(resolve, 500 * (attempt + 1)));
            } else {
              // Final attempt failed
              const errorMessage = lastError.message;
              console.error(`[PDF Export] Error rendering section "${section.title}" after ${maxRetries + 1} attempts:`, errorMessage);
              
              // Mark container as failed
              container.setAttribute('data-render-error', 'true');
              container.setAttribute('data-error-message', errorMessage);
              
              failedSections.push({
                index: globalIndex,
                section,
                error: errorMessage
              });

              // Notify section failure
              if (onSectionComplete) {
                onSectionComplete(section.title, false, errorMessage);
              }
            }
          }
        }

        return null;
      });

        // Wait for chunk to complete
        await Promise.all(chunkPromises);
        renderedCount += chunk.length;

        // Delay between chunks to prevent browser lockup
        if (chunkEnd < batch.length || batchEnd < sections.length) {
          await this.waitForNextFrame();
          await new Promise(resolve => {
            const timeout = setTimeout(resolve, this.CHUNK_DELAY_MS);
            this.renderTimeouts.push(timeout);
          });
        }
      }

      // Longer delay between batches
      if (batchEnd < sections.length) {
        await this.waitForNextFrame();
        await new Promise(resolve => {
          const timeout = setTimeout(resolve, this.CHUNK_DELAY_MS * 2);
          this.renderTimeouts.push(timeout);
        });
      }
    }

    // Clear all render timeouts
    this.renderTimeouts.forEach(timeout => clearTimeout(timeout));
    this.renderTimeouts = [];

    // Report results
    const totalRenderTime = performance.now() - startTime;
    const avgRenderTime = renderTimes.length > 0 
      ? renderTimes.reduce((a, b) => a + b, 0) / renderTimes.length 
      : 0;

    if (failedSections.length > 0) {
      console.warn(`[PDF Export] ${failedSections.length} section(s) failed to render:`, 
        failedSections.map(f => f.section.title).join(', '));
      
      // If all sections failed, throw error
      if (failedSections.length === totalSections) {
        throw new Error(`All ${totalSections} sections failed to render. Please try again.`);
      }
      
      // If more than half failed, warn but continue
      if (failedSections.length > totalSections / 2) {
        console.warn(`[PDF Export] Warning: More than half of sections failed to render. Export may be incomplete.`);
      }
    }

    console.log(`[PDF Export] Successfully rendered ${successfulRenders}/${totalSections} sections in ${Math.round(totalRenderTime)}ms (avg: ${Math.round(avgRenderTime)}ms/section)`);
  }

  /**
   * Updates progress callback if provided
   */
  private updateProgress(
    onProgress: PrintExportOptions['onProgress'],
    progress: PrintExportProgress,
    numericProgress?: { current: number; total: number; percentage: number }
  ): void {
    if (onProgress) {
      try {
        if (numericProgress) {
          onProgress(progress.message, numericProgress);
        } else {
          onProgress(progress.message);
        }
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
 * Returns the service instance for potential cancellation
 */
export async function exportToPDFViaPrint(
  sections: Array<{ module: EducationModule; section: EducationSection }>,
  options: PrintExportOptions
): Promise<PrintPDFService> {
  const service = new PrintPDFService();
  await service.exportToPDF(sections, options);
  return service;
}

