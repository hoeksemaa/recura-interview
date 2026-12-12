# Game plan for the 60 minutes

## Time budget

| Clock | Stage | Goal |
|---|---|---|
| 0:00–0:05 | Intros | 60-second intro. Listen for each person's role. |
| 0:05–0:15 | **1. Requirements** | Core features, scope, numbers, constraints. Written on the board and confirmed. |
| 0:15–0:30 | **2. Data model** | Entities, keys, relations, states, access-pattern indexes. |
| 0:30–0:50 | **3. Architecture and data flow** | Boxes and numbered arrows for 1–2 main flows. Access control. Failure handling. Scale. |
| 0:50–0:55 | Deep dive | The panel picks one part, or you offer the hardest part. |
| 0:55–1:00 | Your questions | Two questions, then ask for next steps. |

The panel will move you between stages. If they do, follow them. Do not defend your time budget.

## Board layout

Split the board before you write anything. A clean board helps the panel follow you.

```
+---------------------+--------------------------------------------+
| REQUIREMENTS        |                                            |
|  Core:  1. 2. 3.    |   ARCHITECTURE                             |
|  Out of scope: ...  |   (boxes, numbered arrows)                 |
|  Numbers: ...       |                                            |
|  NFRs: ...          |                                            |
+---------------------+                                            |
| DATA MODEL          |                                            |
|  tables, keys,      +--------------------------------------------+
|  relations, states  |   FAILURES / OPEN QUESTIONS (a short list) |
+---------------------+--------------------------------------------+
```

Diagram key (say it once):
- A rectangle is a service. A cylinder is a data store. A box with a wavy edge, or the word "queue", is a queue.
- A solid arrow is a synchronous call. A dashed arrow is asynchronous (a queue or a webhook).
- Number the arrows in the order a request moves: 1, 2, 3.

## Stage 1: Requirements (10 min)

**Goal:** a short list that you and the panel agree on. Do not draw any boxes yet.

1. **Restate the problem in one sentence.** "So the goal is to let front-desk staff see and answer every patient message in one place. Is that right?"
2. **Ask who the users are.** Practice staff (front desk, provider, manager, owner)? Patients? The AI agent? Recura's own support team?
3. **Ask about the core actions.** First, treat the system as a black box: what goes in, what comes out, and what it does. Then ask "what must a user be able to do?" Write 3–5 numbered features. Use verbs: "Staff reply to a patient by SMS."
4. **Ask about scope edges.** One location or many? Which channels? Does the AI act first? Does a human approve? Is PatientNow the source of truth?
5. **Write an out-of-scope list.** Say why each item waits: "Analytics is important, but it does not change the core design. I'll leave it out unless you want it."
6. **Get numbers.** Ask first. If they say "you decide", give your own estimate and say it is an estimate. See [the numbers below](#back-of-the-envelope-numbers).
7. **Name the non-functional requirements.** For Recura, usually:
   - **Tenant isolation:** staff at one practice never see another practice's data.
   - **No lost messages, no duplicate sends:** a double text to a patient is a real bug.
   - **Latency:** an inbound text shows on screen in about 2 seconds. A voice agent replies in under 1 second.
   - **Availability:** inbound webhooks must not drop, 24/7.
   - **Compliance:** HIPAA (PHI, audit log, encryption, vendor BAAs). SMS consent and opt-out (STOP).
8. **Confirm.** "These are the 4 things I'll design for. Did I miss something important to you?"

**Challenge one assumption here.** Example: "You said real time. Does a staff member need a message in 100 ms, or is 2 seconds fine? Two seconds lets me use a much simpler design."

## Stage 2: Data model (15 min)

**Goal:** tables that a listener believes, and that can grow.

1. **List the core entities (nouns) from the requirements.** Write them in a column first: Organization, Location, User, Contact, Conversation, Message.
2. **Draw each table with its key fields only.** Primary key, foreign keys, 3–6 important columns. Do not list every column.
3. **Put `org_id` on every tenant-owned table.** Say why: "Every query filters by `org_id`. That is also how row-level security works."
4. **Show cardinality.** One organization has many locations. One conversation has many messages.
5. **Show states as enums.** A message status: `queued → sent → delivered | failed`. Draw the state machine small, next to the table.
6. **Add unique constraints that give correctness.** Example: `UNIQUE(provider_message_id)` makes a duplicate webhook harmless. Say it.
7. **Say the main access patterns and their indexes.** "The inbox list reads open conversations for a location, newest first: index `(location_id, status, last_message_at DESC)`."
8. **Show one extensibility point.** "To add Instagram DMs, I add a channel value and a row in `contact_identity`. No table changes."
9. **Walk one example through the tables.** "A patient texts 'can I move my Botox appointment?'. That makes one `message` row in the existing `conversation` ..."

Choices to say out loud:
- **One `message` table for all channels, plus a `metadata` JSONB column**, versus one table for each channel. One table gives one timeline and one query. Channel-specific data goes in JSONB or a small detail table.
- **Contact is not Patient.** A phone number can belong to a mother and a daughter. A lead is not a patient yet. Keep `contact` separate and link it to the PatientNow patient ID.
- **Immutable versions** for things that users edit while runs use them (automation definitions, templates).
- **Soft delete and retention.** Health data has retention rules. Use `deleted_at`, and a retention job.

## Stage 3: Architecture and data flow (20 min)

**Goal:** a diagram that a new engineer can follow, and proof that it survives failures.

1. **Draw the simplest version that works.** Clients → API → Postgres. External providers on the edge (Twilio or another CPaaS, the LLM, PatientNow).
2. **Walk the main flow with numbered arrows.** Example: inbound SMS.
   1. The carrier delivers the text to the CPaaS provider.
   2. The provider POSTs a webhook to the ingest API.
   3. The ingest API checks the signature, stores the raw event (unique on the provider ID), and returns 200 at once.
   4. A worker reads the event, finds the tenant from the "To" number, and writes contact, conversation, and message rows in one transaction.
   5. The worker publishes `conversation.updated`.
   6. The realtime gateway pushes it to the staff browsers that have access.
3. **Walk the second flow.** Usually the write path: staff send a reply, or an automation sends a text.
4. **Add parts only for a reason.** A queue: "the webhook must return fast, and the provider retries." A cache: "the inbox list is the hottest read." Say the reason when you draw the part.
5. **Access control.** Say the three layers:
   - **Authentication:** who is this? A session or JWT with `user_id` and `org_id`. Webhooks: provider signature check.
   - **Authorization:** can this user do this? Role (owner, manager, front desk, provider) plus location scope. Check in the API layer for each request, and for each realtime subscription.
   - **Defense in depth:** Postgres row-level security on `org_id`. An audit log for each read of patient data.
6. **Failure handling.** For each arrow, ask "what if this fails?" Cover at least:
   - Duplicate webhooks → unique constraint, idempotent handler.
   - A worker crashes mid-job → at-least-once delivery, idempotent steps, a lease that expires.
   - The provider is down or slow → retries with exponential backoff and jitter, a dead-letter queue, an alert. A second provider later.
   - Events out of order → status moves only forward. Order by provider timestamp.
   - The realtime connection drops → the client refetches from a cursor when it reconnects.
7. **Scale.** Say where the first bottleneck appears, and what you do then. Do not build it now.
   - "Messages grow about 1 GB a day. At about one year, I'll partition `message` by month."
   - "If one practice sends a 10,000-text campaign, I rate-limit per sending number, because carriers limit throughput."

## Deep dive (5 min)

If the panel does not pick, offer the hardest part: "The hardest part is never double-texting a patient when a worker crashes. Do you want me to go deeper there?"

## How you sound

The panel scores communication. Present the design like a design review for a leadership team: each decision, its reason, and its cost.

- **Say decisions, not guesses.** Cut "I think", "maybe", "probably", "I guess", "kind of", and "just".
- **A gap is a next step.** Do not apologize, and do not call a part of the design a failure. Say "Next: access control."
- **When you do not know a fact,** say what you know, make an assumption, and continue.
- **When a panelist pushes,** agree fast, say what changes, and change the board.
- **Do not ask "Does that make sense?"** Ask "Do you want me to go deeper here, or move on?"
- **Pause instead of filler.** A 2-second silence sounds more confident than "um".

## Phrases

| Moment | Say |
|---|---|
| Start | "Before I draw anything, I'll ask a few questions." |
| Unknown number | "I'll assume about 5,000 practices. Tell me if that is far off." |
| Scope | "I'll leave X out because it does not change the core design. I can come back to it." |
| A decision | "I'll use X because Y. The cost is Z. If Z becomes a problem, I'll switch to W." |
| Check in | "Does this match what you had in mind?" or "Do you want me to go deeper here, or move on?" |
| Change of stage | "The model covers our features. Next, the architecture." |
| You don't know | "I haven't run X in production. Here is what I know, and how I'll use it here. Is that how you use it?" |
| Pushback | "Good catch. That changes X, so Y is the better choice. I'll change it." |
| Stuck | "I'll walk one request through the system. That shows the gap." |
| Time is short | "We have 10 minutes. I'll spend them on the hardest part: X." |
| Simplicity | "This is the simplest version that meets the requirements. Here is what I add first, and when." |

## Mistakes to avoid

- **Boxes before requirements.** The panel scores requirements first.
- **Big-tech scale.** Recura serves thousands of practices. Kafka, microservices, and sharding on day one fail "avoids unnecessary complexity".
- **Hedge words.** "I think" and "maybe" make a correct design sound like a guess.
- **Silent drawing.** Talk while you draw. If you need to think, say "Let me think for 20 seconds."
- **No access control.** It is in the rubric. Say who can read each thing.
- **Only the happy path.** Name at least three failures and what the system does.
- **Defending a weak choice.** When a panelist pushes, they often give a hint. Take it.
- **Too many columns.** Show the columns that matter for the design.

## Back-of-the-envelope numbers

These are estimates. Say them as estimates, and ask the panel for real numbers.

| Item | Estimate | Result |
|---|---|---|
| Practices | 5,000 (PatientNow's public number; Recura has fewer) | Use as the upper bound |
| Messages per practice per day | ~200 (texts in and out, calls, chats) | 1M per day |
| Average write rate | 1M / 86,400 s | ~12 per second |
| Peak write rate | ~5× average (business hours, campaigns) | ~60 per second |
| Message size | ~1 KB with metadata | ~1 GB per day, ~365 GB per year |
| Calls per practice per day | ~40, 3 min each | 200,000 calls per day |
| Concurrent calls at peak | 20,000 calls per hour × 3 min / 60 min, ×2 for peaks | ~2,000 |
| Call recording size | ~0.5 MB per minute (64 kbps) | ~300 GB per day → object storage |
| Staff online at once | ~3 per practice | ~15,000 WebSocket connections |

**What the numbers say:** one Postgres primary with a read replica handles the message data for years. Recordings go to object storage (S3) with a retention policy. The real scale challenge is concurrent voice calls, not database writes.
