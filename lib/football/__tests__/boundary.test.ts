import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "../../..");
const SKIP = new Set(["node_modules", ".next", ".git", "__tests__"]);
const SERVER_MODULES = /from\s+["']@\/lib\/football\/(config|client|service|http)["']/;

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    if (SKIP.has(name)) return [];
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sourceFiles(path);
    return /\.(ts|tsx|js|jsx|mjs)$/.test(name) ? [path] : [];
  });
}

describe("client/server boundary", () => {
  const files = sourceFiles(ROOT);
  const clientFiles = files.filter((f) => /^\s*["']use client["']/m.test(readFileSync(f, "utf8").slice(0, 200)));

  it("finds the client components it guards", () => {
    expect(clientFiles.map((f) => relative(ROOT, f))).toEqual(
      expect.arrayContaining(["components/live-matches-section.tsx", "components/ui/football-match-carousel.tsx", "components/ui/match-detail-sheet.tsx"]),
    );
  });

  it("keeps the API key and server modules out of client components", () => {
    for (const file of clientFiles) {
      const source = readFileSync(file, "utf8");
      expect(source, relative(ROOT, file)).not.toMatch(/FOOTBALL_API_KEY|x-apisports-key/);
      expect(source, relative(ROOT, file)).not.toMatch(SERVER_MODULES);
    }
  });

  it("marks every module that reads the key as server-only", () => {
    // Actual reads only (process.env.X, env.X, env["X"]); comments that name the variable don't count.
    const readers = files.filter((f) => /\benv(\.FOOTBALL_API_KEY\b|\[["']FOOTBALL_API_KEY["']\])/.test(readFileSync(f, "utf8")));
    expect(readers.length).toBeGreaterThan(0);
    for (const file of readers) {
      expect(readFileSync(file, "utf8"), relative(ROOT, file)).toMatch(/^import ["']server-only["'];?$/m);
    }
  });
});
