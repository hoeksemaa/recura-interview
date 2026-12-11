# 02 · Automations

> **Prompt:** Let a practice build automations. When something happens (a trigger), check conditions, then do actions. Example: "When a new lead comes in, text them within 1 minute. If they do not reply in 24 hours, text again. If they book, stop."

**The hard part:** runs that wait for hours or days, survive deploys and crashes, stop at the right moment, and never text a patient twice.

**Link to your take-home:** your grocery workflow engine had triggers, actions, and runs. Two of its choices change here, and you can say so: (1) the trigger now passes its event into the run as context, and (2) a failed action retries before the run fails. The take-home checked triggers each minute; here, events start runs at once.

## Stage 1: Requirements

### Questions to ask

1. Which triggers? Events (lead created, message received, missed call, appointment booked, cancelled, or completed)? Time (X days before or after an appointment)? "No reply in N hours"?
2. Which actions? Send an SMS template, hand to the AI agent, assign a conversation, add a tag, create a task, call a webhook?
3. Waits and branches? Linear steps first, or if/else from day one?
4. Who builds them? Non-technical practice staff? Does Recura ship templates?
5. What stops a run? A reply, a booking, an opt-out, a human taking over?
6. What happens to runs in progress when someone edits an automation?
7. Can a contact be in the same automation twice at once?
8. How many automations and runs a day?

### Functional requirements

1. An admin defines an automation: **one trigger, optional conditions, ordered steps** (actions and waits).
2. Each matching event **starts one run**, once.
3. Runs **wait** (minutes to days), then continue.
4. Runs **exit** on exit events (reply, booking, opt-out).
5. Admins **see run history** and failures for each contact.

**Out of scope:** a visual branching editor (the model allows branches later), A/B tests, analytics dashboards.

### Non-functional requirements

- **Never double-text.** Patient-facing side effects happen at most once per run step.
- **Durable.** A deploy or crash does not lose or restart a run.
- **Timely.** A step runs within about 1 minute of its due time.
- **Safe edits.** An edit does not break runs in progress.
- **Rules everywhere.** Quiet hours, opt-outs, and consent apply to every send. One shared messaging service enforces them, not each action.

### Numbers

~1–2M events a day. ~100,000 runs a day. Many runs wait at once, maybe 1M waiting runs. **The scheduler query (`next_wake_at <= now()`) is the hot path. Index it.**

## Stage 2: Data model

```mermaid
erDiagram
  AUTOMATION ||--o{ AUTOMATION_VERSION : "has versions"
  AUTOMATION_VERSION ||--o{ AUTOMATION_RUN : "pins"
  DOMAIN_EVENT ||--o{ AUTOMATION_RUN : "starts"
  AUTOMATION_RUN ||--o{ RUN_STEP : "has"

  AUTOMATION {
    uuid id PK
    uuid org_id FK
    text name
    text status "draft|active|paused"
    uuid active_version_id FK
    text trigger_type "copied for fast lookup"
  }
  AUTOMATION_VERSION {
    uuid id PK
    uuid automation_id FK
    int version
    jsonb definition "trigger, conditions, steps, exit rules"
    timestamptz created_at
  }
  DOMAIN_EVENT {
    uuid id PK
    uuid org_id FK
    text type "lead.created, message.received, ..."
    uuid contact_id
    jsonb payload
    timestamptz occurred_at
  }
  AUTOMATION_RUN {
    uuid id PK
    uuid org_id FK
    uuid automation_version_id FK
    uuid contact_id FK
    uuid trigger_event_id FK "UNIQUE(automation_id, trigger_event_id)"
    text status "ready|waiting|running|completed|exited|failed"
    int current_step
    timestamptz next_wake_at
    timestamptz lease_until
    jsonb context
  }
  RUN_STEP {
    uuid id PK
    uuid run_id FK
    int step_index
    text status "pending|done|failed"
    int attempts
    text idempotency_key UK "run_id:step_index"
    jsonb result
    text error
  }
```

**Decisions to say out loud:**
- **Immutable versions.** An edit makes a new `automation_version`. Each run pins its version, so an edit never breaks a run in progress. New runs use the new version.
- **Definition as JSONB, validated on save** (for example with a zod schema). The definition is read as one unit and never queried by field. Normalized step tables add joins for no gain. The cost: the database cannot check its shape, so the app validates it.
- **A tree, not a free-form graph.** Steps run in order. A branch block (if/else, switch) holds nested step lists, and its branches rejoin after the block. Practice staff can read a tree. A free-form graph lets users make loops and dead ends. The tables do not change: the tree lives in the JSONB definition.
- **Templates and references are checked on publish.** "Hi {{trigger.first_name}}" must point to a field that the trigger really gives. Check it in the editor and again on publish, not at 9 am when the text goes out.
- **`UNIQUE(automation_id, trigger_event_id)`** means one event starts at most one run, even if the router runs twice.
- **`idempotency_key` on `run_step`** stops a retried step from sending twice.
- **`context`** holds the trigger event data (lead name, appointment time) for templates. The take-home did not pass data from triggers; this fixes that.

**Run state machine:**

```
ready → running → waiting → running → ... → completed
                 ↘ exited (reply, booking, opt-out)
                 ↘ failed (retries used up)
```

**The journal.** `run_step` stores each committed step's output. A step that committed never runs again, and later steps read earlier outputs from it. Add an append-only `run_event` list (`run.started`, `step.completed`, `step.retrying`, `run.exited`) with a sequence number for each run. It is the audit trail, and it feeds a live run view.

**Two kinds of triggers.**
- **Event triggers** fire when something happens (`lead.created`). Give each one a dedupe key, so a repeated event starts no second run.
- **Poll triggers** sweep state that no single event marks: "no reply in 24 hours", "a lead not booked after 3 days". A scheduler checks contiguous, half-open time windows (`since < due_at <= until`). Each item crosses its threshold in exactly one window, so it fires once. Its dedupe key (for example `lead_id:entered_stage_at`) makes a retried window safe.

**Indexes:** `automation (org_id, trigger_type) WHERE status = 'active'`; `automation_run (next_wake_at) WHERE status IN ('ready','waiting')`; `automation_run (contact_id) WHERE status = 'waiting'` for exit checks.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  SRC[Inbox, booking sync,<br/>lead intake] -- "1 write data + event<br/>(transactional outbox)" --> DB[(Postgres)]
  DB -. 2 .-> R[Event router]
  R -- "3 match active automations,<br/>check conditions, insert runs" --> DB
  DB -. "4 due runs<br/>FOR UPDATE SKIP LOCKED" .-> X[Run executor workers]
  X -- "5 action with<br/>idempotency key" --> MS[Messaging service<br/>opt-out, quiet hours,<br/>rate limits]
  MS --> CP[CPaaS provider]
  X -- "6 wait: set next_wake_at" --> DB
  DB -. "7 exit events" .-> EX[Exit checker]
  EX -- "8 mark waiting runs exited" --> DB
```

### Flow: "new lead → text → wait 24 h → text again → stop on reply"

1. Lead intake saves the lead and a `lead.created` event in one transaction (the outbox pattern). The event cannot be lost, and it cannot exist without the lead.
2. The event router reads new events.
3. It finds active automations for that org and trigger type, checks conditions, and inserts a run (`status = ready`). The unique constraint blocks a second run for the same event.
4. Executor workers take due runs with `SELECT ... FOR UPDATE SKIP LOCKED` and set a lease (`lease_until`). Many workers can run with no double work.
5. Step 1 (send SMS) calls the messaging service with key `run_id:0`. The service checks opt-out, consent, and quiet hours. If it is 11 pm, it delays the send to 9 am local time.
6. Step 2 (wait 24 h) sets `next_wake_at = now() + 24h` and `status = waiting`. No worker holds the run while it waits.
7. The patient replies. The inbox writes `message.received`. The exit checker finds waiting runs for that contact whose exit rules match.
8. It marks them `exited`. When `next_wake_at` comes, nothing happens.

### Access control

- Only org admins and managers create or edit automations. Front-desk staff can see runs and stop a run for a contact.
- The executor runs as the system, but every action is scoped to the run's `org_id`. A template can reference only fields of that tenant's contact.
- A webhook action sends only to URLs the admin registered. Sign the payload. Block private and internal addresses (an SSRF guard), and check each redirect.
- Credentials for an action are stored per tenant and referenced by name. The definition, the journal, and the logs never hold the secret value. Trigger data can never pick which secret to use.
- Audit log: who changed which automation, and when. That matters if a practice asks "why did my patient get this text?"

### Failure handling

| Failure | What the system does |
|---|---|
| A worker dies mid-step | The lease expires. Another worker retries the step with the same idempotency key. |
| The messaging service gets the same key twice | It returns the first result. `UNIQUE(idempotency_key)` on the outbound message. |
| Crash after the provider accepts the text but before we save it | This is the one gap. An external send with no provider-side idempotency cannot be exactly-once. Make the window tiny: write `sending` before the call, and save the provider ID right after. Say this honestly. It shows precision. |
| A transient action error (provider 5xx, timeout) | The action throws a retryable error. Retry with exponential backoff and jitter, up to N attempts (for example 3). Then fail the run and show it in the UI. Staff can retry the run from the failed step. |
| A permanent error (opted out, invalid number, bad input) | The action throws a fatal error. Do not retry. Exit or fail the run with a clear reason. |
| A step takes too long | Each step has a timeout. On timeout, or when the worker loses its lease, cancel the step's in-flight call (an abort signal). |
| A buggy automation sends to everyone | A per-org send rate limit, a kill switch (pause all runs for an org), and an alert on unusual volume. |
| The router reads the same event twice | The unique constraint on `(automation_id, trigger_event_id)` blocks a second run. |
| A deploy mid-run | Runs live in the database, not in memory. A deploy only pauses work for seconds. |

### Scale

- ~100,000 runs a day is small for Postgres. The partial index on `next_wake_at` keeps the scheduler query fast with 1M waiting runs.
- At 8:59 am many runs wake at once (quiet hours end). Spread wake times with jitter, and rate-limit sends per number, because carriers cap throughput.
- Delete or archive finished runs after the retention period.

## Tradeoffs to say

- **Our own Postgres engine vs a workflow engine (Temporal).** Temporal gives durable timers, retries, and versioning for free. The cost is one more system to run and learn. At this scale and team size, Postgres plus `SKIP LOCKED` is simpler. Move to Temporal if workflows get much more complex (many branches, sub-workflows).
- **Event-driven vs polling.** Events start runs at once, and the database is not scanned each minute. The cost: the outbox and router are two more parts. Your take-home polled each minute, which was fine for a grocery store.
- **Rules in the messaging service vs in each action.** One place enforces opt-out and quiet hours, so no new action can skip them.

## Follow-ups

- **Two automations both text the same lead in the same hour?** Add a per-contact frequency cap in the messaging service, for example at most 3 automated texts a day.
- **"Wait until 2 days before the appointment", and the appointment moves?** Store the wait as a rule ("2 days before `appointment.starts_at`"), not a fixed time. On `appointment.rescheduled`, recompute `next_wake_at` for waiting runs.
- **Test an automation before it goes live?** A dry-run mode: run against a test contact, log the actions, and send nothing.
- **Show "why did this patient get this text?"** `run_step.result` stores the rendered message and the trigger event. Link it from the message in the inbox.
