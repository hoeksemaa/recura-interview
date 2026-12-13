# 06 · Patient portal

> **Prompt:** Design a patient portal for med spa clinics. Patients use a mobile app or a website to book appointments, fill out forms before a visit, and pay for services. PatientNow, the clinic's EMR, holds the patient records and the calendar.

**How to use this page.** Do one stage at a time, aloud, with the timer. At the end of the stage, open its check. Tick each must-have that you said. Then read the reference answer, and start the next stage from the reference, not from your own answer.

## Stage 1: Requirements (10 min)

**Your task**

1. Restate the problem in one sentence.
2. Write at least 5 questions for the panel.
3. Write 3–5 core features. Start each one with a verb.
4. Write an out-of-scope list. Give a reason for each cut.
5. Name the non-functional requirements.
6. Estimate the load: bookings a day, and requests a second.
7. Say what the hard part is.

<details class="check">
<summary>Check stage 1</summary>

**Must-haves**

- [ ] You asked which system owns the patient records, the calendar, and payments.
- [ ] You asked how a patient signs in, and what happens when two patients share a phone number.
- [ ] You cut at least two features, with a reason for each.
- [ ] You named "a patient sees only their own data" as a requirement.
- [ ] You named "no double booking and no double charge".
- [ ] You said the load is small, so correctness matters more than scale.

**What the panel tells you.** Use these facts in stages 2 and 3.

- PatientNow owns patients, services, prices, and the calendar. Its API can read them and can book. The API has a rate limit.
- A patient signs in with a phone number and a one-time code. Family members can share a phone number.
- Payments go through a card processor with a hosted checkout page.
- New patients and existing patients can both use the portal.
- About 5,000 clinics.

**Reference answer**

Restate: "Patients book, fill out forms, and pay online, and PatientNow stays the record of truth. Is that right?"

Core features:

1. A patient **signs in** with a phone number and a one-time code.
2. A patient **sees** their upcoming appointments, and **books or cancels** one.
3. A patient **fills out and signs** the forms for a visit.
4. A patient **pays** for a service or a package.
5. Clinic staff **choose** which services and forms the portal shows.

Out of scope:

- **Monthly memberships:** recurring billing is a separate system. It does not change the core design.
- **Chat:** the communications product already has an inbox. The portal links to it.
- **Chart notes and lab results:** more PHI, and no help with booking. Show the minimum necessary.
- **One login across many clinics:** a patient signs in to each clinic separately. This can change later.
- **Analytics.**

Non-functional requirements:

- **Isolation:** a patient sees only their own data. Staff see only their own clinic.
- **Correctness:** no double booking, no double charge, no lost form.
- **One source of truth:** PatientNow.
- **HIPAA:** encryption, an audit log, session timeouts, BAAs with vendors. Card numbers never touch our servers.
- **Latency:** each page loads in under 1 second.

Numbers: 5,000 clinics × 30 bookings a day, half of them online = **75,000 bookings a day, about 1 a second.** About 10 page views for each booking = ~10 requests a second on average, ~100 at peak. One database is plenty. The real limit is PatientNow's rate limit.

The hard part: (1) link a phone login to the right patient, and show that patient only their own data; (2) write each booking, form, and payment to PatientNow exactly once.

</details>

## Stage 2: Data model (15 min)

**Your task**

1. Split the data: what does PatientNow own, and what must the portal own? Store only what the portal must own.
2. Draw the portal's tables with primary keys, foreign keys, and `org_id`.
3. Show how a login connects to a patient record.
4. Show the states of a form and of a payment.
5. Name one unique constraint that makes a retry or a duplicate safe.
6. Name the main query and its index.

<details class="check">
<summary>Check stage 2</summary>

**Must-haves**

- [ ] You left patients, services, and appointments in PatientNow, with no copy in the portal.
- [ ] Each portal table has `org_id`.
- [ ] Your login connects to the patient by PatientNow's patient ID, not by phone number.
- [ ] You showed the states of a form or a payment.
- [ ] You used a unique constraint for idempotency (a payment ID or an idempotency key).

**Reference answer**

Who owns what:

| PatientNow owns (read through its API) | The portal owns (in its own Postgres) |
|---|---|
| Patients, services and prices, providers, the calendar, appointments | Portal patients (the login link), form templates, form submissions, payments, the audit log |

Say why: "I don't copy patients or the calendar. A copy must stay in sync, and sync is the most bug-prone part of an integration. I read through PatientNow's API, with a short cache."

```mermaid
erDiagram
  PORTAL_PATIENT ||--o{ FORM_SUBMISSION : signs
  PORTAL_PATIENT ||--o{ PAYMENT : makes
  FORM_TEMPLATE ||--o{ FORM_SUBMISSION : "filled as"

  PORTAL_PATIENT {
    uuid id PK
    uuid org_id FK
    text emr_patient_id "PatientNow ID"
    text phone
    timestamptz verified_at
  }
  FORM_TEMPLATE {
    uuid id PK
    uuid org_id FK
    text name
    int version
    jsonb fields
  }
  FORM_SUBMISSION {
    uuid id PK
    uuid org_id FK
    uuid portal_patient_id FK
    uuid template_id FK
    text emr_appointment_id
    jsonb answers
    text status "draft, signed, filed"
    timestamptz signed_at
  }
  PAYMENT {
    uuid id PK
    uuid org_id FK
    uuid portal_patient_id FK
    text emr_service_id
    int amount_cents
    text status "pending, paid, recorded"
    text idempotency_key UK
    text processor_payment_id UK
  }
```

Say these points:

- **`portal_patient` is the link, not a copy.** One row for each PatientNow patient at one clinic: `UNIQUE (org_id, emr_patient_id)`. The phone is not unique, because a mother and a daughter can share one.
- **`emr_patient_id`, not `patientnow_id`.** Recura already connects to 11 practice systems. The generic name keeps the model ready for a second EMR.
- **Form templates never change.** An edit makes a new version: `UNIQUE (org_id, name, version)`. A signed form always points at the exact text that the patient saw.
- **States:**
  - Form submission: `draft → signed → filed`. `filed` means it is in the PatientNow chart. A signed form never changes.
  - Payment: `pending → paid → recorded`, or `pending → failed`, or `paid → refunded`. `recorded` means the sale is in PatientNow.
- **Unique constraints for safety:** `UNIQUE (idempotency_key)` makes a double tap one payment. `UNIQUE (processor_payment_id)` makes a duplicate webhook harmless.
- **Main queries and indexes:**
  - "This patient's forms and payments": an index on `portal_patient_id`.
  - "Signed forms that are not filed yet" (the worker's query): a partial index `ON form_submission (signed_at) WHERE status = 'signed'`.

</details>

## Stage 3: Architecture and data flow (20 min)

**Your task**

1. Draw the simplest set of boxes that works.
2. Walk the sign-in flow with numbered arrows.
3. Walk the booking flow with numbered arrows.
4. Say how a signed form and a payment get to PatientNow.
5. Say the access-control layers.
6. Name 3 failures and what the system does for each.
7. Say where the first bottleneck is.

<details class="check">
<summary>Check stage 3</summary>

**Must-haves**

- [ ] One API, one database, one background worker. No microservices, no Kafka.
- [ ] The server takes the patient ID from the session, never from the request.
- [ ] The booking call to PatientNow carries an idempotency key, so a retry never books twice.
- [ ] PatientNow makes the final check that the slot is free.
- [ ] Forms and payments get to PatientNow through a background job with retries.
- [ ] You named at least 3 failures, with a fix for each.

**Reference answer**

```mermaid
flowchart TB
  APP[Patient app and website] --> API[Portal API]
  ADMIN[Clinic admin console] --> API
  API --> DB[(Postgres<br/>portal data)]
  API -- "read and book<br/>(short cache)" --> PN[PatientNow API]
  API -- "sign-in codes,<br/>confirmation texts" --> MSG[Messaging service<br/>existing product]
  APP -- "card details<br/>(hosted checkout)" --> PAY[Card processor]
  PAY -. "payment webhook" .-> API
  W[Worker] -- "claim signed forms<br/>and paid payments" --> DB
  W -- "file form,<br/>record sale" --> PN
```

**Flow 1: sign-in**

1. The patient opens the clinic's portal. The URL (or the clinic picker in the app) gives the `org_id`.
2. The patient enters a phone number. The API sends a 6-digit code through the messaging service.
3. The patient enters the code. The API asks PatientNow for the patients at this clinic with this phone number.
4. One or more matches: the patient enters a date of birth, and that picks the record. No match: the API creates a new patient in PatientNow.
5. The API upserts `portal_patient` and starts a session with `org_id` and `portal_patient_id`.

**Flow 2: booking**

1. The app asks for free slots. The API reads them from PatientNow, with a 30-second cache for each clinic and day.
2. The patient picks a slot. The app sends `POST /bookings` with an `Idempotency-Key` header.
3. The API calls PatientNow's book endpoint with the same key. PatientNow checks that the slot is still free.
4. Success: show the confirmation, and send a text through the messaging service. Slot taken: show the next free slots. Timeout: retry with the same key. It cannot book twice.

If PatientNow's API has no idempotency key, look up the booking by our reference before a retry. If it has neither, ask the PatientNow team to add one. Name this dependency out loud.

**Flow 3: forms and payments**

- The patient signs a form, and its status becomes `signed`. The worker claims signed rows with `FOR UPDATE SKIP LOCKED`, files each form to the PatientNow chart, and sets `filed`. The submission ID is the idempotency key.
- The patient pays on the processor's hosted page. The processor's webhook sets the payment to `paid`. The worker records the sale in PatientNow and sets `recorded`.
- Say: "The status column is the queue. I add a real queue only when there are many kinds of writes."

**Access control**

- Patients and staff sign in separately, and use separate routes. A staff token never works on a patient route.
- The API never trusts a patient ID from the request. It takes `org_id` and `portal_patient_id` from the session.
- Each PatientNow call uses the clinic's own credentials, chosen by the session's `org_id`.
- Staff have a role (admin or front desk) and see only their clinic.
- Each read of patient data writes an audit event.
- Code attempts have a limit for each phone number and each IP address.

**Failure handling**

| Failure | What the system does |
|---|---|
| PatientNow is slow or down | Booking shows a clear error: "Try again in a minute." Forms and payments wait for the worker, which retries with backoff. Nothing is lost. |
| The booking call times out | Retry with the same idempotency key. One booking. |
| The front desk took the slot first | PatientNow rejects the booking. Show the next free slots. |
| A double tap on "Pay" | The same idempotency key gives one payment. |
| A duplicate payment webhook | `processor_payment_id` is unique. The second webhook does nothing. |
| The worker crashes while it files a form | The row is still `signed`. The next run files it, with the same key. |
| Two patients share a phone number | The date of birth picks the right record. Never link on the phone number alone. |

**Scale.** The load is small. The first bottleneck is PatientNow's rate limit. Fix it in this order: a longer cache for free slots; then, only if that is not enough, a local copy of the calendar that PatientNow's webhooks keep up to date.

**Tradeoffs to say**

- **Read through vs a local copy.** Read through is simpler and always fresh. The cost: the portal depends on PatientNow's speed. Add a copy only when the rate limit or the latency hurts.
- **Status column vs a queue.** A status column is enough for two kinds of writes. Add a queue when the kinds of writes grow.
- **Book now vs book later.** Booking is synchronous, because the patient wants an answer now. Forms and payments can wait a few seconds, so the worker sends them.
- **One login for each clinic vs one account for all clinics.** One login for each clinic is the simplest isolation for version 1.

</details>

## Follow-ups

Answer each one aloud in 1 minute. Then open it.

<details class="check">
<summary>A mother books for her 15-year-old daughter. What changes?</summary>

Add a `patient_access` table: the mother's `portal_patient_id`, the daughter's `portal_patient_id`, and `verified_by` (staff). After sign-in, the session lists each patient that the mother can act for, and she picks one. The audit log records who acted for whom. The access ends at age 18, or as the state's rules say.

</details>

<details class="check">
<summary>PatientNow's rate limit is too low for the free-slot reads. What now?</summary>

First, make the cache longer: a stale slot list is safe, because PatientNow still checks at booking time. If that is not enough, keep a local copy of the calendar. PatientNow's webhooks update it, and a nightly job compares it with PatientNow and fixes any difference. Booking still goes to PatientNow for the final check.

</details>

<details class="check">
<summary>A clinic uses a different EMR, not PatientNow. What changes?</summary>

Put an adapter interface in front of each EMR: `findPatients`, `getSlots`, `book`, `cancel`, `fileForm`, `recordSale`. The PatientNow adapter is the first one. The data model already uses `emr_patient_id`, so the tables do not change. A new EMR needs a new adapter.

</details>

<details class="check">
<summary>How do you test the PatientNow integration?</summary>

- A fake PatientNow that runs in tests and acts like the real API, including errors and timeouts.
- Contract tests against recorded real responses, so a change in PatientNow's API fails a test, not production.
- Send each write twice, and check that there is one result.
- Test the timeout path: the first call times out, the retry succeeds, and there is one booking.

</details>

<details class="check">
<summary>A patient changes their phone number. How do they sign in?</summary>

The clinic updates the phone number in PatientNow. Sign-in always asks PatientNow for the patients with this phone number, so the new number finds the record after the date-of-birth check. The API then updates the phone on `portal_patient`. The old number no longer finds the record.

</details>

<details class="check">
<summary>Why not store the patient's appointments in your own database?</summary>

Two copies means two sources of truth, and a sync job that can drift. Sync bugs are the hardest bugs in an integration. Read-through is simpler. I add a copy only when PatientNow's rate limit or latency makes it necessary, and then PatientNow still does the final check on each write.

</details>
