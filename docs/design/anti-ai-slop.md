# Klopino — design guidelines against generic AI UI

> Companion to the design tokens in `apps/web/src/index.css`. The tokens
> say what our design **is**; this document says what it must **never** drift into.
> Treat it like CLAUDE.md for UI: a screen that violates a hard ban fails review.

## Why this exists

An LLM answers an open design question with the **most statistically common** option
in its training data. So unguided AI UI collapses onto a handful of defaults —
competent, but generic and instantly recognizable as machine-made ("slop"). The
fix is not "try harder to be creative"; it's **explicit constraints + ruthless
removal of the known defaults**. This file is that constraint list.

---

## The slop we refuse (HARD BANS)

### Color & surface

- **No gradients as decoration** — no gradient buttons, gradient hero text, gradient
  card backgrounds "to look modern." Fills are **solid**. (The one allowed gradient
  is a photographic/scrim overlay for legibility, or a single deliberate brand wash
  used once — never on controls.)
- **No glow / neon** — no `box-shadow` glow on buttons or cards, no unprompted neon
  accent. Glowing gradient buttons are the most obvious tell — banned.
- **No glassmorphism** — frosted-blur translucent cards were the 2022 LLM default.
  We use **solid surfaces + a 1px hairline border**.
- **No purple / indigo / violet** — the Tailwind `indigo-500` default that saturates
  AI output. Our accents are **terracotta / honey**, deliberately and sparingly.
- **No uniform shadow on everything** — the same shadow on cards, buttons, and badges
  is a dead giveaway. Elevation is **meaningful**: a card may get a soft shadow, a
  button never glows, a badge is flat.
- **No colored left-border cards** — the 3–4px colored stripe on a card/blockquote is
  a classic tell. Separate with **spacing + a full hairline border**, not a decorative stripe.

### Layout & composition

- **No floating blocks** — no free-floating cards scattered over a gradient/void.
  Content sits on an honest grid with real alignment.
- **No centered-hero + three-cards + badge-above-the-H1** — the template landing.
- **Don't center everything.** Real content reads left-aligned; center only with a reason.

### Iconography

- **No icon soup** — not an icon on every label. Icons aid **recognition** (actions,
  status), never decorate.
- **No sparkle / star ("✨"), no "magic/AI" clichés, no emoji-as-icons.** Banned outright.
- **One icon set, one weight per context** (Phosphor). No mixing libraries.

### Typography

- **No Inter-for-everything** (the default sans). We use **Commissioner** (body) +
  **Bitter** (display) — chosen on purpose, Cyrillic-capable.
- **No decorative serif-italic accent words, no sprinkled ALL-CAPS labels** that carry
  no meaning.
- **Underline means "link" — nothing else.** No decorative underlines, no underline-as-flourish.
- **No low-contrast body text.** WCAG **AA** minimum, enforced by our token-contrast gate.

### Motion

- **No scattered animation** — not everything fading/sliding/bouncing. Motion is
  **sparse and purposeful**; one orchestrated moment beats ten effects. Always honor
  `prefers-reduced-motion`.

---

## The principles we hold (the DO)

1. **Voice, never neutral.** Commit to intent (restrained is fine; safe-default is not).
2. **Structure encodes meaning.** Numbering / eyebrows / dividers only when the content
   *is* a sequence or hierarchy — never `01 / 02 / 03` as decoration.
3. **One signature, everything else quiet.** Spend boldness once; discipline the rest.
   Before shipping, "remove one accessory."
4. **Typography carries personality.** Intentional scale/weight; Bitter's slab character
   used with restraint — not as a neutral delivery vehicle.
5. **Motion serves the subject.** Sparse, purposeful, reduced-motion-safe.
6. **Copy is design material.** Plain, active, user-side language; name things by what
   people do (`Preuzeto`, not "confirm reservation status"). Errors **direct**, empty
   states **invite** — in the interface's voice, through i18n + the glossary.
7. **Quality floor, unannounced.** Responsive to 360px, visible keyboard focus, AA
   contrast, fully keyboard-usable.
8. **The design system is law.** Every color a named token, every element from our
   component set. No improvised hex, no one-off shadow, no Tailwind default color.

---

## Our specific trap (be honest)

Klopino's own direction — **warm cream background + a serif display + a terracotta
accent** — is *literally one of the three most common AI-default looks.* We chose it
deliberately (it fits food/bakery and it's Serbian-market-warm), so we keep it — but
the palette **alone will not distinguish us. Execution will.** We differentiate by:

- **Real, warm photography** (the venue's own) — never stock, never gradient stand-ins.
- **Bitter** — a sturdy **slab** serif used with restraint — deliberately *not* the
  generic high-contrast editorial serif (Fraunces / Instrument Serif) every AI page
  reaches for.
- **Meaningful structure** (the day's real operational data), **solid surfaces**, and
  **semantic** status color — terracotta only where it means "primary action," honey
  only where it means "savings/highlight." Never ambient decoration.
- **Restraint.** If a screen feels busy, cut, don't add.

---

## Review checklist (run before shipping ANY screen)

The screen **fails** if any is true:

- [ ] A gradient, glow, or glass surface exists for decoration.
- [ ] Any purple / indigo / violet appears.
- [ ] The same shadow sits on cards **and** buttons **and** badges.
- [ ] A decorative colored left-border stripe.
- [ ] An icon decorates rather than aids (especially sparkle / star / emoji).
- [ ] A decorative underline (an underline that is not a link).
- [ ] Centered layout without a reason, or cards floating on a gradient.
- [ ] Inter or any non-token font; any text failing AA.
- [ ] More than one element competing to be the "signature."
- [ ] Copy that names system internals, or sells instead of directs.
- [ ] Motion that doesn't serve, or no reduced-motion fallback.

**Pass =** every bold choice is justified by the brief, everything else is quiet, and
the screen *could only be Klopino.*

---

## Applied to the dashboard ("Vodi dan" — next screen)

The dashboard's single job: a venue worker runs the whole day **at a glance**. So:

- **The hero is the day's real state** — bags left, pickups waiting, the no-show
  deadline counting down. Operational truth as the thesis, **not** a decorative
  stat-card-with-a-gradient.
- **Dense, glanceable, honest grid.** Solid cards, hairline borders, **semantic status
  pills** from our tokens. No floating, no glow, no glass.
- **The pickup is the one signature moment** — the 4-digit code entry / confirm. Make
  it confident and large; keep everything around it quiet.
- **One accent job:** terracotta = the primary action (confirm pickup). Everything else
  neutral or semantic. Honey only for a genuine "saved / savings" highlight.

---

## Sources

- [Anthropic frontend-design skill — AI-default calibration] (the three default looks; "spend boldness in one place")
- [MindStudio — Avoiding AI Slop with a design-system approach](https://www.mindstudio.ai/blog/claude-design-avoid-ai-slop-design-system)
- [925studios — AI-slop web design: spotting & fixing generic sites](https://www.925studios.co/blog/ai-slop-web-design-guide)
- [Developers Digest — 16 AI design-slop patterns](https://www.developersdigest.tech/blog/ai-design-slop-and-how-to-spot-it)
- [vibecoded-design-tells — Reddit-mined ranking of AI-build tells](https://github.com/JCarterJohnson/vibecoded-design-tells)
- [DEV — why every AI site looks the same (Tailwind indigo-500)](https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p)
- [impeccable.style](https://impeccable.style/docs/) — "loud or restrained, never neutral"
