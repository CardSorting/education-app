/**
 * Page Splitter Service
 * Splits content at the HTML level before PDF export to avoid scaling artifacts
 */

import { PRINTABLE_AREA, PDF_CONFIG } from './constants';

/**
 * Calculates the exact pixel width that matches the printable area
 * This ensures 1:1 pixel mapping without scaling
 */
export const calculateOptimalContentWidth = (): number => {
  // Printable width in mm converted to pixels at 96 DPI
  // This gives us the exact pixel width that will fit without scaling
  return Math.floor(PRINTABLE_AREA.WIDTH_MM * PDF_CONFIG.MM_TO_PX);
};

/**
 * Calculates the maximum content height per page in pixels
 */
export const calculateMaxPageHeight = (): number => {
  // Printable height in mm converted to pixels at 96 DPI
  return Math.floor(PRINTABLE_AREA.HEIGHT_MM * PDF_CONFIG.MM_TO_PX);
};

/**
 * Calculates the maximum available height for text content on a single page
 * Accounts for header, footer, image area, and padding
 * Updated to match compact PDF layout spacing
 */
export const calculateMaxContentHeight = (): number => {
  const maxPageHeight = calculateMaxPageHeight();
  
  // Fixed elements (in pixels at 96 DPI) - using compact PDF spacing:
  // - Header: ~180px (compact: pt-8 pb-6, smaller title, compact learning goal)
  // - Footer: 64px (h-16)
  // - Image area: ~320px (max-h-[280px] image + caption + mb-6 margin)
  // - Content padding: 80px (pb-12 = 48px, plus some top padding)
  // - Activities section: ~150px (if present, compact spacing)
  const fixedElementsHeight = 180 + 64 + 320 + 80;
  
  // Available height for text content blocks
  const availableHeight = maxPageHeight - fixedElementsHeight;
  
  // Return a conservative estimate (leave some buffer)
  return Math.max(350, availableHeight - 50); // At least 350px, with 50px buffer
};

/**
 * Calculates content size constraints for AI generation
 * Returns character and word limits to ensure content fits on one page
 */
export const calculateContentConstraints = (): {
  maxCharacters: number;
  maxWords: number;
  maxContentBlocks: number;
  maxParagraphs: number;
} => {
  const maxContentHeight = calculateMaxContentHeight();
  const contentWidth = calculateOptimalContentWidth();
  
  // Typography settings (matching LessonRenderer):
  // - Font size: 17px (text-[17px])
  // - Line height: 32px (leading-8 = 2rem = 32px)
  // - Content width: ~590px (718px width - 128px padding)
  const lineHeight = 32;
  const fontSize = 17;
  const effectiveWidth = contentWidth - 128; // Account for px-14 padding (56px * 2)
  
  // Calculate how many lines fit
  const maxLines = Math.floor(maxContentHeight / lineHeight);
  
  // Average characters per line (accounting for font size and width)
  // At 17px font, ~85-90 characters per line is typical
  const avgCharsPerLine = 85;
  
  // Calculate character limit
  const maxCharacters = maxLines * avgCharsPerLine;
  
  // Average word length: ~5 characters + 1 space = 6 chars per word
  const avgCharsPerWord = 6;
  const maxWords = Math.floor(maxCharacters / avgCharsPerWord);
  
  // Content block limits (each block has spacing, so fewer blocks fit)
  // Each block typically takes ~150-200px with margins
  const avgBlockHeight = 180;
  const maxContentBlocks = Math.floor(maxContentHeight / avgBlockHeight);
  
  // Paragraph limits (each paragraph ~40-60px with spacing)
  const avgParagraphHeight = 50;
  const maxParagraphs = Math.floor(maxContentHeight / avgParagraphHeight);
  
  return {
    maxCharacters: Math.floor(maxCharacters * 0.9), // 90% to be safe
    maxWords: Math.floor(maxWords * 0.9),
    maxContentBlocks: Math.max(3, Math.floor(maxContentBlocks * 0.8)), // At least 3 blocks
    maxParagraphs: Math.floor(maxParagraphs * 0.9),
  };
};

/**
 * Validates that an element fits within page constraints
 * Uses data attributes and calculated heights for accurate measurement
 */
export const validateElementFitsOnPage = (element: HTMLElement): boolean => {
  const maxHeight = calculateMaxPageHeight();
  const elementHeight = element.scrollHeight || element.offsetHeight;
  
  // Check data attribute if available
  const dataPageHeight = element.getAttribute('data-page-height');
  if (dataPageHeight) {
    const declaredHeight = parseInt(dataPageHeight, 10);
    if (declaredHeight <= maxHeight) {
      return true;
    }
  }
  
  // Fallback to actual measurement
  return elementHeight <= maxHeight;
};

/**
 * Splits a tall element into multiple page-sized elements
 * This happens at the HTML level before canvas capture
 * Improved to use data attributes and better height detection
 */
export const splitElementIntoPages = (element: HTMLElement): HTMLElement[] => {
  const maxHeight = calculateMaxPageHeight();
  const elementHeight = element.scrollHeight || element.offsetHeight;
  
  // If element fits on one page, return as-is
  if (validateElementFitsOnPage(element)) {
    return [element];
  }
  
  const pages: HTMLElement[] = [];
  const originalWidth = element.offsetWidth;
  
  // Clone the original element structure
  const originalClone = element.cloneNode(true) as HTMLElement;
  
  // Try to find content blocks using data attributes first (more reliable)
  const contentBlocksContainer = originalClone.querySelector('[data-section="content-blocks"]') as HTMLElement;
  const contentContainer = contentBlocksContainer || originalClone.querySelector('.flex-1, [class*="px-14"]') as HTMLElement;
  
  if (!contentContainer) {
    // Fallback: use the element itself
    return [element];
  }
  
  // Get content blocks using data attributes if available
  const contentBlocks = Array.from(contentContainer.querySelectorAll('[data-block-type]')) as HTMLElement[];
  const children = contentBlocks.length > 0 
    ? contentBlocks 
    : Array.from(contentContainer.children) as HTMLElement[];
  
  if (children.length === 0) {
    return [element];
  }
  
  let currentPageElements: HTMLElement[] = [];
  let currentPageHeight = 0;
  let pageIndex = 0;
  
  // Elements that should not be split (keep together)
  const nonSplittableSelectors = [
    '.break-inside-avoid',
    'figure',
    'img',
    'table',
    'pre',
    'blockquote',
    '[data-block-type="formula"]',
    '[data-block-type="code_snippet"]',
  ];
  
  for (const child of children) {
    // Check if this element should not be split
    const isNonSplittable = nonSplittableSelectors.some(selector => 
      child.matches(selector) || child.querySelector(selector)
    );
    
    // Measure child height more accurately
    const childHeight = Math.max(
      child.scrollHeight || 0,
      child.offsetHeight || 0,
      child.getBoundingClientRect().height || 0
    ) || 100; // Fallback to 100px if measurement fails
    
    // Check if adding this child would exceed page height
    // Account for header/footer if this is the first element
    const headerHeight = pageIndex === 0 ? 180 : 0; // Approximate header height
    const footerHeight = 64; // Footer height
    const availableHeight = maxHeight - headerHeight - footerHeight;
    const wouldExceed = currentPageHeight + childHeight > availableHeight;
    
    if (wouldExceed && currentPageElements.length > 0) {
      // Create a new page with current elements
      const pageElement = createPageElement(originalClone, currentPageElements, pageIndex === 0, originalWidth);
      pages.push(pageElement);
      
      // Start new page
      currentPageElements = [];
      currentPageHeight = 0;
      pageIndex++;
    }
    
    // Add element to current page
    currentPageElements.push(child);
    currentPageHeight += childHeight;
    
    // If a non-splittable element alone exceeds page height, we still need to include it
    // but log a warning
    if (isNonSplittable && childHeight > availableHeight) {
      console.warn(`[PageSplitter] Non-splittable element (${childHeight}px) exceeds available height (${availableHeight}px)`);
    }
  }
  
  // Add remaining elements as final page
  if (currentPageElements.length > 0) {
    const pageElement = createPageElement(originalClone, currentPageElements, pageIndex === 0, originalWidth);
    pages.push(pageElement);
  }
  
  return pages.length > 0 ? pages : [element];
};

/**
 * Creates a page element with header, content, and footer
 */
const createPageElement = (
  original: HTMLElement,
  contentElements: HTMLElement[],
  includeHeader: boolean,
  width: number
): HTMLElement => {
  const pageElement = original.cloneNode(false) as HTMLElement;
  pageElement.style.width = `${width}px`;
  pageElement.style.height = 'auto';
  pageElement.style.overflow = 'visible';
  
  // Add header only on first page
  if (includeHeader) {
    const header = original.querySelector('header');
    if (header) {
      pageElement.appendChild(header.cloneNode(true));
    }
  }
  
  // Create content container
  const contentContainer = original.querySelector('.flex-1, [class*="px-14"]')?.cloneNode(false) as HTMLElement;
  if (contentContainer) {
    // Copy classes and styles
    const originalContainer = original.querySelector('.flex-1, [class*="px-14"]') as HTMLElement;
    if (originalContainer) {
      contentContainer.className = originalContainer.className;
      contentContainer.style.cssText = originalContainer.style.cssText;
    }
    
    // Add content elements
    contentElements.forEach(el => {
      contentContainer.appendChild(el);
    });
    
    pageElement.appendChild(contentContainer);
  } else {
    // Fallback: add elements directly
    contentElements.forEach(el => {
      pageElement.appendChild(el);
    });
  }
  
  // Add footer
  const footer = original.querySelector('footer, [class*="border-t"]:last-child');
  if (footer) {
    pageElement.appendChild(footer.cloneNode(true));
  }
  
  return pageElement;
};

