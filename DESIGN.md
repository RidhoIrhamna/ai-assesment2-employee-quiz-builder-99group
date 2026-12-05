# DESIGN.md — 99 Group Employee Quiz Studio (`pretty-ui` Contract)

> Design contract adhering to the `ummydev/pretty-ui` anti-AI-slop methodology: semantic color tokens, editorial typography pairing, warm residential contrast, continuous pipeline ledger hierarchy, and distraction-free reading measures.

---

## 1. Aesthetic Direction — *Warm Architectural Editorial*
Designed to feel like a calm, high-trust PropTech L&D publication for **99 Group** (`Rumah123`, `99.co`, `SRX`) rather than a generic SaaS dashboard:
- **Warm Linen Canvas (`#F6F3EC`)** paired with **Tactile Ivory Surfaces (`#FFFDF9`)** and **Oatmeal Insets (`#EFECE3`)** replaces cold slate/gray hospital grids.
- **Deep Botanical Forest (`#1E5B45`)** anchors primary actions and verified mastery; **Warm Terracotta Clay (`#B4532A`)** highlights Critic revisions, guardrails, and attention points.
- **No generic AI tells:** zero rainbow badge soup, zero purple-to-blue gradient glows, zero repetitive boxy cards where a continuous editorial rail or hairline list communicates cleaner hierarchy.

---

## 2. Semantic Color Tokens (`src/app/globals.css`)

| Token | Hex | Role |
| :--- | :--- | :--- |
| `--bg-paper` | `#F6F3EC` | Primary page canvas (warm architectural linen) |
| `--bg-surface` | `#FFFDF9` | Elevated editorial cards & quiz reading sheet |
| `--bg-inset` | `#EFECE3` | Inputs, workplace scenario callouts, track fills |
| `--border-hairline` | `#E4DDD0` | Subtle structural dividers & card outlines |
| `--border-strong` | `#CFC5B4` | Interactive borders & active hover outlines |
| `--ink-primary` | `#1C2420` | Deep forest-charcoal body & heading ink |
| `--ink-secondary` | `#515B55` | Supporting descriptions & subtitles |
| `--ink-muted` | `#7A847E` | Micro-labels, timestamps, quiet metadata |
| `--accent-forest` | `#1E5B45` | Primary CTA, active progress, verified pass states |
| `--accent-forest-hover` | `#164635` | Primary CTA hover state |
| `--accent-sage` | `#E6F0EB` | Subtle tint for verified selections & active tags |
| `--accent-clay` | `#B4532A` | Critic patch loop highlights & off-topic guardrails |
| `--accent-clay-soft` | `#FAF0E9` | Warm clay alert / diff background |
| `--status-rose` | `#B42318` | Incorrect answer & fatal pipeline error ink |
| `--status-rose-soft` | `#FEF3F2` | Soft rose error surface |

---

## 3. Typography Hierarchy
- **Display Serif (`--font-display`):** `"Instrument Serif", Georgia, "Times New Roman", serif` — tight tracking (`-0.015em`), used for the studio headline, quiz title, final score, and question stems.
- **Humanist Sans (`--font-sans`):** `"Manrope", ui-sans-serif, system-ui, sans-serif` — clear, approachable UI controls, options, and source-cited explanations.
- **Telemetry Mono (`--font-mono`):** `"JetBrains Mono", ui-monospace, monospace` with `font-variant-numeric: tabular-nums` — reserved strictly for step timings (`740ms`), token counts, question IDs (`Q1`), Critic scores (`94/100`), and source citations (`[S1]`).

---

## 4. Layout & Component Rules
1. **Asymmetric 5 / 7 Workspace:** Left composer (`lg:col-span-5`) pairs with a continuous vertical **Pipeline Ledger** (`lg:col-span-7`) using a `border-l` timeline rail instead of nested boxy cards.
2. **Centered Editorial Reading Sheet (`max-w-3xl`):** The interactive `QuizRunner` and `QuizResultsPanel` step away from the 2-column control strip into a calm, focused reading width with blockquote-style workplace scenarios (`border-l-2 border-[var(--accent-forest)]`).
3. **Human Microcopy:** Direct, natural editorial labels (*"Build a quiz"*, *"Pipeline ledger"*, *"99 Group context"*) without robotic numbered panel headers.
