# Email service module for UpSprint.io
from .service import BrevoEmailService, EmailRecipient, get_email_service
from .admin_alerts import (
    notify_admin_new_signup,
    schedule_admin_new_signup,
    notify_admin_paid_conversion,
    schedule_admin_paid_conversion,
    notify_admin_coaching_client_request,
    schedule_admin_coaching_client_request,
)

__all__ = [
    "BrevoEmailService",
    "EmailRecipient",
    "get_email_service",
    "notify_admin_new_signup",
    "schedule_admin_new_signup",
    "notify_admin_paid_conversion",
    "schedule_admin_paid_conversion",
    "notify_admin_coaching_client_request",
    "schedule_admin_coaching_client_request",
]
