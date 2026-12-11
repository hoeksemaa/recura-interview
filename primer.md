# Primer: SMS, voice, HIPAA, and patterns

Short facts to say fluently. Each one fits in one breath.

## SMS

| Term | What it is | Why it matters in a design |
|---|---|---|
| **CPaaS** | Communications Platform as a Service: Twilio, Telnyx, Bandwidth, Vonage. An API for numbers, SMS, and calls. | Recura uses Twilio (DNS record and job-post terms). |
| **Webhook** | The provider POSTs to your URL for each inbound message and each status change. | Return 200 fast, store, then process async. Expect duplicates and out-of-order delivery. |
| **Signature check** | Twilio signs each webhook (`X-Twilio-Signature`, HMAC of URL + params with your auth token). | Authentication for webhooks. Reject unsigned calls. |
| **Status callbacks** | `queued → sending → sent → delivered`, or `undelivered` / `failed`. | Store the status. Only move forward. Show failures in the thread. |
| **A2P 10DLC** | US rule: business texts from 10-digit numbers need a registered **brand** and **campaign** (The Campaign Registry). | Unregistered traffic gets blocked. Throughput depends on the brand's trust score. Each practice is a brand. |
| **ISV / subaccounts** | A platform that sends for many businesses gives each customer its own subaccount and Messaging Service. | Tenant isolation at the provider. Usage and compliance per practice. |
| **Messaging Service** | A Twilio pool of numbers with shared settings (sticky sender, opt-out handling, status callback URL). | One place to configure each tenant's sending. |
| **Toll-free / short code** | Other number types. Toll-free needs verification. Short codes give high throughput but cost more and take weeks. | A high-volume option for reminders. |
| **Segments** | 160 GSM-7 characters per SMS, or 70 for Unicode (one emoji makes the whole text Unicode). Long texts split: 153 / 67 per segment. | Cost and throughput count segments, not messages. |
| **STOP / HELP / START** | Standard keywords. The provider blocks a number after STOP (Twilio error 21610 on a later send). | Store opt-out on the contact. Block in your API too. Show it to staff. |
| **Consent (TCPA)** | Marketing texts need express written consent. Telemarketing quiet hours are 8 am–9 pm recipient local time; some states are stricter. | Keep consent records. Enforce quiet hours in one messaging service. |
| **MMS** | Images and media by text. | In Recura's inbox, only the Recura number sends MMS. |

## Voice

| Term | What it is | Why it matters |
|---|---|---|
| **PSTN** | The public phone network. | Calls arrive at the CPaaS, then your webhook says what to do. |
| **SIP** | The protocol for voice calls between systems (trunks, desk phones). | VoIP phones and number porting. |
| **WebRTC** | Real-time audio and video in the browser. | A browser softphone for front-desk staff. |
| **TwiML** | Twilio's XML answer to a call webhook: `<Say>`, `<Dial>`, `<Gather>`, `<Record>`, `<Connect><Stream>`. | How you route a call. |
| **Media Streams** | Twilio sends live call audio over a WebSocket (8 kHz μ-law) and plays back audio you send. | The pipe for an AI voice agent. |
| **Ring group** | Ring many phones, at once (simultaneous) or in turn (sequential). | Front-desk routing before overflow to AI. |
| **IVR** | "Press 1 for ...". | Often replaced by the AI agent. |
| **Overflow** | If no human answers in N rings, route to the AI or voicemail. | Recura's "overflow" mode. |
| **AMD** | Answering-machine detection: is a human or voicemail on an outbound call? Async callback. | For outbound callbacks and campaigns. |
| **Missed call** | A call with no answer, busy, or caller hung up first ("abandoned"). | Triggers "missed-call text-back". Emit the event once (idempotent). |
| **Recording consent** | Some states need consent from all parties. | Play a notice. Store recordings encrypted, with a retention period. |
| **Number porting / forwarding** | Move a number to a new carrier, or forward calls to a new number. | Practices keep their numbers. |

## Voice AI

- **Pipeline:** speech-to-text (streaming) → LLM (with tools) → text-to-speech (streaming).
- **Endpointing (VAD):** decide when the caller stopped. Too early cuts them off. Too late feels slow.
- **Barge-in:** the caller talks over the agent. Stop the audio at once and listen.
- **Latency budget:** ~1 second voice-to-voice. See [practice 04](practice/04-ai-receptionist.md#latency-budget-say-this).
- **Tool use:** the LLM asks to call a function (`check_availability`). Your code runs it with server-side tenant scope and validation.
- **Speech-to-speech models:** one model hears and speaks. Faster, but less control over tools and logs.

## HIPAA in five lines

1. **PHI** is health information linked to a person. A text that says "your Botox appointment" with a name is PHI.
2. The practice is the **covered entity**. Recura is a **business associate**, and signs a **BAA** with each practice. Recura needs BAAs with its own vendors (CPaaS, LLM, speech, cloud) too.
3. **Security Rule safeguards:** access control, audit controls, integrity, authentication, transmission security. In a design: roles, an audit log, encryption in transit (TLS) and at rest, unique user logins.
4. **Minimum necessary:** show and send only what the task needs. No treatment names in reminder texts. No PHI in logs.
5. **Breach notification and retention:** know what you store, where, and for how long.

## Patterns

| Pattern | One-line definition | Use it for |
|---|---|---|
| **Idempotency key** | A unique key per operation. A repeat with the same key returns the first result. | Retried sends, bookings, webhooks |
| **Unique constraint as dedupe** | `UNIQUE(provider_message_id)` + `ON CONFLICT DO NOTHING`. | Duplicate webhooks |
| **Transactional outbox** | Write the data and an "event to publish" row in one transaction. A relay publishes it later. | No lost events, no events for rolled-back data |
| **At-least-once + idempotent handler** | Delivery can repeat; the handler makes repeats harmless. "Exactly-once effect". | Every queue consumer |
| **`FOR UPDATE SKIP LOCKED`** | Many workers take different rows from one Postgres table with no double work. | A job queue in Postgres (graphile-worker, pg-boss) |
| **Lease / visibility timeout** | A worker holds a job until a time. If it dies, the job comes back. | Crash recovery |
| **Backoff with jitter** | Wait 1 s, 2 s, 4 s ... plus randomness before a retry. | Provider errors, no retry storms |
| **Dead-letter queue** | Jobs that failed N times go aside for a human. | Poison messages |
| **Circuit breaker** | Stop calling a failing dependency for a while; fail fast or fall back. | Provider outage |
| **Forward-only state machine** | Rank the states; accept only a higher rank. | Out-of-order status callbacks |
| **Optimistic concurrency** | A `version` column; `UPDATE ... WHERE version = $v`. Zero rows means someone else changed it. | Two staff edit one thing |
| **Exclusion constraint** | Postgres refuses overlapping ranges: `EXCLUDE USING gist (resource_id WITH =, period WITH &&)`. | No double booking |
| **Row-level security** | Postgres filters rows by a policy, such as `org_id = current_setting('app.org_id')`. | Tenant isolation, defense in depth |
| **Partitioning** | Split a big table by time (month). Old partitions are cheap to archive or drop. | `message`, `event` tables after a year |
| **Read replica** | A read-only copy of the database. Slightly stale. | Inbox lists, availability reads |
| **Cursor pagination** | "Give me 50 after id X", not `OFFSET`. Stable under inserts. | Thread history, inbox list |
| **`LISTEN/NOTIFY`** | Postgres pub/sub, small payloads. | Realtime hints to a WebSocket gateway |
| **WebSocket / SSE / polling** | Two-way push / one-way push / pull. | Live inbox (WebSocket or SSE), fallback (poll) |
| **Token bucket** | A rate limiter: N tokens refill per second; each send takes one. | Carrier throughput per number |
| **Adapter** | One interface, one implementation per external system. | 11 booking-system integrations |
| **Result-based errors** | Return `{ ok: true, value }` or `{ ok: false, error }`, not exceptions. The caller must handle each case. | Telephony code (in a Recura job post) |
| **Durable workflow** | Steps journaled in a database. A run survives crashes, sleeps for days, resumes on a webhook. | Automations (Temporal, Inngest, or Postgres-based) |

## Postgres features worth naming

`JSONB` (flexible definitions and metadata) · partial indexes (`WHERE status = 'pending'`) · `tstzrange` + `btree_gist` exclusion constraints · row-level security · `SKIP LOCKED` · `LISTEN/NOTIFY` · `tsvector` full-text search · declarative partitioning · `ON CONFLICT` upserts · generated columns.

## Numbers worth knowing

| | |
|---|---|
| Seconds in a day | ~86,400 (≈ 100,000 for quick math) |
| 1M per day | ≈ 12 per second |
| One Postgres primary | Thousands of simple writes per second on good hardware |
| Human turn gap in conversation | ~200–300 ms |
| Voice AI target | < 1 s voice-to-voice |
| Audio at 64 kbps | ~0.5 MB per minute |
| SMS segment | 160 GSM-7 / 70 Unicode characters |
