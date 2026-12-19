import { LiveMatchesSection } from "@/components/live-matches-section";

export default function HomePage() {
  return (
    <>
      <header className="mx-auto flex w-full max-w-6xl items-baseline gap-2 px-4 pt-6 sm:px-6">
        <span className="font-heading text-2xl font-extrabold tracking-tight">D3VIG</span>
        <span className="text-sm text-muted-foreground">Football Analyzer</span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-10 px-4 pt-12 pb-16 sm:px-6 sm:pt-16">
        <div className="max-w-2xl">
          <h1 className="font-heading text-5xl leading-[0.95] font-extrabold tracking-tight text-balance sm:text-7xl">
            Live football, by the numbers
          </h1>
          <p className="mt-4 max-w-xl text-base text-muted-foreground sm:text-lg">
            Scores refresh about once a minute while matches are in play. Open any match for its stats, timeline and lineups.
          </p>
        </div>

        <LiveMatchesSection />
      </main>

      <footer className="mx-auto w-full max-w-6xl px-4 pb-8 text-xs text-muted-foreground sm:px-6">Match data from API-Football.</footer>
    </>
  );
}
