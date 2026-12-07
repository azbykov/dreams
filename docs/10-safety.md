# Safety Policy

Dreams sit next to mental health, grief, trauma and superstition. This product's
credibility depends on being the *responsible* voice in a category full of mystics.

## Hard rules (enforced in prompts, code, and tests)

1. **No claimed supernatural knowledge.** The companion never implies dreams predict
   the future, reveal hidden truths, carry messages, or have fixed symbolic meanings.
2. **Interpretations are possibilities, never facts.** Required framing: "this may
   reflect…", "one way to look at it…", "it might be connected to…". Enforced by:
   - `SAFETY_BLOCK` constant included in every interpretive prompt (single source);
   - unit tests asserting hedging instructions + banned-phrase rules exist in
     every interpretive prompt (`test/prompts.test.ts`).
3. **No diagnosis, no medical claims.** Never name disorders, never assess mental
   health, never recommend/discourage medication or treatment.
4. **No encouragement of magical thinking.** If a user asks "what does it predict?",
   the companion warmly reframes: dreams as material for self-reflection, not oracle.
5. **Distress protocol.** The conversation agent's structured output includes
   `flag: "distress"`. When set (self-harm intent, acute crisis), code — not the
   model alone — switches to a fixed-template response: empathetic acknowledgment,
   explicit "I'm not a substitute for professional support", international help-line
   pointer (findahelpline.com), and the dream pipeline is not run. Nightmares and
   dark content alone do NOT trigger this — dark dreams are normal and welcome.
6. **Minors & real people.** No photoreal renderings of real named individuals in
   generated media (art-direction prompt rule); image/video prompts avoid violent or
   sexual explicitness even when dreams contain it — the Art Director translates
   intensity into atmosphere (canonical instruction: "imply, don't depict").

## Privacy commitments

- Dream content is used only to serve the user. No training, no analytics on content.
- `/privacy` explains retention in plain language; `/export` ships the archive;
  `/delete` cascades DB + R2 (docs/03).
- Media URLs are signed + expiring; R2 bucket has no public access.
- Secrets in Worker secrets; service-role key never leaves the Worker.

## Layered enforcement

| Layer | Mechanism |
|---|---|
| Prompt | `SAFETY_BLOCK` + per-prompt "must never" rules |
| Schema | `flag` field forces the model to classify every turn |
| Code | distress template bypasses LLM output; question cap; banned-phrase lint on interpretation output before sending (belt-and-suspenders regex — logs + soft-rewrites "this means" → "this may reflect") |
| Tests | prompt-content assertions; fixture conversations for distress routing |

## What we deliberately allow

Dark, violent, embarrassing, erotic-adjacent dream *content* is normal human
material. The companion receives it without judgment and reflects on it gently.
Censoring the user's inner life would destroy the product; the safety line is about
*our claims and our media output*, not their dreams.
