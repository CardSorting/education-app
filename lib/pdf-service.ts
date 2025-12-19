import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

interface PDFExportOptions {
  title: string;
  elements: NodeListOf<Element>;
}

// Standard print page sizes (in mm)
const STANDARD_PAGE_SIZES = {
  A4: { width: 210, height: 297 }, // A4 portrait
  LETTER: { width: 215.9, height: 279.4 }, // US Letter portrait
};

// Use A4 as default (most common worldwide)
const PAGE_WIDTH_MM = STANDARD_PAGE_SIZES.A4.width;
const PAGE_HEIGHT_MM = STANDARD_PAGE_SIZES.A4.height;

// Printable margins (in mm) - standard margins for most printers
const MARGIN_TOP_MM = 10;
const MARGIN_BOTTOM_MM = 10;
const MARGIN_LEFT_MM = 10;
const MARGIN_RIGHT_MM = 10;

// Calculate printable area
const PRINTABLE_WIDTH_MM = PAGE_WIDTH_MM - MARGIN_LEFT_MM - MARGIN_RIGHT_MM;
const PRINTABLE_HEIGHT_MM = PAGE_HEIGHT_MM - MARGIN_TOP_MM - MARGIN_BOTTOM_MM;

// Convert mm to pixels (at 96 DPI)
const mmToPx = 3.779527559; // 1mm = 3.779527559px at 96 DPI
const pxToMm = 0.264583; // 1px = 0.264583mm at 96 DPI

// Calculate maximum content height in pixels that fits on one page
const MAX_CONTENT_HEIGHT_PX = PRINTABLE_HEIGHT_MM * mmToPx;

/**
 * Crops a canvas to extract a specific region
 */
const cropCanvas = (
  sourceCanvas: HTMLCanvasElement,
  x: number,
  y: number,
  width: number,
  height: number
): HTMLCanvasElement => {
  const croppedCanvas = document.createElement('canvas');
  croppedCanvas.width = width;
  croppedCanvas.height = height;
  
  const ctx = croppedCanvas.getContext('2d');
  if (ctx) {
    ctx.drawImage(
      sourceCanvas,
      x, y, width, height,
      0, 0, width, height
    );
  }
  
  return croppedCanvas;
};

export const generateMagazinePDF = async ({ title, elements }: PDFExportOptions): Promise<void> => {
  if (elements.length === 0) {
    console.warn('No pages found to export');
    alert('No pages found to export. Please generate some content first.');
    return;
  }

  console.log(`[PDF Export] Starting export of ${elements.length} content section(s)`);
  console.log(`[PDF Export] Using standard print size: ${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`);
  console.log(`[PDF Export] Printable area: ${PRINTABLE_WIDTH_MM}mm x ${PRINTABLE_HEIGHT_MM}mm`);
  
  let doc: jsPDF | null = null;
  
  // Print production settings - optimized for file size
  const PRINT_SCALE = 1.2; // Optimized for print production (115 DPI)
  const JPEG_QUALITY = 0.88; // High quality JPEG (88% quality)
  
  // Convert printable dimensions to pixels for content width
  const contentWidthPx = PRINTABLE_WIDTH_MM * mmToPx;
  const maxContentHeightPx = PRINTABLE_HEIGHT_MM * mmToPx;
  
  let totalImageSize = 0;
  let totalPdfPages = 0;
  
  // Process each content element
  for (let i = 0; i < elements.length; i++) {
    console.log(`[PDF Export] Processing content section ${i + 1} of ${elements.length}...`);
    const pageElement = elements[i] as HTMLElement;
    
    // Scroll element into view to ensure it's fully rendered
    pageElement.scrollIntoView({ behavior: 'instant', block: 'start' });
    await new Promise(resolve => setTimeout(resolve, 300));
    
    // Get actual dimensions
    const elementWidth = pageElement.offsetWidth || 800;
    const elementHeight = pageElement.scrollHeight;
    
    console.log(`[PDF Export] Section ${i + 1} dimensions: ${elementWidth}x${elementHeight}px`);
    
    // Calculate how many PDF pages we need for this content
    const contentFitsOnOnePage = elementHeight <= maxContentHeightPx;
    
    if (contentFitsOnOnePage) {
      // Content fits on one page - capture it directly
      console.log(`[PDF Export] Section ${i + 1} fits on one PDF page`);
      
      const canvas = await html2canvas(pageElement, {
        scale: PRINT_SCALE,
        useCORS: true,
        logging: false,
        allowTaint: false,
        backgroundColor: '#ffffff',
        windowWidth: elementWidth,
        windowHeight: elementHeight,
        removeContainer: false,
        imageTimeout: 15000,
        onclone: (clonedDoc) => {
          const clonedElement = clonedDoc.querySelector('.education-page');
          if (clonedElement) {
            const hiddenElements = clonedElement.querySelectorAll('[style*="display: none"], [style*="visibility: hidden"]');
            hiddenElements.forEach(el => el.remove());
          }
        },
      });
      
      // Scale the image to fit printable area while maintaining aspect ratio
      const canvasWidthPx = canvas.width / PRINT_SCALE;
      const canvasHeightPx = canvas.height / PRINT_SCALE;
      
      // Calculate scaling to fit printable area
      const widthScale = PRINTABLE_WIDTH_MM / (canvasWidthPx * pxToMm);
      const heightScale = PRINTABLE_HEIGHT_MM / (canvasHeightPx * pxToMm);
      const scale = Math.min(widthScale, heightScale, 1); // Don't scale up
      
      const scaledWidthMm = canvasWidthPx * pxToMm * scale;
      const scaledHeightMm = canvasHeightPx * pxToMm * scale;
      
      // Center the content on the page
      const xOffset = (PAGE_WIDTH_MM - scaledWidthMm) / 2;
      const yOffset = (PAGE_HEIGHT_MM - scaledHeightMm) / 2;
      
      const imgData = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
      const imageSizeKB = imgData.length / 1024;
      totalImageSize += imageSizeKB;
      
      if (!doc) {
        doc = new jsPDF({
          orientation: 'portrait',
          unit: 'mm',
          format: [PAGE_WIDTH_MM, PAGE_HEIGHT_MM],
        });
      } else {
        doc.addPage([PAGE_WIDTH_MM, PAGE_HEIGHT_MM], 'portrait');
      }
      
      doc.addImage(imgData, 'JPEG', xOffset, yOffset, scaledWidthMm, scaledHeightMm);
      totalPdfPages++;
      
      console.log(`[PDF Export] Section ${i + 1} → PDF page ${totalPdfPages} (${imageSizeKB.toFixed(2)} KB)`);
      
    } else {
      // Content is too tall - capture full element then split canvas into pages
      console.log(`[PDF Export] Section ${i + 1} is too tall. Capturing full content and splitting into multiple PDF pages...`);
      
      // Capture the entire element once
      const fullCanvas = await html2canvas(pageElement, {
        scale: PRINT_SCALE,
        useCORS: true,
        logging: false,
        allowTaint: false,
        backgroundColor: '#ffffff',
        windowWidth: elementWidth,
        windowHeight: elementHeight,
        removeContainer: false,
        imageTimeout: 15000,
        onclone: (clonedDoc) => {
          const clonedElement = clonedDoc.querySelector('.education-page');
          if (clonedElement) {
            const hiddenElements = clonedElement.querySelectorAll('[style*="display: none"], [style*="visibility: hidden"]');
            hiddenElements.forEach(el => el.remove());
          }
        },
      });
      
      // Calculate dimensions in scaled pixels
      const scaledWidth = fullCanvas.width;
      const scaledHeight = fullCanvas.height;
      const chunkHeightScaled = maxContentHeightPx * PRINT_SCALE;
      
      // Split the canvas into chunks
      let currentY = 0;
      let pageNum = 0;
      
      while (currentY < scaledHeight) {
        const remainingHeight = scaledHeight - currentY;
        const chunkHeight = Math.min(remainingHeight, chunkHeightScaled);
        
        console.log(`[PDF Export] Section ${i + 1}, chunk ${pageNum + 1}: cropping canvas from ${currentY}px, height ${chunkHeight}px`);
        
        // Crop the canvas to this chunk
        const chunkCanvas = cropCanvas(fullCanvas, 0, currentY, scaledWidth, chunkHeight);
        
        // Convert to printable dimensions
        const chunkWidthPx = chunkCanvas.width / PRINT_SCALE;
        const chunkHeightPx = chunkCanvas.height / PRINT_SCALE;
        
        // Scale to fit printable area
        const widthScale = PRINTABLE_WIDTH_MM / (chunkWidthPx * pxToMm);
        const heightScale = PRINTABLE_HEIGHT_MM / (chunkHeightPx * pxToMm);
        const scale = Math.min(widthScale, heightScale, 1);
        
        const scaledWidthMm = chunkWidthPx * pxToMm * scale;
        const scaledHeightMm = chunkHeightPx * pxToMm * scale;
        
        // Center the content on the page
        const xOffset = (PAGE_WIDTH_MM - scaledWidthMm) / 2;
        const yOffset = (PAGE_HEIGHT_MM - scaledHeightMm) / 2;
        
        const imgData = chunkCanvas.toDataURL('image/jpeg', JPEG_QUALITY);
        const imageSizeKB = imgData.length / 1024;
        totalImageSize += imageSizeKB;
        
        if (!doc) {
          doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: [PAGE_WIDTH_MM, PAGE_HEIGHT_MM],
          });
        } else {
          doc.addPage([PAGE_WIDTH_MM, PAGE_HEIGHT_MM], 'portrait');
        }
        
        doc.addImage(imgData, 'JPEG', xOffset, yOffset, scaledWidthMm, scaledHeightMm);
        totalPdfPages++;
        pageNum++;
        
        console.log(`[PDF Export] Section ${i + 1}, chunk ${pageNum} → PDF page ${totalPdfPages} (${imageSizeKB.toFixed(2)} KB)`);
        
        // Move to next chunk
        currentY += chunkHeightScaled;
      }
    }
  }

  if (doc) {
    const safeTitle = title.replace(/\s+/g, '-').toLowerCase() || 'education';
    const totalSizeMB = (totalImageSize / 1024).toFixed(2);
    const avgSizeKB = (totalImageSize / totalPdfPages).toFixed(2);
    
    console.log(`[PDF Export] Export complete!`);
    console.log(`[PDF Export] Total PDF pages: ${totalPdfPages}`);
    console.log(`[PDF Export] Total image data: ${totalSizeMB} MB (avg ${avgSizeKB} KB per page)`);
    console.log(`[PDF Export] Settings: Scale ${PRINT_SCALE}x, JPEG Quality ${(JPEG_QUALITY * 100).toFixed(0)}%`);
    console.log(`[PDF Export] Page size: ${PAGE_WIDTH_MM}mm x ${PAGE_HEIGHT_MM}mm (A4)`);
    console.log(`[PDF Export] Saving as ${safeTitle}.pdf`);
    
    doc.save(`${safeTitle}.pdf`);
  } else {
    throw new Error('Failed to create PDF document');
  }
};

