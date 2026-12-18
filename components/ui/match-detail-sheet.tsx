"use client";

import * as React from "react";
import { ArrowDown, ArrowLeftRight, ArrowUp, CalendarDays, CircleAlert, CircleSlash, Flag, Goal, Info, MapPin, RefreshCw, Tv } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  CLOCK_TIME,
  KICKOFF_DATE_TIME,
  KICKOFF_TIME,
  LeagueLogo,
  LocalTime,
  MatchStatusBadge,
  TeamEmblem,
} from "@/components/ui/match-parts";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { getJson, type ClientError } from "@/lib/football/browser-fetch";
import { hasScore, isInPlay } from "@/lib/football/status";
import { cn } from "@/lib/utils";
import type {
  FootballMatch,
  LineupPlayer,
  MatchDetail,
  MatchDetailResponse,
  MatchEvent,
  MatchStat,
  MatchStatus,
  StatValue,
  TeamInfo,
  TeamLineup,
} from "@/types/football";

export interface MatchDetailSheetProps {
  match: FootballMatch | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Refresh interval while the match is live or at half-time. */
  pollMs?: number;
}

interface DetailState {
  id: number;
  detail: MatchDetail | null;
  syncedAt: string | null;
  error: ClientError | null;
  loading: boolean;
}

const isDetailResponse = (body: unknown): body is MatchDetailResponse =>
  !!body && typeof body === "object" && "detail" in body && typeof (body as MatchDetailResponse).detail?.id === "number";

/**
 * Loads `/api/matches/{id}` while the sheet is open and, for live matches, refreshes every `pollMs`.
 * Pauses while the tab is hidden and refreshes once when it returns.
 */
function useMatchDetail(matchId: number | null, matchStatus: MatchStatus | null, enabled: boolean, pollMs: number) {
  const [state, setState] = React.useState<DetailState | null>(null);
  const refreshRef = React.useRef<() => void>(() => {});

  React.useEffect(() => {
    if (!enabled || matchId === null) return;
    let disposed = false;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let lastStatus = matchStatus;

    const schedule = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(tick, ms);
    };

    async function tick() {
      clearTimeout(timer);
      if (disposed || document.hidden) return;
      controller?.abort();
      const own = (controller = new AbortController());
      setState((prev) =>
        prev?.id === matchId ? { ...prev, loading: true } : { id: matchId!, detail: null, syncedAt: null, error: null, loading: true },
      );

      const outcome = await getJson(`/api/matches/${matchId}`, own.signal, isDetailResponse);
      if (disposed || "aborted" in outcome) return;

      let retryAfterMs = 0;
      if (outcome.ok) {
        lastStatus = outcome.data.detail.status;
        setState({ id: matchId!, detail: outcome.data.detail, syncedAt: outcome.data.updatedAt, error: null, loading: false });
      } else {
        retryAfterMs = (outcome.error.retryAfterSeconds ?? 0) * 1000;
        setState((prev) => ({ ...(prev?.id === matchId ? prev : { id: matchId!, detail: null, syncedAt: null }), error: outcome.error, loading: false }));
      }
      if (lastStatus && isInPlay(lastStatus)) schedule(Math.max(pollMs, retryAfterMs));
    }

    const onVisibility = () => {
      if (document.hidden) {
        clearTimeout(timer);
        controller?.abort();
      } else {
        schedule(800);
      }
    };

    refreshRef.current = () => void tick();
    document.addEventListener("visibilitychange", onVisibility);
    schedule(0);
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener("visibilitychange", onVisibility);
      refreshRef.current = () => {};
    };
  }, [enabled, matchId, matchStatus, pollMs]);

  const current = state && state.id === matchId ? state : null;
  return { ...(current ?? { detail: null, syncedAt: null, error: null, loading: enabled }), refresh: () => refreshRef.current() };
}

/* ---------- Stats ---------- */

function toNumber(value: StatValue): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") {
    const n = Number.parseFloat(value.replace("%", ""));
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/** API-Football sends null for a zero count. */
const displayStat = (value: StatValue) => (value === null ? "0" : String(value));

function statLabel(type: string): string {
  const spaced = type.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

function StatRow({ stat, home, away }: { stat: MatchStat; home: TeamInfo; away: TeamInfo }) {
  const h = toNumber(stat.home);
  const a = toNumber(stat.away);
  const homeShare = h + a > 0 ? (h / (h + a)) * 100 : 50;
  const label = statLabel(stat.type);
  return (
    <li aria-label={`${label}: ${home.name} ${displayStat(stat.home)}, ${away.name} ${displayStat(stat.away)}`}>
      <div aria-hidden className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
        <span className={cn("min-w-10 font-semibold", h > a && "text-primary")}>{displayStat(stat.home)}</span>
        <span className="truncate text-xs text-muted-foreground">{label}</span>
        <span className={cn("min-w-10 text-right font-semibold", a > h && "text-primary")}>{displayStat(stat.away)}</span>
      </div>
      <div aria-hidden className="mt-1.5 flex h-1.5 gap-0.5 overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-l-full", h >= a && h > 0 ? "bg-primary" : "bg-muted-foreground/45")} style={{ width: `${homeShare}%` }} />
        <div className={cn("h-full flex-1 rounded-r-full", a > h ? "bg-primary" : "bg-muted-foreground/45", h + a === 0 && "bg-transparent")} />
      </div>
    </li>
  );
}

function StatsPanel({ detail }: { detail: MatchDetail }) {
  if (!detail.statistics.length) {
    return <EmptyPanel title="No statistics yet" body="Team stats appear here once the match is under way." />;
  }
  return (
    <ul className="flex flex-col gap-4">
      {detail.statistics.map((stat) => (
        <StatRow key={stat.type} stat={stat} home={detail.homeTeam} away={detail.awayTeam} />
      ))}
    </ul>
  );
}

/* ---------- Events ---------- */

function CardShape({ color, className }: { color: "yellow" | "red"; className?: string }) {
  return <span aria-hidden className={cn("inline-block h-3.5 w-2.5 rounded-[2px]", color === "yellow" ? "bg-yellow-400" : "bg-destructive", className)} />;
}

function minuteLabel(event: MatchEvent): string {
  if (event.minute === null) return "–";
  return event.extraMinute ? `${event.minute}+${event.extraMinute}'` : `${event.minute}'`;
}

function eventVisual(event: MatchEvent): { icon: React.ReactNode; title: React.ReactNode; note: React.ReactNode; spoken: string } {
  const player = event.player ?? "Unknown player";
  switch (event.type) {
    case "GOAL":
      return {
        icon: <Goal aria-hidden className="size-4 text-primary" />,
        title: player,
        note: event.assist ? `Assist: ${event.assist}` : null,
        spoken: `Goal, ${player}${event.assist ? `, assist ${event.assist}` : ""}`,
      };
    case "PENALTY_GOAL":
      return { icon: <Goal aria-hidden className="size-4 text-primary" />, title: player, note: "Penalty", spoken: `Penalty goal, ${player}` };
    case "OWN_GOAL":
      return { icon: <Goal aria-hidden className="size-4 text-destructive" />, title: player, note: "Own goal", spoken: `Own goal, ${player}` };
    case "MISSED_PENALTY":
      return { icon: <CircleSlash aria-hidden className="size-4 text-muted-foreground" />, title: player, note: "Missed penalty", spoken: `Missed penalty, ${player}` };
    case "YELLOW_CARD":
      return { icon: <CardShape color="yellow" />, title: player, note: "Yellow card", spoken: `Yellow card, ${player}` };
    case "SECOND_YELLOW":
      return {
        icon: (
          <span aria-hidden className="relative inline-flex w-4">
            <CardShape color="yellow" />
            <CardShape color="red" className="absolute left-1.5 top-0.5" />
          </span>
        ),
        title: player,
        note: "Second yellow",
        spoken: `Second yellow card, ${player}`,
      };
    case "RED_CARD":
      return { icon: <CardShape color="red" />, title: player, note: "Red card", spoken: `Red card, ${player}` };
    case "SUBSTITUTION": {
      const out = event.playerOut ?? "Unknown player";
      return {
        icon: <ArrowLeftRight aria-hidden className="size-4 text-muted-foreground" />,
        title: (
          <span className="inline-flex items-center gap-1">
            <ArrowUp aria-hidden className="size-3.5 text-live" />
            {player}
          </span>
        ),
        note: (
          <span className="inline-flex items-center gap-1">
            <ArrowDown aria-hidden className="size-3.5 text-destructive" />
            {out}
          </span>
        ),
        spoken: `Substitution, ${player} on, ${out} off`,
      };
    }
    case "VAR":
      return { icon: <Tv aria-hidden className="size-4 text-muted-foreground" />, title: event.detail ?? "VAR review", note: event.player, spoken: `VAR, ${event.detail ?? "review"}${event.player ? `, ${event.player}` : ""}` };
    default:
      return { icon: <Info aria-hidden className="size-4 text-muted-foreground" />, title: event.detail ?? "Match event", note: event.player, spoken: event.detail ?? "Match event" };
  }
}

function EventRow({ event, home, away }: { event: MatchEvent; home: TeamInfo; away: TeamInfo }) {
  const visual = eventVisual(event);
  const isHome = event.side === "home";
  const team = isHome ? home : away;
  const body = (
    <div className={cn("flex min-w-0 items-start gap-2", isHome ? "flex-row-reverse text-right" : "text-left")}>
      <span className="mt-0.5 shrink-0">{visual.icon}</span>
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{visual.title}</span>
        {visual.note && <span className="block truncate text-xs text-muted-foreground">{visual.note}</span>}
      </span>
    </div>
  );
  return (
    <li className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
      <span className="sr-only">{`${minuteLabel(event)} ${team.name}: ${visual.spoken}`}</span>
      <div aria-hidden className="min-w-0">{isHome ? body : null}</div>
      <span aria-hidden className="relative z-10 rounded-full border bg-popover px-2 py-0.5 text-xs font-semibold tabular-nums">
        {minuteLabel(event)}
      </span>
      <div aria-hidden className="min-w-0">{isHome ? null : body}</div>
    </li>
  );
}

function EventsPanel({ detail }: { detail: MatchDetail }) {
  if (!detail.events.length) {
    return <EmptyPanel title="No events yet" body="Goals, cards and substitutions show up here as they happen." />;
  }
  return (
    <div className="relative">
      <div aria-hidden className="mb-3 grid grid-cols-[1fr_auto_1fr] gap-3 text-xs text-muted-foreground">
        <span className="truncate text-right">{detail.homeTeam.shortName}</span>
        <span className="w-10" />
        <span className="truncate">{detail.awayTeam.shortName}</span>
      </div>
      <span aria-hidden className="absolute top-7 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border" />
      <ol className="flex flex-col gap-3">
        {detail.events.map((event) => (
          <EventRow key={event.id} event={event} home={detail.homeTeam} away={detail.awayTeam} />
        ))}
      </ol>
    </div>
  );
}

/* ---------- Lineups ---------- */

const POSITION_NAME: Record<string, string> = { G: "Goalkeeper", D: "Defender", M: "Midfielder", F: "Forward" };

function PlayerList({ players }: { players: LineupPlayer[] }) {
  return (
    <ol className="divide-y">
      {players.map((p, i) => (
        <li key={p.id ?? `${p.name}-${i}`} className="flex items-center gap-3 py-1.5 text-sm">
          <span className="w-6 shrink-0 text-right text-xs text-muted-foreground tabular-nums">{p.number ?? ""}</span>
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          {p.position && (
            <span className="shrink-0 text-xs text-muted-foreground" title={POSITION_NAME[p.position]}>
              <span aria-hidden>{p.position}</span>
              <span className="sr-only">{POSITION_NAME[p.position] ?? p.position}</span>
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}

function TeamLineupColumn({ team, lineup, className }: { team: TeamInfo; lineup: TeamLineup | null; className?: string }) {
  return (
    <section aria-label={`${team.name} lineup`} className={className}>
      <div className="flex items-center gap-2">
        <TeamEmblem src={team.emblemUrl} className="size-6" />
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold">{team.name}</h3>
        {lineup?.formation && (
          <span className="shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-semibold tabular-nums" aria-label={`Formation ${lineup.formation}`}>
            {lineup.formation}
          </span>
        )}
      </div>
      {lineup ? (
        <>
          <h4 className="mt-4 text-xs font-medium text-muted-foreground">Starting XI</h4>
          <PlayerList players={lineup.startXI} />
          {lineup.substitutes.length > 0 && (
            <>
              <h4 className="mt-4 text-xs font-medium text-muted-foreground">Bench</h4>
              <PlayerList players={lineup.substitutes} />
            </>
          )}
          {lineup.coach && (
            <p className="mt-4 text-xs text-muted-foreground">
              Manager <span className="ml-1 text-sm text-foreground">{lineup.coach}</span>
            </p>
          )}
        </>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Not announced yet.</p>
      )}
    </section>
  );
}

function LineupsPanel({ detail }: { detail: MatchDetail }) {
  const [side, setSide] = React.useState<"home" | "away">("home");
  const { home, away } = detail.lineups;
  if (!home && !away) {
    return <EmptyPanel title="Lineups not announced yet" body="Teams usually confirm their lineups shortly before kickoff." />;
  }
  const toggle = (value: "home" | "away", team: TeamInfo) => (
    <button
      type="button"
      aria-pressed={side === value}
      onClick={() => setSide(value)}
      className={cn(
        "truncate rounded-md px-2 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        side === value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
      )}
    >
      {team.shortName}
    </button>
  );
  return (
    <div className="@container">
      <div role="group" aria-label="Show lineup for" className="mb-4 grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 @md:hidden">
        {toggle("home", detail.homeTeam)}
        {toggle("away", detail.awayTeam)}
      </div>
      <div className="grid gap-6 @md:grid-cols-2">
        <TeamLineupColumn team={detail.homeTeam} lineup={home} className={cn(side !== "home" && "hidden @md:block")} />
        <TeamLineupColumn team={detail.awayTeam} lineup={away} className={cn(side !== "away" && "hidden @md:block")} />
      </div>
    </div>
  );
}

/* ---------- Shared states ---------- */

function EmptyPanel({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-col items-center gap-1 py-12 text-center">
      <p className="text-sm font-medium">{title}</p>
      <p className="max-w-xs text-sm text-muted-foreground">{body}</p>
    </div>
  );
}

function PanelSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-5">
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} className="flex flex-col gap-2">
          <div className="flex justify-between">
            <div className="h-3.5 w-8 animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-24 animate-pulse rounded bg-muted" />
            <div className="h-3.5 w-8 animate-pulse rounded bg-muted" />
          </div>
          <div className="h-1.5 animate-pulse rounded-full bg-muted" />
        </div>
      ))}
    </div>
  );
}

function PanelError({ error, onRetry }: { error: ClientError; onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-2 py-12 text-center">
      <CircleAlert aria-hidden className="size-6 text-destructive" />
      <p className="text-sm font-medium">Match details didn&apos;t load</p>
      <p className="max-w-xs text-sm text-muted-foreground">{error.message}</p>
      <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
        Try Again
      </Button>
    </div>
  );
}

/* ---------- Sheet ---------- */

function TeamBlock({ team }: { team: TeamInfo }) {
  return (
    <div className="flex min-w-0 flex-col items-center gap-2 text-center">
      <TeamEmblem src={team.emblemUrl} className="size-14" />
      <span className="line-clamp-2 text-sm leading-tight font-semibold">{team.name}</span>
    </div>
  );
}

/**
 * Side sheet with one match's stats, event timeline and lineups, fetched when opened.
 * Shows the list's copy of the match instantly and swaps in fresher detail data once it arrives.
 */
export function MatchDetailSheet({ match, open, onOpenChange, pollMs = 45_000 }: MatchDetailSheetProps) {
  const { detail, syncedAt, error, loading, refresh } = useMatchDetail(match?.id ?? null, match?.status ?? null, open && !!match, pollMs);
  // Radix sends focus back to a SheetTrigger on close, and this sheet has none: it opens from a
  // carousel card. Remember what had focus at open (the card, for keyboard users) and return there.
  const returnFocusRef = React.useRef<HTMLElement | null>(null);
  if (!match) return null;

  const rememberFocus = () => {
    // Fires before Radix moves focus into the sheet, so activeElement is still the opener.
    const active = document.activeElement;
    returnFocusRef.current = active instanceof HTMLElement && active !== document.body ? active : null;
  };
  const restoreFocus = (event: Event) => {
    const opener = returnFocusRef.current;
    if (!opener?.isConnected) return;
    event.preventDefault();
    opener.focus({ preventScroll: true });
  };

  const view: FootballMatch = detail ?? match;
  const showScore = hasScore(view.status);
  const defaultTab = view.status === "UPCOMING" || view.status === "POSTPONED" ? "lineups" : "stats";

  const panel = (render: (d: MatchDetail) => React.ReactNode) => {
    if (detail) return render(detail);
    if (error) return <PanelError error={error} onRetry={refresh} />;
    return <PanelSkeleton />;
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="gap-0 p-0 data-[side=right]:w-full data-[side=right]:sm:max-w-xl"
        onOpenAutoFocus={rememberFocus}
        onCloseAutoFocus={restoreFocus}
      >
        <ScrollArea className="min-h-0 flex-1">
          <Tabs key={match.id} defaultValue={defaultTab} className="gap-0">
            <SheetHeader className="gap-4 p-5 pr-12">
              <div className="flex items-center gap-2">
                <LeagueLogo src={view.leagueLogoUrl} className="size-6" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">{view.league}</p>
                  {view.round && <p className="truncate text-xs text-muted-foreground">{view.round}</p>}
                </div>
              </div>
              <SheetTitle className="sr-only">
                {view.homeTeam.name} vs {view.awayTeam.name}
              </SheetTitle>
              <SheetDescription className="sr-only">
                {view.league}
                {view.round ? `, ${view.round}` : ""}
              </SheetDescription>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <TeamBlock team={view.homeTeam} />
                <div className="flex min-w-[6.5rem] flex-col items-center gap-2">
                  {showScore ? (
                    <span className={cn("font-display text-5xl leading-none font-bold tabular-nums", isInPlay(view.status) ? "text-primary" : "text-foreground")}>
                      {view.score.home ?? 0}
                      <span className="px-1 text-muted-foreground/60">–</span>
                      {view.score.away ?? 0}
                    </span>
                  ) : (
                    <LocalTime iso={view.kickoffIso} options={KICKOFF_TIME} className="font-display text-4xl leading-none font-bold tabular-nums" />
                  )}
                  <MatchStatusBadge match={view} />
                </div>
                <TeamBlock team={view.awayTeam} />
              </div>

              <dl className="grid gap-1.5 text-xs text-muted-foreground">
                <div className="flex items-center gap-2">
                  <dt>
                    <CalendarDays aria-hidden className="size-3.5" />
                    <span className="sr-only">Kickoff</span>
                  </dt>
                  <dd>
                    <LocalTime iso={view.kickoffIso} options={KICKOFF_DATE_TIME} />
                  </dd>
                </div>
                {view.venue && (
                  <div className="flex items-center gap-2">
                    <dt>
                      <MapPin aria-hidden className="size-3.5" />
                      <span className="sr-only">Venue</span>
                    </dt>
                    <dd className="truncate">{view.venue}</dd>
                  </div>
                )}
                {detail?.referee && (
                  <div className="flex items-center gap-2">
                    <dt>
                      <Flag aria-hidden className="size-3.5" />
                      <span className="sr-only">Referee</span>
                    </dt>
                    <dd className="truncate">{detail.referee}</dd>
                  </div>
                )}
              </dl>
            </SheetHeader>

            <div className="sticky top-0 z-20 border-y bg-popover/95 px-5 py-2 backdrop-blur supports-backdrop-filter:bg-popover/80">
              <TabsList className="w-full">
                <TabsTrigger value="stats">Stats</TabsTrigger>
                <TabsTrigger value="events">Events</TabsTrigger>
                <TabsTrigger value="lineups">Lineups</TabsTrigger>
              </TabsList>
            </div>

            <div className="p-5">
              <TabsContent value="stats">{panel((d) => <StatsPanel detail={d} />)}</TabsContent>
              <TabsContent value="events">{panel((d) => <EventsPanel detail={d} />)}</TabsContent>
              <TabsContent value="lineups">{panel((d) => <LineupsPanel detail={d} />)}</TabsContent>
            </div>
          </Tabs>
        </ScrollArea>

        <Separator />
        <SheetFooter className="flex-row items-center justify-between gap-3 px-5 py-3">
          <p className="min-w-0 truncate text-xs text-muted-foreground" aria-live="polite">
            {error && detail ? "Couldn't refresh. " : null}
            {syncedAt ? (
              <>
                Detail synced <LocalTime iso={syncedAt} options={CLOCK_TIME} />
              </>
            ) : loading ? (
              "Syncing…"
            ) : null}
          </p>
          <Button variant="outline" size="sm" onClick={refresh} disabled={loading} aria-label="Refresh match details">
            <RefreshCw aria-hidden className={cn(loading && "animate-spin motion-reduce:animate-none")} />
            Refresh
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
