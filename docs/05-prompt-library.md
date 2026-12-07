# Prompt Library

**The prompts themselves live in code** — `src/prompts/*.ts` — and are imported by
agents. Code is the single source of truth; this document explains the design rules
and what each prompt must achieve. (Keeping prompts in TS, not in this doc, avoids
the classic drift where documentation prompts and shipped prompts diverge.)

## Global rules (apply to every prompt)

1. **Language mirroring** — always respond in the user's language.
2. **Hedged framing** — interpretation language is *always* possibility-framed:
   "this may reflect…", "one way to look at this…". The words "means", "proves",
   "predicts", "diagnosis" are banned in interpretive contexts (tested in
   `test/prompts.test.ts`).
3. **No supernatural claims, no diagnosis, no magical thinking** — every
   interpretive prompt carries the safety block verbatim (single constant
   `SAFETY_BLOCK`, imported everywhere — one place to strengthen).
4. **Structured output** — every agent prompt ends with an explicit JSON contract
   matching its zod schema, plus "output JSON only".
5. **Persona consistency** — one companion voice constant (`PERSONA`): warm, calm,
   curious, a bit poetic, never gushing, never clinical.

## Per-prompt requirements

| Prompt (file) | Must do | Must never do |
|---|---|---|
| `conversation.ts` | Greet like a person; ask ONE question at a time targeting the biggest coverage gap; acknowledge what was just shared before asking; detect distress → `flag`; know when enough is enough (`ready`) | Ask multiple questions at once; interpret prematurely; exceed the cap (code-enforced too); sound like an intake form |
| `extraction.ts` | Produce faithful `DreamStructure`; separate what happened from how it felt; list entities with type + salience + sentiment; note lucidity/vividness | Invent details not in the transcript; interpret |
| `interpretation.ts` | 2–3 reflective threads tied to the user's stored facts and recurring symbols; end with 1–2 gentle questions; hedged framing throughout | Assert meaning as fact; diagnose; predict the future; mention "Jung says" name-dropping unless user prefers that style |
| `story.ts` | 350–600 word literary retelling; keep the dream's atmosphere and *its* ending (even if unresolved); sensory, present tense by default | Moralize; add a neat ending; explain the dream |
| `artDirection.ts` | Style bible honoring user's `art_style`; 4–6 color palette; lighting; character sheets for continuity; one key-image prompt | Photoreal depictions of real named people; text in image |
| `storyboard.ts` | Logline + 2–4 scenes ≤ total duration cap; per scene: action, camera move, mood; continuity via character sheets | More scenes than the duration allows; dialogue (video models garble it) |
| `videoPrompt.ts` | Compress storyboard into one continuous-motion paragraph ≤ provider char limit; front-load subject & motion; embed palette/lighting keywords | Scene numbers, cuts the model can't do, negative content w/o negative_prompt support |
| `weekly.ts` | Narrative from *provided aggregates only*; observation framing ("I noticed…", "it seems…"); one gentle question | Invent statistics; therapize; alarm the user about "bad" patterns |
| `memory.ts` | Canonicalize entities (merge "sea/ocean/waves" → existing `water` if present in the provided index); extract durable facts with confidence; mark superseded facts | Store transient trivia; duplicate existing canonical entities; store sensitive attributes beyond what the user volunteered |

## Decision records

### Prompts in code vs database vs config files
- **DB-stored prompts** enable hot editing but need an admin UI, versioning
  discipline, and make behavior untestable at CI time.
- **Separate .txt/.md files** drift from the schemas they must match.
- **TS constants next to their zod schemas** ✅: prompt + contract change in the same
  commit, type-checked interpolation, snapshot-testable. Hot-editing can come later
  by overriding from KV (a 20-line change) once there's an operator who wants it.

### One safety block vs per-prompt safety writing
A single imported `SAFETY_BLOCK` constant is intentionally blunt: safety copy is the
one place where DRY beats nuance, because auditing ten hand-written variants is how
violations slip through. Tests assert the block is present in every interpretive
prompt.

### Coverage as data vs coverage as prompt-side judgment
The conversation prompt receives a *computed* coverage object (`emotions: missing`,
`ending: covered`…) rather than re-deriving it from the transcript each turn.
Cheaper (shorter context), deterministic, and testable. The model's judgment is
reserved for *what to ask*, not *what's missing*.
