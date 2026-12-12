# 06 · Patient portal

> **Prompt:** Design a patient portal for med spa clinics. Patients use a mobile app or a website to book and reschedule appointments, buy services, packages, and memberships, and fill out forms before a visit. Clinic staff set up the portal in an admin console. PatientNow, the clinic's EMR, holds the patient record and the calendar.

**The hard part:** identity and access. A patient signs in with a phone number, and the system must link that login to the right patient record at the right clinic. Then it shows that patient only their own data. Also, PatientNow stays the source of truth: each booking, purchase, and signed form must reach PatientNow exactly once, even when PatientNow is slow or down.

## Stage 1: Requirements

### Questions to ask

1. Who are the users? Patients, parents or guardians of minors, clinic staff, clinic admins?
2. Is it one app for all clinics, or a branded portal for each clinic? Can one patient use two clinics? **This changes the identity model. Ask it.**
3. Which system owns what? PatientNow owns patients, appointments, and charts. Who owns purchases (PatientNow's payments product, or a processor that we integrate)? Who owns forms? **This changes the design. Ask it.**
4. How does a patient sign in? A phone number and a one-time code is the usual way. Can new patients sign up, or only patients that the clinic already has?
5. What does a patient see? Appointments, purchases, package and membership balances, and forms. Chart notes, photos, or lab results? (Each one adds PHI to the portal.)
6. Purchases: one-time card payments, packages (for example, 3 laser sessions), recurring memberships, deposits for bookings?
7. Forms: who builds them? Must a signed consent go into the PatientNow chart?
8. How does it connect to the communications product? A reminder text with a portal link? A "form due" text? Portal events in the inbox?
9. Numbers: how many clinics, patients for each clinic, bookings a day?

### Functional requirements

1. A patient **signs in** with a phone number and a one-time code, and sees only their own records at that clinic.
2. A patient **books, reschedules, or cancels** an appointment, inside the clinic's booking rules.
3. A patient **buys** a service, package, or membership, and sees their balances.
4. A patient **fills out and signs forms** before a visit. The signed form reaches the chart.
5. A clinic admin **configures the portal:** services shown online, booking rules, forms, branding.

**Out of scope:** chart notes and lab results in the portal, telehealth, chat in the portal (the inbox already does this; the portal links to it), loyalty points, analytics. None of these changes the core design.

### Non-functional requirements

- **Isolation at two levels:** a patient sees only their own records. Staff see only their own clinic.
- **Exactly once into PatientNow:** no lost booking, no double booking, no double charge. A double charge is the worst bug in this system.
- **Availability:** patients can browse and see their data when PatientNow is slow or down.
- **Freshness:** the calendar that a patient sees is seconds old at most. The final check happens when the booking is written.
- **HIPAA and PCI:** PHI encrypted, an audit log, session timeouts, a BAA with each vendor. Card numbers never touch our servers: the processor's hosted card fields return a token.
- **One API** for the mobile app, the web portal, and the admin console.

### Numbers

5,000 clinics × ~30 bookings a day, half through the portal = **75,000 portal bookings a day, ~1 a second.** About 10 portal sessions for each booking = ~750,000 sessions a day, **~100–200 requests a second at peak.** About one form and a fraction of a purchase for each booking. **This is an access-control and correctness problem, not a scale problem.** The real throughput limit is PatientNow's API rate limit. Ask what it is.

## Stage 2: Data model

Draw the identity tables first. They are the hard part.

**Identity and access**

```mermaid
erDiagram
  ACCOUNT ||--o{ PATIENT_LINK : "signs in as"
  PATIENT ||--o{ PATIENT_LINK : "reached by"
  ORGANIZATION ||--o{ PATIENT : has
  PATIENT ||--o{ APPOINTMENT : books

  ACCOUNT {
    uuid id PK
    text phone_e164 UK
    text email
    timestamptz verified_at
  }
  PATIENT_LINK {
    uuid id PK
    uuid account_id FK
    uuid org_id FK
    uuid patient_id FK
    text relationship
    text verified_by
    timestamptz revoked_at
  }
  PATIENT {
    uuid id PK
    uuid org_id FK
    text emr_patient_id "unique per org"
    text first_name
    date dob
    text phone_e164
    timestamptz synced_at
  }
  APPOINTMENT {
    uuid id PK
    uuid org_id FK
    uuid patient_id FK
    text emr_appointment_id
    uuid service_id FK
    tstzrange period
    text status
    text source
    text idempotency_key UK
  }
```

**Purchases**

```mermaid
erDiagram
  PATIENT ||--o{ PURCHASE : makes
  PURCHASE ||--|{ PURCHASE_ITEM : contains
  CATALOG_ITEM ||--o{ PURCHASE_ITEM : "sold as"
  PATIENT ||--o{ ENTITLEMENT : holds
  CATALOG_ITEM ||--o{ ENTITLEMENT : grants

  PURCHASE {
    uuid id PK
    uuid org_id FK
    uuid patient_id FK
    text status
    int total_cents
    text idempotency_key UK
    text processor_payment_id UK
  }
  PURCHASE_ITEM {
    uuid id PK
    uuid purchase_id FK
    uuid catalog_item_id FK
    int quantity
    int unit_price_cents
  }
  CATALOG_ITEM {
    uuid id PK
    uuid org_id FK
    text kind "service, package, membership"
    int price_cents
    bool sold_online
    text emr_item_id
  }
  ENTITLEMENT {
    uuid id PK
    uuid org_id FK
    uuid patient_id FK
    uuid catalog_item_id FK
    int units_left
    text status
    date renews_on
  }
```

**Forms and the sync queue**

```mermaid
erDiagram
  PATIENT ||--o{ FORM_SUBMISSION : signs
  FORM_VERSION ||--o{ FORM_SUBMISSION : "filled as"
  FORM_SUBMISSION ||--o{ EMR_WRITE : "sent by"

  FORM_VERSION {
    uuid id PK
    uuid org_id FK
    uuid form_id
    int version
    jsonb schema
    timestamptz published_at
  }
  FORM_SUBMISSION {
    uuid id PK
    uuid org_id FK
    uuid patient_id FK
    uuid appointment_id FK
    uuid form_version_id FK
    jsonb answers "encrypted"
    text status
    timestamptz signed_at
    text pdf_key "object storage"
  }
  EMR_WRITE {
    uuid id PK
    uuid org_id FK
    text kind "book, cancel, file_form, ..."
    uuid entity_id
    text status
    int attempts
    timestamptz next_attempt_at
    text idempotency_key UK
  }
```

Say these points while you draw:

- **`account` is not `patient`.** An account is a login: one person with one phone number. A patient is a record at one clinic. `patient_link` joins them. One account can link to patients at two clinics, and a parent's account can link to a child's record (`relationship = guardian`). This is the same idea as "contact is not patient" in the inbox problem.
- **Never link on the phone number alone.** A mother and a daughter can share a phone. A link needs a second fact (date of birth), a staff action, or an invite from the clinic. `verified_by` records which one (`dob_match`, `staff`, or `invite`). `relationship` is `self` or `guardian`.
- **`account` is the only table with no `org_id`.** Every other table has `org_id`, and a session works inside one clinic at a time.
- **`patient` and `appointment` are a mirror of PatientNow.** The mirror holds only the fields the portal shows (minimum necessary). `synced_at` shows how old each row is.
- **`emr_id`, not `pn_id`.** Recura already integrates with 11 practice systems. The external ID columns and an adapter keep the model ready for a second EMR.
- **`emr_write` is an outbox.** Each change that must reach PatientNow inserts a row in the same transaction as the local change. `entity_id` points to the appointment, purchase, or form. A worker sends it. The idempotency key makes a retry safe.
- **Immutable form versions.** A signed submission points at the exact version that the patient saw. An admin edit makes a new version. Old signatures stay valid.

State machines (draw them small):
- `purchase`: `pending → authorized → paid`, or `authorized → voided`, or `pending → failed`; `paid → refunded`.
- `appointment` from the portal: `requested → booked`, or `requested → conflict`; `booked → cancelled`.
- `form_submission`: `draft → signed → filed`. A signed form never changes.
- `emr_write`: `pending → sent → confirmed`, or `→ needs_review` after the last retry.

Access patterns and indexes:
- "My upcoming appointments": `appointment (org_id, patient_id, period)`.
- Link at sign-in, "patients at this clinic with this phone": `patient (org_id, phone_e164)`.
- Staff, "tomorrow's patients with forms not signed": `appointment (org_id, period)` joined to `form_submission (appointment_id, status)`.
- The sync worker's queue: a partial index on `emr_write (next_attempt_at) WHERE status = 'pending'`.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  PA[Patient app<br/>React Native] --> API[Portal API]
  PW[Patient web portal] --> API
  AD[Clinic admin console] --> API
  API -- "sign-in code (SMS)" --> MSG[Messaging service<br/>existing product]
  API -- "1 availability from mirror<br/>2 requested booking + pending purchase" --> DB[(Postgres<br/>portal data + mirror)]
  PA -- "3 card details<br/>(hosted fields)" --> PAY[Payment processor]
  PAY -. "4 payment.authorized webhook" .-> API
  API -- "5 purchase authorized<br/>+ emr_write row, one transaction" --> DB
  DB -- "6 claim job (SKIP LOCKED)" --> SW[EMR sync worker]
  SW -- "7 create appointment<br/>with our booking ID" --> PN[PatientNow API]
  SW -- "8 capture payment" --> PAY
  DB -. "9 appointment.booked<br/>(outbox)" .-> MSG
  PN -. "webhooks + reconcile poll" .-> SW
  API -- "signed URLs" --> S3[(Object storage<br/>signed form PDFs)]
```

### Flow 1: a patient signs in

1. The patient opens the clinic's portal. The subdomain (or the clinic picker in the app) gives the `org_id`.
2. The patient enters a phone number. The API rate-limits by phone and by IP, then sends a 6-digit code through the messaging service.
3. The patient enters the code. The API finds or creates the `account`.
4. The API looks up patients at this clinic with that phone number:
   - **One match:** ask for the date of birth. If it matches, create the `patient_link`.
   - **More than one:** ask for the first name and the date of birth to pick one.
   - **No match:** a new patient. Create the local patient and an `emr_write` row to create the patient in PatientNow.
   - **No confident match:** send it to a staff review queue. Do not guess.
5. The session: a short access token (15 minutes) and a refresh token. The token holds `account_id` and `org_id`. The server loads the allowed patient IDs on each request, so a revoked link stops working at once.

### Flow 2: a patient books a facial with a deposit

1. The app reads availability from the mirror. It is fast, and it works when PatientNow is slow.
2. The patient picks a slot. `POST /bookings` with an `Idempotency-Key` header. The API writes `appointment (status = requested)` and `purchase (status = pending)`.
3. The app sends the card details straight to the processor (hosted fields). Our servers never see the card number.
4. The processor sends `payment.authorized`. The webhook handler is idempotent on `processor_payment_id`.
5. In one transaction: `purchase → authorized`, and insert `emr_write (kind = book)`.
6. The sync worker claims the job with `FOR UPDATE SKIP LOCKED`.
7. It creates the appointment in PatientNow with our booking ID as the external reference. **PatientNow does the final conflict check.** On success, store `emr_appointment_id` and set `booked`.
8. Only now, capture the payment. **Authorize first, capture after the booking is confirmed.** A failed booking voids an authorization, and the patient never sees a charge and a refund.
9. The outbox sends `appointment.booked` to the messaging product: a confirmation text, reminders, and automations.

**Forms, in short:** a reminder text links to the form. The patient signs. The API stores an immutable submission, renders a PDF to object storage, and inserts `emr_write (kind = file_form)`. The worker files it to the chart. Status `filed` closes it.

### Access control

This is the center of the problem. Say each layer.

- **Two kinds of user, kept apart.** Patients and staff have separate sign-in, separate token audiences, and separate route groups. A staff token never works on a patient route, and a patient token never works on a staff route.
- **Patient scope in one place.** Every patient query filters by `org_id` and by the patient IDs linked to this account at this clinic. A repository layer takes a `PatientScope` object, so no handler can forget the filter.
- **Row-level security as the backstop.** Each transaction sets `app.org_id` and `app.patient_ids`. A policy on each patient-owned table checks them.
- **IDs are not security.** IDs in URLs are UUIDs, but the scope check is what blocks access to another patient's records.
- **Guardians.** A guardian link needs staff verification. It ends when the child reaches the age in the clinic's rules.
- **Staff** use role and location scope, as in the inbox: admins edit the catalog and forms; front desk sees submissions.
- **Minimum necessary.** The portal shows appointments, purchases, and forms. It does not show chart notes.
- **Audit.** Each read of PHI, by a patient or by staff, writes an `audit_event`.
- **Account takeover.** Code attempts are capped. The sign-in screen never says "this phone has an account". A sign-in on a new device sends a text.

### Failure handling

| Failure | What the system does |
|---|---|
| PatientNow is down or slow | Reads come from the mirror, with "updated 2 min ago". Bookings stay `requested`, and the card stays authorized, not charged. The worker retries with backoff. After N hours, a staff review queue. |
| The slot was taken at the front desk | PatientNow rejects the booking. Set `conflict`, void the authorization, text the patient the next free slots. |
| The worker crashes after PatientNow booked but before we saved the ID | The retry looks up the appointment by our booking ID first, then creates it only if it is missing. If PatientNow has no lookup or idempotency key, ask the PatientNow team for one. |
| A duplicate or late payment webhook | Unique `processor_payment_id`. Status moves only forward. |
| The patient taps "Pay" twice | The same `Idempotency-Key` returns the first result. |
| The mirror drifts (a missed webhook) | A reconcile poll for each clinic covers the next 30 days of appointments. The write in step 7 is the final check. |
| A link to the wrong patient | Never link on the phone alone. Staff can unlink. The audit log shows who saw what. |

### Scale

One Postgres primary is enough for years. The first bottleneck is **PatientNow's API rate limit**: the reconcile poll and the morning booking peak. Give the sync worker a rate limiter for each clinic. Prefer webhooks to polling. Cache availability for each location for 30–60 seconds.

## Tradeoffs to say

- **Mirror vs read-through.** A mirror is fast and survives a PatientNow outage, but it can be stale. Read-through is always fresh, but it is slow and fails with PatientNow. Read from the mirror; make the write the final check.
- **One account across clinics vs one account for each clinic.** One account is better for one mobile app, but linking is harder, and a bug can cross tenants. One account for each clinic is the simplest isolation. Choose one account with a link for each clinic, `org_id` on every data row, and a session in one clinic at a time.
- **Authorize then capture vs charge then refund.** Authorize then capture costs one more step. It removes refunds for failed bookings.
- **Build forms vs use PatientNow's forms.** If PatientNow has a forms engine, the portal only shows and submits forms. Ask first. Do not build a second forms product.

## Follow-ups

- **A mother books for her 15-year-old daughter.** A guardian link, verified by staff. The session can act for each linked patient. The audit log records who acted for whom.
- **A clinic moves from PatientNow to another EMR.** The `emr_id` columns and the adapter interface stay. Write a new adapter, and run a backfill sync.
- **A patient changes their phone number.** Sign in with email instead, or the clinic sends an invite to the new number. Never move a link by phone number alone.
- **A monthly membership charge fails.** Retry on a schedule. Text the patient a link to update the card. After the last retry, set the entitlement to `paused`.
- **How do you test the PatientNow sync?** A fake PatientNow that runs in tests. Contract tests against recorded responses. Send every write twice and check for exactly one result.
- **Old versions of the mobile app stay in use.** Make only additive API changes. Set a minimum supported app version, and block older versions with an update screen.
