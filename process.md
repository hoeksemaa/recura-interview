# The interview process

## Where you are

| Date | Step | Result |
|---|---|---|
| Nov 30 | Referral from Andrew Rose (Fractal). Courtney Walsh (Senior Talent Acquisition Partner) emails. | |
| Dec 1 | Recruiter call with Courtney. | Moved forward |
| Dec 4 | 30-minute call with Jake Zegil, CTO of Recura. | Moved forward |
| Dec 7 | Take-home sent: [grocery-workflow](https://github.com/hoeksemaa/grocery-workflow) and a 5-minute video. | Moved forward |
| Dec 9 | Courtney invites you to "the final step in the hiring process". | |
| **Dec 14** | **Onsite system design, 2:00–3:00 pm, with Jake Zegil, Daniel Gavidia, and Peter Boling.** | **You are here** |
| After | Decision and offer. Ask for the timeline at the end of the interview. | |

This is the last step. No other round follows it.

## The final round, in their words

Courtney sent two emails on December 9. These are their exact words.

**First email:**

> - Duration: 60 minutes
> - Address: 300 Kent Avenue, Suite 609, Brooklyn NY 11249
> - Format: Collaborative white-boarding session
> - You'll be given an open-ended engineering problem and asked to design a system to solve it.
>
> What we're evaluating: We're primarily interested in how you approach engineering problems and make technical decisions.
>
> We'll be looking at:
> - Clarifying requirements and defining system constraints
> - Designing a high-level architecture and data model
> - Discussing scalability, reliability, and failure handling
> - Explaining technical tradeoffs and design decisions

**Second email ("the team added some additional information"):**

> You'll be given an open-ended engineering problem and asked to design a system to solve it in three parts.
>
> The stages of the interview:
> 1. Requirements / Clarification
> 2. Data modeling (visual diagramming)
> 3. Architecture and Data Flow (more visual diagramming)
>
> What we are evaluating:
>
> **Communication**
> - How you define and explore functional requirements
> - Clarity of communication regarding concepts, tradeoffs, and decision-making.
>
> **Data Modeling & Architecture**
> - Accuracy and extensibility of data models and system components
> - Clear and accurate design and descriptions of data flow, access control, and system parts
>
> **Engineering Judgment**
> - How do you prioritize what parts of the system to focus on, and what parts you do not, and why?
> - Challenges assumptions, adapts to new information, and avoids unnecessary complexity
>
> This is not a coding interview. We're interested in how you approach ambiguous problems, structure your thinking, and design practical, reliable systems.

**Your question, "Would you recommend anything to consider?" Courtney's answer (Dec 10):**

> I think some of biggest things will be communication & really showcasing your thought process.

## What this tells you

1. **The structure is fixed.** Requirements, then data model, then architecture and data flow. Follow their order. Say each change of stage out loud: "The requirements are clear. Next, the data model."
2. **The data model is its own stage.** Most system design prep skips it. Here it is one third of the interview. Draw real tables with keys, relations, and status fields. See [game-plan.md](game-plan.md#stage-2-data-model-15-min).
3. **Access control is named in the rubric.** Show who can see what, and where the system enforces it. In multi-tenant health software, a mistake here is the worst bug.
4. **"Avoids unnecessary complexity" is named in the rubric.** Do not add Kafka, microservices, or sharding by default. Give a number that shows each part is necessary.
5. **"Adapts to new information" is named in the rubric.** The panel will change a requirement or push back. Agree, update the board, and say what the change affects.
6. **"What parts you do not [focus on], and why" is named in the rubric.** Say what you skip, and why, out loud. Write an "Out of scope" list on the board.
7. **It is collaborative.** Treat the three people as teammates at a design review. Ask them questions. Use their answers.

## The rubric, and how to show each item

| They score | What it looks like | What you do |
|---|---|---|
| Defines and explores functional requirements | Good questions before any boxes | Ask 5–8 questions. Write 3–5 core features on the board. Confirm them. |
| Clear communication of concepts and tradeoffs | Each decision has a reason | Use the pattern "I'll use X because Y. The cost is Z." |
| Accurate and extensible data models | Tables that fit the requirements and can grow | Draw entities, keys, relations, and states. Show one change that the model supports with no rewrite. |
| Clear data flow, access control, system parts | A numbered path that a listener can follow | Number the arrows. Walk one request from end to end. Say where each permission check happens. |
| Prioritization | You spend time on the hard, important part | Say "The hard part here is X, so I'll go deep there." |
| Challenges assumptions | You question the prompt with respect | "Does the AI book directly, or does a human approve? That changes the design." |
| Adapts to new information | You change the design when they push | "Good point. That breaks X. I'll change it to Y." |
| Avoids unnecessary complexity | Simple first, with numbers | "60 writes a second fits one Postgres. I'll skip a message broker for now." |

## Their values match the rubric

The job post lists four company values. The rubric scores the same things.

| Value (job post) | In the interview |
|---|---|
| "We deliver simplicity ... We avoid over-engineering" | Start simple. Add parts only for a stated reason. |
| "We set the pace ... urgency and accuracy" | Keep moving. Do not stall on one detail. |
| "We act with intention ... prioritize effectively" | Say what you focus on, and why. |
| "We practice precision ... pay attention to details" | Exact keys, states, and failure cases. Correct numbers. |

## The likely problem

The panel builds Recura's messaging and voice product. The job is "inbox functionality, message threading, and conversation state", "automation triggers", and "reliability and correctness in event-driven user flows". The problem will likely come from this area. The [practice](practice/) folder has six problems from it:

1. [Unified inbox](practice/01-unified-inbox.md): SMS, calls, and web chat in one thread per patient.
2. [Automations](practice/02-automations.md): triggers, conditions, waits, and actions (this extends your take-home).
3. [Appointment reminders](practice/03-reminders.md): scheduled sends at scale, with replies.
4. [AI receptionist](practice/04-ai-receptionist.md): a voice agent that answers calls and books.
5. [Booking](practice/05-booking.md): no double bookings of providers, rooms, or devices.
6. [Patient portal](practice/06-patient-portal.md): patients book, fill out forms, and pay, on top of PatientNow.

If the problem is something else, use the same three stages. The method in [game-plan.md](game-plan.md) works for any problem.

## After the interview

- Ask the panel for the next steps and the timeline.
- Send a short thank-you email to Courtney the same day. Name one thing from the discussion.
