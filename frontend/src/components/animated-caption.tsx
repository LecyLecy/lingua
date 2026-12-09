import * as React from 'react';
import { useReducedMotion } from 'motion/react';
import { cn } from '@/lib/utils';

interface AnimatedCaptionProps {
  text: string;
  lang?: string;
  showCaret?: boolean;
  className?: string;
}

interface CaretState {
  x: number;
  y: number;
  h: number;
}

export function AnimatedCaption({
  text,
  lang,
  showCaret = false,
  className,
}: AnimatedCaptionProps) {
  const prefersReducedMotion = Boolean(useReducedMotion());
  const containerRef = React.useRef<HTMLParagraphElement | null>(null);
  const lastWordRef = React.useRef<HTMLSpanElement | null>(null);
  const prevWordsRef = React.useRef<string[]>([]);

  const words = React.useMemo(() => text.trim().split(/\s+/).filter(Boolean), [text]);

  const [visibleCount, setVisibleCount] = React.useState<number>(() =>
    prefersReducedMotion ? words.length : Math.min(1, words.length),
  );
  const [caret, setCaret] = React.useState<CaretState | null>(null);

  // Sync visibleCount cleanly when text resets or changes prefix
  React.useEffect(() => {
    const prev = prevWordsRef.current;
    let commonPrefix = 0;
    while (
      commonPrefix < prev.length &&
      commonPrefix < words.length &&
      prev[commonPrefix] === words[commonPrefix]
    ) {
      commonPrefix++;
    }
    prevWordsRef.current = words;

    if (prefersReducedMotion) {
      setVisibleCount(words.length);
      return;
    }

    if (words.length === 0) {
      setVisibleCount(0);
      return;
    }

    if (commonPrefix < prev.length) {
      setVisibleCount(Math.min(Math.max(commonPrefix, 1), words.length));
    } else if (visibleCount === 0) {
      setVisibleCount(1);
    }
  }, [words, prefersReducedMotion, visibleCount]);

  // Progressive word-by-word streaming queue so caret always tracks the actual visible edge
  React.useEffect(() => {
    if (prefersReducedMotion) {
      if (visibleCount !== words.length) setVisibleCount(words.length);
      return;
    }
    if (visibleCount >= words.length) return;

    const remaining = words.length - visibleCount;
    const stepMs = remaining > 10 ? Math.max(18, Math.floor(340 / remaining)) : 36;
    const timer = window.setTimeout(() => {
      setVisibleCount((count) => Math.min(words.length, count + 1));
    }, stepMs);

    return () => window.clearTimeout(timer);
  }, [visibleCount, words.length, prefersReducedMotion]);

  const displayedCount = prefersReducedMotion
    ? words.length
    : Math.min(visibleCount, words.length);
  const visibleWords = React.useMemo(
    () => words.slice(0, displayedCount),
    [words, displayedCount],
  );

  // Measure caret in layout coordinates (offsetLeft/offsetTop ignore translateY animation and scrollTop)
  const measureCaret = React.useCallback(() => {
    const container = containerRef.current;
    const lastWord = lastWordRef.current;
    if (!showCaret || !container || !lastWord) {
      setCaret(null);
      return;
    }

    const rawX = lastWord.offsetLeft + lastWord.offsetWidth + 5;
    const maxX = Math.max(0, container.clientWidth - 4);
    const x = Math.round(Math.min(rawX, maxX));
    const h = Math.max(14, Math.round(lastWord.offsetHeight * 0.72));
    const y = Math.round(lastWord.offsetTop + (lastWord.offsetHeight - h) / 2);

    setCaret((prev) => {
      if (prev && prev.x === x && prev.y === y && prev.h === h) return prev;
      return { x, y, h };
    });
  }, [showCaret]);

  React.useLayoutEffect(() => {
    measureCaret();
  }, [measureCaret, visibleWords]);

  React.useEffect(() => {
    const container = containerRef.current;
    if (!container || !showCaret) return;

    const observer = new ResizeObserver(() => {
      measureCaret();
    });
    observer.observe(container);

    let active = true;
    document.fonts?.ready?.then(() => {
      if (active) measureCaret();
    });

    return () => {
      active = false;
      observer.disconnect();
    };
  }, [measureCaret, showCaret]);

  // Smooth auto-scroll when text grows past viewport
  React.useEffect(() => {
    const el = containerRef.current;
    if (el && el.scrollHeight > el.clientHeight + 4) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: prefersReducedMotion ? 'auto' : 'smooth',
      });
    }
  }, [displayedCount, prefersReducedMotion]);

  return (
    <p
      ref={containerRef}
      lang={lang}
      aria-live="polite"
      className={cn('relative overflow-x-hidden overflow-y-auto pb-2 pr-3', className)}
    >
      {visibleWords.map((word, index) => {
        const isLast = index === visibleWords.length - 1;
        return (
          <React.Fragment key={`${index}-${word}`}>
            {index > 0 ? ' ' : null}
            <span
              ref={isLast ? lastWordRef : undefined}
              className={prefersReducedMotion ? 'inline-block' : 'caption-word'}
            >
              {word}
            </span>
          </React.Fragment>
        );
      })}

      {showCaret && caret ? (
        <span
          aria-hidden="true"
          style={{
            transform: `translate3d(${caret.x}px, ${caret.y}px, 0)`,
            height: `${caret.h}px`,
          }}
          className="pointer-events-none absolute top-0 left-0 block w-[2px]"
        >
          <span className="live-caret block h-full w-full rounded-full bg-signal" />
        </span>
      ) : null}
    </p>
  );
}
