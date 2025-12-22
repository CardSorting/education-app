# PDF Export Strategy - Complete Implementation Guide

This document provides a 1:1 explanation of the PDF export strategy used in Academic Producer. It uses the browser's native Print API to generate high-quality PDFs without external dependencies.

---

## Core Strategy Overview

### Why Browser Print API?

**Problem with Traditional Approaches:**
- `html2canvas` + `jsPDF`: Canvas conversion is unreliable, memory-intensive, degrades quality
- Server-side rendering: Requires backend infrastructure, complex deployment
- Canvas-based solutions: Don't support all CSS features, poor text rendering

**Our Solution: Browser Print API**
- ✅ Uses native browser rendering (no conversion needed)
- ✅ Supports all modern CSS features perfectly
- ✅ High-quality output (native browser quality)
- ✅ No external dependencies
- ✅ Memory efficient (no large canvas objects)
- ✅ Works in all modern browsers
- ✅ Familiar user workflow (standard print dialog)

### How It Works

1. **Prepare**: Collect all sections, create print-optimized container
2. **Render**: Use React to render each section into the container
3. **Validate**: Ensure all content is rendered correctly
4. **Print**: Trigger `window.print()` to open browser print dialog
5. **User Action**: User selects "Save as PDF" in print dialog
6. **Cleanup**: Remove temporary DOM elements after print dialog opens

---

## Step 1: Page Size Calculations

### A4 Page Dimensions

```typescript
// Constants (from print-utils.ts)
const PAGE_WIDTH_MM = 210;      // A4 width in millimeters
const PAGE_HEIGHT_MM = 297;     // A4 height in millimeters
const MARGIN_MM = 10;           // Margin on each side

// Printable area (page minus margins)
const PRINTABLE_AREA = {
  WIDTH_MM: PAGE_WIDTH_MM - (MARGIN_MM * 2),   // 190mm
  HEIGHT_MM: PAGE_HEIGHT_MM - (MARGIN_MM * 2), // 277mm
};

// Conversion factor at 96 DPI (standard browser DPI)
const MM_TO_PX = 3.779527559;

// Calculate pixel dimensions
const PRINTABLE_WIDTH_PX = Math.floor(PRINTABLE_AREA.WIDTH_MM * MM_TO_PX);  // ~718px
const PRINTABLE_HEIGHT_PX = Math.floor(PRINTABLE_AREA.HEIGHT_MM * MM_TO_PX); // ~1047px
```

### Content Area Calculations

```typescript
// Fixed element heights (in pixels at 96 DPI)
const HEADER_HEIGHT = 180;      // Header section
const FOOTER_HEIGHT = 64;       // Footer section
const IMAGE_AREA_HEIGHT = 320;  // Image/diagram area
const CONTENT_PADDING = 80;     // Top and bottom padding

// Available height for content blocks
const MAX_CONTENT_HEIGHT = PRINTABLE_HEIGHT_PX 
  - HEADER_HEIGHT 
  - FOOTER_HEIGHT 
  - IMAGE_AREA_HEIGHT 
  - CONTENT_PADDING;
// Result: ~403px available for text content
```

### Content Size Constraints

These constraints are calculated to ensure content fits on one page and are passed to the AI during generation:

```typescript
// Typography settings
const fontSize = 17;           // px
const lineHeight = 32;         // px
const contentWidth = PRINTABLE_WIDTH_PX - 128; // Account for padding (56px * 2)

// Calculate character limits
const maxLines = Math.floor(MAX_CONTENT_HEIGHT / lineHeight);
const avgCharsPerLine = 85;
const maxCharacters = maxLines * avgCharsPerLine * 0.9; // 90% safety margin

// Result: ~9,000 characters max per section (~1,500 words)
```

**Implementation Location:** `lib/print-utils.ts`

---

## Step 2: Print Container Preparation

### Create Print Container

```typescript
// Create main container element
const printContainer = document.createElement('div');
printContainer.id = 'print-pdf-container';
printContainer.className = 'print-pdf-container';

// Set dimensions to match A4 page
printContainer.style.width = '210mm';
printContainer.style.minHeight = '100vh';

// Add timestamp for tracking
printContainer.setAttribute('data-export-timestamp', Date.now().toString());
```

### Screen vs Print Positioning

**Screen View (Hidden but Rendered):**
```css
@media screen {
  #print-pdf-container {
    position: fixed;
    transform: translateX(-9999px);  /* Move off-screen */
    top: 0;
    width: 210mm;
    min-height: 100vh;
    z-index: -9999;
    opacity: 1;
    visibility: visible;              /* Still render content */
    pointer-events: none;
    will-change: transform;
  }
  
  /* Ensure all content is rendered even when off-screen */
  #print-pdf-container * {
    visibility: visible !important;
    opacity: 1 !important;
  }
}
```

**Print View:**
```css
@media print {
  #print-pdf-container {
    position: relative !important;
    transform: none !important;
    /* Container becomes visible in print preview */
  }
}
```

### Hide Other Page Content

```typescript
// Hide all body children except print container
Array.from(document.body.children).forEach((child) => {
  if (child.id !== 'print-pdf-container') {
    (child as HTMLElement).style.display = 'none';
  }
});

// Set body styles for print
document.body.style.margin = '0';
document.body.style.padding = '0';
document.body.style.background = 'white';
```

---

## Step 3: Section Container Creation

### Create Section Elements

For each section that needs to be exported:

```typescript
const createSectionElement = (
  module: EducationModule,
  section: EducationSection,
  index: number
): HTMLElement => {
  const sectionContainer = document.createElement('div');
  sectionContainer.className = 'print-page education-page';
  
  // Add data attributes for tracking
  sectionContainer.setAttribute('data-module-title', module.title);
  sectionContainer.setAttribute('data-section-title', section.title);
  sectionContainer.setAttribute('data-section-index', index.toString());
  
  // Container is initially empty - React will populate it
  return sectionContainer;
};
```

### Build Document Structure

```typescript
const documentWrapper = document.createElement('div');
documentWrapper.className = 'print-document';

// Add all sections
sections.forEach(({ module, section }, index) => {
  const sectionElement = createSectionElement(module, section, index);
  documentWrapper.appendChild(sectionElement);
  sectionContainers.push(sectionElement); // Store for React rendering
});

printContainer.appendChild(documentWrapper);
document.body.appendChild(printContainer);
```

---

## Step 4: React Component Rendering

### Render Function

The render function creates React roots for each section:

```typescript
const renderSection = async (
  container: HTMLElement,
  module: EducationModule,
  section: EducationSection
): Promise<ReactRoot> => {
  // Validate container
  if (!container || !container.isConnected) {
    throw new Error('Container is not valid or not connected to DOM');
  }
  
  // Import React DOM dynamically (if using code splitting)
  const ReactDOM = await import('react-dom/client');
  
  // Create React root
  const root = ReactDOM.createRoot(container);
  
  // Render the LessonRenderer component
  root.render(
    React.createElement(LessonRenderer, {
      section: section,
      moduleTitle: module.title || 'Untitled Module',
      isLoading: false,
      isPdfExport: true  // Important: tells component to use PDF-optimized styling
    })
  );
  
  // Wait for React to render (500ms delay)
  await new Promise(resolve => setTimeout(resolve, 500));
  
  // Force a reflow to ensure rendering
  void container.offsetHeight;
  
  // Verify content blocks are rendered
  const contentBlocks = container.querySelectorAll('[data-block-type]');
  if (contentBlocks.length === 0 && section.content_blocks?.length > 0) {
    console.warn('Content blocks not rendered');
  }
  
  return root; // Return for cleanup later
};
```

### Sequential Rendering Strategy

**Why Sequential (not Parallel)?**
- Prevents browser crashes with large documents
- Better memory management
- More stable rendering
- Easier error handling

**Implementation:**
```typescript
// Process sections one at a time
for (const { module, section } of sections) {
  const container = sectionContainers[index];
  
  try {
    const root = await renderSection(container, module, section);
    reactRoots.push({ root, container }); // Store for cleanup
    
    // Small delay between sections to prevent lockup
    await waitForNextFrame();
    await new Promise(resolve => setTimeout(resolve, 100));
    
  } catch (error) {
    // Mark container as failed
    container.setAttribute('data-render-error', 'true');
    console.error('Failed to render section:', error);
  }
}
```

### Retry Logic

```typescript
const maxRetries = 2;

for (let attempt = 0; attempt <= maxRetries; attempt++) {
  try {
    const root = await renderSection(container, module, section);
    return root; // Success
  } catch (error) {
    if (attempt < maxRetries) {
      // Wait before retry (exponential backoff)
      await new Promise(resolve => 
        setTimeout(resolve, 500 * (attempt + 1))
      );
    } else {
      throw error; // Final attempt failed
    }
  }
}
```

---

## Step 5: Print CSS Injection

### Inject Print Styles

The service injects comprehensive print CSS that overrides screen styles:

```typescript
const style = document.createElement('style');
style.id = 'print-pdf-styles';
style.textContent = `
  @media print {
    /* Page setup */
    @page {
      size: A4 portrait;
      margin: 15mm 12mm 15mm 12mm;
      marks: none;
    }
    
    /* Remove browser-added URLs and page info */
    @page {
      @top-right-corner { content: none; }
      @top-right { content: none; }
      @bottom-right-corner { content: none; }
      @bottom-right { content: none; }
      /* ... etc for all page margin boxes */
    }
    
    /* Typography */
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
    
    /* Ensure colors print correctly */
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact;
    }
    
    /* Content blocks - exact styling match */
    .education-page [data-block-type="example"] {
      background: rgba(239, 246, 255, 0.5) !important;
      border: 1px solid #dbeafe !important;
      /* ... detailed styling ... */
    }
    
    /* Page breaks */
    .education-page [data-block-type] {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    
    /* Override height constraints in print */
    .education-page [data-section="content"] {
      overflow: visible !important;
      max-height: none !important;
    }
    
    /* Hide everything except print container */
    body > *:not(#print-pdf-container) {
      display: none !important;
    }
  }
  
  @media screen {
    /* Hide container from screen view */
    #print-pdf-container {
      position: fixed;
      transform: translateX(-9999px);
      /* ... */
    }
  }
`;

document.head.appendChild(style);
```

**Key CSS Principles:**
1. **Exact Color Matching**: Use `print-color-adjust: exact` to ensure backgrounds/colors print
2. **Page Break Control**: Use `page-break-inside: avoid` to prevent breaking content blocks
3. **Height Overrides**: Override any `max-height` constraints in print mode
4. **Visibility**: Ensure all content is visible with `visibility: visible !important`
5. **Typography**: Use print-optimized fonts and sizes

---

## Step 6: Content Validation

### Wait for Content Ready

Before opening print dialog, ensure all content is rendered:

```typescript
const waitForContentReady = async (): Promise<void> => {
  return new Promise((resolve, reject) => {
    const overallTimeout = setTimeout(() => {
      console.warn('Timeout waiting for content, proceeding anyway');
      resolve();
    }, 10000); // 10 second timeout
    
    // Check for content blocks
    const checkContentBlocks = () => {
      const blocks = printContainer.querySelectorAll('[data-block-type]');
      return blocks.length > 0;
    };
    
    // Wait for images to load
    const images = Array.from(printContainer.querySelectorAll('img')) as HTMLImageElement[];
    let imagesLoaded = images.length === 0;
    
    if (images.length > 0) {
      // Limit concurrent image loading
      const MAX_CONCURRENT = 10;
      let loadedCount = 0;
      
      images.forEach((img, index) => {
        if (index < MAX_CONCURRENT) {
          if (img.complete && img.naturalWidth > 0) {
            loadedCount++;
          } else {
            img.addEventListener('load', () => {
              loadedCount++;
              if (loadedCount === images.length) {
                imagesLoaded = true;
                if (checkContentBlocks()) resolve();
              }
            }, { once: true });
            
            img.addEventListener('error', () => {
              loadedCount++;
              if (loadedCount === images.length) {
                imagesLoaded = true;
                if (checkContentBlocks()) resolve();
              }
            }, { once: true });
          }
        }
      });
    }
    
    // Poll for content blocks
    const pollInterval = setInterval(() => {
      if (checkContentBlocks() && imagesLoaded) {
        clearInterval(pollInterval);
        clearTimeout(overallTimeout);
        setTimeout(resolve, 200); // Small delay for final render
      }
    }, 100);
  });
};
```

### Validate Rendered Pages

```typescript
const validatePages = (): {
  valid: number;
  invalid: number;
  pages: Array<{ title: string; valid: boolean; blockCount: number }>;
} => {
  const pages = printContainer.querySelectorAll('.education-page');
  const stats = {
    valid: 0,
    invalid: 0,
    pages: [] as Array<{ title: string; valid: boolean; blockCount: number }>
  };
  
  pages.forEach((page) => {
    const title = page.getAttribute('data-section-title') || 'Unknown';
    const contentBlocks = page.querySelectorAll('[data-block-type]');
    const textContent = page.textContent?.trim() || '';
    
    const hasBlocks = contentBlocks.length > 0;
    const hasText = textContent.length > 50;
    const isValid = hasBlocks || hasText;
    
    stats.pages.push({
      title,
      valid: isValid,
      blockCount: contentBlocks.length
    });
    
    if (isValid) {
      stats.valid++;
    } else {
      stats.invalid++;
    }
  });
  
  if (stats.valid === 0) {
    throw new Error('No valid pages found. All sections failed to render.');
  }
  
  return stats;
};
```

---

## Step 7: Memory Management

### Memory Monitoring

```typescript
const checkMemoryUsage = (): {
  usedMB: number;
  limitMB: number;
  percentage: number;
} | null => {
  // @ts-ignore - performance.memory is Chrome-specific
  if (typeof performance !== 'undefined' && performance.memory) {
    const memory = (performance as any).memory;
    const usedMB = memory.usedJSHeapSize / 1024 / 1024;
    const limitMB = memory.jsHeapSizeLimit / 1024 / 1024;
    const percentage = (usedMB / limitMB) * 100;
    
    return { usedMB, limitMB, percentage };
  }
  return null;
};

// Check before starting
const memoryInfo = checkMemoryUsage();
if (memoryInfo && memoryInfo.percentage > 80) {
  throw new Error('Memory usage too high. Close other tabs and try again.');
}
```

### Chunked Rendering

To prevent memory spikes:

```typescript
const RENDER_CHUNK_SIZE = 5;  // Render 5 sections at a time
const CHUNK_DELAY_MS = 100;   // 100ms delay between chunks
const GC_HINT_INTERVAL = 10;  // Suggest GC every 10 sections

for (let i = 0; i < sections.length; i += RENDER_CHUNK_SIZE) {
  const chunk = sections.slice(i, i + RENDER_CHUNK_SIZE);
  
  // Render chunk
  for (const section of chunk) {
    await renderSection(container, module, section);
  }
  
  // Check memory after chunk
  if (i % GC_HINT_INTERVAL === 0) {
    const memoryInfo = checkMemoryUsage();
    if (memoryInfo && memoryInfo.percentage > 70) {
      suggestGarbageCollection(); // Hint to browser
    }
  }
  
  // Delay between chunks
  await new Promise(resolve => setTimeout(resolve, CHUNK_DELAY_MS));
}
```

### DOM Node Counting

```typescript
const MAX_DOM_NODES = 50000;

const countDOMNodes = (): number => {
  if (!printContainer) return 0;
  return printContainer.querySelectorAll('*').length;
};

// Check periodically
const nodeCount = countDOMNodes();
if (nodeCount > MAX_DOM_NODES) {
  console.warn(`High DOM node count: ${nodeCount}`);
}
```

---

## Step 8: Triggering Print Dialog

### Final Preparations

```typescript
// Wait for content to be ready
await waitForContentReady();

// Wait for next animation frame (double RAF for better timing)
await new Promise(resolve => {
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      resolve();
    });
  });
});

// Additional small delay for React to fully render
await new Promise(resolve => setTimeout(resolve, 300));

// Final memory check
const finalMemoryCheck = checkMemoryUsage();
if (finalMemoryCheck && finalMemoryCheck.percentage > 90) {
  suggestGarbageCollection();
  await new Promise(resolve => setTimeout(resolve, 500));
}

// Validate pages
const validation = validatePages();
if (validation.valid === 0) {
  throw new Error('No valid pages found');
}
```

### Open Print Dialog

```typescript
// Verify container still exists
if (!printContainer || !printContainer.isConnected) {
  throw new Error('Print container was removed');
}

// Trigger browser print
try {
  window.print();
} catch (error) {
  throw new Error(`Failed to open print dialog: ${error.message}`);
}
```

### User Instructions

The progress callback should show user instructions:

```typescript
onProgress('Print dialog opened.\n\n' +
  'To remove "localhost:3000" from footer:\n' +
  '1. In print dialog, click "More settings"\n' +
  '2. Uncheck "Headers and footers"\n' +
  '3. Then select "Save as PDF"'
);
```

---

## Step 9: Cleanup Process

### Cleanup Strategy

Cleanup happens after print dialog opens (with delay to ensure dialog initializes):

```typescript
const cleanup = (): void => {
  // Clear all timeouts
  renderTimeouts.forEach(timeout => clearTimeout(timeout));
  renderTimeouts = [];
  
  // Unmount all React roots (in reverse order)
  for (let i = reactRoots.length - 1; i >= 0; i--) {
    const { root, container } = reactRoots[i];
    try {
      if (container && container.isConnected) {
        if (root && typeof root.unmount === 'function') {
          root.unmount();
        }
      }
    } catch (error) {
      console.warn('Error unmounting root:', error);
    }
  }
  reactRoots = [];
  
  // Remove print container
  if (printContainer && printContainer.parentNode) {
    printContainer.parentNode.removeChild(printContainer);
  }
  printContainer = null;
  
  // Remove print styles
  const style = document.getElementById('print-pdf-styles');
  if (style) {
    style.remove();
  }
  
  // Restore body children
  Array.from(document.body.children).forEach((child) => {
    if (child.id !== 'print-pdf-container') {
      (child as HTMLElement).style.display = '';
    }
  });
  
  // Restore original body styles
  document.body.removeAttribute('style');
};

// Cleanup after print dialog opens (with delay)
setTimeout(() => {
  cleanup();
}, 2000); // 2 second delay
```

### Safe Cleanup Order

1. **Clear timeouts** (prevent pending operations)
2. **Unmount React roots** (reverse order, handle dependencies)
3. **Remove DOM elements** (container and children)
4. **Remove injected styles**
5. **Restore page state** (body children, styles)

---

## Step 10: Component PDF Mode

### LessonRenderer PDF Mode

The `LessonRenderer` component accepts an `isPdfExport` prop that changes styling:

```typescript
interface LessonRendererProps {
  section: EducationSection;
  moduleTitle: string;
  isLoading?: boolean;
  isPdfExport?: boolean;  // Key prop for PDF optimization
}
```

### PDF-Optimized Dimensions

```typescript
const PREVIEW_WIDTH = isPdfExport 
  ? calculateOptimalContentWidth()  // ~718px
  : 800;                            // Screen preview width

const MAX_PAGE_HEIGHT = calculateMaxPageHeight(); // ~1047px

const HEADER_HEIGHT = isPdfExport ? 180 : 250;
const FOOTER_HEIGHT = 64;
const IMAGE_AREA_HEIGHT = isPdfExport ? 320 : 450;
const CONTENT_PADDING = isPdfExport ? 48 : 80;

const MAX_CONTENT_HEIGHT = MAX_PAGE_HEIGHT 
  - HEADER_HEIGHT 
  - FOOTER_HEIGHT 
  - IMAGE_AREA_HEIGHT 
  - CONTENT_PADDING;
```

### Conditional Styling

```typescript
// PDF mode uses tighter spacing and smaller fonts
const pageStyles: React.CSSProperties = {
  width: `${PREVIEW_WIDTH}px`,
  minHeight: isPdfExport ? `${MAX_PAGE_HEIGHT}px` : `${PREVIEW_HEIGHT}px`,
  maxHeight: isPdfExport ? `${MAX_PAGE_HEIGHT}px` : 'none',
  height: 'auto',
  overflow: isPdfExport ? 'hidden' : 'visible',
  display: 'flex',
  flexDirection: 'column',
};
```

**Example conditional classes:**
```typescript
className={`${isPdfExport ? 'p-4 text-sm' : 'p-6 text-[15px]'}`}
className={`${isPdfExport ? 'mb-4' : 'mb-8'}`}
className={`${isPdfExport ? 'text-xl mb-2 mt-4' : 'text-2xl mb-4 mt-8'}`}
```

---

## Step 11: Error Handling

### Pre-Flight Validation

Before starting export:

```typescript
const validatePreFlightChecks = (
  sections: Array<{ module: EducationModule; section: EducationSection }>
): void => {
  // Check document size
  if (sections.length > 200) {
    throw new Error('Document too large. Split into smaller documents.');
  }
  
  // Check memory
  const memoryInfo = checkMemoryUsage();
  if (memoryInfo && memoryInfo.percentage > 80) {
    throw new Error('Memory usage too high. Close other tabs.');
  }
  
  // Validate sections
  sections.forEach(({ module, section }, index) => {
    if (!section) {
      throw new Error(`Section at index ${index} is null`);
    }
    if (!section.title) {
      throw new Error(`Section at index ${index} missing title`);
    }
  });
};
```

### Rendering Error Handling

```typescript
try {
  const root = await renderSection(container, module, section);
  // Success
} catch (error) {
  // Mark container as failed
  container.setAttribute('data-render-error', 'true');
  container.setAttribute('data-error-message', error.message);
  
  // Continue with other sections
  console.error('Section render failed:', error);
}
```

### Graceful Degradation

If some sections fail:
- Continue rendering other sections
- Warn user about failed sections
- Still allow export if at least some sections rendered
- Log detailed error information for debugging

---

## Step 12: Progress Tracking

### Progress Stages

```typescript
type ProgressStage = 
  | 'preparing' 
  | 'rendering' 
  | 'validating' 
  | 'printing' 
  | 'complete' 
  | 'cancelled';

interface Progress {
  stage: ProgressStage;
  message: string;
  current?: number;
  total?: number;
  percentage?: number;
}
```

### Progress Updates

```typescript
const updateProgress = (
  onProgress: (message: string, progress?: {...}) => void,
  stage: ProgressStage,
  message: string,
  numeric?: { current: number; total: number; percentage: number }
): void => {
  if (onProgress) {
    try {
      if (numeric) {
        onProgress(message, numeric);
      } else {
        onProgress(message);
      }
    } catch (error) {
      console.warn('Progress callback error:', error);
    }
  }
};

// Usage throughout export process
updateProgress(onProgress, 'preparing', 'Preparing sections...', 
  { current: 0, total: sections.length, percentage: 0 });

updateProgress(onProgress, 'rendering', `Rendered ${rendered}/${total}...`, 
  { current: rendered, total: total, percentage: Math.floor((rendered/total) * 90) + 5 });
```

---

## Complete Implementation Flow

### Main Export Function

```typescript
export async function exportToPDFViaPrint(
  sections: Array<{ module: EducationModule; section: EducationSection }>,
  options: PrintExportOptions
): Promise<void> {
  const service = new PrintPDFService();
  
  try {
    // 1. Pre-flight validation
    service.validatePreFlightChecks(sections);
    
    // 2. Create print container
    const sectionContainers = service.preparePrintContainer(sections, options.title);
    
    // 3. Render sections
    if (options.renderSection) {
      await service.renderSectionsWithRetry(
        sections,
        sectionContainers,
        options.renderSection,
        options.onProgress,
        options.maxRetries || 1,
        options.batchSize || 1
      );
    }
    
    // 4. Wait for content
    await service.waitForContentReady();
    await service.waitForNextFrame();
    await new Promise(resolve => setTimeout(resolve, 300));
    
    // 5. Final validation
    const validation = service.validatePages();
    if (validation.valid === 0) {
      throw new Error('No valid pages found');
    }
    
    // 6. Open print dialog
    window.print();
    
    // 7. Cleanup (after delay)
    setTimeout(() => {
      service.cleanup();
    }, 2000);
    
  } catch (error) {
    service.cleanup();
    throw error;
  }
}
```

---

## Key Implementation Details

### 1. Container Positioning

**Screen View:**
- Position: `fixed`
- Transform: `translateX(-9999px)` (moves off-screen but still renders)
- Visibility: `visible` (content still renders)
- Z-index: `-9999` (behind everything)

This allows React to fully render content even though it's off-screen.

### 2. React Root Management

**Store all roots for cleanup:**
```typescript
const reactRoots: Array<{ root: ReactRoot; container: HTMLElement }> = [];

// After rendering
reactRoots.push({ root, container });

// During cleanup
reactRoots.forEach(({ root, container }) => {
  if (container.isConnected) {
    root.unmount();
  }
});
```

### 3. Image Loading Strategy

**Limit concurrent loads:**
```typescript
const MAX_CONCURRENT_IMAGES = 10;

// Process images in batches
images.forEach((img, index) => {
  if (index < MAX_CONCURRENT_IMAGES) {
    // Load image
  } else {
    // Queue for later
  }
});
```

### 4. Timeout Management

**Track all timeouts for cleanup:**
```typescript
const renderTimeouts: NodeJS.Timeout[] = [];

// Create timeout
const timeout = setTimeout(() => { ... }, 1000);
renderTimeouts.push(timeout);

// Cleanup
renderTimeouts.forEach(timeout => clearTimeout(timeout));
renderTimeouts = [];
```

### 5. Print CSS Specificity

**Use `!important` liberally in print CSS:**
- Override inline styles from React components
- Ensure print styles take precedence
- Handle Tailwind utility classes

**Example:**
```css
@media print {
  .education-page [data-section="content"] {
    overflow: visible !important;
    max-height: none !important;
  }
}
```

---

## Testing Checklist

### Pre-Export Checks
- [ ] All sections have content blocks
- [ ] Images are loaded (if any)
- [ ] Memory usage is reasonable (< 80%)
- [ ] Document size is manageable (< 200 sections)

### Rendering Checks
- [ ] All React roots created successfully
- [ ] Content blocks render correctly
- [ ] Images display properly
- [ ] No console errors

### Print Checks
- [ ] Print dialog opens
- [ ] All pages visible in preview
- [ ] Content fits on pages
- [ ] No content cut off
- [ ] Colors print correctly
- [ ] Page breaks work correctly

### Cleanup Checks
- [ ] React roots unmounted
- [ ] DOM elements removed
- [ ] Styles removed
- [ ] Page state restored
- [ ] No memory leaks

---

## Browser Compatibility

### Supported Browsers
- ✅ Chrome/Edge: Full support
- ✅ Firefox: Full support
- ✅ Safari: Full support
- ✅ Opera: Full support

### Known Issues
- **Chrome**: Memory monitoring available via `performance.memory`
- **Firefox/Safari**: Memory monitoring not available (gracefully handled)
- **All Browsers**: User must manually select "Save as PDF" in print dialog

---

## Performance Optimization

### Rendering Optimization
- Sequential rendering (prevents crashes)
- Chunked processing (prevents lockup)
- Delays between chunks (allows browser to breathe)
- Memory monitoring (prevents crashes)

### Memory Optimization
- Limit concurrent image loads
- Unmount React roots immediately after use
- Suggest garbage collection periodically
- Monitor DOM node count

### CSS Optimization
- Minimal print CSS (only what's needed)
- Use `@media print` (only applies during print)
- Avoid complex selectors in print mode

---

## User Experience Flow

1. **User clicks "Export PDF"**
   - Progress indicator shows "Preparing..."
   
2. **Sections render**
   - Progress shows "Rendering X/Y sections..."
   - Can take 10-30 seconds for large documents
   
3. **Validation**
   - Progress shows "Validating content..."
   - Checks all sections rendered correctly
   
4. **Print dialog opens**
   - Browser print dialog appears
   - Progress shows "Print dialog opened"
   - Instructions shown for removing headers/footers
   
5. **User saves PDF**
   - User selects "Save as PDF"
   - Chooses save location
   - PDF is saved with high quality
   
6. **Cleanup**
   - Temporary DOM removed
   - Page state restored
   - User returns to normal view

---

This strategy provides a reliable, high-quality PDF export solution without external dependencies. The key is leveraging the browser's native rendering capabilities through the Print API.

