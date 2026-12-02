import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import type { Lang } from '../types';

interface NewYearCountdownProps {
  lang: Lang;
  title: string;
  subtitle: string;
  daysLabel: string;
  hoursLabel: string;
  minutesLabel: string;
  secondsLabel: string;
}

const LOCALE_BY_LANGUAGE: Record<Lang, string> = {
  uz: 'uz-UZ',
  ru: 'ru-RU',
  en: 'en-US',
};

export function NewYearCountdown({
  lang,
  title,
  subtitle,
  daysLabel,
  hoursLabel,
  minutesLabel,
  secondsLabel,
}: NewYearCountdownProps) {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const locale = LOCALE_BY_LANGUAGE[lang];
  const nextNewYear = new Date(now.getFullYear() + 1, 0, 1);
  const remaining = Math.max(0, nextNewYear.getTime() - now.getTime());
  const days = Math.floor(remaining / 86_400_000);
  const hours = Math.floor((remaining % 86_400_000) / 3_600_000);
  const minutes = Math.floor((remaining % 3_600_000) / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  const dateLabel = String(nextNewYear.getFullYear());

  return (
    <section
      aria-labelledby="new-year-countdown-title"
      className="relative isolate overflow-hidden rounded-[22px] border border-amber-200/25 bg-[#17120f]/90 p-5 text-white shadow-[0_18px_42px_rgba(22,14,5,0.22)] sm:p-6"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_100%_0%,rgba(238,184,79,0.2),transparent_48%),linear-gradient(130deg,rgba(113,46,24,0.25),transparent_55%)]"
      />
      <div className="relative">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-200/25 bg-amber-200/10 text-amber-200">
            <Sparkles className="new-year-countdown-sparkle" size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="new-year-countdown-title" className="font-display text-lg font-bold tracking-tight sm:text-xl">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-amber-100/75 sm:text-sm">{subtitle}</p>
          </div>
        </div>

        <div
          role="timer"
          aria-live="off"
          aria-label={`${days.toLocaleString(locale)} ${daysLabel}, ${hours.toLocaleString(locale)} ${hoursLabel}, ${minutes.toLocaleString(locale)} ${minutesLabel}, ${seconds.toLocaleString(locale)} ${secondsLabel}`}
          className="mt-5 grid grid-cols-4 gap-1.5 sm:gap-3"
        >
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] px-1.5 py-3 sm:px-4 sm:py-3.5">
            <p key={days} className="new-year-countdown-number font-mono-num text-2xl font-bold leading-none text-amber-200 sm:text-4xl">
              {days.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-medium text-white/70 sm:text-xs">{daysLabel}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] px-1.5 py-3 sm:px-4 sm:py-3.5">
            <p key={hours} className="new-year-countdown-number font-mono-num text-2xl font-bold leading-none text-amber-200 sm:text-4xl">
              {hours.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-medium text-white/70 sm:text-xs">{hoursLabel}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] px-1.5 py-3 sm:px-4 sm:py-3.5">
            <p key={minutes} className="new-year-countdown-number font-mono-num text-2xl font-bold leading-none text-amber-200 sm:text-4xl">
              {minutes.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-medium text-white/70 sm:text-xs">{minutesLabel}</p>
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.055] px-1.5 py-3 sm:px-4 sm:py-3.5">
            <p key={seconds} className="new-year-countdown-number font-mono-num text-2xl font-bold leading-none text-amber-200 sm:text-4xl">
              {seconds.toLocaleString(locale, { minimumIntegerDigits: 2, useGrouping: false })}
            </p>
            <p className="mt-2 text-[10px] font-medium text-white/70 sm:text-xs">{secondsLabel}</p>
          </div>
        </div>

        <p className="mt-3 text-right text-[11px] text-white/50">{dateLabel}</p>
      </div>
    </section>
  );
}
