import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AudioWaveform, Cpu, FlaskConical, Moon, Sun } from 'lucide-react';
import { LinguaLogo } from '@/components/lingua-logo';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

interface TopNavProps {
  activePage: 'home' | 'testing';
}

const NAV_ITEMS = [
  { id: 'home' as const, href: '/', label: 'Transkripsi', icon: AudioWaveform },
  { id: 'testing' as const, href: '/testing', label: 'Ruang uji', icon: FlaskConical },
];

const SPRING_NAV = { type: 'spring' as const, stiffness: 420, damping: 32 };

export function TopNav({ activePage }: TopNavProps) {
  const { isDark, toggleTheme } = useTheme();
  const [hoveredTab, setHoveredTab] = React.useState<'home' | 'testing' | null>(null);

  return (
    <motion.header
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="sticky top-0 z-30 border-b border-border/60 bg-background/65 backdrop-blur-xl"
    >
      <div className="flex h-15 w-full items-center justify-between gap-2 px-3 sm:gap-3 sm:px-8">
        <a
          href="/"
          className="group inline-flex shrink-0 items-center gap-2.5 text-[15px] font-semibold tracking-[-0.02em] text-foreground no-underline"
        >
          <LinguaLogo className="h-7 w-7 sm:h-8 sm:w-8" />
          <span>
            lingua<span className="text-signal">.</span>
          </span>
        </a>

        {/* Clean icon + text navigation with spring hover highlight & active underline */}
        <nav
          aria-label="Navigasi utama"
          onMouseLeave={() => setHoveredTab(null)}
          className="flex shrink-0 items-center gap-0.5 sm:gap-2"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activePage === item.id;
            const isHighlighted = hoveredTab ? hoveredTab === item.id : false;

            return (
              <motion.a
                key={item.id}
                href={item.href}
                aria-current={isActive ? 'page' : undefined}
                onMouseEnter={() => setHoveredTab(item.id)}
                onFocus={() => setHoveredTab(item.id)}
                onBlur={() => setHoveredTab(null)}
                whileTap={{ scale: 0.96 }}
                className={cn(
                  'group relative inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium no-underline transition-colors sm:gap-2 sm:px-3.5 sm:text-sm',
                  isActive ? 'text-foreground' : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {isHighlighted ? (
                  <motion.span
                    layoutId="nav-hover-bg"
                    transition={SPRING_NAV}
                    className="pointer-events-none absolute inset-0 rounded-lg bg-muted/80"
                  />
                ) : null}

                <Icon
                  className={cn(
                    'relative z-10 h-3.5 w-3.5 shrink-0 transition-transform duration-200 group-hover:scale-110 sm:h-4 sm:w-4',
                    isActive
                      ? 'text-signal'
                      : 'text-muted-foreground transition-colors group-hover:text-foreground',
                  )}
                  aria-hidden="true"
                />
                <span className="relative z-10">{item.label}</span>

                {isActive ? (
                  <motion.span
                    layoutId="nav-active-underline"
                    initial={{ scaleX: 0.4, opacity: 0 }}
                    animate={{ scaleX: 1, opacity: 1 }}
                    transition={SPRING_NAV}
                    className="pointer-events-none absolute right-2 -bottom-[13px] left-2 h-[2px] rounded-full bg-signal shadow-[0_0_10px_var(--accent-signal)] sm:right-2.5 sm:left-2.5"
                  />
                ) : null}
              </motion.a>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-border bg-card/80 px-2.5 py-1 text-[11px] font-medium text-muted-foreground backdrop-blur-md sm:inline-flex">
            <Cpu className="h-3.5 w-3.5 text-signal" aria-hidden="true" />
            <span>Whisper lokal</span>
          </span>
          <motion.button
            type="button"
            whileHover={{ scale: 1.06 }}
            whileTap={{ scale: 0.93 }}
            onClick={toggleTheme}
            aria-pressed={isDark}
            aria-label={isDark ? 'Ubah ke tema terang' : 'Ubah ke tema gelap'}
            title={isDark ? 'Tema terang' : 'Tema gelap'}
            className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-control-border/80 bg-card/90 text-foreground transition-colors hover:bg-muted"
          >
            <AnimatePresence mode="wait" initial={false}>
              {isDark ? (
                <motion.span
                  key="sun"
                  initial={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.2 }}
                  className="inline-flex"
                >
                  <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                </motion.span>
              ) : (
                <motion.span
                  key="moon"
                  initial={{ rotate: 60, opacity: 0, scale: 0.7 }}
                  animate={{ rotate: 0, opacity: 1, scale: 1 }}
                  exit={{ rotate: -60, opacity: 0, scale: 0.7 }}
                  transition={{ duration: 0.2 }}
                  className="inline-flex"
                >
                  <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                </motion.span>
              )}
            </AnimatePresence>
          </motion.button>
        </div>
      </div>
    </motion.header>
  );
}
