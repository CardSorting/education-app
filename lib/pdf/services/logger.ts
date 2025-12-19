/**
 * PDF Logger Service
 * Centralized logging for PDF export operations
 */

type LogLevel = 'info' | 'warn' | 'error';
type LogArgs = unknown[];

class PDFLoggerService {
  private static readonly PREFIX = '[PDF Export]';

  private static log(level: LogLevel, message: string, ...args: LogArgs): void {
    const formattedMessage = `${this.PREFIX} ${message}`;
    
    switch (level) {
      case 'info':
        console.log(formattedMessage, ...args);
        break;
      case 'warn':
        console.warn(formattedMessage, ...args);
        break;
      case 'error':
        console.error(formattedMessage, ...args);
        break;
    }
  }

  static info(message: string, ...args: LogArgs): void {
    this.log('info', message, ...args);
  }

  static warn(message: string, ...args: LogArgs): void {
    this.log('warn', message, ...args);
  }

  static error(message: string, ...args: LogArgs): void {
    this.log('error', message, ...args);
  }

  static sectionStart(sectionIndex: number, totalSections: number): void {
    this.info(`Processing content section ${sectionIndex + 1} of ${totalSections}...`);
  }

  static sectionDimensions(sectionIndex: number, width: number, height: number): void {
    this.info(`Section ${sectionIndex + 1} dimensions: ${width}x${height}px`);
  }

  static pageCreated(sectionIndex: number, pageNum: number, imageSizeKB: number): void {
    this.info(`Section ${sectionIndex + 1}, page ${pageNum} → PDF page (${imageSizeKB.toFixed(2)} KB)`);
  }

  static chunkCreated(sectionIndex: number, chunkNum: number, y: number, height: number): void {
    this.info(
      `Section ${sectionIndex + 1}, chunk ${chunkNum}: cropping from ${y}px, height ${height}px`
    );
  }

  static exportStart(totalSections: number, pageSize: string, printableArea: string): void {
    this.info(`Starting export of ${totalSections} content section(s)`);
    this.info(`Using standard print size: ${pageSize}`);
    this.info(`Printable area: ${printableArea}`);
  }

  static exportComplete(stats: {
    totalPages: number;
    totalSizeMB: string;
    averageSizeKB: number;
    scale: number;
    quality: number;
    pageSize: string;
    filename: string;
  }): void {
    this.info('Export complete!');
    this.info(`Total PDF pages: ${stats.totalPages}`);
    this.info(`Total image data: ${stats.totalSizeMB} MB (avg ${stats.averageSizeKB} KB per page)`);
    this.info(`Settings: Scale ${stats.scale}x, JPEG Quality ${stats.quality}%`);
    this.info(`Page size: ${stats.pageSize}`);
    this.info(`Saving as ${stats.filename}`);
  }
}

export default PDFLoggerService;

