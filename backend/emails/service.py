"""
Resend Email Service for UpSprint.io
Handles transactional emails including daily digest summaries.

Previously powered by Brevo. Migrated to Resend Feb 22, 2026. The class is
still named `BrevoEmailService` for backwards-compat with the 4 existing
import sites, the implementation underneath is Resend now.
"""
import os
import asyncio
import logging
import re
from typing import List, Optional, Dict, Any
from datetime import datetime, timezone
from jinja2 import Environment, FileSystemLoader, select_autoescape
from pathlib import Path

logger = logging.getLogger(__name__)

# Resend API configuration
RESEND_API_KEY = os.environ.get("RESEND_API_KEY")
SENDER_EMAIL = os.environ.get("SENDER_EMAIL", "notifications@upsprint.io")
SENDER_NAME = "UpSprint.io"
BRAND_URL = "https://upsprint.io"
BRAND_LOGO_URL = f"{BRAND_URL}/upsprint-logo-red-dots.png"

# Founder gets a BCC copy of every welcome email. Single editable config value:
# override via the WELCOME_EMAIL_BCC env var, or set it to "" to disable the BCC.
WELCOME_EMAIL_BCC = os.environ.get("WELCOME_EMAIL_BCC", "peter@1691inc.com").strip()


def normalize_outbound_brand(value: str) -> str:
    """Replace retired product names without changing Ultradian Method language."""
    clean = str(value or "")
    clean = re.sub(
        r"https?://(?:www\.)?(?:ultradia|upsprint)\.io",
        BRAND_URL,
        clean,
        flags=re.IGNORECASE,
    )
    clean = re.sub(
        r"\bultradia(?:\.io)?\b",
        SENDER_NAME,
        clean,
        flags=re.IGNORECASE,
    )
    return re.sub(r"\bUpsprint(?:\.io)?\b", SENDER_NAME, clean)


def brand_email_subject(subject: str) -> str:
    """Ensure every outbound subject visibly identifies UpSprint.io."""
    clean = normalize_outbound_brand(subject).strip()
    if re.search(r"\bupsprint\.io\b", clean, flags=re.IGNORECASE):
        return re.sub(
            r"\bupsprint\.io\b",
            SENDER_NAME,
            clean,
            count=1,
            flags=re.IGNORECASE,
        )
    return f"{SENDER_NAME} | {clean}" if clean else SENDER_NAME


def ensure_email_html_brand(html_content: str) -> str:
    """Add the shared logo header and a sign-off when custom HTML omitted one."""
    html = normalize_outbound_brand(html_content)
    already_named = SENDER_NAME in html
    if BRAND_LOGO_URL not in html:
        logo = (
            '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" '
            'border="0" style="margin:0 0 20px;"><tr><td align="center">'
            f'<a href="{BRAND_URL}" style="text-decoration:none;">'
            f'<img src="{BRAND_LOGO_URL}" width="72" height="72" alt="{SENDER_NAME}" '
            'style="display:block;width:72px;height:72px;border:0;outline:none;'
            'text-decoration:none;" /></a></td></tr></table>'
        )
        body_match = re.search(r"<body\b[^>]*>", html, flags=re.IGNORECASE)
        if body_match:
            insert_at = body_match.end()
            html = html[:insert_at] + logo + html[insert_at:]
        else:
            html = logo + html
    if already_named:
        return html
    footer = (
        '<div style="max-width:600px;margin:24px auto 0;text-align:center;'
        'color:#934149;font:600 12px/1.5 Arial,Helvetica,sans-serif;">'
        f'{SENDER_NAME} &middot; <a href="{BRAND_URL}" '
        'style="color:#934149;text-decoration:none;">upsprint.io</a></div>'
    )
    if re.search(r"</body\s*>", html, flags=re.IGNORECASE):
        return re.sub(
            r"</body\s*>",
            footer + "</body>",
            html,
            count=1,
            flags=re.IGNORECASE,
        )
    return html + footer


def ensure_email_text_brand(text_content: Optional[str]) -> Optional[str]:
    """Add the canonical brand to plain text when the caller omitted it."""
    if text_content is None:
        return None
    text = normalize_outbound_brand(text_content).strip()
    if SENDER_NAME in text:
        return text
    return f"{text}\n\n— {SENDER_NAME}\n{BRAND_URL}".strip()

# resend is imported lazily on first use so its ~1 s cold-start cost (it pulls
# in requests + charset_normalizer) is deferred until an email is actually sent.
_resend_module = None


def _get_resend():
    """Return the resend module, importing and configuring it on first call."""
    global _resend_module
    if _resend_module is None:
        import resend as _r
        if RESEND_API_KEY:
            _r.api_key = RESEND_API_KEY
        _resend_module = _r
    return _resend_module


class EmailRecipient:
    """Email recipient with name and address."""
    def __init__(self, email: str, name: Optional[str] = None, *, measurement_automated: bool = True):
        self.email = email
        self.name = name or email.split("@")[0]
        self.measurement_automated = measurement_automated


class BrevoEmailService:
    """Transactional email service.

    Class name preserved for backwards-compat with existing imports. The
    underlying provider is Resend (Feb 22, 2026 migration).
    """

    def __init__(self):
        self.api_key = RESEND_API_KEY
        self.sender_email = SENDER_EMAIL
        self.sender_name = SENDER_NAME
        self.template_dir = Path(__file__).parent / "templates"

        # Initialize Jinja2 environment
        self.jinja_env = Environment(
            loader=FileSystemLoader(str(self.template_dir)),
            autoescape=select_autoescape(['html'])
        )

        if not self.api_key:
            logger.warning("RESEND_API_KEY not configured - email sending disabled")

    def render_template(self, template_name: str, context: Dict[str, Any]) -> str:
        """Render Jinja2 template with context."""
        template = self.jinja_env.get_template(template_name)
        return template.render(**context)

    def send_email(
        self,
        to: List[EmailRecipient],
        subject: str,
        html_content: str,
        text_content: Optional[str] = None,
        tags: Optional[List[str]] = None,
        attachments: Optional[List[Dict[str, str]]] = None,
        from_email: Optional[str] = None,
        from_name: Optional[str] = None,
        bcc: Optional[List[str]] = None,
        idempotency_key: Optional[str] = None,
        measurement_type: Optional[str] = None,
        product_brand: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Send a transactional email through Resend.

        Args:
            to: List of EmailRecipient (only the .email field is honored;
                Resend doesn't take a display name on `to`).
            subject: Email subject line
            html_content: HTML email body
            text_content: Plain text email body (optional)
            tags: List of string tags. Mapped to Resend tag-objects
                ({name: "tag", value: "true"}) so tag-based filtering works
                in the Resend dashboard.
            attachments: List of `{"name": filename, "content": base64_str}`
                dicts, same shape the old Brevo helpers built. Mapped to
                Resend's attachment shape `{filename, content}` with the
                base64 string passed straight through.

        Returns:
            { "messageId": str | None, "status": "sent" | "disabled" | "error", ... }
            The return shape mirrors the old Brevo response so callers don't
            need to change.
        """
        if not self.api_key:
            logger.warning("Email not sent - RESEND_API_KEY not configured")
            return {"messageId": None, "status": "disabled"}

        original_subject = subject
        subject = brand_email_subject(subject)
        html_content = ensure_email_html_brand(html_content)
        text_content = ensure_email_text_brand(text_content)

        # Resend requires the `from` field as "Name <email>" or just "email".
        # Per-send overrides let specific emails (e.g. the welcome from Peter)
        # use a different identity; both must be on the verified upsprint.io
        # domain (domain-level verification covers every address on it).
        sender_email = from_email or self.sender_email
        sender_name = from_name or self.sender_name
        from services.fulton_grace_brand import (
            PRODUCT_NAME, brand_email_html, is_fulton_grace_message_recipient,
            is_other_partner_message, rename_message_product,
        )
        # Explicit tenant notices (including external Leadership recipients) or
        # individual agent messages. Mixed/bulk messages keep their identity.
        fulton_grace = product_brand == PRODUCT_NAME or (
            not is_other_partner_message(original_subject + html_content) and (
                PRODUCT_NAME in original_subject
                or (len(to) == 1 and PRODUCT_NAME in html_content)
                or (len(to) == 1 and is_fulton_grace_message_recipient(email=to[0].email))
            )
        )
        if fulton_grace:
            subject = rename_message_product(original_subject)
            if PRODUCT_NAME not in subject:
                subject = f"{PRODUCT_NAME} | {subject}"
            html_content = brand_email_html(html_content)
            text_content = rename_message_product(text_content)
            sender_name = rename_message_product(sender_name)
        from_field = f"{sender_name} <{sender_email}>"

        params: Dict[str, Any] = {
            "from": from_field,
            "to": [r.email for r in to],
            "subject": subject,
            "html": html_content,
        }
        if text_content:
            params["text"] = text_content
        if bcc:
            # Resend accepts bcc as a string or list of addresses. Drop blanks.
            clean_bcc = [b for b in bcc if b]
            if clean_bcc:
                params["bcc"] = clean_bcc
        if tags:
            # Resend tag shape: list of {name, value} where each name must be
            # unique. Use the tag string itself as the name (sanitized to the
            # allowed alphabet: letters/digits/underscores/dashes only).
            seen = set()
            tag_objs = []
            for t in tags:
                # Sanitize per Resend spec
                safe = "".join(c if (c.isalnum() or c in "_-") else "_" for c in str(t))[:255]
                if safe and safe not in seen:
                    seen.add(safe)
                    tag_objs.append({"name": safe, "value": "true"})
            if tag_objs:
                params["tags"] = tag_objs
        if attachments:
            params["attachments"] = [
                {
                    "filename": att.get("name") or att.get("filename") or "attachment",
                    "content": att.get("content"),
                }
                for att in attachments
            ]

        try:
            _resend = _get_resend()
            # Resend remembers an idempotency key for 24 hours. Durable outbox
            # callers use this so a worker crash after the provider accepted a
            # message, but before Mongo records "sent", can retry without a
            # duplicate message reaching the recipient.
            options = (
                {"idempotency_key": str(idempotency_key)[:256]}
                if idempotency_key
                else None
            )
            email = _resend.Emails.send(params, options)
            message_id = email.get("id") if isinstance(email, dict) else getattr(email, "id", None)
            logger.info(f"Email sent successfully via Resend. Message ID: {message_id}")
            # Measurement is deliberately outside delivery decisions. Even an
            # import/queue/database failure must preserve the exact send result.
            try:
                from services.automated_message_measurement import record_email_send
                record_email_send(
                    [r.email for r in to if getattr(r, "measurement_automated", True)], tags, message_id,
                    message_type=measurement_type,
                )
            except Exception:
                logger.warning("Email measurement unavailable; delivery was unaffected")
            return {"messageId": message_id, "status": "sent"}
        except Exception as e:
            # Provider exceptions may echo recipient addresses or body content.
            # Keep both logs and caller-visible errors metadata-only.
            logger.error("Failed to send email via Resend: %s", type(e).__name__)
            return {
                "messageId": None,
                "status": "error",
                "error": type(e).__name__,
            }

    async def send_email_async(self, *args, **kwargs) -> Dict[str, Any]:
        """Async wrapper: runs the sync Resend SDK call in a thread pool so
        FastAPI's event loop stays unblocked. Optional helper, existing
        callers still use the sync `send_email` and we run THEM via
        run_in_executor when they're called from async handlers (matches the
        old Brevo pattern)."""
        return await asyncio.to_thread(self.send_email, *args, **kwargs)
    
    def send_daily_digest(
        self,
        recipient: EmailRecipient,
        digest_date: str,
        user_stats: Dict[str, Any],
        circle_activity: List[Dict[str, Any]],
        upcoming_sprints: List[Dict[str, Any]]
    ) -> Dict[str, Any]:
        """
        Send daily digest email to a user.
        
        Args:
            recipient: Email recipient
            digest_date: Date string for the digest
            user_stats: User's daily statistics
            circle_activity: Recent activity from user's circle
            upcoming_sprints: Upcoming sprint commitments
            
        Returns:
            API response
        """
        context = {
            "user_name": recipient.name,
            "date": digest_date,
            "sprints_completed": user_stats.get("sprints_completed", 0),
            "total_sprints": user_stats.get("total_sprints", 6),
            "focus_hours": user_stats.get("focus_hours", 0),
            "completion_rate": user_stats.get("completion_rate", 0),
            "circle_activity": circle_activity[:5],  # Limit to 5 items
            "upcoming_sprints": upcoming_sprints[:3],  # Limit to 3 items
            "app_url": "https://upsprint.io/app",
            "unsubscribe_url": "https://upsprint.io/settings/notifications"
        }
        
        html_content = self.render_template("daily_digest.html", context)
        
        return self.send_email(
            to=[recipient],
            subject=f"UpSprint.io daily digest: {digest_date}",
            html_content=html_content,
            tags=["daily-digest", "ultradia"]
        )
    
    def send_welcome_email(
        self,
        recipient: EmailRecipient,
        first_name: Optional[str] = None,
        referral_link: Optional[str] = None,
    ) -> Dict[str, Any]:
        """
        Send the open-beta welcome email (founder voice, from Peter).

        Args:
            recipient: Email recipient.
            first_name: Personalized greeting name. Falls back to the recipient
                name, then a friendly default.
            referral_link: The user's permanent personal invite link. Falls back
                to the bare site URL if a code couldn't be resolved.

        Returns:
            API response.
        """
        first = (first_name or "").strip() or "there"
        link = (referral_link or "https://upsprint.io").strip()
        unsubscribe_url = "https://upsprint.io/settings/notifications"
        context = {
            "first_name": first,
            "referral_link": link,
            "app_url": "https://upsprint.io/app",
            "unsubscribe_url": unsubscribe_url,
        }

        html_content = self.render_template("welcome.html", context)
        text_content = f"""Hi {first},

Welcome to UpSprint.io. I'm Pete. I built this thing, and I wanted to say hi myself.

WHY I BUILT IT

I've spent 28 years coaching and consulting, mostly with small business owners. Different people, different businesses, same wall every single time. It was never really about strategy or talent. It came down to one thing: could they focus and actually execute. And almost all of them were trying to do it alone. Head down, grinding away in isolation. That's the part that gets people.

So I built UpSprint.io to fix that. Your Circle is the people who expect you to show up. A Room is where you sprint live. Real focus, alongside other people, on a rhythm your brain already likes. 75 minutes of work, then 15 minutes of recovery.

WHAT I WANT YOU TO GET OUT OF IT (AND HOW TO START)

Here's the whole thing. Choose the work that matters, protect time to focus, and keep moving. Your first 7 days are free, with no card required. OneDay membership stays free.

Three steps. That's it.

1. Choose a Commitment: one action that moves you toward your Objective.
2. Start your personal timer. Focus on the Commitment, then take a real break before you begin again.
3. Want company? Add or join a coworking Room.

After your 7-day trial, choose a subscription at $29/month or $265/year to continue. No payment is taken unless you subscribe. Your trial includes Google Calendar and Google Tasks integrations, an AI coach, and progress tracking. OneDay membership remains free.

Don't go and try to do six sprints on day one. Start with two. That's three solid hours, and honestly most weeks that'll get you further than ten scattered ones. Then just show up again tomorrow. The streak builds itself. With Pro, connect Google Tasks and your Commitments drop right into your Sprints.

One honest thing. We're in Open Beta. UpSprint.io is young, and I'm building it the slow way, one user at a time. That's exactly why you being here matters: you're not just early, you're helping shape what this becomes. The single biggest way to help? Bring the people you'd actually want in the room with you. Your invite link is just below.

Open UpSprint.io and choose your first Commitment: https://upsprint.io/app

HELP BUILD THE BETA. BRING YOUR PEOPLE (AND GET FREE MONTHS).

UpSprint.io grows one invite at a time, and in Open Beta that's exactly how it should be. Get 10 people you invite to join, and I'll hand you a free month of Pro. Keep going and your membership basically pays for itself. You can watch your progress under Profile & Stats.

Your personal invite link: {link}

If this is working for you, do me a favor. Send your link to somebody who keeps putting off the work they actually care about.

That's it for now. Pick tomorrow's first Commitment and use your personal timer. You can add Pro Rooms and more whenever you want.

Pete

Peter Moulton
Founder, UpSprint.io

---
You're getting this because you signed up for UpSprint.io.
Manage email preferences: {unsubscribe_url}
© 2026 1691 Inc.
"""

        return self.send_email(
            to=[recipient],
            subject="Welcome to UpSprint.io - Let's talk you through it",
            html_content=html_content,
            text_content=text_content,
            tags=["welcome", "ultradia"],
            from_email="peter@upsprint.io",
            from_name="Pete (UpSprint.io)",
            bcc=[WELCOME_EMAIL_BCC] if WELCOME_EMAIL_BCC else None,
        )
    
    def send_circle_invite(
        self,
        recipient: EmailRecipient,
        inviter_name: str,
        circle_name: str,
        invite_link: str
    ) -> Dict[str, Any]:
        """
        Send circle invitation email.
        
        Args:
            recipient: Email recipient
            inviter_name: Name of person sending invite
            circle_name: Name of the circle
            invite_link: Link to accept invitation
            
        Returns:
            API response
        """
        context = {
            "user_name": recipient.name,
            "inviter_name": inviter_name,
            "circle_name": circle_name,
            "invite_link": invite_link
        }
        
        html_content = self.render_template("circle_invite.html", context)
        
        return self.send_email(
            to=[recipient],
            subject=f"{inviter_name} invited you to join {circle_name} on UpSprint.io",
            html_content=html_content,
            tags=["circle-invite", "ultradia"]
        )

    def send_user_daily_recap(
        self,
        recipient: EmailRecipient,
        recap_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Send enhanced daily performance recap to a user.
        
        Args:
            recipient: Email recipient
            recap_data: Dictionary containing all recap data
            
        Returns:
            API response
        """
        # Generate personalized greeting
        hour = recap_data.get("hour", 17)
        if hour < 12:
            greeting = f"Good morning, {recipient.name}!"
        elif hour < 17:
            greeting = f"Good afternoon, {recipient.name}!"
        else:
            greeting = f"Good evening, {recipient.name}!"
        
        # Generate score message
        completion_rate = recap_data.get("completion_rate", 0)
        if completion_rate >= 90:
            score_message = "Strong day. That's how you build a real week."
        elif completion_rate >= 70:
            score_message = "Solid. Show up the same way tomorrow."
        elif completion_rate >= 50:
            score_message = "You got work done. More volume next time."
        else:
            score_message = "The data is the data. Use it to plan tomorrow better."
        
        # Daily quotes
        quotes = [
            ("The secret of getting ahead is getting started.", "Mark Twain"),
            ("Done is better than perfect.", "Sheryl Sandberg"),
            ("Discipline is the bridge between goals and accomplishment.", "Jim Rohn"),
            ("Success is the sum of small efforts repeated day in and day out.", "Robert Collier"),
            ("Your future is created by what you do today, not tomorrow.", "Robert Kiyosaki"),
        ]
        import random
        quote, author = random.choice(quotes)
        
        context = {
            "user_name": recipient.name,
            "date": recap_data.get("date", ""),
            "greeting_message": greeting,
            "completion_rate": completion_rate,
            "score_message": score_message,
            "current_streak": recap_data.get("current_streak", 0),
            "sprints_completed": recap_data.get("sprints_completed", 0),
            "commitments_completed": recap_data.get("commitments_completed", 0),
            "total_commitments": recap_data.get("total_commitments", 0),
            "focus_hours": recap_data.get("focus_hours", 0),
            "revenue_items": recap_data.get("revenue_items", 0),
            "circle_avg_rate": recap_data.get("circle_avg_rate", 0),
            "platform_avg_rate": recap_data.get("platform_avg_rate", 0),
            "platform_percentile": recap_data.get("platform_percentile"),
            "execution_items": recap_data.get("execution_items", []),
            "circle_activity": recap_data.get("circle_activity", []),
            "tomorrow_commitments": recap_data.get("tomorrow_commitments", []),
            "daily_quote": quote,
            "quote_author": author,
            "app_url": "https://upsprint.io/app",
            "settings_url": "https://upsprint.io/settings"
        }
        
        html_content = self.render_template("user_daily_recap.html", context)
        
        return self.send_email(
            to=[recipient],
            subject=f"Your recap for {recap_data.get('date', '')}: {completion_rate}% execution",
            html_content=html_content,
            tags=["daily-recap", "ultradia"]
        )

    def send_coach_weekly_recap(
        self,
        recipient: EmailRecipient,
        recap_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Send weekly client summary to a coach.
        
        Args:
            recipient: Email recipient (coach)
            recap_data: Dictionary containing all recap data
            
        Returns:
            API response
        """
        context = {
            "coach_name": recipient.name,
            "week_range": recap_data.get("week_range", ""),
            "total_clients": recap_data.get("total_clients", 0),
            "active_clients": recap_data.get("active_clients", 0),
            "avg_completion": recap_data.get("avg_completion", 0),
            "total_sprints": recap_data.get("total_sprints", 0),
            "week_activity": recap_data.get("week_activity", []),
            "needs_attention": recap_data.get("needs_attention", []),
            "top_performers": recap_data.get("top_performers", []),
            "all_clients": recap_data.get("all_clients", []),
            "action_items": recap_data.get("action_items", []),
            "dashboard_url": "https://upsprint.io/coach/dashboard",
            "settings_url": "https://upsprint.io/coach/settings"
        }
        
        html_content = self.render_template("coach_weekly_recap.html", context)
        
        return self.send_email(
            to=[recipient],
            subject=f"Weekly Client Recap - {recap_data.get('week_range', '')}",
            html_content=html_content,
            tags=["coach-weekly", "ultradia"]
        )

    def send_sprint_reminder(
        self,
        recipient: EmailRecipient,
        reminder_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Send sprint reminder email to a user.
        
        Args:
            recipient: Email recipient
            reminder_data: Dictionary containing reminder data
            
        Returns:
            API response
        """
        # Generate greeting based on time of day
        hour = reminder_data.get("hour", 9)
        if hour < 12:
            greeting = "Good morning"
        elif hour < 17:
            greeting = "Good afternoon"
        else:
            greeting = "Good evening"
        
        # Generate message based on context
        sprints_today = reminder_data.get("sprints_today", 0)
        if sprints_today == 0:
            message = "Your first sprint of the day. Name the thing that matters most and get in."
        elif sprints_today < 3:
            message = f"You've run {sprints_today} sprint{'s' if sprints_today > 1 else ''} today. Time for another one."
        elif sprints_today < 5:
            message = f"{sprints_today} sprints in. The next one is where consistency compounds."
        else:
            message = f"{sprints_today} sprints done. One more closes out a strong day."
        
        # Daily quotes
        quotes = [
            ("The secret of getting ahead is getting started.", "Mark Twain"),
            ("Done is better than perfect.", "Sheryl Sandberg"),
            ("Discipline is the bridge between goals and accomplishment.", "Jim Rohn"),
            ("Success is the sum of small efforts repeated day in and day out.", "Robert Collier"),
            ("Your future is created by what you do today, not tomorrow.", "Robert Kiyosaki"),
            ("Focus on being productive instead of busy.", "Tim Ferriss"),
            ("The way to get started is to quit talking and begin doing.", "Walt Disney"),
        ]
        import random
        quote, author = random.choice(quotes)
        
        context = {
            "user_name": recipient.name,
            "greeting": greeting,
            "message": message,
            "sprints_today": sprints_today,
            "sprints_remaining": max(0, 6 - sprints_today),
            "current_streak": reminder_data.get("current_streak", 0),
            "pending_commitments": reminder_data.get("pending_commitments", [])[:5],
            "daily_quote": quote,
            "quote_author": author,
            "app_url": "https://upsprint.io/app",
            "unsubscribe_url": "https://upsprint.io/settings/notifications"
        }
        
        html_content = self.render_template("sprint_reminder.html", context)
        
        return self.send_email(
            to=[recipient],
            subject=f"Next sprint: {6 - sprints_today} left today",
            html_content=html_content,
            tags=["sprint-reminder", "ultradia"]
        )

    def send_milestone_celebration(
        self,
        recipient: EmailRecipient,
        milestone_data: Dict[str, Any]
    ) -> Dict[str, Any]:
        """
        Send milestone celebration email.
        
        Args:
            recipient: Email recipient
            milestone_data: Dictionary containing milestone info
            
        Returns:
            API response
        """
        milestone = milestone_data.get("milestone", 10)
        
        # Milestone-specific messaging
        milestones_config = {
            10: ("🌟", "10 sprints.", "You showed up 10 times. That's how it starts."),
            25: ("🔥", "25 sprints.", "A quarter-century of focused work. The rhythm is real now."),
            50: ("🏆", "50 sprints.", "Half a hundred. You've put in serious time."),
            100: ("👑", "100 sprints.", "100 focused blocks. That's not a habit anymore. That's who you are."),
            250: ("💎", "250 sprints.", "Two hundred and fifty. You've built something most people only talk about."),
            500: ("🌟", "500 sprints.", "Five hundred. At this point, you're proof of concept."),
        }
        
        emoji, title, message = milestones_config.get(milestone, ("🎉", "Milestone Achieved!", f"You've completed {milestone} sprints!"))
        
        html_content = f"""
        <html>
        <body style="font-family: 'Georgia', serif; padding: 0; margin: 0; background-color: #faf9f7;">
            <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
                <div style="text-align: center; margin-bottom: 30px;">
                    <span style="font-size: 60px;">{emoji}</span>
                    <h1 style="color: #C5A059; font-size: 28px; margin: 20px 0 10px 0;">{title}</h1>
                    <p style="color: #0F0F0F; font-size: 18px;">{milestone} Sprints Completed</p>
                </div>
                
                <div style="background: white; border-radius: 16px; padding: 30px; box-shadow: 0 2px 10px rgba(0,0,0,0.05); text-align: center;">
                    <p style="color: #0F0F0F; font-size: 16px; line-height: 1.6;">
                        Congratulations, <strong>{recipient.name}</strong>!
                    </p>
                    
                    <p style="color: #6B7280; font-size: 16px; line-height: 1.6;">
                        {message}
                    </p>
                    
                    <div style="margin: 30px 0;">
                        <a href="https://upsprint.io/app"
                           style="display: inline-block; background: #C5A059; color: white; padding: 14px 30px; border-radius: 50px; text-decoration: none; font-weight: bold;">
                            Back to work
                        </a>
                    </div>
                </div>
                
                <div style="text-align: center; margin-top: 30px; color: #9CA3AF; font-size: 12px;">
                    <p style="color:#C15E5F;">© 2026 UpSprint.io. All rights reserved.</p>
                </div>
            </div>
        </body>
        </html>
        """
        
        return self.send_email(
            to=[recipient],
            subject=f"{emoji} {title} - {milestone} Sprints!",
            html_content=html_content,
            tags=["milestone", "celebration", "ultradia"]
        )


# Singleton instance
_email_service = None

def get_email_service() -> BrevoEmailService:
    """Get singleton email service instance."""
    global _email_service
    if _email_service is None:
        _email_service = BrevoEmailService()
    return _email_service
