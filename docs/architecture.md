# Architecture

## Stack

- **Frontend/app:** Next.js (App Router) + TypeScript + Tailwind, deployed on Vercel
- **CMS:** Sanity (favored per handoff doc since automation/content-engine is central)
- **Data:** PostgreSQL/Supabase (project `ybdfaelmwtgvftuztxyy`) via Drizzle ORM — **live and verified** for leads/claims/contact messages, see "Durable persistence" below
- **AI:** model-provider-agnostic gateway (no hard dependency on a single LLM vendor)
- **CRM/AMS of record:** EZLynx (confirmed) — stays system of record; this platform normalizes and pushes leads to it rather than replacing it
- **SMS/Email nurture:** **GoTo Connect (SMS, existing service) + Resend (email)** — working decision, see rationale below
- **Internal notifications:** GoTo SMS to agency staff on new lead/contact/claim — see "GoTo integration" below
- **CRM push:** EZLynx adapter scaffolded (`src/lib/integrations/ezlynx/adapter.ts`), not yet connected — API access is gated, see "EZLynx integration status" below
- **Platform monitoring:** `@vercel/analytics` (page-view/visitor analytics) + `@vercel/speed-insights` (Core Web Vitals) — zero-config, auto-activate on Vercel deploys, no-op locally. Distinct from GA4: this is Vercel's own dashboard, not a replacement for the marketing-funnel tracking in `src/lib/analytics/track.ts`.

## Module diagram

```mermaid
flowchart LR
    subgraph Acquisition
        Traffic["Traffic: Search / Ads / Social"]
        Landing["Insurance-specific landing pages"]
    end

    subgraph AI["AI Modules"]
        LeadWarmer["AI Lead Warmer\n(line-specific flows)"]
        Compliance["Deterministic Compliance Layer\n(guardrails, state disclaimers)"]
        ContentEngine["AI Content Engine\n(seasonal calendar, drafting)"]
        Gateway["Model Gateway\n(provider-agnostic)"]
        AgentBrief["Agent Brief\n(internal, staff-only pre-call brief)"]
    end

    subgraph Data
        ConvState["Conversation State"]
        LeadSchema["Canonical Lead"]
        Events["Event Tracking"]
    end

    subgraph Systems
        CRM["EZLynx (system of record)\nadapter scaffolded, not connected"]
        Nurture["SMS / Email Nurture\nGoTo Connect + Resend"]
        Analytics["Analytics / Attribution Dashboard"]
        CMS["Sanity CMS\n(articles, landing pages, campaigns)"]
    end

    Traffic --> Landing --> LeadWarmer
    LeadWarmer <--> Gateway
    LeadWarmer --> Compliance
    LeadWarmer --> ConvState
    ConvState --> LeadSchema
    LeadSchema --> CRM
    LeadSchema --> AgentBrief
    AgentBrief --> Gateway
    AgentBrief --> Nurture
    CRM --> Nurture
    Nurture --> LeadWarmer
    LeadSchema --> Events
    Landing --> Events
    Events --> Analytics

    ContentEngine --> Gateway
    ContentEngine --> Compliance
    ContentEngine --> CMS
    CMS --> Landing
    CMS -.-> Traffic
```

## Repo structure (this app)

```
EliteInsuranceGroup/
├── docs/                     # planning artifacts (this audit/foundation pass)
├── src/
│   ├── app/                  # Next.js routes
│   ├── lib/
│   │   ├── schemas/          # lead.ts, conversation.ts (zod) — canonical shapes
│   │   ├── compliance/       # guardrails.ts, states.ts, disclaimers.ts
│   │   └── config/
│   │       └── agency.ts     # Elite-specific data — the one file to swap to retarget the platform
├── package.json, tsconfig.json, tailwind.config.ts
```

Elite-specific branding/business rules live only in `src/lib/config/agency.ts`; everything else should read from it rather than hardcoding agency details, per the doc's productization thesis (this is the first agency-specific deployment of a reusable platform).

## SMS/email nurture provider decision

**Superseded 2026-08-21: Elite already runs GoTo for phone service.** The original Twilio decision (below, kept for history) was made under the assumption that no SMS platform existed — that assumption was wrong. GoTo Connect has a real Messaging V2 API (`messaging.v1.send` OAuth scope, `POST https://api.goto.com/messaging/v1/messages`), so SMS goes through the phone system Elite already pays for instead of standing up a second account.

**Decision: GoTo Connect for SMS, Resend for email.** Resend is unchanged from the original decision — GoTo's Messaging V2 "Email channel" is a shared-inbox/reply feature for customer conversations, not a transactional/bulk sender, so it isn't a Resend replacement.

What's actually built this pass (`src/lib/integrations/goto/client.ts`): Personal Access Token exchange (`grant_type=personal_access_token`) + `sendSms()`. There's no nurture/resume engine yet (that's the AI Lead Warmer, still Phase 2), so the immediate use is **internal SMS notifications to agency staff** on new leads/contact messages/claims (`src/lib/notifications/leadNotify.ts`, wired into all 3 form API routes) — directly serves "reduce agent time / faster response" without needing the full nurture engine to exist first.

**2026-08-21: switched from OAuth Authorization Code to Personal Access Token.** The original refresh-token flow required a one-time browser login through a local callback route and carried the risk of GoTo rotating the refresh token out from under an env var with no persistence layer to catch it. A PAT (generated once at myaccount.goto.com > Developer Tools, on an OAuth client with "Personal Access Token" enabled at developer.logmeininc.com/clients) is long-lived and doesn't rotate — verified against GoTo's own docs, not guessed — so the `oauth/start`/`oauth/callback` helper routes were removed as dead code. Full setup steps in `.env.example`.

<details>
<summary>Original Twilio decision (2026-08-21, superseded same day)</summary>

Both Twilio and Resend were considered programmable, code-first APIs rather than templated marketing-blast tools — the right fit given `ConversationState` (`src/lib/schemas/conversation.ts`) needs to be resumed via an inbound SMS reply or an email click, not just receive a one-way campaign send. Twilio specifically was picked over all-in-one local-service platforms (Podium, Birdeye — built around their own inbox UI, a poor fit for a custom stateful resume flow) and marketing-automation suites (HubSpot, ActiveCampaign — cost/lock-in for capability this build already owns). Moot now that GoTo covers SMS; Resend's reasoning (better React/Next.js DX than SendGrid via `react-email`) still stands for email.

</details>

**2026-08-22: Resend confirmation emails built and live-verified.** `src/lib/integrations/resend/client.ts` (fallback-safe, same contract as every other integration here) + `src/lib/notifications/emailNotify.ts` send a customer-facing confirmation email on quote/contact/claim submission (`RequestConfirmationEmail`, `src/components/emails/`, built with `@react-email/components` per the DX reasoning above). This is distinct from `leadNotify.ts`'s internal staff SMS — email goes to the customer, SMS goes to the agency. Copy is non-binding by design (see the disclaimer line in the template), matching `guardrails.neverImplyCoverageBound`, and directly fulfills the line already in `disclaimers.noBindingViaForm`: "...with an email confirmation of the request."

Verified live: a standalone send returned a real Resend message ID, and a real `/contact` form submission in the browser produced a `201` with no send errors logged. **Domain not verified yet** — sends currently go through Resend's shared `onboarding@resend.dev` sandbox sender, which Resend restricts to delivering only to the email address on the Resend account itself. Real customers won't receive these until `RESEND_FROM_EMAIL` is set to an address on a domain verified in Resend (SPF/DKIM, resend.com/domains) — see `.env.example`.

Still required before Phase 2 nurture ships: the full conversational resume engine (this pass is a one-way confirmation, not two-way nurture) and wiring `contact.smsConsent`/consent tracking (already in `src/lib/schemas/lead.ts`) through to GoTo's opt-out handling.

## Durable persistence

Leads, claims, and contact messages persist to Postgres (Supabase project `ybdfaelmwtgvftuztxyy`) via Drizzle ORM — **live and verified this pass**, not just built. Replaces the earlier in-memory-only stores flagged throughout `src/lib/leads/store.ts` etc. as non-durable.

**Connection setup, verified against current Supabase behavior (not assumed):**
- `DATABASE_URL` — the transaction pooler (Supavisor, port 6543), used by the app at runtime. Required for serverless: Postgres has a low connection limit and Vercel functions open a new connection per invocation.
- `DIRECT_URL` — used only by `drizzle-kit` for migrations. **Not** Supabase's literal "direct connection" (`db.[ref].supabase.co:5432`) — that hostname is IPv6-only now and fails DNS resolution (`ENOTFOUND`) from IPv4-only networks, which is exactly what happened when this was first wired up. Uses the **session pooler** instead (same pooler host as `DATABASE_URL`, port 5432 instead of 6543) — IPv4-compatible and supports the session-level behavior migrations need, per Supabase's own documented fix for this.
- `prepare: false` is required on the `postgres.js` driver — transaction-mode pooling doesn't support prepared statements, which the driver uses by default.

**Schema shape:** JSONB + a few indexed columns (`src/lib/db/schema.ts`), not a fully normalized schema. `data jsonb` holds the full zod-validated object (`Lead`/`StoredClaim`/`StoredContactMessage`) so the DB doesn't need a migration every time those types evolve; a handful of real columns (`line`, `lead_score_tier` on leads; `policy_number` on claims) exist only for the filtering/sorting queries that actually matter.

**Fallback-safe**: if `DATABASE_URL` isn't set, `src/lib/db/client.ts` returns `null` and the 3 store modules fall back to their original in-memory arrays — same no-op-safe contract as every other integration in this project (GA4, GoTo, EZLynx). Confirmed with a build run with the env var unset.

**Migrations**: `npm run db:generate` (writes SQL to `migrations/`, committed to the repo) then `npm run db:migrate` (applies against `DIRECT_URL`).

## EZLynx integration status

Per the CRM/AMS pattern in the handoff doc: `website → AI service → normalized lead → CRM/AMS → assignment/tasks/SMS/email/pipeline`. The AI lead warmer (and today, the quote forms) produce a canonical `Lead` (see `src/lib/schemas/lead.ts`), and `src/lib/leads/mappers.ts`/`src/app/api/quote/route.ts` call an EZLynx adapter to push it.

**Scaffolded, not connected.** `src/lib/integrations/ezlynx/adapter.ts` exists and is wired into the quote flow, but EZLynx's API is partner/enterprise-gated (OAuth2, not self-serve — confirmed via EZLynx's own published API solutions page) and Elite currently only has a portal login, not API credentials. Building real request logic against guessed endpoints would fabricate something that looks connected but isn't, so the adapter honestly reports `{status: "not-connected"}` until real credentials exist. What to request from EZLynx/Applied Systems is in `docs/open-questions.md`.

## Blog / Sanity CMS

`/blog` and `/blog/[slug]` (`src/app/blog/`) read from Sanity via `src/lib/sanity/` — **live and verified this pass**, not just built. `src/lib/sanity/client.ts` is fallback-safe like every other integration here: if `NEXT_PUBLIC_SANITY_PROJECT_ID`/`NEXT_PUBLIC_SANITY_DATASET` aren't set, the blog renders with zero posts instead of failing the build.

**Content model:** a `post` document (no Sanity Studio deployed yet — documents are written directly via the API, see below) with `title`, `slug`, `excerpt`, `author`, `publishedAt`, `insuranceLines` (tags against the existing `InsuranceLine` type), `body` (Portable Text blocks, rendered via `@portabletext/react`), and `status: "draft" | "published"`. `src/lib/sanity/queries.ts` only ever fetches `status == "published"` for the public site — draft posts exist in the dataset but 404 if visited directly.

**Approval workflow:** per `guardrails.requireHumanReviewForHigherRiskRecommendations` (`src/lib/compliance/guardrails.ts`), net-new AI-drafted posts seed as `status: "draft"` rather than going live automatically — they're visible in the Sanity dataset for `agency.complianceApprover` (Chaz Goodin) to review, and flipping `status` to `"published"` (currently done by editing the document directly, since no Studio UI exists yet) is what puts them on the site. Migrated posts that were already live and previously published on the old Squarespace site seed as `status: "published"` directly, since that's a platform migration, not new claims requiring fresh sign-off.

**Content so far** (`scripts/seed-sanity-posts.mjs`, re-runnable — uses `createOrReplace` so it's safe to run again after editing): the 6 existing blog posts migrated verbatim from `eliteinsuranceknoxville.com/elite-insurance-blog` (published), plus 6 new posts covering high-ROI/priority lines — general liability, commercial auto, boat (East TN lake-focused), group life, workers' comp (Tennessee-specific, coverage threshold verified against `tn.gov`/`lwdsupport.tn.gov`, not guessed), and builders risk (draft, pending review).

**Editing UI:** Sanity Studio is embedded at `/studio` (`sanity.config.ts` + `src/app/studio/[[...tool]]/page.tsx`, schema in `src/sanity/schemaTypes/`) — this is where Chaz reviews the draft posts and flips `status` to `"published"` to put them live, rather than editing raw documents via script. `/studio` needed its own layout tree without the site's Header/Footer, which is why the marketing site now lives under the `(site)` route group (`src/app/(site)/`, its own `layout.tsx` with Header/Footer) — the true root `src/app/layout.tsx` only holds html/body/fonts/GA/Vercel Analytics now, shared by both `(site)` and `/studio`. URLs are unaffected; route groups don't appear in the path.

**One remaining manual step (owner, not something I can do remotely):** Sanity gates Studio access behind CORS origin allowlisting per project. On first visiting `/studio`, Sanity shows an "Add CORS origin" prompt/link (to `sanity.io/manage`) — click it while logged into the Sanity account that owns the project, confirm "Allow credentials" is checked, and save. Needed once for `http://localhost:3000` (local dev) and again for the production domain once `/studio` is deployed live.

Not yet built: the restaurant-insurance worked example from `/new-page-2` stays unpublished — per the agency owner, it's a structural reference for future posts rather than being published itself.

## Icons

Custom SVG icon library in `src/components/icons/` — drawn for this site, not a stock set, so there's no icon dependency. 62 icons in three modules: `ui.tsx` (navigation, status, contact/communication), `coverage.tsx` (one drawing per `InsuranceLine`, with the collector-car roadster deliberately a different silhouette from the everyday car), and `features.tsx` (collector-car perks like agreed value/roadside/spare parts/trip interruption/pets, plus trust and process icons). A fourth, `brand.tsx`, holds a single icon: `BrandMarkIcon`, a twin-peak mark used in the Header/Footer — drawn fresh rather than importing one of the old site's raster logo files (see "Media" below), so it recolors with `currentColor` on any background instead of needing separate light/dark exports.

**Conventions** (enforced by the shared `Icon` base in `Icon.tsx`): 24×24 grid, 1.5 stroke, round caps/joins, color from `currentColor` (`text-*`), 24px unless a `size-*` class overrides it. Icons are decorative (`aria-hidden`) unless given a `title`. Each icon is a named export (`<PhoneIcon />`), so client components only bundle what they import. `InsuranceLineIcon.tsx` maps every `InsuranceLine` to an icon as a full `Record` — adding a line fails the type check until it gets one — and `<InsuranceLineIcon line={…} />` covers data-driven markup.

**Duotone:** shapes wrapped in `<Duotone>` (a truck's cargo box, a shield, the camper's two-tone paint) fill with `--icon-duotone`, which the `duotone-{color}` utility in `globals.css` sets (`duotone-accent-200`, `duotone-brand-700`, …). It's inherited, so it can go on a card instead of each icon. Unset, icons stay outline-only.

**Reference page:** `/design/icons` shows every icon (outline + duotone, on white and navy) and the insurance-line mapping. It 404s when `VERCEL_ENV === "production"` (verified: prerenders with status 404 + `noindex`), so it's visible locally and on Vercel preview deployments for review, never on the live site.

Not included on purpose: Facebook/Instagram/LinkedIn marks. Those are trademarks with brand guidelines that require their official artwork — same caution as the carrier logos (`docs/open-questions.md`) — so use each platform's brand-kit asset rather than a redrawn one.

## Media

Real photos/logos, curated **2026-09-24** from the old site's asset dump at `public/photos/Elite Media/` — kept locally, gitignored, never committed, since it's 90+ files: multiple headshot attempts per person, two employees no longer with the agency, several off-brand/exploratory logo concepts, and print-resolution originals (several MB each).

Only the chosen files are copied into `public/images/` (downscaled with `sharp` — portraits capped at 640px tall, the hero shot at 1600px wide) and referenced from `src/lib/config/media.ts`, which is the only file anything else should import these paths from. Covers: headshots for all 8 current `team` members (matched 1:1 by a `"<Name> Professional Headshot"` naming convention that happened to exist for exactly that roster), logos for 4 of the 5 confirmed `carriers` (no file for Builders Mutual), and one hero photo.

Carrier logos are real trademarked marks, not the agency's own asset — same "confirm usage rights before treating as final" caveat as the pre-existing carrier-proof-point item (`docs/open-questions.md`).

## Staff access model

A full review of the live-chat/staff-dashboard code (`tasks/todo.md`, 2026-09-24) found that every staff-auth checkpoint checked only "is there a valid Supabase session," never "is this an active, current associate." Public sign-up was disabled by the owner on 2026-09-24 (`disable_signup: true`, verified against `/auth/v1/settings`), which closes the outside registration path, but a deactivated associate — or any session obtained another way — would still have had full staff access. Phase 0 of that review closed the code-level gap, **2026-09-24**:

- `verifyStaffRequest()` (`src/lib/staff/verifyRequest.ts`) now looks up the caller's `associates` row after validating the session, and returns 403 `not-an-associate` unless it exists and `active` is `true`. It returns `{ userId, associate }` so the 5 staff routes it gates (`claim`, `release`, `complete`, `complete-setup`, `message`) don't re-fetch the associate separately.
- `/staff/dashboard` (`src/app/staff/dashboard/page.tsx`) checks the same condition before running any live-queue/follow-up queries, rendering a plain "no staff access" message with zero data fetched otherwise.
- `src/proxy.ts` stays session-only on purpose — it only decides whether to redirect to `/staff/login`; the page and the API routes are what actually enforce associate membership, so there's one source of truth for "is this person staff" rather than three.
- The Realtime read policy on `conversations` (originally `authenticated_can_read_conversations`, `USING (true)` — any logged-in user, from `migrations/0004_...sql`) is replaced by `active_associate_can_read_conversations`, gated on a new `SECURITY DEFINER` SQL function `public.is_active_associate()` (`migrations/0005_active_associate_realtime_policy.sql`). The function's `search_path` is pinned (`SET search_path = public, pg_temp`) since an unpinned search_path on a `SECURITY DEFINER` function is a known privilege-escalation vector; `GRANT EXECUTE` to `authenticated` is required since Postgres doesn't grant execute on new functions by default.

Not yet done (tracked in `tasks/todo.md` Phase 1+): the `answer` route now stores and checks `currentStepId` server-side rather than trusting the client's submitted step, `claimConversation()` requires `status = "in-progress"`, and the finalize-on-complete path is wrapped in try/catch so a schema mismatch returns a handled error instead of an uncaught 500 — all landed alongside the access-model work above since they were part of the same Phase 0 pass. The page-load staff SMS on `/api/scripted-chat/start` was removed with nothing replacing it yet; Phase 3 re-adds a smarter "ping on the first answer" version.

- **Roles (2026-12-08): a flag only, nothing enforced.** `associates.role` is `"associate"` (default) or `"admin"` (migration `0009`); `Associate.role` is available wherever `verifyStaffRequest()` returns the associate. Chaz is the first admin (`scripts/seed-associates.mjs` roster is the source of truth for roles). **Every active associate still has identical access** — an admin gets nothing extra, and an *inactive* admin is still rejected (tested). Candidate admin capabilities not yet built: manage associates from a dashboard page instead of the seed script, reassign any lead / force-release any claimed chat, and an admin-only weekly-report page. Deciding what "admin" unlocks is an open product decision.

## Agent Brief (internal LLM use)

An internal, staff-only pre-call brief generated server-side the moment any Lead is created (chat or static form) — never shown to the customer. Replaces the old one-line staff SMS with a real summary: what the customer wants, how urgent it is, what's missing, what to ask on the call, and what to cross-sell.

| Decision | Choice | Why |
|---|---|---|
| Where it runs | Server-side, after the Lead is stored, via Next's `after()` | Brief generation must never delay or fail the customer's response |
| Who sees it | Agency staff only — SMS, the staff dashboard, and an optional internal email | Guardrails still apply as defense in depth even though it's internal-only |
| Model | `claude-sonnet-5` by default (`src/lib/ai/gateway.ts`), overridable via `AI_MODEL` | Chosen directly over `claude-opus-5-5` for cost/speed — briefs are short and run on every lead |
| Output shape | Structured output validated against `agentBriefContentSchema` (`src/lib/schemas/agentBrief.ts`) | The dashboard and SMS need fields, not prose |
| Failure mode | `buildFallbackBrief()` (deterministic, no model call) always runs first; the model's output replaces it only if it passes validation and guardrails | A brief must always exist, even with no API key or a rejected model response |
| PII sent to the model | First name, line, structured answers minus phone/email/lastName/dateOfBirth/licenseNumber/businessPhone/businessAddress/company_website/gclid, plus 7+-digit runs and email-shaped tokens redacted from every remaining string | Least-privilege data access — the agent already has full contact info from the Lead itself |
| Live-chat transcript | Included only once a conversation is claimed (`conversation.claimedAt` set); messages at/after that point, both customer and associate, same redaction applied to both | The pre-claim portion is already captured structurally in the answers; nothing from the live takeover should bypass redaction just because an associate typed it |
| Mutating the Lead | No — the brief is a separate `agent_briefs` row linked by `lead_id` | Keeps `Lead` the stable contract EZLynx will eventually consume |

**Data flow**: `finalizeConversation` / `api/quote` → `addLead` → respond to the customer → `after()` schedules `generateAgentBrief(lead, conversation)` → `redactForModel` builds the model-facing input → `generateStructured` (the Model Gateway) → `validateBriefContent` forces `primaryLine` back to the Lead's real line and sweeps every string for banned phrases, a fabricated premium/rate estimate, or a leaked 7+-digit PII run → `saveAgentBrief` → `notifyAgentBrief` sends the 4-line staff SMS (and the internal email, behind `AGENT_BRIEF_EMAIL`).

**Claim-time instant snapshot**: claiming a live conversation (`api/staff/claim`) also returns a transient, never-persisted `buildFallbackBrief` built from whatever's been answered so far — shown briefly in the dashboard while the page refreshes into the live-chat view, not a model call.

**Real cost** (one `scripts/eval-agent-brief.mjs` run against the 6 family fixtures, 2026-10-01, model `claude-sonnet-5`): 1,864 input / 3,998 output tokens total across 6 briefs (281-331 in / 606-758 out per brief), prompt caching active from the second call on. At Sonnet 5's published per-token rate, that's roughly $0.01-0.02 per brief — all 6 fixtures returned `origin: "model"`, no guardrail rejections, and the one fixture with a phone number embedded in free text (`intent`) produced a brief with zero raw digits in the output.

## Lead scoring (v2)

`src/lib/leads/scoring.ts` — deterministic rules, **not** a learned model (that's the future AI Lead Warmer). Every point value lives in the exported `SCORE_WEIGHTS` table; `estimateLeadScore(lead, now)` sums the signals that fire on top of a base of 35 and clamps to 0-100, and `scoreSignals()` returns *which* signals fired (used by the tests to assert why a score is what it is). `scoreToTier` (`src/lib/schemas/lead.ts`) maps the score to a tier: ≥80 immediate, ≥60 same-day, ≥30 nurture.

| Signal | Points |
|---|---|
| Phone provided | +15 |
| SMS consent | +10 |
| Priority line (`priorityLines`, `src/lib/config/agency.ts`) | +15 |
| No active policy | +15 |
| Renewal in 0-45 days / 46-90 days (exclusive; past dates score nothing) | +20 / +10 |
| Commercial size (business leads: ≥10 employees, payroll ≥ $250K band, revenue ≥ $1M band, ≥3 vehicles) | +5 each, capped at +15 |
| Paid source (`gclid`, or `utmMedium` of cpc/ppc/paid/paid-search/paid-social/display) | +5 |
| Live chat (`channel === "chat-live"`) | +10 |

**Scores are computed once, at Lead creation, and stored** — changing a weight does not rescore existing leads. **Changed in v2 (2026-10-05):** a plain general-liability lead with phone + consent now scores 75 (same-day) instead of v1's 85 (immediate) — "immediate" now needs an extra signal such as a renewal inside 45 days. The `marketing` tier is unreachable (base 35 ≥ 30), as it was under v1.

## SEO plumbing

- **`src/app/sitemap.ts`** — static pages, the 12 landing pages, `/quote/{family}` for each family, and every published blog post (with `lastModified` from `publishedAt`, via `getPublishedPostIndex()`); regenerated hourly. **Deliberately excludes** `/quote/{family}/chat` (interactive tool pages with no standalone content — thin pages that would compete with the real landing/form pages), `/staff`, `/studio`, `/api`, and the noindex `/design` pages.
- **`src/app/robots.ts`** — allow `/`, disallow `/studio`, `/staff`, `/api`, and point at the sitemap.
- **Homepage JSON-LD** (`src/lib/seo/agencyJsonLd.ts`) — schema.org `InsuranceAgency` built *only* from `agency` config. Deliberately no ratings, review counts, price range, or opening hours. `sameAs` is every URL in `agency.social`, so whatever's in that config object is what search engines are told is the agency's presence.
- **Blog post CTA** — optional `ctaLandingPage` field on the Sanity `post` type; `resolveBlogCta()` (`src/lib/seo/blogCta.ts`) validates it against `landingPages` and falls back to `/quote` for a missing or stale slug.
- **Deploy gotcha:** the sitemap, robots, and JSON-LD all build their absolute URLs from `siteUrl()` (`NEXT_PUBLIC_SITE_URL`, else `https://{agency.primaryDomain}`). Set `NEXT_PUBLIC_SITE_URL` to the final production domain at DNS cutover, or they will advertise the Vercel preview URL.
- **Domain + parallel run (2026-12-08):** primary domain is now `eliteinsurancegroupusa.com` (registered via Vercel). **The old Squarespace site stays live on `eliteinsuranceknoxville.com` / `eliteinsurancegroup.org` in parallel**, so this app is **noindexed**: every response carries `X-Robots-Tag: noindex, nofollow` and the sitemap is empty, unless `ALLOW_SEARCH_INDEXING=true` (`src/lib/config/indexing.ts`; default off; baked in at build, so flipping it needs a redeploy). Reason: this app duplicates Squarespace's blog posts and overlaps its pages, and two indexable copies compete, with the brand-new domain losing. Traffic comes from paid search (SEM), which doesn't need indexing. noindex is a header, not a robots.txt Disallow, because Google must be able to crawl a page to see its noindex and a robots.txt block can interfere with Google Ads' landing-page checks. Applies to the `*.vercel.app` URL too.
  - **Eventual cutover** (when Squarespace is retired): set `ALLOW_SEARCH_INDEXING=true` and redeploy -> verify the new domain in Search Console and submit its sitemap -> point `eliteinsuranceknoxville.com` and `eliteinsurancegroup.org` at the Vercel project (the one-hop host-scoped redirects in `src/lib/config/redirects.ts` then take effect; they are inert until then) -> Search Console Change of Address -> update Google Business Profile, GA4, ads, and directory listings -> Supabase Auth Site URL/redirect URLs and Sanity CORS. Email stays on `@eliteinsgroup.org`.
