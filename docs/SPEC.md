# river-organizer — MVP Specification

> Status: draft v0.2 · Last updated: 2026-12-12

River is a small dog who helps you organize your day. `river-organizer` is an
MCP server (plus optional agent adapters) that gathers tasks from the sources
you choose. When you greet your agent, it shows your priorities and per-project
progress for the current cycle. Then it asks what you want to work on.

---

## 1. Goals

1. **Daily check-in.** A standalone greeting ("bom dia", "good morning", "vamos
   começar"…) or a status question ("quais as prioridades de hoje?", "how are my
   tasks for the week?") triggers a check-in.
2. **Interactive update.** During the check-in the user can mark tasks as done
   from a selectable list.
3. **Progress per project.** Each tracked project shows a progress bar for the
   current cycle.
4. **Configurable cycle.** The user decides when progress resets: every 7, 15 or
   30 days, or a custom number of days.
5. **Pick a task.** The check-in ends by asking whether the user wants to work
   on a task, and offers a list to choose from.
6. **Bilingual.** River answers in Portuguese (pt-BR) or English, matching the
   user's language.
7. **Portable.** The core works in any MCP client. Agent-specific adapters add
   deterministic triggering where the agent supports it.
8. **Delightful CLI output.** Every check-in starts with an ASCII banner of River.

### Non-goals (MVP)

- Sources other than local Markdown files and Claude Docs (Notion, GitHub
  Issues and Todoist come later; see §11).
- Creating, editing or deleting tasks. In the MVP River reads tasks and marks
  them done or undone.
- Multi-user or shared state.
- Notifications or scheduled check-ins.

### Conventions

- All code, docs, commits, identifiers and comments are in **English**.
  User-facing strings come from locale files (`en`, `pt-BR`). Task text is
  never translated: it is shown exactly as written in the source.
- Workflow: Claude implements each backlog story in its own branch and opens a
  pull request. Erika reviews and merges. Commits follow Conventional Commits
  (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).

---

## 2. Architecture

```
┌────────────────────────── Activation layers ──────────────────────────┐
│ 1. Agent hook (Claude Code UserPromptSubmit) — deterministic           │
│ 2. Project rules snippet (AGENTS.md / CLAUDE.md / Cursor rules)        │
│ 3. MCP server `instructions`                                          │
│ 4. MCP prompt `/river` — manual fallback, works almost everywhere      │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ agent calls tools
┌───────────────────────────────▼───────────────────────────────────────┐
│                       MCP server (core product)                       │
│  tools ─► services (checkin, cycle, progress) ─► source adapters      │
│                    │                                  │               │
│               renderer (banner, bars, i18n)     markdown (MVP)        │
│                    │                     claude-doc (MVP, bridged)    │
│                    │                             notion (later)       │
│               state store (~/.river-organizer)                        │
└───────────────────────────────────────────────────────────────────────┘
```

### Tech stack

| Concern            | Choice                                                                                                  |
| ------------------ | ------------------------------------------------------------------------------------------------------- |
| Language / runtime | TypeScript, Node.js ≥ 20                                                                                |
| MCP                | `@modelcontextprotocol/sdk` (stdio transport)                                                           |
| Validation         | `zod`                                                                                                   |
| Tests              | `vitest`                                                                                                |
| Lint / format      | `eslint` + `prettier`                                                                                   |
| Distribution       | scoped npm package `@erikacarvalh0/river-organizer`, runnable with `npx @erikacarvalh0/river-organizer` |

### Repository layout

```
mcp-river-organizer/
├── src/
│   ├── index.ts              # server bootstrap, instructions, tool/prompt registration
│   ├── tools/                # one file per tool
│   ├── services/             # checkin, cycle, progress, priorities
│   ├── sources/
│   │   ├── types.ts          # SourceAdapter interface
│   │   ├── markdown.ts
│   │   └── claude-doc.ts     # bridged: parses a snapshot sent by the agent
│   ├── store/                # config + state persistence
│   ├── render/               # banner, progress bars, task lists
│   └── i18n/                 # en.json, pt-BR.json, t()
├── adapters/
│   ├── claude-code/          # plugin manifest, hook, .mcp.json
│   └── rules/                # AGENTS.md snippet
├── test/
└── docs/
    └── SPEC.md
```

---

## 3. Data model

### 3.1 Config: `~/.river-organizer/config.json`

```jsonc
{
  "version": 1,
  "language": "auto", // "auto" | "en" | "pt-BR"
  "cycle": { "lengthDays": 7, "startedAt": "2026-12-07" },
  "sources": [
    { "id": "personal", "type": "markdown", "path": "~/notes/tasks.md" },
    { "id": "pending", "type": "claude-doc", "url": "https://claude.ai/artifact/<doc-id>" },
  ],
}
```

The home directory can be overridden with the `RIVER_HOME` env var. Tests rely on this.

### 3.2 State: `~/.river-organizer/state.json`

```jsonc
{
  "version": 1,
  "cycles": [
    {
      "startedAt": "2026-12-07",
      "endsAt": "2026-12-14", // exclusive
      "completions": {
        // taskId -> ISO timestamp
        "personal:travel:3f2a91": "2026-12-09T10:12:00Z",
      },
    },
  ],
  "lastCheckinAt": "2026-12-12T09:01:00Z",
  "snapshots": {
    // last known state of bridged sources
    "pending": { "syncedAt": "2026-12-12T09:00:40Z", "doneIds": ["abc123def45.10"] },
  },
}
```

### 3.3 Task (in memory)

```ts
interface Task {
  id: string; // `${sourceId}:${ref}`
  ref: string; // source-native id (see below)
  sourceId: string;
  project: string; // display name (top-level grouping)
  group?: string; // optional sub-grouping inside a project
  text: string;
  notes?: string; // extra paragraphs under the task, shown on pick
  done: boolean;
  priority?: 1 | 2 | 3; // 1 = highest
  due?: string; // YYYY-MM-DD
}
```

`ref` depends on the source:

- **markdown:** `${projectSlug}:${hash(text)}`. Editing the task text produces
  a new task. This is an accepted limitation of the MVP.
- **claude-doc:** the list item's block id, which stays the same when the text
  is edited.

---

## 4. Sources (MVP)

There are two kinds of source:

- **Direct:** the server reads and writes the source itself (`markdown`).
- **Bridged:** the server has no access to the source, but the agent does
  through one of its own tools (`claude-doc`). The agent reads the source and
  sends a snapshot to River. River parses it, and tells the agent which changes
  to write back.

Bridged sources let River use anything the agent can reach (Claude Docs now,
Notion or GitHub later) without storing credentials.

### 4.1 Markdown source (direct)

A tracked file follows these rules:

- Each `##` heading is a **project**. Tasks before the first heading go to an
  `Inbox` project.
- Each GitHub-style checkbox (`- [ ]` / `- [x]`) is a **task**.
- Optional inline markers:
  - priority: `!1`, `!2`, `!3`
  - due date: `due:2026-12-15`
- Nested checkboxes are separate tasks of the same project. The MVP keeps no
  parent/child relation.

```markdown
## travel

- [ ] Book hotel in Lisbon !1 due:2026-12-13
- [x] Pay deposit

## career

- [ ] Prep for interview !2
- [ ] Update portfolio
```

**Write-back:** marking a task done toggles `[ ]` to `[x]` in place. River edits
only that line and keeps the rest of the file byte-for-byte. If the line can no
longer be found (the file changed), the tool returns a clear error. It never
guesses.

### 4.2 Claude Docs source (bridged)

The reference test source is a real task doc. Its link lives only in the local
config and is never committed. Its structure defines the parsing rules:

| Doc element                                          | River concept                     |
| ---------------------------------------------------- | --------------------------------- |
| `#` heading                                          | ignored (doc title)               |
| `##` heading (`Work`, `Side projects`, `Career`)     | **project**                       |
| `###` heading (`1. Website launch — urgente (2/10)`) | **group** inside the project      |
| Checklist item (`listItem` in a `kind='check'` list) | **task**; `checked='true'` → done |
| Extra paragraphs inside a checklist item             | task `notes`                      |
| Plain paragraphs, the byline, non-check lists        | ignored                           |

Parsing rules for the `###` heading text:

- The leading number (`1.`) is dropped from the group name.
- A priority word after `—` sets the priority of every task in the group:
  `urgente`/`urgent` → 1, `alta`/`high` → 2, `média`/`media`/`medium` → 3.
- A trailing `(n/m)` count is treated as **display text and ignored**. River
  computes progress from the checkboxes (see open question 4).
- A date range (`07/12 a 20/12`) is ignored in the MVP.

Parsing rules for task text:

- A due date `(até DD/MM)` or `(until DD/MM)` sets `due`. The year is the next
  occurrence of that day counting from the cycle start.
- Tasks without a `###` heading belong to the project directly.

**Snapshot format.** The agent sends the doc tab's body as returned by the
Claude Docs `read` tool with `payload: {"kind":"view"}`: the XML string from
`data.xml`, plus `rev`. The block ids in that XML become task `ref`s.

- If `complete` is `false`, the agent must follow `next` and send every part.
- This XML is an internal format of Claude Docs, not a public API. The parser
  must fail loudly on unknown structure: it reports the offending element and
  never drops tasks silently.
- Fixture: `test/fixtures/` holds a **synthetic** doc with the same structure
  (projects, groups with priorities and counts, checked items, notes, due
  dates). The real doc's content is personal and is never committed.

**Write-back.** When the user marks tasks done, River does not edit the doc. It
returns a `writeBack` block that the agent must apply with its Claude Docs
`update` tool:

```jsonc
{
  "writeBack": [
    {
      "sourceId": "pending",
      "tool": "claude-docs.update",
      "docUrl": "https://claude.ai/artifact/<doc-id>",
      "nodeId": "0000aaaa-1111",
      "baseRev": 70,
      "changes": [{ "blockId": "abc123def45.42", "checked": true }],
    },
  ],
}
```

River records the completion right away. If the agent reports a failed
write-back (`river_update_tasks` with `writeBackFailed`), River rolls the
completion back.

**Completion time.** For a bridged source River only sees state at sync time. A
task that is done in the new snapshot but was open in the previous one is
counted as completed at the sync time.

### 4.3 SourceAdapter interface

```ts
interface SourceAdapter {
  type: string;
  mode: "direct" | "bridged";
  validate(config: unknown): Promise<void>; // throws a user-readable error
  listTasks(): Promise<Task[]>; // bridged: from the last snapshot
  ingest?(snapshot: unknown): Promise<Task[]>; // bridged only
  setDone(taskIds: string[], done: boolean): Promise<WriteBack | void>;
}
```

---

## 5. Cycle & progress

- `cycle.lengthDays` ∈ {7, 15, 30} or any integer from 1 to 365 (custom).
- A cycle covers `[startedAt, startedAt + lengthDays)`. On every tool call the
  server checks the date. If the current cycle has ended, it closes that cycle
  and opens new ones back to back until one contains today. Cycles are never
  skipped silently, so history stays continuous.
- **Reset semantics:** a reset never edits the user's source files.
  - Tasks completed in a previous cycle are left out of the new cycle's view and
    progress.
  - Open tasks carry over.
- **Progress per project** = `done / total`. Only tasks that belong to the
  current cycle count: tasks open now, plus tasks completed during this cycle.
  - A task that was already `[x]` when River first saw it counts as completed
    at that moment, so it falls in the current cycle.
- The check-in shows the cycle day: "day 3 of 7".

### Today's priorities

From the open tasks, River picks the top N (default 5), sorted by:

1. overdue (`due < today`)
2. due today
3. priority `!1`, then `!2`, then `!3`
4. source order

---

## 6. MCP surface

### 6.1 Server instructions

```
river-organizer is a daily task check-in assistant.
Call `river_checkin` ONLY when the user's ENTIRE message is a standalone
greeting or check-in (e.g. "bom dia", "boa tarde", "boa noite",
"vamos começar", "good morning", "let's start") or a question about their
tasks or priorities (e.g. "quais as prioridades de hoje?",
"how are my tasks for the week?").
Do NOT call it when a greeting is part of a longer, unrelated request.
Pass `language` matching the user's message ("pt-BR" or "en").
Show the tool's text output to the user verbatim inside a code block.
When a tool result contains `needsSync`, read each listed source with your own
tools and call `river_sync_source`, then call the original tool again.
When a tool result contains `writeBack`, apply every change with your own tools
before replying, and report failures with `river_update_tasks`.
```

### 6.2 Tools

| Tool                 | Input                                                             | Behavior                                                                                                                                                                         |
| -------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `river_setup`        | `{ language? }`                                                   | Onboarding. Asks for sources (paths) and the cycle length through elicitation, then validates and saves the config. Can run again to reconfigure.                                |
| `river_checkin`      | `{ language, scope?: "today" \| "week" }`                         | Main flow (§7). If no config exists, redirects to the setup flow first. If a bridged source has no snapshot from the last 10 minutes, returns `needsSync` instead.               |
| `river_sync_source`  | `{ sourceId, snapshot }`                                          | Bridged sources only. Parses the snapshot (§4.2), stores it, detects completions since the previous snapshot. Returns a short summary (tasks found per project, parse warnings). |
| `river_update_tasks` | `{ taskIds: string[], done: boolean, writeBackFailed?: boolean }` | Marks tasks done or undone. Direct sources are written immediately; bridged sources return `writeBack`. Also the fallback when elicitation is unavailable.                       |
| `river_pick_task`    | `{ taskId }`                                                      | Returns the full context of the chosen task so the agent can start working on it. Fallback for the final selection.                                                              |
| `river_set_cycle`    | `{ lengthDays, restartNow?: boolean }`                            | Changes the cycle length. With `restartNow`, a new cycle starts today.                                                                                                           |
| `river_status`       | `{ language }`                                                    | Read-only: banner + progress + priorities, with no interaction.                                                                                                                  |

All tool output is plain text (Unicode, no ANSI colors), so it renders the same
in every client.

### 6.3 Prompt

- `river` → "Run my River check-in." Clients that support prompts show it as
  `/river`.

---

## 7. Check-in flow

```
river_checkin
 ├─ no config? ──► setup flow (§8) ──► continue
 ├─ bridged source stale? ──► needsSync ──► agent syncs ──► river_checkin again
 ├─ roll cycle if needed (§5)
 ├─ load tasks from all sources
 │   └─ a source fails → warn inline, continue with the others
 ├─ render: banner + greeting + cycle day + progress bars
 │          + today's priorities (morning/afternoon) or evening recap
 ├─ elicit #1 "Anything done? Select tasks to mark as done" (multi-select, open tasks)
 │   └─ apply updates → re-render the progress bars
 ├─ elicit #2 "Want to work on something now?" (single-select: top open tasks + "Not now")
 └─ return final text (+ chosen task context, if any)
```

**Elicitation fallback.** If the client doesn't support elicitation (or the user
cancels), the tool returns the numbered list instead and tells the agent:
"ask the user which numbers to mark as done and call `river_update_tasks`; then
ask which task to work on and call `river_pick_task`".

**Language:** `language` param → `config.language` (if not `auto`) → `en`.

**Evening recap.** From 18:00 local time, the priorities list is replaced by a
recap: tasks completed today (grouped by project), then the top 3 priorities
for tomorrow. Elicit #1 stays ("anything else done today?"). Elicit #2 becomes
"Want to pick tomorrow's first task?" and the choice is shown at the top of the
next morning check-in.

```
 Good evening! Today you finished 3 tasks:
  website   ✓ Fix the contact form validation
            ✓ Update the sitemap
  travel    ✓ Book hotel in Lisbon

 Tomorrow's priorities
  1. [website] Deploy to production   !1
  …
```

---

## 8. Onboarding (`river_setup`)

1. Welcome message with the banner.
2. Elicit: task sources, one per line. River detects the type:
   - a `claude.ai/artifact/…` link → `claude-doc` (bridged);
   - anything else → a path to a Markdown file (`~` expanded).
3. Validate each source. A Markdown path must exist, be readable and parse. A
   Claude Doc triggers `needsSync` right away, so the first snapshot is parsed
   and checked during setup. Report anything that couldn't be parsed.
4. Elicit: cycle length: 7 / 15 / 30 / custom (then a number).
5. Save the config, start the first cycle today, and offer a check-in.

Without elicitation, the tool takes the same answers as optional input fields
and asks the agent to collect them from the user.

---

## 9. Rendering

### 9.1 Banner

```
   / \__          _
  (    @\___ _ __(_)_   _____ _ __
  /         O '__| \ \ / / _ \ '__|
 /   (_____/| |  | |\ V /  __/ |
/_____/   U |_|  |_| \_/ \___|_|   organizer
```

- Stored as a constant in `render/banner.ts`. A snapshot test guards it.
- Below it, a localized greeting chosen by local time: morning before 12:00,
  afternoon before 18:00, evening after that.

### 9.2 Progress bars

```
 Good morning! Here's your cycle (day 3 of 7):

 ✓ travel         ████████████████████  100%
 ◐ career         ████████████░░░░░░░░   60%
 ○ side-project   ░░░░░░░░░░░░░░░░░░░░    0%
```

- Bar width: 20 cells. Filled cells = `round(pct / 5)`. Characters: `█` and `░`.
- Icon: `✓` = 100%, `◐` = more than 0% and less than 100%, `○` = 0%.
- Project names are padded to the longest name, up to 16 characters, and
  truncated with `…` beyond that.
- Percent is right-aligned and rounded to an integer.
- Projects with zero tasks in the cycle are hidden.

### 9.3 Priorities list

```
 Today's priorities
  1. [travel] Book hotel in Lisbon   ⚠ due today
  2. [career] Prep for interview     !2
```

---

## 10. Activation adapters

### 10.1 Claude Code plugin (`adapters/claude-code/`)

- Bundles `.mcp.json` (the server) and a `UserPromptSubmit` hook.
- The hook lowercases the prompt and tests it against the patterns below. On a
  match it emits `additionalContext`:
  "Standalone greeting detected: call the `river_checkin` tool now with
  language=<pt-BR|en>."

```
^\s*(bom dia|boa tarde|boa noite|vamos começar|vamos comecar|
     good (morning|afternoon|evening)|let'?s (start|begin))
 (,?\s*river)?\s*[!.?…]*\s*(\p{Emoji}\s*)*$
```

- Messages that match: `bom dia`, `Bom dia, River! 🐶`, `good morning.`
- Messages that don't: `bom dia, me ajuda com o deploy`, `good morning team, review this PR`
- Status questions are **not** matched by the hook. They are left to the server
  instructions (§6.1).

### 10.2 Rules snippet (`adapters/rules/AGENTS.md`)

The same rule as the server instructions, written so it can be pasted into
`AGENTS.md`, `CLAUDE.md` or Cursor rules.

---

## 11. Roadmap after the MVP

- Notion source (database with a checkbox property, title and project select).
- GitHub Issues and Todoist sources.
- Create, edit and defer tasks from the check-in.
- Cycle history / weekly summary ("last cycle you finished 80%").
- Hooks for more agents (e.g. Cursor, Gemini CLI) where hook APIs exist.
- Stable task IDs that survive text edits (hidden marker comments).

---

## 12. Backlog (MVP)

| ID    | Story                                                      | Acceptance criteria                                                                                                                                                                                     |
| ----- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RO-01 | Project scaffold                                           | TS + SDK + vitest + eslint/prettier; `npm test` and `npm run build` pass; the server starts over stdio and completes the MCP handshake.                                                                 |
| RO-02 | Config & state store                                       | Reads and writes under `RIVER_HOME`; creates the directory; versioned schema validated with zod; a corrupt file produces a readable error and is never overwritten.                                     |
| RO-03 | i18n                                                       | `t(key, lang, vars)` with `en` and `pt-BR`; a test fails if a key is missing in either locale.                                                                                                          |
| RO-04 | Markdown parser                                            | Parses projects, tasks, `!n` and `due:` per §4.1; Inbox rule; tested with fixtures.                                                                                                                     |
| RO-05 | Markdown write-back                                        | Toggles only the target line; the rest of the file is byte-identical; returns an error if the line is missing.                                                                                          |
| RO-06 | Cycle engine                                               | Rollover over multiple elapsed cycles; custom lengths; uses an injectable clock; tested at boundaries.                                                                                                  |
| RO-07 | Progress & priorities                                      | Formulas and sort order from §5; unit tests.                                                                                                                                                            |
| RO-08 | Renderer                                                   | Banner, bars and lists from §9; snapshot tests; Unicode only.                                                                                                                                           |
| RO-09 | `river_status`                                             | Read-only end-to-end output; integration test with a fixture file.                                                                                                                                      |
| RO-10 | `river_setup`                                              | Elicitation flow plus the fallback; validation errors are localized.                                                                                                                                    |
| RO-11 | `river_checkin`                                            | Full flow from §7 with elicitation, plus the fallback text.                                                                                                                                             |
| RO-12 | `river_update_tasks`, `river_pick_task`, `river_set_cycle` | Per §6.2.                                                                                                                                                                                               |
| RO-13 | Server instructions + `/river` prompt                      | Per §6.1 and §6.3.                                                                                                                                                                                      |
| RO-14 | Claude Code adapter                                        | Plugin manifest + hook; table-driven regex tests that include the negative cases from §10.1.                                                                                                            |
| RO-15 | Rules snippet + README                                     | Install guides for Claude Code, Cursor, VS Code and Codex CLI; demo GIF of a check-in.                                                                                                                  |
| RO-16 | Elicitation spike                                          | A throwaway tool that elicits a multi-select list in Claude Code; findings (what renders, limits) recorded in `docs/notes/elicitation.md`. Not merged into `src/`.                                      |
| RO-17 | Claude Docs parser                                         | Parses a view XML snapshot per §4.2 (projects, groups, priority words, `(até DD/MM)`, notes, checked state); ignores heading counts; fails loudly on unknown structure; tests with a synthetic fixture. |
| RO-18 | `river_sync_source` + `needsSync`                          | Stores snapshots; detects completions between snapshots; `river_checkin` returns `needsSync` for stale bridged sources.                                                                                 |
| RO-19 | Bridged write-back                                         | `river_update_tasks` returns `writeBack` for bridged tasks; `writeBackFailed` rolls the completion back. Manually verified against the reference doc.                                                   |
| RO-20 | Evening recap                                              | Per §7; uses the injectable clock; snapshot tests for morning, afternoon and evening output.                                                                                                            |

Suggested order, with the reference Claude Doc as the first real source:

1. RO-01 → 02 → 03 → 16 (setup and the elicitation spike)
2. RO-17 → 06 → 07 → 08 → 18 → 09 (first usable build: a read-only status of the reference doc)
3. RO-19 → 11 → 12 → 13 → 10 (full check-in with write-back)
4. RO-04 → 05 (Markdown source) → 20 (evening recap)
5. RO-14 → 15 (adapters and docs)

Each story is one pull request.

---

## 13. Decisions

| Date       | Decision                                                                           |
| ---------- | ---------------------------------------------------------------------------------- |
| 2026-12-12 | Test elicitation multi-select in Claude Code before building the check-in (RO-16). |
| 2026-12-12 | Evening check-ins show a recap of the day instead of priorities (§7).              |
| 2026-12-12 | Publish as the scoped package `@erikacarvalh0/river-organizer`.                    |
| 2026-12-12 | The MVP's first real source is a Claude Doc, read through the agent (§4.2).        |
| 2026-12-12 | Claude implements and opens PRs; Erika reviews and merges.                         |

## 14. Open questions

1. The reference doc keeps a manual `(n/m)` count in group headings, and some
   groups hide finished tasks, so the heading count and the checkboxes disagree
   (e.g. `(2/10)` over 8 open items). The MVP ignores heading counts. Should
   River also update them on write-back?
2. Should progress bars show one bar per project (`##`), or also one per group
   (`###`)? The MVP shows one per project; groups appear only in the
   priorities list.
