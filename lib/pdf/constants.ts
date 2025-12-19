/**
 * PDF Export Configuration Constants
 * Centralized configuration for PDF generation settings
 */

export const STANDARD_PAGE_SIZES = {
  A4: { width: 210, height: 297 }, // A4 portrait (mm)
  LETTER: { width: 215.9, height: 279.4 }, // US Letter portrait (mm)
} as const;

export const PDF_CONFIG = {
  // Page settings
  PAGE_SIZE: STANDARD_PAGE_SIZES.A4,
  PAGE_WIDTH_MM: STANDARD_PAGE_SIZES.A4.width,
  PAGE_HEIGHT_MM: STANDARD_PAGE_SIZES.A4.height,
  
  // Margins (mm) - standard margins for most printers
  MARGIN_TOP_MM: 10,
  MARGIN_BOTTOM_MM: 10,
  MARGIN_LEFT_MM: 10,
  MARGIN_RIGHT_MM: 10,
  
  // Conversion factors (at 96 DPI)
  MM_TO_PX: 3.779527559, // 1mm = 3.779527559px at 96 DPI
  PX_TO_MM: 0.264583, // 1px = 0.264583mm at 96 DPI
  
  // Rendering settings
  PRINT_SCALE: 1.2, // Optimized for print production (115 DPI)
  JPEG_QUALITY: 0.88, // High quality JPEG (88% quality - optimal quality/size ratio)
  
  // Timeouts
  IMAGE_TIMEOUT_MS: 15000,
  RENDER_DELAY_MS: 300,
  
  // Export timeouts
  EXPORT_TIMEOUT_MS: 300000, // 5 minutes for entire export
  SECTION_TIMEOUT_MS: 60000, // 1 minute per section
  CANVAS_CAPTURE_TIMEOUT_MS: 30000, // 30 seconds per canvas capture
  
  // React rendering delays
  REACT_RENDER_DELAY_MS: 1000, // Time to wait for React to render
  IMAGE_LOAD_DELAY_MS: 500, // Additional time for images to load
} as const;

// Calculate printable area
export const PRINTABLE_AREA = {
  WIDTH_MM: PDF_CONFIG.PAGE_WIDTH_MM - PDF_CONFIG.MARGIN_LEFT_MM - PDF_CONFIG.MARGIN_RIGHT_MM,
  HEIGHT_MM: PDF_CONFIG.PAGE_HEIGHT_MM - PDF_CONFIG.MARGIN_TOP_MM - PDF_CONFIG.MARGIN_BOTTOM_MM,
} as const;

// Calculate maximum content dimensions in pixels
export const MAX_CONTENT_DIMENSIONS = {
  WIDTH_PX: PRINTABLE_AREA.WIDTH_MM * PDF_CONFIG.MM_TO_PX,
  HEIGHT_PX: PRINTABLE_AREA.HEIGHT_MM * PDF_CONFIG.MM_TO_PX,
} as const;

// Export commonly used constants for convenience
export const PAGE_WIDTH_MM = PDF_CONFIG.PAGE_WIDTH_MM;
export const PAGE_HEIGHT_MM = PDF_CONFIG.PAGE_HEIGHT_MM;

