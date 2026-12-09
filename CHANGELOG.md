# Changelog

What changed in each version of Sonar Dock, newest first.

## 1.0.0 — 2026-12-09

A HUD that rises with the threat, a pane with tabs and settings, and a dock that saves you money.

- Tabs: the pane has Live, Session, History, Guard and Settings, each a button. Every setting is a button too, so nothing needs a command to remember; the commands stay as shortcuts, and `/sonar settings` or `/sonar tab guard` open the pane on a tab.
- Rises with the threat: at the default `tactical` intensity the pane takes a tint of red and its rules go amber, then red, as the threat climbs; the radar's beam and rings flush from green through amber to red and the beam speeds up; contacts leave a vector line back to the center; the core and the spinner flush too; a failure flashes on its line. It rises in under a second and fades over about five. `/sonar intensity calm|tactical|combat` sets how much: calm leaves the screen as it was, combat adds a vignette and scanlines on the radar, a jump with a failure, an ambient hum and every notice toasted.
- Target lock: a call held for you (guard, the saver, any permission prompt) is ringed on the radar by brackets that close on it with a crosshair through it, a `TARGET LOCKED` card says what it is and why, a `HELD` line follows you across the tabs, and the alert holds until it is answered. The prompt itself is still the engine's: the card says where to answer.
- Mission report: the Session tab counts the session's figures up from zero, then gives a rating from S to C with its verdict and the medals it earned (clean sweep, under budget, steady hand, green board, frugal), above every list the totals open. `/sonar debrief` puts it up when the pane is open.
- Settings panel: the palette, the intensity, the layout, the accessibility settings, sound, and budget presets for the session and the week.
- History and Guard tabs: the sessions kept with the week's total, this session against the last and the week's average, and export to CSV or JSON; guard, the saver and the budget hold as switches, your own rules each with a button to remove it, what the saver stopped, and the allow rules worth adding.
- Notices in tiers: urgent ones (Claude needs you, a red alert, a call held, a budget reached) are always toasted; notices unless the HUD is calm; quiet ones (a sweep complete, a stopped repeat, a big output) only at combat. All are kept in the Live tab's notices, with a button to clear them.
- Layouts: `full`, `compact` (no radar, the latest lines) and `focus` (one large word, `H E L D` when a call is held); `auto` picks from the room, and `/sonar layout` chooses.
- Welcome tour on the first run, and `/sonar tour` to see it again. The boot sequence reads out what it found: the platform, palette and intensity, the threat matrix, the usage reading, what is armed, and the sessions on record.
- Accessibility: `/sonar access motion reduced` stills decoding text, flashes, shake and the hum, redraws at a quarter of the rate and turns the beam slowly; `contrast high` raises text and muted colors; `colors safe` swaps red and green for a blue-to-magenta scale. The threat is also drawn as a shape, `▮▮▮▯▯`.
- The replay scrubs the radar as well as the log: the scope shows the contacts as they stood at the cursor. A stalled call flatlines the signal strip in red.
- Sounds: with sound on, a rising tone as the threat climbs a level, a lock tone as a call is held, and, at combat, a soft hum while Claude works.
- Fixed: a setting changed by command now redraws an open pane at once.
- Saver: `/sonar saver on` stops a call that repeats one already answered this turn, with a word to Claude saying why: a `Read` of a file that has not changed since, a `Grep` or `Glob`, or a read-only shell command (`git status`, `ls`) with nothing changed since. A stop is no failure, never counts as an error and does not raise the threat. The first repeat is stopped; asked again at once, the call runs, so what Claude truly needs it gets. Off by default, kept across sessions, shown as ♻ SAVER.
- Loop breaker: with the saver on, three failed calls in a row from one tool (and again at six) put the next call of that tool to you; where no one can be asked it is refused with a word to Claude to try a different way.
- Budget hold: `/sonar budget hold on` puts every call to you once the session's budget or the weekly one is reached, instead of only warning; let one run and calls go on until the spend rises a tenth of the budget more. Off by default, shown as ⏸ HOLD.
- Savings ledger: the activity log draws a rule where a repeat was stopped, a toast says how many tokens it spared (an estimate, four characters to a token), the pane's totals gain a `saved ≈14k tok` entry that opens the latest stops, and the debrief and `/sonar saver` give the sum, with loop pauses and budget holds.
- Context hogs: the pane's totals gain a `hogs` entry that opens the calls whose output took most room in the context, biggest first, with about how many tokens; a toast names one of 15k tokens or more; the debrief names the top two. Always on, main loop only.

## 0.12.0 — 2026-12-09

The dock learns your habits, counts the cost, and replays the watch.

- Tune: calls you approve at a permission prompt are counted across sessions by the allow rule that would cover them, and `/sonar tune` lists the ones approved three times or more with a settings snippet to paste; compound or broad commands, edits and alert calls are never suggested. `/sonar tune clear` forgets the counts, and the debrief says when there are rules to add.
- Where the money went: the pane's totals gain a `spend ▸` entry that splits the session's cost by the kind of tool each model step called (or the reply it wrote), and by model and by subagent where there are two or more; the debrief names the top three. An estimate: each step is charged what the session's total rose by while it ran.
- `/sonar compare` sets this session beside the last one and the week's average (cost, length, turns, actions, edits, errors, lines changed), with how far it is from the average.
- `/sonar history` adds each session's lines changed and a sparkline of the shown sessions' cost; `/sonar history export` (or `export json`) writes the kept sessions to a file in the working directory, never overwriting one.
- Your own guard rules: `/sonar guard add terraform apply` (or a `/regex/`) makes a command, file path or tool that matches a red alert, held for your approval with guard on; `/sonar guard remove` and `/sonar guard rules` manage them, kept across sessions.
- Replay: the activity log's `replay ▸` (or `/sonar replay`) steps back through the log with the threat level as it stood at each line; `◀◀` and `▶▶` jump between spikes.
- Test pulse: shell commands that run tests are tracked in a Tests row under the threat, a dot per recent run and the streak; three failing suites in a row raise the threat. The debrief counts the runs.
- Stalls: a call running far past what calls like it usually take is named once in a toast, `⏳ STALL ▸ npm test has run 4m 0s, usually 20s`; a wait for your permission does not count.
- Weekly budget: `/sonar budget week 20` sets a ceiling on the last seven days' spend across sessions, warned at 80% and at the limit, and shown in the debrief.
- Sounds play on Linux and WSL (through `paplay` or `aplay`) and on Windows, not only on macOS.
- More diagrams: block diagrams (`block-beta`) as a grid of boxes with their links listed below; requirement diagrams, each requirement and element a box with its fields, relations labelled; C4 diagrams (`C4Context` and the rest), each element tagged by its kind, boundaries noted in each box; sankey diagrams (`sankey-beta`) as a row per flow with a bar for its value.

## 0.11.0 — 2026-12-09

The dock stands guard, sounds off, and remembers.

- Guard mode: `/sonar guard on` holds a call that matches a red alert signature (a recursive delete, a force push, a write to a key) for your approval, even where Claude Code would have let it run; a toast names it and the status line shows ⛨ GUARD. Denies stay denied, and where no one can be asked such a call is blocked with the reason. Off by default, kept across sessions.
- Sounds: `/sonar sound on` plays a soft ping when Claude needs you, a klaxon on a red alert and a chirp after a turn of 15 seconds or more, never more than one every 1.5 seconds. Off by default, kept across sessions; macOS only.
- Session history: each session is kept, the last 30, when it ends and as each turn completes. `/sonar history` lists them newest first, with date, length, turns, actions, cost and peak threat, then this week's total.
- Context forecast: while the context is filling, its gauge says how many turns remain before compaction (`compact ~4 turns`), and a toast warns once at two turns or fewer; it starts over after a compaction.
- Costliest turns: the pane's totals gain a `priciest $0.84` entry that opens the five costliest turns with their prompts, and `/sonar debrief` names the priciest one.
- Code churn: edits count the lines they add and remove; the heat chart shows `+12 −3` beside each file, and the debrief adds the session's total, `+412 −96 lines`.
- Git graphs (`gitGraph`): a column per branch, commits with their ids and tags, branch-offs, merges and cherry-picks.
- Quadrant charts: a four-quadrant box with named corners, each point placed and labelled, and the axis labels.

## 0.10.0 — 2026-12-09

The dock calls you back, and keeps time.

- Needs you: when Claude waits on a permission prompt, a question or a dialog, the core says "Needs you" in amber with a pulsing beacon, the radar turns amber, a toast names what it waits on, and the status line says so.
- When a turn ends the core shows "turn done" briefly; a turn of a minute or more, or a permission wait, also sends a desktop notification, taken back once you are acting again.
- The slowest calls: the pane's totals gain a "slowest" entry that opens the session's ten slowest calls, longest first, with each one's duration, tool and detail. A call is timed without its wait for your permission; calls under a second are left out.
- `/sonar debrief` names the longest call, `longest 2m 14s ▸ BASH npm test`.
- `/sonar debrief --save` (or `save`) writes the debrief to `sonar-debrief-YYYY-MM-DD-HHMM.md` in the working directory, with the slowest calls, the files edited and the errors, and never overwrites a file.
- Cost budget: `/sonar budget 5` sets a ceiling, kept across sessions; a toast warns once at 80% and once when the session's cost reaches it. `/sonar budget` shows the spend so far, `/sonar budget off` clears it, and the debrief shows the cost against it, `$3.20 of $5.00`.
- Repeated failures: three failed calls in a row from one tool raise the threat level a step and sound an alert, `REPEATED FAILURE ▸ BASH ×3`; a success from that tool starts the count over.
- Compaction marker: when the conversation is compacted, the activity log draws a dim rule, `── context compacted ──`, not counted as an action.
- Mindmaps: the root in a box, branches down the page, each depth in its own color.
- User journeys: a dotted rule per section, then a row per task with a five-dot score, a face red, amber or green by the score, and the actors dimmed.
- XY charts (`xychart-beta`): columns in eighth blocks over a y axis with its range, labels under them, line series as dots in another color; `horizontal`, or a chart too wide, draws a row per category.

## 0.9.0 — 2026-12-09

Schemas draw as ER diagrams.

- ER diagrams: each entity a box with its name over a rule, then a row per attribute with its type, name and keys (`PK`, `FK`, `UK`) in columns; comments left out.
- Each relationship is a line labelled with its verb and the cardinality at both ends, `places (1 : 0..n)`; non-identifying (`..`) relationships are dotted.
- Entity blocks, quoted names, aliases (`E["Label"]`) and `direction` are read; an entity named only in a relationship still gets its box.

## 0.8.0 — 2026-10-29

Heat, a roster, and charts in time.

- File heat: the files total opens a chart of the files edited, hottest first (edits weigh twice what reads do), each with a bar of its edits then its reads, and the counts.
- An Agents section in the pane lists each subagent while any have run: working or idle, how many calls it has made, and its latest, the working ones first.
- Gantt charts: a date ruler, then each task under its section as a bar placed in time; `after` chains, durations, done tasks dimmed, critical ones in red, milestones as diamonds. Dates in `YYYY-MM-DD`; other date formats stay as code.
- Timelines: a dot per period on a spine, its events beside it, each section a dotted rule.
- The 0.7.2 notes name `/reload-plugins` correctly.

## 0.7.2 — 2026-10-29

The watch counts from the first contact.

- The debrief's time on watch no longer reads 0m after `/reload-plugins` in a session that began before 0.7.1: it counts from the oldest call on record whenever that is earlier than the start kept.

## 0.7.1 — 2026-10-29

The watch survives a reload.

- The debrief's time on watch runs from the session's start, kept across `/reload-plugins`; it no longer resets to 0m.
- For a session that began before 0.7.1, it counts from the oldest call still on record.

## 0.7.0 — 2026-10-29

More diagrams, a forecast, and a debrief.

- State diagrams: states in rounded boxes, `[*]` as a start dot and an end dot, choices as diamonds, transitions with their words; composites are flattened and notes left out.
- Class diagrams: each class a box with its name over a rule, then its fields and its methods; inheritance (△), composition (◆), aggregation (◇) and plain or dotted links, parents above.
- Pie charts are drawn as bars, largest first, each in a color of the palette, with the share (and the value under `showData`).
- The usage gauges forecast: a window filling fast enough to run out before it resets says when (`full ~40m`) in place of the reset time, and a toast warns once when that is under 45 minutes away.
- `/sonar debrief` sums up the session: how long on watch, turns, actions by kind, edits and files touched, errors, the peak threat and the cost. `/sonar off` ends with it.

## 0.6.0 — 2026-10-29

The matrix reads more than commands.

- Edits are weighed by the file they write: keys and `~/.ssh` sound a red alert, `.env` and credential files a caution, lockfiles a nudge.
- Shell commands catch more: `rm -r` without `-f`, disk overwrites (`dd` to a device, `mkfs`), package publishes and pushes to `main` or `master`.
- Connector calls that send something out (a message, a post, a reply) raise the threat a step; drafts and reads do not.
- Each signature raises the level by its own weight, and the toast says RED ALERT or CAUTION to match.
- Skills, artifacts, messages to other agents and scheduling tools get their own kinds: their own pill, color and radar letter. Workflows count as agents, LSP as a search. The radar's legend adds any such kind on the scope.
- Sonar Dock has an icon.

## 0.5.0 — 2026-10-13

Replies draw their mermaid diagrams.

- A ` ```mermaid ` block in a reply is drawn as a diagram in box-drawing characters, in the palette, under a small title; its rows sweep in from the top behind a scan line.
- Flowcharts in all four directions: node shapes, edge labels, dotted and thick edges, `&` groups, chains and cycles. Lines that meet join, and edges into one node share a track. A left-to-right chart too wide for the terminal turns top-down.
- Sequence diagrams: lifelines, solid, dashed and cross arrows, messages to self, notes, and `loop`/`alt`/`opt` blocks as dotted rules.
- A reply with a diagram takes the full width like a table: the speaker on its own row. Kinds it does not draw stay as code.

## 0.4.1 — 2026-10-08

The totals open their lists.

- Edits, files and errors in the pane's totals are buttons: each opens its list under the row (newest first, eight rows, then how many more), and a second press closes it. An open list takes its rows from the activity log.
- Errors list the call and the first line of why it failed.
- The totals keep their own capped record of edits and failures, since the activity log keeps only its newest lines.

## 0.4.0 — 2026-10-08

The small rows wear the skin; pastes read clean.

- `/sonar` answers with its own row: a SONAR pill, the message decrypting in, and a readout of palette, threat, turns and actions as they stood.
- The run-in-background hint under a call reads as the skin's key and action.
- Notices under the logo and the footer's mode labels take the palette.
- A raised threat rides at the end of the prompt hint; the engine's line and its pills stay as they are.
- Pasted text shows as the words pasted, without its wrapper, in the YOU row and the activity log.

## 0.3.3 — 2026-10-07

Replies with tables keep the skin.

- A block holding a table no longer falls back to the engine's drawing: the CLAUDE pill and voiceprint take a row of their own and the block runs full width beneath, so the table keeps its borders.

## 0.3.2 — 2026-10-07

CLAUDE speaks in the band from the first word.

- The band's live lines sit in a speaker row: the CLAUDE pill powers on as the reply starts, not when it lands.
- Streamed lines read as plain words: markdown marks are stripped in the band (the transcript is untouched), and long lines cut on a word with an ellipsis.

## 0.3.1 — 2026-10-07

The band glitches while a reply streams; prompts log once.

- Text arriving for the band marks it as moving, so the chat redraws it from the first word instead of waiting for something else to animate.
- A prompt seen twice in quick succession is logged and counted once.

## 0.3.0 — 2026-10-07

Subagent tracking, prompts in the log, threat fix.

- The threat matrix reads the command itself, not its description.
- Prompts you send appear in the Activity log; agent reports and notifications don't.
- Subagents are numbered: clustered radar contacts, A1 log lines, a working count under the core, and a lane each in the DONE timeline.
- Held stream text reaches the transcript even if the stream breaks.
- DONE rows claim one turn record each; settled entrances are kept capped.

## 0.2.0 — 2026-10-07

Layered architecture, streaming glitch.

- Split the hooks module into lib, theme, domain, motion, raster, runtime and features; `register.tsx` only composes.
- One palette per mode, one tool table, one Pill and SpeakerRow, one dot canvas shared by the radar and the core.
- Replies stream into the band above the prompt and glitch as they settle, then land in the transcript unchanged and in order.
- Every glitch effect runs on the shared 30 fps frame clock.

## 0.1.6 — 2026-10-07

- Replies glitch as they land, without retyping: letters and digits flicker to noise for 0.6 s and the row jitters; markdown symbols stay put.

## 0.1.5 — 2026-10-07

- Replies land as streamed: no decrypt replay over finished text.

## 0.1.4 — 2026-10-07

- The core trace keeps past states as it scrolls; new states enter on the right.

## 0.1.3 — 2026-10-07

- The chat animates at 30 fps; the stream meter redraws per sample.

## 0.1.2 — 2026-10-07

- Radar and core draw at 30 fps while working. Idle they draw at 7.5 fps on a scene clock slowed to 0.4x, and the pane clock redraws once a minute.
- Compass labels are gone.

## 0.1.1 — 2026-10-07

- Tool text and prompts show in full instead of truncating: chat tool rows, MCP arguments, grouped lookups, the YOU row and the Activity log wrap, and the log fills its room by wrapped rows.

## 0.1.0 — 2026-10-06

- First release: the radar HUD mod for Claude Code.
