"""Generate a discussion report, without changing application code or data."""
from pathlib import Path
from html import escape
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
import json

OUT = Path(__file__).resolve().parent
TITLE = "UpSprint: Real Estate Team & Brokerage Pivot"
SUBTITLE = "Customer discovery, current-product fit, and the smallest credible pilot"
DATE = "October 7, 2026"

def p(text): return {"type": "p", "text": text}
def h(text): return {"type": "h", "text": text}
def bullets(*items): return {"type": "bullets", "items": list(items)}
def table(headers, rows): return {"type": "table", "headers": headers, "rows": rows}
def note(text): return {"type": "note", "text": text}
def page(title, *blocks): return {"title": title, "blocks": list(blocks)}

PAGES = [
page("Executive brief",
    note("Decision requested: approve a bounded validation pilot, not a broad brokerage-product rebuild."),
    p("UpSprint is exploring a pivot toward real estate team and brokerage leaders who want capable agents to consistently execute important work without consuming leadership capacity through repeated chasing. The broader audience also includes loan officers and related real estate professionals."),
    p("The buyer and the daily user have different needs. Leadership wants sustained follow-through and enough visibility to know whether the practice is working. Members need a useful, understandable way to choose work, focus, and return. Neither audience benefits if UpSprint becomes another initiative leadership must continually push."),
    h("Core recommendation"),
    p("Test the hypothesis with existing Commitments, personal Sprints, scheduled shared rooms, invitations, and team accounts. First verify the chosen end-to-end path and reporting boundaries. Use manual pilot administration and measurement before adding features. Engineer only gaps demonstrated to obstruct a credible pilot."),
    h("What is promising"),
    bullets("Agents already organize shared working sessions on Zoom or Google Meet. That is evidence of an existing behavior to understand, not proof that UpSprint will replace it.",
            "The current build contains much of the execution loop and a usable account hierarchy. A new enterprise platform is not necessary to begin learning.",
            "The proposed ownership model is clear: leaders set Objectives and priorities; members choose supporting Commitments."),
    h("What remains unproven"),
    bullets("Whether the product creates meaningful repeat participation without continual manager reminders.",
            "Whether shared presence, protected time, commitment-making, visible completion, or another mechanism provides the value.",
            "Whether buyers will pay enough for that result and whether management effort actually decreases."),
    p("A 30-day pilot can test early value. It cannot establish durability beyond the roughly six-week failure pattern reported in discovery. Agree on follow-up beyond week six if that is part of the buyer's success criterion."),
    p("This report contains recommendations and hypotheses, not implementation authorization or a promise of increased production.")
),
page("Evidence, scope, and confidence",
    p("This is a discussion document based on the founder's reported customer discovery, the supplied B2B direction brief, and a read-only review of the current workspace code. It is not market research, an independently verified interview study, a production-data analysis, or an authenticated end-to-end acceptance test."),
    table(["Evidence class", "What we know", "What we cannot conclude"], [
        ["Reported customer experience", "Leaders describe initiatives fading, often within six weeks, and repeated chasing of attendance.", "Prevalence, causal mechanisms, or UpSprint's measured retention."],
        ["Reported member feedback", "One member could not tell whether the product was a timer, coworking, or accountability tool.", "That all members are confused or that this explains all churn."],
        ["Existing customer behavior", "Some execution-oriented agents organize shared work on Zoom or Google Meet.", "Their exact routine, willingness to switch, or willingness to pay."],
        ["Code-confirmed capability", "Commitments, timers, rooms, scheduling, invitations, and role-based aggregates exist.", "A clean production journey, reliable media connection, or long-term adoption."],
        ["Working hypothesis", "A low-friction execution practice may reduce management chasing.", "A validated product claim or guaranteed result."]
    ]),
    h("Discovery reported directly by the founder"),
    bullets("The ICP has changed to team leaders and brokerage leadership across the real estate industry.",
            "Leaders set priorities; members choose the concrete actions that support them.",
            "The daily workflow should support prospecting, lead follow-up, and active-deal work.",
            "Leaders describe excitement at launch, then gradual and accelerating participation decline. Chasing is a problem for both leadership and agents.",
            "Leaders want productivity visibility; agents already show some self-directed demand for shared work."),
    h("Material unknowns"),
    p("Interview count, organization sizes, current reminder burden, price sensitivity, participant willingness, reasons for stopping, and the exact grassroots session routine are not established. The uploaded brief treats middle-producing agents, leadership office hours, and pilot thresholds as hypotheses. This report preserves that distinction."),
    note("No application code, account, billing configuration, invitation, production record, or deployment was changed to prepare this report.")
),
page("Pivot thesis and strategic boundaries",
    h("The customer problem"),
    p("Capable agents may know what revenue-producing work matters but fail to protect time for it. Client demands, transactions, email, administrative work, and interruptions displace intended actions. Leaders then spend capacity checking, organizing, reminding, and chasing."),
    p("The desired change is not the removal of leadership. It is a shift from repeatedly driving attendance to setting direction, being present, encouraging people, and coaching where support is useful."),
    h("Working B2B hypothesis"),
    note("A real estate organization will pay for a practice that helps agents consistently execute important Commitments while materially reducing the management attention required to maintain that behavior."),
    p("This is a hypothesis, not final marketing language. Focus and execution remain the product's purpose. Coworking and reporting are supporting mechanisms whose contribution needs testing."),
    table(["Possible direction", "Why it is attractive", "Primary risk"], [
        ["A better timer", "Simple personal utility.", "Weak differentiation and an incomplete answer to the buyer's problem."],
        ["A prospecting-room product", "Builds on behavior agents already organize.", "May reproduce attendance decline and organizer dependence."],
        ["A management dashboard", "Makes activity easier to see.", "Can increase monitoring without increasing useful execution."],
        ["A shared execution practice", "Combines member utility, repeat work, and appropriate leadership visibility.", "Requires evidence of durable adoption and reduced management effort."]
    ]),
    h("Recommended boundary"),
    p("Explore the shared execution practice without expanding into a full brokerage-management platform. Do not attempt to replace the CRM, transaction system, sales training, or coaching. A Sprint is not proof that a transaction happened."),
    h("Buyer and participant selection"),
    p("The buyer could be a broker-owner, managing broker, team leader, or sales manager. Recruit one clearly defined pilot cohort. Willing participants who already value execution can establish initial utility; that selection must be disclosed and should not be generalized to all agents. Middle-producing agents are a segment hypothesis, not a confirmed ideal user.")
),
page("Product language and member value",
    note("Objectives are goals. Commitments are concrete actions taken to achieve those goals."),
    p("The product should be explained through the work a member wants to accomplish, not through a list of tools. A member should not have to decide whether UpSprint is a timer, a room, or an accountability product before doing something useful."),
    table(["Term", "Member meaning", "Role in the experience"], [
        ["Objective", "What we want to achieve.", "Direction and intended outcome."],
        ["Commitment", "What I will do to help achieve it.", "A concrete member-chosen action."],
        ["Sprint", "Focused time to work on my Commitment.", "Protected execution time."],
        ["Room", "A place to work alongside others.", "Optional real-time presence."],
        ["Progress", "What I worked on and moved forward.", "A truthful record and a next step."]
    ]),
    h("Illustrative examples, not prescribed targets"),
    table(["Objective", "Possible supporting Commitment"], [
        ["Book more qualified buyer consultations.", "Follow up with five buyers awaiting a response."],
        ["Build referral relationships.", "Contact three potential referral partners."],
        ["Keep active loans moving toward closing.", "Request the missing documents for two applications."],
        ["Move an active transaction to its next milestone.", "Confirm the inspection next steps with the client."]
    ]),
    h("Working explanation"),
    p("UpSprint helps real estate teams focus on the right work and follow through each day. Leaders set priorities. Members choose concrete Commitments, work on them in Sprints, and record progress. They can work privately or alongside others."),
    p("This wording is a discussion draft. It is not approved replacement copy for protected marketing or member screens."),
    h("Functional minimalism"),
    bullets("Make the next useful action obvious.",
            "Use the same start-and-finish sequence across different work types.",
            "Keep optional planning, detailed statistics, and room settings secondary.",
            "Make returning easier than starting for the first time.",
            "Do not equate finishing a Sprint with finishing its Commitment."),
    p("The intended flow is Objective → Commitment → Sprint → Progress → next Commitment. Not every Sprint needs a Room, and not every member needs to perform every work type each day.")
),
page("Existing capability map",
    table(["Capability", "Current implementation", "Fit and limitation"], [
        ["Shared direction", "Business setup stores an objective, daily Commitments, and desired results; the dashboard displays them.", "Useful context, but not a fully connected organization Objective/action system."],
        ["Member actions", "Create, prioritize, group, recur, and complete Commitments.", "Supports self-directed work; ordinary records are user-owned, not reliably pilot-attributed."],
        ["Personal focus", "Sprint timer, pause/resume, active-focus tracking, durable completion and retry.", "Supports protected work; durations and outcomes remain app/client records, not independently verified productivity."],
        ["Shared presence", "Live rooms, intentions, participants, camera/audio, invitations.", "Supports working together; room entry is not the same as personal timer completion."],
        ["Repeat sessions", "Scheduled rooms support once/daily/weekly recurrence, time zones, durations, and invitees.", "Can support a manual office-hours experiment; production behavior needs verification."],
        ["Account access", "Paid seats, team invitations, acceptance, and membership.", "Suitable pilot foundation; account membership and reporting-group membership are distinct."],
        ["Leadership views", "Owner roster, member activity summaries, role-scoped business aggregates.", "Partial visibility, not a complete longitudinal pilot report."],
        ["Member progress", "Completed actions, completed Sprints, personal results, private check-ins.", "Provides feedback; private reflections must not become management reporting."]
    ]),
    h("What already solves part of the problem"),
    p("Members can state an intended action, dedicate time, work with others, and record completion. Leaders can establish account direction, invite participants, and see some activity. This is enough to investigate value without creating a parallel application."),
    h("Where the product is not yet joined up"),
    p("The member's daily workspace does not clearly surface the business setup's shared direction. Saved Sprint records do not consistently provide a pilot-specific link between Objective, chosen Commitment, session, and outcome. Leadership reporting is split across account and team surfaces."),
    p("The OneDay experience is a useful reference for a shorter first-use path, but it is a separate cohort implementation. Its monthly codes, mentor access, and first-login setup must not be mistaken for a ready-made generic brokerage journey."),
    note("Existing capability is not the same as validated customer value. The chosen member and leadership paths still require runtime acceptance checks.")
),
page("Account model, permissions, and trust",
    p("The existing business model can support a bounded pilot. Avoid replacing it before evidence shows a structural limitation."),
    table(["Customer role", "Existing fit", "Pilot consideration"], [
        ["Broker or buyer", "Business account owner; organization leader where appropriate.", "Controls account and commercial setup."],
        ["Manager", "Team lead or group facilitator.", "Assign responsibility to a defined scope, not every participant."],
        ["Agent or loan officer", "Member.", "Owns personal Commitments and focus work."],
        ["Working cohort", "Reporting group within the account hierarchy.", "Keep the first pilot structure simple."],
        ["Organization", "Existing organization-level business account.", "Only use broader hierarchy when needed."]
    ]),
    h("Important distinctions"),
    bullets("An invitation joins the account. It does not necessarily assign the person to every reporting group.",
            "The owner roster and role-based business dashboards use different access paths. Consistent scope must be checked across both.",
            "Sharing switches are account configuration, not proof that an individual understands or consents to every use of their data.",
            "Current business aggregates are based on member accounts and can include activity outside the pilot.",
            "The private post-Sprint reflection endpoint is member-scoped. It is not a leadership reporting feed."),
    h("Minimum trust agreement"),
    p("Before participation, explain what leadership can see, what remains private, what counts as pilot work, and how individual versus aggregate results will be used. Start with the minimum evidence needed to evaluate the pilot. Do not expose recordings, transcripts, private reflections, or unrelated personal work to create a richer report."),
    h("Objective ownership"),
    p("Leadership provides the desired outcome and priorities. Members choose supporting actions. If individual action titles or outcomes become visible, define the appropriate audience and access rules explicitly. A manager's interest in productivity does not authorize unrestricted access."),
    h("Commercial compatibility"),
    p("Existing team seats and verified billing are the starting point. No new pilot price, discount, billing entitlement, or organization package has been approved. Seat planning must include the actual leaders and members who will participate."),
    note("Fulton Grace remains an unimplemented environment. Its stated rule that Leadership sees assigned agents is useful context, not evidence that a generic brokerage deployment already exists.")
),
page("Journey map: first useful session",
    p("This map describes the ordinary team path, not OneDay's special access-code flow. The desired experience is listed separately from current behavior."),
    table(["Moment", "Current build", "Friction to test / smallest candidate"], [
        ["Understand the product", "Marketing and home surfaces introduce several capabilities.", "Can members explain the purpose? Use one work-centered introduction, not a feature tour."],
        ["Leader establishes direction", "Business setup combines direction, structure, and sharing.", "Is the initial setup too much? Separate pilot facilitation from recurring daily work manually."],
        ["Member accepts invitation", "A valid team invitation can create/sign in the account and attach membership, then route to the workspace.", "Test invitation, billing access, and correct group assignment."],
        ["Choose what matters", "Today has a What's next panel and open Commitments.", "Shared account direction is not clearly surfaced. Supply a concise Objective manually for the pilot."],
        ["Choose a Commitment", "Create/select actions; multiple entry paths exist.", "Does the member select a concrete action without repeating setup?" ],
        ["Start focus", "A guide offers durations and private/create/join choices; other paths differ.", "Standardize one tested launch path. Keep mode choices understandable."],
        ["Work alongside others", "Room presence and intentions exist.", "Does joining actually begin the intended personal focus session? Do not assume it does."],
        ["Finish", "Sprint completion and Commitment completion are separate; recovery/check-in content follows.", "Can the member distinguish work time saved from action finished? Is the follow-up excessive?" ],
        ["See progress", "Personal progress and leadership activity counts exist.", "Does the outcome feel useful and is sharing clear?"]
    ]),
    h("Acceptance checks before inviting a pilot"),
    bullets("A newly invited member reaches the intended workspace and has correct access.",
            "An existing Commitment carries into the selected session without an unintended duplicate.",
            "A personal Sprint starts, pauses, and saves once; save failure is retryable.",
            "A room join does not get miscounted as a completed Sprint.",
            "Finishing the Sprint leaves an unfinished Commitment open.",
            "Leadership sees only the agreed scope and no private reflection."),
    p("The existing OneDay default Lounge is freeform. Its join handler does not itself start a personal timer. That finding reinforces the need to test the selected brokerage path, rather than assuming all shared-room flows behave alike.")
),
page("Journey map: repeated use and missed sessions",
    p("Initial excitement can make a product appear more durable than it is. The journey must include ordinary busy weeks, missed attendance, changing priorities, and a decline in launch attention."),
    table(["Stage", "Member need", "Leadership need", "Question to test"], [
        ["First week", "Repeat a familiar, useful sequence.", "Know the group can use it.", "How many participants still need individual assistance?"],
        ["Weeks 2–3", "See worthwhile progress.", "See follow-through without repeated checking.", "Does the product remain useful after novelty fades?"],
        ["Weeks 4–6", "Adapt to competing work and current priorities.", "Maintain practice with less effort.", "Is participation increasingly dependent on reminders?"],
        ["After missed sessions", "Resume without embarrassment or complex recovery.", "Offer useful support rather than policing.", "Can an absent member restart with one concrete action?"],
        ["After the pilot", "Continue because it helps work.", "Decide whether to continue paying.", "Does meaningful participation continue beyond launch support?"]
    ]),
    h("What community might contribute"),
    p("Agents already organizing Zoom or Google Meet work provide a starting point. Shared presence may help protect time, create a familiar appointment, or reinforce a stated Commitment. It may also add coordination burden. The exact customer-created routine remains unknown and must not be invented."),
    p("A member can belong to the shared practice while working privately on a particular day. Do not equate community with compulsory camera use or mandatory attendance at every session."),
    h("What not to infer"),
    bullets("A session with attendees is not evidence of sustained behavior.",
            "High engagement from enthusiastic volunteers does not establish organization-wide fit.",
            "A reminder-induced return is not the same as self-directed return.",
            "More visible activity does not prove more appointments or transactions."),
    h("Success and failure signals"),
    p("Useful signals include repeat completed work, understandable return paths, member-described value, and lower manager effort. Warning signs include dependence on founder facilitation, repeated confusion, empty sessions, extensive chasing, or recorded sessions that participants cannot connect to useful work."),
    note("Durability should be judged through both member behavior and the effort needed to maintain it. Improving one while worsening the other does not validate the full thesis.")
),
page("Gaps ranked by pilot importance",
    table(["Priority", "Gap", "Smallest response"], [
        ["Critical", "A complete member path has not been runtime-verified.", "Test invitation → Commitment → session → completion → return. Fix demonstrated failures only."],
        ["Critical", "Reporting boundary and work attribution are incomplete.", "Agree on scope; use an explicitly limited manual pilot scorecard."],
        ["Critical", "Meaningful activity and reminder burden lack definitions.", "Set buyer criteria, roster, time windows, and baseline before launch."],
        ["Critical", "Legacy activity displays are not a trustworthy sole scorecard.", "Use audited raw records/manual evidence; label limitations."],
        ["Useful", "Leadership direction is not clearly present in Today.", "Test a simple Objective handoff before implementing a shared-Objective system."],
        ["Useful", "Start and finish experiences differ across entry paths.", "Choose one path; simplify only observed decision points."],
        ["Useful", "Pilot-specific session/action/outcome linkage is missing.", "Add minimal attribution only if manual tracking becomes burdensome."],
        ["Manual", "Objective updates, participant grouping, pilot agreements, reminder logs, outcome notes.", "Use a short operational checklist and spreadsheet."],
        ["Future", "Separate Office Hours, complex analytics, agent scoring, broad CRM integration, enterprise administration.", "Wait for paid-pilot evidence."]
    ]),
    h("Reporting reliability findings"),
    p("The legacy team roster counts today's Commitments using a due='Today' filter, which can omit newer date-shaped actions. Business aggregates use UTC-day windows, which may not match local working days. A team display uses a fixed six-Sprint denominator that is not a validated pilot target. These observations require correction or exclusion from pilot decisions, not an immediate analytics rebuild."),
    h("Permission and interpretation risks"),
    p("Aggregate participant activity is not automatically brokerage-specific work. A room-token request is not connected attendance. App-recorded focus time is not independent proof of productive execution. The owner roster and business scope controls need review together."),
    h("Pilot blocker versus development request"),
    p("A critical condition can be satisfied manually. For example, a frozen spreadsheet roster can define retention accurately without a pilot-management interface. Do not translate every missing convenience into engineering scope."),
    note("No engineering requirement should be accepted solely because it appears in the discovery brief. First establish whether it obstructs the chosen pilot and whether a manual method is sufficient.")
),
page("Measurement: behavior, outcomes, and management effort",
    table(["Measure", "Existing evidence", "Definition or additional collection"], [
        ["Completed work sessions", "Completed Sprint records and timestamps.", "Define qualifying sessions, source, duration floor if any, and exclusions."],
        ["Weekly repeat use", "Distinct dates/weeks of qualifying sessions.", "Use fixed roster and local reporting boundaries; report zero-activity participants."],
        ["Commitments and completion", "Created actions, status, completion timestamps.", "Use an identified set of pilot actions and track carryover, reopening, and deletion."],
        ["Thirty-day meaningful activity", "Roster plus qualifying action/session evidence.", "Define the assessment window and buyer criteria in advance."],
        ["Shared participation", "Room-token requests, scheduled-session records, bookings.", "Keep requested access, booked intent, connected attendance, and completed work separate."],
        ["Management chasing", "No adequate complete measure identified.", "Weekly minutes, reminders, follow-ups, and organizing effort; record research/facilitation separately."],
        ["Business outcomes", "No complete pilot-attributed outcome system identified.", "Collect agreed activity/outcome evidence manually; do not infer transactions from Sprints."]
    ]),
    h("Recommended initial scorecard"),
    bullets("Participant and eligibility date.",
            "Qualifying completed sessions each week.",
            "Pilot Commitments made and their later outcomes.",
            "Participation following personal reminders versus unprompted participation.",
            "Leadership time spent maintaining participation.",
            "One or two buyer-selected business indicators, if relevant."),
    h("Definition safeguards"),
    p("Freeze the denominator. Explain withdrawals, exclusions, and partial participation. Keep completion date and creation date distinct. Track a defined set of Commitments rather than dividing all completions this week by all newly created actions this week. Carryover work makes that shortcut misleading."),
    p("A completed Sprint records focused time. A completed Commitment is a member-declared action outcome. Appointments and transactions are separate business evidence. None establishes causal impact on its own."),
    h("Minimal later instrumentation"),
    p("If needed, connect pilot membership at event time, session ID, Commitment ID, optional Objective reference, and outcome status. This supports attribution without collecting private reflections or continuous surveillance."),
    note("No numerical retention target or activity threshold is approved. The brief's 20-agent, 30-day pilot and 15-of-20 example are proposal examples, not measured results or hard-coded requirements.")
),
page("Pilot design and leadership-presence experiment",
    h("Before launch"),
    bullets("Choose one buyer and a clearly defined cohort.",
            "Agree on Objectives, success criteria, payment, sharing, and participant expectations.",
            "Record existing leadership effort and the current shared-working routine.",
            "Verify the selected product path and access controls.",
            "Set the initial evaluation period and a follow-up beyond the reported six-week failure point."),
    h("During the pilot"),
    p("Offer a familiar working schedule using existing sessions. Participants choose concrete Commitments. Keep the introduction short and record assistance required. Collect completed work and outcomes, including zero-activity participants. Log personal reminders and organizational effort rather than hiding them inside a successful attendance result."),
    p("A weekly check should ask what helped, what caused friction, whether members returned voluntarily, and what leadership effort was required. Keep intervention changes visible in the evaluation record."),
    h("At review"),
    p("Compare with the agreed baseline and criteria. Discuss whether the buyer would continue paying, what members would miss, and whether participation continues with less launch support. A paid pilot is evidence of willingness to test, not automatically evidence of ongoing demand."),
    h("Leadership Office Hours: test, do not build"),
    p("Existing scheduled rooms support recurrence, time zones, invitees, and durations. Use them to test limited leadership presence. Leadership can do their own focused work, encourage members, and answer occasional questions rather than chase attendance or run the session."),
    p("Compare otherwise similar sessions with and without leadership present. Keep invitations and reminder practices comparable. A small pilot provides directional evidence, not a causal research result."),
    h("Other mechanisms to compare"),
    bullets("Private focus versus shared presence.",
            "A stated Commitment and recorded outcome versus merely attending a room.",
            "Self-directed return versus return after personal reminders.",
            "Continuing an unfinished Commitment versus creating a new one every session."),
    note("Do not change several mechanisms simultaneously and then attribute improvement to one. No separate Office Hours system is justified before this experiment.")
),
page("Recommended scope and decision gates",
    table(["Level", "Scope", "Gate"], [
        ["1. Existing-product pilot", "Runtime checks; existing accounts, sessions and actions; manual roster, direction, scorecard and effort log.", "Proceed only with a usable member path and explicit sharing boundaries."],
        ["2. Minimum pilot engineering", "Fix blockers; surface shared direction; minimal action/session attribution; narrow agreed summary; simplify demonstrated friction.", "Build only when the manual pilot identifies a specific obstacle or excessive manual burden."],
        ["3. After validation", "Broader reporting, deeper outcome integration, multi-office conveniences, or automated support.", "Require paid continuation, member utility, sustained behavior, and a credible management-effort benefit."]
    ]),
    h("Continue"),
    p("Continue when meaningful work repeats, participants describe clear value, leadership effort falls or remains acceptably low, and the buyer wants to pay for continuation. Evaluate who benefits, not only the cohort average."),
    h("Revise"),
    p("Revise when members get value but invitations, completion, direction, or reporting create identifiable friction; or when the buyer values a narrower use case. Address one demonstrated issue and measure the effect."),
    h("Stop or substantially rethink"),
    p("Rethink if participation requires the same chasing as the prior initiative, the product mainly helps record attendance, participants cannot describe a useful outcome, or the buyer will not continue paying. More reminders are not automatically the answer."),
    h("Commercial questions still open"),
    bullets("Who controls the budget and what management cost do they want to reduce?",
            "What is the paid-pilot offer, and what counts as success?",
            "Who pays for leaders and member seats under existing billing?",
            "What continuation decision will the buyer make after the evaluation?"),
    h("Deliberate exclusions"),
    p("No enterprise rebuild, brokerage operating system, predictive agent score, new pricing architecture, full CRM replacement, or transaction attribution project. No permanent product commitment to leadership office hours."),
    note("Recommended approval now: a bounded pilot preparation and verification scope, followed by a buyer-defined experiment. This report does not authorize invitations, payments, account changes, or code changes.")
),
page("Mentor discussion and source notes",
    h("Questions to resolve together"),
    bullets("Is the most valuable buyer problem agent consistency, management effort, or both? Which must improve for the buyer to renew?",
            "Who is the best initial participant cohort, and how will selection bias be disclosed?",
            "What already makes grassroots shared work useful, and what would make agents choose UpSprint instead?",
            "What is the smallest first-use experience that demonstrates value without founder explanation?",
            "Which productivity evidence is useful and fair? Which personal information should remain private?",
            "What baseline and follow-up can distinguish launch enthusiasm from durable participation?",
            "What evidence would make us stop, rather than add more features?",
            "What must be true before moving from a manual pilot to a broader B2B build?"),
    h("Proposed discussion agenda"),
    p("Start with the customer problem and evidence quality. Then review the agent journey, leadership visibility, and product gaps. Finish by defining the pilot, its success and failure criteria, and the maximum engineering scope before new evidence."),
    h("Decisions to record"),
    table(["Decision", "Current status"], [
        ["Target buyer", "Team and brokerage leadership across real estate."],
        ["Work ownership", "Leaders set priorities; members choose Commitments."],
        ["Product language", "Objectives are goals; Commitments are actions toward them."],
        ["Pilot buyer/cohort", "Not selected."],
        ["Pilot price and agreement", "Not approved."],
        ["Meaningful participation and success thresholds", "Not agreed."],
        ["Data-sharing boundary and leader roles", "Must be agreed and verified."],
        ["Engineering scope", "No implementation authorized."]
    ]),
    h("Sources and review boundaries"),
    p("Primary sources: the founder's discovery statements in this discussion and the uploaded 'UpSprint — B2B Real Estate Team & Brokerage Product Direction' brief. These sources are qualitative and were not independently verified."),
    p("Current-build evidence: business setup/dashboard and routing; team invitation/account/reporting handlers; Commitment and Sprint schemas; personal timer and completion handling; scheduled-room and coworking booking models; live-room access records; private Sprint reflection routes; OneDay first-use and staff reporting paths."),
    p("Representative implementation references: frontend/src/components/business/, frontend/src/components/FocusPage.jsx, frontend/src/components/onboarding/SprintSetupChoices.jsx, backend/routes/teams.py, backend/routes/scheduled_rooms.py, backend/server_legacy_routes.py, backend/routes/live_rooms.py, backend/routes/sprint_reflections.py, and backend/models/schemas.py."),
    p("No production retention figures, interview sample size, market-size estimate, pricing validation, or causal revenue-impact estimate was supplied. Signed-in browser behavior and production media connectivity remain unverified. The report is a workspace snapshot, not a warranty of deployed behavior."),
    note("Bottom line: validate sustained useful execution and lower management effort before expanding the product.")
)
]

def html_block(b):
    if b["type"] == "p": return "<p>" + escape(b["text"]) + "</p>"
    if b["type"] == "h": return "<h2>" + escape(b["text"]) + "</h2>"
    if b["type"] == "note": return '<aside>' + escape(b["text"]) + "</aside>"
    if b["type"] == "bullets":
        return "<ul>" + "".join("<li>" + escape(x) + "</li>" for x in b["items"]) + "</ul>"
    heads = "".join("<th>" + escape(x) + "</th>" for x in b["headers"])
    rows = "".join("<tr>" + "".join("<td>" + escape(x) + "</td>" for x in row) + "</tr>" for row in b["rows"])
    return '<div class="table-wrap"><table><thead><tr>' + heads + "</tr></thead><tbody>" + rows + "</tbody></table></div>"

css = """
@page { size: A4; margin: 15mm 16mm 16mm; }
* { box-sizing:border-box; }
body { margin:0; font-family:Arial,sans-serif; color:#28363c; background:#eef2f1; }
.cover,.chapter { max-width:900px; margin:25px auto; padding:46px; background:white; }
.cover { min-height:930px; display:flex; flex-direction:column; justify-content:center; border-top:9px solid #c64f46; }
.eyebrow { color:#a64239; text-transform:uppercase; letter-spacing:2px; font-size:11px; font-weight:bold; }
.cover h1 { font-family:Georgia,serif; font-size:48px; line-height:1.08; font-weight:normal; margin:22px 0; }
.cover .subtitle { font-size:22px; line-height:1.45; max-width:620px; }
.cover .scope { max-width:610px; margin-top:48px; border-top:1px solid #cdd8d6; padding-top:22px; }
h1 { font-family:Georgia,serif; font-size:29px; line-height:1.16; font-weight:normal; margin:8px 0 19px; color:#24383e; }
h2 { font-size:13px; line-height:1.3; margin:18px 0 6px; color:#263d43; }
p,li { font-size:11px; line-height:1.48; }
p { margin:0 0 10px; }
ul { padding-left:19px; margin:5px 0 12px; } li { margin:0 0 5px; }
aside { font-size:11px; line-height:1.45; border-left:3px solid #c64f46; background:#f5f3ef; padding:12px 14px; margin:12px 0 15px; }
.table-wrap { overflow-x:auto; } table { width:100%; border-collapse:collapse; table-layout:fixed; margin:12px 0 16px; }
th { text-align:left; background:#e9efed; font-size:10px; padding:8px; color:#263d43; }
td { font-size:10px; line-height:1.4; padding:8px; border-bottom:1px solid #dce3e0; vertical-align:top; overflow-wrap:anywhere; }
tr { break-inside:avoid; } thead { display:table-header-group; }
.section-number { color:#a64239; font-size:10px; letter-spacing:1px; text-transform:uppercase; }
.footer { border-top:1px solid #dde3e1; margin-top:22px; padding-top:8px; font-size:9px; color:#687777; }
@media print {
 body { background:white; }
 .cover,.chapter { max-width:none; margin:0; padding:0; }
 .cover { min-height:260mm; border-top:5px solid #c64f46; break-after:page; }
 .chapter { break-before:page; }
 .chapter h1,h2 { break-after:avoid; }
 .table-wrap { overflow:visible; }
 .footer { display:none; }
}
@media (max-width:650px) { .cover,.chapter { margin:0 0 16px; padding:24px; } .cover h1 { font-size:36px; } .cover { min-height:80vh; } }
"""

cover = f"""<section class="cover"><div class="eyebrow">Mentor discussion report · {DATE}</div><h1>{escape(TITLE)}</h1><p class="subtitle">{escape(SUBTITLE)}</p><div class="scope"><p><strong>Decision focus</strong><br>Can UpSprint produce sustained execution with less management chasing?</p><p>Prepared from customer discovery and a read-only review of the current build. Recommendations are for discussion; no application changes or pilot launch have been authorized.</p><p><strong>Reading guide:</strong> Executive brief; evidence; strategy; language; capabilities; permissions; first use; sustained use; gaps; measurement; pilot; scope; discussion.</p></div></section>"""
chapters = []
for i, pg in enumerate(PAGES, 1):
    chapters.append(f'<section class="chapter"><div class="section-number">Section {i:02d} · Pivot discussion</div><h1>{escape(pg["title"])}</h1>' + "".join(html_block(b) for b in pg["blocks"]) + f'<div class="footer">UpSprint · Discussion draft · {DATE} · Section {i:02d}</div></section>')
html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' + escape(TITLE) + '</title><style>' + css + '</style></head><body>' + cover + "".join(chapters) + "</body></html>"
(OUT / "upsprint-pivot-mentor-report.html").write_text(html, encoding="utf-8")

doc = Document()
sec = doc.sections[0]
sec.page_width, sec.page_height = Inches(8.27), Inches(11.69)
sec.top_margin, sec.bottom_margin = Inches(.7), Inches(.65)
sec.left_margin = sec.right_margin = Inches(.7)
normal = doc.styles["Normal"]
normal.font.name, normal.font.size = "Calibri", Pt(10)
normal.paragraph_format.space_after = Pt(7)
normal.paragraph_format.line_spacing = 1.12
for name, size in (("Title", 31), ("Heading 1", 23), ("Heading 2", 12)):
    doc.styles[name].font.name = "Calibri"
    doc.styles[name].font.size = Pt(size)
    doc.styles[name].font.color.rgb = RGBColor.from_string("263D43")
doc.add_paragraph("MENTOR DISCUSSION REPORT", "Subtitle")
doc.add_paragraph(TITLE, "Title")
doc.add_paragraph(SUBTITLE, "Subtitle")
doc.add_paragraph(DATE)
doc.add_paragraph("Decision focus: Can UpSprint produce sustained execution with less management chasing?")
doc.add_paragraph("Prepared from customer discovery and a read-only review of the current build. Recommendations are for discussion; no application changes or pilot launch have been authorized.")
doc.add_heading("Contents", level=2)
for i, pg in enumerate(PAGES, 1):
    doc.add_paragraph(f'{i:02d}. {pg["title"]}')
footer = sec.footer.paragraphs[0]
footer.add_run("UpSprint | Mentor discussion draft | ")
field = OxmlElement("w:fldSimple")
field.set(qn("w:instr"), "PAGE")
footer._p.append(field)
footer.style = doc.styles["Caption"]
for pg in PAGES:
    doc.add_page_break()
    doc.add_heading(pg["title"], level=1)
    for b in pg["blocks"]:
        typ = b["type"]
        if typ == "h":
            doc.add_heading(b["text"], level=2)
        elif typ == "bullets":
            for item in b["items"]: doc.add_paragraph(item, style="List Bullet")
        elif typ == "table":
            t = doc.add_table(rows=1, cols=len(b["headers"]))
            t.style = "Light Shading Accent 1"
            for cell, text in zip(t.rows[0].cells, b["headers"]): cell.text = text
            repeat = OxmlElement("w:tblHeader")
            t.rows[0]._tr.get_or_add_trPr().append(repeat)
            for row in b["rows"]:
                cells = t.add_row().cells
                for cell, text in zip(cells, row):
                    cell.text = text
                    for para in cell.paragraphs:
                        para.paragraph_format.space_after = Pt(4)
                        for run in para.runs: run.font.size = Pt(9)
                cant = OxmlElement("w:cantSplit")
                t.rows[-1]._tr.get_or_add_trPr().append(cant)
            doc.add_paragraph()
        else:
            para = doc.add_paragraph(b["text"])
            if typ == "note":
                for run in para.runs:
                    run.bold = True
                    run.font.color.rgb = RGBColor.from_string("A64239")
doc.save(OUT / "upsprint-pivot-mentor-report.docx")
(OUT / "pivot-report-content.json").write_text(json.dumps(PAGES, indent=2, ensure_ascii=False), encoding="utf-8")
print(f"Generated {len(PAGES)} report sections plus cover.")
print(f"HTML size: {len(html.encode('utf-8')):,} bytes")
print(f"Text words: {len(' '.join(str(x) for x in PAGES).split()):,}")
