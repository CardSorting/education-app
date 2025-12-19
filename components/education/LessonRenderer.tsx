
import React from 'react';
import ReactMarkdown from 'react-markdown';
import { EducationSection, EducationContentBlock } from '../../types';
import { calculateMaxPageHeight, calculateOptimalContentWidth } from '../../lib/pdf/page-splitter';
import { 
  BookOpen, 
  Activity, 
  Beaker, 
  HelpCircle, 
  GraduationCap, 
  Quote, 
  Code, 
  Image as ImageIcon, 
  Lightbulb, 
  History, 
  Calculator,
  BrainCircuit,
  ArrowRight,
  Info,
  Loader2
} from 'lucide-react';

interface LessonRendererProps {
  section: EducationSection;
  moduleTitle: string;
  isLoading?: boolean;
  isPdfExport?: boolean;
}

export const LessonRenderer: React.FC<LessonRendererProps> = ({ section, moduleTitle, isLoading, isPdfExport = false }) => {
  const imageUrl = section.generatedImageUrl;
  const isImageGenerating = section.isGeneratingImage;
  
  // Use calculated dimensions based on printable area to prevent cropping
  // Printable area: 190mm width, 277mm height at 96 DPI
  const PREVIEW_WIDTH = isPdfExport ? calculateOptimalContentWidth() : 800;
  const MAX_PAGE_HEIGHT = calculateMaxPageHeight(); // ~1047px for A4 with margins
  const PREVIEW_HEIGHT = isPdfExport ? MAX_PAGE_HEIGHT : 1100;
  
  // Calculate fixed element heights for better layout control
  const HEADER_HEIGHT = isPdfExport ? 180 : 250;
  const FOOTER_HEIGHT = 64;
  const IMAGE_AREA_HEIGHT = isPdfExport ? 320 : 450;
  const CONTENT_PADDING = isPdfExport ? 48 : 80; // pb-12 = 48px, pb-20 = 80px
  const MAX_CONTENT_HEIGHT = MAX_PAGE_HEIGHT - HEADER_HEIGHT - FOOTER_HEIGHT - IMAGE_AREA_HEIGHT - CONTENT_PADDING;
  
  // Custom Markdown Components for consistent styling - compact for PDF
  // Use solid color for highlighting to ensure it renders in PDF
  const MarkdownComponents = {
    p: ({children}: any) => <p className={`leading-relaxed text-gray-900 ${isPdfExport ? 'mb-2' : 'mb-4'}`}>{children}</p>,
    strong: ({children}: any) => <span className="font-bold text-black bg-yellow-200 px-1 rounded-sm">{children}</span>,
    ul: ({children}: any) => <ul className={`list-disc pl-5 text-gray-900 ${isPdfExport ? 'mb-3 space-y-1' : 'mb-6 space-y-2'}`}>{children}</ul>,
    ol: ({children}: any) => <ol className={`list-decimal pl-5 text-gray-900 ${isPdfExport ? 'mb-3 space-y-1' : 'mb-6 space-y-2'}`}>{children}</ol>,
    li: ({children}: any) => <li className={`leading-relaxed ${isPdfExport ? 'pl-1' : 'pl-1'}`}>{children}</li>,
    h1: ({children}: any) => <h3 className={`font-serif font-bold text-black border-b border-slate-100 pb-2 ${isPdfExport ? 'text-xl mb-2 mt-4' : 'text-2xl mb-4 mt-8'}`}>{children}</h3>,
    h2: ({children}: any) => <h4 className={`font-serif font-bold text-gray-800 ${isPdfExport ? 'text-lg mb-2 mt-4' : 'text-xl mb-3 mt-6'}`}>{children}</h4>,
    h3: ({children}: any) => <h5 className={`font-bold text-gray-800 ${isPdfExport ? 'text-base mb-1 mt-3' : 'text-lg mb-2 mt-4'}`}>{children}</h5>,
    blockquote: ({children}: any) => (
      <blockquote className={`border-l-4 border-blue-200 pl-4 italic text-gray-600 bg-slate-50 py-2 pr-2 rounded-r ${isPdfExport ? 'my-3' : 'my-6'}`}>
        {children}
      </blockquote>
    ),
    code: ({children}: any) => <code className={`bg-slate-100 px-1.5 py-0.5 rounded font-mono text-pink-600 ${isPdfExport ? 'text-xs' : 'text-sm'}`}>{children}</code>
  };

  const renderBlock = (block: EducationContentBlock, idx: number) => {
    switch (block.block_type) {
      case 'example':
        return (
          <div 
            key={idx} 
            className={`break-inside-avoid rounded-xl bg-blue-50/50 border border-blue-100 overflow-hidden shadow-sm shrink-0 ${isPdfExport ? 'my-4' : 'my-8'}`}
            data-block-type="example"
            data-block-index={idx}
          >
            <div className={`bg-blue-100/50 flex items-center gap-2 border-b border-blue-100 ${isPdfExport ? 'px-4 py-2' : 'px-6 py-3'}`}>
              <div className="bg-blue-500 text-white p-1 rounded-md">
                 <Lightbulb className="w-4 h-4" />
              </div>
              <span className="text-xs font-bold uppercase tracking-widest text-blue-700">Real World Application</span>
            </div>
            <div className={`text-gray-800 font-sans leading-relaxed ${isPdfExport ? 'p-4 text-sm' : 'p-6 text-[15px]'}`}>
              <ReactMarkdown components={MarkdownComponents}>{block.content}</ReactMarkdown>
            </div>
          </div>
        );
      
      case 'historical_context':
        return (
          <div 
            key={idx} 
            className={`break-inside-avoid rounded-xl bg-amber-50 border border-amber-100 overflow-hidden shadow-sm shrink-0 ${isPdfExport ? 'my-4' : 'my-8'}`}
            data-block-type="historical_context"
            data-block-index={idx}
          >
            <div className={`relative z-10 flex gap-5 ${isPdfExport ? 'p-4' : 'p-6'}`}>
              <div className="shrink-0 mt-1">
                 <div className={`bg-amber-200 text-amber-800 rounded-lg ${isPdfExport ? 'p-1.5' : 'p-2'}`}>
                    <History className={isPdfExport ? 'w-4 h-4' : 'w-5 h-5'} />
                 </div>
              </div>
              <div>
                <h4 className="text-xs font-bold uppercase tracking-widest text-amber-800 mb-2">Historical Context</h4>
                <div className={`text-amber-900/90 font-serif leading-relaxed italic ${isPdfExport ? 'text-sm' : 'text-[15px]'}`}>
                   <ReactMarkdown components={MarkdownComponents}>{block.content}</ReactMarkdown>
                </div>
              </div>
            </div>
          </div>
        );

      case 'code_snippet':
        return (
          <div 
            key={idx} 
            className={`break-inside-avoid rounded-lg bg-slate-900 border border-slate-800 overflow-hidden shadow-md shrink-0 ${isPdfExport ? 'my-4' : 'my-8'}`}
            data-block-type="code_snippet"
            data-block-index={idx}
          >
            <div className={`bg-slate-950 flex items-center justify-between border-b border-slate-800 ${isPdfExport ? 'px-3 py-1.5' : 'px-4 py-2'}`}>
              <div className="flex items-center gap-2">
                <Code className="w-3 h-3 text-emerald-400" />
                <span className="text-[10px] font-mono text-slate-400">Source Code</span>
              </div>
              <div className="flex gap-1.5">
                <div className="w-2.5 h-2.5 rounded-full bg-red-500/20" />
                <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/20" />
                <div className="w-2.5 h-2.5 rounded-full bg-green-500/20" />
              </div>
            </div>
            <div className={isPdfExport ? 'p-4 overflow-x-auto' : 'p-6 overflow-x-auto'}>
              <pre className={`font-mono text-emerald-50 leading-relaxed whitespace-pre-wrap ${isPdfExport ? 'text-xs' : 'text-sm'}`}>
                {block.content}
              </pre>
            </div>
          </div>
        );

      case 'formula':
        return (
          <div 
            key={idx} 
            className={`break-inside-avoid flex justify-center shrink-0 ${isPdfExport ? 'my-6' : 'my-10'}`}
            data-block-type="formula"
            data-block-index={idx}
          >
            <div className={`bg-white rounded-xl border-2 border-slate-100 shadow-[4px_4px_0px_rgba(0,0,0,0.05)] min-w-[70%] text-center relative group hover:border-blue-200 transition-colors ${isPdfExport ? 'px-8 py-6' : 'px-12 py-8'}`}>
               <div className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-white border border-slate-200 px-3 py-1 rounded-full text-[10px] font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
                  <Calculator className="w-3 h-3" /> Formula
               </div>
               <div className={`font-serif font-bold text-gray-900 tracking-wide ${isPdfExport ? 'text-xl' : 'text-2xl'}`}>
                 <ReactMarkdown components={MarkdownComponents}>{block.content}</ReactMarkdown>
               </div>
            </div>
          </div>
        );

      case 'critical_thinking':
        return (
          <div 
            key={idx} 
            className={`break-inside-avoid bg-emerald-50/30 rounded-xl border-l-4 border-emerald-500 shrink-0 ${isPdfExport ? 'my-4 p-4' : 'my-8 p-8'}`}
            data-block-type="critical_thinking"
            data-block-index={idx}
          >
             <h4 className="flex items-center gap-2 text-sm font-bold text-emerald-800 mb-3 uppercase tracking-wide">
                <BrainCircuit className="w-4 h-4" /> 
                Critical Analysis
             </h4>
             <div className={`text-gray-800 italic font-medium leading-relaxed ${isPdfExport ? 'text-sm' : 'text-[15px]'}`}>
               <ReactMarkdown components={MarkdownComponents}>{block.content}</ReactMarkdown>
             </div>
          </div>
        );

      case 'diagram_desc':
        return null; // Hidden, used for image gen only

      case 'theory':
      default:
        // Enhanced default text block with better typography - compact for PDF
        return (
          <div 
            key={idx} 
            className={`text-gray-900 text-left font-serif shrink-0 ${isPdfExport ? 'mb-4 text-[15px] leading-7' : 'mb-8 text-[17px] leading-8'}`}
            data-block-type="theory"
            data-block-index={idx}
          >
            <ReactMarkdown components={MarkdownComponents}>
                {block.content}
            </ReactMarkdown>
          </div>
        );
    }
  };

  const renderSimpleLoader = () => (
    <div className="h-[800px] flex flex-col items-center justify-center text-slate-400 gap-4">
       <Loader2 className="w-10 h-10 animate-spin text-blue-500" />
       <span className="text-sm font-medium uppercase tracking-widest">Constructing Lesson...</span>
    </div>
  );

  // If loading OR no content, show loader.
  const showLoader = isLoading || !section.content_blocks || section.content_blocks.length === 0;

  // CSS custom properties for consistent spacing and height management
  const pageStyles: React.CSSProperties = {
    width: `${PREVIEW_WIDTH}px`,
    minHeight: isPdfExport ? `${MAX_PAGE_HEIGHT}px` : `${PREVIEW_HEIGHT}px`,
    maxHeight: isPdfExport ? `${MAX_PAGE_HEIGHT}px` : 'none',
    height: 'auto',
    overflow: isPdfExport ? 'hidden' : 'visible',
    display: 'flex',
    flexDirection: 'column',
    // CSS custom properties for height calculations
    '--page-max-height': `${MAX_PAGE_HEIGHT}px`,
    '--header-height': `${HEADER_HEIGHT}px`,
    '--footer-height': `${FOOTER_HEIGHT}px`,
    '--image-area-height': `${IMAGE_AREA_HEIGHT}px`,
    '--content-max-height': `${MAX_CONTENT_HEIGHT}px`,
  } as React.CSSProperties;

  return (
    <div className="w-full flex justify-center mb-16">
      <article 
        className="education-page bg-white shadow-xl relative shrink-0 flex flex-col" 
        style={pageStyles}
        data-page-height={MAX_PAGE_HEIGHT}
        data-is-pdf-export={isPdfExport}
        role="article"
        aria-label={`${section.title} - ${moduleTitle}`}
        itemScope
        itemType="https://schema.org/Article"
        id={`section-${section.section_number}`}
      >
        {/* Header - Modern Academic - Compact for PDF */}
        <header 
          className={`px-14 bg-white shrink-0 ${isPdfExport ? 'pt-8 pb-6' : 'pt-16 pb-10'}`}
          data-section="header"
          style={isPdfExport ? { maxHeight: `${HEADER_HEIGHT}px`, overflow: 'hidden' } : undefined}
          role="banner"
        >
            <div className={`flex items-center gap-4 ${isPdfExport ? 'mb-4' : 'mb-8'}`} aria-hidden="true">
               <div className="h-px bg-slate-200 flex-1"></div>
               <span className="text-[11px] font-bold tracking-[0.25em] text-slate-400 uppercase">{moduleTitle}</span>
               <div className="h-px bg-slate-200 flex-1"></div>
            </div>
            
            <h1 
              className={`font-serif font-bold text-black leading-tight text-center tracking-tight ${isPdfExport ? 'text-3xl mb-4' : 'text-5xl mb-8'}`}
              itemProp="headline"
              id={`heading-${section.section_number}`}
            >
              {section.title}
            </h1>

            {section.learning_goal && (
              <div 
                className={`bg-slate-50/80 rounded-xl flex gap-5 items-start border border-slate-100 ${isPdfExport ? 'p-4' : 'p-6'}`}
                itemScope
                itemType="https://schema.org/LearningResource"
                role="region"
                aria-labelledby={`learning-goal-${section.section_number}`}
              >
                 <div className={`mt-1 bg-white rounded-lg shadow-sm text-slate-500 border border-slate-100 ${isPdfExport ? 'p-1.5' : 'p-2'}`} aria-hidden="true">
                    <GraduationCap className={isPdfExport ? 'w-4 h-4' : 'w-5 h-5'} />
                 </div>
                 <div>
                    <h3 
                      className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mb-2"
                      id={`learning-goal-${section.section_number}`}
                    >
                      Learning Objective
                    </h3>
                    <p 
                      className={`font-medium text-slate-700 leading-relaxed ${isPdfExport ? 'text-xs' : 'text-sm'}`}
                      itemProp="educationalUse"
                    >
                      {section.learning_goal}
                    </p>
                 </div>
              </div>
            )}
        </header>

        {/* Content Flow - Constrained height for PDF */}
        <div 
          className={`flex-1 px-14 ${isPdfExport ? 'pb-12' : 'pb-20'}`}
          data-section="content"
          style={isPdfExport ? { 
            maxHeight: `${MAX_CONTENT_HEIGHT}px`,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column'
          } : undefined}
        >
            
            {showLoader ? renderSimpleLoader() : (
              <>
                {/* Visual Anchor - Constrained for PDF */}
                <div 
                  className={isPdfExport ? 'mb-6 shrink-0' : 'mb-14'}
                  data-section="image"
                  style={isPdfExport ? { maxHeight: `${IMAGE_AREA_HEIGHT}px`, overflow: 'hidden' } : undefined}
                >
                  <figure 
                    className="w-full rounded-xl overflow-hidden bg-slate-50 border border-slate-100 shadow-sm group relative" 
                    role="figure" 
                    aria-label={`Figure ${section.section_number}.1: ${section.figure_caption || 'Illustrative Diagram'}`}
                    itemScope
                    itemType="https://schema.org/ImageObject"
                    id={`figure-${section.section_number}-1`}
                  >
                      {imageUrl ? (
                          <img 
                            src={imageUrl} 
                            className={`w-full h-auto object-contain ${isPdfExport ? 'max-h-[280px] p-4' : 'max-h-[500px] p-6'}`} 
                            alt={`Figure ${section.section_number}.1: ${section.figure_caption || 'Illustrative Diagram'}`}
                            loading="eager"
                            decoding="async"
                            style={isPdfExport ? { mixBlendMode: 'normal' } : undefined}
                            itemProp="image"
                            role="img"
                            aria-describedby={`figure-caption-${section.section_number}`}
                          />
                      ) : isImageGenerating ? (
                          <div className={`w-full flex flex-col items-center justify-center bg-slate-50 animate-pulse text-slate-400 ${isPdfExport ? 'h-48' : 'h-72'}`}>
                              <Beaker className={`mb-4 text-slate-300 animate-bounce ${isPdfExport ? 'w-8 h-8' : 'w-12 h-12'}`} />
                              <span className="text-xs uppercase tracking-widest font-bold">Researching Visuals...</span>
                          </div>
                      ) : (
                          // Subtle placeholder without text
                          <div className={`w-full flex items-center justify-center bg-slate-50/50 ${isPdfExport ? 'h-40' : 'h-64'}`}>
                              <ImageIcon className="w-8 h-8 text-slate-200" />
                          </div>
                      )}
                      
                      {/* Caption */}
                      <div className={`bg-white border-t border-slate-100 text-center ${isPdfExport ? 'p-2' : 'p-4'}`} style={isPdfExport ? { backgroundColor: '#ffffff', backdropFilter: 'none' } : undefined}>
                        <figcaption 
                          className={`font-medium text-slate-600 flex items-center justify-center gap-3 ${isPdfExport ? 'text-[10px]' : 'text-xs'}`}
                          id={`figure-caption-${section.section_number}`}
                          itemProp="caption"
                        >
                            <span className="font-bold text-slate-900 bg-slate-100 px-2 py-0.5 rounded" aria-label="Figure number">Fig {section.section_number}.1</span> 
                            {section.figure_caption || "Illustrative Diagram"}
                        </figcaption>
                      </div>
                  </figure>
                </div>

                {/* Main Content Stream - Scrollable if needed in preview, constrained in PDF */}
                <main 
                  className={isPdfExport ? 'mx-auto flex-1 overflow-hidden' : 'mx-auto'}
                  data-section="content-blocks"
                  role="main"
                  itemProp="articleBody"
                  aria-labelledby={`heading-${section.section_number}`}
                  style={isPdfExport ? {
                    // Content blocks get remaining space after image area
                    flex: '1 1 auto',
                    minHeight: 0, // Allow flexbox to shrink below content size
                    overflowY: 'hidden',
                    display: 'flex',
                    flexDirection: 'column'
                  } : undefined}
                >
                    {section.content_blocks && section.content_blocks.map((block, idx) => renderBlock(block, idx))}
                </main>

                {/* Assessment Section at Bottom - Compact for PDF */}
                {section.activities && section.activities.length > 0 && (
                    <section 
                      className={`border-t-2 border-slate-100 shrink-0 ${isPdfExport ? 'mt-8 pt-6' : 'mt-20 pt-12'}`}
                      data-section="activities"
                      role="region"
                      aria-label="Knowledge Check Activities"
                      itemScope
                      itemType="https://schema.org/Assessment"
                      id={`activities-${section.section_number}`}
                      style={isPdfExport ? { maxHeight: '200px', overflow: 'hidden' } : undefined}
                    >
                        <div className={`flex items-center justify-center gap-4 ${isPdfExport ? 'mb-6' : 'mb-10'}`}>
                            <div className="h-px bg-slate-200 w-16" aria-hidden="true"></div>
                            <h3 
                              className="text-sm font-bold text-slate-400 uppercase tracking-widest"
                              id={`activities-heading-${section.section_number}`}
                            >
                              Knowledge Check
                            </h3>
                            <div className="h-px bg-slate-200 w-16" aria-hidden="true"></div>
                        </div>
                        
                        <div className={`grid grid-cols-1 ${isPdfExport ? 'gap-3' : 'gap-6'}`} role="list" aria-labelledby={`activities-heading-${section.section_number}`}>
                            {section.activities.map((act, i) => (
                                <div 
                                  key={i} 
                                  className={`bg-white rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all hover:border-slate-300 group ${isPdfExport ? 'p-4' : 'p-8'}`}
                                  role="listitem"
                                  itemScope
                                  itemType="https://schema.org/Question"
                                >
                                    <div className="flex justify-between items-start mb-4">
                                       <div className="flex items-center gap-3">
                                          <span className="flex items-center justify-center w-6 h-6 rounded-full bg-slate-900 text-white text-xs font-bold">{i+1}</span>
                                          <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                                              {act.activity_type.replace('_', ' ')}
                                          </span>
                                       </div>
                                    </div>
                                    <p className={`text-gray-800 font-medium leading-relaxed ${isPdfExport ? 'text-sm mb-4 pl-9' : 'text-[15px] mb-6 pl-9'}`}>
                                        {act.instruction}
                                    </p>
                                    {act.solution_key && (
                                      <div className="ml-9 pt-4 border-t border-slate-50">
                                        <div className="text-[11px] text-slate-400 font-bold uppercase flex items-center gap-2 cursor-pointer hover:text-emerald-600 transition-colors">
                                          <HelpCircle className="w-3.5 h-3.5" /> 
                                          <span>Reveal Answer</span>
                                          <span className={`text-emerald-600 normal-case font-normal ${isPdfExport ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`}>
                                            — {act.solution_key}
                                          </span>
                                        </div>
                                      </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </section>
                )}
              </>
            )}
        </div>

        {/* Footer - Fixed height */}
        <footer 
          className="h-16 border-t border-slate-100 flex items-center justify-between px-14 bg-slate-50/50 text-slate-400 text-xs font-bold uppercase tracking-widest shrink-0 mt-auto"
          data-section="footer"
          style={{ height: `${FOOTER_HEIGHT}px`, flexShrink: 0 }}
          role="contentinfo"
          aria-label="Page footer"
        >
            <span itemProp="publisher" itemScope itemType="https://schema.org/Organization">
              <span itemProp="name">{moduleTitle}</span>
            </span>
            <span aria-label={`Section ${section.section_number}`}>{section.section_number}</span>
        </footer>
        
        {/* Hidden metadata for structured data */}
        <meta itemProp="datePublished" content={new Date().toISOString()} />
        <meta itemProp="dateModified" content={new Date().toISOString()} />
        {section.learning_goal && <meta itemProp="description" content={section.learning_goal} />}
      </article>
    </div>
  );
};

