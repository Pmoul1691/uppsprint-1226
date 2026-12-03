# Approved Phase 4: outreach and private notes

This is the owner's supplied November 27 specification and explicit decisions,
received after the accessibility delivery. It supersedes the missing-spec block.
Nothing here authorizes publishing.

## D1: outreach plan

One inline Today card reuses People, CSV import and Google Contacts import.
Pick contacts by tag or selection, enter a monthly contact goal, choose list
order or oldest last-touched first, then Start plan. Assign next-touch dates
evenly. Show an approximate daily count over the working dates.

One active plan at a time. The goal counts unique contacts marked Done in the
calendar month, not interactions. Cap a goal larger than the selected list and
say so. Working dates run from start through month-end in the member's timezone:
Monday through Friday, excluding observed US federal holidays and dates unticked
by the member.

## D2: today's contacts

When a plan is active, replace the generic due-today presentation with
Today's N. Each row shows name, company, call/email links, last note, Done,
Note, and Skip to tomorrow. Done supports the existing activity kinds, optional
inline note and next-touch date. Notes alone do not count as Done.

Show daily and monthly progress. Unfinished contacts go first next working day.
Rebalance each morning: remaining goal divided by remaining working dates,
rounded up. Limit daily work to 1.5 times the original base quota, rounded up.
Flag excess as N carried over instead of assigning it above the cap.

Month-end ends the plan with a short summary. Do not automatically carry
unfinished contacts into a new month's plan.

## D3: call block

Start today's list in the existing timer, titled Call block · N contacts.
Support 30, 45, 60 and 75 minutes. What's next steps through the current list.
Do not change timer internals or complete contacts merely by selecting them.

## D4: private notes

An account-menu entry and small Today Notes link open a side sheet over Today,
not a new page. List the member's Sprint reflections, Commitment notes,
contact activity notes and Room session notes newest first. Search and filter
by contact, Commitment and date. Open linked item context in place. Show note
counts with inline notes on contact and Commitment rows.

## D5: preserve storage

Prefer a read-side aggregator over existing fields. Do not migrate or erase
old notes. Restrict every source, count, filter and linked item to its author.
Keep all new presentation and writes behind the fresh, server-authoritative,
Pete-only outreach_notes flag with a default-OFF kill switch.

## Release boundary

Item 6 is already finished and recorded. Verify this delivery with full frontend
and isolated backend suites, production builds, release checks, and compiled-app
browser checks at 1280px and 390px on UpSprint and Fulton Grace, flag ON and OFF.
After completion, prepare the separately approved two-account production Room
allowlist without changing production outreach_notes. The owner publishes.
