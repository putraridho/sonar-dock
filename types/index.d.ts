export type LogLine = {
  id: string
  at: number
  tool: string
  detail: string
  state: 'run' | 'ok' | 'err'
  /** A tool kind, 'prompt' for a line that records what the person asked, or 'compact' for the rule at a compaction. */
  kind?: string
  end?: number
  /** The subagent that made the call, by its number in the session (1, 2, ...); absent on the main loop. */
  agent?: number
}

/** One call the totals can list: when, which tool, what it touched, and why it failed. */
export type Mark = {
  at: number
  tool: string
  detail: string
  reason?: string
  /** How long the call ran, in ms (kept on the slowest list only). */
  ms?: number
  /** About how many tokens the call's output took in the context (kept on the context hogs and the saved calls only). */
  tokens?: number
}

export type Stats = {
  ops: number
  edits: number
  errors: number
  turns: number
  files: string[]
  /** The newest edits and failures, for the totals' lists (absent in stats from before 0.4.1). */
  edited?: Mark[]
  failed?: Mark[]
  /** Calls by tool kind, and the highest threat level reached (absent in stats from before 0.7.0). */
  kinds?: Record<string, number>
  peak?: number
  /** Per file path, how often it was edited and read (absent in stats from before 0.8.0), and the lines its edits added (a) and removed (d), once counted. */
  heat?: Record<string, { e: number; r: number; a?: number; d?: number }>
  /** The lines the session's edits added and removed (absent until an edit has been counted). */
  churn?: { a: number; d: number }
  /** The session's slowest calls, longest first, `at` being when each began (absent in stats from before 0.10.0). */
  slow?: Mark[]
  /** The session's costliest turns, costliest first: when each began, what it cost, the prompt that opened it and its calls (absent in stats from before 0.11.0). */
  costly?: { at: number; usd: number; prompt: string; ops: number }[]
  /** The session's cost split by what each model step did, the model that answered, and the loop it ran in (absent until a step's cost was counted, from 0.12.0). */
  spend?: { kinds: Record<string, number>; models: Record<string, number>; loops: Record<string, number> }
  /** The test suites run: how many, how many passed, and the latest few in order (absent until one ran, from 0.12.0). */
  tests?: { runs: number; passed: number; recent: { at: number; ok: boolean; cmd: string }[] }
  /** Each change of the threat level, oldest first, for the replay (absent until it first changed, from 0.12.0). */
  trail?: { at: number; level: number }[]
  /** What the saver stopped: calls that repeated one already answered, loop and budget pauses, and the tokens the repeats would have taken (absent until it first acted, from 0.13.0). */
  saved?: { calls: number; tokens: number; pauses: number; holds: number; recent: Mark[] }
  /** The calls whose output took most room in the context, biggest first (absent until one was big, from 0.13.0). */
  hogs?: Mark[]
  /** When the session began (absent in stats from before 0.7.1). */
  startedAt?: number
  turnStartedAt: number | null
}

/** Which total the pane lists under the totals row. */
export type Inspect = 'edits' | 'files' | 'errors' | 'slow' | 'costly' | 'spend' | 'hogs' | 'saved' | null

export type Reserves = {
  limits: { kind: string; percentUsed: number; resetsAt?: string }[]
  contextPercent: number | null
  costUsd: number | null
}

export type TurnRecord = {
  /** The turn's id, as turn.complete gave it. */
  id?: string
  ms: number
  ops: number
  errors: number
  fiveHour: number | null
  /** Each call: start and end (ms into the turn), kind, failed, and the subagent that made it. */
  calls: { s: number; e: number; k: string; f: boolean; a?: number }[]
}

/** The pane's tabs. */
export type Tab = 'live' | 'session' | 'history' | 'guard' | 'settings'

/** One notice kept for the pane: an urgent one, a notice, or a quiet one that was not toasted. */
export type NoticeRecord = { at: number; tier: 'urgent' | 'notice' | 'quiet'; text: string }

/** The call held for the person: what it is, and why it is held. */
export type LockRecord = { tool: string; detail: string; reason: string; at: number }

/** One session kept in the history, as the History tab lists it. */
export type SessionRow = {
  id: string
  at: number
  ms: number
  turns: number
  ops: number
  edits: number
  files: number
  errors: number
  peak: number
  usd: number | null
  longest?: { tool: string; ms: number }
  a?: number
  d?: number
}

declare module 'claude-code' {
  interface PluginState {
    'sonar-dock': {
      log: LogLine[]
      stats: Stats
      threat: number
      alert: string | null
      boot: number
      now: number
      reserves: Reserves
      skin: boolean
      mode: 'light' | 'dark'
      turns: TurnRecord[]
      inspect: Inspect
      /** The replay's cursor, a line of the log; null when the pane shows the live log. */
      replay: number | null
      /** The tab the pane shows. */
      tab: Tab
      /** Counts up when a setting changes, so what reads it draws again. */
      rev: number
      /** The stress and flash the pane was last drawn at (see domain/stress), so it draws again as it changes. */
      fx: number
      /** The latest notices, urgent or not. */
      inbox: NoticeRecord[]
      /** Whether the welcome tour is showing. */
      tour: boolean
      /** What each boot line found, in order. */
      bootNotes: string[]
      /** The call held for the person, while there is one. */
      lock: LockRecord | null
      /** The sessions kept, newest first, with this one. */
      sessions: SessionRow[]
      /** Counts up each time the mission report is asked for, so it counts up again. */
      missionRev: number
    }
  }
}
