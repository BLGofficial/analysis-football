"use client";

import * as React from "react";
import { CircleAlert, RefreshCw, Timer } from "lucide-react";

import { Button } from "@/components/ui/button";
import { CAROUSEL_HEIGHT_CLASS, FootballMatchCarousel } from "@/components/ui/football-match-carousel";
import { MatchDetailSheet } from "@/components/ui/match-detail-sheet";
import { CLOCK_TIME, LocalTime } from "@/components/ui/match-parts";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getJson, type ClientError } from "@/lib/football/browser-fetch";
import { isInPlay } from "@/lib/football/status";
import { cn } from "@/lib/utils";
import type { FootballMatch, MatchesResponse } from "@/types/football";

export interface LiveMatchesSectionProps {
  /**
   * Refresh interval while any match is live or at half-time. 60 s by default; 25–30 s suits paid
   * plans, but each refresh can cost two upstream requests when the server cache is cold.
   */
  livePollMs?: number;
  /** Refresh interval when nothing is in play. */
  idlePollMs?: number;
  className?: string;
}

type Filter = "all" | "live" | "upcoming" | "finished";

const FILTERS: { value: Filter; label: string; empty: string; test: (m: FootballMatch) => boolean }[] = [
  { value: "all", label: "All", empty: "No live or upcoming matches right now.", test: () => true },
  { value: "live", label: "Live", empty: "No matches in play right now.", test: (m) => isInPlay(m.status) },
  { value: "upcoming", label: "Upcoming", empty: "No upcoming matches in this list.", test: (m) => m.status === "UPCOMING" },
  { value: "finished", label: "Finished", empty: "No finished matches in this list.", test: (m) => m.status === "FT" },
];

const isMatchesResponse = (body: unknown): body is MatchesResponse =>
  !!body && typeof body === "object" && Array.isArray((body as MatchesResponse).matches) && typeof (body as MatchesResponse).updatedAt === "string";

/** Delay before retrying when nothing has loaded yet: shorter than idle polling so a cold start recovers quickly. */
const FIRST_LOAD_RETRY_MS = 20_000;

function CarouselSkeleton() {
  return (
    <div aria-hidden className={cn("relative flex items-start justify-center gap-4 overflow-hidden pt-5", CAROUSEL_HEIGHT_CLASS)}>
      {[0.35, 1, 0.35].map((opacity, i) => (
        <div
          key={i}
          style={{ opacity }}
          className={cn("flex h-[18rem] w-[min(19rem,82vw)] shrink-0 flex-col gap-4 rounded-2xl border bg-card p-4", i !== 1 && "scale-[0.92]")}
        >
          <div className="flex items-center gap-2">
            <div className="size-5 animate-pulse rounded-full bg-muted" />
            <div className="h-3 w-28 animate-pulse rounded bg-muted" />
          </div>
          <div className="grid flex-1 grid-cols-3 items-center gap-2">
            <div className="mx-auto size-12 animate-pulse rounded-full bg-muted" />
            <div className="mx-auto h-12 w-20 animate-pulse rounded-lg bg-muted" />
            <div className="mx-auto size-12 animate-pulse rounded-full bg-muted" />
          </div>
          <div className="flex flex-col gap-2 border-t pt-3">
            <div className="h-3 w-32 animate-pulse rounded bg-muted" />
            <div className="h-3 w-24 animate-pulse rounded bg-muted" />
          </div>
        </div>
      ))}
    </div>
  );
}

function CenteredState({ children }: { children: React.ReactNode }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed px-6 text-center", CAROUSEL_HEIGHT_CLASS)}>
      {children}
    </div>
  );
}

function errorNotice(error: ClientError): { tone: "quiet" | "alert"; text: string } {
  if (error.code === "RATE_LIMITED" || error.code === "QUOTA_EXCEEDED") {
    const minutes = Math.max(1, Math.round((error.retryAfterSeconds ?? 60) / 60));
    return { tone: "quiet", text: `Live updates paused: the data provider's request limit was reached. Next try in about ${minutes} min.` };
  }
  return { tone: "alert", text: `Couldn't refresh matches. ${error.message}` };
}

/**
 * Live and upcoming matches with filters, adaptive polling and a detail sheet.
 * Polls every `livePollMs` while anything is in play and every `idlePollMs` otherwise; pauses
 * while the tab is hidden and refreshes shortly after it becomes visible again.
 */
export function LiveMatchesSection({ livePollMs = 60_000, idlePollMs = 300_000, className }: LiveMatchesSectionProps) {
  const [matches, setMatches] = React.useState<FootballMatch[] | null>(null);
  const [updatedAt, setUpdatedAt] = React.useState<string | null>(null);
  const [error, setError] = React.useState<ClientError | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [selectedMatchId, setSelectedMatchId] = React.useState<number | null>(null);
  // Fallback for a match that drops out of the list (e.g. after full-time) while its sheet is open.
  const [selectedSnapshot, setSelectedSnapshot] = React.useState<FootballMatch | null>(null);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const refreshRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    let disposed = false;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    let latest: FootballMatch[] | null = null;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      clearTimeout(timer);
      if (disposed || document.hidden) return;
      controller?.abort();
      const own = (controller = new AbortController());
      setLoading(true);

      const outcome = await getJson("/api/matches", own.signal, isMatchesResponse);
      if (disposed || "aborted" in outcome) return;
      setLoading(false);

      const base = latest?.some((m) => isInPlay(m.status)) ? livePollMs : idlePollMs;
      if (outcome.ok) {
        latest = outcome.data.matches;
        setMatches(outcome.data.matches);
        setUpdatedAt(outcome.data.updatedAt);
        setError(null);
        schedule(latest.some((m) => isInPlay(m.status)) ? livePollMs : idlePollMs);
      } else {
        setError(outcome.error);
        const retryAfterMs = (outcome.error.retryAfterSeconds ?? 0) * 1000;
        schedule(Math.max(latest ? base : Math.min(base, FIRST_LOAD_RETRY_MS), retryAfterMs));
      }
    }

    const onVisibility = () => {
      clearTimeout(resumeTimer);
      if (document.hidden) {
        clearTimeout(timer);
        controller?.abort();
        setLoading(false);
      } else {
        // Debounced: quick tab flips shouldn't each trigger a request.
        resumeTimer = setTimeout(tick, 1_000);
      }
    };

    refreshRef.current = () => void tick();
    document.addEventListener("visibilitychange", onVisibility);
    schedule(0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      clearTimeout(resumeTimer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      refreshRef.current = () => {};
    };
  }, [livePollMs, idlePollMs]);

  const selectedMatch = React.useMemo(
    () => (selectedMatchId === null ? null : (matches?.find((m) => m.id === selectedMatchId) ?? selectedSnapshot)),
    [matches, selectedMatchId, selectedSnapshot],
  );

  const counts = React.useMemo(
    () => Object.fromEntries(FILTERS.map((f) => [f.value, matches?.filter(f.test).length ?? 0])) as Record<Filter, number>,
    [matches],
  );

  const openMatch = React.useCallback((match: FootballMatch) => {
    setSelectedMatchId(match.id);
    setSelectedSnapshot(match);
    setSheetOpen(true);
  }, []);

  const notice = error && matches ? errorNotice(error) : null;

  return (
    <section aria-labelledby="matches-heading" className={cn("flex flex-col gap-4", className)}>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <h2 id="matches-heading" className="font-heading text-3xl font-bold tracking-tight">
          Matches
        </h2>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span aria-live="polite">
            {updatedAt ? (
              <>
                Updated <LocalTime iso={updatedAt} options={CLOCK_TIME} />
              </>
            ) : loading ? (
              "Loading matches…"
            ) : null}
          </span>
          <Button variant="outline" size="sm" onClick={() => refreshRef.current()} disabled={loading} aria-label="Refresh matches">
            <RefreshCw aria-hidden className={cn(loading && "animate-spin motion-reduce:animate-none")} />
            Refresh
          </Button>
        </div>
      </div>

      <Tabs value={filter} onValueChange={(v) => setFilter(v as Filter)} className="gap-4">
        <TabsList aria-label="Filter matches" className="w-full sm:w-fit">
          {FILTERS.map((f) => (
            <TabsTrigger key={f.value} value={f.value} className="gap-1.5 px-2.5">
              {f.label}
              <span className="text-xs tabular-nums text-muted-foreground">{counts[f.value]}</span>
            </TabsTrigger>
          ))}
        </TabsList>

        {notice && (
          <div
            role={notice.tone === "alert" ? "alert" : "status"}
            className={cn(
              "flex items-start gap-2 rounded-xl border px-3 py-2 text-sm",
              notice.tone === "alert" ? "border-destructive/40 text-foreground" : "text-muted-foreground",
            )}
          >
            {notice.tone === "alert" ? (
              <CircleAlert aria-hidden className="mt-0.5 size-4 shrink-0 text-destructive" />
            ) : (
              <Timer aria-hidden className="mt-0.5 size-4 shrink-0" />
            )}
            <p className="min-w-0 flex-1">{notice.text}</p>
            {notice.tone === "alert" && (
              <Button variant="ghost" size="xs" onClick={() => refreshRef.current()} disabled={loading}>
                Try Again
              </Button>
            )}
          </div>
        )}

        {FILTERS.map((f) => {
          const visible = matches?.filter(f.test) ?? [];
          return (
            <TabsContent key={f.value} value={f.value} className="overflow-x-clip">
              {matches === null ? (
                error ? (
                  <CenteredState>
                    <CircleAlert aria-hidden className="size-6 text-destructive" />
                    <p className="font-medium">Matches didn&apos;t load</p>
                    <p className="max-w-sm text-sm text-muted-foreground">{error.message}</p>
                    <Button variant="outline" size="sm" className="mt-2" onClick={() => refreshRef.current()} disabled={loading}>
                      Try Again
                    </Button>
                  </CenteredState>
                ) : (
                  <CarouselSkeleton />
                )
              ) : visible.length === 0 ? (
                <CenteredState>
                  <p className="font-medium">{f.empty}</p>
                  <p className="max-w-sm text-sm text-muted-foreground">The list refreshes on its own. Check back closer to kickoff.</p>
                </CenteredState>
              ) : (
                <FootballMatchCarousel matches={visible} onSelectMatch={openMatch} />
              )}
            </TabsContent>
          );
        })}
      </Tabs>

      <MatchDetailSheet match={selectedMatch} open={sheetOpen} onOpenChange={setSheetOpen} />
    </section>
  );
}
