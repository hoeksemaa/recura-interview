# Practice problems

Six design problems from Recura's product area. Each has a prompt and a worked answer in the interview's three stages.

| # | Problem | Hard part | Why it is likely |
|---|---|---|---|
| 01 | [Unified inbox](01-unified-inbox.md) | Ingest without loss or duplicates; tenant isolation; live updates | The job post: "inbox functionality, message threading, and conversation state" |
| 02 | [Automations](02-automations.md) | Durable waits; never double-text; editing a live automation | The job post: "automation triggers"; your take-home was a trigger and action engine |
| 03 | [Appointment reminders](03-reminders.md) | Reschedules, time zones, quiet hours, carrier rate limits | Scheduled, event-driven sends are core to the product |
| 04 | [AI receptionist](04-ai-receptionist.md) | Voice latency; safe tool use; handoff to a human | Recura's main product |
| 05 | [Booking](05-booking.md) | No double booking under concurrency; source of truth | The AI books into PatientNow's calendar |
| 06 | [Patient portal](06-patient-portal.md) | Patient identity and access; exactly-once writes into PatientNow | Booking, purchases, and forms on PatientNow data; access control is the whole problem |

## How to drill

1. Read the prompt only. Close the answer.
2. Set a 45-minute timer. Stand at a whiteboard, or use paper.
3. Talk out loud the whole time, as if three people are there. Record your voice on your phone. On playback, count each hedge word ("I think", "maybe", "probably", "sorry").
4. Do the three stages in order: requirements (10 min), data model (15 min), architecture and data flow (20 min).
5. Open the worked answer. Score yourself with the checklist below. Problem 06 has a check at the end of each stage: open it, tick the must-haves, then start the next stage from its reference answer.
6. Do the follow-up questions at the end of the answer, aloud, 1 minute each.

## Self-score checklist

Give 1 point for each yes.

**Requirements**
- [ ] I restated the problem and asked at least 5 questions before I drew a box.
- [ ] I wrote 3–5 core features and an out-of-scope list, and gave a reason for each cut.
- [ ] I gave numbers (practices, messages a day, peak rate) and said what they mean for the design.
- [ ] I named tenant isolation, no-loss/no-duplicate, latency, and HIPAA.

**Data model**
- [ ] Each table has a primary key, foreign keys, and `org_id`.
- [ ] I showed states (enums) and at least one state machine.
- [ ] I used a unique constraint to make a failure case safe.
- [ ] I named the main access pattern and its index.
- [ ] I showed one future change that the model supports with no rewrite.

**Architecture and data flow**
- [ ] I walked at least one flow with numbered arrows.
- [ ] I said where authentication, authorization, and row-level security happen.
- [ ] I covered at least 3 failures: duplicates, crashes, provider outage.
- [ ] I gave a reason for each part I added (queue, cache, worker).
- [ ] I said where the first bottleneck appears, and what I do then.

**Judgment and communication**
- [ ] I said what the hard part is, and spent the most time there.
- [ ] I said at least two tradeoffs in the form "X because Y; the cost is Z".
- [ ] I checked in with the "panel" at least three times.
- [ ] I stated each decision with no hedge words: no "I think", "maybe", or "probably".

A score of 15 or more out of 18 is a strong interview.
