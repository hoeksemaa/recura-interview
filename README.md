# Recura final-round prep

Prep for the final-round interview for **Software Engineer, Recura** (PatientNow).

| | |
|---|---|
| **When** | Monday, December 14, 2026, 2:00–3:00 pm ET |
| **Where** | 300 Kent Avenue, Suite 609, Brooklyn, NY 11249 (onsite) |
| **What** | System design. A collaborative whiteboard session, 60 minutes. Not a coding interview. |
| **Panel** | Jake Zegil (CTO, Recura), Daniel Gavidia (Engineering Manager, R&D), Peter Boling (Software Engineer, R&D) |

## Read in this order

1. [process.md](process.md): the full interview process, and the final round in the company's own words. **Start here.**
2. [game-plan.md](game-plan.md): what to do in each part of the 60 minutes, with phrases to use.
3. [practice/](practice/): six Recura-shaped design problems with worked answers. Do them aloud at a whiteboard.
4. [primer.md](primer.md): SMS and voice basics, HIPAA basics, and the patterns that come up in messaging systems.
5. [company.md](company.md): PatientNow and Recura: products, history, market, and hard problems.
6. [day-of.md](day-of.md): logistics, a one-page cheat sheet, and questions to ask the panel.

## Prep schedule

- [ ] **Fri evening (1 h):** read `process.md`, `game-plan.md`, and `company.md`.
- [ ] **Sat morning (1.5 h):** do practice 06 (patient portal) aloud, 45 min with a timer. Compare with the worked answer and score it.
- [ ] **Sat morning (1 h):** do practice 02 aloud the same way.
- [ ] **Sun (paper only, 1–2 h):** print `day-of.md` and practice 01, 03, 04, and 05. Sketch each design on paper from the prompt only.
- [ ] **Mon morning (1.5 h):** do your weakest practice problem again, aloud. Read `day-of.md`. Stop prep at noon.
- [ ] **Mon 1:30 pm:** leave, to arrive 10 minutes early.

## Dashboard

**https://recura-final-round.vercel.app**

The dashboard shows these files, and tracks the prep checklist and practice scores in your browser. Build it with `npm run build`, and deploy it with `npm run deploy`.

## The one idea to keep

The panel scores **how you think**, not a perfect diagram. Say each decision and its reason out loud, as a decision: no "I think", no "maybe". Start simple. Add complexity only when a requirement makes it necessary. Recura's scale is modest (thousands of practices, not millions of users), so correctness, reliability, tenant isolation, and HIPAA matter more than raw throughput.
