# 01 · Unified inbox

> **Prompt:** Design the inbox where a med spa's staff see and answer every patient message: texts, phone calls, and web chat.

**The hard part:** taking in events from the phone network with no loss and no duplicates, then showing them live to the right staff, and only to them.

## Stage 1: Requirements

### Questions to ask

1. Who uses the inbox? Front desk, providers, managers? Does one person work at more than one location?
2. Which channels at launch? SMS, calls (missed calls, voicemail, recordings), web chat? Later: Instagram, Facebook, email?
3. Does the AI agent answer first? When does a human take over a conversation?
4. One thread per patient, or one per channel? Per location, or per practice?
5. How fast must a new message show on screen?
6. Do staff need assignment, read/unread, and open/closed states?
7. Do we match a phone number to a PatientNow patient record?
8. How many practices and messages a day?

### Functional requirements (write these)

1. Inbound texts, calls, and chats show in **one thread per contact per location**.
2. Staff **reply by SMS** from the thread.
3. Threads have **state**: open / snoozed / closed, an assignee, and per-user unread.
4. New messages show **live**, with no page reload.
5. The system **matches the sender** to a PatientNow patient, or makes a new lead contact.

**Out of scope:** the AI agent's logic (it is one more sender), campaigns, analytics, full-text search, billing. Say: "Search matters, but Postgres full-text search covers v1, and it does not change the core model."

### Non-functional requirements

- **Tenant isolation:** staff never see another practice's data. This is the top rule.
- **No lost messages, no duplicates.** Order inside a thread is correct.
- **Latency:** inbound text on screen in about 2 seconds.
- **Ingest availability:** 99.9%+. Webhooks arrive 24/7.
- **HIPAA:** encryption in transit and at rest, an audit log, BAAs with vendors. Opt-out (STOP) is respected.

### Numbers

5,000 practices × 200 messages a day = 1M a day ≈ 12/s average, ~60/s peak. ~1 GB a day. ~15,000 staff connections at peak. **One Postgres is enough. Do not add Kafka.**

## Stage 2: Data model

```mermaid
erDiagram
  ORGANIZATION ||--o{ LOCATION : has
  ORGANIZATION ||--o{ APP_USER : employs
  APP_USER }o--o{ LOCATION : "can access (user_location)"
  LOCATION ||--o{ PHONE_NUMBER : owns
  ORGANIZATION ||--o{ CONTACT : owns
  CONTACT ||--o{ CONTACT_IDENTITY : "reached at"
  CONTACT ||--o{ CONVERSATION : has
  LOCATION ||--o{ CONVERSATION : has
  CONVERSATION ||--o{ MESSAGE : contains
  CONVERSATION ||--o{ CONVERSATION_READ : "read state"

  ORGANIZATION {
    uuid id PK
    text name
  }
  LOCATION {
    uuid id PK
    uuid org_id FK
    text timezone
  }
  APP_USER {
    uuid id PK
    uuid org_id FK
    text role "owner|manager|front_desk|provider"
  }
  PHONE_NUMBER {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    text e164 UK
    text provider_sid
  }
  CONTACT {
    uuid id PK
    uuid org_id FK
    text name
    text patientnow_patient_id "nullable"
    timestamptz sms_opted_out_at "nullable"
  }
  CONTACT_IDENTITY {
    uuid id PK
    uuid org_id FK
    uuid contact_id FK
    text channel "sms|voice|webchat"
    text address "UNIQUE(org_id, channel, address)"
  }
  CONVERSATION {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    uuid contact_id FK
    text status "open|snoozed|closed"
    text handled_by "ai|human"
    uuid assignee_user_id "nullable"
    timestamptz last_message_at
  }
  MESSAGE {
    uuid id PK
    uuid org_id FK
    uuid conversation_id FK
    text direction "inbound|outbound"
    text channel "sms|call|voicemail|webchat"
    text body
    text status "received|queued|sent|delivered|failed"
    text provider_message_id UK
    text sender_type "patient|ai|staff|system"
    uuid sender_user_id "nullable"
    uuid from_number_id "outbound: which number sent it"
    jsonb metadata
    timestamptz sent_at
  }
  CONVERSATION_READ {
    uuid conversation_id PK
    uuid user_id PK
    uuid last_read_message_id
  }
```

**Decisions to say out loud:**
- **`org_id` on every table.** Each query filters on it, and row-level security uses it.
- **One `message` table for all channels, plus `metadata` JSONB.** One timeline, one query, one index. Call details (duration, recording key, transcript key) go in `metadata`, or in a small `call_detail` table if we query them.
- **`contact` is not a patient.** A lead is not a patient yet, and one phone number can belong to a mother and a daughter. `contact_identity` holds the phone numbers and chat IDs. A new channel, such as Instagram, is one new `channel` value. No table changes.
- **`UNIQUE(provider_message_id)`** makes a duplicate webhook a no-op.
- **Per-user unread** with `conversation_read`. A single `unread` flag breaks when two people work the inbox.

**Indexes for the main reads:**
- Inbox list: `conversation (location_id, status, last_message_at DESC)`.
- Thread view: `message (conversation_id, sent_at, id)`.
- Inbound lookup: `phone_number (e164)` and `contact_identity (org_id, channel, address)`.

**Message status state machine** (outbound): `queued → sent → delivered`, or `queued|sent → failed`. A status moves only forward.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  P[Patient phone] -- SMS --> CP[CPaaS provider<br/>e.g. Twilio]
  CP -. "1 webhook" .-> IN[Ingest API]
  IN -- "2 insert raw event<br/>(unique provider id)" --> DB[(Postgres)]
  IN -. "3 enqueue job" .-> Q[[Job queue<br/>in Postgres]]
  Q -. 4 .-> W[Inbox worker]
  W -- "5 tenant, contact,<br/>conversation, message<br/>(one transaction)" --> DB
  W -. "6 conversation.updated" .-> RT[Realtime gateway<br/>WebSocket]
  RT -. "7 push" .-> UI[Staff browser]
  UI -- "A reply" --> API[App API]
  API -- "B message status=queued<br/>+ outbox row" --> DB
  DB -. "C" .-> S[Sender worker]
  S -- "D send" --> CP
  CP -. "E status callbacks" .-> IN
```

### Flow 1: inbound SMS

1. The CPaaS provider POSTs a webhook to the ingest API.
2. The ingest API checks the provider signature. It inserts the raw payload into `inbound_event` (unique on the provider ID).
3. It enqueues a job in the same transaction and returns 200 at once. A slow response makes the provider retry.
4. An inbox worker takes the job.
5. In one transaction, the worker finds the tenant from the "To" number, upserts the contact and the conversation, inserts the message, and sets `last_message_at`.
6. It publishes `conversation.updated` (Postgres `LISTEN/NOTIFY`, or Redis pub/sub when there are many gateway nodes).
7. The realtime gateway pushes the event to the browsers that subscribed to that location.

### Flow 2: staff reply

- A. The staff member sends a reply. The API checks the session, the role, and the location scope.
- B. In one transaction, the API inserts the message (`status = queued`) and an outbox row. If the contact opted out, the API refuses.
- C–D. A sender worker reads the outbox and calls the provider. It saves the provider message ID.
- E. Status callbacks (`sent`, `delivered`, `failed`) arrive by webhook and move the status forward.

### Access control

- **Authentication:** a staff session (JWT) with `user_id` and `org_id`. Webhooks: the provider signature, not a session.
- **Authorization:** role plus location scope (`user_location`). The API checks each request. The realtime gateway checks each subscription: a user subscribes only to locations they can access.
- **Defense in depth:** Postgres row-level security on `org_id`. The app sets `app.org_id` for each transaction.
- **Audit:** log each read of a thread (who, when, which contact). HIPAA requires audit controls.
- **SMS is not secure.** Templates keep clinical details out of texts. "Your appointment is tomorrow at 2 pm," not the treatment name.

### Failure handling

| Failure | What the system does |
|---|---|
| The provider sends the same webhook twice | `UNIQUE(provider_message_id)` and `ON CONFLICT DO NOTHING`. The second one is a no-op. |
| A worker crashes mid-job | The job lease expires and another worker retries. Each step is idempotent. |
| Status callbacks arrive out of order (`delivered` before `sent`) | Rank the states. Update only when the new state ranks higher. |
| The send fails | Retry transient errors with exponential backoff and jitter. Mark permanent errors (landline, opted out) as `failed`, and show them in the thread. |
| The provider is down | Outbound jobs wait in the queue. Alert on queue age. A second provider is a later option. |
| The WebSocket drops | The client reconnects and refetches "changes since cursor X". The push is a hint; the database is the truth. |
| The ingest API is down | The provider retries webhooks for a period. Run 2+ ingest instances behind a load balancer. |

### Scale

- The job queue lives in Postgres (for example graphile-worker or pg-boss, both TypeScript). At ~60/s this is simple, and it is transactional with the data. Move to SQS or similar when the volume needs it.
- First bottleneck: the `message` table size. Partition it by month after about a year.
- Hot read: the inbox list. Serve it from a read replica, or cache per location.

## Tradeoffs to say

- **One message table vs one table per channel.** One table: one timeline and simple queries. The cost: some columns apply to only one channel (use JSONB).
- **Postgres queue vs SQS or Kafka.** Postgres: one system, transactional enqueue. The cost: limited throughput. That is fine at 60/s.
- **WebSocket push vs polling.** Push: fast and cheap at 15,000 users. The cost: connection state. Keep polling as the fallback.
- **Store raw webhooks.** It allows replay and debugging. The cost: storage, and the raw data is PHI too, so apply the same retention rules.

## Compare with the real product

Recura's real inbox (help article, Sep 30, 2026; see [company.md](../company.md#how-the-real-inbox-works-help-article-sep-30-2026)) has several details that this design covers. Use them as questions in stage 1, not as answers:
- **Sender badges** (Recura AI, PatientNow System, Recura Staff, PatientNow Staff) → `sender_type` on `message`.
- **Two numbers per practice** with a "Send From" menu that defaults to the last number used → `from_number_id` on outbound messages. The default is the `from_number_id` of the thread's last outbound message.
- **A typing bubble "claims" a thread** → a short-lived presence signal in the realtime gateway, not a database column.
- **"Awaiting Reply"** (the patient sent the last message) → add `last_message_direction` to `conversation`, and index `(location_id, last_message_direction, last_message_at)`.
- **A patient reply reopens a closed thread** → the inbound worker sets `status = open` in the same transaction.
- **No assignment yet** → `assignee_user_id` is ready for it.

Good stage 1 question: "Does a practice have one sending number or several? If several, which one replies?"

## Follow-ups

- **Two staff reply at once?** Show "Ana is typing" and the assignee. Let both send, but warn. Or let a staff member claim a thread.
- **The patient texts STOP?** The provider blocks the number. We also set `sms_opted_out_at`, block outbound sends in the API, and show a banner.
- **Search all messages?** Postgres full-text search (`tsvector`) first. A search engine later, if volume or features need it.
- **A practice with 50 locations?** The model already scopes by location. Add an "all my locations" view filtered by `user_location`.
- **10× the volume?** Partition `message`, add read replicas, and move the queue to SQS. Shard by `org_id` only much later.
