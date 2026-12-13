# Elicitation spike (RO-16)

Goal: learn how Claude Code renders MCP elicitation forms before building
`river_checkin` (RO-11) and `river_setup` (RO-10) on top of them. The check-in
needs a multi-select ("Anything done?") and a single select ("Want to work on
something now?"); setup needs free text, a select and a boolean.

The spike lives in `spikes/elicitation/server.ts`. It is throwaway code: it is
not in `src/`, not built and not published.

## What the protocol allows

Spec revision `2025-11-25` (the SDK's `LATEST_PROTOCOL_VERSION` in 1.32.2) allows
form elicitation with a flat object of primitive fields:

| Field shape               | Schema                                                      |
| ------------------------- | ----------------------------------------------------------- |
| Free text                 | `{ type: "string" }`, optional `format`, `minLength`        |
| Number                    | `{ type: "number" \| "integer", minimum, maximum }`         |
| Boolean                   | `{ type: "boolean", default }`                              |
| Single select             | `{ type: "string", enum: [...] }`                           |
| Single select with labels | `{ type: "string", oneOf: [{ const, title }] }`             |
| Multi-select              | `{ type: "array", items: { type: "string", enum: [...] } }` |
| Multi-select with labels  | `{ type: "array", items: { anyOf: [{ const, title }] } }`   |
| Multi-select limits       | `minItems`, `maxItems`, `default: [...]`                    |

No nesting, no arrays of objects. The answer is `{ action: "accept" | "decline" |
"cancel", content? }`. Multi-select arrived in `2025-11-25`; a client that only
implements `2025-06-18` may reject or flatten it, which is why the spike also
tests one boolean per task.

## Variants

| Variant             | What it checks                                                           |
| ------------------- | ------------------------------------------------------------------------ |
| `multi_untitled`    | Multi-select with the task text as the value                             |
| `multi_titled`      | Multi-select with task ids as values and titles as labels (River's plan) |
| `multi_many`        | 30 options and one very long title: scrolling, wrapping, limits          |
| `multi_constraints` | `minItems`, `maxItems` and a preselected `default`                       |
| `single_titled`     | Single select with labels plus "Not now"                                 |
| `booleans`          | Fallback: one checkbox per task                                          |
| `setup_form`        | Text, select, integer and boolean together, as in onboarding             |

## How to run it

```sh
npm ci
claude mcp add river-spike -- node --experimental-strip-types "$PWD/spikes/elicitation/server.ts"
```

Needs Node 22.6 or later. In a new Claude Code session:

1. Ask: "call spike_info". Note the client version and whether `elicitation`
   (and `elicitation.form`) is declared.
2. For each variant, ask: "call spike_elicit with variant `<name>`". Answer the
   form, then also try declining and cancelling (Esc) at least once.
3. Fill in the results below with what the form looked like and the `outcome`
   the tool returned.
4. Remove it afterwards: `claude mcp remove river-spike`.

## Smoke test (protocol level)

Run on 2026-12-12 with an SDK test client that declares `elicitation.form` and
accepts the first option of each field: all seven variants round-trip, the
values come back as sent (task ids for the titled variants, task text for
`multi_untitled`), and `spike_info` reports the declared capabilities. This
proves the server side only, not how any client renders the forms.

## Results in Claude Code

Claude Code version: _pending_

| Variant             | Renders? | How it looks / keys | Returned value | Notes |
| ------------------- | -------- | ------------------- | -------------- | ----- |
| `spike_info`        |          |                     |                |       |
| `multi_untitled`    |          |                     |                |       |
| `multi_titled`      |          |                     |                |       |
| `multi_many`        |          |                     |                |       |
| `multi_constraints` |          |                     |                |       |
| `single_titled`     |          |                     |                |       |
| `booleans`          |          |                     |                |       |
| `setup_form`        |          |                     |                |       |
| decline / cancel    |          |                     |                |       |

## Questions to answer

1. Does Claude Code render the multi-select natively, or fall back to something
   else (a text box, an error)?
2. Are `oneOf` / `anyOf` titles shown as labels, with the `const` values hidden?
3. How many options fit before scrolling, and are long titles wrapped or cut?
4. Are `default`, `minItems` and `maxItems` honoured?
5. Can the free-text field take several lines (one source per line)?
6. What do decline and cancel return, and does the agent see the tool result
   afterwards?

## Decision

_Pending the results above._ The default plan, if multi-select with labels
works: the check-in uses `multi_titled` for "Anything done?" and
`single_titled` for "Want to work on something now?", and the numbered-text
fallback (§7) covers clients without elicitation.
