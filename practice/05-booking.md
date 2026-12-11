# 05 · Booking with no double bookings

> **Prompt:** Patients book appointments online, by text, or through the AI receptionist. Design booking so that no provider, room, or device is ever double booked.

**The hard part:** two people (or a person and the AI) try to take the same slot at the same moment. One must win, and the other must get a clear answer fast. First, find out which system owns the calendar.

## Stage 1: Requirements

### Questions to ask

1. **Which system owns the calendar: PatientNow, or Recura?** If PatientNow owns it, Recura cannot guarantee "no double booking" alone. Recura must book through PatientNow's API and handle its conflicts. **Ask this first. It is the best "challenge the assumption" moment in this problem.**
2. What does a service need? A provider only, or a provider plus a room plus a device (a laser)?
3. Durations and buffers (cleanup time between clients)?
4. One location or many? Do providers work at more than one location?
5. Holds: does a patient hold a slot while they pay a deposit? For how long?
6. How far ahead can patients book? How many bookings a day?

### Functional requirements

1. **Show available slots** for a service, location, and date range.
2. **Hold a slot** for a short time (for example 10 minutes) during checkout or the call.
3. **Confirm** the booking. The slot is then taken.
4. **Cancel or reschedule.** The slot is free again.
5. **Never double book** a provider, a room, or a device.

**Out of scope:** payments (only "deposit paid: yes or no"), waitlists, recurring appointments, staff schedule editing.

### Non-functional requirements

- **Correctness over speed.** A double booking is the worst outcome. A rare "that slot was just taken" is acceptable.
- Availability reads are fast (< 300 ms), because the AI reads them during a live call.
- Booking writes are low volume, but contention on popular slots is real (Saturday mornings, new promotions).

### Numbers

5,000 practices × 30 bookings a day = **150,000 bookings a day, ~2 a second.** Reads are maybe 20× higher. **This is a correctness problem, not a scale problem.**

## Stage 2: Data model

Assume Recura owns the calendar (or keeps a strongly consistent copy for this design).

```mermaid
erDiagram
  LOCATION ||--o{ RESOURCE : has
  SERVICE ||--o{ SERVICE_REQUIREMENT : needs
  RESOURCE ||--o{ AVAILABILITY_RULE : "works during"
  CONTACT ||--o{ APPOINTMENT : books
  SERVICE ||--o{ APPOINTMENT : "is for"
  APPOINTMENT ||--|{ RESOURCE_BOOKING : reserves
  RESOURCE ||--o{ RESOURCE_BOOKING : "is reserved by"

  RESOURCE {
    uuid id PK
    uuid org_id FK
    uuid location_id FK
    text type "provider|room|device"
    text name
  }
  SERVICE {
    uuid id PK
    uuid org_id FK
    int duration_min
    int buffer_min
  }
  SERVICE_REQUIREMENT {
    uuid service_id FK
    text resource_type "provider|room|device"
    int quantity
  }
  AVAILABILITY_RULE {
    uuid id PK
    uuid resource_id FK
    int weekday
    time start_time
    time end_time
  }
  APPOINTMENT {
    uuid id PK
    uuid org_id FK
    uuid contact_id FK
    uuid service_id FK
    tstzrange period
    text status "held|booked|cancelled"
    timestamptz hold_expires_at
    text idempotency_key UK
  }
  RESOURCE_BOOKING {
    uuid appointment_id FK
    uuid resource_id FK
    tstzrange period "includes the buffer"
    bool active
  }
```

**The key line on the board:**

```sql
ALTER TABLE resource_booking
  ADD CONSTRAINT no_overlap
  EXCLUDE USING gist (resource_id WITH =, period WITH &&)
  WHERE (active);
```

- **The database guarantees no overlap.** Two transactions that try to reserve overlapping time on one resource: one commits, and the other fails with a constraint error. No race in app code can break this. (It needs the `btree_gist` extension for `=` on the resource ID.)
- **`resource_booking` is one row for each resource.** A laser facial with a provider, a room, and a laser makes three rows. All three insert in one transaction, or none do.
- **`period` includes the buffer**, so cleanup time also blocks the room.
- **`active`** is false for cancelled and expired holds. Inactive rows stay as history but do not block anything.
- **`idempotency_key`** (from the client, or `call_id + slot` for the AI) makes a retried request return the same appointment.

## Stage 3: Architecture and data flow

```mermaid
flowchart TB
  W[Web booking] --> API[Booking API]
  AI[AI receptionist] --> API
  SMS[Inbox / staff] --> API
  API -- "1 availability<br/>(read replica + cache)" --> RR[(Read replica)]
  API -- "2 hold: insert appointment<br/>+ resource rows" --> DB[(Postgres primary)]
  API -- "3 confirm: status=booked" --> DB
  DB -. "4 appointment.booked event" .-> EV[Automations,<br/>inbox, sync]
  J[Hold expiry job] -- "5 expire old holds" --> DB
```

### Flow

1. **Availability.** For each required resource type, take the working hours (`availability_rule`), remove exceptions and active bookings, and intersect the free time. Return slots where enough resources are free for the full duration plus buffer. Read from a replica, and cache per location and day for a few seconds. **A stale read is fine here, because step 2 is the real check.**
2. **Hold.** (Recura's Connect product really does this: an unpaid deposit holds the slot as "pending" for 30 minutes.) In one transaction, insert the appointment (`status = held`, `hold_expires_at = now() + 10 min`) and one `resource_booking` row for each resource. Pick specific resources (for example, the first free room). If the exclusion constraint fails, roll back and return **409** with the next free slots.
3. **Confirm.** After the deposit (or at once if there is none), set `status = booked`. The resource rows are already in place, so confirm cannot conflict.
4. Write `appointment.booked` through the outbox. Reminders, automations, and the inbox use it.
5. **Hold expiry.** A job each minute sets expired holds to `cancelled` and their resource rows to `active = false`. Booking also treats an expired hold as free: on a conflict with an expired hold, expire it in the same transaction, then retry once.

### If PatientNow (or another system) owns the calendar

Say this version too. It shows judgment. It is also the real case: Recura books into 11 practice systems (PatientNow, Boulevard, Zenoti, Mindbody, and others), and each one owns its own calendar.
- Put a `BookingProvider` adapter in front of each system: `getAvailability`, `hold` (if the system supports it), `book`, `cancel`, `lookupByReference`. The AI and the inbox call the adapter, never a vendor API directly.
- Recura calls PatientNow's booking API. PatientNow enforces conflicts. Recura keeps a read cache of availability, synced by webhooks plus polling.
- The cache can be stale. The AI says "Let me confirm that" and calls book. On a conflict, it offers the next slot.
- Recura needs idempotency keys on PatientNow's booking API, or a "lookup by our reference" call, so a timeout retry never books twice. If the API has neither, ask the PatientNow team to add one. That is a real cross-team dependency, and worth naming.

### Access control

- **Patients** (web booking) see only free slots and service names. They never see other patients or provider schedules in detail. They change only appointments that they can prove are theirs (a magic link or a verified phone number).
- **Staff** see full schedules for their locations.
- **The AI** books through the same API with a service identity scoped to one location. Same rules, no special path.
- **Rate-limit** public availability and hold endpoints, so a bot cannot hold every slot.

### Failure handling

| Failure | What the system does |
|---|---|
| Two holds race for one slot | The exclusion constraint lets one commit. The other gets a 409 with alternatives. |
| The client times out and retries | The same idempotency key returns the first result. |
| A hold is never confirmed | It expires in 10 minutes. The slot is free again. |
| A provider calls in sick | Staff mark an exception. Find affected appointments. Start a "reschedule" automation for each patient. |
| The PatientNow sync is down (if PatientNow owns the calendar) | Bookings fail closed: "I'll have the team confirm by text." Never book from a stale cache. |

## Tradeoffs to say

- **Exclusion constraint vs `SELECT ... FOR UPDATE` on a resource row vs serializable isolation.** The constraint is declarative, and the database proves it. Row locks also work, but every code path must take them in the same order. Serializable works, but it causes more retries under contention.
- **Compute availability on read vs precompute a slot table.** On read is simple and always correct, and it is fast enough at this size. A precomputed slot table is faster, but it must update on every change.
- **Holds vs book at once.** Holds stop "the slot was taken during checkout". The cost: expiry logic and slots held by people who leave.

## Follow-ups

- **"Any provider" vs a specific provider?** Availability merges free time across providers. The hold picks one provider and writes that row.
- **Time zones?** Store `tstzrange` in UTC. Compute availability in the location's time zone. Daylight saving time changes the UTC hours of a 9 am shift. Generate rules per local date.
- **A device shared between two locations?** The device is one resource. Both locations' services can require it. The constraint still holds.
