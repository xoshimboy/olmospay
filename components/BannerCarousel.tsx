import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, ArrowRight, Gamepad2, Sparkles, TrendingUp, Star, Zap, Send } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import type { I18nDict } from '../data/i18n';

interface BannerCarouselProps {
  t: I18nDict;
  customMedia?: Record<string, string>;
  onSelectGame: (gameId: string) => void;
}

const SLIDE_THEMES = [
  { icon: Gamepad2, subIcon: Star },
  { icon: Sparkles, subIcon: Star },
  { icon: TrendingUp, subIcon: Send },
];

export function BannerCarousel({ t, customMedia = {}, onSelectGame }: BannerCarouselProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [failedImages, setFailedImages] = useState<Record<number, boolean>>({});
  const slides = t.banners;

  useEffect(() => {
    setFailedImages({});
  }, [customMedia]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % slides.length);
    }, 5500);
    return () => window.clearInterval(id);
  }, [slides.length]);

  const current = slides[activeIndex] || slides[0];
  const customKey = `banner-${activeIndex + 1}`;
  const customImgSrc = customMedia[customKey] || customMedia[current.gameId];
  const imgFailed = Boolean(failedImages[activeIndex]);
  const hasArtwork = Boolean(customImgSrc) && !imgFailed;
  const theme = SLIDE_THEMES[activeIndex % SLIDE_THEMES.length];
  const SlideIcon = theme.icon;
  const SubIcon = theme.subIcon;

  return (
    <section
      aria-label="Featured promotions"
      className="clay-card relative overflow-hidden rounded-[30px] p-5 sm:p-6"
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <motion.div
            key={current.gameId + activeIndex}
            initial={{ opacity: 0.25, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="flex items-center gap-2">
              <span className="clay-icon-accent flex h-8 w-8 shrink-0 items-center justify-center rounded-[11px] sm:hidden">
                <SlideIcon size={16} aria-hidden="true" />
              </span>
              <p className="text-[11px] font-bold tracking-wide text-[var(--accent)]">
                {current.kicker}
              </p>
            </div>
            <h2 className="mt-2 font-display text-[19px] font-extrabold leading-snug text-[var(--ink)] sm:text-[23px] [text-wrap:balance]">
              {current.title}
            </h2>
            <p className="mt-1.5 line-clamp-2 max-w-lg text-[13px] leading-relaxed text-[var(--ink-muted)]">
              {current.desc}
            </p>
          </motion.div>

          <div className="mt-4 flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectGame(current.gameId)}
              className="clay-btn-primary inline-flex min-h-[43px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-5 text-[13px] font-bold cursor-pointer"
            >
              <span>{current.cta}</span>
              <ArrowRight size={15} aria-hidden="true" />
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Previous banner"
                onClick={() => setActiveIndex((prev) => (prev - 1 + slides.length) % slides.length)}
                className="clay-btn flex h-10 w-10 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronLeft size={17} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Next banner"
                onClick={() => setActiveIndex((prev) => (prev + 1) % slides.length)}
                className="clay-btn flex h-10 w-10 items-center justify-center rounded-full cursor-pointer"
              >
                <ChevronRight size={17} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Clay illustration stack / custom artwork */}
        <div className="relative hidden h-[126px] w-[132px] shrink-0 sm:block" aria-hidden="true">
          {hasArtwork ? (
            <div className="clay-icon absolute inset-0 overflow-hidden rounded-[28px]">
              <AnimatePresence mode="wait">
                <motion.img
                  key={customImgSrc}
                  src={customImgSrc}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setFailedImages((prev) => ({ ...prev, [activeIndex]: true }))}
                  initial={{ opacity: 0, scale: 0.94 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.97 }}
                  transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full w-full object-cover object-center"
                />
              </AnimatePresence>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeIndex}
                initial={{ opacity: 0, scale: 0.92, rotate: -3 }}
                animate={{ opacity: 1, scale: 1, rotate: 0 }}
                exit={{ opacity: 0, scale: 0.94 }}
                transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                className="absolute inset-0"
              >
                <div className="clay-icon-accent absolute right-0 top-0 flex h-[94px] w-[94px] rotate-3 items-center justify-center rounded-[30px]">
                  <SlideIcon size={40} />
                </div>
                <div className="clay-icon-gold absolute bottom-0 left-0 flex h-[62px] w-[62px] -rotate-6 items-center justify-center rounded-[21px]">
                  <SubIcon size={26} />
                </div>
                <div className="clay-icon absolute bottom-2 right-3 flex h-[42px] w-[42px] items-center justify-center rounded-[15px] text-[var(--accent)]">
                  <Zap size={20} />
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </div>
      </div>

      <div className="mt-2 flex items-center gap-1.5" role="tablist" aria-label="Banner slides">
        {slides.map((slide, idx) => {
          const isCurrent = idx === activeIndex;
          return (
            <button
              key={slide.gameId + idx}
              type="button"
              role="tab"
              aria-selected={isCurrent}
              aria-label={`Slide ${idx + 1}: ${slide.title}`}
              onClick={() => setActiveIndex(idx)}
              className="cursor-pointer px-1 py-2 focus:outline-none group"
            >
              <span
                className={`block h-2 rounded-full transition-all duration-300 ${
                  isCurrent
                    ? 'w-6 bg-[var(--accent)] shadow-[0_2px_5px_rgba(53,121,246,0.4)]'
                    : 'w-2 bg-[#a9b5d6] shadow-[inset_1px_1px_2px_rgba(110,128,180,0.45)] group-hover:bg-[#8f9cc4]'
                }`}
              />
            </button>
          );
        })}
      </div>
    </section>
  );
}
