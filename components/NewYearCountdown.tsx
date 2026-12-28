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
      className="clay-card relative isolate overflow-hidden rounded-[28px] p-5 sm:p-6"
    >
      <div className="relative">
        <div className="flex items-center gap-3">
          <span className="clay-icon-gold flex h-11 w-11 shrink-0 items-center justify-center rounded-[15px]">
            <Sparkles className="new-year-countdown-sparkle" size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h2 id="new-year-countdown-title" className="font-display text-lg font-extrabold tracking-tight text-[var(--ink)] sm:text-xl">
              {title}
            </h2>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)] sm:text-[13px]">{subtitle}</p>
          </div>
        </div>

        <div
          role="timer"
          aria-live="off"
          aria-label={`${days.toLocaleString(locale)} ${daysLabel}, ${hours.toLocaleString(locale)} ${hoursLabel}, ${minutes.toLocaleString(locale)} ${minutesLabel}, ${seconds.toLocaleString(locale)} ${secondsLabel}`}
          className="mt-4 grid grid-cols-4 gap-1.5 sm:gap-3"
        >
          <div className="clay-inset rounded-[18px] px-1.5 py-3 text-center sm:px-4">
            <p key={days} className="new-year-countdown-number font-mono-num text-[22px] font-bold leading-none text-[var(--accent)] sm:text-[30px]">
              {days.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-semibold text-[var(--ink-muted)] sm:text-[11px]">{daysLabel}</p>
          </div>
          <div className="clay-inset rounded-[18px] px-1.5 py-3 text-center sm:px-4">
            <p key={hours} className="new-year-countdown-number font-mono-num text-[22px] font-bold leading-none text-[var(--accent)] sm:text-[30px]">
              {hours.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-semibold text-[var(--ink-muted)] sm:text-[11px]">{hoursLabel}</p>
          </div>
          <div className="clay-inset rounded-[18px] px-1.5 py-3 text-center sm:px-4">
            <p key={minutes} className="new-year-countdown-number font-mono-num text-[22px] font-bold leading-none text-[var(--accent)] sm:text-[30px]">
              {minutes.toLocaleString(locale)}
            </p>
            <p className="mt-2 text-[10px] font-semibold text-[var(--ink-muted)] sm:text-[11px]">{minutesLabel}</p>
          </div>
          <div className="clay-inset rounded-[18px] px-1.5 py-3 text-center sm:px-4">
            <p key={seconds} className="new-year-countdown-number font-mono-num text-[22px] font-bold leading-none text-[var(--accent)] sm:text-[30px]">
              {seconds.toLocaleString(locale, { minimumIntegerDigits: 2, useGrouping: false })}
            </p>
            <p className="mt-2 text-[10px] font-semibold text-[var(--ink-muted)] sm:text-[11px]">{secondsLabel}</p>
          </div>
        </div>

        <p className="mt-3 text-right text-[11px] font-semibold text-[var(--ink-muted)]">{dateLabel}</p>
      </div>
    </section>
  );
}
