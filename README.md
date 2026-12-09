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
| `/sonar debrief` | Sum up the session: turns, actions by kind, files touched, peak threat, cost |
| `/sonar off` | Stand down and restore the normal chat, with the debrief |

While the skin is on, ` ```mermaid ` blocks in Claude's replies are drawn as diagrams: flowcharts (`TD`, `LR`, `BT`, `RL`), sequence, state, class and ER diagrams, pie charts (as bars), gantt charts (with `YYYY-MM-DD` dates) and timelines. Other diagram kinds stay as code.

In the pane, the files total opens a heat chart of the files edited, hottest first, with each one's edits and reads. While subagents run, an Agents section lists each one: working or idle, its calls, and its latest.

The usage gauges forecast: while a window is filling fast enough to run out before it resets, its gauge says when (`full ~40m`), and a toast warns once when that is under 45 minutes away.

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
| `domain/` | The rules: tool kinds, the threat matrix, usage windows and their pace, file heat, how calls read, the debrief, spinner words | No |
| `motion/` | The 30 fps frame clock, text effects (decode, glitch, glint), entrances | No |
| `raster/` | Pure drawings to cells: radar, AI core, shimmer, meter, timeline, voiceprint | No |
| `diagram/` | Mermaid flowcharts, sequence, state, class and ER diagrams, pies, gantt charts and timelines, laid out in box-drawing characters | No |
| `runtime/` | Session state: the scene clock, the live feed and stream pacing, the HUD, what is on screen | No |
| `features/` | Hooks: lifecycle and clocks, telemetry, the stream, the chat skin, the pane | Yes |

Three rules come from the engine's static scan of hooks modules, and shape the layout:

- `$` is handed only to functions in the same file, so everything below `features/` is pure, and the clocks reach the engine through a small `Ports` interface built where the session starts.
- Each file that reads or writes state declares its own `atom(...)` with literal names; their starting values live once, in `runtime/state.ts`.
- One hook per event and matcher: `turn.step` both counts the stream for the meter and paces it.

