// The test pulse: shell commands that run a test suite, whether each passed, and the trend. A run
// of failing suites raises the threat, as a run of failing calls does.

import type { Stats } from '../../types'
import { cleanCommand } from './calls'
import type { Threat } from './threat'

export type TestPulse = NonNullable<Stats['tests']>

/** How many runs the trend keeps. */
export const TEST_TREND = 12
/** This many failing suites in a row raise the level, once. */
export const TEST_FAIL_STREAK = 3
const TEST_FAIL_STEP = 1

// A shell command that runs tests: the usual runners, and a package script named test.
const TEST_COMMAND = new RegExp(
  [
    String.raw`\b(npm|pnpm|yarn|bun)\s+(run\s+)?test\b`,
    String.raw`\b(npx|bunx|pnpm\s+exec)\s+(jest|vitest|mocha|playwright\s+test|cypress\s+run)\b`,
    String.raw`^(jest|vitest|mocha|ava|tap)\b`,
    String.raw`\b(python3?\s+-m\s+)?pytest\b`,
    String.raw`\bpython3?\s+-m\s+unittest\b`,
    String.raw`\b(go|cargo|deno|dotnet|swift|mix|zig\s+build)\s+test\b`,
    String.raw`\bmake\s+(test|check)\b`,
    String.raw`\b(rspec|phpunit|ctest)\b`,
    String.raw`\bbundle\s+exec\s+(rspec|rake\s+test)\b`,
    String.raw`\b(mvn|gradlew?|\.\/gradlew)\s+(\S+\s+)*test\b`,
    String.raw`\bclaude\s+plugin\s+test\b`,
  ].join('|'),
)

export function isTestCommand(command: string): boolean {
  return TEST_COMMAND.test(cleanCommand(command))
}

const COMMAND_KEPT = 60

// The pulse with one more run: counted, and on the trend (the oldest drop past TEST_TREND).
export function tested(p: TestPulse | undefined, at: number, ok: boolean, command: string): TestPulse {
  const cmd = cleanCommand(command).slice(0, COMMAND_KEPT)
  const recent = [...(p?.recent ?? []), { at, ok, cmd }].slice(-TEST_TREND)
  return { runs: (p?.runs ?? 0) + 1, passed: (p?.passed ?? 0) + (ok ? 1 : 0), recent }
}

// The latest runs that came out the same: passing or failing, and how many.
export function testStreak(p: TestPulse | undefined): { ok: boolean; n: number } | null {
  const recent = p?.recent ?? []
  const last = recent.at(-1)
  if (!last) return null
  let n = 0
  for (let i = recent.length - 1; i >= 0 && recent[i]!.ok === last.ok; i--) n++
  return { ok: last.ok, n }
}

// The alert a run of failing suites sounds: only as it reaches the line, so a run sounds once.
export function testAlert(p: TestPulse | undefined): Threat | null {
  const streak = testStreak(p)
  return streak && !streak.ok && streak.n === TEST_FAIL_STREAK ? { name: `TESTS FAILING ×${streak.n}`, step: TEST_FAIL_STEP } : null
}

// "passing ×3 · 9/12 passed": the pane's note beside the trend.
export function testNote(p: TestPulse): string {
  const streak = testStreak(p)
  const run = streak === null ? '' : `${streak.ok ? 'passing' : 'failing'}${streak.n > 1 ? ` ×${streak.n}` : ''} · `
  return `${run}${p.passed}/${p.runs} passed`
}

// The debrief's line: "tests 12 runs · 9 passed · last failed", or null without a run.
export function testsLine(p: TestPulse | undefined): string | null {
  if (!p || p.runs === 0) return null
  const last = p.recent.at(-1)
  return `tests ${p.runs} ${p.runs === 1 ? 'run' : 'runs'} · ${p.passed} passed${last ? ` · last ${last.ok ? 'passed' : 'failed'}` : ''}`
}
