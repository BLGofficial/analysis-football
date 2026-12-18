"use client";

import * as React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { CalendarDays, ChevronLeft, ChevronRight, MapPin } from "lucide-react";
import type { Swiper as SwiperInstance } from "swiper";
import { Autoplay, EffectCoverflow, Navigation, Pagination } from "swiper/modules";
import { Swiper, SwiperSlide } from "swiper/react";

import "swiper/css";
import "swiper/css/effect-coverflow";
import "swiper/css/pagination";
import "swiper/css/navigation";

import { Button } from "@/components/ui/button";
import {
  KICKOFF_DATE_TIME,
  KICKOFF_TIME,
  LeagueLogo,
  LocalTime,
  MatchStatusBadge,
  TeamEmblem,
  describeStatus,
} from "@/components/ui/match-parts";
import { hasScore, isInPlay } from "@/lib/football/status";
import { cn } from "@/lib/utils";
import type { FootballMatch } from "@/types/football";

export interface FootballMatchCarouselProps {
  matches: FootballMatch[];
  onSelectMatch?: (match: FootballMatch) => void;
  /** Applied only with 4+ matches: with fewer, centered coverflow has nothing to wrap into and jumps. */
  loop?: boolean;
  /** Ignored when the user prefers reduced motion. */
  autoplay?: boolean;
  autoplayDelayMs?: number;
  className?: string;
}

/** Height of the carousel including pagination; loading and empty states reuse it to avoid layout shift. */
export const CAROUSEL_HEIGHT_CLASS = "h-[22rem]";

function scoreLabel(match: FootballMatch): string {
  return hasScore(match.status) ? `${match.score.home ?? 0}–${match.score.away ?? 0}` : "versus";
}

function MatchCard({ match, onActivate, onFocus }: { match: FootballMatch; onActivate: (e: React.MouseEvent) => void; onFocus: () => void }) {
  const live = isInPlay(match.status);
  const showScore = hasScore(match.status);
  const label = `${match.homeTeam.name} ${scoreLabel(match)} ${match.awayTeam.name}. ${match.league}. ${describeStatus(match)}. Open match details`;

  return (
    <button
      type="button"
      onClick={onActivate}
      onFocus={onFocus}
      aria-label={label}
      className={cn(
        "group flex h-[18rem] w-full flex-col rounded-2xl border bg-card p-4 text-left text-card-foreground shadow-[0_1px_0_0_rgb(255_255_255/0.04)_inset]",
        "outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        live && "border-primary/25",
      )}
    >
      <span className="flex items-center gap-2">
        <LeagueLogo src={match.leagueLogoUrl} className="size-5" />
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-muted-foreground">{match.league}</span>
        <MatchStatusBadge match={match} />
      </span>

      <span className="grid flex-1 grid-cols-[1fr_auto_1fr] items-center gap-2 py-3">
        <span className="flex min-w-0 flex-col items-center gap-2 text-center">
          <TeamEmblem src={match.homeTeam.emblemUrl} className="size-12" />
          <span className="line-clamp-2 text-sm leading-tight font-semibold" title={match.homeTeam.name}>
            {match.homeTeam.shortName}
          </span>
        </span>

        <span className="flex min-w-[5.5rem] flex-col items-center">
          {showScore ? (
            <span
              aria-hidden
              className={cn(
                "font-display text-6xl leading-none font-bold tracking-tight tabular-nums",
                live ? "text-primary" : "text-foreground",
              )}
            >
              {match.score.home ?? 0}
              <span className="px-1 text-muted-foreground/60">–</span>
              {match.score.away ?? 0}
            </span>
          ) : (
            <>
              <span aria-hidden className="font-display text-sm font-semibold tracking-wide text-muted-foreground">
                VS
              </span>
              <LocalTime iso={match.kickoffIso} options={KICKOFF_TIME} className="font-display text-4xl leading-none font-bold tabular-nums" />
            </>
          )}
        </span>

        <span className="flex min-w-0 flex-col items-center gap-2 text-center">
          <TeamEmblem src={match.awayTeam.emblemUrl} className="size-12" />
          <span className="line-clamp-2 text-sm leading-tight font-semibold" title={match.awayTeam.name}>
            {match.awayTeam.shortName}
          </span>
        </span>
      </span>

      <span className="flex flex-col gap-1 border-t pt-3 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <CalendarDays aria-hidden className="size-3.5 shrink-0" />
          <LocalTime iso={match.kickoffIso} options={KICKOFF_DATE_TIME} className="truncate" />
        </span>
        {match.round && <span className="truncate pl-5">{match.round}</span>}
        {match.venue && (
          <span className="flex items-center gap-1.5">
            <MapPin aria-hidden className="size-3.5 shrink-0" />
            <span className="truncate">{match.venue}</span>
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * Coverflow carousel of match cards (Swiper EffectCoverflow, Autoplay, Pagination, Navigation).
 * Activating a card calls `onSelectMatch`; a swipe or drag never does.
 */
export function FootballMatchCarousel({
  matches,
  onSelectMatch,
  loop = true,
  autoplay = true,
  autoplayDelayMs = 4_500,
  className,
}: FootballMatchCarouselProps) {
  const reduceMotion = useReducedMotion() ?? false;
  const swiperRef = React.useRef<SwiperInstance | null>(null);
  // State, not refs: Swiper's Navigation binds once both buttons exist, and render can't read refs.
  const [prevEl, setPrevEl] = React.useState<HTMLButtonElement | null>(null);
  const [nextEl, setNextEl] = React.useState<HTMLButtonElement | null>(null);

  const loopEnabled = loop && matches.length >= 4;
  const autoplayEnabled = autoplay && !reduceMotion && matches.length > 1;

  const activate = (match: FootballMatch) => (event: React.MouseEvent) => {
    // Swiper only stops a post-drag click from propagating while a transition is still running,
    // so check its own drag flag too. Keyboard clicks (detail 0) never follow a drag.
    const swiper = swiperRef.current;
    if (event.detail !== 0 && (event.defaultPrevented || swiper?.allowClick === false)) return;
    onSelectMatch?.(match);
  };

  const focusSlide = (index: number) => {
    const swiper = swiperRef.current;
    if (!swiper || swiper.destroyed) return;
    if (swiper.realIndex !== index) swiper.slideToLoop(index);
    // Tabbing to an off-screen card scrolls Swiper's overflow-hidden box natively; reset it so
    // Swiper's own transform remains the only offset.
    requestAnimationFrame(() => {
      if (!swiper.destroyed) swiper.el.scrollLeft = 0;
    });
  };

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className={cn("relative", CAROUSEL_HEIGHT_CLASS, className)}
      onFocusCapture={() => swiperRef.current?.autoplay?.pause()}
      onBlurCapture={() => swiperRef.current?.autoplay?.resume()}
    >
      <Swiper
        key={loopEnabled ? "loop" : "no-loop"}
        modules={[EffectCoverflow, Autoplay, Pagination, Navigation]}
        effect="coverflow"
        grabCursor
        centeredSlides
        slidesPerView="auto"
        spaceBetween={0}
        speed={reduceMotion ? 0 : 550}
        loop={loopEnabled}
        preventClicks={true}
        preventClicksPropagation={true}
        coverflowEffect={{ rotate: 0, stretch: 0, depth: 140, modifier: 1.4, scale: 0.92, slideShadows: false }}
        autoplay={autoplayEnabled ? { delay: autoplayDelayMs, disableOnInteraction: false, pauseOnMouseEnter: true } : false}
        pagination={{ clickable: true, dynamicBullets: matches.length > 7 }}
        navigation={{ prevEl, nextEl }}
        onSwiper={(swiper) => {
          swiperRef.current = swiper;
        }}
        className={cn(
          "h-full w-full px-0! pt-5! pb-10!",
          "[--swiper-pagination-bottom:0.75rem] [--swiper-pagination-bullet-horizontal-gap:5px] [--swiper-pagination-bullet-size:7px]",
          "[--swiper-pagination-color:var(--primary)] [--swiper-pagination-bullet-inactive-color:var(--muted-foreground)] [--swiper-pagination-bullet-inactive-opacity:0.35]",
        )}
      >
        {matches.map((match, index) => (
          <SwiperSlide key={match.id} className="h-auto! w-[min(19rem,82vw)]!">
            <MatchCard match={match} onActivate={activate(match)} onFocus={() => focusSlide(index)} />
          </SwiperSlide>
        ))}
      </Swiper>

      <Button
        ref={setPrevEl}
        variant="outline"
        size="icon"
        aria-label="Previous match"
        className="absolute top-[calc(50%-1rem)] left-1 z-10 hidden -translate-y-1/2 rounded-full bg-background/80 backdrop-blur disabled:opacity-30 sm:inline-flex"
      >
        <ChevronLeft aria-hidden />
      </Button>
      <Button
        ref={setNextEl}
        variant="outline"
        size="icon"
        aria-label="Next match"
        className="absolute top-[calc(50%-1rem)] right-1 z-10 hidden -translate-y-1/2 rounded-full bg-background/80 backdrop-blur disabled:opacity-30 sm:inline-flex"
      >
        <ChevronRight aria-hidden />
      </Button>
    </motion.div>
  );
}
