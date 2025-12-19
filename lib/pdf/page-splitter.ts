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
 * Splits a tall element into multiple page-sized elements
 * This happens at the HTML level before canvas capture
 */
export const splitElementIntoPages = (element: HTMLElement): HTMLElement[] => {
  const maxHeight = calculateMaxPageHeight();
  const elementHeight = element.scrollHeight;
  
  // If element fits on one page, return as-is
  if (elementHeight <= maxHeight) {
    return [element];
  }
  
  const pages: HTMLElement[] = [];
  const originalWidth = element.offsetWidth;
  
  // Clone the original element structure
  const originalClone = element.cloneNode(true) as HTMLElement;
  
  // Get all direct children that contain content
  const contentContainer = originalClone.querySelector('.flex-1, [class*="px-14"]') as HTMLElement;
  if (!contentContainer) {
    // Fallback: use the element itself
    return [element];
  }
  
  const children = Array.from(contentContainer.children) as HTMLElement[];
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
  ];
  
  for (const child of children) {
    // Check if this element should not be split
    const isNonSplittable = nonSplittableSelectors.some(selector => 
      child.matches(selector) || child.querySelector(selector)
    );
    
    // Measure child height (approximate)
    const childHeight = child.scrollHeight || child.offsetHeight || 100;
    
    // Check if adding this child would exceed page height
    const wouldExceed = currentPageHeight + childHeight > maxHeight;
    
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

