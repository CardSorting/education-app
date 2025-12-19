/**
 * Print Utilities
 * Helper functions for print/PDF layout calculations
 * Extracted from legacy PDF code for use with browser print API
 */

// A4 page dimensions in mm
const PAGE_WIDTH_MM = 210;
const PAGE_HEIGHT_MM = 297;
const MARGIN_MM = 10;

// Printable area (page minus margins)
const PRINTABLE_AREA = {
  WIDTH_MM: PAGE_WIDTH_MM - (MARGIN_MM * 2),
  HEIGHT_MM: PAGE_HEIGHT_MM - (MARGIN_MM * 2),
};

// Conversion factor at 96 DPI
const MM_TO_PX = 3.779527559;

/**
 * Calculates the exact pixel width that matches the printable area
 */
export const calculateOptimalContentWidth = (): number => {
  return Math.floor(PRINTABLE_AREA.WIDTH_MM * MM_TO_PX);
};

/**
 * Calculates the maximum content height per page in pixels
 */
export const calculateMaxPageHeight = (): number => {
  return Math.floor(PRINTABLE_AREA.HEIGHT_MM * MM_TO_PX);
};

/**
 * Calculates the maximum available height for text content on a single page
 * Accounts for header, footer, image area, and padding
 */
export const calculateMaxContentHeight = (): number => {
  const maxPageHeight = calculateMaxPageHeight();
  
  // Fixed elements (in pixels at 96 DPI):
  // - Header: ~180px
  // - Footer: 64px
  // - Image area: ~320px
  // - Content padding: 80px
  const fixedElementsHeight = 180 + 64 + 320 + 80;
  
  // Available height for text content blocks
  const availableHeight = maxPageHeight - fixedElementsHeight;
  
  // Return a conservative estimate (leave some buffer)
  return Math.max(350, availableHeight - 50);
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
  
  // Typography settings:
  // - Font size: 17px
  // - Line height: 32px
  // - Content width: ~590px (718px width - 128px padding)
  const lineHeight = 32;
  const fontSize = 17;
  const effectiveWidth = contentWidth - 128; // Account for px-14 padding (56px * 2)
  
  // Calculate how many lines fit
  const maxLines = Math.floor(maxContentHeight / lineHeight);
  
  // Average characters per line (accounting for font size and width)
  const avgCharsPerLine = 85;
  
  // Calculate character limit
  const maxCharacters = maxLines * avgCharsPerLine;
  
  // Average word length: ~5 characters + 1 space = 6 chars per word
  const avgCharsPerWord = 6;
  const maxWords = Math.floor(maxCharacters / avgCharsPerWord);
  
  // Content block limits (each block has spacing, so fewer blocks fit)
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

