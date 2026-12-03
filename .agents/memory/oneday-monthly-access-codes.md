---
name: OneDay monthly access codes
description: Durable authorization and rollover rules for owner-controlled monthly OneDay joining codes.
---

OneDay has three owner-visible monthly codes: member, mentor, and OneDay admin. Each period allows 200 redemptions and changes at midnight America/Chicago on the first day of the month. OneDay admin access never implies platform administration.

The atomic code claim is the authoritative access ledger. Membership and user fields are compatibility mirrors, so an interrupted mirror write cannot consume quota without granting access or cause an ambiguous refund. Effective access is monotonic: member < mentor < OneDay admin. Inactive canonical membership always fails closed.

**Why:** The database runs without transaction support, while quota consumption and durable access must behave as one operation. Recording the accepted user in the same atomic update that decrements quota provides that boundary and prevents concurrent lower-role claims from downgrading access.

**How to apply:** Any new OneDay grant path must preserve monotonic rank, keep invite kinds isolated, and treat accepted monthly claims as durable authorization. Owner UI must use the server-issued owner capability rather than a hardcoded email.