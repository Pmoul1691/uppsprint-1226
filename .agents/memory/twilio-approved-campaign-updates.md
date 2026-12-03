---
name: Approved Twilio campaign changes
description: Verified A2P campaigns cannot be edited in place; replacing a registration needs explicit approval.
---

Twilio does not allow editing an approved (`VERIFIED`) A2P 10DLC campaign in place. Its campaign-edit flow applies to failed registrations, not verified ones.

**Why:** Twilio's official campaign-edit documentation explicitly excludes verified campaigns. A new registration can carry fees and require review. Deleting a working registration prematurely risks interrupting existing messaging.

**How to apply:** If the advertised program changes, compare the registered description, opt-in wording, frequency and examples with the proposed program. Obtain approval for registration costs and sender migration before making external changes. Do not silently delete the approved campaign or assume updating the website updates the carrier registration.

Official references:
- https://help.twilio.com/articles/4402888955163
- https://www.twilio.com/docs/messaging/compliance/a2p-10dlc/troubleshooting-a2p-brands/troubleshooting-and-rectifying-a2p-campaigns

Verify the published opt-in, Terms and Privacy wording before paying to submit
a replacement, not just the workspace version.

**Why:** A reviewed workspace can describe the new program while the live
website still describes the old one. Carrier reviewers need consistent public
evidence; a paid submission before publication risks rejection.

**How to apply:** If disclosures must be published first, obtain permission
to pause automated sending for that publish. Verify the live disclosures,
submit the approved replacement, and preserve the sender until approval.
