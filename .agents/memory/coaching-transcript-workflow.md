---
name: Coaching transcript workflow
description: Durable boundaries for coaching-client transcript analysis, document generation, and Commitment creation.
---

Uploaded coaching transcripts are the primary source. Claude applies the exported coaching-summary skill and returns structured JSON only. The JSON remains an editable admin draft, while deterministic code renders the branded summary and next-session agenda.

**Why:** Transcripts contain discussion, coach-owned follow-ups, billing matters, and ambiguous ideas. Model output must not silently become member work or drift from the established branded document format.

**How to apply:** Require admin approval of coaching status before upload. Keep transcripts private and time-limited. Surface uncertainty for review. Create Commitments only from explicitly selected client-owned action items, then use the existing best-effort Google Tasks sync path.

Claude must preserve numeric wording exactly as transcribed. Do not allow it to expand shorthand, add currency, convert spoken fractions to decimals, or silently repair transcript typos. Structural JSON numbers, such as action-item sequence values, are not factual claims and must be excluded from anti-fabrication checks.

**Why:** Model summarization can silently convert shorthand, spoken fractions, or transcription errors into unsupported financial or decimal claims.

**How to apply:** Validate only user-visible strings against transcript numbers. If the source itself is ambiguous, remove the inferred value from the draft and add a specific `needs_review` note.

## Weekly pilot report and acceptance boundary

The RG Group weekly loop uses the finished coach-reviewed report as a private record, with proposed actions separate from active Commitments. The member can edit or decline proposals; once acceptance starts, its chosen wording must be frozen on the server so a retry from another device cannot create different work. A pilot leader sees accepted program-linked progress, never the account-wide view. Assigned mentors may see account-wide execution progress, but a report itself belongs to its member, its author, and platform admins. Disabling the pilot must not reopen the older broad leader view or the old direct-approval route.

**Why:** The user chose member confirmation and a narrower brokerage view. A legacy entry point, an interrupted accept request, or a disabled pilot must not undo those privacy and ownership choices.

**How to apply:** Check every old Commitment-creation and organization-progress path when extending the pilot. Reuse the existing Commitment/Sprint record as the source of truth, and keep report visibility distinct from mentor account-work visibility.
