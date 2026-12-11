# 04 · AI receptionist

> **Prompt:** Design an AI receptionist. It answers a practice's phone calls 24/7, answers questions about services, and books appointments in PatientNow.

**The hard part:** a natural conversation needs a reply in under about 1 second. At the same time, the agent must use tools safely: it books only real slots, only for its own practice, and it hands off to a human when it must.

## Stage 1: Requirements

### Questions to ask

1. Which calls? All calls, after-hours only, or overflow when staff do not answer?
2. What can it do? Answer FAQs, book, reschedule, cancel, take a message, transfer to staff?
3. Does it book directly, or create a request that staff approve? **This changes the design. Ask it.**
4. Where does practice knowledge come from (services, prices, hours, policies)? Who edits it?
5. Must the caller prove who they are before the agent reads their appointments?
6. Languages? Recording and consent rules (some states need consent from all parties)?
7. What happens after the call? Does it show in the inbox? Does it start automations?
8. How many calls a day, and how many at the same time?

### Functional requirements

1. **Answer** inbound calls with the practice's greeting and voice.
2. **Answer questions** from the practice's knowledge (services, hours, prices, policies).
3. **Book, reschedule, or cancel** through tools that call the booking system.
4. **Transfer** to staff during business hours, or **take a message** after hours.
5. After the call, write a **summary, transcript, recording, and outcome** to the contact's inbox thread.

**Out of scope:** outbound sales calls, payments by phone, a voice-cloning studio, analytics.

### Non-functional requirements

- **Latency:** voice-to-voice reply in under ~1 second (p95). Longer feels broken.
- **Safety:** the agent books only slots that the availability tool returned. It never sees another tenant's data. It never reads PHI to an unverified caller.
- **Availability:** 24/7. If AI vendors fail, the call still ends well (take a message, or forward).
- **HIPAA:** BAAs with every vendor that gets audio or text (speech-to-text, LLM, text-to-speech). Encrypted recordings with a retention period.

### Numbers

5,000 practices × 40 calls a day = 200,000 calls a day. Over a 10-hour business day that is 20,000 calls an hour × 3 minutes = **~1,000 concurrent calls, ~2,000 at peak.** Each call holds one audio stream and makes an LLM call every few seconds. **The scale problem is concurrent long-lived streams and vendor capacity, not the database.**

## Stage 2: Data model

```mermaid
erDiagram
  LOCATION ||--o{ AGENT_CONFIG_VERSION : "configured by"
  LOCATION ||--o{ CALL : receives
  CONTACT ||--o{ CALL : makes
  CALL ||--o{ TOOL_INVOCATION : "agent used"
  CALL ||--o| BOOKING_REQUEST : "may create"

  AGENT_CONFIG_VERSION {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    int version
    text greeting
    jsonb business_hours
    jsonb services "names, durations, prices"
    text transfer_number
    text voice_id
  }
  CALL {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    uuid contact_id FK
    uuid agent_config_version_id FK
    text provider_call_sid UK
    text status "ringing|in_progress|transferred|ended"
    text outcome "booked|message|transferred|faq|abandoned"
    timestamptz started_at
    timestamptz ended_at
    text recording_key "object storage"
    text transcript_key "object storage"
    text summary
  }
  TOOL_INVOCATION {
    uuid id PK
    uuid call_id FK
    text tool "check_availability|book|transfer|take_message"
    jsonb args
    jsonb result
    text status "ok|error"
    int latency_ms
  }
  BOOKING_REQUEST {
    uuid id PK
    uuid org_id FK
    uuid call_id FK
    text idempotency_key UK
    text slot_id
    text external_appointment_id "nullable"
    text status "held|booked|failed|needs_staff"
  }
```

**Decisions to say out loud:**
- **The call is a conversation event.** A summary message goes in the contact's inbox thread (practice 01). Staff see the AI's calls and the human texts in one place.
- **Transcripts and recordings go to object storage**, not Postgres. Postgres keeps the key and the summary.
- **`tool_invocation` logs every tool call** with args, result, and latency. That is the debug and audit trail for "why did the AI book this?"
- **Versioned agent config.** Each call pins the version it used, so you can replay a bad call with the same prompt.
- **`booking_request.idempotency_key`** = `call_id + slot_id`. A retry after a timeout never makes a second booking.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  C[Caller] -- PSTN --> CP[CPaaS<br/>voice]
  CP -. "1 call webhook" .-> CA[Call API]
  CA -- "2 load config,<br/>match contact" --> DB[(Postgres)]
  CA -. "3 connect media stream<br/>(WebSocket)" .-> VA[Voice agent service<br/>one session per call]
  VA <-- "4 audio in: streaming STT" --> STT[Speech-to-text]
  VA <-- "5 prompt + tools" --> LLM[LLM]
  VA <-- "6 text to audio" --> TTS[Text-to-speech]
  VA -- "7 tool calls<br/>(tenant bound server-side)" --> BK[Booking service]
  BK -- 8 --> PN[PatientNow API]
  VA -- "9 after call: summary,<br/>transcript, recording" --> S3[(Object storage)]
  VA -- "10 call.completed event" --> DB
```

### Flow: a caller books a facial

1. A call comes in. The CPaaS provider sends a webhook. The call API answers with "connect a media stream".
2. The call API loads the location's agent config and matches the caller ID to a contact.
3. The provider opens a two-way audio WebSocket to a voice agent session.
4. Caller audio streams to speech-to-text. Endpointing (voice activity detection) decides when the caller has finished.
5. The transcript goes to the LLM with the system prompt (config) and the tools.
6. The LLM's reply streams to text-to-speech, and the audio streams back to the caller. Each stage streams, so the first word plays before the full reply exists.
7. The LLM calls `check_availability(service, date)`. The booking service returns real slot IDs. The caller picks one. The LLM calls `book(slot_id)`.
8. The booking service books in PatientNow (see practice 05) with the idempotency key.
9. After the call, the service uploads the recording and transcript, and writes a summary.
10. It writes `call.completed`. The inbox shows the call. Automations can start (for example, a confirmation text).

### Latency budget (say this)

| Stage | Budget |
|---|---|
| Endpointing (detect the caller stopped) | 200–300 ms |
| Speech-to-text final | ~100 ms |
| LLM time to first token | 300–500 ms |
| Text-to-speech first audio | 100–200 ms |
| Network | 50–100 ms |
| **Total** | **~0.8–1.2 s** |

Ways to cut it: stream every stage, keep all vendors in one region, keep the prompt short, cache the practice config, and say a filler line ("Let me check the calendar") while a slow tool runs.

### Access control and safety

- **The tenant is bound server-side.** The session knows `org_id` and `location_id` from the called number. Tool functions take those from the session, never from LLM arguments. A prompt injection ("book this at the other spa") cannot cross tenants.
- **Tools validate everything.** `book` accepts only a `slot_id` that `check_availability` returned in this call.
- **Identity check before PHI.** To read or change an existing appointment, the caller confirms name and date of birth, matched against the record. Callers who fail get a message-taking flow.
- **No PHI in logs.** Redact transcripts in application logs. Keep the full transcript only in encrypted storage.
- **Vendors:** only vendors with a BAA get audio or text.

### Failure handling

| Failure | What the system does |
|---|---|
| The LLM or speech vendor is slow or down | A timeout, then a fallback vendor. If both fail: "I'm having trouble. Can I take a message?" Or forward to the practice line or voicemail. |
| PatientNow booking fails | "I've noted your request. The team will text you to confirm." Create a `needs_staff` booking request and a task in the inbox. |
| The slot is taken between check and book | The booking service returns a conflict. The agent offers the next slots. |
| The call drops mid-booking | The idempotency key prevents a double booking on retry. A follow-up text confirms the result. |
| The agent server crashes mid-call | The call drops. The provider's fallback URL routes the next call to a healthy instance. Run sessions across many instances, and drain them during deploys. |
| The model says something wrong | Tools and validated data limit the damage. Review flagged calls. Run a test suite of scripted calls before each prompt change. |

### Scale

- 2,000 concurrent sessions: each holds a WebSocket and a small state. Scale the voice agent service horizontally. Route by call, and keep sessions sticky.
- Vendor rate limits and cost are the real limits. Track cost per call.
- Postgres only gets a few writes per call. That is small.

## Tradeoffs to say

- **Buy a voice-agent platform vs build the pipeline.** A platform ships fast. Building gives control of latency, cost, and vendor choice. Ask the panel which one Recura does today.
- **Speech-to-speech model vs STT → LLM → TTS.** Speech-to-speech can be faster and more natural. The pipeline gives text at each step for tools, logs, guardrails, and vendor choice.
- **Book directly vs create a request for staff.** Direct booking is the product's value. A request is safer for complex services (a consultation first). Make it a per-service setting.

## Follow-ups

- **Measure quality?** Booking rate, transfer rate, abandoned rate, p95 latency, and human review of a sample of transcripts. Run regression tests of scripted calls on every prompt change.
- **Support Spanish?** Detect the language early, and pick a speech-to-text model and voice for it. The rest of the pipeline is the same.
- **The caller asks a medical question?** The agent does not give medical advice. It takes a message for a provider, and flags the thread.
