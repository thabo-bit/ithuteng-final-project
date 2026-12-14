import React, { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Video } from 'lucide-react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Lesson, Subject } from '../types/lms';
import { formatVideoEmbed } from '../services/firestoreService';
import { getApiBaseUrl, resolveMediaAssetUrl } from '../lib/apiClient';

function canSafelyFetchPdfCover(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, typeof window !== 'undefined' ? window.location.origin : 'https://localhost');
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtu.be' ||
      host === 'facebook.com' ||
      host.endsWith('.facebook.com') ||
      host === 'fb.watch'
    ) {
      return false;
    }
    if (typeof window !== 'undefined' && parsed.origin === window.location.origin) {
      return true;
    }
    const apiBase = getApiBaseUrl();
    if (apiBase && parsed.origin === new URL(apiBase).origin) {
      return true;
    }
    if (
      (host.endsWith('.supabase.co') || host.endsWith('.supabase.in')) &&
      parsed.pathname.includes('/storage/v1/object/')
    ) {
      return true;
    }
    return parsed.pathname.toLowerCase().endsWith('.pdf');
  } catch {
    return false;
  }
}

if (typeof window !== 'undefined' && GlobalWorkerOptions.workerSrc !== pdfWorkerUrl) {
  GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
}

const pdfThumbnailCache = new Map<string, string>();

const FORMAT_LABELS: Record<string, string> = {
  pdf: 'PDF Document',
  past_paper: 'Past Exam Paper',
  worksheet: 'Worksheet',
  revision_guide: 'Revision Guide',
  slides: 'Presentation Slides',
  word: 'Word Document',
  lesson: 'Study Notes',
  image: 'Visual Guide',
  video: 'Video Lesson',
};

const COVER_ACCENT_BAR: Record<string, string> = {
  pdf: 'bg-[#2457A6]',
  past_paper: 'bg-[#B45309]',
  worksheet: 'bg-[#25A89A]',
  revision_guide: 'bg-[#0D9488]',
  slides: 'bg-[#334155]',
  word: 'bg-[#1D4ED8]',
  lesson: 'bg-[#2457A6]',
};

interface LessonMediaShowcaseProps {
  lesson: Lesson;
  subject?: Subject;
  hasVideo: boolean;
  hasPdf: boolean;
  onOpenLesson: (lesson: Lesson) => void;
}

export function LessonMediaShowcase({
  lesson,
  subject,
  hasVideo,
  hasPdf,
  onOpenLesson,
}: LessonMediaShowcaseProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const resolvedFileUrl = resolveMediaAssetUrl(lesson.fileUrl);
  const fileUrlVideoEmbed =
    !lesson.videoUrl && resolvedFileUrl ? formatVideoEmbed(resolvedFileUrl) : null;
  const treatsFileUrlAsVideo = Boolean(
    fileUrlVideoEmbed &&
      (fileUrlVideoEmbed.platform === 'youtube' ||
        fileUrlVideoEmbed.platform === 'facebook' ||
        fileUrlVideoEmbed.directVideoUrl)
  );
  const effectiveHasVideo = hasVideo || treatsFileUrlAsVideo;

  const [pdfThumbUrl, setPdfThumbUrl] = useState<string | null>(() =>
    resolvedFileUrl ? pdfThumbnailCache.get(resolvedFileUrl) ?? null : null
  );

  const isImageFile =
    !effectiveHasVideo &&
    Boolean(resolvedFileUrl) &&
    (lesson.materialType === 'image' ||
      /\.(png|jpg|jpeg|webp|gif)(\?|$)/i.test(`${resolvedFileUrl || ''} ${lesson.fileName || ''}`));

  const shouldRenderPdfCover =
    !effectiveHasVideo &&
    !isImageFile &&
    hasPdf &&
    canSafelyFetchPdfCover(resolvedFileUrl);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedFileUrl]);

  useEffect(() => {
    if (!shouldRenderPdfCover || !resolvedFileUrl) {
      setPdfThumbUrl(null);
      return;
    }
    const cached = pdfThumbnailCache.get(resolvedFileUrl);
    if (cached) {
      setPdfThumbUrl(cached);
      return;
    }
    setPdfThumbUrl(null);
  }, [shouldRenderPdfCover, resolvedFileUrl]);

  useEffect(() => {
    if (!shouldRenderPdfCover) return;
    const node = containerRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setIsVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [shouldRenderPdfCover, lesson.id]);

  useEffect(() => {
    if (!shouldRenderPdfCover || !isVisible || !resolvedFileUrl) return;
    const fileUrl = resolvedFileUrl;
    if (pdfThumbnailCache.has(fileUrl)) {
      setPdfThumbUrl(pdfThumbnailCache.get(fileUrl) ?? null);
      return;
    }

    let cancelled = false;
    let loadingTask: ReturnType<typeof getDocument> | null = null;

    const renderCover = async () => {
      try {
        loadingTask = getDocument({
          url: fileUrl,
          disableAutoFetch: true,
          disableStream: true,
        });
        const pdf = await loadingTask.promise;
        if (cancelled) return;

        const page = await pdf.getPage(1);
        if (cancelled) return;

        const baseViewport = page.getViewport({ scale: 1 });
        const targetWidth = 360;
        const scale = Math.min(2, Math.max(0.5, targetWidth / Math.max(1, baseViewport.width)));
        const viewport = page.getViewport({ scale });

        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        await page.render({ canvasContext: ctx, viewport, canvas }).promise;
        if (cancelled) return;

        const dataUrl = canvas.toDataURL('image/jpeg', 0.88);
        pdfThumbnailCache.set(fileUrl, dataUrl);
        setPdfThumbUrl(dataUrl);
        pdf.cleanup();
      } catch {
        // Silently keep the editorial CAPS document cover page fallback
      }
    };

    void renderCover();

    return () => {
      cancelled = true;
      if (loadingTask) {
        void loadingTask.destroy();
      }
    };
  }, [shouldRenderPdfCover, isVisible, resolvedFileUrl]);

  // 1. Direct Video Lesson Showcase (playable directly in card)
  if (effectiveHasVideo) {
    const rawVideoCandidate = resolveMediaAssetUrl(lesson.videoUrl) || resolvedFileUrl;
    const embed = formatVideoEmbed(rawVideoCandidate);
    return (
      <div className="aspect-[4/3] sm:aspect-[16/10] w-full bg-slate-950 border-b border-slate-100 overflow-hidden relative">
        {embed.directVideoUrl ? (
          <video
            src={embed.directVideoUrl}
            controls
            playsInline
            preload="metadata"
            className="w-full h-full object-contain bg-black"
          />
        ) : embed.embedUrl ? (
          <iframe
            src={embed.embedUrl}
            title={lesson.title}
            loading="lazy"
            className="w-full h-full border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center px-5 text-center text-white gap-2.5 bg-gradient-to-br from-[#1B263B] to-[#0F172A]">
            <Video className="w-8 h-8 text-[#FFC857]" />
            <p className="text-xs font-medium text-slate-200 line-clamp-2 max-w-[240px]">
              {lesson.title}
            </p>
            {rawVideoCandidate && (
              <a
                href={rawVideoCandidate}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition-colors"
              >
                <span>Open Video Link</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}
      </div>
    );
  }

  // 2. Image Resource Showcase
  if (isImageFile && resolvedFileUrl && !imgFailed) {
    return (
      <button
        type="button"
        onClick={() => onOpenLesson(lesson)}
        className="aspect-[4/3] sm:aspect-[16/10] w-full bg-[#EEF2F7] border-b border-slate-100 overflow-hidden block cursor-pointer group focus:outline-none"
      >
        <img
          src={resolvedFileUrl}
          alt={lesson.fileName || lesson.title}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      </button>
    );
  }

  // 3. Document / PDF Cover Page Showcase (E-Commerce Book / Study Pack Stage)
  const formatText = hasPdf
    ? 'PDF Document'
    : FORMAT_LABELS[lesson.materialType] ?? 'Study Material';
  const topBarClass = hasPdf
    ? COVER_ACCENT_BAR.pdf
    : COVER_ACCENT_BAR[lesson.materialType] ?? 'bg-[#2457A6]';
  const previewExcerpt = (lesson.description || lesson.content || '').trim();

  return (
    <div
      ref={containerRef}
      onClick={() => onOpenLesson(lesson)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenLesson(lesson);
        }
      }}
      aria-label={`Preview ${lesson.title}`}
      className="aspect-[4/3] sm:aspect-[16/10] w-full bg-[#EEF2F7] border-b border-slate-100 p-2 sm:p-3.5 flex items-center justify-center overflow-hidden cursor-pointer group select-none"
    >
      <div className="h-full aspect-[210/297] max-w-full bg-white rounded-[4px] border border-slate-200/90 shadow-[0_8px_20px_-6px_rgba(15,23,42,0.18)] overflow-hidden relative transition-transform duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_12px_24px_-6px_rgba(15,23,42,0.22)]">
        {pdfThumbUrl ? (
          <img
            src={pdfThumbUrl}
            alt={`${lesson.title} cover page`}
            className="w-full h-full object-cover object-top bg-white"
          />
        ) : (
          <div className="w-full h-full flex flex-col justify-between bg-white">
            {/* Editorial Document Cover Page */}
            <div>
              <div className={`h-1 sm:h-1.5 w-full ${topBarClass}`} />
              <div className="px-2 sm:px-3 pt-1.5 sm:pt-2.5 pb-1 sm:pb-2 border-b border-slate-100 flex items-center justify-between gap-1 text-[6.5px] sm:text-[8px] font-semibold tracking-wider uppercase text-slate-400">
                <span className="truncate text-[#26334A]">
                  {subject?.code ? `CAPS · ${subject.code}` : 'ITHUTENG CAPS'}
                </span>
                <span className="shrink-0">{lesson.grade}</span>
              </div>

              <div className="px-2 sm:px-3 pt-1.5 sm:pt-2.5 space-y-1 sm:space-y-1.5 text-left">
                <p className="text-[6.5px] sm:text-[8px] font-semibold uppercase tracking-wider text-[#2457A6] truncate">
                  {subject?.name || 'Study Resource'}
                </p>
                <h4 className="font-display font-bold text-[9px] sm:text-[11px] leading-[1.2] sm:leading-[1.25] text-[#1E293B] line-clamp-3">
                  {lesson.title}
                </h4>
                {(lesson.topic || lesson.moduleTitle) && (
                  <p className="hidden sm:line-clamp-2 text-[8.5px] font-medium text-slate-500 leading-tight">
                    {lesson.topic || lesson.moduleTitle}
                  </p>
                )}

                <div className="pt-1 border-t border-slate-100 space-y-1">
                  {previewExcerpt ? (
                    <p className="text-[6.5px] sm:text-[7.5px] leading-[1.3] sm:leading-[1.35] text-slate-500 line-clamp-2 sm:line-clamp-3">
                      {previewExcerpt}
                    </p>
                  ) : (
                    <>
                      <div className="h-1 w-full rounded-full bg-slate-100" />
                      <div className="h-1 w-4/5 rounded-full bg-slate-100" />
                      <div className="h-1 w-3/5 rounded-full bg-slate-100" />
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="px-2 sm:px-3 py-1 sm:py-2 bg-slate-50/90 border-t border-slate-100 flex items-center justify-between gap-1">
              <span className="inline-flex items-center gap-1 text-[6.5px] sm:text-[7.5px] font-semibold uppercase tracking-wide text-[#26334A] truncate">
                <FileText className="w-2 sm:w-2.5 h-2 sm:h-2.5 text-[#2457A6] shrink-0" />
                <span className="truncate">{formatText}</span>
              </span>
              <span className="hidden sm:inline text-[7.5px] font-medium text-slate-400 shrink-0">
                {lesson.term || 'Term 1'}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
