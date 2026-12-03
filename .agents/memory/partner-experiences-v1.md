---
name: Partner Experiences v1 boundary
description: Why the first Partner Experiences release links to general app surfaces instead of exact Room or Plan records.
---

Partner Experiences are team-owned, curated programs. In the first release, an experience may direct members to the general Rooms, Sprint Plans, or My Plan surface, but it must not retain or expose a specific resource identifier.

**Why:** Exact Room and Plan links have different ownership and membership rules. An admin-owned plan may not be readable by enrolled members, and accepting an arbitrary Room identifier can disclose another team's resource. A broad tab switch is honest and safe until each resource type has an authorized member-facing deep-link contract.

**How to apply:** Reject nonempty specific destination identifiers at the API boundary. Add exact links only when the destination's server-side access check and frontend deep-link behavior are both implemented and tested for every enrolled member.

## Brand boundary

The standard `/app` dashboard always uses the UpSprint brand. Partner membership
or partner staff access must never replace its logo, add a partner dashboard
switcher, or add partner-labeled navigation. Partner branding is selected by an
explicit partner experience surface, not by attributes on the signed-in user.

**Why:** A member can belong to a partner program while also using UpSprint
normally. Branding the general dashboard from membership made OneDay appear to
own the full UpSprint product and leaked partner navigation into the master
account's normal workspace.

**How to apply:** Gate partner branding on the active partner route or surface.
Keep partner access and administration inside that dedicated experience.