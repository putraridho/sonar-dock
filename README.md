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
| `/sonar debrief` | Sum up the session: turns, actions by kind, files touched, lines changed, the longest call, the priciest turn, peak threat, cost |
| `/sonar debrief --save` | Write the debrief to a markdown file in the working directory |
| `/sonar history` | List the recent sessions, newest first (date, length, turns, actions, lines changed, cost, peak threat), with this week's total and a sparkline of their cost |
| `/sonar history export` · `/sonar history export json` | Write the kept sessions to a CSV (or JSON) file in the working directory |
| `/sonar compare` | Set this session beside the last one and the week's average: cost, length, turns, actions, edits, errors, lines changed |
| `/sonar replay` | Step back through the activity log in the pane, with the threat level as it stood at each line |
| `/sonar tune` | List the calls you approve often as allow rules, with a settings snippet to paste; `tune clear` forgets the counts |
| `/sonar guard on` · `/sonar guard off` | Hold red alert calls for your approval; no argument shows the setting and your rules |
| `/sonar guard add <text or /regex/>` · `/sonar guard remove <text or number>` · `/sonar guard rules` | Make your own red alerts: a command, file path or tool that matches one |
| `/sonar sound on` · `/sonar sound off` | Play a ping when Claude needs you, a klaxon on a red alert, a chirp when a long turn ends |
| `/sonar budget <amount>` | Set a cost budget (`5`, `$5`, `4.50`); `off` clears it, no amount shows the spend so far |
| `/sonar budget week <amount>` | Set a budget for the last seven days, across sessions; `off` clears it |
| `/sonar off` | Stand down and restore the normal chat, with the debrief |

While the skin is on, ` ```mermaid ` blocks in Claude's replies are drawn as diagrams: flowcharts (`TD`, `LR`, `BT`, `RL`), sequence, state, class and ER diagrams, pie charts (as bars), gantt charts (with `YYYY-MM-DD` dates), timelines, mindmaps, user journeys, xy charts (`xychart-beta`), git graphs (`gitGraph`), quadrant charts, block diagrams (`block-beta`), requirement diagrams, C4 diagrams (`C4Context` and the rest) and sankey diagrams (`sankey-beta`, as a row per flow). Other diagram kinds stay as code.

When Claude needs you (a permission prompt, a question, a finished turn), the core says "Needs you" in amber, the radar turns amber, a toast names what it waits on, and a desktop notification is sent for a permission wait or a long turn (clients that can tell hold it until you have stepped away).

In the pane, the files total opens a heat chart of the files edited, hottest first, with each one's edits and reads. The slowest total opens the session's ten slowest calls, longest first, each timed without its wait for your permission. The priciest total opens the five costliest turns, each with the prompt that began it. The spend total opens where the money went: the session's cost split by the kind of tool each model step called (or the reply it wrote), and, where there are two or more, by model and by subagent. The engine reports one running total, so each step is charged what that total rose by while it ran: an estimate, closest when one loop runs at a time. Edits count the lines they add and remove: the heat chart shows `+12 −3` beside each file, and the debrief gives the session's total. A write counts all its lines as added, since the file it replaces is not read. While subagents run, an Agents section lists each one: working or idle, its calls, and its latest.

The usage gauges forecast: while a window is filling fast enough to run out before it resets, its gauge says when (`full ~40m`), and a toast warns once when that is under 45 minutes away. While the context is filling, its gauge says how many turns remain before compaction (`compact ~4 turns`), and a toast warns once at two turns or fewer. A cost budget is kept across sessions; a toast warns once at 80% and once when the session's cost reaches it.

Three failed calls in a row from one tool raise the threat level a step and sound an alert. Shell commands that run tests (`npm test`, `pytest`, `go test`, `cargo test` and the like) are tracked: a Tests row under the threat shows a dot per recent run, green or red, and the streak, and three failing suites in a row raise the threat too. A call that runs far past what calls like it usually take (five times the usual, at least a minute; five minutes for one never seen) is named once in a toast, `⏳ STALL ▸ npm test has run 4m 0s, usually 20s`. When the conversation is compacted, the activity log draws a rule where it happened.

The activity log's `replay ▸` (or `/sonar replay`) steps back through it: a strip with a bar per line, as tall as the threat level then, a caret at the cursor, the threat at that moment and the log up to it. `◀` and `▶` step a line, `◀◀` and `▶▶` jump to the previous or next spike (the threat rising, or a failure), `✕` returns to the live feed.

Calls you approve at a permission prompt are counted, across sessions, by the allow rule that would cover them (`Bash(npm test:*)`, `WebFetch(domain:docs.example.com)`, an MCP tool's name). One approved three times or more is listed by `/sonar tune`, and the debrief mentions it. Compound or broad commands (`python …`, `curl …`, anything with `&&` or a pipe), edits and alert calls are never suggested.

With guard on, a call that matches a red alert signature (a recursive delete, a force push, a write to a key) is held for your approval even where Claude Code would have let it run, and where no one can be asked it is blocked. Your own rules (`/sonar guard add terraform apply`) are red alert signatures too: text found anywhere in a shell command, a file path or a tool's name, in any case, or a `/regular expression/`. Sounds, guard and your rules are kept across sessions; sounds and guard are off until you turn them on. Sounds play through the engine on macOS, through `paplay` or `aplay` on Linux and WSL, and through the system's SoundPlayer on Windows.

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
| `domain/` | The rules: tool kinds, the threat matrix, usage windows and their pace, the budgets, the guard and its rules, sounds and their players, file heat and churn, the slowest calls and priciest turns, the spend breakdown, the test pulse, stalls, the replay's trail, allow-rule suggestions, the context forecast, session history and its comparison and export, when Claude needs you, how calls read, the debrief, spinner words | No |
| `motion/` | The 30 fps frame clock, text effects (decode, glitch, glint), entrances | No |
| `raster/` | Pure drawings to cells: radar, AI core, shimmer, meter, timeline, voiceprint | No |
| `diagram/` | Mermaid flowcharts, sequence, state, class and ER diagrams, pies, gantt charts, timelines, mindmaps, user journeys, xy charts, git graphs, quadrant charts, block, requirement, C4 and sankey diagrams, laid out in box-drawing characters | No |
| `runtime/` | Session state: the scene clock, the live feed and stream pacing, the HUD, what is on screen | No |
| `features/` | Hooks: lifecycle and clocks, telemetry, the stream, the chat skin, the pane | Yes |

Three rules come from the engine's static scan of hooks modules, and shape the layout:

- `$` is handed only to functions in the same file, so everything below `features/` is pure, and the clocks reach the engine through a small `Ports` interface built where the session starts.
- Each file that reads or writes state declares its own `atom(...)` with literal names; their starting values live once, in `runtime/state.ts`.
- One hook per event and matcher: `turn.step` counts the stream for the meter, paces it, and charges the step its cost.

