# River

River is a small dog that runs your daily task check-in. It is an
[MCP](https://modelcontextprotocol.io) server: say "good morning" (or "bom dia")
to your agent and River shows how your projects are going in the current cycle,
today's priorities, and asks what you finished and what you want to work on next.

![An agent answering "good morning" with River's check-in: the user checks two finished tasks in a form, picks the next task, and River shows the updated progress bars, today's priorities and the picked task's notes](docs/demo.gif)

From 18:00 the check-in looks back at the day instead:

```
   / \__          _
  (    @\___ _ __(_)_   _____ _ __
  /         O '__| \ \ / / _ \ '__|
 /   (_____/| |  | |\ V /  __/ |
/_____/   U |_|  |_| \_/ \___|_|

 Good evening! Here's your cycle (day 3 of 7):

 ◐ website   █████████████░░░░░░░   67%
 ◐ travel    ██████████░░░░░░░░░░   50%

 Today you finished 3 tasks:
  website   ✓ Fix the contact form validation
            ✓ Update the sitemap
  travel    ✓ Book hotel in Lisbon

 Tomorrow's priorities
  1. [website] Deploy to production   !1
  2. [travel] Renew the passport
```

- **Your lists stay where they are.** River reads Markdown task lists from a
  file, a URL (a shared doc, a gist) or text you paste, and never moves your
  tasks somewhere else.
- **Cycles.** Progress is measured over a cycle (a week by default), so old
  finished work doesn't inflate today's bars.
- **Check-in by time of day.** Morning and afternoon: today's priorities. From
  18:00: what you finished today and tomorrow's top 3.
- **Marks tasks done.** In a file River checks the box itself, changing only
  that line. For a URL your agent edits the source, or River keeps the mark
  locally.
- **English and Brazilian Portuguese.**

## Install

River needs Node.js 20 or later. Every client runs it the same way:

```
npx -y @erikacarvalh0/river-organizer
```

The first check-in asks where your lists are (`river_setup`). You can also say
"set up River".

### Claude Code

Install the plugin. It adds the server and a hook that starts the check-in when
your whole message is a greeting:

```
/plugin marketplace add erikacarvalh0/mcp-river-organizer
/plugin install river-organizer@river
```

Or add only the server:

```
claude mcp add river -- npx -y @erikacarvalh0/river-organizer
```

### Cursor

Add to `~/.cursor/mcp.json` (or `.cursor/mcp.json` in a project):

```json
{
  "mcpServers": {
    "river": {
      "command": "npx",
      "args": ["-y", "@erikacarvalh0/river-organizer"]
    }
  }
}
```

### VS Code (GitHub Copilot)

Add to `.vscode/mcp.json`, or run **MCP: Open User Configuration**:

```json
{
  "servers": {
    "river": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@erikacarvalh0/river-organizer"]
    }
  }
}
```

### Codex CLI

```
codex mcp add river -- npx -y @erikacarvalh0/river-organizer
```

Or add to `~/.codex/config.toml`:

```toml
[mcp_servers.river]
command = "npx"
args = ["-y", "@erikacarvalh0/river-organizer"]
```

### Making "good morning" work everywhere

River sends instructions to the agent when it connects, telling it when to run
the check-in. Some clients don't pass those on to the model. If saying
"good morning" doesn't start a check-in, paste
[`adapters/rules/AGENTS.md`](adapters/rules/AGENTS.md) into your rules:
`AGENTS.md` (Codex), `CLAUDE.md`, Cursor rules, or
`.github/copilot-instructions.md`. Clients that support MCP prompts also get a
`/river` prompt.

## Your task lists

Any Markdown list works. Headings become projects, and the level below becomes
groups:

```markdown
# My tasks

## website

### Launch — urgent

- [ ] Deploy to production (until 20/12)
- [x] Buy the domain
- [ ] Write the privacy page !3

## travel

- [ ] Renew the passport due:2027-01-15
```

- With checkboxes, only checkbox items are tasks. Without any, every list item is.
- `!1`, `!2`, `!3` set a priority. So does a word after a dash in a heading:
  `urgent`/`urgente`, `high`/`alta`, `medium`/`média`.
- `due:YYYY-MM-DD`, `(until DD/MM)` or `(até DD/MM)` set a due date. On a heading,
  it applies to the tasks under it.
- Indented lines under a task are its notes; River shows them when you pick it.

## Tools

| Tool                 | What it does                                                       |
| -------------------- | ------------------------------------------------------------------ |
| `river_checkin`      | The check-in: progress, priorities, "anything done?", "what next?" |
| `river_status`       | The same view, without questions                                   |
| `river_update_tasks` | Marks tasks done or open                                           |
| `river_pick_task`    | Shows a task with its notes and source, to start working on it     |
| `river_set_cycle`    | Changes the cycle length or starts a new cycle                     |
| `river_setup`        | Sets up sources, cycle and language                                |
| `river_sync_source`  | Lets the agent hand River a source it couldn't read itself         |

The check-in asks with forms in clients that support MCP elicitation, and with a
numbered list in the others.

## Your data

River keeps its config and state in `~/.river-organizer/` (or `$RIVER_HOME`),
readable only by you: your sources, cycle history and, for URL sources, the last
copy of each list. It sends nothing anywhere: the only network request it makes
is reading a URL source you configured.

## Development

```
npm install
npm test          # vitest
npm run lint
npm run typecheck
npm run build     # dist/
```

The design is in [`docs/SPEC.md`](docs/SPEC.md).

## License

MIT
