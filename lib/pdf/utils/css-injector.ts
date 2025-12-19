/**
 * CSS Injector Utility
 * Injects print-optimized CSS into the document for PDF export
 * Implements world-class industry standards and best practices
 */

import { PRINTABLE_AREA, PDF_CONFIG } from '../constants';
import { calculateOptimalContentWidth, calculateMaxPageHeight } from '../page-splitter';

/**
 * CSS Design Tokens - Centralized design system values
 * Following industry-standard design token methodology
 */
const CSS_DESIGN_TOKENS = {
  // Dimensions (calculated from constants for consistency)
  pageWidth: `${calculateOptimalContentWidth()}px`,
  pageHeight: `${calculateMaxPageHeight()}px`,
  printableWidth: `${PRINTABLE_AREA.WIDTH_MM}mm`,
  printableHeight: `${PRINTABLE_AREA.HEIGHT_MM}mm`,
  
  // Colors (sRGB color space for print compatibility)
  color: {
    white: '#ffffff',
    black: '#111827',
    gray50: '#f9fafb',
    gray100: '#f3f4f6',
    gray200: '#e5e7eb',
    gray400: '#9ca3af',
    gray600: '#4b5563',
    gray700: '#374151',
    gray800: '#1f2937',
    gray900: '#111827',
    slate50: '#f8fafc',
    slate100: '#f1f5f9',
    slate200: '#e2e8f0',
    slate400: '#94a3b8',
    slate600: '#475569',
    blue50: '#eff6ff',
    blue100: '#dbeafe',
    blue200: '#bfdbfe',
    blue500: '#3b82f6',
    blue700: '#1d4ed8',
    amber50: '#fffbeb',
    amber100: '#fef3c7',
    amber200: '#fde68a',
    emerald50: '#ecfdf5',
    emerald400: '#34d399',
    emerald600: '#059669',
    emerald800: '#065f46',
    yellow200: '#fef08a',
    pink600: '#db2777',
  },
  
  // Typography
  typography: {
    fontFamily: {
      sans: '"Inter", system-ui, -apple-system, sans-serif',
      serif: 'Georgia, "Times New Roman", serif',
      mono: '"Courier New", monospace',
    },
    fontSize: {
      xs: '0.75rem',    // 12px
      sm: '0.875rem',   // 14px
      base: '1rem',     // 16px
      lg: '1.125rem',   // 18px
      xl: '1.25rem',    // 20px
      '2xl': '1.5rem',  // 24px
      '3xl': '1.875rem', // 30px
      '4xl': '2.25rem',  // 36px
      '5xl': '3rem',     // 48px
    },
    lineHeight: {
      tight: '1.25',
      normal: '1.5',
      relaxed: '1.75',
      loose: '2',
    },
    fontWeight: {
      normal: '400',
      medium: '500',
      semibold: '600',
      bold: '700',
      extrabold: '800',
    },
  },
  
  // Spacing (8px base unit system)
  spacing: {
    px: '1px',
    '0.5': '0.125rem',  // 2px
    '1': '0.25rem',     // 4px
    '2': '0.5rem',      // 8px
    '3': '0.75rem',     // 12px
    '4': '1rem',        // 16px
    '6': '1.5rem',      // 24px
    '8': '2rem',        // 32px
    '12': '3rem',       // 48px
    '16': '4rem',       // 64px
    '20': '5rem',       // 80px
  },
  
  // Borders
  border: {
    width: {
      thin: '1px',
      medium: '2px',
      thick: '4px',
    },
    radius: {
      sm: '0.125rem',   // 2px
      md: '0.25rem',    // 4px
      lg: '0.5rem',     // 8px
      xl: '0.75rem',    // 12px
      '2xl': '1rem',    // 16px
      full: '9999px',
    },
  },
  
  // Shadows (optimized for print)
  shadow: {
    sm: '0 1px 2px 0 rgba(0, 0, 0, 0.05)',
    md: '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
    lg: '0 10px 15px -3px rgba(0, 0, 0, 0.1)',
    none: 'none',
  },
  
  // Z-index scale
  zIndex: {
    base: '0',
    dropdown: '1000',
    sticky: '1020',
    fixed: '1030',
    modal: '1040',
    popover: '1050',
    tooltip: '1060',
  },
};

/**
 * Generates CSS custom properties (variables) from design tokens
 */
const generateCSSVariables = (): string => {
  const tokens = CSS_DESIGN_TOKENS;
  return `
    :root {
      /* Dimensions */
      --pdf-page-width: ${tokens.pageWidth};
      --pdf-page-height: ${tokens.pageHeight};
      --pdf-printable-width: ${tokens.printableWidth};
      --pdf-printable-height: ${tokens.printableHeight};
      
      /* Colors */
      --color-white: ${tokens.color.white};
      --color-black: ${tokens.color.black};
      --color-gray-50: ${tokens.color.gray50};
      --color-gray-100: ${tokens.color.gray100};
      --color-gray-200: ${tokens.color.gray200};
      --color-gray-400: ${tokens.color.gray400};
      --color-gray-600: ${tokens.color.gray600};
      --color-gray-700: ${tokens.color.gray700};
      --color-gray-800: ${tokens.color.gray800};
      --color-gray-900: ${tokens.color.gray900};
      --color-slate-50: ${tokens.color.slate50};
      --color-slate-100: ${tokens.color.slate100};
      --color-slate-200: ${tokens.color.slate200};
      --color-slate-400: ${tokens.color.slate400};
      --color-slate-600: ${tokens.color.slate600};
      
      /* Typography */
      --font-family-sans: ${tokens.typography.fontFamily.sans};
      --font-family-serif: ${tokens.typography.fontFamily.serif};
      --font-family-mono: ${tokens.typography.fontFamily.mono};
      --font-weight-normal: ${tokens.typography.fontWeight.normal};
      --font-weight-medium: ${tokens.typography.fontWeight.medium};
      --font-weight-semibold: ${tokens.typography.fontWeight.semibold};
      --font-weight-bold: ${tokens.typography.fontWeight.bold};
      --line-height-tight: ${tokens.typography.lineHeight.tight};
      --line-height-normal: ${tokens.typography.lineHeight.normal};
      --line-height-relaxed: ${tokens.typography.lineHeight.relaxed};
      
      /* Spacing */
      --spacing-1: ${tokens.spacing['1']};
      --spacing-2: ${tokens.spacing['2']};
      --spacing-4: ${tokens.spacing['4']};
      --spacing-6: ${tokens.spacing['6']};
      --spacing-8: ${tokens.spacing['8']};
      --spacing-12: ${tokens.spacing['12']};
      --spacing-16: ${tokens.spacing['16']};
      
      /* Borders */
      --border-width-thin: ${tokens.border.width.thin};
      --border-width-thick: ${tokens.border.width.thick};
      --border-radius-md: ${tokens.border.radius.md};
      --border-radius-lg: ${tokens.border.radius.lg};
      --border-radius-xl: ${tokens.border.radius.xl};
      
      /* Shadows */
      --shadow-sm: ${tokens.shadow.sm};
      --shadow-none: ${tokens.shadow.none};
      
      /* Z-index */
      --z-index-base: ${tokens.zIndex.base};
    }
  `;
};

/**
 * Generates CSS Paged Media rules following W3C CSS Paged Media Module
 */
const generatePagedMediaRules = (): string => {
  return `
    /* CSS Paged Media Module - W3C Standard */
    @page {
      size: A4 portrait;
      margin: ${PDF_CONFIG.MARGIN_TOP_MM}mm ${PDF_CONFIG.MARGIN_RIGHT_MM}mm ${PDF_CONFIG.MARGIN_BOTTOM_MM}mm ${PDF_CONFIG.MARGIN_LEFT_MM}mm;
      
      /* Page marks for professional printing */
      marks: none;
      
      /* Bleed area (for professional printing) */
      bleed: 0mm;
      
      /* Page background */
      background: white;
    }
    
    @page :first {
      /* First page can have different margins if needed */
    }
    
    @page :left {
      /* Left page (for double-sided printing) */
    }
    
    @page :right {
      /* Right page (for double-sided printing) */
    }
  `;
};

/**
 * Generates optimized print CSS with industry best practices
 */
const generatePrintCSS = (): string => {
  return `
    /* ============================================
       PRINT-OPTIMIZED CSS FOR PDF EXPORT
       Industry-Standard Best Practices
       ============================================ */
    
    ${generateCSSVariables()}
    
    ${generatePagedMediaRules()}
    
    /* Base container - CSS containment for performance */
    .pdf-export-container {
      /* CSS Containment API - isolates layout, style, and paint */
      contain: layout style paint;
      
      /* Performance optimizations */
      will-change: contents;
      transform: translateZ(0); /* Force hardware acceleration */
      
      /* Color management - sRGB for print compatibility */
      color-scheme: light;
      color-profile: sRGB;
      
      /* Typography rendering */
      text-rendering: optimizeLegibility;
      -webkit-font-smoothing: antialiased;
      -moz-osx-font-smoothing: grayscale;
      font-feature-settings: "kern" 1, "liga" 1;
      
      /* Print color adjustment */
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      color-adjust: exact;
    }
    
    /* Universal box-sizing and reset */
    .pdf-export-container,
    .pdf-export-container *,
    .pdf-export-container *::before,
    .pdf-export-container *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }
    
    /* Restore padding/margin where needed */
    .pdf-export-container [class*="p-"],
    .pdf-export-container [class*="m-"],
    .pdf-export-container [class*="px-"],
    .pdf-export-container [class*="py-"],
    .pdf-export-container [class*="pt-"],
    .pdf-export-container [class*="pb-"],
    .pdf-export-container [class*="pl-"],
    .pdf-export-container [class*="pr-"],
    .pdf-export-container [class*="mt-"],
    .pdf-export-container [class*="mb-"],
    .pdf-export-container [class*="ml-"],
    .pdf-export-container [class*="mr-"] {
      margin: revert;
      padding: revert;
    }
    
    /* Page container - semantic article element */
    .education-page {
      /* Dimensions using CSS variables */
      width: var(--pdf-page-width);
      min-height: var(--pdf-page-height);
      max-height: var(--pdf-page-height);
      
      /* Layout */
      display: flex;
      flex-direction: column;
      
      /* Page break control - CSS Fragmentation Module */
      page-break-inside: avoid;
      break-inside: avoid;
      page-break-after: auto;
      break-after: auto;
      
      /* Visual */
      background-color: var(--color-white);
      color: var(--color-black);
      
      /* Positioning and stacking */
      position: relative;
      isolation: isolate; /* Create new stacking context */
      z-index: var(--z-index-base);
      overflow: hidden;
      
      /* Print optimization */
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      color-adjust: exact;
      
      /* Performance - contain layout calculations */
      contain: layout style;
    }
    
    /* Header section - logical properties for RTL support */
    .education-page > header,
    .education-page [data-section="header"] {
      flex-shrink: 0;
      page-break-after: avoid;
      break-after: avoid;
      page-break-inside: avoid;
      break-inside: avoid;
      orphans: 3;
      widows: 3;
    }
    
    /* Content section - flexible layout */
    .education-page [data-section="content"] {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow: hidden;
      contain: layout style;
    }
    
    /* Image section - prevent fragmentation */
    .education-page [data-section="image"],
    .education-page figure {
      page-break-inside: avoid;
      break-inside: avoid;
      page-break-after: avoid;
      break-after: avoid;
      flex-shrink: 0;
      contain: layout style paint;
    }
    
    /* Content blocks container */
    .education-page [data-section="content-blocks"] {
      flex: 1 1 auto;
      min-height: 0;
      display: flex;
      flex-direction: column;
      overflow-y: hidden;
      contain: layout style;
    }
    
    /* Individual content blocks */
    .education-page [data-block-type] {
      page-break-inside: avoid;
      break-inside: avoid;
      flex-shrink: 0;
      contain: layout style;
    }
    
    /* Footer section */
    .education-page [data-section="footer"],
    .education-page > footer {
      flex-shrink: 0;
      page-break-before: avoid;
      break-before: avoid;
      page-break-inside: avoid;
      break-inside: avoid;
      margin-block-start: auto; /* Logical property */
      contain: layout style;
    }
    
    /* Activities section */
    .education-page [data-section="activities"] {
      flex-shrink: 0;
      page-break-inside: avoid;
      break-inside: avoid;
      contain: layout style;
    }
    
    /* Typography - proper heading hierarchy */
    .education-page h1,
    .education-page h2,
    .education-page h3,
    .education-page h4,
    .education-page h5,
    .education-page h6 {
      page-break-after: avoid;
      break-after: avoid;
      orphans: 3;
      widows: 3;
      font-weight: var(--font-weight-bold);
      line-height: var(--line-height-tight);
    }
    
    /* Paragraphs - typography best practices */
    .education-page p {
      orphans: 3;
      widows: 3;
      page-break-inside: avoid;
      break-inside: avoid;
      line-height: var(--line-height-relaxed);
      text-align: start; /* Logical property */
    }
    
    /* Lists - keep together */
    .education-page ul,
    .education-page ol {
      page-break-inside: avoid;
      break-inside: avoid;
      padding-inline-start: var(--spacing-6); /* Logical property */
    }
    
    .education-page li {
      page-break-inside: avoid;
      break-inside: avoid;
      orphans: 2;
      widows: 2;
    }
    
    /* Code blocks - monospace font */
    .education-page pre,
    .education-page code {
      page-break-inside: avoid;
      break-inside: avoid;
      font-family: var(--font-family-mono);
      contain: layout style;
    }
    
    /* Blockquotes */
    .education-page blockquote {
      page-break-inside: avoid;
      break-inside: avoid;
      margin-inline-start: var(--spacing-4); /* Logical property */
      padding-inline-start: var(--spacing-4);
      border-inline-start: var(--border-width-thick) solid var(--color-gray-200);
    }
    
    /* Tables */
    .education-page table {
      page-break-inside: avoid;
      break-inside: avoid;
      border-collapse: collapse;
      width: 100%;
    }
    
    /* Images - print optimization */
    .education-page img {
      max-width: 100%;
      height: auto;
      page-break-inside: avoid;
      break-inside: avoid;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      color-adjust: exact;
      image-rendering: -webkit-optimize-contrast; /* Better print quality */
      image-rendering: crisp-edges;
      contain: layout style paint;
    }
    
    /* Background colors - ensure rendering */
    .education-page [class*="bg-"],
    .education-page [style*="background"] {
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      color-adjust: exact;
    }
    
    /* Disable problematic CSS properties for html2canvas */
    .pdf-export-container * {
      transform: none !important;
      filter: none !important;
      backdrop-filter: none !important;
      mix-blend-mode: normal !important;
      will-change: auto !important;
      opacity: 1 !important;
      pointer-events: none !important; /* Prevent interaction during capture */
    }
    
    /* Restore pointer events for container */
    .pdf-export-container {
      pointer-events: auto !important;
    }
    
    /* Images - remove blend modes */
    .pdf-export-container img {
      mix-blend-mode: normal !important;
      image-rendering: auto;
    }
    
    /* Shadows - simplified for print */
    .pdf-export-container .shadow-sm,
    .pdf-export-container .shadow-md,
    .pdf-export-container .shadow-lg,
    .pdf-export-container .shadow-xl {
      box-shadow: var(--shadow-sm) !important;
    }
    
    /* Borders - ensure visibility */
    .pdf-export-container [class*="border"] {
      border-style: solid !important;
    }
    
    /* Rounded corners - consistent */
    .pdf-export-container [class*="rounded"] {
      border-radius: var(--border-radius-md) !important;
    }
    
    /* Flexbox - ensure proper rendering */
    .pdf-export-container .flex {
      display: flex !important;
    }
    
    .pdf-export-container .flex-col {
      flex-direction: column !important;
    }
    
    .pdf-export-container .flex-1 {
      flex: 1 1 0% !important;
    }
    
    .pdf-export-container .shrink-0 {
      flex-shrink: 0 !important;
    }
    
    /* Grid */
    .pdf-export-container .grid {
      display: grid !important;
    }
    
    /* Disable animations and transitions */
    .pdf-export-container *,
    .pdf-export-container *::before,
    .pdf-export-container *::after {
      animation: none !important;
      transition: none !important;
    }
    
    /* Accessibility - ensure proper contrast */
    .pdf-export-container {
      /* WCAG 2.1 AA compliance */
      color-contrast: auto;
    }
    
    /* Print media query - final optimizations */
    @media print {
      .education-page {
        page-break-after: always;
        break-after: page;
      }
      
      .education-page:last-child {
        page-break-after: auto;
        break-after: auto;
      }
      
      /* Hide non-essential elements */
      .pdf-export-container [aria-hidden="true"] {
        display: none !important;
      }
    }
  `;
};

/**
 * Injects print CSS styles into the document head
 * Returns a cleanup function to remove the styles
 * 
 * @returns {() => void} Cleanup function to remove injected styles
 */
export const injectPrintCSS = (): (() => void) => {
  // Check if styles are already injected
  const existingStyle = document.getElementById('pdf-print-styles');
  if (existingStyle) {
    return () => {}; // Return no-op cleanup if already exists
  }

  // Create style element with proper attributes
  const styleElement = document.createElement('style');
  styleElement.id = 'pdf-print-styles';
  styleElement.setAttribute('data-pdf-export', 'true');
  styleElement.textContent = generatePrintCSS();

  // Inject into document head (before other styles for proper cascade)
  const head = document.head;
  const firstStyle = head.querySelector('style, link[rel="stylesheet"]');
  if (firstStyle) {
    head.insertBefore(styleElement, firstStyle);
  } else {
    head.appendChild(styleElement);
  }

  // Return cleanup function
  return () => {
    const style = document.getElementById('pdf-print-styles');
    if (style && style.parentNode) {
      style.parentNode.removeChild(style);
    }
  };
};
