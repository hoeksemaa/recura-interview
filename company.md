# PatientNow and Recura

**In one line:** PatientNow sells the all-in-one software that runs a med spa (records, scheduling, payments, marketing). Recura is its Brooklyn AI team. Recura answers every patient call and text, and books the patient into the practice's calendar.

## PatientNow

| | |
|---|---|
| What | All-in-one software for cash-pay, elective practices: med spas, plastic surgery, dermatology, weight loss, wellness, IV therapy |
| Products | EMR (charting, AI Scribe, eRx, labs, telehealth), scheduling and online booking, payments and memberships, marketing (SMS, email, reviews), analytics, RxPhoto (before-and-after photos) |
| Size | 5,000+ practices (company claim). About 160 staff (third-party estimate). |
| Founded | 2004, Denver area |
| Owners | PSG (Providence Strategic Growth) and Blue Star Innovation Partners, since 2020 |
| CEO | Keri Gohman, since April 2025 (before that: President of Xero Americas) |
| Core stack | .NET/C#, Angular, React, Node, AWS (from past DevOps job posts; not confirmed) |

### Timeline

| When | What |
|---|---|
| 2004 | PatientNow starts, aesthetics only |
| 2020 | PSG and Blue Star invest |
| 2023 | Combines with Crystal Clear Digital Marketing, RxPhoto, and Envision |
| Jan 2025 | Announces a web-based rebuild with AI |
| Apr 2025 | Keri Gohman becomes CEO |
| Oct 2025 | **Buys Recura** |
| Apr 2026 | Recura AI iOS app 1.0 (published by "Patient Now Inc") |
| Sep 2026 | **Communications Hub** (unified inbox) ships in PatientNow Essentials, free for PatientNow and Recura customers |
| Nov 23, 2026 | **"AI-Powered Communications Hub + VoIP"** launch: phone system, CRM, and AI inside the EMR. Practices keep their numbers. AI email and social messaging are "future updates". |

## Recura

| | |
|---|---|
| What | AI front desk for aesthetic practices: answers calls and texts 24/7, follows up on leads, books appointments |
| Founded | 2024, Brooklyn. Co-founder and CEO: Harrison Cuker. The team page lists Jake Z. as co-founder and CTO. |
| Origin | The app still logs in at `app.medspareceptionist.com`. Jake Zegil wrote the MedSpa Receptionist blog. Recura most likely began as MedSpa Receptionist (inference). |
| Funding | About $3.2M before the sale (self-reported) |
| Status | A standalone product line inside PatientNow. It also sells to practices that do not use PatientNow. |
| Engineering | The CTO and about 7 engineers (a June 2026 job post): a team lead, a founding engineer, three AI engineers, QA, and a technical solutions engineer (team page) |
| Office | 300 Kent Ave, Suite 609, Brooklyn (the interview address) |

The CEO frames the deal as a move from a "system of record" (PatientNow) to a "system of action" (AI that books and sells).

### Products

| Product | What it does |
|---|---|
| **AI Receptionist** | Answers calls and texts, answers questions, books. Voice cloning, many languages. Modes: after-hours only, overflow after a few rings, or 24/7. Call recording with AI transcripts. |
| **AI Sales Director** | Follows up on leads until they book |
| **Webchat Coordinator** | AI web chat on the practice's site |
| **Connect** | Wakes up dormant patients. Syncs PatientNow data **daily**. An AI Copilot builds segments from plain-language prompts. Deposits send a payment link and hold the slot as "pending" for 30 minutes. |
| **CRM** (Feb 2026) | Pipelines with editable stages, a lead value for each stage, tags. Notification rules = **event + filter + schedule**, sent in-app, by SMS, or by email. Staff rate each AI reply good or bad. |
| **Communications Hub** (Sep 2026) | The unified inbox, embedded in the PatientNow EMR. See the next section. |
| **Recura Link** | Paid VoIP add-on |
| **Mobile app** | iOS, since April 2026 (React Native, from a job post) |

Claims: a reply "in under 30 seconds". 30–40% of inquiries come after hours.

### How the real inbox works (help article, Sep 30, 2026)

Use these facts to ask sharp questions. Do not recite them as the answer. The panel wants your design.

- **Two views:** a location-level inbox and a patient-level inbox.
- **Sender badges:** Recura AI, PatientNow System, Recura Staff, PatientNow Staff. Each message records who sent it: the AI, the system, or a person.
- **Two phone numbers per practice:** the Recura number and the core PatientNow number. A "Send From" menu picks one. A thread defaults to the last number used. Only the Recura number sends MMS. Merging the two numbers is planned for "V3".
- **Claiming:** a typing bubble tells the rest of the front desk that a thread is "claimed".
- **"Awaiting Reply" filter:** threads where the patient sent the last message.
- **A patient reply reopens a closed thread.**
- **No assignment** in the embedded widget yet.
- **Sync:** the AI writes booking confirmations back to PatientNow through a secure webhook. Leads go to PatientNow one at a time, with a "Sync with PatientNow" button.

**What this suggests for the interview** (inference): the team works on exactly the problems in [practice 01](practice/01-unified-inbox.md): two senders (AI and human), two numbers, thread state, and sync with an external system of record. Assignment, number merging, bulk sync, and email or social channels are open work.

### Integrations

Recura connects to 11 booking and practice systems "by API or secure webhooks": Boulevard, Medstation, Meevo, Mindbody, ModMed, PatientNow, PatientNow Pro, Prospyr, Zenoti, Square Appointments, Dentrix Ascend.

**Design point:** booking and contact sync must work through an adapter for each system. Each system has its own API, its own limits, and its own idea of a "slot". The calendar's source of truth is the practice's system, not Recura.

### Tech stack (public evidence)

| Area | Evidence | Confidence |
|---|---|---|
| Language and database | TypeScript, Postgres, "modern web frameworks" (job posts) | High |
| SMS and voice | Twilio: a domain-verification DNS record. The telephony post uses Twilio terms (subaccounts, Messaging Services, ISV, async answering-machine detection). | High |
| Web app hosting | `app.recura.ai` points to Vercel. Marketing site on Webflow. | High (DNS) |
| Mobile | React Native (job post) | Medium |
| Voice AI and LLM vendors | Not public | Unknown: ask |

A closed **Senior Telephony Infrastructure Engineer** post (removed April 2026) shows the infrastructure under this role:
- SIP and WebRTC.
- Routing: ring groups, IVR, voicemail, overflow, time-zone rules that include overnight ranges.
- Missed-call, abandoned-call, and after-hours detection with "idempotent event emission".
- A2P 10DLC brand and campaign lifecycle. ISV-style subaccounts per customer. Messaging Service assignment.
- Moving numbers between messaging services "with rollback safety".
- "Result-based error handling" instead of exceptions.

The role you interview for sits on top of this: it turns "carrier and system events into usable product experiences".

## The market

- **Practice software rivals:** Zenoti, Boulevard, Aesthetic Record, Mangomint, AestheticsPro.
- **AI front-desk rivals:** many startups sell AI receptionists to med spas (for example Decoda Health and Tepali, both YC).
- **Recura's edge:** direct access to the PatientNow calendar and patient record, plus integrations with 10 other systems.

## Hard problems for this team

These are inferences from public facts, not company statements.

1. **Make several products feel like one.** PatientNow combined four companies, then bought Recura. The inbox still has two numbers and four sender types.
2. **Sync with systems of record.** Recura books into 11 external systems. Connect syncs daily. Leads sync one at a time. Fresh, correct data across systems is hard.
3. **Run voice and text 24/7 at scale.** Thousands of practices depend on fast answers. Call latency, carrier rules (10DLC), HIPAA for recordings and transcripts, and consent rules for automated texts all apply.
4. **Win the AI front-desk race.** Speed to ship matters. So does trust: a wrong booking or a double text costs a practice a client.
5. **A small team.** About 7 engineers own telephony, messaging, AI, mobile, and integrations. Simple, reliable designs matter more than clever ones.

## Sources (checked 2026-11-30 and 2026-12-11)

- [Job post: Software Engineer, Recura](https://ats.rippling.com/patientnow/jobs/b46f98b6-d07a-4ed0-adfa-a55ecf3c1874)
- [Help article: Communications Hub + VoIP for PatientNow Essentials (Sep 30, 2026)](https://help.patientnow.com/en/articles/16863696-communications-hub-voip-phone-systems-for-patientnow-essentials)
- [PatientNow Essentials, September 2026 release notes](https://help.patientnow.com/en/articles/16864826-patientnow-essentials-september-2026)
- [PR Newswire: AI-Powered Communications Hub + VoIP (Nov 23, 2026)](https://www.prnewswire.com/news-releases/patientnow-launches-ai-powered-communications-hub--voip-putting-every-patient-conversation-in-one-place-302947252.html)
- [Recura: team page](https://www.recura.ai/company/about)
- [Recura: integrations](https://www.recura.ai/platform/integrations)
- [Recura: FAQs](https://www.recura.ai/platform/faqs)
- [Recura: 3 product updates (Feb 2026)](https://www.recura.ai/news/3-new-recura-product-updates-and-why-theyll-make-you-more-money)
- [Recura: Introducing Connect (Apr 2026)](https://www.recura.ai/news/introducing-connect-by-patientnow-your-patient-data-put-to-work)
- [PatientNow: Recura page](https://www.patientnow.com/recura)
- [Built In NYC: Senior Telephony Infrastructure Engineer (closed)](https://www.builtinnyc.com/job/senior-telephony-infrastructure-engineer/8252847)
- [Recura AI on the App Store](https://apps.apple.com/us/app/id6761374343)
