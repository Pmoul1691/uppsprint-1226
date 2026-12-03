# RG Group classroom

The classroom is part of `/coaching-week`, but uses separate records from
private weekly reports. It is available only for the enabled RG Group pilot.
Nothing is seeded or published on behalf of the coach.

## Coach setup

Use the existing active mentor assignments to choose members. Add an original
document, presentation, or video link. Give it a title, arrange its position,
and optionally suggest a concrete action. Schedule a live class with its
existing meeting link and start and end times. The form uses the coach's local
timezone and stores explicit UTC offsets.

Only the author and platform admins may arrange an item. Archiving removes it
from members without deleting their work. Restore makes it available to its
active assignees again.

## Source access

The classroom stores links and coach-authored labels, not source files,
transcripts, generated lessons, or embedded copies. Configure the source or
meeting provider to restrict access to the intended members. Use the provider's
waiting room or signed-in attendee restrictions for live classes.

UpSprint checks the current pilot, organization membership, assignment, and
publication status before returning a source link. Live joins open 15 minutes
before class and close at its scheduled end. The author can preview their own
links without recording participation. A previously copied external link is
outside UpSprint's control; revoke it at its source when necessary.

## Member ownership and reporting

Marking a lesson complete never creates work. A member can edit a suggested
action and explicitly accept it as a Commitment, or leave it unaccepted.
Acceptance freezes the chosen title and date for retries. Only then does the
classroom offer a Sprint linked to that Commitment.

Brokerage reporting contains per-member classroom counts only: assigned items,
self-marked completed lessons, and live join clicks. Joined does not mean
verified attendance. It contains no private report text, action wording,
source URLs, or account-wide execution history. Existing coaching reporting
boundaries remain unchanged.

## Local checks

Start the MongoDB workflow, then run:

```sh
cd backend
env -u MONGO_URL python -m pytest tests/test_rg_classroom.py tests/test_coaching_week.py -q
```

These suites use the existing isolated local HTTP test harness.
