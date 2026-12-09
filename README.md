# Sonar Dock

A cinematic HUD mod for [Claude Code](https://claude.com/claude-code): a live radar sweep, threat level, usage gauges and a telemetry feed of everything Claude does, docked beside your transcript, plus a phosphor-style chat skin.

## Install

In a Claude Code terminal session:

```
/plugin install sonar-dock --marketplace putraridho/sonar-dock
```

Answer `y` to add the marketplace, then pick a scope (user scope loads it in every session). The mod is active right away.

## Usage

| Command | What it does |
| --- | --- |
| `/sonar` | Open the Sonar Dock HUD and the chat skin |
| `/sonar light` · `/sonar dark` · `/sonar auto` | Pick the palette (auto follows your theme) |
| `/sonar settings` · `/sonar tab live\|session\|history\|guard\|settings` | Open the pane on a tab (the pane too, if it was closed) |
| `/sonar intensity calm\|tactical\|combat` | How loud the HUD is: how far it flushes, flashes and sounds as the threat rises; no argument shows it |
| `/sonar layout auto\|full\|compact\|focus` | The pane's layout: the whole dashboard, the compact one, or one large word |
| `/sonar access motion reduced\|full` · `contrast high\|normal` · `colors safe\|normal` | Reduced motion, stronger contrast, colors safe for color blindness; no argument shows them |
| `/sonar tour` | Show the welcome tour again |
| `/sonar debrief` | Sum up the session: turns, actions by kind, files touched, lines changed, the longest call, the priciest turn, peak threat, cost |
| `/sonar debrief --save` | Write the debrief to a markdown file in the working directory |
| `/sonar history` | List the recent sessions, newest first (date, length, turns, actions, lines changed, cost, peak threat), with this week's total and a sparkline of their cost |
| `/sonar history export` · `/sonar history export json` | Write the kept sessions to a CSV (or JSON) file in the working directory |
| `/sonar compare` | Set this session beside the last one and the week's average: cost, length, turns, actions, edits, errors, lines changed |
| `/sonar replay` | Step back through the activity log in the pane, with the threat level as it stood at each line |
| `/sonar tune` | List the calls you approve often as allow rules, with a settings snippet to paste; `tune clear` forgets the counts |
| `/sonar guard on` · `/sonar guard off` | Hold red alert calls for your approval; no argument shows the setting and your rules |
| `/sonar guard add <text or /regex/>` · `/sonar guard remove <text or number>` · `/sonar guard rules` | Make your own red alerts: a command, file path or tool that matches one |
| `/sonar sound on` · `/sonar sound off` | Play a ping when Claude needs you, a klaxon on a red alert, a chirp when a long turn ends (and, by intensity, a rise, a lock and a hum) |
| `/sonar budget <amount>` | Set a cost budget (`5`, `$5`, `4.50`); `off` clears it, no amount shows the spend so far |
| `/sonar budget week <amount>` | Set a budget for the last seven days, across sessions; `off` clears it |
| `/sonar budget hold on` · `/sonar budget hold off` | Once a budget is reached, put every call to you, not only a warning; no argument shows the setting |
| `/sonar saver on` · `/sonar saver off` | Stop calls that repeat one already answered, and put a run of failures to you; no argument shows the setting and what it has saved |
| `/sonar off` | Stand down and restore the normal chat, with the debrief |

The pane has five tabs, each a button, and every setting on them a button too (the commands remain, as shortcuts). **Live** is the dashboard: the threat, the usage gauges, the radar, the activity log, the notices and the totals. **Session** is the mission report, counting up from zero (the same figures as `/sonar debrief`, a rating from S to C with its verdict, and the medals it earned: a clean sweep, under budget, a steady hand, a green board, a frugal one), then every list the totals open, one under another. **History** lists the sessions kept with the week's total, sets this one against the last and the week's average, and exports them. **Guard** switches guard, the saver and the budget hold on and off, lists your own rules (each removable), what the saver stopped, and the allow rules worth adding. **Settings** holds the palette, the intensity, the layout, the accessibility settings, sound and the budgets.

The HUD rises with the threat. At `tactical` (the default) the pane's screen takes a tint of red and its rules go amber, then red, as the threat climbs; the radar's beam and rings flush from green through amber to red and the beam turns faster; contacts leave a vector line back to the center; the core's trace and the spinner flush too; and a failure flashes on its line. Stress rises in under a second and falls over about five, so an alert fades instead of cutting off. At `combat` the radar adds a vignette and scanlines and jumps with a failure, an ambient hum plays while Claude works (with sound on), and every notice is toasted. At `calm` none of it happens: the screen is as it was, and only urgent notices are toasted.

A call held for you (a guard hold, a saver hold, any permission prompt) is locked on: its contact on the radar is ringed by brackets that close on it with a crosshair through it, a `⌖ TARGET LOCKED` card at the top of the Live tab says what it is and why it is held, a `⌖ HELD` line follows you on the other tabs, and the stress stays up until it is answered. The engine alone draws the permission prompt, so the card says where to answer (allow to engage, deny to stand down); it cannot answer for you. A stalled call flatlines the radar's signal strip in red. With the replay open, the radar shows the contacts as they stood at the cursor.

Notices come in three tiers: urgent (Claude needs you, a red alert, a call held, a budget reached) is always toasted; a notice (a caution, a repeated failure, a window filling, a stall) is toasted unless the HUD is calm; a quiet one (a sweep complete, a stopped repeat, a big output) is toasted only at combat. Every one is kept in the Live tab's notices, with a way to clear them.

The layout follows the room: `auto` takes the full dashboard where there are 52 columns and 36 rows, the compact one (no radar, the latest lines) down to 34 by 16, and below that focus, one large word for what matters (the threat, or `H E L D`). Choose one with `/sonar layout`.

The first time, a short welcome tour sits at the top of the Live tab; `/sonar tour` shows it again. The boot sequence reads out what it found: the platform, the palette and intensity, the signatures of the threat matrix, the usage reading, what is armed, and the sessions on record.

For those who need it: `/sonar access motion reduced` stops decoding text, flashes, shake and the hum, redraws at a quarter of the rate and turns the beam slowly; `contrast high` raises the text and the muted colors; `colors safe` swaps red and green for a blue-to-magenta scale. The threat is also a shape, `▮▮▮▯▯`, and every state has its own glyph, so no meaning rests on a color alone.

While the skin is on, ` ```mermaid ` blocks in Claude's replies are drawn as diagrams: flowcharts (`TD`, `LR`, `BT`, `RL`), sequence, state, class and ER diagrams, pie charts (as bars), gantt charts (with `YYYY-MM-DD` dates), timelines, mindmaps, user journeys, xy charts (`xychart-beta`), git graphs (`gitGraph`), quadrant charts, block diagrams (`block-beta`), requirement diagrams, C4 diagrams (`C4Context` and the rest) and sankey diagrams (`sankey-beta`, as a row per flow). Other diagram kinds stay as code.

When Claude needs you (a permission prompt, a question, a finished turn), the core says "Needs you" in amber, the radar turns amber, a toast names what it waits on, and a desktop notification is sent for a permission wait or a long turn (clients that can tell hold it until you have stepped away).

In the pane, the hogs total opens the calls whose output took most room in the context, biggest first, each with about how many tokens, and a toast names one of 15k tokens or more. The saved total (once the saver has stopped a call) opens what it stopped. The files total opens a heat chart of the files edited, hottest first, with each one's edits and reads. The slowest total opens the session's ten slowest calls, longest first, each timed without its wait for your permission. The priciest total opens the five costliest turns, each with the prompt that began it. The spend total opens where the money went: the session's cost split by the kind of tool each model step called (or the reply it wrote), and, where there are two or more, by model and by subagent. The engine reports one running total, so each step is charged what that total rose by while it ran: an estimate, closest when one loop runs at a time. Edits count the lines they add and remove: the heat chart shows `+12 −3` beside each file, and the debrief gives the session's total. A write counts all its lines as added, since the file it replaces is not read. While subagents run, an Agents section lists each one: working or idle, its calls, and its latest.

The usage gauges forecast: while a window is filling fast enough to run out before it resets, its gauge says when (`full ~40m`), and a toast warns once when that is under 45 minutes away. While the context is filling, its gauge says how many turns remain before compaction (`compact ~4 turns`), and a toast warns once at two turns or fewer. A cost budget is kept across sessions; a toast warns once at 80% and once when the session's cost reaches it.

Three failed calls in a row from one tool raise the threat level a step and sound an alert. Shell commands that run tests (`npm test`, `pytest`, `go test`, `cargo test` and the like) are tracked: a Tests row under the threat shows a dot per recent run, green or red, and the streak, and three failing suites in a row raise the threat too. A call that runs far past what calls like it usually take (five times the usual, at least a minute; five minutes for one never seen) is named once in a toast, `⏳ STALL ▸ npm test has run 4m 0s, usually 20s`. When the conversation is compacted, the activity log draws a rule where it happened.

The activity log's `replay ▸` (or `/sonar replay`) steps back through it: a strip with a bar per line, as tall as the threat level then, a caret at the cursor, the threat at that moment and the log up to it. `◀` and `▶` step a line, `◀◀` and `▶▶` jump to the previous or next spike (the threat rising, or a failure), `✕` returns to the live feed.

With the saver on, a call that repeats one already answered this turn is refused with a word to Claude, and is no failure: a `Read` of a file that has not changed since (told by its time and size, so a file you or a build touched is read again), a `Grep` or `Glob`, or a read-only shell command (`git status`, `ls`, `cat a | head`; never a build, a test run, a chain or a redirect) with nothing changed since. A search or command counts as unchanged until a call that may change files goes by (an edit, a shell command that is not read-only, a subagent, any connector). Each loop is kept apart, so a subagent reads what the main loop already read; a new prompt or a compaction forgets what was answered, and an answer more than 30 calls back is not trusted to still be in the context. The first repeat is stopped, a second asked at once runs: if Claude needs it again, it gets it. The activity log draws a rule where a repeat was stopped, a toast says how many tokens it spared (about four characters to a token), and the saved total and the debrief keep the sum. A run of three failed calls from one tool, and again at six, puts the next call of that tool to you, and where no one can be asked refuses it with a word to Claude to try another way; a success starts the count over. Off until you turn it on, kept across sessions, and shown as ♻ SAVER in the status line.

With the budget hold on, once the session's budget (or the weekly one) is reached every call is put to you, and where no one can be asked it is refused. Let one run, and calls go on until the spend rises by a tenth of the budget more; raising the budget lifts the hold by itself. Off until you turn it on; shown as ⏸ HOLD in the status line.

Calls you approve at a permission prompt are counted, across sessions, by the allow rule that would cover them (`Bash(npm test:*)`, `WebFetch(domain:docs.example.com)`, an MCP tool's name). One approved three times or more is listed by `/sonar tune`, and the debrief mentions it. Compound or broad commands (`python …`, `curl …`, anything with `&&` or a pipe), edits and alert calls are never suggested.

With guard on, a call that matches a red alert signature (a recursive delete, a force push, a write to a key) is held for your approval even where Claude Code would have let it run, and where no one can be asked it is blocked. Your own rules (`/sonar guard add terraform apply`) are red alert signatures too: text found anywhere in a shell command, a file path or a tool's name, in any case, or a `/regular expression/`. Sounds, guard and your rules are kept across sessions; sounds and guard are off until you turn them on. With sound on, tactical and combat add a rising tone as the threat climbs a level and a lock tone as a call is held, and combat a soft hum every couple of seconds while Claude works. Sounds play through the engine on macOS, through `paplay` or `aplay` on Linux and WSL, and through the system's SoundPlayer on Windows.

A weekly budget counts the last seven days' sessions from the history, and this one as it goes; a toast warns once at 80% and once when it is reached, and the debrief shows it beside the session's cost.

Each session is kept, the last 30, when it ends and as each turn completes, for `/sonar history`.

The HUD docks as a sidebar in fullscreen terminals that are wide enough (144+ columns when it opens on its own).

## Development

```sh
claude --plugin-dir .          # run Claude Code with this checkout loaded
claude plugin validate .       # check the manifest and hooks module
claude plugin test .           # run the tests
```

## Architecture

`hooks/register.tsx` only composes: each feature installs its hooks over one shared context.

| Folder | Holds | Touches the engine |
| --- | --- | --- |
| `lib/`, `text/` | Math and formatting helpers | No |
| `theme/` | One palette per mode; rasters take its numbers, the interface its hex | No |
| `domain/` | The rules: tool kinds, the threat matrix, usage windows and their pace, the budgets, the guard and its rules, sounds and their players, file heat and churn, the slowest calls and priciest turns, the spend breakdown, the saver (repeats, holds, the ledger of what it stopped, context hogs), intensity and stress, layouts, accessibility, notices in tiers, the mission report, the boot notes, the test pulse, stalls, the replay's trail, allow-rule suggestions, the context forecast, session history and its comparison and export, when Claude needs you, how calls read, the debrief, spinner words | No |
| `motion/` | The 30 fps frame clock, text effects (decode, glitch, glint), entrances | No |
| `raster/` | Pure drawings to cells: radar, AI core, shimmer, meter, timeline, voiceprint | No |
| `diagram/` | Mermaid flowcharts, sequence, state, class and ER diagrams, pies, gantt charts, timelines, mindmaps, user journeys, xy charts, git graphs, quadrant charts, block, requirement, C4 and sankey diagrams, laid out in box-drawing characters | No |
| `runtime/` | Session state: the scene clock, the live feed and stream pacing, the HUD and its lock on a held call, the stress, the look, the saver's memory, what is on screen | No |
| `features/` | Hooks: lifecycle and clocks, telemetry, the stream, the chat skin, the pane | Yes |

Three rules come from the engine's static scan of hooks modules, and shape the layout:

- `$` is handed only to functions in the same file, so everything below `features/` is pure, and the clocks reach the engine through a small `Ports` interface built where the session starts.
- Each file that reads or writes state declares its own `atom(...)` with literal names; their starting values live once, in `runtime/state.ts`.
- One hook per event and matcher: `turn.step` counts the stream for the meter, paces it, and charges the step its cost.

