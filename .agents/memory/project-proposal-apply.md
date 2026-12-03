---
name: Project proposal apply contract
description: Durable rules for AI-generated Project proposals and retry-safe application to Commitments.
---

Project generation is proposal-only: strict server validation must reject malformed model output, and members may edit, remove, or redirect proposed actions before explicitly applying them.

Project application is a resumable deterministic operation, scoped to the owner and keyed by one stable client Apply ID. A matching retry reconciles missing writes; reusing an Apply ID with different content is rejected.

**Why:** Model output cannot be trusted as persistence-ready. Best-effort rollback cannot run after worker death, so retries can otherwise remain partial or duplicate Projects and Commitments.

**How to apply:** Keep generation ephemeral, authenticated, rate-limited, and strictly validated. Fingerprint the reviewed payload; derive stable record identities; use verified uniqueness constraints; and let matching pending operations resume to completion.