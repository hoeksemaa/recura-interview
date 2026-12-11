# 03 · Appointment reminders

> **Prompt:** Text each patient before their appointment, for example 48 hours and 2 hours before. Patients can reply C to confirm or R to reschedule.

**The hard part:** appointments change (reschedule, cancel) after reminders are planned. Every send must check the latest state, respect quiet hours and time zones, and fit carrier rate limits when thousands of practices send at 9:00 am.

## Stage 1: Requirements

### Questions to ask

1. Where do appointments come from? PatientNow only, or other booking systems too? Do they send webhooks, or must we poll?
2. Who sets the reminder times and text? Each practice? Each service type?
3. What do replies do? Does "C" write a confirmation back to PatientNow? Does "R" start a reschedule conversation (staff or AI)?
4. Time zones: the practice's zone, or the patient's?
5. Quiet hours: what if a 2-hour reminder falls at 7 am?
6. What if the patient booked 1 hour ago for an appointment in 3 hours? Send the 48-hour reminder or skip it?
7. Volume: appointments a day?

### Functional requirements

1. Each practice sets **reminder rules**: offset (for example 48 h, 2 h), template, channel.
2. The system **sends each reminder once**, at the right time, for the **current** appointment time.
3. **Reschedule or cancel** changes or cancels pending reminders.
4. **Replies** "C" and "R" confirm in PatientNow, or open a reschedule conversation.
5. Staff **see** reminder status on the appointment and in the inbox thread.

**Out of scope:** the reschedule conversation itself (the inbox or the AI agent handles it), marketing campaigns, email.

### Non-functional requirements

- At most one send per (appointment, rule, appointment time).
- Send within ~1 minute of the due time, except for quiet hours.
- No reminder for a cancelled appointment. Check at send time.
- Respect opt-outs, quiet hours, and carrier throughput.
- No clinical details in the text (HIPAA minimum necessary).

### Numbers

5,000 practices × 30 appointments a day × 2 reminders = **300,000 sends a day**. Many practices pick round times (9:00 am), so peaks are sharp. **The carrier rate limit, not the database, is the bottleneck.**

## Stage 2: Data model

```mermaid
erDiagram
  LOCATION ||--o{ APPOINTMENT : has
  CONTACT ||--o{ APPOINTMENT : books
  ORGANIZATION ||--o{ REMINDER_RULE : sets
  APPOINTMENT ||--o{ SCHEDULED_REMINDER : gets
  REMINDER_RULE ||--o{ SCHEDULED_REMINDER : creates

  APPOINTMENT {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    uuid contact_id FK
    text source "patientnow|other"
    text external_id "UNIQUE(org_id, source, external_id)"
    timestamptz starts_at
    text status "booked|confirmed|cancelled|completed"
    timestamptz source_updated_at
  }
  REMINDER_RULE {
    uuid id PK
    uuid org_id FK
    int offset_minutes
    uuid template_id FK
    text channel "sms"
    bool active
  }
  SCHEDULED_REMINDER {
    uuid id PK
    uuid org_id FK
    uuid appointment_id FK
    uuid rule_id FK
    timestamptz for_starts_at "UNIQUE(appointment_id, rule_id, for_starts_at)"
    timestamptz send_at
    text status "pending|sending|sent|cancelled|skipped"
    uuid message_id "nullable"
  }
```

**Decisions to say out loud:**
- **`appointment` is a mirror** of the PatientNow appointment. PatientNow is the source of truth. `source_updated_at` lets us ignore stale updates that arrive out of order.
- **`UNIQUE(appointment_id, rule_id, for_starts_at)`.** A reschedule makes new reminder rows for the new time. A reminder that already went out for the old time stays as history. A duplicate sync makes no duplicate rows.
- **`send_at` is stored in UTC.** Compute it from `starts_at - offset`, then apply quiet hours in the location's time zone.
- **Status `sending`** marks the claim before the provider call. That is the at-most-once guard.

**Index:** `scheduled_reminder (send_at) WHERE status = 'pending'`.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  PN[PatientNow] -. "1 appointment webhook" .-> SY[Appointment sync]
  SY -- "1b poll every 10 min<br/>(reconcile)" --> PN
  SY -- "2 upsert appointment,<br/>replan reminders" --> DB[(Postgres)]
  DB -. "3 due reminders<br/>FOR UPDATE SKIP LOCKED" .-> SC[Reminder worker]
  SC -- "4 recheck appointment,<br/>send" --> MS[Messaging service<br/>rate limit per number]
  MS --> CP[CPaaS provider]
  CP -. "5 reply 'C'" .-> IN[Inbox ingest]
  IN -- "6 intent = confirm" --> SY
  SY -- "7 confirm" --> PN
```

### Flow

1. PatientNow sends an appointment webhook (created, moved, cancelled). Sync also polls every ~10 minutes to reconcile, because webhooks get lost.
2. Sync upserts the appointment (skip it if `source_updated_at` is older than ours). It then replans reminders: cancel pending rows for the old time, and insert rows for the new time. Skip a rule whose `send_at` is already in the past.
3. Each minute, the reminder worker takes due rows with `SELECT ... FOR UPDATE SKIP LOCKED` and sets `status = sending`.
4. It re-reads the appointment. If cancelled, or if the time changed, it marks the row `skipped`. Otherwise it renders the template and sends through the messaging service. The messaging service applies opt-out, quiet hours, and a token-bucket rate limit for each sending number.
5. The patient replies "C".
6. The inbox ingest sees a reply to a reminder. A keyword match finds the intent. Use an LLM only for free text ("yes I'll be there!").
7. Sync calls PatientNow to confirm, with retries. It then sets `status = confirmed`.

### Access control

- PatientNow webhooks: check the signature, or a shared secret for each tenant.
- Calls to PatientNow use a per-tenant credential, stored encrypted (a secrets manager or KMS).
- Staff see reminders only for their own locations (same scope as the inbox).

### Failure handling

| Failure | What the system does |
|---|---|
| A webhook is lost | The 10-minute reconcile poll finds the change. |
| Updates arrive out of order | Ignore an update older than `source_updated_at`. |
| Reschedule after the 48 h reminder went out | The old row stays `sent`. A new row exists for the new time. The patient gets the reminder for the new time. |
| Cancel at the last minute | The worker re-reads the appointment at send time and skips it. |
| A worker crashes after `sending` | A sweeper finds rows stuck in `sending` for > 5 minutes. It checks for a provider message ID. Re-send only if none exists. |
| PatientNow API is down | Reminders still go out from the mirror. "C" confirmations queue and retry. Alert if the mirror is stale. |
| 9:00 am spike | The per-number token bucket smooths sends. A 9:00 reminder that goes out at 9:04 is fine. Say this tradeoff. |

## Tradeoffs to say

- **Precompute reminder rows vs compute at send time.** Rows make each reminder visible ("Reminder sent 2 days ago"), easy to audit, and easy to cancel. The cost: replan on every change. A scan of all appointments each minute is simpler, but it is harder to audit and to make at-most-once.
- **Webhooks plus polling vs only one.** Webhooks are fast. Polling is reliable. Use both, because a reminder for a cancelled appointment is a bad patient experience.
- **Keyword parsing vs LLM for replies.** Keywords are cheap, fast, and exact. Use the LLM only when no keyword matches.

## Follow-ups

- **A practice changes its rule from 48 h to 24 h?** Replan pending reminders for future appointments in a background job.
- **The patient's phone is a landline?** The provider returns an error. Mark the contact and fall back to a voice call or email if the practice enables it.
- **Reminders for 10× more practices?** The database is fine. Register more numbers or a higher-throughput campaign with carriers (10DLC), or use a short code.
