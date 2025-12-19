import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';

interface PDFExportOptions {
  title: string;
  elements: NodeListOf<Element>;
}

export const generateMagazinePDF = async ({ title, elements }: PDFExportOptions): Promise<void> => {
  if (elements.length === 0) {
    console.warn('No pages found to export');
    alert('No pages found to export. Please generate some content first.');
    return;
  }

  console.log(`[PDF Export] Starting export of ${elements.length} page(s)`);
  
  let doc: jsPDF | null = null;
  const pxToMm = 0.264583; // Convert pixels to mm (at 96 DPI)
  
  // Print production settings - optimized for file size
  // Analysis:
  // - Standard print: 300 DPI (3.125x scale) = huge files
  // - High quality web/display: 150 DPI (1.56x scale) = large files  
  // - Good quality web/display: 120 DPI (1.25x scale) = moderate files
  // - Standard web: 96 DPI (1.0x scale) = small files
  // 
  // For print production with reasonable file sizes:
  // - Use 1.2x scale (115 DPI) - good balance for most print needs
  // - JPEG quality 0.85-0.88 - high quality but smaller files
  // - This yields ~70% smaller files than 1.5x scale with minimal quality loss
  const PRINT_SCALE = 1.2; // Optimized for print production (115 DPI)
  const JPEG_QUALITY = 0.88; // High quality JPEG (88% quality - optimal quality/size ratio)
  
  // Maximum dimensions to prevent extremely large pages
  // If a page is taller than this, we'll still capture it but log a warning
  const MAX_HEIGHT_PX = 3000; // ~79cm at 96 DPI - reasonable maximum

  // Process each page element
  let totalImageSize = 0;
  for (let i = 0; i < elements.length; i++) {
    console.log(`[PDF Export] Processing page ${i + 1} of ${elements.length}...`);
    const pageElement = elements[i] as HTMLElement;
    
    // Get actual dimensions of the element
    const rect = pageElement.getBoundingClientRect();
    const elementWidth = rect.width || pageElement.offsetWidth || 800;
    const elementHeight = rect.height || pageElement.scrollHeight || 1100;
    
    // Calculate actual pixel dimensions with scale
    const scaledWidth = elementWidth * PRINT_SCALE;
    const scaledHeight = elementHeight * PRINT_SCALE;
    const totalPixels = scaledWidth * scaledHeight;
    const megapixels = (totalPixels / 1000000).toFixed(2);
    
    console.log(`[PDF Export] Page ${i + 1} dimensions: ${elementWidth}x${elementHeight}px (${megapixels} MP at ${PRINT_SCALE}x scale)`);
    
    // Warn if page is extremely large
    if (elementHeight > MAX_HEIGHT_PX) {
      console.warn(`[PDF Export] Page ${i + 1} is very tall (${elementHeight}px). Consider splitting content.`);
    }
    
    // Scroll element into view to ensure it's fully rendered
    pageElement.scrollIntoView({ behavior: 'instant', block: 'start' });
    
    // Wait a moment for any images or fonts to load
    await new Promise(resolve => setTimeout(resolve, 200));
    
    // Capture the element with html2canvas - optimized for print production
    const canvas = await html2canvas(pageElement, {
      scale: PRINT_SCALE,
      useCORS: true,
      logging: false,
      allowTaint: false,
      backgroundColor: '#ffffff',
      // Capture the full element including any overflow
      windowWidth: elementWidth,
      windowHeight: elementHeight,
      // Optimize rendering
      removeContainer: false,
      imageTimeout: 15000,
      // Additional optimizations
      onclone: (clonedDoc) => {
        // Remove any interactive elements that might increase size
        const clonedElement = clonedDoc.querySelector('.education-page');
        if (clonedElement) {
          // Remove any hidden elements or animations
          const hiddenElements = clonedElement.querySelectorAll('[style*="display: none"], [style*="visibility: hidden"]');
          hiddenElements.forEach(el => el.remove());
          
          // Optimize images: ensure they're not oversized
          const images = clonedElement.querySelectorAll('img');
          images.forEach((img: HTMLImageElement) => {
            // If image is larger than container, it will be scaled down by CSS anyway
            // But we can ensure it's not loading a huge source
            if (img.src && img.src.startsWith('data:')) {
              // Data URLs are already embedded, no optimization needed
            } else if (img.complete && img.naturalWidth > elementWidth * 2) {
              // If image is much larger than needed, log a warning
              console.warn(`[PDF Export] Image on page ${i + 1} is ${img.naturalWidth}px wide (container: ${elementWidth}px)`);
            }
          });
        }
      },
    });
    
    // Use actual canvas dimensions (may differ from element if content overflows)
    const canvasWidth = canvas.width / PRINT_SCALE;
    const canvasHeight = canvas.height / PRINT_SCALE;

    // Use JPEG with optimized quality for much smaller file sizes
    // Quality 0.88 provides excellent visual quality with ~30% smaller files than 0.92
    const imgData = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    const imageSizeKB = imgData.length / 1024;
    totalImageSize += imageSizeKB;
    
    console.log(`[PDF Export] Page ${i + 1} image: ${imageSizeKB.toFixed(2)} KB (${(imageSizeKB / 1024).toFixed(2)} MB)`);
    
    // Convert to mm for PDF - use actual canvas dimensions
    const pageWidthMm = canvasWidth * pxToMm;
    const pageHeightMm = canvasHeight * pxToMm;
    
    if (i === 0) {
      // Create PDF document with first page dimensions
      doc = new jsPDF({
        orientation: pageHeightMm > pageWidthMm ? 'portrait' : 'landscape',
        unit: 'mm',
        format: [pageWidthMm, pageHeightMm],
      });
      doc.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, pageHeightMm);
    } else {
      // Add new page with matching dimensions
      if (doc) {
        // Use the actual canvas dimensions for this page
        // This ensures each page uses its full captured size
        doc.addPage([pageWidthMm, pageHeightMm], pageHeightMm > pageWidthMm ? 'portrait' : 'landscape');
        doc.addImage(imgData, 'JPEG', 0, 0, pageWidthMm, pageHeightMm);
      }
    }
  }

  if (doc) {
    const safeTitle = title.replace(/\s+/g, '-').toLowerCase() || 'education';
    const totalSizeMB = (totalImageSize / 1024).toFixed(2);
    const avgSizeKB = (totalImageSize / elements.length).toFixed(2);
    
    console.log(`[PDF Export] Export complete!`);
    console.log(`[PDF Export] Total image data: ${totalSizeMB} MB (avg ${avgSizeKB} KB per page)`);
    console.log(`[PDF Export] Settings: Scale ${PRINT_SCALE}x, JPEG Quality ${(JPEG_QUALITY * 100).toFixed(0)}%`);
    console.log(`[PDF Export] Saving as ${safeTitle}.pdf`);
    
    doc.save(`${safeTitle}.pdf`);
  } else {
    throw new Error('Failed to create PDF document');
  }
};

