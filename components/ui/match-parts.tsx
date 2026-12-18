"use client";

import * as React from "react";
import { Shield, Trophy } from "lucide-react";

import { cn } from "@/lib/utils";
import type { FootballMatch } from "@/types/football";

const subscribeNever = () => () => {};

/**
 * False during the server render and the hydration pass, true afterwards. Locale- and
 * timezone-dependent text waits for it so server and client HTML can't disagree.
 */
export function useHydrated(): boolean {
  return React.useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
}

export const KICKOFF_TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit" };
export const KICKOFF_DATE_TIME: Intl.DateTimeFormatOptions = {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
};
export const CLOCK_TIME: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", second: "2-digit" };

/**
 * `<time>` in the viewer's locale and time zone once hydrated; UTC with an explicit suffix before that,
 * so the first paint is correct, just not localized.
 */
export function LocalTime({ iso, options, className }: { iso: string; options: Intl.DateTimeFormatOptions; className?: string }) {
  const hydrated = useHydrated();
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const text = hydrated
    ? new Intl.DateTimeFormat(undefined, options).format(date)
    : `${new Intl.DateTimeFormat("en-GB", { ...options, timeZone: "UTC" }).format(date)} UTC`;
  return (
    <time dateTime={iso} className={className}>
      {text}
    </time>
  );
}

/**
 * Remote image that swaps to a fallback icon when the URL is missing or fails. Plain `<img>` on purpose:
 * emblems are tiny PNGs from media.api-sports.io, and next/image would add an optimizer hop plus a
 * remotePatterns entry without a visible gain.
 */
function RemoteMark({ src, fallback: Fallback, className, imgClassName }: { src: string | null; fallback: typeof Shield; className?: string; imgClassName?: string }) {
  const [failedSrc, setFailedSrc] = React.useState<string | null>(null);
  // An image that failed before hydration never fires onError on the client; catch it on mount instead.
  const checkLoaded = React.useCallback(
    (img: HTMLImageElement | null) => {
      if (img?.complete && img.naturalWidth === 0 && src) setFailedSrc(src);
    },
    [src],
  );

  if (!src || failedSrc === src) {
    return (
      <span aria-hidden className={cn("grid shrink-0 place-items-center rounded-full bg-muted text-muted-foreground", className)}>
        <Fallback className="size-1/2" strokeWidth={1.75} />
      </span>
    );
  }
  return (
    <span aria-hidden className={cn("grid shrink-0 place-items-center", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- see RemoteMark's comment */}
      <img
        ref={checkLoaded}
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailedSrc(src)}
        className={cn("size-full object-contain", imgClassName)}
      />
    </span>
  );
}

/** Team emblem with a Shield fallback. Decorative: the team name is always rendered beside it. */
export function TeamEmblem({ src, className }: { src: string | null; className?: string }) {
  return <RemoteMark src={src} fallback={Shield} className={className} />;
}

/** Competition logo with a Trophy fallback. Decorative: the league name is rendered beside it. */
export function LeagueLogo({ src, className }: { src: string | null; className?: string }) {
  return <RemoteMark src={src} fallback={Trophy} className={className} imgClassName="dark:brightness-110" />;
}

const STATIC_LABEL = { UPCOMING: "Upcoming", FT: "Full-time", POSTPONED: "Postponed" } as const;

/** Plain-language status for screen readers and aria-labels. */
export function describeStatus(match: Pick<FootballMatch, "status" | "minute">): string {
  if (match.status === "HT") return "Half-time";
  if (match.status === "LIVE") return match.minute != null ? `Live, minute ${match.minute}` : "Live";
  return STATIC_LABEL[match.status];
}

/** Pulsing emerald pill while in play (minute or HT); a quiet outline badge otherwise. */
export function MatchStatusBadge({ match, className }: { match: Pick<FootballMatch, "status" | "minute">; className?: string }) {
  if (match.status === "LIVE" || match.status === "HT") {
    const label = match.status === "HT" ? "HT" : match.minute != null ? `${match.minute}'` : "Live";
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 rounded-full bg-live/12 px-2 py-0.5 text-xs font-semibold text-live tabular-nums",
          className,
        )}
      >
        <span aria-hidden className="relative flex size-2">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-live opacity-60 motion-reduce:animate-none" />
          <span className="relative inline-flex size-2 rounded-full bg-live" />
        </span>
        <span className="sr-only">{describeStatus(match)}</span>
        <span aria-hidden>{label}</span>
      </span>
    );
  }
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium text-muted-foreground", className)}>
      {STATIC_LABEL[match.status]}
    </span>
  );
}
