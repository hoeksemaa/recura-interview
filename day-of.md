# Day of: Monday, December 14

## Logistics

| | |
|---|---|
| Time | 2:00–3:00 pm ET |
| Place | 300 Kent Avenue, Suite 609, Brooklyn, NY 11249 |
| Arrive | 1:50 pm. Check the route on Monday morning. |
| Bring | Photo ID (for building check-in), water, a pen, a small notebook |
| Wear | Startup casual |
| Contact | Courtney Walsh (recruiter), if you are late |

## Monday morning

- [ ] Read this page.
- [ ] Do one practice problem aloud, 30 minutes, at a fast pace. Record it and count the hedge words.
- [ ] Read the rubric in [process.md](process.md#the-rubric-and-how-to-show-each-item) one more time.
- [ ] Eat lunch before 1 pm.
- [ ] Stop prep at noon. Walk.

## Cheat sheet

**Three stages. Say each change of stage out loud.**

1. **Requirements (10 min).** Restate. Users. 3–5 core features. Out of scope with reasons. Numbers. NFRs: tenant isolation, no loss / no duplicates, latency, availability, HIPAA and consent. Confirm.
2. **Data model (15 min).** Entities. Keys. `org_id` everywhere. Cardinality. States as enums. Unique constraints for correctness. Access-pattern indexes. One extensibility point. Walk one example.
3. **Architecture and data flow (20 min).** Simplest version first. Numbered arrows. Second flow. Reason for each added part. Access control in three layers (authn, authz, RLS + audit). Failures: duplicates, crashes, provider down, out of order, disconnects. First bottleneck.

**Sound like this:** decision, reason, cost, move on. No "I think", "maybe", or "sorry". A gap is a next step, not a failure.

**Say these:**
- "Before I draw anything, I'll ask a few questions."
- "I'll leave X out because it does not change the core design."
- "I'll use X because Y. The cost is Z."
- "Does this match what you had in mind?"
- "Good point. That changes X. I'll update it."
- "The hard part here is X. Do you want me to go deep there?"

**Numbers:** 5,000 practices · ~1M messages a day · ~12/s average, ~60/s peak · ~1 GB a day · ~2,000 concurrent calls at peak · one Postgres is enough.

**Recura facts you can use in questions:** two numbers per practice (Recura and PatientNow) · sender types AI / staff / system · 11 booking integrations · Twilio · TypeScript and Postgres · about 7 engineers.

## 60-second intro

Say this in your own words. Keep it to one minute.

> I studied computer science at Notre Dame. I worked at Accenture Federal on the VA's Digital GI Bill, then at Gentex as a software requirements engineer. There I rewrote the requirements for a camera and display system: I modeled its states and transitions, and I used configuration files so that one spec covered many customers. This year I came to Brooklyn for the Fractal accelerator. Since then I have built and shipped full-stack projects: Brain Pong, a real-time pipeline that streams eye-movement signals into a live game, and an AI speech detector. For your take-home I built a workflow engine with triggers and actions. Recura's messaging and automation work is the kind of system I want to own.

## Questions to ask the panel

Pick two. Leave time for the last one.

1. "What would a new engineer own in the first 90 days, and how would you know it's going well?"
2. "What part of the system pages someone most often today, and what are you doing about it?"
3. "How do you test the integrations with PatientNow and the other booking systems?"
4. "How do you check the AI receptionist's quality before a change ships?"
5. "What do the engineers who do best here have in common?"
6. "Which part of this design is closest to what you run today?"
7. **Always:** "What are the next steps, and the timeline?"

Ask two, and follow up on each answer. Write the answers down for the thank-you email.

## After

- [ ] Same day: a short thank-you email to Courtney, for the panel. Name one thing from the discussion.
- [ ] Write down the problem and what you would change. It helps for later rounds anywhere.
