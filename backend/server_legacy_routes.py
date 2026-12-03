from services.rate_limit import check_rate_limit
from services.commitment_priority import google_task_priority, normalize_priority


async def _maybe_send_welcome_email(user_id: str, email: str, name: str = "") -> None:
    """Send the one-time welcome email to a brand-new user, idempotently.

    Thin wrapper around the shared sender (emails/welcome_sender.py) so every
    signup path — including routes/magic_link.py, which can't import this exec'd
    module — uses identical reserve-before-send + personalization logic.
    """
    from emails.welcome_sender import maybe_send_welcome_email
    await maybe_send_welcome_email(db, user_id, email, name)


def _schedule_admin_login_alert(
    email: str,
    source: str,
    name: Optional[str] = None,
    phone: Optional[str] = None,
    experience: str = "upsprint",
) -> None:
    """Keep owner SMS failures isolated from every authentication response."""
    try:
        from services.admin_login_alerts import schedule_admin_login_alert
        schedule_admin_login_alert(
            email,
            source,
            name=name,
            phone=phone,
            experience=experience,
        )
    except Exception:
        logger.exception("Admin login SMS scheduling failed (non-fatal)")


def _login_experience(request: Request) -> str:
    from services.admin_login_alerts import login_experience_from_request
    return login_experience_from_request(request)


@api_router.post("/auth/register")
async def register_user(data: UserRegister, request: Request, response: Response):
    """Register a new user with email/password.

    DISABLED: this created accounts for any email with no proof of ownership
    (pre-account hijacking, case-variant copies of admin/owner emails, and
    domain-gated promo codes). The frontend no longer calls it; sign-up goes
    through Google, magic link, team invite, or paid checkout instead. Set
    ALLOW_PASSWORD_REGISTRATION=true only together with email verification.
    """
    if os.environ.get("ALLOW_PASSWORD_REGISTRATION", "").strip().lower() not in {"1", "true", "yes"}:
        raise HTTPException(
            status_code=410,
            detail="Password sign-up is no longer available. Sign up with Google or an email link.",
        )
    data.email = str(data.email).strip().lower()
    # Check if email exists (case-insensitive: Peter@x.com and peter@x.com are the same person)
    existing = await db.users.find_one(
        {"email": {"$regex": f"^{re.escape(data.email)}$", "$options": "i"}}, {"_id": 0, "user_id": 1}
    )
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")
    
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    password_hash = hash_password(data.password)
    
    # Generate unique referral code for this user
    referral_code = secrets.token_urlsafe(8)
    
    # Acquisition source + referral attribution. The referral REWARD is handled
    # idempotently by referral_service AFTER the user exists (link_referral
    # below), which also stamps referred_by. Here we only classify the source.
    referred_by = None
    from services.referral_service import link_referral
    from services.attribution import build_attribution
    attribution = build_attribution(
        utm=getattr(data, "utm", None),
        landing_page=getattr(data, "landing_page", None),
        cta=getattr(data, "cta", None),
        has_referral=bool(data.referral_code),
    )
    
    user_doc = {
        "user_id": user_id,
        "email": data.email,
        "name": data.name,
        "picture": None,
        "auth_type": "email",
        "password_hash": password_hash,
        "subscription_tier": "free",
        "subscription_status": "active",
        "signup_access_type": "free",
        "referral_code": referral_code,
        "referrals_count": 0,
        "invitations_remaining": 12,
        "referred_by": referred_by,
        "pro_credits_months": 0,
        **attribution,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.users.insert_one(user_doc)

    # Idempotently attribute this signup to its referrer (counts + reward).
    try:
        await link_referral(db, data.referral_code, user_id, data.email)
    except Exception as e:
        logger.error(f"referral link failed for {user_id}: {e}")

    # Notify admins of the new signup (production-only, best-effort).
    try:
        from emails import schedule_admin_new_signup
        schedule_admin_new_signup(user_doc, "email_register")
    except Exception as e:
        logger.error(f"Admin signup alert scheduling failed for {user_id}: {e}")

    # Send the one-time welcome email (idempotent, best-effort).
    await _maybe_send_welcome_email(user_id, data.email, data.name or "")
    
    # Circle matching is an explicit choice after the first Done Sprint.
    
    # Create JWT token
    token = create_jwt_token(user_id, data.email)
    from services.browser_session_recovery import set_recovery_cookie
    set_recovery_cookie(response, token, decode_jwt_token)
    _schedule_admin_login_alert(
        data.email,
        "email_register",
        name=data.name,
        phone=user_doc.get("phone"),
        experience=_login_experience(request),
    )
    
    return {
        "user_id": user_id,
        "email": data.email,
        "name": data.name,
        "token": token,
        "subscription_tier": "free",
        "subscription_status": "active",
        "referral_code": referral_code
    }

@api_router.post("/auth/login")
async def login_user(data: UserLogin, response: Response, request: Request):
    """Login with email/password"""
    user_doc = await db.users.find_one({"email": data.email}, {"_id": 0})
    
    # Get IP and user agent for logging
    client_ip = request.headers.get("X-Forwarded-For", request.client.host if request.client else "unknown")
    user_agent = request.headers.get("User-Agent", "unknown")
    
    if not user_doc or user_doc.get("auth_type") != "email":
        # Log failed login attempt
        await db.failed_logins.insert_one({
            "email": data.email,
            "reason": "user_not_found" if not user_doc else "wrong_auth_type",
            "ip_address": client_ip,
            "user_agent": user_agent,
            "timestamp": datetime.now(timezone.utc)
        })
        raise HTTPException(status_code=401, detail="Invalid credentials")
    
    if not verify_password(data.password, user_doc.get("password_hash", "")):
        # Log failed login attempt
        await db.failed_logins.insert_one({
            "email": data.email,
            "reason": "wrong_password",
            "ip_address": client_ip,
            "user_agent": user_agent,
            "timestamp": datetime.now(timezone.utc)
        })
        raise HTTPException(status_code=401, detail="Invalid credentials")
    
    # Update last_login
    await db.users.update_one(
        {"user_id": user_doc["user_id"]},
        {"$set": {"last_login": datetime.now(timezone.utc)}}
    )
    
    # Create JWT token
    token = create_jwt_token(user_doc["user_id"], user_doc["email"])
    
    from services.browser_session_recovery import set_recovery_cookie
    set_recovery_cookie(response, token, decode_jwt_token)
    _schedule_admin_login_alert(
        user_doc["email"],
        "email_password",
        name=user_doc.get("name"),
        phone=user_doc.get("phone"),
        experience=_login_experience(request),
    )
    
    return {
        "user_id": user_doc["user_id"],
        "email": user_doc["email"],
        "name": user_doc["name"],
        "picture": user_doc.get("picture"),
        "token": token,
        "subscription_tier": user_doc.get("subscription_tier", "free")
    }

# Callback and session-return origins must pass the shared exact-origin policy.
@api_router.post("/auth/handoff")
async def exchange_auth_handoff(request: Request):
    from services.auth_handoff import consume_session, PRIVATE_HEADERS
    from fastapi.responses import JSONResponse
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid sign-in request", headers=PRIVATE_HEADERS)
    if not isinstance(body, dict):
        raise HTTPException(status_code=400, detail="Invalid sign-in request", headers=PRIVATE_HEADERS)
    result = await consume_session(db, body.get("code"), request.headers.get("origin"))
    response = JSONResponse(result, headers=PRIVATE_HEADERS)
    from services.browser_session_recovery import set_recovery_cookie
    set_recovery_cookie(response, result["token"], decode_jwt_token)
    return response


@api_router.post("/auth/recover")
async def recover_browser_session(request: Request):
    from services.browser_session_recovery import recover_browser_session as recover
    from services.auth_handoff import PRIVATE_HEADERS
    from fastapi.responses import JSONResponse
    return JSONResponse(await recover(request, db, decode_jwt_token), headers=PRIVATE_HEADERS)


@api_router.post("/auth/session")
async def exchange_session(request: Request, response: Response):
    """Exchange session_id for user data and set session cookie (Google OAuth)"""
    try:
        body = await request.json()
        session_id = body.get("session_id")
        
        if not session_id:
            raise HTTPException(status_code=400, detail="session_id required")
        
        # The Emergent Auth session exchange has been retired. This endpoint
        # no longer has a valid auth backend; always return 401.
        raise HTTPException(status_code=401, detail="Invalid session")
        
        # Acquisition attribution carried by the frontend (localStorage) through
        # the OAuth round-trip and posted alongside session_id.
        utm = body.get("utm") if isinstance(body.get("utm"), dict) else None
        referral_code_in = body.get("referral_code")
        from services.referral_service import generate_referral_code, link_referral
        from services.attribution import build_attribution

        # Check if user exists, create if not
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        existing_user = await db.users.find_one({"email": session_data["email"]}, {"_id": 0})

        if existing_user:
            user_id = existing_user["user_id"]
            # Update user info; backfill a referral code for legacy users missing one.
            update_fields = {
                "name": session_data.get("name", existing_user.get("name", "")),
                "picture": session_data.get("picture", existing_user.get("picture", "")),
            }
            if not existing_user.get("referral_code"):
                update_fields["referral_code"] = generate_referral_code()
            await db.users.update_one({"user_id": user_id}, {"$set": update_fields})
        else:
            # Create new user
            attribution = build_attribution(utm=utm, has_referral=bool(referral_code_in))
            new_user = {
                "user_id": user_id,
                "email": session_data["email"],
                "name": session_data.get("name", ""),
                "picture": session_data.get("picture", ""),
                "auth_type": "google",
                "subscription_tier": "free",
                "subscription_status": "active",
                "signup_access_type": "free",
                "referral_code": generate_referral_code(),
                "referrals_count": 0,
                "referred_by": None,
                "pro_credits_months": 0,
                **attribution,
                "created_at": datetime.now(timezone.utc).isoformat()
            }
            await db.users.insert_one(new_user)

            # Notify admins of the new signup (production-only, best-effort).
            try:
                from emails import schedule_admin_new_signup
                schedule_admin_new_signup(new_user, "emergent_session")
            except Exception as e:
                logger.error(f"Admin signup alert scheduling failed for {user_id}: {e}")

            # Idempotently attribute this signup to its referrer (counts + reward).
            try:
                await link_referral(db, referral_code_in, user_id, session_data["email"])
            except Exception as e:
                logger.error(f"referral link failed for {user_id}: {e}")

            # Send the one-time welcome email (idempotent, best-effort).
            await _maybe_send_welcome_email(user_id, session_data["email"], session_data.get("name", ""))
        
        # Store session
        session_token = session_data["session_token"]
        expires_at = datetime.now(timezone.utc) + timedelta(days=7)
        
        await db.user_sessions.update_one(
            {"user_id": user_id},
            {
                "$set": {
                    "user_id": user_id,
                    "session_token": session_token,
                    "expires_at": expires_at.isoformat(),
                    "created_at": datetime.now(timezone.utc).isoformat()
                }
            },
            upsert=True
        )
        
        # Set httpOnly cookie
        response.set_cookie(
            key="session_token",
            value=session_token,
            httponly=True,
            secure=True,
            samesite="none",
            path="/",
            max_age=7 * 24 * 60 * 60
        )
        
        # Generate JWT token for API calls
        token_data = {
            "user_id": user_id,
            "email": session_data["email"],
            "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRATION_DAYS)
        }
        jwt_token = jwt.encode(token_data, JWT_SECRET, algorithm=JWT_ALGORITHM)
        from services.browser_session_recovery import set_recovery_cookie
        set_recovery_cookie(response, jwt_token, decode_jwt_token)
        
        # Return user data with token
        user_doc = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        return {
            "token": jwt_token,
            "user_id": user_doc["user_id"],
            "email": user_doc["email"],
            "name": user_doc["name"],
            "picture": user_doc.get("picture"),
            "subscription_tier": user_doc.get("subscription_tier", "free")
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Session exchange error: {e}")
        raise HTTPException(status_code=500, detail="Authentication failed")

def _permanent_access_tier(user: dict) -> Optional[str]:
    """Return the tier granted by an explicit legacy permanent-access marker."""
    if user.get("is_permanent_pro"):
        return "pro"
    tier = user.get("subscription_tier")
    if user.get("is_permanent_member") and tier in {"pro", "coaching"}:
        return tier
    return None


@api_router.get("/auth/me", response_model=UserResponse)
async def get_current_user(request: Request, response: Response):
    """Get current authenticated user"""
    response.headers["Cache-Control"] = "no-store"
    try:
        user = await get_user_from_request(request)
    except HTTPException as exc:
        # Existing Bearer/database sessions keep their identity precedence.
        # Only this check can read the JWT cookie, never general write routes.
        if exc.status_code != 401 or request.headers.get("authorization"):
            raise
        from services.browser_session_recovery import cookie_session_user
        user = await cookie_session_user(request, db, decode_jwt_token)
        response.headers["X-Session-Recovery"] = "required"
    from services.oneday_membership import MASTER_ACCOUNT_EMAIL, resolve_oneday_membership
    oneday_membership = await resolve_oneday_membership(user)
    user["oneday_cohort_member"] = bool(oneday_membership)
    user["oneday_role"] = oneday_membership.get("role") if oneday_membership else None
    user["oneday_staff_role"] = oneday_membership.get("staff_role") if oneday_membership else None
    user["oneday_is_mentor"] = bool(oneday_membership and oneday_membership.get("is_mentor"))
    user["oneday_is_admin"] = bool(oneday_membership and oneday_membership.get("is_admin") and not oneday_membership.get("is_mentor"))
    user["oneday_is_owner"] = str(user.get("email") or "").strip().lower() == MASTER_ACCOUNT_EMAIL
    # Check admin status from database flag or email list
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    user["is_admin"] = is_admin

    # Surface the EFFECTIVE (non-expired) student-verification status to the client.
    from models.schemas import is_verified_student
    user["student_verified"] = is_verified_student(user)
    
    # Existing trials retain full access until expiry. At that point they become
    # Free; checkout is optional and the core Commitments + timer loop remains open.
    #
    # Team members are EXCLUDED: their status mirrors the team's Stripe
    # subscription (set at join; the team lead's webhook owns billing), and a
    # stale personal trial_expires_at from before they joined must never
    # paywall a seat the team is paying for.
    sub_status = user.get("subscription_status", "active")
    trial_exp = user.get("trial_expires_at")
    permanent_tier = _permanent_access_tier(user)

    # Older admin tools stored a permanent marker without normalizing the
    # subscription status. That allowed an explicitly permanent Pro member to
    # remain "expired"/"needs_checkout" and get caught by the frontend paywall.
    # The marker is authoritative: normalize both the response and the document
    # before evaluating trial expiry.
    if permanent_tier:
        permanent_patch = {
            "subscription_status": "active",
            "subscription_tier": permanent_tier,
            "trial_expires_at": None,
            "trial_ends_at": None,
        }
        await db.users.update_one(
            {
                "user_id": user["user_id"],
                "$or": [
                    {"is_permanent_member": True},
                    {"is_permanent_pro": True},
                ],
            },
            {"$set": permanent_patch},
        )
        user.update(permanent_patch)
        sub_status = "active"
        trial_exp = None

    if sub_status in {"trialing", "needs_checkout"} and trial_exp and not user.get("team_id"):
        try:
            trial_end = datetime.fromisoformat(trial_exp.replace("Z", "+00:00"))
            expired = datetime.now(timezone.utc) > trial_end
            new_status = "expired" if expired else "trialing"
            if new_status != sub_status:
                patch = {"subscription_status": new_status}
                if expired:
                    patch["subscription_tier"] = "free"
                # Compare-and-set on the status we read: if a concurrent Stripe
                # webhook already flipped the user to "active" (payment landed),
                # this update matches nothing and we never clobber it.
                await db.users.update_one(
                    {"user_id": user["user_id"], "subscription_status": sub_status},
                    {"$set": patch},
                )
                user["subscription_status"] = new_status
                if expired:
                    user["subscription_tier"] = "free"
                sub_status = new_status
        except Exception:
            pass

    from services.fulton_grace_access import resolve_access
    user = await resolve_access(db, user, request)
    # A paid account is represented by the existing teams collection.  Only its
    # billing owner is directed through setup; invited seats are never owners.
    if user.get("team_id"):
        account = await db.teams.find_one(
            {"team_id": user["team_id"], "status": "active"}, {"_id": 0}
        )
        if account:
            from services.business_accounts import resolve_account_level
            # Legacy paid teams predate business setup. Their absence means
            # compatibility-complete, not an incomplete onboarding record.
            setup = account.get("business_setup") or {}
            legacy_business_account = "business_setup" not in account
            user["account_level"] = resolve_account_level(account)
            user["business_setup_complete"] = legacy_business_account or bool(setup.get("complete"))
            user["business_setup_required"] = (
                user.get("user_id") == account.get("team_lead_user_id")
                and not user["business_setup_complete"]
            )
            user["is_account_owner"] = user.get("user_id") == account.get("team_lead_user_id")
        else:
            user["account_level"] = "individual"
            user["business_setup_required"] = False
            user["business_setup_complete"] = False
            user["is_account_owner"] = False
    else:
        user["account_level"] = "individual"
        user["business_setup_required"] = False
        user["business_setup_complete"] = False
        user["is_account_owner"] = False

    from services.freemium import has_pro_access
    pro_access = await has_pro_access(user, db)
    user["entitlements"] = {
        "pro": pro_access,
        "commitment_daily_limit": None if pro_access else 3,
    }
    
    return UserResponse(**user)

@api_router.post("/auth/logout")
async def logout(request: Request, response: Response):
    """Logout and clear session"""
    try:
        member = await get_user_from_request(request)
        await db.presence.update_one({"user_id": member["user_id"]},
            {"$set": {"looking_for_partner": False, "looking_since": None}})
    except HTTPException as exc:
        if exc.status_code not in (401, 403):
            raise
    session_token = request.cookies.get("session_token")
    
    if session_token:
        await db.user_sessions.delete_one({"session_token": session_token})
    
    response.delete_cookie(key="session_token", path="/")
    response.delete_cookie(key="auth_token", path="/")
    return {"message": "Logged out successfully"}


@api_router.get("/auth/magic-link/{magic_token}")
async def magic_link_login_legacy(magic_token: str, request: Request):
    """One-shot magic link that bypasses Google OAuth. Validates a short-lived
    magic JWT (must contain {magic: True, user_id, exp}), then drops the real
    auth JWT into the SPA's localStorage via a tiny bootstrap HTML and redirects
    to /app. Used when GCP redirect URIs are misconfigured.
    """
    from fastapi.responses import HTMLResponse, RedirectResponse
    try:
        payload = jwt.decode(magic_token, JWT_SECRET, algorithms=[JWT_ALGORITHM], options={"require": ["exp"]})
    except jwt.PyJWTError:
        return RedirectResponse(url="/?magic_error=invalid_or_expired")
    if not payload.get("magic"):
        return RedirectResponse(url="/?magic_error=not_a_magic_token")
    user_id = payload.get("user_id")
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        return RedirectResponse(url="/?magic_error=user_not_found")

    # Legacy support links are also one-shot. A deterministic _id provides
    # uniqueness even before the background TTL index has been installed.
    import hashlib
    from pymongo.errors import DuplicateKeyError
    from services.auth_handoff import PRIVATE_HEADERS
    try:
        await db.legacy_magic_claims.insert_one({
            "_id": hashlib.sha256(magic_token.encode()).hexdigest(),
            "expires_at": datetime.fromtimestamp(payload["exp"], timezone.utc),
        })
    except DuplicateKeyError:
        return RedirectResponse(url="/?magic_error=already_used", headers=PRIVATE_HEADERS)

    real_token = jwt.encode(
        {
            "user_id": user["user_id"],
            "email": user["email"],
            "exp": datetime.now(timezone.utc) + timedelta(days=7),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    _schedule_admin_login_alert(
        user["email"],
        "legacy_magic_link",
        name=user.get("name"),
        phone=user.get("phone"),
        experience=_login_experience(request),
    )
    import json as _json
    user_payload = {
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "picture": user.get("picture"),
    }
    user_json = _json.dumps(user_payload).replace("</", "<\\/")

    from services.partner_hosts import partner_signin_attribution_html
    attribution = partner_signin_attribution_html(
        host=request.headers.get("x-forwarded-host") or request.headers.get("host", "")
    )
    html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Signing you in...</title>
<style>body{{font-family:Inter,Arial,sans-serif;background:#FDFAF4;color:#222;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;}}
.b{{text-align:center;}}.s{{color:#C5A059;letter-spacing:.2em;font-size:10px;font-weight:600;text-transform:uppercase;}}</style>
</head><body><div class="b">
<p class="s" style="color:#C15E5F;">UpSprint.io</p><h1 style="margin:8px 0;font-size:20px;">Signing you in...</h1>
</div>{attribution}<script>
(function(){{
  try {{
    localStorage.setItem('ultradia-token', '{real_token}');
    localStorage.setItem('ultradia-user', '{user_json}');
  }} catch(e) {{}}
  window.location.replace('/app');
}})();
</script></body></html>"""
    resp = HTMLResponse(content=html, headers=PRIVATE_HEADERS)
    from services.browser_session_recovery import set_recovery_cookie
    set_recovery_cookie(resp, real_token, decode_jwt_token)
    return resp


@api_router.get("/auth/dev-preview")
async def dev_preview_login(request: Request):
    """DEV-ONLY no-login preview.

    Signs the current browser in as a throwaway demo account so the logged-in
    app can be previewed without Google OAuth or an email magic link. Reuses the
    magic-link bootstrap (drops a real JWT into the SPA's localStorage, then
    redirects to /app).

    HARD-DISABLED IN PRODUCTION: the production single-port deploy serves a built
    frontend from `frontend/build`. When that directory exists we are NOT in
    development, so this endpoint returns 404 and never mints a token. In the
    Replit dev environment that build directory does not exist, so the preview
    works. This is the exact same dev/prod signal the static-serving block uses.
    """
    from fastapi.responses import HTMLResponse

    _build_dir = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "frontend", "build")
    )
    # Two independent production signals; either one disables the endpoint:
    #  - a built frontend exists (production single-port deploy), or
    #  - REPLIT_DEPLOYMENT is set (present only in published Replit deployments).
    if os.path.isdir(_build_dir) or os.environ.get("REPLIT_DEPLOYMENT"):
        raise HTTPException(status_code=404, detail="Not Found")

    # Find or lazily create the throwaway demo user. An "active" subscription
    # keeps it out of the pick-a-plan paywall gate (see the requires_checkout
    # logic in /auth/me above).
    demo_email = "demo@ultradia.dev"
    user = await db.users.find_one({"email": demo_email}, {"_id": 0})
    if not user:
        import secrets as _secrets
        user = {
            "user_id": "user_demo_preview",
            "email": demo_email,
            "name": "Demo User",
            "picture": None,
            "auth_type": "demo",
            "subscription_tier": "trial",
            "subscription_status": "active",
            "trial_expires_at": (
                datetime.now(timezone.utc) + timedelta(days=3650)
            ).isoformat(),
            "referral_code": _secrets.token_urlsafe(8),
            "referrals_count": 0,
            "invitations_remaining": 12,
            "pro_credits_months": 0,
            "created_at": datetime.now(timezone.utc).isoformat(),
        }
        await db.users.insert_one({**user})

    destination = "/app"
    if request.query_params.get("workspace") == "fulton-grace":
        from db import MONGO_URL as _demo_mongo_url
        from services.fulton_grace_demo import ensure_fulton_grace_demo, SPACE_ID
        user = await ensure_fulton_grace_demo(
            db, request.query_params.get("view", "agent"), _demo_mongo_url,
        )
        destination = f"/group-spaces/{SPACE_ID}"

    real_token = jwt.encode(
        {
            "user_id": user["user_id"],
            "email": user["email"],
            "exp": datetime.now(timezone.utc) + timedelta(days=7),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    import json as _json
    user_payload = {
        "user_id": user["user_id"],
        "email": user["email"],
        "name": user.get("name"),
        "picture": user.get("picture"),
    }
    user_json = _json.dumps(user_payload).replace("</", "<\\/")

    html = f"""<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>Opening preview...</title>
<style>body{{font-family:Roboto,Arial,sans-serif;background:#FFFFFF;color:#202124;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;}}
.b{{text-align:center;}}.s{{color:#1A73E8;letter-spacing:.2em;font-size:10px;font-weight:600;text-transform:uppercase;}}</style>
</head><body><div class="b">
<p class="s" style="color:#C15E5F;">UpSprint.io · PREVIEW</p><h1 style="margin:8px 0;font-size:20px;">Opening preview...</h1>
</div><script>
(function(){{
  try {{
    localStorage.setItem('ultradia-token', '{real_token}');
    localStorage.setItem('ultradia-user', '{user_json}');
  }} catch(e) {{}}
  window.location.replace('{destination}');
}})();
</script></body></html>"""
    # No auth cookie is set: the live backend authenticates via the Bearer token
    # (from localStorage), never the auth_token cookie. Keeps the surface small.
    return HTMLResponse(content=html, headers={"Cache-Control": "no-store", "Referrer-Policy": "no-referrer"})


# ======
# GOOGLE OAUTH ROUTES
# ======
# REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH

@api_router.get("/oauth/start/google")
async def google_login(request: Request):
    """
    Initiate Google OAuth login.
    Redirects user to Google's OAuth consent page.
    """
    import urllib.parse
    
    # Get final_destination - where to redirect user after successful OAuth
    final_destination = request.query_params.get('final_destination')
    
    from services.google_oauth_origins import request_origin, trusted_destination_origin
    server_base_url = request_origin(request)
    redirect_uri = f"{server_base_url}/api/auth/google/callback"
    if not trusted_destination_origin(final_destination):
        final_destination = server_base_url
    
    # Store final destination in session for callback
    request.session['oauth_final_destination'] = final_destination or server_base_url
    request.session['oauth_redirect_uri'] = redirect_uri
    
    print(f"DEBUG: redirect_uri = '{redirect_uri}'")
    print(f"DEBUG: final_destination = '{final_destination}'")
    
    # Generate a state token for CSRF protection
    state = secrets.token_urlsafe(32)

    link_intent_id = request.query_params.get('link_intent')
    link_intent = None
    if link_intent_id:
        link_intent = await db.google_link_intents.find_one_and_update(
            {
                "_id": link_intent_id,
                "used": False,
                "claimed_state": {"$exists": False},
                "expires_at": {"$gt": datetime.now(timezone.utc)},
            },
            {"$set": {"claimed_state": state}},
            return_document=True,
        )
        if not link_intent:
            raise HTTPException(status_code=400, detail="Google link request expired")
    
    # Store state in database (more reliable than session cookies in incognito)
    await db.oauth_states.insert_one({
        "state": state,
        "redirect_uri": redirect_uri,
        "final_destination": final_destination,
        "link_user_id": (link_intent or {}).get("user_id"),
        "link_email": (link_intent or {}).get("email"),
        "link_intent_id": link_intent_id if link_intent else None,
        "created_at": datetime.now(timezone.utc),
        "expires_at": datetime.now(timezone.utc) + timedelta(minutes=10)
    })
    
    # Also store in session as backup
    request.session['oauth_state'] = state
    request.session['oauth_redirect_uri'] = redirect_uri
    request.session['oauth_final_destination'] = final_destination
    
    # Manually construct Google OAuth URL
    # purpose=people: user is reconnecting specifically for the People feature,
    # so we request the additional Gmail + Contacts scopes incrementally.
    purpose = request.query_params.get('purpose', '')
    include_granted = request.query_params.get('include_granted_scopes', '')

    IDENTITY_SCOPE = 'openid email profile'
    FEATURE_SCOPES = {
        'calendar': 'https://www.googleapis.com/auth/calendar',
        'tasks': 'https://www.googleapis.com/auth/tasks',
        'people': (
            'https://www.googleapis.com/auth/gmail.metadata '
            'https://www.googleapis.com/auth/contacts.readonly'
        ),
    }
    # Ordinary login must not request optional Google product permissions.
    # Elevated scopes are requested only from their explicit feature connect
    # flows, preventing an unverified optional scope from blocking sign-in.
    feature_scope = FEATURE_SCOPES.get(purpose)
    scope = f"{IDENTITY_SCOPE} {feature_scope}" if feature_scope else IDENTITY_SCOPE

    google_auth_url = "https://accounts.google.com/o/oauth2/v2/auth"
    params = {
        'client_id': GOOGLE_CLIENT_ID,
        'redirect_uri': redirect_uri,
        'response_type': 'code',
        'scope': scope,
        'access_type': 'offline',
        'prompt': 'consent',
        'state': state,
    }
    # Incremental auth: always carry over already-granted scopes. Without this an
    # ordinary sign-in replaced the stored token with an identity-only one, so
    # Tasks/Calendar stopped working after every Google sign-in.
    params['include_granted_scopes'] = 'true'
    
    auth_url = f"{google_auth_url}?{urllib.parse.urlencode(params)}"
    
    response = RedirectResponse(url=auth_url)
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate, max-age=0"
    response.headers["Pragma"] = "no-cache"
    response.headers["Expires"] = "0"
    return response

@api_router.get("/auth/google/callback", include_in_schema=False)
@api_router.get("/auth/google/callback/", include_in_schema=False)
async def google_callback(request: Request, response: Response):
    """
    Handle Google OAuth callback.
    Exchange authorization code for tokens and create/update user.
    """
    
    from services.google_oauth_origins import redirect_origin as _absolute_base, callback_uri
    
    try:
        # Log incoming request for debugging
        print(f"DEBUG: OAuth callback received")
        
        # Check for Google error first
        error = request.query_params.get('error')
        if error:
            error_description = request.query_params.get('error_description', 'Unknown error')
            logger.error(f"Google OAuth error: {error} - {error_description}")
            base = _absolute_base(request, request.session.get('oauth_final_destination'))
            return RedirectResponse(url=f"{base}/auth?error={error}")
        
        # Verify state - check database first, then session as fallback
        state = request.query_params.get('state')
        
        # Try to find state in database
        state_doc = None
        if state:
            state_doc = await db.oauth_states.find_one_and_delete({
                "state": state,
                "expires_at": {"$gt": datetime.now(timezone.utc)}
            })
        
        stored_state = None
        redirect_uri = None
        final_dest = None
        
        if state_doc:
            # Found valid state in database
            stored_state = state_doc.get('state')
            redirect_uri = state_doc.get('redirect_uri')
            final_dest = state_doc.get('final_destination')
            link_user_id = state_doc.get('link_user_id')
            link_email = state_doc.get('link_email')
            link_intent_id = state_doc.get('link_intent_id')
            print(f"DEBUG: Found state in database")
        else:
            # Fallback to session
            stored_state = request.session.get('oauth_state')
            redirect_uri = request.session.get('oauth_redirect_uri')
            final_dest = request.session.get('oauth_final_destination')
            link_user_id = None
            link_email = None
            link_intent_id = None
            print(f"DEBUG: Using session state as fallback")
        
        # Always compute a SAFE absolute base for any redirect we emit
        base = _absolute_base(request, final_dest)
        
        print(f"DEBUG: state from Google: {state}")
        print(f"DEBUG: stored state: {stored_state}")
        print(f"DEBUG: safe redirect base: {base}")
        
        if not state or state != stored_state:
            logger.error(f"State mismatch: got {state}, expected {stored_state}")
            # Redirect with message — now always to a fully-qualified host (no more //auth)
            return RedirectResponse(url=f"{base}/auth?error=session_expired")
        
        # Get authorization code
        code = request.query_params.get('code')
        if not code:
            logger.error("No authorization code received")
            return RedirectResponse(url=f"{base}/auth?error=no_code")
        
        # Revalidate even persisted state from before the origin policy changed.
        redirect_uri = callback_uri(request, redirect_uri)
        
        print(f"DEBUG: callback redirect_uri = '{redirect_uri}'")
        
        # Exchange code for tokens
        import httpx
        async with httpx.AsyncClient() as client:
            token_response = await client.post(
                'https://oauth2.googleapis.com/token',
                data={
                    'client_id': GOOGLE_CLIENT_ID,
                    'client_secret': GOOGLE_CLIENT_SECRET,
                    'code': code,
                    'grant_type': 'authorization_code',
                    'redirect_uri': redirect_uri
                }
            )
            
            if token_response.status_code != 200:
                error_detail = token_response.json().get('error_description', token_response.text)
                logger.error(f"Token exchange failed: {error_detail}")
                print(f"DEBUG: Token exchange error: {error_detail}")
                return RedirectResponse(url=f"{base}/auth?error=token_exchange_failed")
            
            token_data = token_response.json()
        
        access_token = token_data.get('access_token')
        refresh_token = token_data.get('refresh_token')
        id_token = token_data.get('id_token')
        
        # Get user info
        async with httpx.AsyncClient() as client:
            userinfo_response = await client.get(
                'https://www.googleapis.com/oauth2/v2/userinfo',
                headers={'Authorization': f'Bearer {access_token}'}
            )
            
            if userinfo_response.status_code != 200:
                logger.error(f"Failed to get user info: {userinfo_response.text}")
                return RedirectResponse(url=f"{base}/auth?error=userinfo_failed")
            
            user_info = userinfo_response.json()
        
        email = user_info.get('email')
        name = user_info.get('name', '')
        picture = user_info.get('picture', '')
        google_id = user_info.get('id')
        
        if not email:
            raise HTTPException(status_code=400, detail="Email not provided by Google")

        if link_user_id:
            await db.google_link_intents.update_one(
                {
                    "_id": link_intent_id,
                    "claimed_state": state,
                    "used": False,
                },
                {"$set": {"used": True, "used_at": datetime.now(timezone.utc)}},
            )
            if email.strip().lower() != str(link_email or "").strip().lower():
                logger.warning("Google account-link email mismatch for user_id=%s", link_user_id)
                return RedirectResponse(url=f"{base}/app?google-connect=account-mismatch")
        
        # Check if user exists
        from services.fulton_grace_access import email_lookup
        existing_user = await db.users.find_one(
            {"user_id": link_user_id} if link_user_id else {"email": email_lookup(email)},
            {"_id": 0},
        )
        if link_user_id and not existing_user:
            return RedirectResponse(url=f"{base}/auth?error=account_not_found")
        
        if existing_user:
            user_id = existing_user["user_id"]
            # Update user with latest Google info and tokens
            google_update = {
                "name": name or existing_user.get("name", ""),
                "picture": picture or existing_user.get("picture", ""),
                "google_id": google_id,
                "google_access_token": access_token,
                "google_token_expires_at": (
                    datetime.now(timezone.utc)
                    + timedelta(seconds=token_data.get("expires_in", 3600))
                ).isoformat(),
                "last_login": datetime.now(timezone.utc).isoformat()
            }
            # Google only returns a refresh_token on the first consent (and when
            # prompt=consent). Never overwrite a stored refresh_token with null,
            # or Calendar/Tasks token refresh breaks for returning users.
            if refresh_token:
                google_update["google_refresh_token"] = refresh_token
            if isinstance(token_data.get("scope"), str):
                google_update["google_granted_scopes"] = token_data["scope"]
            await db.users.update_one(
                {"user_id": user_id},
                {"$set": google_update}
            )
        else:
            # Create new user
            user_id = f"user_{uuid.uuid4().hex[:12]}"
            
            referral_code = secrets.token_urlsafe(8)
            
            new_user = {
                "user_id": user_id,
                "email": email,
                "name": name,
                "picture": picture,
                "auth_type": "google",
                "google_id": google_id,
                "google_access_token": access_token,
                "google_refresh_token": refresh_token,
                "google_granted_scopes": token_data.get("scope") if isinstance(token_data.get("scope"), str) else None,
                "google_token_expires_at": (
                    datetime.now(timezone.utc)
                    + timedelta(seconds=token_data.get("expires_in", 3600))
                ).isoformat(),
                "subscription_tier": "free",
                "subscription_status": "active",
                "signup_access_type": "free",
                "referral_code": referral_code,
                "referrals_count": 0,
                "invitations_remaining": 12,
                "pro_credits_months": 0,
                "created_at": datetime.now(timezone.utc).isoformat(),
                "last_login": datetime.now(timezone.utc).isoformat()
            }
            # Source attribution. The OAuth *redirect* callback can't carry UTM
            # params (Google drops them), so this classifies as "direct"; the
            # primary SPA Google flow (/auth/session) captures real UTMs.
            try:
                from services.attribution import build_attribution as _build_attr
                new_user.update(_build_attr(has_referral=False))
            except Exception:
                new_user.setdefault("registration_source", "direct")
            await db.users.insert_one(new_user)

            # One-time welcome email (idempotent, best-effort). Guarded by the
            # reserve-before-send flag, so a returning user re-consenting to
            # Google Tasks through this callback never gets a duplicate.
            await _maybe_send_welcome_email(user_id, email, name or "")

            # Notify admins of the new signup (production-only, best-effort).
            try:
                from emails import schedule_admin_new_signup
                schedule_admin_new_signup(new_user, "google_oauth")
            except Exception as e:
                logger.error(f"Admin signup alert scheduling failed for {user_id}: {e}")
            
            # Circle matching is an explicit choice after the first Done Sprint.
            
        from services.fulton_grace_access import record_verified_login
        verified_user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        await record_verified_login(db, verified_user, user_info.get("verified_email") is True)

        # Keep the db.google_tokens store in lockstep with db.users. Newer
        # Google services (People sync, Tasks sync) read db.google_tokens
        # first; without this, a stale doc there (old/revoked refresh token)
        # shadows a fresh re-consent forever and the "Reconnect Google"
        # banner never clears. This consent is the freshest credential, so it
        # wins in BOTH stores.
        try:
            token_sync = {
                "access_token": access_token,
                "expires_at": (
                    datetime.now(timezone.utc)
                    + timedelta(seconds=token_data.get("expires_in", 3600))
                ).isoformat(),
            }
            # Google only returns refresh_token on consent — never null it out.
            if refresh_token:
                token_sync["refresh_token"] = refresh_token
            await db.google_tokens.update_one(
                {"user_id": user_id}, {"$set": token_sync}, upsert=True
            )
        except Exception as e:
            logger.error(f"google_tokens sync failed for {user_id}: {e}")

        # Create JWT token
        jwt_token = create_jwt_token(user_id, email)
        
        # Log successful Google OAuth login
        await db.login_attempts.insert_one({
            "user_id": user_id,
            "email": email,
            "auth_type": "google",
            "status": "success",
            "ip_address": request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown"),
            "user_agent": request.headers.get("user-agent", "unknown"),
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "is_new_user": not existing_user
        })
        logger.info(f"Google OAuth login successful: {email} (user_id: {user_id}, new_user: {not existing_user})")
        _schedule_admin_login_alert(
            email,
            "google_oauth",
            name=name or (existing_user or {}).get("name"),
            phone=existing_user.get("phone") if existing_user else None,
            experience=_login_experience(request),
        )
        
        # Prefer persisted state, but revalidate before returning a session token.
        final_destination = final_dest  # Already retrieved from DB at state verification step
        
        # If DB didn't have it (shouldn't happen), try session as backup
        if not final_destination or final_destination == '/':
            final_destination = request.session.get('oauth_final_destination', '')
        
        print(f"DEBUG: final_destination for redirect = '{final_destination}' (from DB final_dest='{final_dest}')")
        
        base_url = _absolute_base(request, final_destination)
        
        print(f"DEBUG: computed base_url = '{base_url}'")
        
        logger.info(f"Google OAuth success, redirecting to {base_url}/auth/callback for user {user_id}")
        from services.auth_handoff import redirect_session
        return await redirect_session(
            db, base_url, jwt_token, is_new=not existing_user,
        )
        
    except Exception as e:
        logger.error(f"Google OAuth callback error: {e}")
        
        # Log failed Google OAuth attempt
        try:
            await db.login_attempts.insert_one({
                "auth_type": "google",
                "status": "failed",
                "error": str(e),
                "ip_address": request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown"),
                "user_agent": request.headers.get("user-agent", "unknown"),
                "timestamp": datetime.now(timezone.utc).isoformat()
            })
        except:
            pass
        base_url = _absolute_base(request, request.session.get('oauth_final_destination'))
        
        return RedirectResponse(url=f"{base_url}/auth?error=google_auth_failed")


# ======
# GOOGLE TASKS API ROUTES
# ======

class GoogleTaskCreate(BaseModel):
    title: str
    notes: Optional[str] = None
    due: Optional[str] = None  # RFC 3339 timestamp

class GoogleTaskUpdate(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None
    due: Optional[str] = None
    status: Optional[str] = None  # "needsAction" or "completed"

TASKS_PERMISSION_DETAIL = "Google Tasks permission needed. Please reconnect with Google."
CALENDAR_PERMISSION_DETAIL = "Google Calendar permission needed. Please reconnect with Google."


def _google_permission_http(e, detail):
    """Turn Google's revoked/insufficient-scope refusal into a reconnect 401."""
    from services.google_scopes import is_permission_error
    return HTTPException(status_code=401, detail=detail) if is_permission_error(e) else None


async def get_google_tasks_service(user: dict):
    """Get Google Tasks service for a user"""
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build
    from google.auth.transport.requests import Request as GoogleRequest
    
    access_token = user.get("google_access_token")
    refresh_token = user.get("google_refresh_token")
    
    if not access_token:
        raise HTTPException(
            status_code=400, 
            detail="Google Tasks not connected. Please reconnect with Google."
        )
    from services.google_scopes import missing_scope
    if await missing_scope(db, user, "tasks"):
        raise HTTPException(status_code=401, detail=TASKS_PERMISSION_DETAIL)

    credentials = Credentials(
        token=access_token,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET
    )
    
    # Refresh token if expired
    if credentials.expired and credentials.refresh_token:
        try:
            credentials.refresh(GoogleRequest())
            # Update stored tokens in database
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {
                    "google_access_token": credentials.token,
                    "google_token_expires_at": datetime.now(timezone.utc).isoformat()
                }}
            )
            logger.info(f"Refreshed Google Tasks token for user {user['user_id']}")
        except Exception as e:
            logger.error(f"Failed to refresh Google Tasks token: {e}")
            raise HTTPException(
                status_code=401,
                detail="Google Tasks token expired. Please reconnect with Google."
            )
    
    service = build('tasks', 'v1', credentials=credentials)
    return service

@api_router.get("/tasks/lists")
async def get_task_lists(request: Request):
    """Get all Google Task lists for the user"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_tasks_service(user)
        results = service.tasklists().list().execute()
        task_lists = results.get('items', [])
        
        return {
            "task_lists": [
                {
                    "id": tl.get("id"),
                    "title": tl.get("title"),
                    "updated": tl.get("updated")
                }
                for tl in task_lists
            ]
        }
    except HTTPException:
        # Preserve the intentional 400 (not connected) / 401 (refresh failed)
        # so the frontend can surface the "Connect Google" CTA.
        raise
    except Exception as e:
        reconnect = _google_permission_http(e, TASKS_PERMISSION_DETAIL)
        if reconnect:
            raise reconnect
        logger.error(f"Error fetching task lists: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch task lists: {str(e)}")

@api_router.get("/tasks/lists/{list_id}/tasks")
async def get_tasks(list_id: str, request: Request):
    """Get all tasks from a specific task list"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_tasks_service(user)
        results = service.tasks().list(tasklist=list_id).execute()
        tasks = results.get('items', [])
        
        return {
            "tasks": [
                {
                    "id": t.get("id"),
                    "title": t.get("title"),
                    "notes": t.get("notes"),
                    "due": t.get("due"),
                    "status": t.get("status"),
                    "updated": t.get("updated")
                }
                for t in tasks
            ]
        }
    except HTTPException:
        # Preserve the intentional 400 (not connected) / 401 (refresh failed)
        # so the frontend can surface the "Connect Google" CTA.
        raise
    except Exception as e:
        reconnect = _google_permission_http(e, TASKS_PERMISSION_DETAIL)
        if reconnect:
            raise reconnect
        logger.error(f"Error fetching tasks: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to fetch tasks: {str(e)}")

@api_router.post("/tasks/lists/{list_id}/tasks")
async def create_task(list_id: str, task_data: GoogleTaskCreate, request: Request):
    """Create a new task in a task list"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_tasks_service(user)
        
        task_body = {"title": task_data.title}
        if task_data.notes:
            task_body["notes"] = task_data.notes
        if task_data.due:
            task_body["due"] = task_data.due
        
        result = service.tasks().insert(tasklist=list_id, body=task_body).execute()
        
        return {
            "id": result.get("id"),
            "title": result.get("title"),
            "notes": result.get("notes"),
            "due": result.get("due"),
            "status": result.get("status")
        }
    except Exception as e:
        logger.error(f"Error creating task: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create task: {str(e)}")

@api_router.put("/tasks/lists/{list_id}/tasks/{task_id}")
async def update_task(list_id: str, task_id: str, task_data: GoogleTaskUpdate, request: Request):
    """Update a task"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_tasks_service(user)
        
        # Get current task first
        current_task = service.tasks().get(tasklist=list_id, task=task_id).execute()
        
        # Update fields
        if task_data.title is not None:
            current_task["title"] = task_data.title
        if task_data.notes is not None:
            current_task["notes"] = task_data.notes
        if task_data.due is not None:
            current_task["due"] = task_data.due
        if task_data.status is not None:
            current_task["status"] = task_data.status
        
        result = service.tasks().update(tasklist=list_id, task=task_id, body=current_task).execute()
        
        return {
            "id": result.get("id"),
            "title": result.get("title"),
            "notes": result.get("notes"),
            "due": result.get("due"),
            "status": result.get("status")
        }
    except Exception as e:
        logger.error(f"Error updating task: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update task: {str(e)}")

@api_router.delete("/tasks/lists/{list_id}/tasks/{task_id}")
async def delete_task(list_id: str, task_id: str, request: Request):
    """Delete a task"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_tasks_service(user)
        service.tasks().delete(tasklist=list_id, task=task_id).execute()
        return {"message": "Task deleted successfully"}
    except Exception as e:
        logger.error(f"Error deleting task: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to delete task: {str(e)}")

@api_router.post("/commitments/{commitment_id}/sync-to-google")
async def sync_commitment_to_google(commitment_id: str, request: Request):
    """Sync an Upsprint commitment to Google Tasks."""
    user = await get_user_from_request(request)
    
    # Get the commitment
    commitment = await db.commitments.find_one(
        {"id": commitment_id, "user_id": user["user_id"]},
        {"_id": 0}
    )
    
    if not commitment:
        raise HTTPException(status_code=404, detail="Commitment not found")
    
    try:
        service = await get_google_tasks_service(user)
        
        # Get or create default task list
        task_lists = service.tasklists().list().execute()
        default_list = task_lists.get('items', [{}])[0]
        list_id = default_list.get('id', '@default')
        
        task_body = {
            "title": commitment.get("title"),
            "notes": f"[UpSprint.io] {commitment.get('description', '')}\nPriority: {commitment.get('priority', 'Med')}"
        }
        
        # If commitment already has a google_task_id, update it
        if commitment.get("google_task_id"):
            result = service.tasks().update(
                tasklist=list_id, 
                task=commitment["google_task_id"], 
                body=task_body
            ).execute()
        else:
            # Create new task
            result = service.tasks().insert(tasklist=list_id, body=task_body).execute()
            
            # Store the Google Task ID in the commitment
            await db.commitments.update_one(
                {"id": commitment_id},
                {"$set": {"google_task_id": result.get("id")}}
            )
        
        return {
            "success": True,
            "google_task_id": result.get("id"),
            "message": "Commitment synced to Google Tasks"
        }
    except Exception as e:
        logger.error(f"Error syncing to Google Tasks: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to sync: {str(e)}")


@api_router.post("/tasks/import-to-commitments")
async def import_google_tasks_to_commitments(request: Request):
    """
    Import tasks from Google Tasks as Upsprint commitments.
    This is the second half of 2-way sync.
    Optionally uses AI to classify tasks for optimal sprint assignment.
    """
    user = await get_user_from_request(request)
    body = await request.json()
    list_id = body.get("list_id", "@default")
    use_ai_classification = body.get("use_ai_classification", False)  # AI is opt-in (off by default)
    if use_ai_classification:
        # Cost guard: an AI import fans out to one model call per task.
        await check_rate_limit(user["user_id"], "tasks-import-ai", 5, 3600)
    
    try:
        service = await get_google_tasks_service(user)
        
        # Get all tasks from the specified list
        results = service.tasks().list(tasklist=list_id, showCompleted=False).execute()
        tasks = results.get('items', [])
        
        imported = []
        skipped = []
        
        for task in tasks:
            task_id = task.get("id")
            task_title = task.get("title", "").strip()
            
            # No untitled sprints/commitments: never import a nameless task as an
            # empty string. Give it a dated placeholder the user can rename.
            if not task_title:
                _today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                task_title = f"Untitled Google task \u00b7 added {_today}"
            
            # Check if this task is already linked to a commitment
            existing = await db.commitments.find_one({
                "user_id": user["user_id"],
                "google_task_id": task_id
            }, {"_id": 0})
            
            if existing:
                skipped.append({
                    "google_task_id": task_id,
                    "title": task_title,
                    "reason": "already_imported",
                    "commitment_id": existing.get("commitment_id")
                })
                continue
            
            # Check for duplicate by title (avoid re-importing synced tasks)
            title_match = await db.commitments.find_one({
                "user_id": user["user_id"],
                "title": task_title,
                "google_task_id": {"$exists": True}
            }, {"_id": 0})
            
            if title_match:
                skipped.append({
                    "google_task_id": task_id,
                    "title": task_title,
                    "reason": "duplicate_title"
                })
                continue
            
            # Create new commitment from Google Task
            commitment_id = "commit_" + uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"upsprint:google-task:{user['user_id']}:{list_id}:{task_id}",
            ).hex[:24]
            
            # Parse priority from notes if present
            notes = task.get("notes", "")
            from services.commitment_priority import google_task_priority
            priority = google_task_priority(task, "Med")
            sprint_slot = None
            cognitive_load = "medium"
            ai_classification = None
            
            if "[UpSprint.io]" in notes or "[Upsprint]" in notes or "[Ultradia]" in notes:  # legacy markers accepted
                if "Priority: high" in notes.lower():
                    priority = "high"
                elif "Priority: low" in notes.lower():
                    priority = "low"
            
            # Use AI classification if enabled
            if use_ai_classification:
                try:
                    task_description = f"{task_title} - {notes}" if notes else task_title
                    ai_classification = await classify_task(task_description)
                    
                    if ai_classification and not ai_classification.get("error"):
                        # Map AI results to commitment fields
                        sprint_slot = ai_classification.get("sprint")
                        
                        # Map cognitive capacity to priority
                        cognitive_map = {
                            "HIGH": "high",
                            "MEDIUM": "medium",
                            "LOW": "low"
                        }
                        ai_cognitive = ai_classification.get("cognitive_capacity", "MEDIUM")
                        cognitive_load = cognitive_map.get(ai_cognitive, "medium")
                        
                        # Upgrade priority if NON_NEGOTIABLE
                        if ai_classification.get("priority") == "NON_NEGOTIABLE":
                            if priority == "medium":
                                priority = "high"
                            elif priority == "low":
                                priority = "medium"
                        
                        logger.info(f"AI classified task '{task_title}' -> Sprint {sprint_slot}, {cognitive_load} cognitive")
                except Exception as ai_error:
                    logger.warning(f"AI classification failed for task '{task_title}': {ai_error}")
                    # Continue without AI classification
            
            commitment_doc = {
                "id": commitment_id,
                "commitment_id": commitment_id,
                "user_id": user["user_id"],
                "title": task_title,
                "description": notes.replace("[UpSprint.io]", "").replace("[Upsprint]", "").replace("[Ultradia]", "").strip() if notes else "",
                "priority": google_task_priority(task, normalize_priority(priority)),
                "estimated_duration": 45,
                "cognitive_load": cognitive_load,
                "sprint_slot": sprint_slot,
                "status": "pending",
                "google_task_id": task_id,
                "google_list_id": list_id,
                "imported_from_google": True,
                "ai_classified": ai_classification is not None,
                "ai_classification": ai_classification,  # Store full AI response for reference
                "created_at": datetime.now(timezone.utc).isoformat()
            }
            
            from services.commitment_allowance import create_commitment
            await create_commitment(user, commitment_doc, db)
            
            imported_item = {
                "commitment_id": commitment_id,
                "google_task_id": task_id,
                "title": task_title,
                "sprint_slot": sprint_slot,
                "priority": priority,
                "ai_classified": ai_classification is not None
            }
            
            if ai_classification and not ai_classification.get("error"):
                imported_item["ai_suggestion"] = {
                    "sprint": ai_classification.get("sprint"),
                    "sprint_name": ai_classification.get("sprint_name"),
                    "cognitive_capacity": ai_classification.get("cognitive_capacity"),
                    "confidence": ai_classification.get("confidence")
                }
            
            imported.append(imported_item)
        
        return {
            "success": True,
            "imported_count": len(imported),
            "skipped_count": len(skipped),
            "imported": imported,
            "skipped": skipped,
            "ai_classification_enabled": use_ai_classification,
            "message": f"Imported {len(imported)} tasks, skipped {len(skipped)}"
        }
        
    except HTTPException:
        # Preserve the intentional 400 (not connected) / 401 (refresh failed)
        # so the frontend can surface the "Connect Google" CTA.
        raise
    except Exception as e:
        logger.error(f"Error importing from Google Tasks: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to import: {str(e)}")


# ======
# AUTOMATIC TWO-WAY GOOGLE TASKS SYNC (opt-in)
#
# These endpoints power the live two-way sync (see services/google_tasks_sync.py).
# They deliberately use NEW paths (/tasks/sync, /tasks/sync-settings) that do NOT
# match the retired-write gate patterns in server.py, so the dead legacy direct
# CRUD endpoints (/tasks/lists/* writes, /tasks/sync-two-way) stay 410-gated.
# ======
class TasksSyncSettings(BaseModel):
    enabled: StrictBool
    list_id: Optional[StrictStr] = None
    direction: Optional[Literal["bidirectional", "push", "pull"]] = None


@api_router.get("/tasks/sync-settings")
async def get_tasks_sync_settings(request: Request):
    """Current two-way Google Tasks sync settings for the signed-in user."""
    user = await get_user_from_request(request)
    full = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    from services.google_tasks_sync import _direction
    return {
        "connected": bool(full.get("google_access_token")),
        "enabled": bool(full.get("google_tasks_sync_enabled")),
        "list_id": full.get("google_tasks_sync_list_id") or "@default",
        "direction": _direction(full),
        "last_synced_at": full.get("google_tasks_last_synced_at"),
    }


@api_router.post("/tasks/sync-settings")
async def set_tasks_sync_settings(request: Request, settings: TasksSyncSettings):
    """Enable/disable two-way sync and pick which list to sync. Enabling runs an
    immediate reconcile (first-enable backfill + pull)."""
    user = await get_user_from_request(request)
    enabled = settings.enabled
    full = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0}) or {}
    from services.google_tasks_sync import _direction
    list_id = full.get("google_tasks_sync_list_id") or "@default"
    direction = _direction(full)
    sets = {"google_tasks_sync_enabled": enabled}
    if enabled:
        list_id = (settings.list_id or "@default").strip() or "@default"
        direction = settings.direction or direction
        sets["google_tasks_sync_list_id"] = list_id
        sets["google_tasks_sync_direction"] = direction
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": sets},
    )
    result = {"enabled": enabled, "list_id": list_id}
    if enabled:
        result["direction"] = direction
    if enabled:
        from services.google_tasks_sync import reconcile
        full = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
        try:
            result["initial_sync"] = await reconcile(full)
        except Exception as e:
            logger.info(f"initial google tasks sync failed: {e}")
            result["initial_sync"] = {"status": "error"}
    return result


@api_router.post("/tasks/sync")
async def sync_tasks_now(request: Request):
    """Reconcile commitments <-> Google Tasks now. Called by the client on Focus
    load + on a light interval while open. Best-effort; never errors the client."""
    user = await get_user_from_request(request)
    from services.google_tasks_sync import reconcile, sync_enabled
    full = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not sync_enabled(full):
        return {"status": "disabled"}
    try:
        return await reconcile(full)
    except Exception as e:
        logger.info(f"google tasks reconcile error: {e}")
        return {"status": "error"}


@api_router.post("/tasks/sync-two-way")
async def sync_two_way(request: Request):
    """
    Perform full 2-way sync between Upsprint commitments and Google Tasks.
    1. Push new Upsprint commitments to Google Tasks
    2. Pull new Google Tasks to Upsprint
    3. Sync completion status both ways
    """
    user = await get_user_from_request(request)
    body = await request.json()
    list_id = body.get("list_id", "@default")
    
    try:
        service = await get_google_tasks_service(user)
        
        results = {
            "pushed_to_google": [],
            "pulled_from_google": [],
            "status_synced": [],
            "errors": []
        }
        
        # 1. Push unsynced Upsprint commitments to Google
        unsynced_commitments = await db.commitments.find({
            "user_id": user["user_id"],
            "google_task_id": {"$exists": False},
            "status": {"$ne": "completed"}
        }, {"_id": 0}).to_list(100)
        
        for commit in unsynced_commitments:
            try:
                task_body = {
                    "title": commit.get("title"),
                    "notes": f"[UpSprint.io] {commit.get('description', '')}\nPriority: {commit.get('priority', 'medium')}"
                }
                result = service.tasks().insert(tasklist=list_id, body=task_body).execute()
                
                await db.commitments.update_one(
                    {"commitment_id": commit["commitment_id"]},
                    {"$set": {
                        "google_task_id": result.get("id"),
                        "google_list_id": list_id,
                        "synced_at": datetime.now(timezone.utc).isoformat()
                    }}
                )
                
                results["pushed_to_google"].append({
                    "commitment_id": commit["commitment_id"],
                    "google_task_id": result.get("id")
                })
            except Exception as e:
                results["errors"].append({
                    "commitment_id": commit["commitment_id"],
                    "error": str(e)
                })
        
        # 2. Pull new Google Tasks
        google_tasks = service.tasks().list(tasklist=list_id, showCompleted=False).execute()
        tasks = google_tasks.get('items', [])
        
        for task in tasks:
            task_id = task.get("id")
            task_title = task.get("title", "").strip()
            
            # No untitled sprints/commitments: never import a nameless task as an
            # empty string. Give it a dated placeholder the user can rename.
            if not task_title:
                _today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
                task_title = f"Untitled Google task \u00b7 added {_today}"
            
            # Check if already linked
            existing = await db.commitments.find_one({
                "user_id": user["user_id"],
                "google_task_id": task_id
            }, {"_id": 0})
            
            if existing:
                continue
            
            # Create commitment
            commitment_id = "commit_" + uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"upsprint:google-task:{user['user_id']}:{list_id}:{task_id}",
            ).hex[:24]
            notes = task.get("notes", "")
            
            commitment_doc = {
                "commitment_id": commitment_id,
                "user_id": user["user_id"],
                "title": task_title,
                "description": notes.replace("[UpSprint.io]", "").replace("[Upsprint]", "").replace("[Ultradia]", "").strip() if notes else "",
                "priority": google_task_priority(task, "Med"),
                "estimated_duration": 45,
                "cognitive_load": "medium",
                "sprint_slot": None,
                "status": "pending",
                "google_task_id": task_id,
                "google_list_id": list_id,
                "imported_from_google": True,
                "created_at": datetime.now(timezone.utc).isoformat()
            }
            
            from services.commitment_allowance import create_commitment
            await create_commitment(user, commitment_doc, db)
            results["pulled_from_google"].append({
                "commitment_id": commitment_id,
                "google_task_id": task_id,
                "title": task_title
            })
        
        # 3. Sync completion status
        synced_commitments = await db.commitments.find({
            "user_id": user["user_id"],
            "google_task_id": {"$exists": True}
        }, {"_id": 0}).to_list(200)
        
        for commit in synced_commitments:
            try:
                google_task = service.tasks().get(
                    tasklist=commit.get("google_list_id", list_id),
                    task=commit["google_task_id"]
                ).execute()
                
                from services.commitment_priority import google_task_priority
                synced_priority = google_task_priority(google_task)
                if synced_priority is not None:
                    await db.commitments.update_one(
                        {"commitment_id": commit["commitment_id"], "user_id": user["user_id"]},
                        {"$set": {"priority": synced_priority}})
                google_completed = google_task.get("status") == "completed"
                ultradia_completed = commit.get("status") == "completed"
                
                if google_completed and not ultradia_completed:
                    # Google was completed, update Upsprint
                    await db.commitments.update_one(
                        {"commitment_id": commit["commitment_id"]},
                        {"$set": {
                            "status": "completed",
                            "completed_at": datetime.now(timezone.utc).isoformat()
                        }}
                    )
                    results["status_synced"].append({
                        "commitment_id": commit["commitment_id"],
                        "direction": "google_to_ultradia",
                        "new_status": "completed"
                    })
                elif ultradia_completed and not google_completed:
                    # Upsprint was completed, update Google
                    google_task["status"] = "completed"
                    service.tasks().update(
                        tasklist=commit.get("google_list_id", list_id),
                        task=commit["google_task_id"],
                        body=google_task
                    ).execute()
                    results["status_synced"].append({
                        "commitment_id": commit["commitment_id"],
                        "direction": "ultradia_to_google",
                        "new_status": "completed"
                    })
            except Exception as e:
                results["errors"].append({
                    "commitment_id": commit["commitment_id"],
                    "error": f"Status sync failed: {str(e)}"
                })
        
        return {
            "success": True,
            "summary": {
                "pushed_to_google": len(results["pushed_to_google"]),
                "pulled_from_google": len(results["pulled_from_google"]),
                "status_synced": len(results["status_synced"]),
                "errors": len(results["errors"])
            },
            "details": results
        }
        
    except Exception as e:
        logger.error(f"Error in 2-way sync: {e}")
        if isinstance(e, HTTPException):
            raise
        raise HTTPException(status_code=500, detail=f"Sync failed: {str(e)}")


# ======
# GOOGLE CALENDAR API ROUTES
# ======

class CalendarEventCreate(BaseModel):
    summary: str
    description: Optional[str] = None
    start_datetime: str  # ISO 8601 format
    end_datetime: str    # ISO 8601 format
    color_id: Optional[str] = None  # Google Calendar color ID

class SprintCalendarSync(BaseModel):
    sprint_ids: List[int]  # List of sprint IDs (1-6)
    week_start_date: str   # Monday of the week to sync (YYYY-MM-DD)
    timezone: str = "America/New_York"

async def get_google_calendar_service(user: dict):
    """Get Google Calendar service for a user"""
    from google.oauth2.credentials import Credentials
    from googleapiclient.discovery import build
    from google.auth.transport.requests import Request as GoogleRequest
    
    access_token = user.get("google_access_token")
    refresh_token = user.get("google_refresh_token")
    
    if not access_token:
        raise HTTPException(
            status_code=400, 
            detail="Google Calendar not connected. Please reconnect with Google."
        )
    from services.google_scopes import missing_scope
    if await missing_scope(db, user, "calendar"):
        raise HTTPException(status_code=401, detail=CALENDAR_PERMISSION_DETAIL)

    creds = Credentials(
        token=access_token,
        refresh_token=refresh_token,
        token_uri="https://oauth2.googleapis.com/token",
        client_id=GOOGLE_CLIENT_ID,
        client_secret=GOOGLE_CLIENT_SECRET
    )
    
    # Refresh token if expired
    if creds.expired and creds.refresh_token:
        try:
            creds.refresh(GoogleRequest())
            # Update stored tokens
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {
                    "google_access_token": creds.token,
                    "google_token_expires_at": datetime.now(timezone.utc).isoformat()
                }}
            )
        except Exception as e:
            raise HTTPException(
                status_code=401,
                detail="Google Calendar token expired. Please reconnect with Google."
            )
    
    return build('calendar', 'v3', credentials=creds)

@api_router.get("/calendar/status")
async def get_calendar_status(request: Request):
    """Check if Google Calendar is connected"""
    user = await get_user_from_request(request)
    has_token = bool(user.get("google_access_token"))
    if has_token:
        from services.google_scopes import missing_scope
        if await missing_scope(db, user, "calendar"):
            return {"connected": False, "needs_permission": True}
    return {"connected": has_token}


@api_router.get("/calendar/list")
async def list_calendars(request: Request):
    """List all calendars available to the user"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Get all calendars
        calendar_list = service.calendarList().list().execute()
        calendars = calendar_list.get('items', [])
        
        # Get user's calendar preferences (which calendars are enabled)
        user_prefs = user.get("calendar_preferences", {})
        enabled_calendars = user_prefs.get("enabled_calendars", None)
        
        # Format response
        result = []
        for cal in calendars:
            cal_id = cal.get('id')
            # By default, all calendars are enabled if no preferences set
            is_enabled = enabled_calendars is None or cal_id in enabled_calendars
            
            result.append({
                "id": cal_id,
                "name": cal.get('summary', 'Unnamed Calendar'),
                "description": cal.get('description', ''),
                "color": cal.get('backgroundColor', '#4285f4'),
                "primary": cal.get('primary', False),
                "access_role": cal.get('accessRole', 'reader'),
                "enabled": is_enabled
            })
        
        # Sort: primary first, then by name
        result.sort(key=lambda x: (not x['primary'], x['name'].lower()))
        
        return {"calendars": result}
        
    except HTTPException:
        raise
    except Exception as e:
        reconnect = _google_permission_http(e, CALENDAR_PERMISSION_DETAIL)
        if reconnect:
            raise reconnect
        logger.error(f"Error listing calendars: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to list calendars: {str(e)}")


class CalendarPreferencesUpdate(BaseModel):
    enabled_calendars: List[str]  # List of calendar IDs to enable


@api_router.post("/calendar/preferences")
async def update_calendar_preferences(data: CalendarPreferencesUpdate, request: Request):
    """Update user's calendar preferences (which calendars are enabled)"""
    user = await get_user_from_request(request)
    
    try:
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"calendar_preferences.enabled_calendars": data.enabled_calendars}}
        )
        
        return {
            "success": True,
            "enabled_calendars": data.enabled_calendars,
            "message": f"Calendar preferences updated. {len(data.enabled_calendars)} calendar(s) enabled."
        }
        
    except Exception as e:
        logger.error(f"Error updating calendar preferences: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to update preferences: {str(e)}")

@api_router.get("/calendar/events")
async def get_calendar_events(request: Request, time_min: Optional[str] = None, time_max: Optional[str] = None):
    """Get calendar events from Google Calendar"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        if not time_min:
            time_min = datetime.now(timezone.utc).isoformat()
        if not time_max:
            time_max = (datetime.now(timezone.utc) + timedelta(days=7)).isoformat()
        
        events_result = service.events().list(
            calendarId='primary',
            timeMin=time_min,
            timeMax=time_max,
            maxResults=100,
            singleEvents=True,
            orderBy='startTime'
        ).execute()
        
        events = events_result.get('items', [])
        return {"events": events}
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to fetch calendar events: {str(e)}")

@api_router.post("/calendar/events")
async def create_calendar_event(event: CalendarEventCreate, request: Request):
    """Create a calendar event"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        event_body = {
            'summary': event.summary,
            'description': event.description or '',
            'start': {
                'dateTime': event.start_datetime,
                'timeZone': 'UTC',
            },
            'end': {
                'dateTime': event.end_datetime,
                'timeZone': 'UTC',
            },
        }
        
        if event.color_id:
            event_body['colorId'] = event.color_id
        
        created_event = service.events().insert(
            calendarId='primary',
            body=event_body
        ).execute()
        
        return {"event": created_event}
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to create calendar event: {str(e)}")

@api_router.post("/calendar/sync-sprints")
async def sync_sprints_to_calendar(sync_data: SprintCalendarSync, request: Request):
    """Sync selected sprints to Google Calendar for a week, including assigned commitments"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Parse week start date
        week_start = datetime.strptime(sync_data.week_start_date, "%Y-%m-%d")
        
        # Sprint schedule (times in HH:MM format)
        sprint_schedule = {
            1: {"name": "Revenue Generation", "start": "08:00", "end": "09:30", "color": "9"},
            2: {"name": "Creative & Strategic", "start": "09:30", "end": "11:00", "color": "9"},
            3: {"name": "Revenue Rhythm", "start": "11:00", "end": "12:00", "color": "9"},
            4: {"name": "Administrative", "start": "12:30", "end": "14:00", "color": "7"},
            5: {"name": "Field & Development", "start": "14:00", "end": "15:00", "color": "7"},
            6: {"name": "Close Loops", "start": "15:00", "end": "16:00", "color": "7"},
        }
        
        # Fetch user's incomplete commitments grouped by sprint_slot
        commitments = await db.commitments.find(
            {"user_id": user["user_id"], "status": {"$ne": "done"}},
            {"_id": 0}
        ).to_list(1000)
        
        # Group commitments by sprint_slot
        commitments_by_sprint = {}
        for c in commitments:
            slot = c.get("sprint_slot", 4)
            if slot not in commitments_by_sprint:
                commitments_by_sprint[slot] = []
            commitments_by_sprint[slot].append(c)
        
        created_events = []
        
        # Create events for each day of the week (Mon-Fri)
        for day_offset in range(5):  # Monday to Friday
            current_day = week_start + timedelta(days=day_offset)
            day_str = current_day.strftime("%Y-%m-%d")
            
            for sprint_id in sync_data.sprint_ids:
                if sprint_id not in sprint_schedule:
                    continue
                    
                sprint = sprint_schedule[sprint_id]
                
                # Build description with commitments
                description_parts = [
                    f"UpSprint.io Focus Sprint - 75 minutes of deep work followed by 15 minutes of recovery.",
                    f"",
                    f"Sprint Type: {'Non-Negotiable' if sprint_id <= 3 else 'Flexible'}"
                ]
                
                # Add commitments assigned to this sprint
                sprint_commitments = commitments_by_sprint.get(sprint_id, [])
                if sprint_commitments:
                    description_parts.append("")
                    description_parts.append("📋 COMMITMENTS:")
                    for i, c in enumerate(sprint_commitments[:5], 1):  # Limit to 5 per sprint
                        priority = c.get("priority", "Med")
                        title = c.get("title", "Untitled")
                        description_parts.append(f"  {i}. [{priority}] {title}")
                    if len(sprint_commitments) > 5:
                        description_parts.append(f"  ... and {len(sprint_commitments) - 5} more")
                
                # Parse times
                start_time = datetime.strptime(f"{day_str} {sprint['start']}", "%Y-%m-%d %H:%M")
                end_time = datetime.strptime(f"{day_str} {sprint['end']}", "%Y-%m-%d %H:%M")
                
                event_body = {
                    'summary': f"🎯 Sprint {sprint_id}: {sprint['name']}",
                    'description': "\n".join(description_parts),
                    'start': {
                        'dateTime': start_time.isoformat(),
                        'timeZone': sync_data.timezone,
                    },
                    'end': {
                        'dateTime': end_time.isoformat(),
                        'timeZone': sync_data.timezone,
                    },
                    'colorId': sprint['color'],
                    'reminders': {
                        'useDefault': False,
                        'overrides': [
                            {'method': 'popup', 'minutes': 5},
                        ],
                    },
                }
                
                try:
                    created_event = service.events().insert(
                        calendarId='primary',
                        body=event_body
                    ).execute()
                    created_events.append({
                        "id": created_event.get('id'),
                        "sprint_id": sprint_id,
                        "date": day_str,
                        "summary": event_body['summary'],
                        "commitments_count": len(sprint_commitments)
                    })
                except Exception as e:
                    print(f"Failed to create event for sprint {sprint_id} on {day_str}: {e}")
        
        return {
            "success": True,
            "events_created": len(created_events),
            "events": created_events
        }
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to sync sprints: {str(e)}")

@api_router.delete("/calendar/events/{event_id}")
async def delete_calendar_event(event_id: str, request: Request):
    """Delete a calendar event"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        service.events().delete(calendarId='primary', eventId=event_id).execute()
        return {"success": True}
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to delete event: {str(e)}")


# ====== CALENDAR ANALYTICS & AI ENDPOINTS ======

class CalendarAnalyticsRequest(BaseModel):
    """Request for calendar analytics"""
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    include_classification: bool = True
    timezone: str = "UTC"  # User's timezone


class EventCategoryCorrection(BaseModel):
    """User correction for event category"""
    event_id: str
    category: str  # revenue, creative, relationship, administrative, development, personal


class SprintSuggestionRequest(BaseModel):
    """Request for AI sprint suggestions"""
    target_date: str  # YYYY-MM-DD
    timezone: str = "UTC"


class CreateSprintEventsRequest(BaseModel):
    """Request to create sprint events in calendar"""
    sprints: List[dict]  # List of sprint objects from suggestion
    timezone: str = "UTC"


@api_router.get("/calendar/analytics/categories")
async def get_event_categories():
    """Get available event categories for classification"""
    return {
        "categories": EVENT_CATEGORIES,
        "sprint_schedule": SPRINT_SCHEDULE
    }


@api_router.post("/calendar/analytics")
async def get_calendar_analytics(data: CalendarAnalyticsRequest, request: Request):
    """
    Analyze calendar for productivity metrics.
    
    Returns:
    - Hours scheduled vs open per day/week
    - Breakdown by category (Revenue, Relationship, Admin, etc.)
    - Productivity score
    - Percentage of time on first 3 sprints (Revenue, Creative, Relationship)
    """
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Priority: 1) User's saved timezone, 2) Request timezone, 3) Default
        user_tz = user.get("timezone") or data.timezone or "America/Chicago"
        
        logger.info(f"Calendar analytics request for {data.start_date} using timezone {user_tz} (user saved: {user.get('timezone')})")
        
        # Query using the user's timezone to get correct date boundaries
        # Google Calendar API accepts RFC3339 timestamps with timezone offset
        # By specifying the user's timezone, we ensure we get events for their local day
        try:
            import pytz
            tz = pytz.timezone(user_tz)
        except Exception as tz_error:
            logger.warning(f"Invalid timezone {user_tz}, falling back to America/Chicago: {tz_error}")
            import pytz
            tz = pytz.timezone("America/Chicago")
        
        # Parse target dates
        target_date = datetime.strptime(data.start_date, "%Y-%m-%d")
        end_target = datetime.strptime(data.end_date, "%Y-%m-%d")
        
        # Create timezone-aware start and end times for the user's local day
        # Start at midnight of the start date in user's timezone
        local_start = tz.localize(datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0))
        # End at 23:59:59 of the end date in user's timezone  
        local_end = tz.localize(datetime(end_target.year, end_target.month, end_target.day, 23, 59, 59))
        
        # Convert to RFC3339 format with timezone offset for Google API
        start_date_str = local_start.isoformat()
        end_date_str = local_end.isoformat()
        
        logger.info(f"Querying calendar from {start_date_str} to {end_date_str}")
        
        # Get user's calendar preferences (which calendars to query)
        user_prefs = user.get("calendar_preferences", {})
        enabled_calendars = user_prefs.get("enabled_calendars", None)
        
        # If no preferences, get all calendars and use them all
        if enabled_calendars is None:
            try:
                # Check cache first
                cached_calendars = get_calendar_list_cached(user["user_id"])
                if cached_calendars:
                    enabled_calendars = [cal['id'] for cal in cached_calendars]
                    calendar_colors = {
                        cal['id']: {"color": cal.get('color', '#4285f4'), "name": cal.get('name', 'Calendar')}
                        for cal in cached_calendars
                    }
                    logger.info(f"Using cached calendar list for user {user['user_id']}")
                else:
                    calendar_list = service.calendarList().list().execute()
                    enabled_calendars = [cal.get('id') for cal in calendar_list.get('items', [])]
                    # Pre-populate calendar colors from the list call (optimization)
                    calendar_colors = {
                        cal.get('id'): {
                            "color": cal.get('backgroundColor', '#4285f4'),
                            "name": cal.get('summary', 'Calendar')
                        }
                        for cal in calendar_list.get('items', [])
                    }
                    # Cache for future requests
                    set_calendar_list_cached(user["user_id"], [
                        {"id": cal.get('id'), "color": cal.get('backgroundColor', '#4285f4'), "name": cal.get('summary', 'Calendar')}
                        for cal in calendar_list.get('items', [])
                    ])
            except Exception as cal_err:
                logger.warning(f"Failed to list calendars, using primary only: {cal_err}")
                enabled_calendars = ['primary']
                calendar_colors = {'primary': {"color": "#4285f4", "name": "Primary"}}
        else:
            # Get calendar colors in one batch call if we have preferences
            try:
                calendar_list = service.calendarList().list().execute()
                calendar_colors = {
                    cal.get('id'): {
                        "color": cal.get('backgroundColor', '#4285f4'),
                        "name": cal.get('summary', 'Calendar')
                    }
                    for cal in calendar_list.get('items', [])
                    if cal.get('id') in enabled_calendars
                }
            except Exception:
                calendar_colors = {cal_id: {"color": "#4285f4", "name": "Calendar"} for cal_id in enabled_calendars}
        
        # Fetch events from all enabled calendars (optimized - no separate color fetch per calendar)
        all_events = []
        
        for cal_id in enabled_calendars:
            try:
                events_result = service.events().list(
                    calendarId=cal_id,
                    timeMin=start_date_str,
                    timeMax=end_date_str,
                    maxResults=200,
                    singleEvents=True,
                    orderBy='startTime',
                    timeZone=user_tz
                ).execute()
                
                cal_events = events_result.get('items', [])
                cal_info = calendar_colors.get(cal_id, {"color": "#4285f4", "name": "Calendar"})
                
                # Tag each event with its source calendar
                for event in cal_events:
                    event['calendar_id'] = cal_id
                    event['calendar_name'] = cal_info['name']
                    event['calendar_color'] = cal_info['color']
                
                all_events.extend(cal_events)
                logger.info(f"Fetched {len(cal_events)} events from calendar {cal_id}")
                
            except Exception as e:
                logger.warning(f"Failed to fetch events from calendar {cal_id}: {e}")
                continue
        
        # Sort all events by start time
        all_events.sort(key=lambda x: x.get('start', {}).get('dateTime', x.get('start', {}).get('date', '')))
        
        events = all_events
        logger.info(f"Total: {len(events)} events for {data.start_date} from {len(enabled_calendars)} calendar(s)")
        
        # Get user's saved category corrections
        user_data = await db.users.find_one({"user_id": user["user_id"]})
        user_corrections = user_data.get("event_category_corrections", {}) if user_data else {}
        
        # Use basic classification (fast) or AI classification
        if data.include_classification and events:
            # Use basic keyword classification for speed
            events = _basic_classify_events(events, user_corrections)
        
        # Parse dates for analysis
        start_date = datetime.strptime(data.start_date, "%Y-%m-%d")
        end_date = datetime.strptime(data.end_date, "%Y-%m-%d")
        
        # Analyze time distribution
        analytics = analyze_calendar_time(events, start_date, end_date)
        
        # Add event details for display - include calendar info
        analytics["events"] = [
            {
                "id": e.get("id"),
                "title": e.get("summary", "Untitled"),
                "start": e.get("start", {}).get("dateTime") or e.get("start", {}).get("date"),
                "end": e.get("end", {}).get("dateTime") or e.get("end", {}).get("date"),
                "category": e.get("category", "administrative"),
                "ai_confidence": e.get("ai_confidence", 0),
                "user_corrected": e.get("user_corrected", False),
                "calendar_id": e.get("calendar_id", "primary"),
                "calendar_name": e.get("calendar_name", "Primary"),
                "calendar_color": e.get("calendar_color", "#4285f4")
            }
            for e in events
        ]
        
        # Add the queried date range and calendar info for reference
        analytics["queried_date"] = data.start_date
        analytics["calendars_queried"] = len(enabled_calendars)
        analytics["calendar_colors"] = calendar_colors
        
        return analytics
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Calendar analytics error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to analyze calendar: {str(e)}")


def _basic_classify_events(events: list, user_corrections: dict = None) -> list:
    """Fast keyword-based classification without AI"""
    
    # Hashtag categories - check description first (highest priority)
    hashtag_categories = {
        "#revenue": "revenue",
        "#creative": "creative", 
        "#relationship": "relationship",
        "#admin": "administrative",
        "#development": "development",
        "#personal": "personal"
    }
    
    keywords = {
        "revenue": ["sales", "client", "customer", "deal", "pitch", "demo", "proposal", "invoice", "payment", "contract", "prospect"],
        "creative": ["strategy", "planning", "brainstorm", "design", "product", "roadmap", "vision", "creative", "writing"],
        "relationship": ["1:1", "1-1", "one on one", "team", "sync", "standup", "all hands", "networking", "coffee", "lunch", "catch up", "check in"],
        "administrative": ["email", "admin", "status", "update", "review", "weekly", "daily", "meeting", "call"],
        "development": ["training", "course", "learn", "conference", "workshop", "webinar", "reading", "study"],
        "personal": ["doctor", "dentist", "personal", "errand", "appointment", "break", "lunch", "gym", "workout"]
    }
    
    for event in events:
        # Check user corrections first
        if user_corrections and event.get('id') in user_corrections:
            event['category'] = user_corrections[event['id']]
            event['ai_confidence'] = 1.0
            event['user_corrected'] = True
            continue
        
        title = (event.get('summary', '') or '').lower()
        desc = (event.get('description', '') or '').lower()
        
        # Check for hashtag in description first (highest priority)
        matched = None
        for hashtag, category in hashtag_categories.items():
            if hashtag in desc:
                matched = category
                event['ai_confidence'] = 1.0  # High confidence for explicit hashtag
                break
        
        # If no hashtag, use keyword matching
        if not matched:
            text = f"{title} {desc}"
            matched = "administrative"  # Default
            for category, words in keywords.items():
                if any(word in text for word in words):
                    matched = category
                    break
            event['ai_confidence'] = 0.7
        
        event['category'] = matched
        event['user_corrected'] = False
    
    return events


@api_router.post("/calendar/analytics/correct-category")
async def correct_event_category(correction: EventCategoryCorrection, request: Request):
    """
    Save user's category correction for an event.
    These corrections are used to improve future AI classifications.
    """
    user = await get_user_from_request(request)
    
    if correction.category not in EVENT_CATEGORIES:
        raise HTTPException(status_code=400, detail=f"Invalid category: {correction.category}")
    
    try:
        # Save correction to user's profile
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {f"event_category_corrections.{correction.event_id}": correction.category}},
            upsert=True
        )
        
        return {
            "success": True,
            "event_id": correction.event_id,
            "category": correction.category,
            "message": "Category correction saved. Future analyses will use this."
        }
        
    except Exception as e:
        logger.error(f"Save category correction error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to save correction: {str(e)}")


@api_router.post("/calendar/suggest-sprints")
async def suggest_sprints_endpoint(data: SprintSuggestionRequest, request: Request):
    """
    Suggest optimal sprint times based on existing calendar events.
    Uses fast local algorithm instead of AI for speed.
    """
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Parse target date
        target_date = datetime.strptime(data.target_date, "%Y-%m-%d")
        
        # Priority: 1) User's saved timezone, 2) Request timezone, 3) Default
        user_tz = user.get("timezone") or data.timezone or "America/Chicago"
        try:
            import pytz
            tz = pytz.timezone(user_tz)
        except Exception as tz_error:
            logger.warning(f"Invalid timezone {user_tz}, falling back to America/Chicago: {tz_error}")
            import pytz
            tz = pytz.timezone("America/Chicago")
        
        # Create timezone-aware start and end times for the user's local day
        local_start = tz.localize(datetime(target_date.year, target_date.month, target_date.day, 0, 0, 0))
        local_end = tz.localize(datetime(target_date.year, target_date.month, target_date.day, 23, 59, 59))
        
        # Convert to RFC3339 format with timezone offset
        time_min = local_start.isoformat()
        time_max = local_end.isoformat()
        
        logger.info(f"Sprint suggestion: querying from {time_min} to {time_max}")
        
        # Get user's calendar preferences (which calendars to query)
        user_prefs = user.get("calendar_preferences", {})
        enabled_calendars = user_prefs.get("enabled_calendars", None)
        
        # If no preferences, get all calendars
        if enabled_calendars is None:
            try:
                calendar_list = service.calendarList().list().execute()
                enabled_calendars = [cal.get('id') for cal in calendar_list.get('items', [])]
            except Exception as cal_err:
                logger.warning(f"Failed to list calendars, using primary only: {cal_err}")
                enabled_calendars = ['primary']
        
        # Fetch events from all enabled calendars
        all_events = []
        for cal_id in enabled_calendars:
            try:
                events_result = service.events().list(
                    calendarId=cal_id,
                    timeMin=time_min,
                    timeMax=time_max,
                    maxResults=100,
                    singleEvents=True,
                    orderBy='startTime',
                    timeZone=user_tz
                ).execute()
                all_events.extend(events_result.get('items', []))
            except Exception as e:
                logger.warning(f"Failed to fetch events from calendar {cal_id}: {e}")
                continue
        
        events = all_events
        logger.info(f"Sprint suggestion: found {len(events)} events for {data.target_date} from {len(enabled_calendars)} calendar(s)")
        
        # Fast sprint suggestion algorithm (no AI)
        suggestions = _fast_sprint_suggestion(events, target_date, data.timezone)
        
        return suggestions
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Sprint suggestion error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to suggest sprints: {str(e)}")


def _fast_sprint_suggestion(events: list, target_date: datetime, user_timezone: str = 'UTC') -> dict:
    """Fast local sprint suggestion without AI"""
    target_str = target_date.strftime('%Y-%m-%d')
    
    # Sprint schedule
    sprint_schedule = [
        {"sprint": 1, "name": "Revenue Generation", "start": "08:00", "end": "09:30"},
        {"sprint": 2, "name": "Creative & Strategic", "start": "09:30", "end": "11:00"},
        {"sprint": 3, "name": "Revenue Rhythm", "start": "11:00", "end": "12:00"},
        {"sprint": 4, "name": "Administrative", "start": "12:30", "end": "14:00"},
        {"sprint": 5, "name": "Field & Development", "start": "14:00", "end": "15:00"},
        {"sprint": 6, "name": "Close Loops", "start": "15:00", "end": "16:00"},
    ]
    
    # Parse event times
    blocked_times = []
    for e in events:
        start_dt = e.get('start', {}).get('dateTime', '')
        end_dt = e.get('end', {}).get('dateTime', '')
        if start_dt and end_dt:
            try:
                start_time = start_dt.split('T')[1][:5] if 'T' in start_dt else '00:00'
                end_time = end_dt.split('T')[1][:5] if 'T' in end_dt else '23:59'
                blocked_times.append((start_time, end_time, e.get('summary', 'Event')))
            except:
                pass
    
    def time_to_minutes(t):
        h, m = map(int, t.split(':'))
        return h * 60 + m
    
    def times_overlap(s1, e1, s2, e2):
        return time_to_minutes(s1) < time_to_minutes(e2) and time_to_minutes(e1) > time_to_minutes(s2)
    
    suggested_sprints = []
    for sprint in sprint_schedule:
        status = "available"
        conflict = None
        
        for blocked_start, blocked_end, event_name in blocked_times:
            if times_overlap(sprint['start'], sprint['end'], blocked_start, blocked_end):
                status = "blocked"
                conflict = event_name
                break
        
        suggested_sprints.append({
            "sprint_number": sprint['sprint'],
            "sprint_name": sprint['name'],
            "suggested_start": f"{target_str}T{sprint['start']}:00",
            "suggested_end": f"{target_str}T{sprint['end']}:00",
            "status": status,
            "conflict": conflict,
            "recommendation": f"Focus on {sprint['name'].lower()} activities"
        })
    
    available_count = sum(1 for s in suggested_sprints if s['status'] == 'available')
    
    tips = []
    if available_count >= 4:
        tips.append("Great day for focused work! Protect your morning sprints.")
    elif available_count >= 2:
        tips.append("Some time blocked - prioritize your available sprints for high-value work.")
    else:
        tips.append("Heavy meeting day - consider rescheduling some events for focused work.")
    
    if any(s['status'] == 'blocked' for s in suggested_sprints[:3]):
        tips.append("Try to keep Sprints 1-3 (morning) free for revenue and creative work.")
    
    return {
        "suggested_sprints": suggested_sprints,
        "summary": {
            "sprints_available": available_count,
            "best_focus_time": "morning" if suggested_sprints[0]['status'] == 'available' else "afternoon",
            "main_conflicts": [s['conflict'] for s in suggested_sprints if s['conflict']]
        },
        "tips": tips,
        "generated_by": "fast-algorithm",
        "target_date": target_str
    }


class WeeklyAnalysisRequest(BaseModel):
    start_date: str  # YYYY-MM-DD
    end_date: str    # YYYY-MM-DD
    timezone: Optional[str] = "America/Chicago"


@api_router.post("/calendar/analyze-weekly")
async def analyze_weekly_calendar_endpoint(data: WeeklyAnalysisRequest, request: Request):
    """
    Perform deep AI analysis of user's weekly calendar using Ultradian Method.
    
    Analyzes:
    - Sprint structure and implementation
    - Cognitive recovery time
    - Time allocation by category
    - Daily patterns
    
    Returns reorganization suggestions to optimize productivity.
    """
    user = await get_user_from_request(request)
    # Cost guard: heavyweight AI calendar analysis.
    await check_rate_limit(user["user_id"], "calendar-analyze-weekly", 10, 3600)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Use user's saved timezone
        user_tz = user.get("timezone") or data.timezone or "America/Chicago"
        
        try:
            import pytz
            tz = pytz.timezone(user_tz)
        except Exception:
            import pytz
            tz = pytz.timezone("America/Chicago")
        
        # Parse dates
        start_date = datetime.strptime(data.start_date, "%Y-%m-%d")
        end_date = datetime.strptime(data.end_date, "%Y-%m-%d")
        
        # Create timezone-aware timestamps
        local_start = tz.localize(datetime(start_date.year, start_date.month, start_date.day, 0, 0, 0))
        local_end = tz.localize(datetime(end_date.year, end_date.month, end_date.day, 23, 59, 59))
        
        logger.info(f"Weekly analysis: {data.start_date} to {data.end_date} in {user_tz}")
        
        # Get user's calendar preferences
        user_prefs = user.get("calendar_preferences", {})
        enabled_calendars = user_prefs.get("enabled_calendars", None)
        
        if enabled_calendars is None:
            try:
                calendar_list = service.calendarList().list().execute()
                enabled_calendars = [cal.get('id') for cal in calendar_list.get('items', [])]
            except:
                enabled_calendars = ['primary']
        
        # Fetch events from all enabled calendars
        all_events = []
        for cal_id in enabled_calendars:
            try:
                events_result = service.events().list(
                    calendarId=cal_id,
                    timeMin=local_start.isoformat(),
                    timeMax=local_end.isoformat(),
                    maxResults=500,
                    singleEvents=True,
                    orderBy='startTime',
                    timeZone=user_tz
                ).execute()
                
                cal_events = events_result.get('items', [])
                all_events.extend(cal_events)
                
            except Exception as e:
                logger.warning(f"Failed to fetch from calendar {cal_id}: {e}")
                continue
        
        logger.info(f"Weekly analysis: fetched {len(all_events)} events from {len(enabled_calendars)} calendars")
        
        # Classify events
        user_corrections = user.get("event_category_corrections", {})
        classified_events = _basic_classify_events(all_events, user_corrections)
        
        # Perform deep analysis
        analysis = await analyze_weekly_calendar(
            events=classified_events,
            start_date=start_date,
            end_date=end_date,
            user_timezone=user_tz
        )
        
        return analysis
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Weekly analysis error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to analyze calendar: {str(e)}")


# ======
# Daily Calendar Analysis Notification (auto-run at 6am)
# ======


def _user_today_str(user: dict) -> str:
    """Today's local-date string for a user. Falls back to UTC."""
    from zoneinfo import ZoneInfo
    tz_str = user.get("timezone") or "UTC"
    try:
        return datetime.now(timezone.utc).astimezone(ZoneInfo(tz_str)).strftime("%Y-%m-%d")
    except Exception:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")


@api_router.get("/calendar/daily-analysis/today")
async def get_today_daily_analysis(request: Request):
    """Return today's auto-generated daily analysis (if any), for the dashboard card."""
    user = await get_user_from_request(request)
    today_str = _user_today_str(user)
    doc = await db.daily_analyses.find_one(
        {"user_id": user["user_id"], "date": today_str, "dismissed_at": None},
        {"_id": 0},
    )
    if not doc:
        return {"available": False}
    return {
        "available": True,
        "date": doc.get("date"),
        "analysis": doc.get("analysis"),
        "created_at": doc.get("created_at"),
    }


@api_router.post("/calendar/daily-analysis/dismiss")
async def dismiss_today_daily_analysis(request: Request):
    """Dismiss today's daily-analysis card."""
    user = await get_user_from_request(request)
    today_str = _user_today_str(user)
    await db.daily_analyses.update_one(
        {"user_id": user["user_id"], "date": today_str},
        {"$set": {"dismissed_at": datetime.now(timezone.utc).isoformat()}},
    )
    return {"ok": True}


@api_router.post("/calendar/daily-analysis/run-now")
async def run_daily_analysis_now(request: Request):
    """Manually trigger today's daily analysis for the current user (admin only)."""
    user = await get_user_from_request(request)
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin only")
    from services.auto_daily_analysis import run_daily_analysis_for_user
    stored = await run_daily_analysis_for_user(user)
    return {"stored": bool(stored)}


@api_router.post("/calendar/create-sprint-events")
async def create_sprint_events(data: CreateSprintEventsRequest, request: Request):
    """
    Create sprint events in Google Calendar based on AI suggestions.
    
    Only creates events for sprints that the user approves.
    """
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        created_events = []
        for sprint in data.sprints:
            if sprint.get('status') != 'available':
                continue  # Skip blocked sprints
                
            event_body = create_sprint_calendar_event(sprint, data.timezone)
            
            try:
                created_event = service.events().insert(
                    calendarId='primary',
                    body=event_body
                ).execute()
                
                created_events.append({
                    "id": created_event.get('id'),
                    "sprint_number": sprint['sprint_number'],
                    "sprint_name": sprint['sprint_name'],
                    "start": sprint['suggested_start'],
                    "end": sprint['suggested_end']
                })
            except Exception as e:
                logger.error(f"Failed to create sprint {sprint['sprint_number']}: {e}")
        
        return {
            "success": True,
            "events_created": len(created_events),
            "events": created_events
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Create sprint events error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to create sprint events: {str(e)}")


@api_router.get("/calendar/weekly-productivity")
async def get_weekly_productivity(request: Request, weeks_back: int = 4):
    """
    Get productivity trends over the past N weeks.
    
    Returns weekly breakdown of:
    - Time on first 3 sprints (%)
    - Revenue hours
    - Relationship hours
    - Overall productivity score
    """
    user = await get_user_from_request(request)
    # Cost guard: one AI classification call per week analyzed; clamp the
    # caller-supplied range so a single request can't fan out unbounded.
    weeks_back = max(1, min(int(weeks_back), 12))
    await check_rate_limit(user["user_id"], "calendar-weekly-productivity", 10, 3600)
    
    try:
        service = await get_google_calendar_service(user)
        
        weekly_data = []
        today = datetime.now(timezone.utc)
        
        for week in range(weeks_back):
            # Calculate week boundaries (Monday to Sunday)
            week_end = today - timedelta(days=today.weekday() + (week * 7))
            week_start = week_end - timedelta(days=6)
            
            # Fetch events for this week
            events_result = service.events().list(
                calendarId='primary',
                timeMin=week_start.replace(hour=0, minute=0).isoformat(),
                timeMax=week_end.replace(hour=23, minute=59).isoformat(),
                maxResults=200,
                singleEvents=True,
                orderBy='startTime'
            ).execute()
            
            events = events_result.get('items', [])
            
            # Classify and analyze
            if events:
                user_data = await db.users.find_one({"user_id": user["user_id"]})
                user_corrections = user_data.get("event_category_corrections", {}) if user_data else {}
                events = await classify_calendar_events(events, user_corrections)
            
            analytics = analyze_calendar_time(events, week_start, week_end)
            
            weekly_data.append({
                "week_start": week_start.strftime("%Y-%m-%d"),
                "week_end": week_end.strftime("%Y-%m-%d"),
                "week_label": f"Week of {week_start.strftime('%b %d')}",
                "productivity_score": analytics["productivity"]["score"],
                "first_3_sprints_percentage": analytics["productivity"]["first_3_sprints_percentage"],
                "revenue_hours": analytics["productivity"]["revenue_hours"],
                "relationship_hours": analytics["productivity"]["relationship_hours"],
                "total_scheduled": analytics["hours"]["scheduled_hours"],
                "utilization": analytics["hours"]["utilization_percentage"]
            })
        
        # Reverse to show oldest first
        weekly_data.reverse()
        
        return {
            "weeks": weekly_data,
            "trend": {
                "productivity_change": weekly_data[-1]["productivity_score"] - weekly_data[0]["productivity_score"] if len(weekly_data) > 1 else 0,
                "first_3_sprints_change": weekly_data[-1]["first_3_sprints_percentage"] - weekly_data[0]["first_3_sprints_percentage"] if len(weekly_data) > 1 else 0
            }
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Weekly productivity error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to get weekly productivity: {str(e)}")


class SmartScheduleRequest(BaseModel):
    date: str  # YYYY-MM-DD
    sprint_duration_minutes: int = 75
    break_duration_minutes: int = 15
    work_start_hour: int = 7  # 7 AM
    work_end_hour: int = 19  # 7 PM
    timezone: str = "UTC"
    num_sprints: int = 6

class SmartScheduleSlot(BaseModel):
    sprint_number: int
    start_time: str
    end_time: str
    is_free: bool
    conflicts_with: List[str] = []

@api_router.post("/calendar/smart-schedule")
async def get_smart_schedule(data: SmartScheduleRequest, request: Request):
    """Find free time slots for sprints based on existing calendar events"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Get the date range for the requested day
        date_obj = datetime.strptime(data.date, "%Y-%m-%d")
        time_min = date_obj.replace(hour=data.work_start_hour, minute=0, second=0)
        time_max = date_obj.replace(hour=data.work_end_hour, minute=0, second=0)
        
        # Fetch existing events for this day
        events_result = service.events().list(
            calendarId='primary',
            timeMin=time_min.isoformat() + 'Z',
            timeMax=time_max.isoformat() + 'Z',
            singleEvents=True,
            orderBy='startTime'
        ).execute()
        
        existing_events = events_result.get('items', [])
        
        # Parse existing events into busy slots
        busy_slots = []
        for event in existing_events:
            start = event.get('start', {})
            end = event.get('end', {})
            
            # Skip all-day events for now
            if 'dateTime' not in start:
                continue
                
            event_start = datetime.fromisoformat(start['dateTime'].replace('Z', '+00:00'))
            event_end = datetime.fromisoformat(end['dateTime'].replace('Z', '+00:00'))
            
            # Make naive for comparison
            if event_start.tzinfo:
                event_start = event_start.replace(tzinfo=None)
            if event_end.tzinfo:
                event_end = event_end.replace(tzinfo=None)
            
            busy_slots.append({
                'start': event_start,
                'end': event_end,
                'summary': event.get('summary', 'Busy')
            })
        
        # Find free slots for sprints
        suggested_slots = []
        sprint_duration = timedelta(minutes=data.sprint_duration_minutes)
        break_duration = timedelta(minutes=data.break_duration_minutes)
        total_block = sprint_duration + break_duration  # Sprint + break
        
        current_time = time_min
        sprint_num = 1
        
        while sprint_num <= data.num_sprints and current_time + sprint_duration <= time_max:
            slot_end = current_time + sprint_duration
            
            # Check for conflicts
            conflicts = []
            is_free = True
            
            for busy in busy_slots:
                # Check if this slot overlaps with a busy period
                if not (slot_end <= busy['start'] or current_time >= busy['end']):
                    is_free = False
                    conflicts.append(busy['summary'])
            
            if is_free:
                # This slot is free - suggest it
                suggested_slots.append({
                    'sprint_number': sprint_num,
                    'start_time': current_time.strftime("%H:%M"),
                    'end_time': slot_end.strftime("%H:%M"),
                    'start_datetime': f"{data.date}T{current_time.strftime('%H:%M')}:00",
                    'end_datetime': f"{data.date}T{slot_end.strftime('%H:%M')}:00",
                    'is_free': True,
                    'conflicts_with': []
                })
                sprint_num += 1
                current_time = slot_end + break_duration  # Add break after sprint
            else:
                # Slot has conflict - find next free time
                # Move past the conflicting events
                latest_end = current_time
                for busy in busy_slots:
                    if not (slot_end <= busy['start'] or current_time >= busy['end']):
                        if busy['end'] > latest_end:
                            latest_end = busy['end']
                
                # Add a small buffer after busy period
                current_time = latest_end + timedelta(minutes=5)
        
        # If we couldn't fit all sprints, add remaining as "no free slot"
        while sprint_num <= data.num_sprints:
            suggested_slots.append({
                'sprint_number': sprint_num,
                'start_time': None,
                'end_time': None,
                'start_datetime': None,
                'end_datetime': None,
                'is_free': False,
                'conflicts_with': ['No free slot available']
            })
            sprint_num += 1
        
        return {
            'date': data.date,
            'existing_events_count': len(existing_events),
            'existing_events': [
                {
                    'summary': e.get('summary', 'Busy'),
                    'start': e.get('start', {}).get('dateTime', e.get('start', {}).get('date')),
                    'end': e.get('end', {}).get('dateTime', e.get('end', {}).get('date'))
                }
                for e in existing_events
            ],
            'suggested_slots': suggested_slots,
            'sprints_that_fit': len([s for s in suggested_slots if s['is_free']]),
            'total_sprints_requested': data.num_sprints
        }
        
    except HTTPException:
        raise
    except Exception as e:
        print(f"Smart schedule error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to analyze calendar: {str(e)}")


class SmartSyncRequest(BaseModel):
    slots: List[dict]  # List of {sprint_number, start_datetime, end_datetime}
    timezone: str = "UTC"

@api_router.post("/calendar/smart-sync")
async def smart_sync_to_calendar(data: SmartSyncRequest, request: Request):
    """Sync sprints to specific suggested time slots (won't overwrite existing events)"""
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        sprint_names = {
            1: "Revenue Generation",
            2: "Creative & Strategic", 
            3: "Revenue Rhythm",
            4: "Administrative",
            5: "Development",
            6: "Completion"
        }
        
        # Fetch commitments for descriptions
        commitments = await db.commitments.find(
            {"user_id": user["user_id"], "status": {"$ne": "done"}},
            {"_id": 0}
        ).to_list(1000)
        
        commitments_by_sprint = {}
        for c in commitments:
            slot = c.get("sprint_slot", 4)
            if slot not in commitments_by_sprint:
                commitments_by_sprint[slot] = []
            commitments_by_sprint[slot].append(c)
        
        created_events = []
        
        for slot in data.slots:
            if not slot.get('start_datetime') or not slot.get('end_datetime'):
                continue
                
            sprint_num = slot['sprint_number']
            sprint_name = sprint_names.get(sprint_num, f"Sprint {sprint_num}")
            
            # Build description
            description_parts = [
                "UpSprint.io Focus Sprint - 75 minutes of deep work followed by 15 minutes of recovery.",
                "",
                f"Sprint Type: {'Non-Negotiable' if sprint_num <= 3 else 'Flexible'}"
            ]
            
            sprint_commitments = commitments_by_sprint.get(sprint_num, [])
            if sprint_commitments:
                description_parts.append("")
                description_parts.append("📋 COMMITMENTS:")
                for i, c in enumerate(sprint_commitments[:5], 1):
                    description_parts.append(f"  {i}. [{c.get('priority', 'Med')}] {c.get('title', 'Untitled')}")
            
            event_body = {
                'summary': f"🎯 Sprint {sprint_num}: {sprint_name}",
                'description': "\n".join(description_parts),
                'start': {
                    'dateTime': slot['start_datetime'],
                    'timeZone': data.timezone,
                },
                'end': {
                    'dateTime': slot['end_datetime'],
                    'timeZone': data.timezone,
                },
                'colorId': '9' if sprint_num <= 3 else '7',
                'reminders': {
                    'useDefault': False,
                    'overrides': [{'method': 'popup', 'minutes': 5}],
                },
            }
            
            try:
                created = service.events().insert(calendarId='primary', body=event_body).execute()
                created_events.append({
                    'id': created.get('id'),
                    'sprint_number': sprint_num,
                    'start': slot['start_datetime'],
                    'end': slot['end_datetime']
                })
            except Exception as e:
                print(f"Failed to create event for sprint {sprint_num}: {e}")
        
        return {
            'success': True,
            'events_created': len(created_events),
            'events': created_events
        }
        
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Failed to sync: {str(e)}")


# ======
# TWO-WAY CALENDAR SYNC
# ======

class TwoWaySyncRequest(BaseModel):
    date: str  # YYYY-MM-DD format
    timezone: str = "America/New_York"
    sync_direction: str = "both"  # "to_google", "from_google", "both"

class TwoWaySyncResult(BaseModel):
    success: bool
    google_events_imported: int
    sprints_exported: int
    conflicts_detected: List[Dict[str, Any]]
    blocked_slots: List[Dict[str, Any]]
    available_slots: List[Dict[str, Any]]

@api_router.post("/calendar/sync-two-way", response_model=TwoWaySyncResult)
async def two_way_calendar_sync(data: TwoWaySyncRequest, request: Request):
    """
    Two-way sync between Upsprint and Google Calendar:
    1. Import Google Calendar events to detect blocked times
    2. Export Upsprint sprints/commitments to Google Calendar
    3. Return conflicts and available sprint slots
    """
    user = await get_user_from_request(request)
    
    try:
        service = await get_google_calendar_service(user)
        
        # Parse date
        sync_date = datetime.strptime(data.date, "%Y-%m-%d")
        day_start = sync_date.replace(hour=0, minute=0, second=0)
        day_end = sync_date.replace(hour=23, minute=59, second=59)
        
        # Sprint schedule for the day
        sprint_schedule = [
            {"sprint": 1, "name": "Morning Focus", "start": "08:00", "end": "09:30", "category": "revenue"},
            {"sprint": 2, "name": "Afternoon Push", "start": "13:00", "end": "14:30", "category": "relationship"},
            {"sprint": 3, "name": "Evening Wrap", "start": "16:00", "end": "17:30", "category": "admin"},
        ]
        
        conflicts = []
        blocked_slots = []
        available_slots = []
        google_events_imported = 0
        sprints_exported = 0
        
        # ======
        # STEP 1: Import from Google Calendar
        # ======
        if data.sync_direction in ["from_google", "both"]:
            try:
                time_min = day_start.isoformat() + "Z"
                time_max = day_end.isoformat() + "Z"
                
                events_result = service.events().list(
                    calendarId='primary',
                    timeMin=time_min,
                    timeMax=time_max,
                    maxResults=50,
                    singleEvents=True,
                    orderBy='startTime'
                ).execute()
                
                google_events = events_result.get('items', [])
                google_events_imported = len(google_events)
                
                # Check each Google event against sprint slots
                for event in google_events:
                    event_start_str = event.get('start', {}).get('dateTime') or event.get('start', {}).get('date')
                    event_end_str = event.get('end', {}).get('dateTime') or event.get('end', {}).get('date')
                    event_summary = event.get('summary', 'Untitled Event')
                    
                    # Skip Upsprint-created events and legacy Upsprint-marked events.
                    if '🎯 Sprint' in event_summary or '[UpSprint.io]' in event_summary or '[Upsprint]' in event_summary or '[Ultradia]' in event_summary:
                        continue
                    
                    if event_start_str and event_end_str:
                        try:
                            # Parse event times
                            if 'T' in event_start_str:
                                event_start = datetime.fromisoformat(event_start_str.replace('Z', '+00:00'))
                                event_end = datetime.fromisoformat(event_end_str.replace('Z', '+00:00'))
                            else:
                                # All-day event
                                event_start = datetime.strptime(event_start_str, "%Y-%m-%d")
                                event_end = datetime.strptime(event_end_str, "%Y-%m-%d")
                            
                            # Make naive for comparison
                            if event_start.tzinfo:
                                event_start = event_start.replace(tzinfo=None)
                            if event_end.tzinfo:
                                event_end = event_end.replace(tzinfo=None)
                            
                            # Check overlap with each sprint
                            for sprint in sprint_schedule:
                                sprint_start = datetime.strptime(f"{data.date} {sprint['start']}", "%Y-%m-%d %H:%M")
                                sprint_end = datetime.strptime(f"{data.date} {sprint['end']}", "%Y-%m-%d %H:%M")
                                
                                # Check for overlap
                                if event_start < sprint_end and event_end > sprint_start:
                                    conflicts.append({
                                        "sprint": sprint['sprint'],
                                        "sprint_name": sprint['name'],
                                        "sprint_time": f"{sprint['start']} - {sprint['end']}",
                                        "conflicting_event": event_summary,
                                        "event_time": f"{event_start.strftime('%H:%M')} - {event_end.strftime('%H:%M')}",
                                        "google_event_id": event.get('id')
                                    })
                                    blocked_slots.append({
                                        "sprint": sprint['sprint'],
                                        "reason": f"Blocked by: {event_summary}"
                                    })
                        except Exception as parse_err:
                            logger.warning(f"Failed to parse event time: {parse_err}")
                
            except Exception as e:
                logger.error(f"Failed to import from Google Calendar: {e}")
        
        # Determine available slots (sprints without conflicts)
        blocked_sprint_nums = set(b['sprint'] for b in blocked_slots)
        for sprint in sprint_schedule:
            if sprint['sprint'] not in blocked_sprint_nums:
                available_slots.append({
                    "sprint": sprint['sprint'],
                    "name": sprint['name'],
                    "start": sprint['start'],
                    "end": sprint['end'],
                    "category": sprint['category']
                })
        
        # ======
        # STEP 2: Export to Google Calendar
        # ======
        if data.sync_direction in ["to_google", "both"]:
            # Get user's commitments for today
            commitments = await db.commitments.find(
                {
                    "user_id": user["user_id"],
                    "completed": {"$ne": True}
                },
                {"_id": 0}
            ).to_list(100)
            
            # Get completed sprints for today
            sprints_today = await db.sprints.find(
                {
                    "user_id": user["user_id"],
                    "start_time": {"$gte": day_start.isoformat(), "$lt": day_end.isoformat()}
                },
                {"_id": 0}
            ).to_list(50)
            
            # Export available sprints with commitments
            for slot in available_slots:
                sprint_num = slot['sprint']
                
                # Find commitments assigned to this sprint
                sprint_commitments = [c for c in commitments if c.get('sprint_slot') == sprint_num]
                
                if sprint_commitments:
                    # Check if we already have this event in Google Calendar
                    # Use timezone-aware RFC3339 format for API
                    try:
                        existing_events = service.events().list(
                            calendarId='primary',
                            timeMin=f"{data.date}T{slot['start']}:00Z",
                            timeMax=f"{data.date}T{slot['end']}:00Z",
                            singleEvents=True,
                            maxResults=10
                        ).execute().get('items', [])
                        # Filter for Upsprint sprint events (including legacy markers).
                        existing_events = [e for e in existing_events if '🎯 Sprint' in e.get('summary', '')]
                    except Exception as list_err:
                        logger.warning(f"Failed to check existing events: {list_err}")
                        existing_events = []
                    
                    # Skip if already exists
                    if existing_events:
                        continue
                    
                    # Build event description
                    description_parts = [
                        f"UpSprint.io Focus Sprint - 90 minutes of deep work",
                        "",
                        "📋 COMMITMENTS:"
                    ]
                    for i, c in enumerate(sprint_commitments[:5], 1):
                        category_emoji = {"revenue": "💰", "relationship": "🤝", "creative": "✨", "admin": "📋", "personal": "🏠"}.get(c.get('category', 'admin'), "📋")
                        description_parts.append(f"  {i}. {category_emoji} {c.get('title', 'Untitled')}")
                    
                    event_body = {
                        'summary': f"🎯 Sprint {sprint_num}: {slot['name']}",
                        'description': "\n".join(description_parts),
                        'start': {
                            'dateTime': f"{data.date}T{slot['start']}:00",
                            'timeZone': data.timezone,
                        },
                        'end': {
                            'dateTime': f"{data.date}T{slot['end']}:00",
                            'timeZone': data.timezone,
                        },
                        'colorId': '9' if sprint_num <= 2 else '7',
                        'reminders': {
                            'useDefault': False,
                            'overrides': [{'method': 'popup', 'minutes': 5}],
                        },
                    }
                    
                    try:
                        service.events().insert(calendarId='primary', body=event_body).execute()
                        sprints_exported += 1
                        logger.info(f"Exported Sprint {sprint_num} to Google Calendar for {data.date}")
                    except Exception as e:
                        logger.error(f"Failed to export sprint {sprint_num}: {e}")
        
        # Save sync status to user record
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {
                "last_calendar_sync": datetime.now(timezone.utc).isoformat(),
                "calendar_sync_date": data.date
            }}
        )
        
        return TwoWaySyncResult(
            success=True,
            google_events_imported=google_events_imported,
            sprints_exported=sprints_exported,
            conflicts_detected=conflicts,
            blocked_slots=blocked_slots,
            available_slots=available_slots
        )
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Two-way calendar sync failed: {e}")
        raise HTTPException(status_code=500, detail=f"Calendar sync failed: {str(e)}")

@api_router.get("/calendar/sync-status")
async def get_calendar_sync_status(request: Request, date: Optional[str] = None):
    """Get the current sync status for a specific date"""
    user = await get_user_from_request(request)
    
    if not date:
        date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    try:
        service = await get_google_calendar_service(user)
        
        # Parse date
        sync_date = datetime.strptime(date, "%Y-%m-%d")
        day_start = sync_date.replace(hour=0, minute=0, second=0)
        day_end = sync_date.replace(hour=23, minute=59, second=59)
        
        # Get Google Calendar events
        time_min = day_start.isoformat() + "Z"
        time_max = day_end.isoformat() + "Z"
        
        events_result = service.events().list(
            calendarId='primary',
            timeMin=time_min,
            timeMax=time_max,
            maxResults=50,
            singleEvents=True,
            orderBy='startTime'
        ).execute()
        
        google_events = events_result.get('items', [])
        
        # Separate Upsprint events from other events, including legacy markers.
        ultradia_events = [e for e in google_events if '🎯 Sprint' in e.get('summary', '') or '[UpSprint.io]' in e.get('summary', '') or '[Upsprint]' in e.get('summary', '') or '[Ultradia]' in e.get('summary', '')]
        other_events = [e for e in google_events if e not in ultradia_events]
        
        # Get user's commitments
        commitments = await db.commitments.find(
            {"user_id": user["user_id"], "completed": {"$ne": True}},
            {"_id": 0, "title": 1, "sprint_slot": 1, "category": 1}
        ).to_list(50)
        
        return {
            "date": date,
            "last_sync": user.get("last_calendar_sync"),
            "google_calendar_connected": True,
            "total_google_events": len(google_events),
            "ultradia_events_in_google": len(ultradia_events),
            "other_events": len(other_events),
            "pending_commitments": len(commitments),
            "events_summary": [
                {"time": e.get('start', {}).get('dateTime', ''), "title": e.get('summary', ''), "is_ultradia": e in ultradia_events}
                for e in google_events[:10]
            ]
        }
        
    except HTTPException:
        raise
    except Exception as e:
        return {
            "date": date,
            "google_calendar_connected": False,
            "error": str(e)
        }


# ======
# CIRCLE ROUTES
# ======

@api_router.post("/circles")
async def create_circle(data: CircleCreate, request: Request):
    """Create a new circle"""
    user = await get_user_from_request(request)
    
    circle = Circle(
        name=data.name,
        description=data.description,
        circle_type=data.circle_type,
        owner_id=user["user_id"],
        max_members=data.max_members,
        is_public=data.is_public
    )
    
    circle_doc = circle.model_dump()
    circle_doc["created_at"] = circle_doc["created_at"].isoformat()
    
    await db.circles.insert_one(circle_doc)
    
    # Add owner as member
    membership = CircleMembership(
        circle_id=circle.circle_id,
        user_id=user["user_id"],
        role="owner"
    )
    membership_doc = membership.model_dump()
    membership_doc["joined_at"] = membership_doc["joined_at"].isoformat()
    await db.circle_memberships.insert_one(membership_doc)
    
    # Remove MongoDB _id from response
    circle_doc.pop("_id", None)
    return {"circle_id": circle.circle_id, "invite_code": circle.invite_code, **circle_doc}

@api_router.get("/circles")
async def get_user_circles(request: Request):
    """Get all circles the user is a member of"""
    user = await get_user_from_request(request)
    
    # Get user's memberships
    memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    circle_ids = [m["circle_id"] for m in memberships]
    
    # Get circle details
    circles = await db.circles.find(
        {"circle_id": {"$in": circle_ids}, "layer_managed": {"$ne": True}},
        {"_id": 0}
    ).to_list(100)
    
    # Add membership role to each circle
    for circle in circles:
        membership = next((m for m in memberships if m["circle_id"] == circle["circle_id"]), None)
        circle["role"] = membership["role"] if membership else "member"
        
        # Get member count
        member_count = await db.circle_memberships.count_documents(
            {"circle_id": circle["circle_id"], "status": "active"}
        )
        circle["member_count"] = member_count
    
    return circles

@api_router.post("/circles/join/{invite_code}")
async def join_circle(invite_code: str, request: Request):
    """Join a circle using invite code"""
    user = await get_user_from_request(request)
    
    circle = await db.circles.find_one({"invite_code": invite_code}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Invalid invite code")
    
    # Check if already a member
    existing = await db.circle_memberships.find_one({
        "circle_id": circle["circle_id"],
        "user_id": user["user_id"]
    }, {"_id": 0})
    
    if existing and existing.get("status") == "active":
        raise HTTPException(status_code=400, detail="Already a member")
    
    # Check max members
    member_count = await db.circle_memberships.count_documents(
        {"circle_id": circle["circle_id"], "status": "active"}
    )
    if member_count >= circle.get("max_members", 10):
        raise HTTPException(status_code=400, detail="Circle is full")
    
    # Add membership
    membership = CircleMembership(
        circle_id=circle["circle_id"],
        user_id=user["user_id"],
        role="member"
    )
    membership_doc = membership.model_dump()
    membership_doc["joined_at"] = membership_doc["joined_at"].isoformat()
    
    if existing:
        await db.circle_memberships.update_one(
            {"membership_id": existing["membership_id"]},
            {"$set": {"status": "active", "joined_at": membership_doc["joined_at"]}}
        )
    else:
        await db.circle_memberships.insert_one(membership_doc)
    
    return {"message": "Joined circle successfully", "circle": circle}

@api_router.get("/circles/{circle_id}/members")
async def get_circle_members(circle_id: str, request: Request):
    """Get all members of a circle"""
    user = await get_user_from_request(request)
    
    # Check if user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all memberships
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    # Get user details for each member
    members = []
    for m in memberships:
        user_doc = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0})
        if user_doc:
            members.append({
                "user_id": user_doc["user_id"],
                "name": user_doc.get("name", ""),
                "picture": user_doc.get("picture"),
                "role": m["role"],
                "joined_at": m["joined_at"]
            })
    
    return members


@api_router.get("/circles/focus-presence")
async def get_focus_presence(request: Request):
    """Get circle members currently in focus sessions across all user's circles.
    Returns a compact response optimized for the Focus Page indicator."""
    user = await get_user_from_request(request)
    
    # Get all circles user is a member of
    user_memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0}
    ).to_list(50)
    
    circle_ids = [m["circle_id"] for m in user_memberships]
    
    if not circle_ids:
        return {"active_members": [], "total_active": 0}
    circle_ids = await db.circles.distinct("circle_id", {
        "circle_id": {"$in": circle_ids}, "layer_managed": {"$ne": True}})
    
    # Get all members from user's circles (excluding the user themselves)
    all_memberships = await db.circle_memberships.find(
        {
            "circle_id": {"$in": circle_ids},
            "user_id": {"$ne": user["user_id"]},
            "status": "active"
        },
        {"_id": 0}
    ).to_list(200)
    
    # Deduplicate by user_id (user might be in multiple circles with same people)
    unique_user_ids = list(set(m["user_id"] for m in all_memberships))
    
    today = datetime.now(timezone.utc).date().isoformat()
    
    # Check each member for active focus session
    active_members = []
    for member_user_id in unique_user_ids:
        # Get today's sprint logs for this user
        today_sprints = await db.sprint_logs.find(
            {"user_id": member_user_id, "date": today},
            {"_id": 0}
        ).to_list(10)
        
        # Check if currently in execution (active sprint started but not completed)
        for sprint in today_sprints:
            if sprint.get("started_at") and not sprint.get("completed"):
                started_at = sprint.get("started_at")
                if isinstance(started_at, str):
                    started_at = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
                
                elapsed_minutes = (datetime.now(timezone.utc) - started_at).total_seconds() / 60
                
                # Consider them "executing" if within 90 minutes of starting
                if elapsed_minutes <= 90:
                    # Get user info - use inclusion projection only (except _id)
                    user_doc = await db.users.find_one(
                        {"user_id": member_user_id}, 
                        {"_id": 0, "name": 1, "picture": 1}
                    )
                    if user_doc:
                        active_members.append({
                            "user_id": member_user_id,
                            "name": user_doc.get("name", "Member"),
                            "picture": user_doc.get("picture"),
                            "status": "Executing" if elapsed_minutes <= 75 else "Recovery",
                            "sprint_number": sprint.get("sprint_number"),
                            "minutes_in": int(elapsed_minutes)
                        })
                break
    
    return {
        "active_members": active_members[:10],  # Limit to 10 for performance
        "total_active": len(active_members),
        "updated_at": datetime.now(timezone.utc).isoformat()
    }


@api_router.get("/circles/{circle_id}/live-status")
async def get_circle_live_status(circle_id: str, request: Request):
    """Get live status of all circle members including today's progress"""
    user = await get_user_from_request(request)
    
    # Check if user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all memberships
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    today = datetime.now(timezone.utc).date().isoformat()
    
    # Get live status for each member
    members_status = []
    for m in memberships:
        user_doc = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0, "password_hash": 0})
        if not user_doc:
            continue
        
        # Get today's sprint logs for this user
        today_sprints = await db.sprint_logs.find(
            {"user_id": m["user_id"], "date": today},
            {"_id": 0}
        ).to_list(10)
        
        # Count completed sprints today
        sprints_completed_today = sum(1 for s in today_sprints if s.get("completed"))
        
        # Check if currently in a sprint (started but not completed)
        active_sprint = None
        current_status = "Idle"
        status_detail = None
        
        for sprint in today_sprints:
            if sprint.get("started_at") and not sprint.get("completed"):
                active_sprint = sprint
                # Determine if in execution or recovery phase
                started_at = sprint.get("started_at")
                if isinstance(started_at, str):
                    started_at = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
                
                elapsed_minutes = (datetime.now(timezone.utc) - started_at).total_seconds() / 60
                
                if elapsed_minutes <= 90:
                    current_status = "Executing"
                    status_detail = f"Sprint {sprint.get('sprint_number', '?')}"
                else:
                    current_status = "Recovery"
                    status_detail = "Break time"
                break
        
        # If no active sprint, check last activity
        if not active_sprint:
            last_completed = next(
                (s for s in sorted(today_sprints, key=lambda x: x.get("completed_at", ""), reverse=True) if s.get("completed")),
                None
            )
            if last_completed:
                completed_at = last_completed.get("completed_at")
                if completed_at:
                    if isinstance(completed_at, str):
                        completed_at = datetime.fromisoformat(completed_at.replace("Z", "+00:00"))
                    elapsed_since_complete = (datetime.now(timezone.utc) - completed_at).total_seconds() / 60
                    if elapsed_since_complete <= 20:
                        current_status = "Recovery"
                        status_detail = "Post-sprint break"
                    elif elapsed_since_complete <= 60:
                        current_status = "Planning"
                        status_detail = "Between sprints"
        
        # Determine if user is online (activity in last 30 minutes)
        is_online = False
        last_activity = user_doc.get("last_login")
        if today_sprints:
            # Check most recent sprint activity
            for sprint in today_sprints:
                sprint_time = sprint.get("started_at") or sprint.get("completed_at")
                if sprint_time:
                    if isinstance(sprint_time, str):
                        sprint_time = datetime.fromisoformat(sprint_time.replace("Z", "+00:00"))
                    if (datetime.now(timezone.utc) - sprint_time).total_seconds() < 1800:  # 30 minutes
                        is_online = True
                        break
        
        # Get completion rate
        total_commitments = await db.commitments.count_documents({"user_id": m["user_id"]})
        completed_commitments = await db.commitments.count_documents({"user_id": m["user_id"], "completed": True})
        completion_rate = round((completed_commitments / total_commitments * 100), 1) if total_commitments > 0 else 0
        
        # Get current streak
        sprint_logs = await db.sprint_logs.find(
            {"user_id": m["user_id"], "completed": True},
            {"_id": 0, "date": 1}
        ).sort("date", -1).to_list(30)
        
        current_streak = 0
        if sprint_logs:
            dates_with_sprints = sorted(set(log["date"] for log in sprint_logs), reverse=True)
            check_date = datetime.now(timezone.utc).date()
            for date_str in dates_with_sprints:
                log_date = datetime.strptime(date_str, "%Y-%m-%d").date()
                if log_date == check_date or log_date == check_date - timedelta(days=1):
                    current_streak += 1
                    check_date = log_date
                else:
                    break
        
        members_status.append({
            "user_id": user_doc["user_id"],
            "name": user_doc.get("name", ""),
            "picture": user_doc.get("picture"),
            "role": m["role"],
            "online": is_online,
            "status": current_status,
            "status_detail": status_detail,
            "sprints_today": sprints_completed_today,
            "completion_rate": completion_rate,
            "current_streak": current_streak
        })
    
    return {
        "circle_id": circle_id,
        "members": members_status,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }


@api_router.get("/circles/{circle_id}/daily-stats")
async def get_circle_daily_stats(circle_id: str, request: Request):
    """Get circle's daily accomplishments for real-time dashboard"""
    user = await get_user_from_request(request)
    
    # Check if user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all active members
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    member_ids = [m["user_id"] for m in memberships]
    today = datetime.now(timezone.utc).date().isoformat()
    
    # Get hourly breakdown of accomplishments
    hourly_stats = []
    for hour in range(24):
        hour_start = f"{today}T{hour:02d}:00:00"
        hour_end = f"{today}T{hour:02d}:59:59"
        
        # Count sprints completed in this hour
        sprints_in_hour = await db.sprint_logs.count_documents({
            "user_id": {"$in": member_ids},
            "date": today,
            "completed": True,
            "completed_at": {"$gte": hour_start, "$lte": hour_end}
        })
        
        # Count commitments completed in this hour
        commitments_in_hour = await db.commitments.count_documents({
            "user_id": {"$in": member_ids},
            "completed": True,
            "completed_at": {"$gte": hour_start, "$lte": hour_end}
        })
        
        hourly_stats.append({
            "hour": hour,
            "label": f"{hour:02d}:00",
            "sprints": sprints_in_hour,
            "commitments": commitments_in_hour
        })
    
    # Get today's totals
    total_sprints_today = await db.sprint_logs.count_documents({
        "user_id": {"$in": member_ids},
        "date": today,
        "completed": True
    })
    
    total_commitments_today = await db.commitments.count_documents({
        "user_id": {"$in": member_ids},
        "completed": True,
        "completed_at": {"$regex": f"^{today}"}
    })
    
    # Get individual member stats for leaderboard
    member_stats = []
    for member_id in member_ids:
        user_doc = await db.users.find_one({"user_id": member_id}, {"_id": 0, "name": 1, "picture": 1})
        if not user_doc:
            continue
            
        sprints = await db.sprint_logs.count_documents({
            "user_id": member_id,
            "date": today,
            "completed": True
        })
        
        commitments = await db.commitments.count_documents({
            "user_id": member_id,
            "completed": True,
            "completed_at": {"$regex": f"^{today}"}
        })
        
        member_stats.append({
            "user_id": member_id,
            "name": user_doc.get("name", "Unknown"),
            "picture": user_doc.get("picture"),
            "sprints_completed": sprints,
            "commitments_completed": commitments,
            "total_points": (sprints * 10) + (commitments * 5)  # Gamification
        })
    
    # Sort by total points
    member_stats.sort(key=lambda x: x["total_points"], reverse=True)
    
    return {
        "circle_id": circle_id,
        "date": today,
        "hourly_stats": hourly_stats,
        "totals": {
            "sprints": total_sprints_today,
            "commitments": total_commitments_today,
            "members_active": len([m for m in member_stats if m["sprints_completed"] > 0])
        },
        "leaderboard": member_stats[:10],  # Top 10
        "updated_at": datetime.now(timezone.utc).isoformat()
    }

@api_router.get("/circles/{circle_id}/weekly-leaderboard")
async def get_circle_weekly_leaderboard(circle_id: str, request: Request):
    """Get circle's weekly leaderboard with badges"""
    user = await get_user_from_request(request)
    
    # Check if user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all active members
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    member_ids = [m["user_id"] for m in memberships]
    
    # Calculate week start (Monday) and end (Sunday)
    today = datetime.now(timezone.utc).date()
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    
    week_start_str = week_start.isoformat()
    week_end_str = week_end.isoformat()
    
    # Get individual member stats for the week
    member_stats = []
    for member_id in member_ids:
        user_doc = await db.users.find_one({"user_id": member_id}, {"_id": 0, "name": 1, "picture": 1})
        if not user_doc:
            continue
        
        # Count sprints this week
        sprints = await db.sprint_logs.count_documents({
            "user_id": member_id,
            "date": {"$gte": week_start_str, "$lte": week_end_str},
            "completed": True
        })
        
        # Count commitments this week
        commitments = await db.commitments.count_documents({
            "user_id": member_id,
            "completed": True,
            "completed_at": {"$gte": week_start_str, "$lte": week_end_str + "T23:59:59"}
        })
        
        # Calculate streak (simplified - count consecutive days with at least 1 sprint)
        streak = 0
        check_date = today
        for i in range(30):  # Check up to 30 days back
            has_sprint = await db.sprint_logs.find_one({
                "user_id": member_id,
                "date": check_date.isoformat(),
                "completed": True
            }, {"_id": 0})
            if has_sprint:
                streak += 1
                check_date = check_date - timedelta(days=1)
            else:
                break
        
        # Count days with 6 sprints (perfect days)
        perfect_days = 0
        for day_offset in range(7):
            day = week_start + timedelta(days=day_offset)
            day_sprints = await db.sprint_logs.count_documents({
                "user_id": member_id,
                "date": day.isoformat(),
                "completed": True
            })
            if day_sprints >= 6:
                perfect_days += 1
        
        # Calculate total points
        # +10 per sprint, +5 per commitment, +2 per streak day, +15 per perfect day
        total_points = (sprints * 10) + (commitments * 5) + (streak * 2) + (perfect_days * 15)
        
        # Get badges earned (from badge collection or calculate)
        badges = []
        if sprints >= 30:
            badges.append({"icon": "🔥", "name": "Sprint Master"})
        if streak >= 7:
            badges.append({"icon": "⚡", "name": "Week Warrior"})
        if perfect_days >= 3:
            badges.append({"icon": "💎", "name": "Perfectionist"})
        if commitments >= 20:
            badges.append({"icon": "✅", "name": "Commitment King"})
        
        member_stats.append({
            "user_id": member_id,
            "name": user_doc.get("name", "Unknown"),
            "picture": user_doc.get("picture"),
            "sprints_completed": sprints,
            "commitments_completed": commitments,
            "streak": streak,
            "perfect_days": perfect_days,
            "badges": badges,
            "total_points": total_points
        })
    
    # Sort by total points
    member_stats.sort(key=lambda x: x["total_points"], reverse=True)
    
    return {
        "circle_id": circle_id,
        "week_start": week_start_str,
        "week_end": week_end_str,
        "leaderboard": member_stats,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }

@api_router.get("/profile/me")
async def get_my_profile(request: Request):
    """Get current user's profile with execution stats"""
    user = await get_user_from_request(request)
    return await get_user_profile_with_stats(user["user_id"])

@api_router.get("/profile/{user_id}")
async def get_user_profile(user_id: str, request: Request):
    """Get a user's public profile with execution stats (signed-in members only).

    Previously unauthenticated and included the user's email, so anyone could
    harvest member emails by user_id.
    """
    viewer = await get_user_from_request(request)
    profile = await get_user_profile_with_stats(user_id)
    if viewer.get("user_id") != user_id:
        profile.pop("email", None)
    return profile

@api_router.put("/profile/me")
async def update_my_profile(update: UserProfileUpdate, request: Request):
    """Update current user's profile"""
    user = await get_user_from_request(request)
    
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    if update_data:
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": update_data}
        )
    
    return await get_user_profile_with_stats(user["user_id"])

async def get_user_profile_with_stats(user_id: str) -> dict:
    """Helper to get user profile with calculated stats"""
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "password_hash": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    from services.oneday_membership import MASTER_ACCOUNT_EMAIL, resolve_oneday_membership
    oneday_membership = await resolve_oneday_membership(user)
    
    # Calculate execution statistics
    today = datetime.now(timezone.utc).date()
    
    # Total sprints completed
    total_sprints = await db.sprint_logs.count_documents({
        "user_id": user_id,
        "completed": True
    })
    sprints_completed_today = await db.sprint_logs.count_documents({
        "user_id": user_id,
        "completed": True,
        "date": today.isoformat()
    })
    
    # Total commitments
    total_commitments_created = await db.commitments.count_documents({"user_id": user_id})
    total_commitments_completed = await db.commitments.count_documents({
        "user_id": user_id,
        "completed": True
    })
    
    # Completion rate
    completion_rate = 0.0
    if total_commitments_created > 0:
        completion_rate = round((total_commitments_completed / total_commitments_created) * 100, 1)
    
    # Calculate streak (days with at least one completed sprint)
    current_streak = 0
    longest_streak = 0
    
    # Get sprint logs ordered by date
    sprint_logs = await db.sprint_logs.find(
        {"user_id": user_id, "completed": True},
        {"_id": 0, "date": 1}
    ).sort("date", -1).to_list(365)
    
    if sprint_logs:
        dates_with_sprints = sorted(set(log["date"] for log in sprint_logs), reverse=True)
        
        # Calculate current streak
        check_date = today
        for date_str in dates_with_sprints:
            log_date = datetime.strptime(date_str, "%Y-%m-%d").date()
            if log_date == check_date or log_date == check_date - timedelta(days=1):
                current_streak += 1
                check_date = log_date
            else:
                break
        
        # Calculate longest streak
        streak = 0
        prev_date = None
        for date_str in sorted(set(log["date"] for log in sprint_logs)):
            log_date = datetime.strptime(date_str, "%Y-%m-%d").date()
            if prev_date is None or log_date == prev_date + timedelta(days=1):
                streak += 1
            else:
                longest_streak = max(longest_streak, streak)
                streak = 1
            prev_date = log_date
        longest_streak = max(longest_streak, streak)
    
    # Get circle count
    circles_count = await db.circle_memberships.count_documents({
        "user_id": user_id,
        "status": "active"
    })
    
    # Get last activity
    last_log = await db.sprint_logs.find_one(
        {"user_id": user_id},
        {"_id": 0, "created_at": 1}
    )
    last_active = last_log.get("created_at") if last_log else user.get("created_at")
    
    return {
        "user_id": user_id,
        "name": user.get("name", ""),
        "email": user.get("email", ""),
        "picture": user.get("picture"),
        "bio": user.get("bio"),
        "title": user.get("title"),
        "company": user.get("company"),
        "occupation": user.get("occupation"),
        "industry": user.get("industry"),
        "chronotype": user.get("chronotype"),
        "do_not_disturb": bool(user.get("do_not_disturb")),
        "feature_guide_completed": bool(user.get("feature_guide_completed")),
        "oneday_cohort_member": bool(oneday_membership),
        "oneday_role": oneday_membership.get("role") if oneday_membership else None,
        "oneday_staff_role": oneday_membership.get("staff_role") if oneday_membership else None,
        "oneday_is_mentor": bool(oneday_membership and oneday_membership.get("is_mentor")),
        "oneday_is_admin": bool(oneday_membership and oneday_membership.get("is_admin") and not oneday_membership.get("is_mentor")),
        "oneday_is_owner": str(user.get("email") or "").strip().lower() == MASTER_ACCOUNT_EMAIL,
        "subscription_tier": user.get("subscription_tier", "free"),
        "total_sprints_completed": total_sprints,
        "sprints_completed_today": sprints_completed_today,
        "total_commitments_completed": total_commitments_completed,
        "total_commitments_created": total_commitments_created,
        "current_streak_days": current_streak,
        "longest_streak_days": longest_streak,
        "completion_rate": completion_rate,
        "circles_count": circles_count,
        "member_since": user.get("created_at"),
        "last_active": last_active
    }


def _legacy_current_streak(date_strs, today) -> int:
    """Replicate get_user_profile_with_stats current_streak exactly, from a list of
    'YYYY-MM-DD' strings (days with >=1 completed sprint)."""
    if not date_strs:
        return 0
    dates_desc = sorted(set(date_strs), reverse=True)
    current_streak = 0
    check_date = today
    for date_str in dates_desc:
        try:
            log_date = datetime.strptime(date_str, "%Y-%m-%d").date()
        except (ValueError, TypeError):
            continue
        if log_date == check_date or log_date == check_date - timedelta(days=1):
            current_streak += 1
            check_date = log_date
        else:
            break
    return current_streak


async def _batch_member_circle_stats(user_ids: list) -> dict:
    """Batch-compute {completion_rate (float, 1dp), current_streak} for many users in
    2 aggregations instead of ~7 queries per user. Matches get_user_profile_with_stats:
    completion_rate = round(completed/created*100, 1) over the `completed:True` field;
    current_streak uses the legacy consecutive-day algorithm."""
    today = datetime.now(timezone.utc).date()
    stats = {uid: {"completion_rate": 0.0, "current_streak": 0} for uid in user_ids}
    if not user_ids:
        return stats

    commit_rows = await db.commitments.aggregate([
        {"$match": {"user_id": {"$in": user_ids}}},
        {"$group": {
            "_id": "$user_id",
            "total": {"$sum": 1},
            "completed": {"$sum": {"$cond": [{"$eq": ["$completed", True]}, 1, 0]}},
        }},
    ]).to_list(len(user_ids))
    for r in commit_rows:
        total = r.get("total", 0)
        completed = r.get("completed", 0)
        if total > 0:
            stats[r["_id"]]["completion_rate"] = round((completed / total) * 100, 1)

    date_rows = await db.sprint_logs.aggregate([
        {"$match": {"user_id": {"$in": user_ids}, "completed": True}},
        {"$group": {"_id": {"u": "$user_id", "d": "$date"}}},
    ]).to_list(len(user_ids) * 400)
    dates_by_user = {}
    for r in date_rows:
        dates_by_user.setdefault(r["_id"]["u"], []).append(r["_id"]["d"])
    for uid, ds in dates_by_user.items():
        stats[uid]["current_streak"] = _legacy_current_streak(ds, today)

    return stats


# ======
# ENHANCED CIRCLE ROUTES (JOIN REQUESTS)
# ======

def _valid_circle_directory_record(circle):
    # Legacy/imported records must not take down the entire directory.
    required = ("circle_id", "owner_id", "name")
    capacity = circle.get("max_members", 12)
    valid = (
        all(isinstance(circle.get(key), str) and circle[key].strip() for key in required)
        and type(capacity) is int
        and capacity > 0
    )
    if not valid:
        logger.warning("Skipped an incomplete Circle directory record")
    return valid


@api_router.get("/circles/public")
async def list_public_circles_directory(request: Request):
    """Public (un-authenticated) circles directory for top-of-funnel social proof.
    Returns only `is_public: True` circles with safe fields (no invite_code, no member emails).
    If a valid auth token is present, each circle is enriched with `user_status` so the
    UI can swap 'Request to join' for 'Open Circle' (member) or 'Pending review' (request)."""

    # Try to identify the viewer; un-authed visitors get user=None.
    viewer = None
    try:
        viewer = await get_user_from_request(request)
    except Exception:
        viewer = None

    circles = await db.circles.find(
        {"is_public": True},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)

    # If viewer is authed, batch-fetch their memberships + pending requests once
    viewer_member_ids = set()
    viewer_pending_ids = set()
    if viewer:
        membership_cursor = db.circle_memberships.find(
            {"user_id": viewer["user_id"], "status": "active"},
            {"_id": 0, "circle_id": 1}
        )
        for m in await membership_cursor.to_list(200):
            viewer_member_ids.add(m["circle_id"])

        pending_cursor = db.circle_join_requests.find(
            {"user_id": viewer["user_id"], "status": "pending"},
            {"_id": 0, "circle_id": 1}
        )
        for r in await pending_cursor.to_list(200):
            viewer_pending_ids.add(r["circle_id"])

    result = []
    for circle in circles:
        if not _valid_circle_directory_record(circle):
            continue
        # Owner first name only (no email leak)
        owner = await db.users.find_one(
            {"user_id": circle["owner_id"]},
            {"_id": 0, "name": 1}
        )
        owner_first = ((owner or {}).get("name") or "").split(" ")[0] or "Anonymous"

        member_count = await db.circle_memberships.count_documents({
            "circle_id": circle["circle_id"],
            "status": "active"
        })

        # Sample of up to 6 member initials (no names, no emails)
        sample = await db.circle_memberships.find(
            {"circle_id": circle["circle_id"], "status": "active"},
            {"_id": 0, "user_id": 1}
        ).limit(6).to_list(6)
        initials = []
        for s in sample:
            u = await db.users.find_one({"user_id": s["user_id"]}, {"_id": 0, "name": 1})
            if u and u.get("name"):
                initials.append(u["name"][0].upper())

        # Determine viewer's relationship to this circle
        circle_id = circle["circle_id"]
        if viewer is None:
            user_status = "anonymous"
        elif circle_id in viewer_member_ids:
            user_status = "member"
        elif circle_id in viewer_pending_ids:
            user_status = "pending"
        else:
            user_status = "none"

        result.append({
            "circle_id": circle_id,
            "name": circle["name"],
            "description": circle.get("description", ""),
            "member_count": member_count,
            "max_members": circle.get("max_members", 12),
            "is_full": member_count >= circle.get("max_members", 12),
            "owner_first_name": owner_first,
            "sample_initials": initials,
            "circle_type": circle.get("circle_type", "private"),
            "created_at": circle.get("created_at"),
            "user_status": user_status,
        })

    return result


@api_router.get("/circles/discover")
async def discover_circles(request: Request):
    """Browse available circles to join (for Trial/Pro+ users)"""
    user = await get_user_from_request(request)
    
    # Check subscription tier
    tier = user.get("subscription_tier", "free")
    if tier == "free":
        raise HTTPException(
            status_code=403, 
            detail="Circles are available for Pro and Coaching tier members. Upgrade to join circles."
        )
    
    # Get all circles user is NOT a member of
    user_memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"]},
        {"_id": 0, "circle_id": 1}
    ).to_list(100)
    
    user_circle_ids = [m["circle_id"] for m in user_memberships]
    
    # Get user's pending requests
    pending_requests = await db.circle_join_requests.find(
        {"user_id": user["user_id"], "status": "pending"},
        {"_id": 0, "circle_id": 1}
    ).to_list(100)
    pending_circle_ids = [r["circle_id"] for r in pending_requests]
    
    # Build query based on tier
    # Trial users can only see trial circles
    # Pro/Coaching users can see all circles
    # Show ALL circles (both public and private) - private ones will be marked in UI
    circle_query = {
        "circle_id": {"$nin": user_circle_ids},
        "layer_managed": {"$ne": True},
    }
    if tier == "trial":
        circle_query["circle_type"] = "trial"
    
    # Find circles not already member of
    circles = await db.circles.find(circle_query, {"_id": 0}).to_list(50)
    
    result = []
    for circle in circles:
        if not _valid_circle_directory_record(circle):
            continue
        # Get owner info
        owner = await db.users.find_one(
            {"user_id": circle["owner_id"]},
            {"_id": 0, "name": 1}
        )
        
        # Get member count
        member_count = await db.circle_memberships.count_documents({
            "circle_id": circle["circle_id"],
            "status": "active"
        })
        
        # Skip full circles
        if member_count >= circle.get("max_members", 12):
            continue
        
        # Calculate average completion rate for circle members
        memberships = await db.circle_memberships.find(
            {"circle_id": circle["circle_id"], "status": "active"},
            {"_id": 0, "user_id": 1}
        ).to_list(20)
        
        avg_rate = 0.0
        if memberships:
            rates = []
            for m in memberships:
                total = await db.commitments.count_documents({"user_id": m["user_id"]})
                completed = await db.commitments.count_documents({"user_id": m["user_id"], "completed": True})
                if total > 0:
                    rates.append((completed / total) * 100)
            if rates:
                avg_rate = round(sum(rates) / len(rates), 1)
        
        result.append({
            "circle_id": circle["circle_id"],
            "name": circle["name"],
            "description": circle.get("description"),
            "circle_type": circle.get("circle_type", "private"),
            "is_public": circle.get("is_public", False),
            "owner_name": circle.get("owner_name") or (owner.get("name", "Unknown") if owner else "Unknown"),
            "member_count": member_count,
            "max_members": circle.get("max_members", 12),
            "avg_completion_rate": avg_rate,
            "has_pending_request": circle["circle_id"] in pending_circle_ids
        })
    
    return result

@api_router.post("/circles/{circle_id}/request")
async def request_to_join_circle(circle_id: str, data: CircleJoinRequestCreate, request: Request):
    """Request to join a circle"""
    user = await get_user_from_request(request)
    
    # Check subscription tier
    if user.get("subscription_tier", "free") == "free":
        raise HTTPException(
            status_code=403,
            detail="Circles are available for Pro and Coaching tier members. Upgrade to join circles."
        )
    
    # Check circle exists
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    # Check not already a member
    existing_membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    })
    if existing_membership:
        raise HTTPException(status_code=409, detail="Already a member of this circle")
    
    # Check for existing pending request
    existing_request = await db.circle_join_requests.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "pending"
    })
    if existing_request:
        raise HTTPException(status_code=409, detail="You already have a pending request for this circle")
    
    # Check circle capacity
    member_count = await db.circle_memberships.count_documents({
        "circle_id": circle_id,
        "status": "active"
    })
    if member_count >= circle.get("max_members", 12):
        raise HTTPException(status_code=423, detail="Circle is at maximum capacity")
    
    # Create join request
    join_request = CircleJoinRequest(
        circle_id=circle_id,
        user_id=user["user_id"],
        message=data.message
    )
    
    request_doc = join_request.model_dump()
    request_doc["created_at"] = request_doc["created_at"].isoformat()

    # If this is a SEED circle (sample-data circle for social proof), tag the request
    # so we can auto-decline after 24h and send a tailored hot-lead email to the admin
    is_seed_circle = bool(circle.get("is_seed"))
    if is_seed_circle:
        request_doc["is_seed_circle_request"] = True
        request_doc["expires_at"] = (datetime.now(timezone.utc) + timedelta(hours=24)).isoformat()
        request_doc["seed_circle_name"] = circle.get("name")

    await db.circle_join_requests.insert_one(request_doc)
    
    # Send notification email to admin(s)
    try:
        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()
        
        # Get requester info for email
        requester_name = user.get("name", "Unknown User")
        requester_email = user.get("email", "")

        # Stronger subject + body for seed-circle requests (hot lead signal for Pete)
        if is_seed_circle:
            subject = f"🔥 HOT LEAD — {requester_name} wants into {circle.get('name')}"
            email_html = f"""
            <div style="font-family: 'Georgia', serif; max-width: 560px; margin: 0 auto; background: #FDFAF4; padding: 32px; border: 1px solid #E8D4A0;">
                <p style="font-size: 11px; letter-spacing: 0.25em; color: #AD893E; text-transform: uppercase; margin: 0 0 12px;">Hot Lead · Seed Circle Inbound</p>
                <h2 style="color: #2C2410; font-size: 24px; margin: 0 0 16px;">A real person just asked to join a seed Circle</h2>
                <p style="color: #525252; line-height: 1.6;">
                    <strong style="color: #2C2410;">{requester_name}</strong> ({requester_email})<br/>
                    requested to join <strong style="color: #2C2410;">{circle.get('name')}</strong>.
                </p>
                {f'<p style="background: white; border-left: 3px solid #C5A059; padding: 12px 16px; color: #525252; font-style: italic;">{data.message}</p>' if data.message else ''}
                <p style="color: #525252; line-height: 1.6;">
                    This Circle is a sample/seed Circle (it has fictional members for social proof).
                    You have <strong>~24 hours</strong> to act on this lead before the system auto-declines
                    and sends them a polite "we're spinning up a similar Circle, want first dibs?" email.
                </p>
                <p style="margin-top: 24px;">
                    <a href="https://upsprint.io/admin?tab=requests" style="display: inline-block; background: #DC143C; color: white; padding: 14px 28px; border-radius: 999px; text-decoration: none; font-weight: 600;">Review and decide</a>
                </p>
                <p style="color: #9b9b9b; font-size: 12px; margin-top: 24px;">
                    Recommended play: invite this person directly into a real Circle (or onto a kickoff call) before the 24-hour window closes.
                </p>
            </div>
            """
            tags = ["circle-join-request", "seed-circle-lead"]
        else:
            subject = f"New Circle Join Request: {requester_name}"
            email_html = f"""
            <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h2 style="color: #C5A059;">New Join Request</h2>
                <p><strong>{requester_name}</strong> ({requester_email}) wants to join <strong>{circle.get('name', 'a circle')}</strong>.</p>
                {f'<p><em>Message:</em> {data.message}</p>' if data.message else ''}
                <p style="margin-top: 20px;">
                    <a href="https://upsprint.io/app?tab=Admin" style="display: inline-block; background: #C5A059; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">Review Request</a>
                </p>
            </div>
            """
            tags = ["circle-join-request"]

        # Notify admins
        for admin_email in ADMIN_EMAILS:
            email_service.send_email(
                to=[EmailRecipient(email=admin_email, name="Admin")],
                subject=subject,
                html_content=email_html,
                tags=tags
            )
    except Exception as e:
        logger.warning(f"Failed to send join request notification: {e}")
    
    return {"message": "Join request submitted", "request_id": join_request.request_id}

@api_router.get("/circles/{circle_id}/requests")
async def get_circle_join_requests(circle_id: str, request: Request):
    """Get pending join requests for a circle (leader only)"""
    user = await get_user_from_request(request)
    
    # Check if user is circle leader
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    if circle["owner_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only circle leaders can view join requests")
    
    # Get pending requests with user profiles
    requests = await db.circle_join_requests.find(
        {"circle_id": circle_id, "status": "pending"},
        {"_id": 0}
    ).to_list(50)
    
    result = []
    for req in requests:
        # Get requester's profile with stats
        profile = await get_user_profile_with_stats(req["user_id"])
        result.append({
            **req,
            "user_profile": profile
        })
    
    return result

@api_router.post("/circles/{circle_id}/requests/{request_id}")
async def handle_join_request(circle_id: str, request_id: str, action: CircleJoinRequestAction, request: Request):
    """Approve or reject a join request (leader only)"""
    user = await get_user_from_request(request)
    
    # Check if user is circle leader
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    if circle["owner_id"] != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only circle leaders can handle join requests")
    
    # Get the request
    join_request = await db.circle_join_requests.find_one({
        "request_id": request_id,
        "circle_id": circle_id,
        "status": "pending"
    }, {"_id": 0})
    
    if not join_request:
        raise HTTPException(status_code=404, detail="Join request not found or already processed")
    
    now = datetime.now(timezone.utc).isoformat()
    
    if action.action == "approve":
        # Check capacity again
        member_count = await db.circle_memberships.count_documents({
            "circle_id": circle_id,
            "status": "active"
        })
        if member_count >= circle.get("max_members", 12):
            raise HTTPException(status_code=400, detail="Circle is at maximum capacity")
        
        # Create membership
        membership = CircleMembership(
            circle_id=circle_id,
            user_id=join_request["user_id"],
            role="member"
        )
        membership_doc = membership.model_dump()
        membership_doc["joined_at"] = now
        
        await db.circle_memberships.insert_one(membership_doc)
        
        # Update request status
        await db.circle_join_requests.update_one(
            {"request_id": request_id},
            {"$set": {"status": "approved", "reviewed_at": now, "reviewed_by": user["user_id"]}}
        )
        
        return {"message": "Member approved and added to circle"}
    
    elif action.action == "reject":
        await db.circle_join_requests.update_one(
            {"request_id": request_id},
            {"$set": {"status": "rejected", "reviewed_at": now, "reviewed_by": user["user_id"]}}
        )
        return {"message": "Join request rejected"}
    
    else:
        raise HTTPException(status_code=400, detail="Invalid action. Use 'approve' or 'reject'")


# ======
# ADMIN: Circle Join Request Management
# ======

@api_router.get("/admin/circle-requests")
async def get_all_circle_join_requests(request: Request):
    """Get ALL pending circle join requests across all circles (admin only)"""
    user = await get_user_from_request(request)
    
    # Check admin status
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Get all pending requests
    requests_cursor = db.circle_join_requests.find(
        {"status": "pending"},
        {"_id": 0}
    ).sort("created_at", -1)
    
    all_requests = await requests_cursor.to_list(100)
    
    result = []
    for req in all_requests:
        # Get circle info
        circle = await db.circles.find_one({"circle_id": req["circle_id"]}, {"_id": 0, "name": 1, "owner_id": 1})
        
        # Get requester's profile
        requester = await db.users.find_one({"user_id": req["user_id"]}, {"_id": 0, "name": 1, "email": 1, "picture": 1})
        
        result.append({
            "request_id": req["request_id"],
            "circle_id": req["circle_id"],
            "circle_name": circle.get("name", "Unknown") if circle else "Deleted Circle",
            "user_id": req["user_id"],
            "user_name": requester.get("name", "Unknown") if requester else "Unknown",
            "user_email": requester.get("email", "") if requester else "",
            "user_picture": requester.get("picture") if requester else None,
            "message": req.get("message", ""),
            "created_at": req["created_at"],
            "status": req["status"]
        })
    
    return {
        "total_pending": len(result),
        "requests": result
    }


@api_router.post("/admin/circle-requests/{request_id}")
async def admin_handle_join_request(request_id: str, action: CircleJoinRequestAction, request: Request):
    """Approve or reject any circle join request (admin only)"""
    user = await get_user_from_request(request)
    
    # Check admin status
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")
    
    # Get the request
    join_request = await db.circle_join_requests.find_one({
        "request_id": request_id,
        "status": "pending"
    }, {"_id": 0})
    
    if not join_request:
        raise HTTPException(status_code=404, detail="Join request not found or already processed")
    
    circle_id = join_request["circle_id"]
    
    # Get circle info
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        # Circle deleted, just reject the request
        await db.circle_join_requests.update_one(
            {"request_id": request_id},
            {"$set": {"status": "rejected", "processed_at": datetime.now(timezone.utc).isoformat(), "processed_by": user["user_id"]}}
        )
        return {"message": "Circle no longer exists, request rejected"}
    
    now = datetime.now(timezone.utc).isoformat()
    
    if action.action == "approve":
        # Check capacity
        member_count = await db.circle_memberships.count_documents({
            "circle_id": circle_id,
            "status": "active"
        })
        if member_count >= circle.get("max_members", 12):
            raise HTTPException(status_code=400, detail="Circle is at maximum capacity")
        
        # Create membership
        membership = CircleMembership(
            circle_id=circle_id,
            user_id=join_request["user_id"],
            role="member"
        )
        
        membership_doc = membership.model_dump()
        membership_doc["joined_at"] = now
        
        await db.circle_memberships.insert_one(membership_doc)
        
        # Update request status
        await db.circle_join_requests.update_one(
            {"request_id": request_id},
            {"$set": {"status": "approved", "processed_at": now, "processed_by": user["user_id"]}}
        )
        
        # Get user email for notification
        requester = await db.users.find_one({"user_id": join_request["user_id"]}, {"_id": 0, "email": 1, "name": 1})
        
        # Send approval email
        try:
            from emails.service import get_email_service, EmailRecipient
            email_service = get_email_service()
            email_service.send_email(
                to=[EmailRecipient(email=requester["email"], name=requester.get("name", ""))],
                subject=f"Welcome to {circle['name']}!",
                html_content=f"""
                <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                    <h2 style="color: #C5A059;">You're In!</h2>
                    <p>Your request to join <strong>{circle['name']}</strong> has been approved.</p>
                    <p>You can now see your circle members, their focus status, and hold each other accountable.</p>
                    <p><a href="https://upsprint.io/app" style="display: inline-block; background: #C5A059; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">Go to Your Circle</a></p>
                </div>
                """,
                tags=["circle-approved"]
            )
        except Exception as e:
            logger.warning(f"Failed to send approval email: {e}")
        
        return {"message": f"Request approved. User added to {circle['name']}"}
    
    elif action.action == "reject":
        await db.circle_join_requests.update_one(
            {"request_id": request_id},
            {"$set": {"status": "rejected", "processed_at": now, "processed_by": user["user_id"]}}
        )
        return {"message": "Join request rejected"}
    
    else:
        raise HTTPException(status_code=400, detail="Invalid action. Use 'approve' or 'reject'")


@api_router.get("/admin/circle-requests/stats")
async def get_circle_request_stats(request: Request):
    """Get stats on circle join requests (admin only)"""
    user = await get_user_from_request(request)
    
    # Check admin status
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")
    
    pending_count = await db.circle_join_requests.count_documents({"status": "pending"})
    approved_count = await db.circle_join_requests.count_documents({"status": "approved"})
    rejected_count = await db.circle_join_requests.count_documents({"status": "rejected"})
    
    # Get recent requests (last 7 days)
    from datetime import timedelta
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    recent_count = await db.circle_join_requests.count_documents({
        "created_at": {"$gte": week_ago}
    })
    
    return {
        "pending": pending_count,
        "approved": approved_count,
        "rejected": rejected_count,
        "last_7_days": recent_count
    }


@api_router.get("/circles/{circle_id}/detail")
async def get_circle_detail(circle_id: str, request: Request):
    """Get full circle details including members and pending requests (if leader)"""
    user = await get_user_from_request(request)
    
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    # Check if user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all members with their profiles
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(20)

    # PERF: batch member stats in 3 queries (users + commitment agg + sprint-date agg)
    # instead of ~7 queries PER member via get_user_profile_with_stats. Output shape and
    # values (float completion_rate, legacy streak algorithm) are preserved exactly.
    member_user_ids = [m["user_id"] for m in memberships]
    members_by_id = {}
    member_stats = {}
    if member_user_ids:
        member_docs = await db.users.find(
            {"user_id": {"$in": member_user_ids}}, {"_id": 0, "password_hash": 0}
        ).to_list(len(member_user_ids))
        members_by_id = {u["user_id"]: u for u in member_docs}
        member_stats = await _batch_member_circle_stats(member_user_ids)

    members = []
    for m in memberships:
        u = members_by_id.get(m["user_id"])
        if not u:
            continue
        st = member_stats.get(m["user_id"], {})
        members.append({
            "user_id": m["user_id"],
            "name": u.get("name", ""),
            "picture": u.get("picture"),
            "role": m["role"],
            "completion_rate": st.get("completion_rate", 0.0),
            "current_streak": st.get("current_streak", 0),
            "joined_at": m["joined_at"]
        })
    
    result = {
        "circle_id": circle["circle_id"],
        "name": circle["name"],
        "description": circle.get("description"),
        "circle_type": circle.get("circle_type", "private"),
        "invite_code": circle["invite_code"] if circle["owner_id"] == user["user_id"] else None,
        "owner_id": circle["owner_id"],
        "max_members": circle.get("max_members", 12),
        "member_count": len(members),
        "members": members,
        "is_leader": circle["owner_id"] == user["user_id"],
        "is_public": circle.get("is_public", False),
        "created_at": circle.get("created_at"),
        "pending_requests": []
    }
    
    # Include pending requests if user is leader
    if circle["owner_id"] == user["user_id"]:
        pending = await db.circle_join_requests.find(
            {"circle_id": circle_id, "status": "pending"},
            {"_id": 0}
        ).to_list(20)
        
        for req in pending:
            try:
                profile = await get_user_profile_with_stats(req["user_id"])
                result["pending_requests"].append({
                    **req,
                    "user_profile": profile
                })
            except:
                continue
    
    return result

@api_router.delete("/circles/{circle_id}/leave")
async def leave_circle(circle_id: str, request: Request):
    """Leave a circle"""
    user = await get_user_from_request(request)
    
    # Check membership exists
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=404, detail="Not a member of this circle")
    
    # Prevent owner from leaving (must transfer ownership first)
    if membership["role"] == "owner":
        raise HTTPException(status_code=400, detail="Circle owners cannot leave. Transfer ownership or delete the circle.")
    
    # Update membership status
    await db.circle_memberships.update_one(
        {"circle_id": circle_id, "user_id": user["user_id"]},
        {"$set": {"status": "removed"}}
    )
    
    return {"message": "Left circle successfully"}


# ======
# COMMITMENT ROUTES
# ======

@api_router.get("/commitments", response_model=List[Commitment])
async def get_commitments(request: Request, limit: int = 200, status: Optional[str] = None):
    """Get all commitments for the authenticated user with optional filtering.

    Each record is validated individually so a single malformed/legacy
    document can't fail response validation and 500 the entire list.
    """
    user = await get_user_from_request(request)
    
    query = {"user_id": user["user_id"]}
    if status:
        query["status"] = status
    
    raw_commitments = await db.commitments.find(
        query,
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    # Validate each record individually (drops null keys so schema defaults
    # apply) so one malformed/legacy row can't 500 the whole list. Helper lives
    # in utils/data_health.py. Logs only field names, never raw user values.
    commitments, problems = validate_docs(Commitment, raw_commitments)
    for problem in problems:
        logger.warning(
            f"Skipping malformed commitment {problem['id']} for user "
            f"{user['user_id']}: invalid fields {problem['fields']}"
        )
    
    return commitments

# Task Classification Models
class TaskClassificationRequest(BaseModel):
    """Request to classify a task"""
    task_description: str
    context: Optional[str] = None

class TaskClassificationResponse(BaseModel):
    """Response from task classification"""
    sprint: int
    sprint_name: str
    sprint_description: str
    cognitive_capacity: str
    cognitive_reasoning: str
    energy_alignment: str
    energy_reasoning: str
    priority: str
    priority_reasoning: str
    confidence: float
    alternative_sprint: Optional[int] = None
    tips: str
    task_description: str
    model: str
    error: Optional[str] = None

class BulkTaskClassificationRequest(BaseModel):
    """Request to classify multiple tasks"""
    tasks: List[str]
    context: Optional[str] = None

@api_router.post("/tasks/classify")
async def classify_task_endpoint(request_data: TaskClassificationRequest, request: Request):
    """
    Classify a task using AI based on the Ultradian Method.
    Returns sprint suggestion, cognitive level, energy alignment, and priority.
    """
    user = await get_user_from_request(request)
    # Cost guard: paid-LLM endpoint (services/rate_limit.py).
    await check_rate_limit(user["user_id"], "task-classify", 30, 3600)
    
    try:
        classification = await classify_task(
            request_data.task_description,
            request_data.context
        )
        
        # Add sprint metadata for UI
        sprint_num = classification.get("sprint", 4)
        classification["sprint_metadata"] = SPRINT_METADATA.get(sprint_num, {})
        classification["cognitive_metadata"] = COGNITIVE_LEVELS.get(classification.get("cognitive_capacity", "LOW"), {})
        classification["energy_metadata"] = ENERGY_LEVELS.get(classification.get("energy_alignment", "MODERATE"), {})
        classification["priority_metadata"] = PRIORITY_LEVELS.get(classification.get("priority", "FLEXIBLE"), {})
        
        return classification
        
    except Exception as e:
        logger.error(f"Task classification error: {e}")
        raise HTTPException(status_code=500, detail=f"Classification failed: {str(e)}")

@api_router.post("/tasks/classify-bulk")
async def classify_tasks_bulk_endpoint(request_data: BulkTaskClassificationRequest, request: Request):
    """
    Classify multiple tasks at once.
    """
    user = await get_user_from_request(request)
    
    if len(request_data.tasks) > 10:
        raise HTTPException(status_code=400, detail="Maximum 10 tasks can be classified at once")
    # Cost guard: up to 10 model calls per request.
    await check_rate_limit(user["user_id"], "task-classify-bulk", 10, 3600)
    
    try:
        classifications = await classify_multiple_tasks(
            request_data.tasks,
            request_data.context
        )
        
        # Add metadata to each classification
        for classification in classifications:
            sprint_num = classification.get("sprint", 4)
            classification["sprint_metadata"] = SPRINT_METADATA.get(sprint_num, {})
            classification["cognitive_metadata"] = COGNITIVE_LEVELS.get(classification.get("cognitive_capacity", "LOW"), {})
            classification["energy_metadata"] = ENERGY_LEVELS.get(classification.get("energy_alignment", "MODERATE"), {})
            classification["priority_metadata"] = PRIORITY_LEVELS.get(classification.get("priority", "FLEXIBLE"), {})
        
        return {"classifications": classifications}
        
    except Exception as e:
        logger.error(f"Bulk task classification error: {e}")
        raise HTTPException(status_code=500, detail=f"Classification failed: {str(e)}")

@api_router.get("/tasks/classification-metadata")
async def get_classification_metadata():
    """
    Get the classification metadata (sprints, cognitive levels, etc.) for the UI.
    No authentication required - this is reference data.
    """
    return {
        "sprints": SPRINT_METADATA,
        "cognitive_levels": COGNITIVE_LEVELS,
        "energy_levels": ENERGY_LEVELS,
        "priority_levels": PRIORITY_LEVELS
    }


class TaskSortRequest(BaseModel):
    """Request to sort and prioritize tasks"""
    context: Optional[str] = None  # User's context/goals for better prioritization


@api_router.post("/tasks/sort-and-prioritize")
async def sort_and_prioritize_tasks_endpoint(request_data: TaskSortRequest, request: Request):
    """
    AI-powered task sorting and prioritization.
    
    Analyzes ALL user commitments and creates an optimized daily plan based on:
    - Sprint assignments (Ultradian Method)
    - Deadlines (overdue tasks prioritized)
    - Priority levels
    - Cognitive load matching
    
    Returns a structured daily plan with tasks assigned to optimal sprints.
    """
    user = await get_user_from_request(request)
    # Cost guard: paid-LLM endpoint (services/rate_limit.py).
    await check_rate_limit(user["user_id"], "task-sort-prioritize", 10, 3600)
    
    try:
        # Get all user's commitments
        commitments = await db.commitments.find(
            {"user_id": user["user_id"]},
            {"_id": 0}
        ).to_list(500)
        
        if not commitments:
            return {
                "daily_plan": {
                    "date": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
                    "sprints": [],
                    "overflow_tasks": []
                },
                "summary": {
                    "total_tasks": 0,
                    "tasks_scheduled_today": 0,
                    "tasks_overflowed": 0,
                    "critical_deadlines": [],
                    "daily_focus": "No tasks yet - create some commitments to get started!"
                },
                "recommendations": [
                    "Add your first commitment to get started",
                    "Try importing tasks from Google Tasks"
                ]
            }
        
        # Call AI sorting function
        result = await sort_and_prioritize_tasks(
            commitments,
            request_data.context
        )
        
        # Add sprint metadata for UI rendering
        if result.get("daily_plan", {}).get("sprints"):
            for sprint in result["daily_plan"]["sprints"]:
                sprint_num = sprint.get("sprint_number", 1)
                sprint["metadata"] = SPRINT_METADATA.get(sprint_num, {})
        
        return result
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Task sorting error: {e}")
        raise HTTPException(status_code=500, detail=f"Sorting failed: {str(e)}")


@api_router.post("/tasks/apply-ai-plan")
async def apply_ai_plan_endpoint(request: Request):
    """
    Apply the AI-generated plan by updating commitment sprint assignments.
    First calls sort-and-prioritize, then updates the database.
    """
    user = await get_user_from_request(request)
    
    try:
        # Get all user's commitments
        commitments = await db.commitments.find(
            {"user_id": user["user_id"]},
            {"_id": 0}
        ).to_list(500)
        
        if not commitments:
            return {"message": "No tasks to plan", "updates": []}
        
        # Get AI plan
        plan = await sort_and_prioritize_tasks(commitments)
        
        updates = []
        
        # Apply sprint assignments from the plan
        if plan.get("daily_plan", {}).get("sprints"):
            for sprint in plan["daily_plan"]["sprints"]:
                sprint_num = sprint.get("sprint_number")
                for task in sprint.get("tasks", []):
                    task_id = task.get("task_id")
                    if task_id:
                        # Update the commitment with the AI-suggested sprint
                        result = await db.commitments.update_one(
                            {"commitment_id": task_id, "user_id": user["user_id"]},
                            {"$set": {
                                "sprint_slot": sprint_num,
                                "ai_priority_score": task.get("priority_score"),
                                "ai_cognitive_load": task.get("cognitive_load"),
                                "ai_assigned_at": datetime.now(timezone.utc).isoformat()
                            }}
                        )
                        if result.modified_count > 0:
                            updates.append({
                                "task_id": task_id,
                                "sprint": sprint_num,
                                "priority_score": task.get("priority_score")
                            })
        
        return {
            "message": f"Applied AI plan to {len(updates)} tasks",
            "updates": updates,
            "plan_summary": plan.get("summary", {})
        }
        
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Apply AI plan error: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to apply plan: {str(e)}")

@api_router.post("/commitments", response_model=Commitment)
async def create_commitment(commitment: CommitmentCreate, request: Request):
    """Create a new commitment and optionally sync to Google Tasks"""
    user = await get_user_from_request(request)
    
    commitment_doc = Commitment(
        user_id=user["user_id"],
        **{
            **commitment.model_dump(exclude={"save_destination"}),
            **({"google_sync_excluded": True} if commitment.save_destination == "google" else {}),
        }
    )
    
    doc = commitment_doc.model_dump()
    doc["created_at"] = doc["created_at"].isoformat()
    doc["updated_at"] = doc["updated_at"].isoformat()
    
    from services.commitment_allowance import create_commitment as create_with_allowance
    await create_with_allowance(user, doc, db)

    # Two-way Google Tasks sync (opt-in, best-effort): mirror this new commitment
    # into the user's Google Tasks list. A Google failure must never break create.
    response_doc = commitment_doc.model_dump()
    if commitment.save_destination == "google":
        from services.quick_add_google import save_created_to_google
        response_doc.update(await save_created_to_google(user["user_id"], doc))
        return response_doc
    try:
        from services.google_tasks_sync import schedule_push_change
        # Fire-and-forget: the Google call never blocks the create response. The
        # google_task_id is filled in by the background push and surfaces on the
        # next read/reconcile.
        schedule_push_change(user["user_id"], doc["id"], "create", user=user)
    except Exception as _sync_err:
        logger.info(f"Google Tasks push (create) skipped: {_sync_err}")

    return response_doc


@api_router.get("/commitments/allowance")
async def commitment_allowance(request: Request):
    user = await get_user_from_request(request)
    from services.commitment_allowance import get_commitment_allowance
    return await get_commitment_allowance(user, db)


# ======
# BULK IMPORT ENDPOINTS
# ======

class BulkImportRow(BaseModel):
    """Single row from bulk import"""
    row_number: int
    title: str
    description: Optional[str] = None
    priority: Optional[str] = "Med"
    sprint_slot: Optional[int] = None
    estimated_minutes: Optional[int] = 45
    deadline: Optional[str] = None
    recurrence: Optional[str] = None
    assignee: Optional[str] = None
    custom_field: Optional[str] = None
    is_valid: bool = True
    errors: List[str] = []

class BulkImportPreview(BaseModel):
    """Preview response for bulk import"""
    total_rows: int
    valid_rows: int
    invalid_rows: int
    rows: List[BulkImportRow]

class BulkImportResult(BaseModel):
    """Result of bulk import"""
    imported_count: int
    skipped_count: int
    synced_to_google: int
    imported_ids: List[str]
    skipped_rows: List[Dict[str, Any]]


async def _claim_bulk_import_operation(user_id: str, idempotency_key: str, payload_hash: str) -> None:
    """Bind a user-scoped import key to one upload; deterministic rows make retries resumable."""
    import hashlib
    from pymongo.errors import DuplicateKeyError

    operation_id = hashlib.sha256(
        f"{user_id}\0{idempotency_key}".encode("utf-8")
    ).hexdigest()
    operation = {
        "_id": operation_id,
        "user_id": user_id,
        "payload_sha256": payload_hash,
        "created_at": datetime.now(timezone.utc).isoformat(),
    }
    try:
        await db.commitment_import_operations.insert_one(operation)
        return
    except DuplicateKeyError:
        existing = await db.commitment_import_operations.find_one(
            {"_id": operation_id}, {"payload_sha256": 1}
        )
        if existing and existing.get("payload_sha256") == payload_hash:
            return
        if existing:
            raise HTTPException(
                status_code=409,
                detail="This idempotency_key was already used for a different import file.",
            )
        raise HTTPException(
            status_code=409,
            detail="This import operation is being initialized; retry with the same idempotency_key.",
        )


@api_router.get("/commitments/import/template")
async def get_import_template():
    """Download CSV template for bulk import"""
    import io
    
    csv_content = """title,description,priority,sprint_slot,estimated_minutes,deadline,recurrence,assignee,custom_field
"Morning standup","Daily team sync meeting",High,1,30,2026-03-20,daily,"",""
"Q1 Strategy Review","Review quarterly goals and metrics",High,2,90,2026-03-25,weekly,"",""
"Client follow-up","Send proposal to ABC Corp",Med,3,45,2026-03-18,none,"","Project: ABC"
"Code review","Review PR #123",Low,4,30,,none,"",""
"Weekly report","Compile weekly metrics",Med,6,60,2026-03-22,weekly,"",""
"""
    
    output = io.BytesIO(csv_content.encode('utf-8'))
    output.seek(0)
    
    return StreamingResponse(
        output,
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=ultradia_import_template.csv"}
    )

@api_router.post("/commitments/import/preview", response_model=BulkImportPreview)
async def preview_bulk_import(file: UploadFile = File(...), request: Request = None):
    """Preview and validate a bulk import file (CSV or XLSX)"""
    import pandas as pd
    import io
    
    user = await get_user_from_request(request)
    
    # Read file content
    content = await file.read()
    
    # Determine file type and parse
    filename = file.filename.lower()
    try:
        if filename.endswith('.csv'):
            df = pd.read_csv(io.BytesIO(content))
        elif filename.endswith('.xlsx') or filename.endswith('.xls'):
            df = pd.read_excel(io.BytesIO(content))
        else:
            raise HTTPException(status_code=400, detail="Unsupported file format. Please use CSV or XLSX.")
    except Exception as e:
        logger.error(f"Failed to parse import file: {e}")
        raise HTTPException(status_code=400, detail=f"Failed to parse file: {str(e)}")
    
    # Normalize column names (lowercase, strip whitespace)
    df.columns = df.columns.str.lower().str.strip()
    
    # Validate and parse rows
    rows = []
    valid_count = 0
    invalid_count = 0
    
    # Valid values for validation
    valid_priorities = ['high', 'med', 'medium', 'low', 'peak']
    valid_recurrences = ['none', 'daily', 'weekly', 'monthly', '']
    
    for idx, row in df.iterrows():
        row_num = idx + 2  # +2 because idx starts at 0 and row 1 is header
        errors = []
        
        # Get title (required)
        title = str(row.get('title', '')).strip() if pd.notna(row.get('title')) else ''
        if not title:
            errors.append("Title is required")
        
        # Get description (optional)
        description = str(row.get('description', '')).strip() if pd.notna(row.get('description')) else ''
        
        # Get and validate priority
        priority = str(row.get('priority', 'Med')).strip() if pd.notna(row.get('priority')) else 'Med'
        if priority.lower() not in valid_priorities:
            errors.append(f"Invalid priority '{priority}'. Use: High, Med, Low")
            priority = 'Med'
        else:
            # Normalize priority
            priority = priority.capitalize()
            if priority == 'Medium':
                priority = 'Med'
        
        # Get and validate sprint_slot
        sprint_slot = None
        if pd.notna(row.get('sprint_slot')):
            try:
                sprint_slot = int(row.get('sprint_slot'))
                if sprint_slot < 1 or sprint_slot > 6:
                    errors.append(f"Sprint slot must be 1-6, got {sprint_slot}")
                    sprint_slot = None
            except (ValueError, TypeError):
                errors.append(f"Invalid sprint_slot '{row.get('sprint_slot')}'")
        
        # Get and validate estimated_minutes
        estimated_minutes = 45
        if pd.notna(row.get('estimated_minutes')):
            try:
                estimated_minutes = int(row.get('estimated_minutes'))
                if estimated_minutes < 5 or estimated_minutes > 480:
                    errors.append(f"Estimated minutes should be 5-480, got {estimated_minutes}")
                    estimated_minutes = 45
            except (ValueError, TypeError):
                errors.append(f"Invalid estimated_minutes '{row.get('estimated_minutes')}'")
        
        # Get and validate deadline
        deadline = None
        if pd.notna(row.get('deadline')):
            deadline_str = str(row.get('deadline')).strip()
            try:
                # Try various date formats
                from dateutil import parser as date_parser
                parsed_date = date_parser.parse(deadline_str)
                deadline = parsed_date.strftime('%Y-%m-%d')
            except Exception:
                errors.append(f"Invalid deadline format '{deadline_str}'. Use YYYY-MM-DD")
        
        # Get and validate recurrence
        recurrence = None
        if pd.notna(row.get('recurrence')):
            recurrence = str(row.get('recurrence')).strip().lower()
            if recurrence and recurrence not in valid_recurrences:
                errors.append(f"Invalid recurrence '{recurrence}'. Use: daily, weekly, monthly, none")
                recurrence = None
            elif recurrence == '' or recurrence == 'none':
                recurrence = None
        
        # Get optional fields
        assignee = str(row.get('assignee', '')).strip() if pd.notna(row.get('assignee')) else None
        custom_field = str(row.get('custom_field', '')).strip() if pd.notna(row.get('custom_field')) else None
        
        is_valid = len(errors) == 0 and bool(title)
        if is_valid:
            valid_count += 1
        else:
            invalid_count += 1
        
        rows.append(BulkImportRow(
            row_number=row_num,
            title=title,
            description=description,
            priority=priority,
            sprint_slot=sprint_slot,
            estimated_minutes=estimated_minutes,
            deadline=deadline,
            recurrence=recurrence,
            assignee=assignee,
            custom_field=custom_field,
            is_valid=is_valid,
            errors=errors
        ))
    
    return BulkImportPreview(
        total_rows=len(rows),
        valid_rows=valid_count,
        invalid_rows=invalid_count,
        rows=rows
    )

@api_router.post("/commitments/import/execute", response_model=BulkImportResult)
async def execute_bulk_import(
    file: UploadFile = File(...),
    idempotency_key: Optional[str] = Form(None),
    request: Request = None,
):
    """Execute bulk import - creates commitments and syncs to Google Tasks"""
    # Authenticate before loading optional file parsers or reading uploads.
    user = await get_user_from_request(request)

    import pandas as pd
    import io
    
    # Read and parse file
    content = await file.read()
    filename = file.filename.lower()
    if idempotency_key is not None:
        idempotency_key = idempotency_key.strip()
        if not idempotency_key or len(idempotency_key) > 200:
            raise HTTPException(
                status_code=422,
                detail="idempotency_key must contain 1 to 200 non-whitespace characters.",
            )
    
    try:
        if filename.endswith('.csv'):
            df = pd.read_csv(io.BytesIO(content))
        elif filename.endswith('.xlsx') or filename.endswith('.xls'):
            df = pd.read_excel(io.BytesIO(content))
        else:
            raise HTTPException(status_code=400, detail="Unsupported file format")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Failed to parse file: {str(e)}")
    
    df.columns = df.columns.str.lower().str.strip()
    if idempotency_key is not None:
        await _claim_bulk_import_operation(
            user["user_id"],
            idempotency_key,
            hashlib.sha256(content).hexdigest(),
        )
    
    # Google Tasks integration is READ-ONLY (import-only): bulk CSV/Excel import
    # never pushes the created commitments back to Google Tasks.
    google_service = None
    
    imported_ids = []
    skipped_rows = []
    synced_count = 0
    
    valid_priorities = ['high', 'med', 'medium', 'low', 'peak']
    valid_recurrences = ['none', 'daily', 'weekly', 'monthly', '']
    
    for idx, row in df.iterrows():
        row_num = idx + 2
        
        # Get title
        title = str(row.get('title', '')).strip() if pd.notna(row.get('title')) else ''
        if not title:
            skipped_rows.append({"row": row_num, "reason": "Missing title"})
            continue
        
        # Parse fields with defaults
        description = str(row.get('description', '')).strip() if pd.notna(row.get('description')) else ''
        
        priority = str(row.get('priority', 'Med')).strip() if pd.notna(row.get('priority')) else 'Med'
        if priority.lower() not in valid_priorities:
            priority = 'Med'
        else:
            priority = priority.capitalize()
            if priority == 'Medium':
                priority = 'Med'
        
        sprint_slot = 4  # default
        if pd.notna(row.get('sprint_slot')):
            try:
                sprint_slot = int(row.get('sprint_slot'))
                if sprint_slot < 1 or sprint_slot > 6:
                    sprint_slot = 4
            except:
                pass
        
        estimated_minutes = 45
        if pd.notna(row.get('estimated_minutes')):
            try:
                estimated_minutes = int(row.get('estimated_minutes'))
                estimated_minutes = max(5, min(480, estimated_minutes))
            except:
                pass
        
        deadline = None
        if pd.notna(row.get('deadline')):
            try:
                from dateutil import parser as date_parser
                parsed_date = date_parser.parse(str(row.get('deadline')))
                deadline = parsed_date.isoformat()
            except:
                pass
        
        recurrence = None
        if pd.notna(row.get('recurrence')):
            recurrence = str(row.get('recurrence')).strip().lower()
            if recurrence not in ['daily', 'weekly', 'monthly']:
                recurrence = None
        
        assignee = str(row.get('assignee', '')).strip() if pd.notna(row.get('assignee')) else None
        custom_field = str(row.get('custom_field', '')).strip() if pd.notna(row.get('custom_field')) else None
        
        # Create commitment
        if idempotency_key is None:
            commitment_id = str(uuid.uuid4())
        else:
            commitment_id = str(uuid.uuid5(
                uuid.NAMESPACE_URL,
                f"upsprint:bulk-commitment-import:{user['user_id']}:{idempotency_key}:{idx}",
            ))
        now = datetime.now(timezone.utc)
        
        commitment_doc = {
            "id": commitment_id,
            "user_id": user["user_id"],
            "title": title,
            "description": description,
            "priority": priority,
            "due": "This Week",
            "completed": False,
            "cognitive_load": "high" if priority == "High" else "moderate",
            "sprint_slot": sprint_slot,
            "estimated_minutes": estimated_minutes,
            "deadline": deadline,
            "recurrence": recurrence,
            "assignee": assignee,
            "custom_field": custom_field,
            "imported_from_bulk": True,
            "created_at": now.isoformat(),
            "updated_at": now.isoformat()
        }
        
        # Sync to Google Tasks
        if google_service:
            try:
                task_body = {
                    "title": title,
                    "notes": f"[UpSprint.io] {description}\nPriority: {priority}"
                }
                if deadline:
                    # Google Tasks expects RFC 3339 format for due date
                    task_body["due"] = deadline
                
                result = google_service.tasks().insert(tasklist="@default", body=task_body).execute()
                commitment_doc["google_task_id"] = result.get("id")
                commitment_doc["google_list_id"] = "@default"
                commitment_doc["synced_at"] = now.isoformat()
                synced_count += 1
            except Exception as e:
                logger.warning(f"Failed to sync imported task to Google: {e}")
        
        from services.commitment_allowance import create_commitment as create_with_allowance
        await create_with_allowance(user, commitment_doc, db)
        imported_ids.append(commitment_id)
    
    logger.info(f"Bulk import complete: {len(imported_ids)} imported, {len(skipped_rows)} skipped, {synced_count} synced to Google")
    
    return BulkImportResult(
        imported_count=len(imported_ids),
        skipped_count=len(skipped_rows),
        synced_to_google=synced_count,
        imported_ids=imported_ids,
        skipped_rows=skipped_rows
    )


async def _auto_log_people_activities(
    commitment_id: str, user_id: str, title: str
) -> None:
    """Fire-and-forget: for each contact attached to a completed commitment,
    insert one contact_activities row (idempotent) and clear next_touch_date
    when it is currently set.  Any error is logged at WARNING level and swallowed
    so People failures NEVER propagate back to commitment completion callers."""
    import uuid
    from datetime import datetime, timezone

    try:
        rows = [
            r async for r in db.commitment_contacts.find(
                {"commitment_id": commitment_id, "user_id": user_id}
            )
        ]
        if not rows:
            return   # fast path: no contacts attached

        now = datetime.now(timezone.utc).isoformat()
        for row in rows:
            contact_id = row["contact_id"]

            # Idempotency: unique index on (contact_id, external_id) prevents
            # a duplicate row when the PUT fires twice (e.g. client retry).
            external_id = f"commitment_{commitment_id}_{contact_id}"
            try:
                await db.contact_activities.insert_one({
                    "id": str(uuid.uuid4()),
                    "contact_id": contact_id,
                    "user_id": user_id,
                    "kind": "note",
                    "body": title,
                    "source": "commitment",
                    "commitment_id": commitment_id,
                    "external_id": external_id,
                    "occurred_at": now,
                    "created_at": now,
                })
            except Exception as dup_err:
                # Duplicate key — already logged; silently skip.
                logger.debug(
                    f"people auto-log skipped duplicate for {contact_id}: {dup_err}"
                )
                continue

            # Clear next_touch_date only when it is currently set.
            await db.contacts.update_one(
                {
                    "id": contact_id,
                    "user_id": user_id,
                    "next_touch_date": {"$ne": None},
                },
                {"$set": {"next_touch_date": None, "updated_at": now}},
            )

    except Exception as exc:
        logger.warning(
            f"_auto_log_people_activities failed for commitment {commitment_id}: "
            f"{type(exc).__name__}: {exc}"
        )


@api_router.put("/commitments/{commitment_id}", response_model=Commitment)
async def update_commitment(commitment_id: str, update: CommitmentUpdate, request: Request):
    """Update a commitment"""
    user = await get_user_from_request(request)
    
    existing = await db.commitments.find_one(
        {"id": commitment_id, "user_id": user["user_id"]},
        {"_id": 0}
    )
    
    if not existing:
        raise HTTPException(status_code=404, detail="Commitment not found")
    
    update_data = {k: v for k, v in update.model_dump().items() if v is not None}
    update_data["updated_at"] = datetime.now(timezone.utc).isoformat()

    # project_id is the one nullable field the client may EXPLICITLY clear
    # ("remove from project"); the None-filter above would otherwise eat it.
    clear_project = (
        "project_id" in update.model_fields_set and update.project_id is None
    )
    if clear_project:
        update_data.pop("project_id", None)
    
    # Handle status -> completed conversion
    if update_data.get("status") == "completed" or update_data.get("completed") == True:
        update_data["completed"] = True
        if "completed_at" not in update_data:
            update_data["completed_at"] = datetime.now(timezone.utc).isoformat()

        # duration_minutes must reflect ACTIVE focus time spent in sprints on this
        # task, which the client measures and sends explicitly. We deliberately do
        # NOT derive it from wall-clock (completed_at - started_at): a task that was
        # started and then left open for hours/days would otherwise record that
        # entire span as "focus" time (e.g. a 56h task). Tasks checked off without a
        # timed sprint simply carry no tracked duration.
        if "duration_minutes" in update_data and update_data["duration_minutes"] is not None:
            # Defensive clamp: a single sprint can't exceed the UI's 180-min max.
            update_data["duration_minutes"] = max(1, min(int(update_data["duration_minutes"]), 180))
    
    update_ops = {"$set": update_data}
    # Explicitly un-completing (e.g. unchecking on the Commitments tab): drop the
    # stale completion timestamp so a now-incomplete row doesn't keep a completed_at.
    if update.completed is False:
        update_data.pop("completed_at", None)
        update_ops.setdefault("$unset", {})["completed_at"] = ""
    if clear_project:
        update_ops.setdefault("$unset", {})["project_id"] = ""

    await db.commitments.update_one(
        {"id": commitment_id},
        update_ops
    )
    
    # Handle recurring commitments - create next instance when completed
    if update_data.get("completed") and existing.get("recurrence") and existing.get("recurrence") != "none":
        recurrence = existing.get("recurrence")
        
        # Calculate next due date based on recurrence type
        from datetime import timedelta
        
        now = datetime.now(timezone.utc)
        if recurrence == "daily":
            next_date = now + timedelta(days=1)
        elif recurrence == "weekdays":
            from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
            from services.commitment_recurrence import next_weekday_occurrence
            try:
                member_today = now.astimezone(ZoneInfo(user.get("timezone") or "UTC")).date()
            except (ZoneInfoNotFoundError, ValueError):
                member_today = now.date()
            try:
                prior_date = datetime.strptime(existing.get("scheduled_date"), "%Y-%m-%d").date()
            except (TypeError, ValueError):
                prior_date = member_today
            next_date = datetime.combine(
                next_weekday_occurrence(prior_date, member_today),
                datetime.min.time(),
                tzinfo=timezone.utc,
            )
        elif recurrence == "weekly":
            next_date = now + timedelta(weeks=1)
        elif recurrence == "monthly":
            # Add approximately 30 days for monthly
            next_date = now + timedelta(days=30)
        else:
            next_date = None
        
        # Keep AT MOST ONE open instance of a recurring series alive: without this
        # guard every completion here (and every Focus-page load via
        # populate_recurring_tasks_for_user) minted a fresh copy, so a daily
        # commitment bred dozens of identical incomplete duplicates.
        existing_open = await db.commitments.find_one({
            "user_id": user["user_id"],
            "title": existing.get("title"),
            "recurrence": recurrence,
            "completed": {"$ne": True},
            "status": {"$ne": "completed"},
        }) if next_date else None

        if next_date and not existing_open:
            # Create the next instance of the recurring commitment
            new_commitment = Commitment(
                id=_recurring_instance_id(
                    user["user_id"],
                    existing.get("parent_commitment_id") or commitment_id,
                    recurrence,
                    next_date.strftime("%Y-%m-%d"),
                ),
                user_id=user["user_id"],
                title=existing.get("title"),
                description=existing.get("description"),
                priority=existing.get("priority", "Med"),
                due=existing.get("due", "This Week"),
                cognitive_load=existing.get("cognitive_load", "moderate"),
                sprint_slot=existing.get("sprint_slot", 4),
                estimated_minutes=existing.get("estimated_minutes", 45),
                scheduled_date=next_date.strftime("%Y-%m-%d"),
                deadline=existing.get("deadline"),
                recurrence=recurrence,
                parent_commitment_id=existing.get("parent_commitment_id") or commitment_id,
            )
            
            doc = new_commitment.model_dump()
            doc["created_at"] = doc["created_at"].isoformat()
            doc["updated_at"] = doc["updated_at"].isoformat()
            
            from services.commitment_allowance import create_commitment as create_with_allowance
            try:
                created_next = await create_with_allowance(user, doc, db)
            except HTTPException as exc:
                if exc.status_code != 402:
                    raise
                created_next = False
                logger.info("Recurring commitment deferred by the daily allowance")
            if created_next:
                logger.info(f"Created next recurring commitment: {new_commitment.id} for user {user['user_id']}")
                try:
                    from services.google_tasks_sync import schedule_push_change
                    schedule_push_change(user["user_id"], new_commitment.id, "create", user=user)
                except Exception as _sync_err:
                    logger.info(f"Google Tasks push (recurring create) skipped: {_sync_err}")

    # Two-way Google Tasks sync (opt-in, best-effort): push user-facing edits and
    # completion toggles. Skip sprint-slot/duration/started_at-only changes — they
    # have no Google Tasks representation and would be needless API churn.
    _GOOGLE_FIELDS = {"title", "description", "completed", "status", "deadline", "scheduled_date"}
    if any(k in update_data for k in _GOOGLE_FIELDS):
        try:
            from services.google_tasks_sync import schedule_push_change
            schedule_push_change(user["user_id"], commitment_id, "update", user=user)
        except Exception as _sync_err:
            logger.info(f"Google Tasks push (update) skipped: {_sync_err}")

    # ── People CRM: auto-log a contact_activity for every attached contact ───
    # Fire-and-forget: People failures must NEVER break commitment completion.
    # Only fires when the commitment is being marked complete (not un-complete).
    if update_data.get("completed") is True and not existing.get("completed"):
        import asyncio as _asyncio
        _asyncio.create_task(
            _auto_log_people_activities(
                commitment_id=commitment_id,
                user_id=user["user_id"],
                title=existing.get("title", ""),
            )
        )

    updated = await db.commitments.find_one({"id": commitment_id}, {"_id": 0})
    return updated

# ======
# RECURRING TASKS - AUTO POPULATION
# ======

def _recurring_instance_id(user_id: str, parent_id: str, recurrence: str, scheduled_date: str) -> str:
    """Stable ID so completion and population retries converge on one instance."""
    return str(uuid.uuid5(
        uuid.NAMESPACE_URL,
        f"upsprint:recurring:{user_id}:{parent_id}:{recurrence}:{scheduled_date}",
    ))


async def populate_recurring_tasks_for_user(user_id: str, target_date: str = None):
    """
    Populate recurring tasks for a user for a specific date.
    Creates new instances of recurring commitments if they don't exist for the target date.
    
    Args:
        user_id: The user's ID
        target_date: The date to populate tasks for (YYYY-MM-DD format), defaults to today
    
    Returns:
        dict with count of tasks created
    """
    allowance_user = await db.users.find_one({"user_id": user_id}, {"_id": 0}) or {"user_id": user_id}
    if not target_date:
        from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
        try:
            target_date = datetime.now(ZoneInfo(allowance_user.get("timezone") or "UTC")).strftime("%Y-%m-%d")
        except (ZoneInfoNotFoundError, ValueError):
            target_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    created_count = 0
    
    try:
        # Find all recurring commitments for this user that are:
        # 1. Have a recurrence set (daily, weekly, monthly)
        # 2. Are either completed or have a past scheduled_date
        recurring_commitments = await db.commitments.find({
            "user_id": user_id,
            "recurrence": {"$in": ["daily", "weekdays", "weekly", "monthly"]}
        }).to_list(length=1000)
        
        for commitment in recurring_commitments:
            recurrence = commitment.get("recurrence")
            scheduled_date = commitment.get("scheduled_date")
            completed = commitment.get("completed", False)

            # One open instance per series, ever. update_commitment dates the next
            # copy a period ahead, so the per-day existence checks below never saw
            # it and populate happily minted a same-day duplicate. Short-circuit if
            # ANY open instance of this series already exists.
            existing_open = await db.commitments.find_one({
                "user_id": user_id,
                "title": commitment.get("title"),
                "recurrence": recurrence,
                "completed": {"$ne": True},
                "status": {"$ne": "completed"},
            })
            if existing_open:
                continue
            
            # Check if we need to create a new instance for today
            should_create = False
            
            if recurrence == "daily":
                # For daily tasks, check if there's already one for today
                existing_today = await db.commitments.find_one({
                    "user_id": user_id,
                    "title": commitment.get("title"),
                    "scheduled_date": target_date,
                    "recurrence": "daily"
                })
                
                if not existing_today:
                    # Check if the original is from a past date or completed
                    if scheduled_date and scheduled_date < target_date:
                        should_create = True
                    elif completed and scheduled_date != target_date:
                        should_create = True
                        
            elif recurrence == "weekly":
                # For weekly tasks, check if it's the right day of the week
                original_date = datetime.strptime(scheduled_date, "%Y-%m-%d") if scheduled_date else None
                target_datetime = datetime.strptime(target_date, "%Y-%m-%d")
                
                if original_date:
                    # Check if same day of week
                    if original_date.weekday() == target_datetime.weekday():
                        existing_this_week = await db.commitments.find_one({
                            "user_id": user_id,
                            "title": commitment.get("title"),
                            "scheduled_date": target_date,
                            "recurrence": "weekly"
                        })
                        if not existing_this_week and (completed or scheduled_date < target_date):
                            should_create = True

            elif recurrence == "weekdays":
                from services.commitment_recurrence import next_weekday_occurrence
                try:
                    original_date = datetime.strptime(scheduled_date, "%Y-%m-%d").date()
                except (TypeError, ValueError):
                    original_date = None
                target_datetime = datetime.strptime(target_date, "%Y-%m-%d").date()
                if original_date and target_datetime.weekday() < 5:
                    next_due = next_weekday_occurrence(original_date, original_date)
                    if next_due <= target_datetime and (completed or scheduled_date < target_date):
                        should_create = True
                            
            elif recurrence == "monthly":
                # For monthly tasks, check if it's the right day of the month
                original_date = datetime.strptime(scheduled_date, "%Y-%m-%d") if scheduled_date else None
                target_datetime = datetime.strptime(target_date, "%Y-%m-%d")
                
                if original_date:
                    # Check if same day of month
                    if original_date.day == target_datetime.day:
                        existing_this_month = await db.commitments.find_one({
                            "user_id": user_id,
                            "title": commitment.get("title"),
                            "scheduled_date": target_date,
                            "recurrence": "monthly"
                        })
                        if not existing_this_month and (completed or scheduled_date < target_date):
                            should_create = True
            
            if should_create:
                # Create a new instance of the recurring commitment
                new_commitment = Commitment(
                    id=_recurring_instance_id(
                        user_id,
                        commitment.get("parent_commitment_id") or commitment.get("id"),
                        recurrence,
                        target_date,
                    ),
                    user_id=user_id,
                    title=commitment.get("title"),
                    description=commitment.get("description"),
                    priority=commitment.get("priority", "Med"),
                    due=commitment.get("due", "Today"),
                    cognitive_load=commitment.get("cognitive_load", "moderate"),
                    sprint_slot=commitment.get("sprint_slot", 4),
                    estimated_minutes=commitment.get("estimated_minutes", 45),
                    scheduled_date=target_date,
                    deadline=commitment.get("deadline"),
                    recurrence=recurrence,
                    parent_commitment_id=commitment.get("parent_commitment_id") or commitment.get("id"),
                )
                
                doc = new_commitment.model_dump()
                doc["created_at"] = doc["created_at"].isoformat()
                doc["updated_at"] = doc["updated_at"].isoformat()
                
                from services.commitment_allowance import create_commitment as create_with_allowance
                try:
                    created = await create_with_allowance(allowance_user, doc, db)
                except HTTPException as exc:
                    if exc.status_code == 402:
                        continue
                    raise
                if created:
                    created_count += 1
                    logger.info(f"Created recurring task '{commitment.get('title')}' for {target_date}")
        
        return {"created": created_count, "date": target_date}
        
    except Exception as e:
        logger.error(f"Error populating recurring tasks for user {user_id}: {e}")
        return {"created": 0, "error": str(e)}

@api_router.post("/commitments/populate-recurring")
async def populate_recurring_tasks(request: Request):
    """
    Populate recurring tasks for the current user for today.
    Called automatically when dashboard/focus page loads.
    """
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    result = await populate_recurring_tasks_for_user(user["user_id"])
    return result

@api_router.post("/commitments/populate-recurring/{target_date}")
async def populate_recurring_tasks_for_date(target_date: str, request: Request):
    """
    Populate recurring tasks for the current user for a specific date.
    """
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Validate date format
    try:
        datetime.strptime(target_date, "%Y-%m-%d")
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid date format. Use YYYY-MM-DD")
    
    result = await populate_recurring_tasks_for_user(user["user_id"], target_date)
    return result

# ======

@api_router.delete("/commitments/{commitment_id}")
async def delete_commitment(commitment_id: str, request: Request):
    """Delete a commitment"""
    user = await get_user_from_request(request)

    # Capture the row BEFORE deletion so two-way sync can remove the linked
    # Google task (the doc is gone once we delete it).
    existing = await db.commitments.find_one(
        {"id": commitment_id, "user_id": user["user_id"]}, {"_id": 0}
    )

    result = await db.commitments.delete_one(
        {"id": commitment_id, "user_id": user["user_id"]}
    )
    
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Commitment not found")

    # Two-way Google Tasks sync (opt-in, best-effort): propagate the deletion.
    if existing and existing.get("google_task_id"):
        try:
            from services.google_tasks_sync import schedule_push_change
            schedule_push_change(
                user["user_id"], commitment_id, "delete", commitment_doc=existing, user=user
            )
        except Exception as _sync_err:
            logger.info(f"Google Tasks push (delete) skipped: {_sync_err}")

    return {"message": "Commitment deleted"}


# ======
# SPRINT LOG ROUTES
# ======

@api_router.post("/sprints/log")
async def log_sprint(data: SprintLogCreate, request: Request):
    """Log a sprint completion"""
    user = await get_user_from_request(request)

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    sprint_log = SprintLog(
        user_id=user["user_id"],
        sprint_number=data.sprint_number,
        date=today,
        started_at=datetime.now(timezone.utc),
        goal=data.goal,
        proof_link=data.proof_link
    )
    
    doc = sprint_log.model_dump()
    doc["started_at"] = doc["started_at"].isoformat() if doc["started_at"] else None
    doc["created_at"] = doc["created_at"].isoformat()
    
    await db.sprint_logs.insert_one(doc)
    
    # Add to circle feeds
    memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    for m in memberships:
        feed_item = FeedItem(
            circle_id=m["circle_id"],
            user_id=user["user_id"],
            user_name=user.get("name", "User"),
            action=f"started Sprint {data.sprint_number}",
            action_type="sprint",
            metadata={"sprint_number": data.sprint_number, "goal": data.goal}
        )
        feed_doc = feed_item.model_dump()
        feed_doc["created_at"] = feed_doc["created_at"].isoformat()
        await db.feed_items.insert_one(feed_doc)
    
    return {"message": "Sprint logged", "log_id": sprint_log.log_id}

@api_router.put("/sprints/log/{log_id}/complete")
async def complete_sprint(log_id: str, request: Request):
    """Mark a sprint as complete"""
    user = await get_user_from_request(request)
    
    sprint_log = await db.sprint_logs.find_one(
        {"log_id": log_id, "user_id": user["user_id"]},
        {"_id": 0}
    )
    
    if not sprint_log:
        raise HTTPException(status_code=404, detail="Sprint log not found")
    
    started_at = sprint_log.get("started_at")
    if isinstance(started_at, str):
        started_at = datetime.fromisoformat(started_at.replace("Z", "+00:00"))
    
    now = datetime.now(timezone.utc)
    duration = int((now - started_at).total_seconds() / 60) if started_at else 0
    
    await db.sprint_logs.update_one(
        {"log_id": log_id},
        {"$set": {
            "completed": True,
            "completed_at": now.isoformat(),
            "duration_minutes": duration
        }}
    )
    
    # Add completion to feeds
    memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    for m in memberships:
        feed_item = FeedItem(
            circle_id=m["circle_id"],
            user_id=user["user_id"],
            user_name=user.get("name", "User"),
            action=f"completed Sprint {sprint_log['sprint_number']} ({duration} min)",
            action_type="sprint",
            metadata={"sprint_number": sprint_log["sprint_number"], "duration": duration}
        )
        feed_doc = feed_item.model_dump()
        feed_doc["created_at"] = feed_doc["created_at"].isoformat()
        await db.feed_items.insert_one(feed_doc)
    
    # Auto-post any newly-crossed milestone callouts (streak/sprint-count)
    try:
        from routes.community import check_and_post_milestones
        await check_and_post_milestones(user["user_id"])
    except Exception as e:
        logger.error(f"Milestone check failed for {user['user_id']}: {e}")

    # Best-effort: log this sprint completion as a Note on FUB (if connected
    # AND if the sprint_log carries a fub_person_id). Never blocks the response.
    try:
        from routes.fub import log_sprint_completion_to_fub
        await log_sprint_completion_to_fub(
            user_id=user["user_id"],
            sprint_number=sprint_log["sprint_number"],
            duration_minutes=duration,
            commitment_title=sprint_log.get("commitment_title") or sprint_log.get("focus"),
            fub_person_id=sprint_log.get("fub_person_id"),
        )
    except Exception as e:
        logger.warning(f"FUB note log failed: {e}")

    # Best-effort: fire first_sprint_completed GA4 event once per user.
    try:
        _total_done = await db.sprint_logs.count_documents({"user_id": user["user_id"], "completed": True})
        if _total_done == 1:
            from services.ga4 import fire_event as _ga4_fire
            await _ga4_fire("first_sprint_completed", {"engagement_time_msec": "1"}, client_id=user["user_id"])
    except Exception as _e:
        logger.warning(f"GA4 first_sprint_completed event failed (non-fatal): {_e}")

    return {"message": "Sprint completed", "duration_minutes": duration}


async def record_daily_focus(
    *,
    user_id: str,
    completion_event_id: Optional[str],
    duration_minutes,
    timezone_str: Optional[str],
    browser_hour: Optional[int],
    browser_date: Optional[str],
) -> None:
    """Idempotently roll a sprint completion into the user's LOCAL-day focus
    stats (db.daily_focus_stats), keyed by the user's local date.

    The completion_event_id (unique-indexed in db.daily_focus_events) makes the
    increment at-most-once per completion, so a retry or double-click can't
    inflate today's focus stats. Best-effort: this never raises and never blocks
    the sprint completion response.
    """
    try:
        from services.cognitive_popup import resolve_local_now, clamp_duration

        local_hour, local_date, _src = resolve_local_now(
            timezone_str, browser_hour, browser_date
        )
        minutes = clamp_duration(duration_minutes)
        now_iso = datetime.now(timezone.utc).isoformat()

        # Idempotency gate: insert the event first. A duplicate id means we've
        # already counted this completion, so we skip the increment entirely.
        if completion_event_id:
            try:
                await db.daily_focus_events.insert_one({
                    "user_id": user_id,
                    "completion_event_id": completion_event_id,
                    "local_date": local_date,
                    "local_hour": local_hour,
                    "duration_minutes": minutes,
                    "created_at": now_iso,
                })
            except Exception as e:
                if e.__class__.__name__ == "DuplicateKeyError":
                    return
                logger.warning(f"daily_focus event insert failed: {type(e).__name__}")
                return

        await db.daily_focus_stats.update_one(
            {"user_id": user_id, "local_date": local_date},
            {
                "$inc": {"sprints_completed": 1, "total_focus_minutes": minutes},
                "$setOnInsert": {"breaks_taken": 0},
                "$set": {"updated_at": now_iso, "last_local_hour": local_hour},
            },
            upsert=True,
        )
    except Exception as e:
        logger.warning(f"record_daily_focus failed (non-fatal): {type(e).__name__}")


class QuickSprintComplete(BaseModel):
    sprint_number: int
    date: str  # YYYY-MM-DD format
    duration_minutes: Optional[int] = Field(default=75, ge=1, le=180)
    # --- Post-sprint popup context (UX stats only, never gates entitlements) ---
    completion_event_id: Optional[str] = Field(
        default=None, min_length=1, max_length=128, pattern=r"^[A-Za-z0-9._:-]+$"
    )  # idempotency key per completion
    timezone: Optional[str] = None  # IANA tz from the browser (authoritative)
    local_date: Optional[str] = None  # browser local date fallback
    local_hour: Optional[int] = None  # browser local hour 0-23 fallback

@api_router.post("/sprints/quick-complete")
async def quick_complete_sprint(data: QuickSprintComplete, request: Request):
    """Mark a sprint as complete from the calendar view (without starting it first)"""
    user = await get_user_from_request(request)

    now = datetime.now(timezone.utc)

    created = True
    if data.completion_event_id:
        # Event-keyed completions are separate sessions even when their
        # calendar slot/day and sprint_number match another completion.
        from services.sprint_completion import persist_idempotent_sprint_log

        sprint_log = {
            "user_id": user["user_id"],
            "sprint_number": data.sprint_number,
            "date": data.date,
            "started_at": now.isoformat(),
            "completed": True,
            "completed_at": now.isoformat(),
            "duration_minutes": data.duration_minutes,
        }
        persisted_log, created = await persist_idempotent_sprint_log(
            db.sprint_logs,
            user_id=user["user_id"],
            completion_event_id=data.completion_event_id,
            sprint_log=sprint_log,
        )
        log_id = persisted_log["log_id"]
        sprint_number = persisted_log.get("sprint_number", data.sprint_number)
        completion_date = persisted_log.get("date", data.date)
        duration_minutes = persisted_log.get("duration_minutes")
    else:
        # Preserve the legacy calendar path's date/slot deduplication behavior.
        existing = await db.sprint_logs.find_one(
            {
                "user_id": user["user_id"],
                "sprint_number": data.sprint_number,
                "date": data.date,
                "$or": [
                    {"completion_event_id": {"$exists": False}},
                    {"completion_event_id": None},
                ],
            },
            {"_id": 0}
        )

        if existing:
            await db.sprint_logs.update_one(
                {"log_id": existing["log_id"]},
                {"$set": {
                    "completed": True,
                    "completed_at": now.isoformat(),
                    "duration_minutes": data.duration_minutes
                }}
            )
            log_id = existing["log_id"]
        else:
            log_id = str(uuid.uuid4())
            sprint_log = {
                "log_id": log_id,
                "user_id": user["user_id"],
                "sprint_number": data.sprint_number,
                "date": data.date,
                "started_at": now.isoformat(),
                "completed": True,
                "completed_at": now.isoformat(),
                "duration_minutes": data.duration_minutes
            }
            await db.sprint_logs.insert_one(sprint_log)
        sprint_number = data.sprint_number
        completion_date = data.date
        duration_minutes = data.duration_minutes

    if created:
        # Side effects are best-effort; the durable sprint log is already saved.
        try:
            memberships = await db.circle_memberships.find(
                {"user_id": user["user_id"], "status": "active"},
                {"_id": 0}
            ).to_list(100)
            for m in memberships:
                feed_item = FeedItem(
                    circle_id=m["circle_id"],
                    user_id=user["user_id"],
                    user_name=user.get("name", "User"),
                    action=f"completed Sprint {sprint_number} ({duration_minutes} min)",
                    action_type="sprint",
                    metadata={"sprint_number": sprint_number, "duration": duration_minutes}
                )
                feed_doc = feed_item.model_dump()
                feed_doc["created_at"] = feed_doc["created_at"].isoformat()
                await db.feed_items.insert_one(feed_doc)
        except Exception as e:
            logger.warning(f"Sprint circle-feed post failed for {user['user_id']}: {type(e).__name__}")

        # Auto-post any newly-crossed milestone callouts.
        try:
            from routes.community import check_and_post_milestones
            await check_and_post_milestones(user["user_id"])
        except Exception as e:
            logger.error(f"Milestone check failed for {user['user_id']}: {e}")

        # Best-effort: log this sprint completion as a Note on FUB.
        try:
            from routes.fub import log_sprint_completion_to_fub
            sprint_doc = await db.sprint_logs.find_one({"log_id": log_id}, {"_id": 0})
            await log_sprint_completion_to_fub(
                user_id=user["user_id"],
                sprint_number=sprint_number,
                duration_minutes=duration_minutes,
                commitment_title=(sprint_doc or {}).get("commitment_title") or (sprint_doc or {}).get("focus"),
                fub_person_id=(sprint_doc or {}).get("fub_person_id"),
            )
        except Exception as e:
            logger.warning(f"FUB note log failed: {e}")

    # Best-effort daily-focus reconciliation is allowed on every retry; its
    # event ledger independently prevents duplicate increments.
    await record_daily_focus(
        user_id=user["user_id"],
        completion_event_id=data.completion_event_id,
        duration_minutes=duration_minutes,
        timezone_str=data.timezone or user.get("timezone"),
        browser_hour=data.local_hour,
        browser_date=data.local_date,
    )

    total_completed = await db.sprint_logs.count_documents(
        {"user_id": user["user_id"], "completed": True}
    )

    return {
        "message": "Sprint marked as complete",
        "log_id": log_id,
        "sprint_number": sprint_number,
        "date": completion_date,
        "duration_minutes": duration_minutes,
        "total_sprints_completed": total_completed
    }

@api_router.get("/sprints/completed")
async def get_completed_sprints(request: Request, start_date: Optional[str] = None, end_date: Optional[str] = None):
    """Get all completed sprints for a date range"""
    user = await get_user_from_request(request)
    
    if not start_date:
        start_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    if not end_date:
        end_date = (datetime.now(timezone.utc) + timedelta(days=7)).strftime("%Y-%m-%d")
    
    logs = await db.sprint_logs.find(
        {
            "user_id": user["user_id"],
            "date": {"$gte": start_date, "$lte": end_date},
            "completed": True
        },
        {"_id": 0}
    ).to_list(1000)
    
    return {"completed_sprints": logs}


@api_router.get("/sprints/daily-count")
async def get_daily_sprint_count(request: Request, date: Optional[str] = None):
    """Get count of completed sprints for a specific date"""
    user = await get_user_from_request(request)
    
    if not date:
        date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    count = await db.sprint_logs.count_documents({
        "user_id": user["user_id"],
        "date": date,
        "completed": True
    })
    
    return {"date": date, "count": count, "target": 6}


@api_router.delete("/sprints/uncomplete")
async def uncomplete_sprint(sprint_number: int, date: str, request: Request):
    """Unmark a sprint as complete (undo completion)"""
    user = await get_user_from_request(request)
    
    result = await db.sprint_logs.update_one(
        {
            "user_id": user["user_id"],
            "sprint_number": sprint_number,
            "date": date
        },
        {"$set": {"completed": False, "completed_at": None}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Sprint log not found")
    
    return {"message": "Sprint unmarked as complete"}

@api_router.get("/commitments/by-sprint")
async def get_commitments_by_sprint(request: Request):
    """Get all incomplete commitments grouped by sprint slot"""
    user = await get_user_from_request(request)
    
    commitments = await db.commitments.find(
        {"user_id": user["user_id"], "status": {"$ne": "done"}},
        {"_id": 0}
    ).to_list(1000)
    
    # Group by sprint_slot
    by_sprint = {1: [], 2: [], 3: [], 4: [], 5: [], 6: [], "unassigned": []}
    for c in commitments:
        slot = c.get("sprint_slot")
        if slot and 1 <= slot <= 6:
            by_sprint[slot].append(c)
        else:
            by_sprint["unassigned"].append(c)
    
    return {"commitments_by_sprint": by_sprint}

@api_router.put("/commitments/{commitment_id}/assign-sprint")
async def assign_commitment_to_sprint(commitment_id: str, sprint_slot: int, request: Request):
    """Assign a commitment to a specific sprint slot (1-6)"""
    user = await get_user_from_request(request)
    
    if sprint_slot < 1 or sprint_slot > 6:
        raise HTTPException(status_code=400, detail="Sprint slot must be between 1 and 6")
    
    result = await db.commitments.update_one(
        {"id": commitment_id, "user_id": user["user_id"]},
        {"$set": {"sprint_slot": sprint_slot}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="Commitment not found")
    
    return {"message": f"Commitment assigned to Sprint {sprint_slot}", "sprint_slot": sprint_slot}

@api_router.get("/sprints/stats")
async def get_sprint_stats(request: Request, days: int = 7):
    """Get sprint statistics for the user including daily breakdown"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    logs = await db.sprint_logs.find(
        {
            "user_id": user_id,
            "date": {"$gte": start_date}
        },
        {"_id": 0}
    ).to_list(1000)
    
    completed = [l for l in logs if l.get("completed")]
    total_minutes = sum(l.get("duration_minutes", 0) for l in completed)
    
    # Get commitments for the period
    commitments = await db.commitments.find(
        {
            "user_id": user_id,
            "created_at": {"$gte": datetime.fromisoformat(start_date + "T00:00:00+00:00")}
        },
        {"_id": 0}
    ).to_list(1000)
    
    # Build daily breakdown
    daily_data = []
    day_names = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
    
    for i in range(days):
        day_date = datetime.now(timezone.utc) - timedelta(days=days-1-i)
        date_str = day_date.strftime("%Y-%m-%d")
        day_name = day_names[day_date.weekday()]
        
        # Count sprints for this day
        day_sprints = [l for l in logs if l.get("date") == date_str]
        day_completed = [l for l in day_sprints if l.get("completed")]
        day_minutes = sum(l.get("duration_minutes", 0) for l in day_completed)
        
        # Count commitments for this day
        day_commitments = [c for c in commitments 
                          if c.get("created_at") and 
                          (isinstance(c["created_at"], str) and c["created_at"].startswith(date_str) or
                           isinstance(c["created_at"], datetime) and c["created_at"].strftime("%Y-%m-%d") == date_str)]
        day_completed_commitments = [c for c in day_commitments if c.get("completed") or c.get("status") == "completed"]
        
        daily_data.append({
            "day": day_name,
            "date": date_str,
            "sprints": len(day_completed),
            "commitments": len(day_completed_commitments),
            "focusHours": round(day_minutes / 60, 1)
        })
    
    return {
        "total_sprints": len(logs),
        "completed_sprints": len(completed),
        "total_minutes": total_minutes,
        "average_duration": total_minutes / len(completed) if completed else 0,
        "completion_rate": len(completed) / len(logs) * 100 if logs else 0,
        "daily_breakdown": daily_data
    }


@api_router.get("/circle/{circle_id}/live-activity")
async def get_circle_live_activity(circle_id: str, request: Request):
    """Get live activity status of all circle members for real-time updates"""
    user = await get_user_from_request(request)
    
    # Verify user is a member
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    })
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all active members
    members = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    member_activities = []
    
    for m in members:
        member_user = await db.users.find_one(
            {"user_id": m["user_id"]},
            {"_id": 0, "password_hash": 0}
        )
        
        if not member_user:
            continue
        
        # Get today's sprint logs for this member
        today_sprints = await db.sprint_logs.find(
            {"user_id": m["user_id"], "date": today},
            {"_id": 0}
        ).to_list(50)
        
        completed_today = sum(1 for s in today_sprints if s.get("completed"))
        total_today = len(today_sprints)
        
        # Check for active sprint (started but not completed)
        active_sprint = next((s for s in today_sprints if s.get("started_at") and not s.get("completed")), None)
        
        # Determine current status
        if active_sprint:
            status = "Executing"
            status_detail = f"Sprint {active_sprint.get('sprint_number', 1)}"
        elif completed_today > 0:
            last_completed = max([s for s in today_sprints if s.get("completed")], 
                                key=lambda x: x.get("completed_at", ""), default=None)
            if last_completed:
                completed_time = datetime.fromisoformat(last_completed.get("completed_at", "").replace("Z", "+00:00"))
                minutes_ago = int((datetime.now(timezone.utc) - completed_time).total_seconds() / 60)
                if minutes_ago < 20:
                    status = "Recovery"
                    status_detail = f"Break after Sprint {last_completed.get('sprint_number', 1)}"
                else:
                    status = "Planning"
                    status_detail = "Between sprints"
            else:
                status = "Planning"
                status_detail = ""
        else:
            status = "Idle"
            status_detail = "Not started today"
        
        # Get today's commitments
        today_commitments = await db.commitments.count_documents({
            "user_id": m["user_id"],
            "created_at": {"$regex": f"^{today}"}
        })
        completed_commitments = await db.commitments.count_documents({
            "user_id": m["user_id"],
            "status": "completed"
        })
        
        member_activities.append({
            "user_id": m["user_id"],
            "name": member_user.get("name", "Member"),
            "avatar": member_user.get("picture"),
            "role": m.get("role", "Member"),
            "status": status,
            "status_detail": status_detail,
            "sprints_completed_today": completed_today,
            "sprints_target": 6,  # Default target
            "completion_rate": round((completed_today / 6) * 100) if completed_today else 0,
            "last_active": member_user.get("last_active"),
            "online": _is_user_online(member_user.get("last_active"))
        })
    
    # Sort: Executing first, then Recovery, then others
    status_order = {"Executing": 0, "Recovery": 1, "Planning": 2, "Idle": 3}
    member_activities.sort(key=lambda x: (status_order.get(x["status"], 99), -x["sprints_completed_today"]))
    
    return {
        "circle_id": circle_id,
        "members": member_activities,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }


def _is_user_online(last_active):
    """Check if user was active in the last 15 minutes"""
    if not last_active:
        return False
    try:
        if isinstance(last_active, str):
            last_active = datetime.fromisoformat(last_active.replace("Z", "+00:00"))
        return (datetime.now(timezone.utc) - last_active).total_seconds() < 900  # 15 minutes
    except:
        return False


# ======
# FEED ROUTES
# ======

@api_router.get("/feed")
async def get_user_feed(request: Request, limit: int = 20):
    """Get activity feed for the user (from all their circles)"""
    user = await get_user_from_request(request)
    
    # Get all circles user is a member of
    memberships = await db.circle_memberships.find(
        {"user_id": user["user_id"], "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    circle_ids = [m["circle_id"] for m in memberships]
    
    if not circle_ids:
        # Return empty feed if no circles
        return {"items": []}
    
    # Fetch feed items from all circles
    feed_items = await db.feed_items.find(
        {"circle_id": {"$in": circle_ids}},
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    # If no feed items, generate from recent activity
    if not feed_items:
        # Get recent commitments completed by circle members
        recent_activity = []
        for circle_id in circle_ids[:3]:  # Limit to first 3 circles
            circle_members = await db.circle_memberships.find(
                {"circle_id": circle_id, "status": "active"},
                {"_id": 0}
            ).to_list(50)
            
            for member in circle_members[:10]:
                member_user = await db.users.find_one(
                    {"user_id": member["user_id"]},
                    {"_id": 0, "password_hash": 0}
                )
                if member_user:
                    # Check recent sprint logs
                    recent_sprints = await db.sprint_logs.find(
                        {"user_id": member["user_id"]},
                        {"_id": 0}
                    ).sort("created_at", -1).limit(1).to_list(1)
                    
                    if recent_sprints:
                        recent_activity.append({
                            "item_id": f"activity_{uuid.uuid4().hex[:8]}",
                            "user_name": member_user.get("name", "Member"),
                            "user_avatar": member_user.get("picture"),
                            "action_type": "completed sprint",
                            "content": f"completed Sprint {recent_sprints[0].get('sprint_number', 1)}",
                            "timestamp": recent_sprints[0].get("created_at"),
                            "item_type": "sprint"
                        })
        
        return {"items": recent_activity[:limit]}
    
    return {"items": feed_items}


@api_router.get("/community/benchmarks")
async def get_community_benchmarks(request: Request):
    """Get community-wide benchmark statistics"""
    user = await get_user_from_request(request)
    
    # Calculate community averages from all users
    all_users = await db.users.find({}, {"_id": 0}).to_list(1000)
    
    total_sprint_completion = 0
    total_users_with_sprints = 0
    total_commitment_completion = 0
    total_users_with_commitments = 0
    
    for u in all_users:
        # Get sprint stats
        sprint_logs = await db.sprint_logs.find({"user_id": u["user_id"]}).to_list(100)
        if sprint_logs:
            completed = sum(1 for s in sprint_logs if s.get("completed"))
            total_sprint_completion += (completed / len(sprint_logs)) * 100 if sprint_logs else 0
            total_users_with_sprints += 1
        
        # Get commitment stats
        total_comms = await db.commitments.count_documents({"user_id": u["user_id"]})
        completed_comms = await db.commitments.count_documents({"user_id": u["user_id"], "status": "completed"})
        if total_comms > 0:
            total_commitment_completion += (completed_comms / total_comms) * 100
            total_users_with_commitments += 1
    
    community_sprint_avg = round(total_sprint_completion / max(total_users_with_sprints, 1), 1)
    community_commitment_avg = round(total_commitment_completion / max(total_users_with_commitments, 1), 1)
    
    return {
        "sprintCompletion": community_sprint_avg or 74,  # Default if no data
        "commitmentCompletion": community_commitment_avg or 68,
        "activeUsers": len(all_users),
        "totalCircles": await db.circles.count_documents({})
    }


@api_router.get("/circle/{circle_id}/benchmarks")
async def get_circle_benchmarks(circle_id: str, request: Request):
    """Get benchmark statistics for a specific circle"""
    user = await get_user_from_request(request)
    
    # Verify membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    })
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get all circle members
    members = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    total_sprint_completion = 0
    total_commitment_completion = 0
    members_with_data = 0
    
    for m in members:
        # Get sprint stats for member
        sprint_logs = await db.sprint_logs.find({"user_id": m["user_id"]}).to_list(100)
        total_comms = await db.commitments.count_documents({"user_id": m["user_id"]})
        completed_comms = await db.commitments.count_documents({"user_id": m["user_id"], "status": "completed"})
        
        if sprint_logs or total_comms > 0:
            members_with_data += 1
            if sprint_logs:
                completed = sum(1 for s in sprint_logs if s.get("completed"))
                total_sprint_completion += (completed / len(sprint_logs)) * 100
            if total_comms > 0:
                total_commitment_completion += (completed_comms / total_comms) * 100
    
    circle_sprint_avg = round(total_sprint_completion / max(members_with_data, 1), 1)
    circle_commitment_avg = round(total_commitment_completion / max(members_with_data, 1), 1)
    
    return {
        "sprintCompletion": circle_sprint_avg or 79,  # Default if no data
        "commitmentCompletion": circle_commitment_avg or 70,
        "memberCount": len(members),
        "activeMembersToday": members_with_data
    }


@api_router.get("/feed/{circle_id}")
async def get_circle_feed(circle_id: str, request: Request, limit: int = 50):
    """Get feed items for a circle"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    feed_items = await db.feed_items.find(
        {"circle_id": circle_id},
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    return feed_items


# ======
# CIRCLE MESSAGING ROUTES (5 PM Daily Digest)
# ======

@api_router.post("/circles/{circle_id}/messages")
async def post_circle_message(circle_id: str, data: CircleMessageCreate, request: Request):
    """Post a message to a circle - will be included in the 5 PM daily digest"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Validate message type
    valid_types = ["text", "checkin", "progress_update", "encouragement"]
    if data.message_type not in valid_types:
        raise HTTPException(status_code=400, detail=f"Invalid message type. Must be one of: {valid_types}")
    
    # Create message
    message = CircleMessage(
        circle_id=circle_id,
        user_id=user["user_id"],
        user_name=user.get("name", "Member"),
        user_picture=user.get("picture"),
        message_type=data.message_type,
        content=data.content
    )
    
    await db.circle_messages.insert_one(message.model_dump())
    
    return {"message_id": message.message_id, "status": "queued_for_digest"}


@api_router.get("/circles/{circle_id}/messages")
async def get_circle_messages(circle_id: str, request: Request, date: str = None, limit: int = 50):
    """Get messages for a circle - can filter by date (YYYY-MM-DD)"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    query = {"circle_id": circle_id}
    
    # Filter by date if provided
    if date:
        # Get messages from the specified date
        start = f"{date}T00:00:00"
        end = f"{date}T23:59:59"
        query["created_at"] = {"$gte": start, "$lte": end}
    
    messages = await db.circle_messages.find(
        query,
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    return {"messages": messages, "date": date or "all"}


@api_router.get("/circles/{circle_id}/digest")
async def get_circle_digest(circle_id: str, request: Request, date: str = None):
    """Get the daily digest for a circle - today's or a specific date"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Default to today
    if not date:
        date = datetime.now(timezone.utc).date().isoformat()
    
    # Check if digest exists
    existing_digest = await db.circle_digests.find_one({
        "circle_id": circle_id,
        "date": date
    }, {"_id": 0})
    
    if existing_digest:
        return existing_digest
    
    # Generate digest on-the-fly if not exists
    # Get all messages for this date
    start = f"{date}T00:00:00"
    end = f"{date}T23:59:59"
    
    messages = await db.circle_messages.find({
        "circle_id": circle_id,
        "created_at": {"$gte": start, "$lte": end}
    }, {"_id": 0}).sort("created_at", 1).to_list(100)
    
    # Get member stats for the day
    memberships = await db.circle_memberships.find({
        "circle_id": circle_id,
        "status": "active"
    }, {"_id": 0}).to_list(50)
    
    member_stats = []
    for m in memberships:
        user_doc = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0, "name": 1, "picture": 1})
        if not user_doc:
            continue
            
        # Get sprint count for this day
        sprints = await db.sprint_logs.count_documents({
            "user_id": m["user_id"],
            "date": date,
            "completed": True
        })
        
        # Get commitment count for this day
        commitments_completed = await db.commitments.count_documents({
            "user_id": m["user_id"],
            "completed_at": {"$gte": start, "$lte": end}
        })
        
        if sprints > 0 or commitments_completed > 0:
            member_stats.append({
                "user_id": m["user_id"],
                "name": user_doc.get("name", "Member"),
                "picture": user_doc.get("picture"),
                "sprints_completed": sprints,
                "tasks_completed": commitments_completed
            })
    
    # Sort by sprints completed
    member_stats.sort(key=lambda x: x["sprints_completed"], reverse=True)
    
    digest = {
        "circle_id": circle_id,
        "date": date,
        "messages": messages,
        "member_stats": member_stats,
        "generated_at": datetime.now(timezone.utc).isoformat()
    }
    
    return digest


@api_router.post("/circles/{circle_id}/digest/generate")
async def generate_and_save_digest(circle_id: str, request: Request, date: str = None):
    """Generate and save the daily digest - called by the scheduler at the user's configured digest time (default 7 AM)"""
    # This can be called by the scheduler or manually by admins
    # For now, we allow any authenticated user to trigger it
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Default to today
    if not date:
        date = datetime.now(timezone.utc).date().isoformat()
    
    # Get all messages for this date
    start = f"{date}T00:00:00"
    end = f"{date}T23:59:59"
    
    messages = await db.circle_messages.find({
        "circle_id": circle_id,
        "created_at": {"$gte": start, "$lte": end}
    }, {"_id": 0}).sort("created_at", 1).to_list(100)
    
    # Get member stats
    memberships = await db.circle_memberships.find({
        "circle_id": circle_id,
        "status": "active"
    }, {"_id": 0}).to_list(50)
    
    member_stats = []
    for m in memberships:
        user_doc = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0, "name": 1, "picture": 1})
        if not user_doc:
            continue
            
        sprints = await db.sprint_logs.count_documents({
            "user_id": m["user_id"],
            "date": date,
            "completed": True
        })
        
        commitments_completed = await db.commitments.count_documents({
            "user_id": m["user_id"],
            "completed_at": {"$gte": start, "$lte": end}
        })
        
        if sprints > 0 or commitments_completed > 0:
            member_stats.append({
                "user_id": m["user_id"],
                "name": user_doc.get("name", "Member"),
                "picture": user_doc.get("picture"),
                "sprints_completed": sprints,
                "tasks_completed": commitments_completed
            })
    
    member_stats.sort(key=lambda x: x["sprints_completed"], reverse=True)
    
    digest = CircleDigest(
        circle_id=circle_id,
        date=date,
        messages=messages,
        member_stats=member_stats,
        generated_at=datetime.now(timezone.utc).isoformat()
    )
    
    # Save or update digest
    await db.circle_digests.update_one(
        {"circle_id": circle_id, "date": date},
        {"$set": digest.model_dump()},
        upsert=True
    )
    
    return {"status": "generated", "digest_id": digest.digest_id, "message_count": len(messages), "members_with_activity": len(member_stats)}


# ======
# STRIPE SUBSCRIPTION ROUTES
# ======

@api_router.get("/subscription/tiers")
async def get_subscription_tiers():
    """Get available subscription tiers"""
    # Historical tiers remain in billing models for existing subscribers only.
    return {tier_id: tier.model_dump() for tier_id, tier in SUBSCRIPTION_TIERS.items() if tier_id != "student"}


def _pro_access_without_stripe_customer(user: dict):
    """Describe valid Pro access that has no personal Stripe customer.

    Permanent complimentary members are deliberately stored as active/pro with
    no Stripe ids. Team members can have the same shape because the team lead
    owns billing. Neither group should ever be sent to Checkout merely because
    there is no personal Billing Portal to open.
    """
    permanent_tier = _permanent_access_tier(user)
    tier = permanent_tier or user.get("subscription_tier")
    if user.get("stripe_customer_id"):
        return None
    if not permanent_tier and (
        user.get("subscription_status") != "active"
        or tier != "pro"
    ):
        return None

    if user.get("team_id"):
        access_type = "team"
    elif permanent_tier or not user.get("stripe_subscription_id"):
        access_type = "permanent"
    else:
        # Defensive data-integrity case: access is active, but the customer id
        # needed for Stripe Portal is missing. Preserve access without claiming
        # that a payment is due.
        access_type = "pro"

    return {
        "has_subscription": False,
        "has_pro_access": True,
        "access_type": access_type,
        "tier": tier,
        "status": "active",
    }


async def _billing_access_without_stripe_customer(user: dict):
    """Describe effective, non-Stripe access for the in-app Billing view.

    Keep the existing permanent/team response contract used by the portal helper.
    Other entitlements are resolved through the shared freemium service so a
    complimentary OneDay member or an unexpired trial is not incorrectly sent
    to checkout or labeled permanent.
    """
    if user.get("stripe_customer_id"):
        return None

    existing_access = _pro_access_without_stripe_customer(user)
    if existing_access:
        return existing_access

    from services.freemium import has_authoritative_oneday_access, has_pro_access

    if await has_authoritative_oneday_access(user, db):
        return {
            "has_subscription": False,
            "has_pro_access": True,
            "access_type": "oneday",
            "tier": "pro",
            "status": "active",
        }

    # Do not let a denormalized OneDay flag become a billing-visible entitlement
    # when there is no canonical membership or durable monthly-code claim.
    effective_user = {**user, "oneday_cohort_member": False}
    if not await has_pro_access(effective_user, db):
        return None

    status = str(user.get("subscription_status") or "active").lower()
    tier = str(user.get("subscription_tier") or "free").lower()
    access_type = "team" if user.get("team_id") else "included"

    # Preserve a real trial as a trial rather than implying permanent access.
    if not user.get("team_id") and status in {"trialing", "needs_checkout"}:
        trial_end = user.get("trial_expires_at")
        if isinstance(trial_end, str):
            try:
                trial_end = datetime.fromisoformat(trial_end.strip().replace("Z", "+00:00"))
            except ValueError:
                trial_end = None
        if isinstance(trial_end, datetime):
            if trial_end.tzinfo is None:
                trial_end = trial_end.replace(tzinfo=timezone.utc)
            if trial_end.astimezone(timezone.utc) > datetime.now(timezone.utc):
                access_type = "trial"

    return {
        "has_subscription": False,
        "has_pro_access": True,
        "access_type": access_type,
        "tier": "pro" if tier == "free" else tier,
        "status": status,
        **({"trial_expires_at": user.get("trial_expires_at")} if access_type == "trial" else {}),
    }


@api_router.post("/subscription/portal")
async def create_billing_portal_session(request: Request):
    """Create a Stripe Billing Portal session.
    Authenticated user is redirected to the Stripe-hosted portal where they can:
      - Update card / payment method
      - Cancel subscription
      - View invoices
      - Switch between monthly and annual
    Falls back to /pick-plan if the user has no stripe_customer_id (e.g., trial signup
    that did not complete checkout).
    """
    import stripe
    
    user = await get_user_from_request(request)
    body = await request.json()
    from services.billing_urls import trusted_billing_origin
    return_origin = trusted_billing_origin(
        body.get("return_url") or os.environ.get("FRONTEND_URL", "https://upsprint.io")
    )
    return_url = f"{return_origin}/app"
    
    customer_id = user.get("stripe_customer_id")
    if not customer_id:
        pro_access = _pro_access_without_stripe_customer(user)
        if pro_access:
            return {
                "requires_checkout": False,
                **pro_access,
            }
        # User never completed Stripe Checkout (e.g., needs_checkout state).
        # Tell the frontend to send them to /pick-plan instead.
        return {"requires_checkout": True}
    
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    stripe.api_key = api_key
    
    try:
        session = (await stripe.billing_portal.Session.create_async(
            customer=customer_id,
            return_url=return_url,
        ))
    except stripe.error.InvalidRequestError as e:
        # Most common cause: portal not configured in Stripe dashboard for the active mode.
        logger.error(f"Stripe portal create failed: {e}")
        raise HTTPException(
            status_code=503,
            detail="Billing portal is temporarily unavailable. Try again in a few minutes.",
        )
    except Exception as e:
        logger.error(f"Stripe portal unexpected error: {e}")
        raise HTTPException(status_code=500, detail="Could not create portal session")
    
    return {"url": session.url}

def _sobj(obj):
    """Stripe v15 StripeObject has no dict .get(); normalize to a plain dict.

    Accepts a StripeObject, dict, or None and always returns a dict so callers
    can use dict-style access safely.
    """
    if obj is None:
        return {}
    if isinstance(obj, dict):
        return obj
    to_dict = getattr(obj, "to_dict", None)
    if callable(to_dict):
        try:
            return to_dict()
        except Exception:
            pass
    return obj


@api_router.get("/billing/subscription")
async def get_billing_subscription(request: Request):
    """Return the authenticated user's current subscription for the in-app Billing view.

    Shape (has_subscription: true):
      {
        has_subscription: true,
        plan: {name, interval, amount_cents, currency},
        status: "active" | "trialing" | ...,
        cancel_at_period_end: bool,
        current_period_end: <unix seconds>,        # renewal / access-end date
        next_charge: {amount_cents, currency, date} | null,
        payment_method: {brand, last4, exp_month, exp_year} | null,
        billing_history: [ {date, amount_cents, currency, status, hosted_invoice_url}, ... ]
      }

    Honest non-Stripe states:
      - {has_subscription: false} for users with no Stripe subscription.
      - {has_subscription: false, has_pro_access: true, access_type: ...} for
        permanent/team/OneDay/trial or other effective Pro access that requires
        no personal payment. OneDay uses canonical membership or a durable code
        claim; a valid trial remains labeled as a trial, not permanent.
      - 503 when Stripe itself errors — we never invent numbers.

    Stripe SDK v15: StripeObject has no dict .get(); call .to_dict() before dict-style
    access. Attribute access (.id / .url) stays valid on the raw objects.
    """
    import stripe

    user = await get_user_from_request(request)
    customer_id = user.get("stripe_customer_id")
    subscription_id = user.get("stripe_subscription_id")

    if not customer_id:
        pro_access = await _billing_access_without_stripe_customer(user)
        if pro_access:
            return pro_access
        return {"has_subscription": False}

    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=500, detail="Stripe not configured")
    stripe.api_key = api_key

    try:
        sub = None
        # Prefer the id we stored; fall back to the customer's active/trialing sub.
        if subscription_id:
            try:
                sub = (await stripe.Subscription.retrieve_async(
                    subscription_id, expand=["items.data.price"]
                )).to_dict()
            except stripe.error.InvalidRequestError:
                sub = None  # stale id — fall through to a customer lookup

        if sub is None:
            for status in ("active", "trialing", "past_due"):
                subs = (await stripe.Subscription.list_async(
                    customer=customer_id, status=status, limit=1,
                    expand=["data.items.data.price"],
                )).to_dict()
                if subs.get("data"):
                    sub = subs["data"][0]
                    break

        if sub is None or sub.get("status") not in ("active", "trialing", "past_due"):
            return {"has_subscription": False}

        # --- Plan (from the subscription's first price line) ---
        items = (sub.get("items") or {}).get("data") or []
        price = (items[0].get("price") if items else {}) or {}
        product = price.get("product")
        plan_name = None
        if isinstance(product, dict):
            plan_name = product.get("name")
        if not plan_name:
            plan_name = price.get("nickname") or "UpSprint.io"
        recurring = price.get("recurring") or {}
        plan = {
            "name": plan_name,
            "interval": recurring.get("interval"),
            "amount_cents": price.get("unit_amount"),
            "currency": (price.get("currency") or "usd").upper(),
        }

        from services.stripe_payloads import subscription_period_end
        current_period_end = subscription_period_end(sub)
        cancel_at_period_end = bool(sub.get("cancel_at_period_end"))

        # --- Next charge: nothing more is owed if it cancels at period end ---
        next_charge = None
        if not cancel_at_period_end:
            next_charge = {
                "amount_cents": price.get("unit_amount"),
                "currency": (price.get("currency") or "usd").upper(),
                "date": current_period_end,
            }

        # --- Payment method (customer's default card) ---
        payment_method = None
        try:
            customer = (await stripe.Customer.retrieve_async(
                customer_id,
                expand=["invoice_settings.default_payment_method"],
            )).to_dict()
            inv_settings = customer.get("invoice_settings") or {}
            pm = inv_settings.get("default_payment_method")
            if isinstance(pm, str) and pm:
                pm = (await stripe.PaymentMethod.retrieve_async(pm)).to_dict()
            if isinstance(pm, dict) and pm.get("card"):
                card = pm["card"]
                payment_method = {
                    "brand": card.get("brand"),
                    "last4": card.get("last4"),
                    "exp_month": card.get("exp_month"),
                    "exp_year": card.get("exp_year"),
                }
        except stripe.error.StripeError as e:
            # Card summary is non-critical; log and continue without fabricating one.
            logger.error(f"billing: payment method lookup failed: {e}")

        # --- Recent billing history (last ~12 invoices) ---
        billing_history = []
        try:
            invoices = (await stripe.Invoice.list_async(customer=customer_id, limit=12)).to_dict()
            for inv in invoices.get("data") or []:
                billing_history.append({
                    "date": inv.get("created"),
                    "amount_cents": inv.get("amount_paid")
                        if inv.get("amount_paid") is not None
                        else inv.get("amount_due"),
                    "currency": (inv.get("currency") or "usd").upper(),
                    "status": inv.get("status"),
                    "hosted_invoice_url": inv.get("hosted_invoice_url"),
                })
        except stripe.error.StripeError as e:
            logger.error(f"billing: invoice list failed: {e}")

        return {
            "has_subscription": True,
            "plan": plan,
            "status": sub.get("status"),
            "cancel_at_period_end": cancel_at_period_end,
            "current_period_end": current_period_end,
            "next_charge": next_charge,
            "payment_method": payment_method,
            "billing_history": billing_history,
        }
    except stripe.error.StripeError as e:
        logger.error(f"billing: Stripe error loading subscription: {e}")
        raise HTTPException(
            status_code=503,
            detail="Billing details are temporarily unavailable. Try again in a few minutes.",
        )


@api_router.post("/subscription/checkout")
async def create_checkout_session(request: Request):
    """Create a Stripe checkout session for recurring subscription"""
    import stripe
    
    body = await request.json()
    tier = body.get("tier", "pro")
    if tier == "student":
        raise HTTPException(status_code=410, detail="Student pricing is no longer available. Please choose a current plan.")
    
    # Try to get user, but don't require authentication
    user = None
    try:
        user = await get_user_from_request(request)
    except HTTPException:
        pass  # User not authenticated - that's OK for checkout
    
    billing_period = body.get("billing_period", "monthly")  # "monthly" or "annual"
    origin_url = body.get("origin_url")
    guest_email = body.get("email")  # Optional email for unauthenticated users
    
    if not origin_url:
        raise HTTPException(status_code=400, detail="origin_url required")
    from services.billing_urls import trusted_billing_origin
    origin_url = trusted_billing_origin(origin_url)
    
    if tier not in ["pro", "coaching"]:
        raise HTTPException(status_code=400, detail="Invalid tier")
    
    # Display amounts follow SUBSCRIPTION_TIERS; checkout resolves an existing
    # Stripe catalog Price, never a caller-supplied or inline amount.
    
    if tier != "pro":
        raise HTTPException(status_code=400, detail="This tier doesn't have subscription pricing")
    
    
    if billing_period not in ("monthly", "annual"):
        raise HTTPException(status_code=400, detail=f"Invalid billing period: {billing_period}")

    # This offer collects no card until the card-free trial is over. Never
    # accidentally bill an early visitor to the plan page before day seven.
    from services.freemium import _as_datetime
    card_free_trial_end = _as_datetime((user or {}).get("trial_expires_at"))
    if (
        (user or {}).get("workspace_trial_started_at")
        and card_free_trial_end
        and card_free_trial_end > datetime.now(timezone.utc)
        and (user or {}).get("subscription_status") == "trialing"
    ):
        raise HTTPException(status_code=409, detail="Your trial is still active. Choose a subscription when your 7 days end.")
    
    tier_info = SUBSCRIPTION_TIERS[tier]
    amount = tier_info.price_monthly if billing_period == "monthly" else tier_info.price_annual
    
    api_key = os.environ.get("STRIPE_API_KEY")
    stripe.api_key = api_key

    # Resolve the catalog Price (Stripe is the source of truth). Fails closed:
    # if the price is missing we 503 rather than charge a stale inline amount.
    from services.stripe_catalog import resolve_price_id, CatalogError
    try:
        price_id = resolve_price_id(f"{tier}_{billing_period}")
    except CatalogError as e:
        logger.error(f"Subscription checkout: catalog price unavailable for {tier}_{billing_period}: {e}")
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable. Please try again shortly.")

    success_url = f"{origin_url}/subscription/success?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{origin_url}/subscription/cancel"
    
    # For unauthenticated users, generate a temporary ID
    user_id = user["user_id"] if user else f"pending_{uuid.uuid4().hex[:12]}"
    email = user["email"] if user else (guest_email or "")

    # If user is a RETURNING customer (canceled/expired with prior Stripe customer),
    # reuse the customer and SKIP trial — Stripe rejects re-trials for the same customer.
    existing_stripe_customer_id = (user or {}).get("stripe_customer_id")
    is_returning_customer = bool(existing_stripe_customer_id)

    # Users whose in-app 7-day trial has already ENDED get no second free week
    # at checkout — they pay from day one. (Without this, an expired-trial user
    # with no prior Stripe customer would get trial_period_days=7 again, i.e.
    # 14 free days total.)
    trial_already_used = (user or {}).get("subscription_status") in {
        "expired", "canceled", "incomplete_expired", "unpaid", "past_due",
    }
    _trial_exp = (user or {}).get("trial_expires_at")
    if not trial_already_used and _trial_exp:
        try:
            trial_already_used = datetime.now(timezone.utc) >= datetime.fromisoformat(
                _trial_exp.replace("Z", "+00:00")
            )
        except Exception:
            pass

    try:
        # Build base params then conditionally include trial / customer
        session_params = {
            "mode": "subscription",
            "payment_method_types": ["card"],
            "line_items": [{
                "price": price_id,
                "quantity": 1,
            }],
            "success_url": success_url,
            "cancel_url": cancel_url,
            "metadata": {
                "user_id": user_id,
                "email": email,
                "tier": tier,
                "billing_period": billing_period,
                "is_guest": "false" if user else "true",
                "is_returning_customer": "true" if is_returning_customer else "false",
            },
            "subscription_data": {
                "metadata": {
                    "user_id": user_id,
                    "tier": tier,
                    "billing_period": billing_period,
                }
            },
        }

        # Allow customer-facing discount codes (e.g. "JD" -> $15/mo Pro forever)
        # ONLY on the monthly Pro plan. This gate is the AUTHORITATIVE scoping: the
        # pinned Stripe API version silently ignores a coupon-level applies_to, so we
        # cannot rely on it (see services/stripe_catalog.py COUPONS). Keeping the promo
        # box off annual/student/team here — plus JD being the only active code — is what
        # confines the deal to monthly Pro. allow_promotion_codes surfaces Stripe's
        # native promo-code box on the hosted checkout page and cannot be combined with
        # an explicit discounts=[...] (we set neither here).
        if tier == "pro" and billing_period == "monthly":
            session_params["allow_promotion_codes"] = True

        if is_returning_customer:
            # Reuse existing Stripe customer; do NOT offer another trial
            session_params["customer"] = existing_stripe_customer_id
        else:
            # Signup is card-free. Checkout starts a paid subscription only
            # after the in-app trial, never another seven-day trial.
            session_params["customer_email"] = email if email else None

        checkout_session = (await stripe.checkout.Session.create_async(**session_params))
    except stripe.error.StripeError as e:
        logger.error(f"Stripe checkout error for user_id={user_id} email={email} returning={is_returning_customer}: {e}")
        raise HTTPException(status_code=400, detail=f"Stripe error: {str(e)}")
    
    # Create payment transaction record
    transaction = PaymentTransaction(
        user_id=user_id,
        email=email,
        amount=float(amount),
        session_id=checkout_session.id,
        subscription_tier=tier,
        billing_period=billing_period,
        payment_status="pending"
    )
    
    txn_doc = transaction.model_dump()
    txn_doc["created_at"] = txn_doc["created_at"].isoformat()
    txn_doc["updated_at"] = txn_doc["updated_at"].isoformat()
    txn_doc["is_guest"] = user is None  # Track if this was a guest checkout
    await db.payment_transactions.insert_one(txn_doc)
    
    return {"url": checkout_session.url, "session_id": checkout_session.id}

@api_router.get("/subscription/status/{session_id}")
async def get_checkout_status(session_id: str, request: Request):
    """Get status of a checkout session - works with or without authentication"""
    import stripe
    
    # Try to get user, but don't require authentication
    user = None
    try:
        user = await get_user_from_request(request)
    except HTTPException:
        pass
    
    # Find transaction by session_id (don't filter by user_id for guest checkouts)
    transaction = await db.payment_transactions.find_one(
        {"session_id": session_id},
        {"_id": 0}
    )
    
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    
    is_guest = transaction.get("is_guest", False)
    # A paid checkout must never grant access to whoever happens to poll it.
    # Guest sessions retain their existing session-id capability flow.
    if not is_guest:
        if not user:
            raise HTTPException(status_code=401, detail="Authentication required")
        if user["user_id"] != transaction.get("user_id"):
            raise HTTPException(status_code=403, detail="This checkout belongs to another account")
    
    # If already processed, return cached status
    if transaction.get("payment_status") in {"paid", "completed"}:
        return {
            "status": "complete",
            "payment_status": transaction.get("payment_status"),
            "tier": transaction.get("subscription_tier"),
            "billing_period": transaction.get("billing_period"),
            "is_guest": is_guest,
            "email": transaction.get("email", ""),
            "trial_active": transaction.get("payment_status") == "completed",
        }
    
    # Check with Stripe
    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable")
    stripe.api_key = api_key
    try:
        status = (await stripe.checkout.Session.retrieve_async(session_id)).to_dict()
    except stripe.StripeError:
        raise HTTPException(status_code=503, detail="Billing is temporarily unavailable")
    
    # Subscription with trial: payment_status will be "no_payment_required" but checkout itself
    # is complete. Treat that as a successful trial start.
    is_trial_start = (
        status.get("status") == "complete"
        and status.get("payment_status") == "no_payment_required"
    )
    
    # Update transaction if paid OR trial started
    if status.get("payment_status") == "paid" and transaction.get("payment_status") != "paid":
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {
                "payment_status": "paid",
                "updated_at": datetime.now(timezone.utc).isoformat()
            }}
        )
        
        # Update user subscription only if user exists (not guest)
        if user and not is_guest:
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {
                    "subscription_tier": transaction["subscription_tier"],
                    "subscription_status": "active",
                    "stripe_customer_id": status.get("customer"),
                    "stripe_subscription_id": status.get("subscription"),
                }}
            )
    elif is_trial_start and transaction.get("payment_status") != "completed":
        # Trial start: card captured, subscription created in trialing status.
        # The webhook (checkout.session.completed) will also fire and persist the
        # user-level subscription state. This branch covers the polling path.
        await db.payment_transactions.update_one(
            {"session_id": session_id},
            {"$set": {
                "payment_status": "completed",
                "updated_at": datetime.now(timezone.utc).isoformat()
            }}
        )
        if user and not is_guest:
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {
                    "subscription_tier": transaction["subscription_tier"],
                    "subscription_status": "trialing",
                }}
            )
    
    return {
        "status": status.get("status"),
        "payment_status": "completed" if is_trial_start else status.get("payment_status"),
        "tier": transaction.get("subscription_tier"),
        "billing_period": transaction.get("billing_period"),
        "is_guest": is_guest,
        "email": transaction.get("email", ""),
        "trial_active": is_trial_start,
    }

def send_trial_ending_email(user: dict) -> None:
    """Send a 'trial ends in 2 days' reminder email via Brevo. Triggered by Stripe trial_will_end webhook (~3 days before charge)."""
    try:
        from emails import get_email_service, EmailRecipient
    except ImportError:
        logger.error("Email service unavailable for trial reminder")
        return
    
    name = user.get("name") or (user.get("email") or "").split("@")[0]
    email = user.get("email")
    if not email:
        return
    
    html = f"""<html><body style="font-family: Georgia, serif; padding: 0; margin: 0; background-color: #FDFAF4;">
      <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #2C2410; font-size: 28px; margin: 0; letter-spacing: -0.02em;">Your trial ends in 2 days.</h1>
          <p style="color: #6B7280; margin-top: 10px; font-size: 14px;">No surprise. Cancel anytime.</p>
        </div>
        <div style="background: white; border-radius: 16px; padding: 30px; box-shadow: 0 2px 10px rgba(0,0,0,0.05); border: 1px solid #E8D4A0;">
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">Hi {name.split()[0] if name else 'there'},</p>
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">A quick heads-up. Your 7-day free trial of UpSprint.io ends in 2 days. We will charge the card on file ($29/month or $265/year, whichever you picked).</p>
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">If UpSprint.io is not for you, cancel from the app before the trial ends and we will not charge you. No questions asked.</p>
          <div style="text-align: center; margin-top: 30px;">
            <a href="https://upsprint.io/app/settings" style="display: inline-block; background: #DC143C; color: white; padding: 14px 30px; border-radius: 50px; text-decoration: none; font-weight: bold;">Manage subscription</a>
          </div>
          <p style="color: #6B7280; font-size: 13px; line-height: 1.6; margin-top: 25px;">If you want to keep going, do nothing. The subscription will activate automatically and your sprints will continue.</p>
        </div>
        <div style="text-align: center; margin-top: 30px; color: #9CA3AF; font-size: 12px;">
          <p>Reply to this email anytime. A real person reads it.</p>
          <p style="margin-top: 5px;color:#C15E5F;">&copy; 2026 UpSprint.io</p>
        </div>
      </div></body></html>"""
    
    try:
        get_email_service().send_email(
            to=[EmailRecipient(email=email, name=name or email.split('@')[0])],
            subject="Your UpSprint.io trial ends in 2 days",
            html_content=html,
            tags=["trial-ending", "billing"],
        )
        logger.info(f"Trial-ending reminder sent to {email}")
    except Exception as e:
        logger.error(f"Brevo send failed (trial_ending): {e}")


def send_trial_converted_email(user: dict) -> bool:
    """Send a confirmation email after the first successful charge converts a trial to a paid subscription."""
    try:
        from emails import get_email_service, EmailRecipient
    except ImportError:
        logger.error("Email service unavailable for trial-converted email")
        return False
    
    name = user.get("name") or (user.get("email") or "").split("@")[0]
    email = user.get("email")
    if not email:
        return False
    
    html = f"""<html><body style="font-family: Georgia, serif; padding: 0; margin: 0; background-color: #FDFAF4;">
      <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <div style="text-align: center; margin-bottom: 30px;">
          <h1 style="color: #2C2410; font-size: 28px; margin: 0; letter-spacing: -0.02em;">You are in.</h1>
          <p style="color: #C5A059; margin-top: 10px; font-size: 14px; letter-spacing: 0.1em; text-transform: uppercase;">Subscription active</p>
        </div>
        <div style="background: white; border-radius: 16px; padding: 30px; border: 1px solid #E8D4A0;">
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">Hi {name.split()[0] if name else 'there'},</p>
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">Your trial converted. Your subscription is now active. Receipt will arrive separately from Stripe.</p>
          <p style="color: #2C2410; font-size: 16px; line-height: 1.6;">Six sprints a day. One Circle a week. Let us go.</p>
          <div style="text-align: center; margin-top: 30px;">
            <a href="https://upsprint.io/app" style="display: inline-block; background: #DC143C; color: white; padding: 14px 30px; border-radius: 50px; text-decoration: none; font-weight: bold;">Open upsprint.io</a>
          </div>
        </div>
        <div style="text-align: center; margin-top: 30px; color: #9CA3AF; font-size: 12px;">
          <p>You can cancel anytime in app settings.</p>
          <p style="margin-top: 5px;color:#C15E5F;">&copy; 2026 UpSprint.io</p>
        </div>
      </div></body></html>"""
    
    try:
        result = get_email_service().send_email(
            to=[EmailRecipient(email=email, name=name or email.split('@')[0])],
            subject="Welcome to UpSprint.io. Subscription active.",
            html_content=html,
            tags=["trial-converted", "billing"],
            idempotency_key=f"billing-first-paid:{user['user_id']}",
        )
        return result.get("status") == "sent"
    except Exception as e:
        logger.error("Subscription confirmation send failed: %s", type(e).__name__)
        return False


@api_router.post("/webhook/stripe")
async def stripe_webhook(request: Request):
    """Handle Stripe webhooks for both one-time payments and subscription lifecycle events."""
    import stripe
    from services.stripe_payloads import invoice_subscription_id
    
    body = await request.body()
    signature = request.headers.get("Stripe-Signature")
    
    api_key = os.environ.get("STRIPE_API_KEY")
    webhook_secret = os.environ.get("STRIPE_WEBHOOK_SECRET")
    stripe.api_key = api_key
    
    if not webhook_secret:
        logger.error("STRIPE_WEBHOOK_SECRET not configured")
        raise HTTPException(status_code=503, detail="Webhook secret not configured")
    
    # Verify and parse the event using raw stripe SDK so we get all subscription events.
    try:
        event = stripe.Webhook.construct_event(body, signature, webhook_secret).to_dict()
    except ValueError:
        logger.error("Invalid Stripe webhook payload")
        raise HTTPException(status_code=400, detail="Invalid payload")
    except stripe.error.SignatureVerificationError:
        logger.error("Invalid Stripe webhook signature")
        raise HTTPException(status_code=400, detail="Invalid signature")
    
    event_type = event["type"]
    obj = event["data"]["object"]
    logger.info(f"Stripe webhook received: {event_type}")
    from services.stripe_event_guard import claim_event, finish_event
    event_owner = await claim_event(db, event)
    if event_owner is None:
        return {"status": "duplicate"}

    async def reconcile_subscription(subscription_id):
        """Events are notifications, not snapshots of today's billing state.

        Read local revisions BEFORE retrieving Stripe's current subscription.
        CAS then prevents an older in-flight retrieval overwriting another
        reconciliation. Identity in every write also fences checkout replacement.
        Never fall back to customer id: a customer can have independent personal
        and team subscriptions (and historical, replaced subscriptions).
        """
        if not subscription_id:
            return None, None
        user = await db.users.find_one(
            {"stripe_subscription_id": subscription_id}, {"_id": 0})
        team = await db.teams.find_one(
            {"stripe_subscription_id": subscription_id}, {"_id": 0})
        if not user and not team:
            return None, None
        current = (await stripe.Subscription.retrieve_async(subscription_id)).to_dict()
        status = current.get("status")
        if current.get("id") != subscription_id or not status:
            raise ValueError("Incomplete Stripe subscription reconciliation")

        for collection, record, identity, status_field in (
            (db.teams, team, "team_id", "stripe_subscription_status"),
            (db.users, user, "user_id", "subscription_status"),
        ):
            if not record:
                continue
            revision = record.get("stripe_billing_revision")
            query = {
                identity: record[identity],
                "stripe_subscription_id": subscription_id,
                "stripe_billing_revision": revision if revision is not None else {"$exists": False},
            }
            fields = {status_field: status}
            if identity == "team_id":
                fields["cancel_at_period_end"] = bool(current.get("cancel_at_period_end"))
            elif status == "active":
                tier = record.get("subscription_tier")
                fields["subscription_tier"] = tier if tier in (
                    "pro", "student", "team", "coaching", "group", "organization",
                ) else "pro"
            elif status == "canceled":
                fields["subscription_tier"] = "expired"
            result = await collection.update_one(query, {
                "$set": fields,
                "$inc": {"stripe_billing_revision": 1},
            })
            if not result.matched_count:
                # Stripe will retry against the new local revision/identity.
                raise RuntimeError("Concurrent Stripe billing reconciliation")
        return user, status
    
    try:
        if event_type == "checkout.session.completed":
            # Subscription Checkout completed. For subscriptions with trial_period_days,
            # this fires immediately with payment_status="no_payment_required".
            session_id = obj.get("id")
            customer_id = obj.get("customer")
            subscription_id = obj.get("subscription")
            metadata = obj.get("metadata", {}) or {}
            user_id = metadata.get("user_id")
            tier = metadata.get("tier", "pro")

            # Branch: team subscriptions are handled by routes.teams.
            if metadata.get("kind") == "team":
                from routes.teams import handle_team_checkout_completed
                # Deliberately let activation failures reach the webhook error
                # path below: Stripe must receive a non-2xx and retry.
                await handle_team_checkout_completed(obj, stripe)
                await finish_event(db, event, event_owner, "completed")
                return {"status": "ok", "team": True}
            
            # Update transaction record
            await db.payment_transactions.update_one(
                {"session_id": session_id},
                {"$set": {
                    "payment_status": "paid" if obj.get("payment_status") == "paid" else "completed",
                    "stripe_customer_id": customer_id,
                    "stripe_subscription_id": subscription_id,
                    "checkout_email": (
                        ((obj.get("customer_details") or {}).get("email"))
                        or obj.get("customer_email") or ""
                    ).strip().lower() or None,
                    "updated_at": datetime.now(timezone.utc).isoformat()
                }}
            )
            
            # Pull subscription details to determine status and trial_end
            sub_status = "trialing"
            trial_end_iso = None
            if subscription_id:
                try:
                    sub = (await stripe.Subscription.retrieve_async(subscription_id)).to_dict()
                    sub_status = sub.get("status", "trialing")
                    trial_end = sub.get("trial_end")
                    if trial_end:
                        trial_end_iso = datetime.fromtimestamp(trial_end, tz=timezone.utc).isoformat()
                except Exception:
                    # Acknowledge only after authoritative status is available.
                    # Otherwise Stripe must retry rather than leave access stuck.
                    raise
            
            if user_id:
                update_fields = {
                    "subscription_tier": tier,
                    "subscription_status": sub_status,
                    "stripe_customer_id": customer_id,
                    "stripe_subscription_id": subscription_id,
                }
                if trial_end_iso:
                    update_fields["trial_expires_at"] = trial_end_iso
                await db.users.update_one({"user_id": user_id}, {"$set": update_fields})
                logger.info(f"User {user_id} subscription created: status={sub_status}")
        
        elif event_type == "customer.subscription.trial_will_end":
            # Stripe fires this 3 days before trial_end. Send a Day-5-style reminder email.
            subscription_id = obj.get("id")
            customer_id = obj.get("customer")
            trial_end = obj.get("trial_end")
            
            user = await db.users.find_one(
                {"stripe_subscription_id": subscription_id},
                {"_id": 0}
            )
            if not user:
                user = await db.users.find_one({"stripe_customer_id": customer_id}, {"_id": 0})
            
            if user:
                # Update trial_expires_at to keep DB in sync with Stripe
                if trial_end:
                    trial_end_iso = datetime.fromtimestamp(trial_end, tz=timezone.utc).isoformat()
                    await db.users.update_one(
                        {"user_id": user["user_id"]},
                        {"$set": {"trial_expires_at": trial_end_iso}}
                    )
                # Send reminder email (idempotent: only once per subscription)
                if not user.get("trial_reminder_sent"):
                    try:
                        send_trial_ending_email(user)
                        await db.users.update_one(
                            {"user_id": user["user_id"]},
                            {"$set": {"trial_reminder_sent": True}}
                        )
                    except Exception as e:
                        logger.error(f"Failed to send trial-ending email to {user.get('email')}: {e}")
        
        elif event_type in ("invoice.payment_succeeded", "invoice.paid"):
            # First successful charge after trial OR a renewal. Mark subscription as active and tier=pro.
            # Stripe fires both invoice.paid and invoice.payment_succeeded for the same payment;
            # the handler is idempotent (subscription_status active write + once-only email flag).
            subscription_id = invoice_subscription_id(obj)
            customer_id = obj.get("customer")
            billing_reason = obj.get("billing_reason")  # subscription_create, subscription_cycle, subscription_update
            _amount_paid = int(obj.get("amount_paid") or 0)
            _invoice_id = obj.get("id")

            # Record revenue independently of account linkage. A Free-to-Pro
            # checkout can create its first account after Stripe has already
            # delivered this invoice event. The analytics ledger is keyed by
            # invoice id, and an eventual replay attaches the account once.
            from services.stripe_invoice_analytics import (
                build_invoice_analytics_record,
                persist_invoice_analytics_record,
            )

            _invoice_record = build_invoice_analytics_record(
                obj,
                event_created=event.get("created"),
                recorded_at=datetime.now(timezone.utc).isoformat(),
            )
            if _invoice_record:
                _analytics_user = None
                _analytics_subscription_id = _invoice_record["stripe_subscription_id"]
                _analytics_customer_id = _invoice_record["stripe_customer_id"]
                if _analytics_subscription_id:
                    _analytics_user = await db.users.find_one(
                        {"stripe_subscription_id": _analytics_subscription_id},
                        {"_id": 0},
                    )
                if not _analytics_user and _analytics_customer_id:
                    _analytics_user = await db.users.find_one(
                        {"stripe_customer_id": _analytics_customer_id},
                        {"_id": 0},
                    )

                try:
                    await persist_invoice_analytics_record(
                        db.stripe_revenue_events,
                        _invoice_record,
                        user_id=_analytics_user.get("user_id") if _analytics_user else None,
                        users_collection=db.users,
                    )
                except Exception as analytics_error:
                    # Analytics must not block access updates or cause an
                    # unresolvable linkage conflict to retry forever.
                    logger.error("Stripe invoice analytics failed: event=%s invoice=%s error=%s",
                                 event["id"], obj.get("id"), type(analytics_error).__name__)
                    await db.stripe_events.update_one(
                        {"_id": event["id"], "owner": event_owner},
                        {"$set": {"analytics_error": type(analytics_error).__name__,
                                  "invoice_id": obj.get("id")}},
                    )
            
            if subscription_id and _amount_paid > 0:
                user, current_status = await reconcile_subscription(subscription_id)
                
                if user and current_status == "active":
                    # Preserve the tier the user signed up for (set earlier by
                    # checkout.session.completed from the subscription metadata).
                    # Hard-coding "pro" here would silently upgrade student / team /
                    # coaching subscribers to Pro on their first invoice.
                    _cur_tier = user.get("subscription_tier")
                    _paid_tier = _cur_tier if _cur_tier in ("pro", "student", "team", "coaching") else "pro"
                    update_fields = {}
                    # For first charge after trial, send a confirmation email
                    if billing_reason in {"subscription_create", "subscription_cycle"} and not user.get("trial_converted_email_sent"):
                        try:
                            if send_trial_converted_email(user):
                                update_fields["trial_converted_email_sent"] = True
                        except Exception as e:
                            logger.error(f"Failed to send trial-converted email to {user.get('email')}: {e}")
                    
                    if update_fields:
                        await db.users.update_one(
                            {"user_id": user["user_id"], "stripe_subscription_id": subscription_id},
                            {"$set": update_fields}
                        )
                    logger.info(f"User {user['user_id']} subscription active (billing_reason={billing_reason})")

                    # Admin "new paid subscriber" alert — first time real money
                    # moves for this user. amount_paid > 0 excludes $0 invoices
                    # (trial starts); the atomic claim below makes it once-only
                    # even though Stripe fires invoice.paid AND
                    # invoice.payment_succeeded for the same payment, and this
                    # handler also runs on every monthly renewal.
                    try:
                        if _amount_paid > 0:
                            _claim = await db.users.update_one(
                                {"user_id": user["user_id"], "admin_paid_alert_sent": {"$ne": True}},
                                {"$set": {"admin_paid_alert_sent": True}},
                            )
                            if _claim.modified_count == 1:
                                from emails import schedule_admin_paid_conversion
                                schedule_admin_paid_conversion(user, {
                                    "tier": _paid_tier,
                                    "billing_reason": billing_reason,
                                    "amount_paid": _amount_paid,
                                    "currency": obj.get("currency"),
                                })
                    except Exception as _e:
                        logger.warning(f"Admin paid-conversion alert scheduling failed (non-fatal): {_e}")

                    # Server-side GA4 key event for subscription_started. Best-effort, never raises.
                    if billing_reason == "subscription_create":
                        try:
                            from services.ga4 import fire_event as _ga4_fire
                            await _ga4_fire(
                                "subscription_started",
                                {"plan": _paid_tier, "engagement_time_msec": "1"},
                                client_id=user["user_id"],
                            )
                        except Exception as _e:
                            logger.warning(f"GA4 subscription_started event failed (non-fatal): {_e}")
        
        elif event_type == "invoice.payment_failed":
            # An old failed invoice must not undo a subsequent payment recovery.
            subscription_id = invoice_subscription_id(obj)
            await reconcile_subscription(subscription_id)
        
        elif event_type == "customer.subscription.deleted":
            # Subscription canceled. Gate the app until they re-subscribe.
            subscription_id = obj.get("id")
            customer_id = obj.get("customer")
            cancellation_details = obj.get("cancellation_details") or {}
            user, current_status = await reconcile_subscription(subscription_id)
            
            if user and current_status == "canceled":
                logger.info(f"User {user['user_id']} subscription canceled")
                
                # Backup capture: if user canceled directly in Stripe portal (not via our /cancel endpoint)
                # we still want the feedback. Our endpoint sets metadata.ultradia_cancel_reason; if absent,
                # fall back to Stripe's enum feedback.
                metadata = obj.get("metadata") or {}
                if not metadata.get("ultradia_cancel_reason"):
                    fb = cancellation_details.get("feedback")
                    comment = cancellation_details.get("comment")
                    if fb or comment:
                        try:
                            await db.cancellation_feedback.insert_one({
                                "feedback_id": f"fb_{uuid.uuid4().hex[:12]}",
                                "user_id": user["user_id"],
                                "user_email": user.get("email"),
                                "user_name": user.get("name"),
                                "reason_key": f"stripe_{fb}" if fb else "stripe_unknown",
                                "reason_label": (fb or "Unknown").replace("_", " ").title(),
                                "comment": comment,
                                "allow_followup": False,
                                "stripe_subscription_id": subscription_id,
                                "stripe_customer_id": customer_id,
                                "source": "stripe_portal",
                                "outcome": "canceled",
                                "created_at": datetime.now(timezone.utc).isoformat(),
                            })
                        except Exception as e:
                            logger.error(f"Failed to record stripe-portal cancellation feedback: {e}")
        
        elif event_type == "customer.subscription.updated":
            await reconcile_subscription(obj.get("id"))
        
        await finish_event(db, event, event_owner, "completed")
        return {"status": "success", "event_type": event_type}
    except Exception as e:
        await finish_event(db, event, event_owner, "failed")
        logger.error(f"Webhook handler error for {event_type}: {e}")
        # A non-2xx response is required so Stripe retries transient database,
        # API, or processing failures instead of permanently dropping the event.
        raise HTTPException(status_code=500, detail="Stripe webhook processing failed")


class GuestRegistration(BaseModel):
    session_id: str
    email: EmailStr
    password: str
    name: str


@api_router.post("/subscription/complete-registration")
async def complete_guest_registration(data: GuestRegistration, response: Response = None):
    """Complete registration for a guest who paid via Stripe checkout"""
    
    # Find the transaction
    transaction = await db.payment_transactions.find_one(
        {"session_id": data.session_id},
        {"_id": 0}
    )
    
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    
    # The polling path writes "paid"; the checkout webhook writes "completed".
    # Accept both, or a payer whose webhook landed first could never register.
    if transaction.get("payment_status") not in ("paid", "completed"):
        raise HTTPException(status_code=400, detail="Payment not completed")
    
    if not transaction.get("is_guest", False):
        raise HTTPException(status_code=400, detail="This transaction is not a guest checkout")

    email = str(data.email).strip().lower()
    # Bind the account to the email the payer gave Stripe, not whatever the
    # request body says (otherwise one payment could mint an account for any email).
    checkout_email = (transaction.get("checkout_email") or "").strip().lower()
    if checkout_email and email != checkout_email:
        raise HTTPException(
            status_code=400,
            detail="Please use the same email address you used at checkout.",
        )
    if len(data.password or "") < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters.")
    
    # Check if email already exists (case-insensitive)
    existing_user = await db.users.find_one(
        {"email": {"$regex": f"^{re.escape(email)}$", "$options": "i"}}, {"_id": 0, "user_id": 1}
    )
    if existing_user:
        raise HTTPException(status_code=400, detail="Email already registered. Please login instead.")

    # Claim the transaction atomically so two concurrent requests can't both
    # create accounts from one payment.
    claim = await db.payment_transactions.update_one(
        {"session_id": data.session_id, "guest_account_created": {"$ne": True}},
        {"$set": {"guest_account_created": True, "guest_account_email": email}},
    )
    if claim.modified_count == 0:
        raise HTTPException(status_code=409, detail="An account was already created for this payment. Please log in.")
    
    # Create the user account
    user_id = str(uuid.uuid4())
    # Same salted hash as normal registration (this used to be unsalted
    # SHA-256, which verify_password can't read, so these users could never log in).
    password_hash = hash_password(data.password)
    
    new_user = {
        "user_id": user_id,
        "email": email,
        "password_hash": password_hash,
        "name": data.name,
        "auth_type": "email",
        "subscription_tier": transaction["subscription_tier"],
        "subscription_status": "active",
        "signup_access_type": "paid",
        "created_at": datetime.now(timezone.utc).isoformat(),
        # Link the Stripe identity written onto the transaction by the
        # checkout.session.completed webhook. Without this, later invoice /
        # subscription webhooks can never find this user (they look up by
        # stripe_subscription_id / stripe_customer_id), so renewals, card
        # failures and cancellations would silently not update the account.
        **({"stripe_customer_id": transaction["stripe_customer_id"]}
           if transaction.get("stripe_customer_id") else {}),
        **({"stripe_subscription_id": transaction["stripe_subscription_id"]}
           if transaction.get("stripe_subscription_id") else {}),
        # A guest-checkout account is born paid — the paid alert fires right
        # here, so mark it consumed to keep renewals from re-alerting.
        "admin_paid_alert_sent": True,
        "notifications": {
            "daily_digest": True,
            "digest_time": "07:00",
            "circle_activity": True,
            "sprint_reminders": True,
            "weekly_summary": True,
            "meeting_report_emails": True,
            "partner_match_alerts": True,
            "member_messages": True,
        }
    }
    
    await db.users.insert_one(new_user)

    # Notify admins of the new signup (production-only, best-effort).
    try:
        from emails import schedule_admin_new_signup
        schedule_admin_new_signup(new_user, "guest_checkout")
    except Exception as e:
        logger.error(f"Admin signup alert scheduling failed for {user_id}: {e}")

    # Paid-conversion alert: guests pay before the account exists, and the
    # invoice webhook may have fired before this user doc was created, so the
    # webhook hook can't be relied on for them — alert directly instead.
    try:
        from emails import schedule_admin_paid_conversion
        _txn_amount = transaction.get("amount")  # dollars (float) on this record
        schedule_admin_paid_conversion(new_user, {
            "tier": transaction.get("subscription_tier"),
            "billing_reason": "guest_checkout",
            "amount_paid": int(round(float(_txn_amount) * 100)) if _txn_amount else None,
            "currency": "usd",
        })
    except Exception as e:
        logger.error(f"Admin paid-conversion alert scheduling failed for {user_id}: {e}")

    # One-time welcome email (idempotent, best-effort) — same shared sender
    # every signup path uses.
    await _maybe_send_welcome_email(user_id, data.email, data.name or "")

    # Update the transaction with the real user_id
    await db.payment_transactions.update_one(
        {"session_id": data.session_id},
        {"$set": {
            "user_id": user_id,
            "email": data.email,
            "is_guest": False,
            "updated_at": datetime.now(timezone.utc).isoformat()
        }}
    )
    
    # Generate JWT token
    token_data = {
        "user_id": user_id,
        "email": data.email,
        "exp": datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRATION_DAYS)
    }
    token = jwt.encode(token_data, JWT_SECRET, algorithm=JWT_ALGORITHM)
    if response is not None:
        from services.browser_session_recovery import set_recovery_cookie
        set_recovery_cookie(response, token, decode_jwt_token)
    
    return {
        "token": token,
        "user": {
            "user_id": user_id,
            "email": data.email,
            "name": data.name,
            "subscription_tier": transaction["subscription_tier"],
            "subscription_status": "active"
        }
    }


# ======
# ANALYTICS ROUTES
# ======

@api_router.get("/analytics/individual")
async def get_individual_analytics(request: Request, days: int = 7):
    """Get individual analytics for the user"""
    user = await get_user_from_request(request)
    start_date = datetime.now(timezone.utc) - timedelta(days=days)
    start_date_str = start_date.strftime("%Y-%m-%d")
    
    # Sprint stats
    sprint_logs = await db.sprint_logs.find(
        {"user_id": user["user_id"], "date": {"$gte": start_date_str}},
        {"_id": 0}
    ).to_list(1000)
    
    completed_sprints = [l for l in sprint_logs if l.get("completed")]
    total_sprint_minutes = sum(l.get("duration_minutes", 0) for l in completed_sprints)
    
    # Commitment stats
    commitments = await db.commitments.find(
        {"user_id": user["user_id"]},
        {"_id": 0}
    ).to_list(1000)
    
    completed_commitments = [c for c in commitments if c.get("completed")]
    total_commitment_time = sum(c.get("duration_minutes", 0) or 0 for c in completed_commitments)
    
    # Calculate weekly data (last 7 days)
    weekly_data = []
    for i in range(7):
        day_date = (datetime.now(timezone.utc) - timedelta(days=6-i)).strftime("%Y-%m-%d")
        day_name = (datetime.now(timezone.utc) - timedelta(days=6-i)).strftime("%a")
        day_sprints = len([l for l in sprint_logs if l.get("date", "")[:10] == day_date and l.get("completed")])
        day_commitments = len([c for c in commitments if c.get("completed_at", "")[:10] == day_date])
        weekly_data.append({
            "day": day_name,
            "date": day_date,
            "sprints": day_sprints,
            "commitments": day_commitments,
            "target": 6  # Default target
        })
    
    # Previous period stats (for comparison)
    prev_start = start_date - timedelta(days=days)
    prev_start_str = prev_start.strftime("%Y-%m-%d")
    
    prev_sprint_logs = await db.sprint_logs.find(
        {"user_id": user["user_id"], "date": {"$gte": prev_start_str, "$lt": start_date_str}},
        {"_id": 0}
    ).to_list(1000)
    prev_completed_sprints = [l for l in prev_sprint_logs if l.get("completed")]
    prev_total_minutes = sum(l.get("duration_minutes", 0) for l in prev_completed_sprints)
    
    # Calculate changes
    sprint_rate = len(completed_sprints) / len(sprint_logs) * 100 if sprint_logs else 0
    prev_sprint_rate = len(prev_completed_sprints) / len(prev_sprint_logs) * 100 if prev_sprint_logs else 0
    sprint_rate_change = sprint_rate - prev_sprint_rate
    
    commitment_rate = len(completed_commitments) / len(commitments) * 100 if commitments else 0
    focus_hours = total_sprint_minutes / 60
    prev_focus_hours = prev_total_minutes / 60
    focus_hours_change = focus_hours - prev_focus_hours
    
    return {
        "period_days": days,
        "weekly_data": weekly_data,
        "metrics": {
            "sprint_completion": {
                "value": round(sprint_rate, 1),
                "change": round(sprint_rate_change, 1),
                "unit": "%"
            },
            "task_completion": {
                "value": round(commitment_rate, 1),
                "change": 0,  # Need previous period data
                "unit": "%"
            },
            "focus_hours": {
                "value": round(focus_hours, 1),
                "change": round(focus_hours_change, 1),
                "unit": "h"
            },
            "tasks_completed": {
                "value": len(completed_commitments),
                "change": 0,
                "unit": ""
            },
            "recovery_compliance": {
                "value": 75,  # Placeholder - need recovery tracking
                "change": 0,
                "unit": "%"
            }
        },
        "sprints": {
            "total": len(sprint_logs),
            "completed": len(completed_sprints),
            "total_minutes": total_sprint_minutes,
            "completion_rate": round(sprint_rate, 1),
            "average_daily": round(len(sprint_logs) / days, 1) if days > 0 else 0
        },
        "commitments": {
            "total": len(commitments),
            "completed": len(completed_commitments),
            "completion_rate": round(commitment_rate, 1),
            "total_duration_minutes": total_commitment_time
        }
    }

@api_router.get("/analytics/circle/{circle_id}")
async def get_circle_analytics(circle_id: str, request: Request, days: int = 30):
    """Get analytics for a circle (comparison data)"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    # Get all members
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(100)
    
    member_ids = [m["user_id"] for m in memberships]
    
    # Aggregate stats for all members
    member_stats = []
    for member_id in member_ids:
        sprint_logs = await db.sprint_logs.find(
            {"user_id": member_id, "date": {"$gte": start_date}},
            {"_id": 0}
        ).to_list(1000)
        
        completed = [l for l in sprint_logs if l.get("completed")]
        
        commitments = await db.commitments.find(
            {"user_id": member_id},
            {"_id": 0}
        ).to_list(1000)
        
        completed_commitments = [c for c in commitments if c.get("completed")]
        
        member_stats.append({
            "user_id": member_id,
            "is_current_user": member_id == user["user_id"],
            "sprint_count": len(sprint_logs),
            "sprint_completion_rate": len(completed) / len(sprint_logs) * 100 if sprint_logs else 0,
            "commitment_completion_rate": len(completed_commitments) / len(commitments) * 100 if commitments else 0
        })
    
    # Calculate averages
    avg_sprint_rate = sum(s["sprint_completion_rate"] for s in member_stats) / len(member_stats) if member_stats else 0
    avg_commitment_rate = sum(s["commitment_completion_rate"] for s in member_stats) / len(member_stats) if member_stats else 0
    
    # Rank members (anonymized)
    member_stats.sort(key=lambda x: x["sprint_completion_rate"], reverse=True)
    for i, stat in enumerate(member_stats):
        stat["rank"] = i + 1
        if not stat["is_current_user"]:
            stat["user_id"] = f"Member {i + 1}"  # Anonymize
    
    return {
        "period_days": days,
        "circle_averages": {
            "sprint_completion_rate": avg_sprint_rate,
            "commitment_completion_rate": avg_commitment_rate
        },
        "member_count": len(member_stats),
        "rankings": member_stats
    }


@api_router.get("/analytics/community")
async def get_community_analytics(request: Request):
    """Get community-wide analytics averages"""
    user = await get_user_from_request(request)
    
    # Get all users with some activity
    all_commitments = await db.commitments.find({}, {"_id": 0, "user_id": 1, "completed": 1}).to_list(10000)
    
    # Group by user
    user_stats = {}
    for c in all_commitments:
        uid = c.get("user_id")
        if uid not in user_stats:
            user_stats[uid] = {"total": 0, "completed": 0}
        user_stats[uid]["total"] += 1
        if c.get("completed"):
            user_stats[uid]["completed"] += 1
    
    # Calculate averages
    completion_rates = []
    for uid, stats in user_stats.items():
        if stats["total"] > 0:
            completion_rates.append(stats["completed"] / stats["total"] * 100)
    
    avg_commitment_rate = sum(completion_rates) / len(completion_rates) if completion_rates else 0
    
    # Get sprint data
    all_sprints = await db.sprint_logs.find({}, {"_id": 0, "user_id": 1, "completed": 1}).to_list(10000)
    
    sprint_user_stats = {}
    for s in all_sprints:
        uid = s.get("user_id")
        if uid not in sprint_user_stats:
            sprint_user_stats[uid] = {"total": 0, "completed": 0}
        sprint_user_stats[uid]["total"] += 1
        if s.get("completed"):
            sprint_user_stats[uid]["completed"] += 1
    
    sprint_rates = []
    for uid, stats in sprint_user_stats.items():
        if stats["total"] > 0:
            sprint_rates.append(stats["completed"] / stats["total"] * 100)
    
    avg_sprint_rate = sum(sprint_rates) / len(sprint_rates) if sprint_rates else 0
    
    return {
        "community_averages": {
            "sprint_completion_rate": round(avg_sprint_rate, 1),
            "commitment_completion_rate": round(avg_commitment_rate, 1),
            "recovery_compliance": 70  # Placeholder
        },
        "total_users": len(user_stats),
        "active_users": len([u for u in user_stats.values() if u["total"] > 0])
    }


@api_router.get("/accomplishments")
async def get_accomplishments(request: Request, period: str = "week"):
    """Get user accomplishments for a given period"""
    user = await get_user_from_request(request)
    
    # Calculate date range based on period
    now = datetime.now(timezone.utc)
    if period == "today":
        start_date = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "week":
        start_date = now - timedelta(days=7)
    elif period == "month":
        start_date = now - timedelta(days=30)
    else:  # all time
        start_date = datetime(2020, 1, 1, tzinfo=timezone.utc)
    
    start_date_str = start_date.isoformat()
    
    # Get completed commitments
    commitments = await db.commitments.find(
        {
            "user_id": user["user_id"],
            "completed": True,
            "$or": [
                {"completed_at": {"$gte": start_date_str}},
                {"updated_at": {"$gte": start_date_str}}
            ]
        },
        {"_id": 0}
    ).to_list(1000)
    
    # Get sprint logs
    sprint_logs = await db.sprint_logs.find(
        {
            "user_id": user["user_id"],
            "completed": True,
            "date": {"$gte": start_date.strftime("%Y-%m-%d")}
        },
        {"_id": 0}
    ).to_list(1000)
    
    # Calculate stats
    total_tasks = len(commitments)
    total_focus_minutes = sum(c.get("duration_minutes", 0) or 0 for c in commitments)
    total_sprints = len(sprint_logs)
    total_sprint_minutes = sum(s.get("duration_minutes", 0) or 0 for s in sprint_logs)
    
    # Group tasks by date for timeline
    tasks_by_date = {}
    for c in commitments:
        date_str = (c.get("completed_at") or c.get("updated_at", ""))[:10]
        if date_str:
            if date_str not in tasks_by_date:
                tasks_by_date[date_str] = []
            tasks_by_date[date_str].append({
                "id": c.get("id"),
                "title": c.get("title"),
                "duration_minutes": c.get("duration_minutes", 0),
                "priority": c.get("priority", "Med"),
                "type": "task"
            })
    
    # Add sprints to timeline
    for s in sprint_logs:
        date_str = s.get("date", "")[:10]
        if date_str:
            if date_str not in tasks_by_date:
                tasks_by_date[date_str] = []
            tasks_by_date[date_str].append({
                "id": s.get("id"),
                "title": f"Sprint {s.get('sprint_number', '')} Completed",
                "duration_minutes": s.get("duration_minutes", 75),
                "type": "sprint"
            })
    
    # Sort by date descending
    sorted_dates = sorted(tasks_by_date.keys(), reverse=True)
    timeline = [{"date": d, "items": tasks_by_date[d]} for d in sorted_dates]
    
    # Calculate streak (consecutive days with activity)
    all_dates = set()
    for c in commitments:
        date_str = (c.get("completed_at") or c.get("updated_at", ""))[:10]
        if date_str:
            all_dates.add(date_str)
    for s in sprint_logs:
        date_str = s.get("date", "")[:10]
        if date_str:
            all_dates.add(date_str)
    
    streak = 0
    check_date = now.date()
    while check_date.isoformat() in all_dates or (check_date + timedelta(days=1)).isoformat() in all_dates:
        if check_date.isoformat() in all_dates:
            streak += 1
        check_date -= timedelta(days=1)
    
    return {
        "period": period,
        "summary": {
            "tasks_completed": total_tasks,
            "sprints_completed": total_sprints,
            "total_focus_hours": round((total_focus_minutes + total_sprint_minutes) / 60, 1),
            "current_streak": streak
        },
        "timeline": timeline
    }


# ======
# COACH ROUTES
# ======



# ======
# COACH ROUTES
# ======

@api_router.get("/coach/clients")
async def get_coach_clients(request: Request):
    """Get all clients assigned to the current coach"""
    coach = await get_coach_from_request(request)
    
    clients = await db.users.find(
        {"coach_id": coach["coach_id"]},
        {"_id": 0, "password_hash": 0}
    ).to_list(100)
    
    result = []
    for client in clients:
        # Get execution stats
        total_sprints = await db.sprint_logs.count_documents({
            "user_id": client["user_id"],
            "completed": True
        })
        total_commitments = await db.commitments.count_documents({
            "user_id": client["user_id"]
        })
        completed_commitments = await db.commitments.count_documents({
            "user_id": client["user_id"],
            "completed": True
        })
        completion_rate = round((completed_commitments / total_commitments * 100) if total_commitments > 0 else 0, 1)
        
        # Get recent activity
        recent_activity = await db.feed.find(
            {"user_id": client["user_id"]},
            {"_id": 0}
        ).sort("created_at", -1).limit(1).to_list(1)
        
        last_active = recent_activity[0].get("created_at") if recent_activity else None
        
        result.append({
            "user_id": client["user_id"],
            "email": client["email"],
            "name": client.get("name"),
            "picture": client.get("picture"),
            "subscription_tier": client.get("subscription_tier", "free"),
            "total_sprints_completed": total_sprints,
            "total_commitments": total_commitments,
            "completed_commitments": completed_commitments,
            "completion_rate": completion_rate,
            "last_active": last_active,
            "coach_assigned_at": client.get("coach_assigned_at"),
            "created_at": client.get("created_at")
        })
    
    return result

@api_router.get("/coach/client/{client_id}/report")
async def get_client_report(client_id: str, request: Request, period: str = "daily"):
    """Get detailed report for a specific client (their assigned coach only)."""
    # Security: this previously accepted ANY signed-in user and returned any
    # user's commitments and sprint logs. Now only the client's own coach.
    coach = await get_coach_from_request(request)
    client = await db.users.find_one({"user_id": client_id}, {"_id": 0, "coach_id": 1})
    if not client or client.get("coach_id") != coach["coach_id"]:
        raise HTTPException(status_code=404, detail="Client not found")

    if period == "daily":
        days = 1
    elif period == "weekly":
        days = 7
    else:
        days = 30
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).strftime("%Y-%m-%d")
    
    # Get client's sprint logs
    sprint_logs = await db.sprint_logs.find(
        {"user_id": client_id, "date": {"$gte": start_date}},
        {"_id": 0}
    ).to_list(1000)
    
    # Get client's commitments
    commitments = await db.commitments.find(
        {"user_id": client_id},
        {"_id": 0}
    ).to_list(1000)
    
    completed_sprints = [l for l in sprint_logs if l.get("completed")]
    completed_commitments = [c for c in commitments if c.get("completed")]
    
    # Get client info
    client = await db.users.find_one({"user_id": client_id}, {"_id": 0})
    
    return {
        "client": {
            "user_id": client_id,
            "name": client.get("name", "") if client else "",
            "email": client.get("email", "") if client else ""
        },
        "period": period,
        "period_days": days,
        "sprints": {
            "total": len(sprint_logs),
            "completed": len(completed_sprints),
            "completion_rate": len(completed_sprints) / len(sprint_logs) * 100 if sprint_logs else 0,
            "details": sprint_logs
        },
        "commitments": {
            "total": len(commitments),
            "completed": len(completed_commitments),
            "completion_rate": len(completed_commitments) / len(commitments) * 100 if commitments else 0,
            "active": [c for c in commitments if not c.get("completed")]
        }
    }


# ======
# NOTIFICATION PREFERENCES ROUTES
# ======

@api_router.get("/notifications/preferences")
async def get_notification_preferences(request: Request):
    """Get current user's notification preferences"""
    user = await get_user_from_request(request)
    
    user_doc = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Return default preferences if not set
    default_prefs = {
        "daily_digest": True,
        "digest_time": "07:00",
        "circle_activity": True,
        "sprint_reminders": True,
        "weekly_summary": True,
        "meeting_report_emails": True,
        "partner_match_alerts": True,
        "member_messages": True,
        "cowork_session_reminders": True,
        "daily_analysis": True,
        "team_scoreboard": True,
        "favorite_room_reminders": True,
        # Email room nudges (email_nudges.py) — strictly opt-in.
        "room_live_alerts": False,
        "familiar_faces_alerts": False,
        # Others who've coworked with you may be told you're in a room (name only).
        "announce_presence": True,
    }

    # Merge stored prefs over the defaults so newly-added toggles get sensible
    # values for users who saved their preferences before those toggles existed.
    stored = user_doc.get("notifications") or {}
    merged = {**default_prefs, **stored}

    return {
        "preferences": merged
    }

@api_router.put("/notifications/preferences")
async def update_notification_preferences(request: Request, prefs: NotificationPreferences):
    """Update current user's notification preferences"""
    user = await get_user_from_request(request)
    
    # Validate digest_time format
    try:
        hour, minute = prefs.digest_time.split(":")
        if not (0 <= int(hour) <= 23 and 0 <= int(minute) <= 59):
            raise ValueError("Invalid time")
    except:
        raise HTTPException(status_code=400, detail="Invalid digest_time format. Use HH:MM (24-hour)")
    
    # Update preferences with per-key dotted paths (NOT a whole-subdoc replace):
    # other endpoints store their own flags in the same `notifications` subdoc
    # (daily_briefing/briefing_time via PUT /briefing/preferences, sprint_sync
    # opt-outs). A subdoc replace silently wiped any key missing from the
    # NotificationPreferences model — dotted $set leaves unknown keys alone.
    result = await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {f"notifications.{k}": v for k, v in prefs.model_dump().items()}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found or no changes made")
    
    return {
        "success": True,
        "preferences": prefs.model_dump()
    }

@api_router.post("/notifications/test-digest")
async def send_test_digest(request: Request):
    """Send a test digest email to the current user"""
    user = await get_user_from_request(request)
    
    from emails import get_email_service, EmailRecipient
    
    # Get user data
    user_doc = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0})
    
    email_service = get_email_service()
    recipient = EmailRecipient(
        email=user["email"],
        name=user.get("name", user["email"].split("@")[0]),
        measurement_automated=False,
    )
    
    # Sample test data
    result = email_service.send_daily_digest(
        recipient=recipient,
        digest_date=datetime.now(timezone.utc).strftime("%B %d, %Y"),
        user_stats={
            "sprints_completed": 4,
            "total_sprints": 6,
            "focus_hours": 6.5,
            "completion_rate": 67
        },
        circle_activity=[
            {"user_name": "Alex", "action": "completed Sprint 3: Client Execution", "time": "2 hours ago"},
            {"user_name": "Jordan", "action": "posted an outcome update", "time": "4 hours ago"},
            {"user_name": "Sam", "action": "started a new focus session", "time": "5 hours ago"}
        ],
        upcoming_sprints=[
            {"name": "Strategic Clarity", "time": "07:00 - 08:30", "focus": "Align daily work with 90-day targets"},
            {"name": "Primary Revenue Activity", "time": "08:45 - 10:15", "focus": "Highest-value work"},
            {"name": "Client & Team Execution", "time": "10:30 - 12:00", "focus": "Deliverables and commitments"}
        ]
    )
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "message": "Test digest email sent" if result.get("status") == "sent" else "Failed to send test email"
    }


# ======
# EMAIL ROUTES
# ======

class SendDigestRequest(BaseModel):
    """Request to send daily digest"""
    user_id: Optional[str] = None  # If not provided, send to current user
    date: Optional[str] = None  # If not provided, use yesterday

class SendCircleInviteRequest(BaseModel):
    """Request to send circle invitation"""
    recipient_email: EmailStr
    recipient_name: Optional[str] = None
    circle_id: str

@api_router.post("/email/send-digest")
async def send_digest_email(request: Request, body: SendDigestRequest):
    """Send daily digest email to a user"""
    user = await get_user_from_request(request)
    
    from emails import get_email_service, EmailRecipient
    
    # Determine target user
    target_user_id = body.user_id or user["user_id"]
    
    # Get user data
    target_user = await db.users.find_one({"user_id": target_user_id}, {"_id": 0})
    if not target_user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Check permission - user can only send digest to themselves unless admin/coach
    if target_user_id != user["user_id"] and not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Cannot send digest to other users")
    
    # Get digest date
    digest_date = body.date or (datetime.now(timezone.utc) - timedelta(days=1)).strftime("%Y-%m-%d")
    
    # Get user stats for the date
    sprint_logs = await db.sprint_logs.find(
        {"user_id": target_user_id, "date": digest_date},
        {"_id": 0}
    ).to_list(10)
    
    completed_sprints = [l for l in sprint_logs if l.get("completed")]
    total_minutes = sum(l.get("actual_duration", 90) for l in completed_sprints)
    
    user_stats = {
        "sprints_completed": len(completed_sprints),
        "total_sprints": 6,
        "focus_hours": round(total_minutes / 60, 1),
        "completion_rate": round(len(completed_sprints) / 6 * 100) if sprint_logs else 0
    }
    
    # Get circle activity
    circle_activity = []
    user_circles = await db.circle_memberships.find(
        {"user_id": target_user_id, "status": "active"},
        {"_id": 0}
    ).to_list(10)
    
    if user_circles:
        circle_ids = [c["circle_id"] for c in user_circles]
        feed_items = await db.feed_items.find(
            {
                "circle_id": {"$in": circle_ids},
                "user_id": {"$ne": target_user_id}
            },
            {"_id": 0}
        ).sort("timestamp", -1).limit(5).to_list(5)
        
        for item in feed_items:
            activity_user = await db.users.find_one({"user_id": item["user_id"]}, {"_id": 0, "name": 1})
            circle_activity.append({
                "user_name": activity_user.get("name", "A member") if activity_user else "A member",
                "action": item.get("content", item.get("action_type", "posted an update")),
                "time": item.get("timestamp", "")[:10] if item.get("timestamp") else ""
            })
    
    # Get upcoming sprints (default structure)
    upcoming_sprints = [
        {"name": "Strategic Clarity", "time": "07:00 - 08:30", "focus": "Align daily work with 90-day targets"},
        {"name": "Primary Revenue Activity", "time": "08:45 - 10:15", "focus": "Highest-value work"},
        {"name": "Client & Team Execution", "time": "10:30 - 12:00", "focus": "Deliverables and commitments"}
    ]
    
    # Send email
    email_service = get_email_service()
    recipient = EmailRecipient(
        email=target_user["email"],
        name=target_user.get("name", target_user["email"].split("@")[0])
    )
    
    result = email_service.send_daily_digest(
        recipient=recipient,
        digest_date=digest_date,
        user_stats=user_stats,
        circle_activity=circle_activity,
        upcoming_sprints=upcoming_sprints
    )
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "recipient": target_user["email"],
        "date": digest_date
    }

@api_router.post("/email/send-welcome")
async def send_welcome_email_endpoint(request: Request):
    """Manually (re)send the welcome email to the current user, personalized
    with their own first name + invite link (mirrors the signup-time send)."""
    user = await get_user_from_request(request)

    from emails import get_email_service, EmailRecipient
    from services.referral_service import (
        referral_link as _mk_link,
        generate_referral_code,
    )

    name = (user.get("name") or "").strip()
    first_name = (name.split() or [""])[0]

    code = user.get("referral_code")
    if not code:
        code = generate_referral_code()
        uid = user.get("user_id")
        if uid:
            await db.users.update_one(
                {"user_id": uid}, {"$set": {"referral_code": code}}
            )
    invite_link = _mk_link(code)

    email_service = get_email_service()
    recipient = EmailRecipient(
        email=user["email"],
        name=name or user["email"].split("@")[0],
    )

    result = email_service.send_welcome_email(recipient, first_name, invite_link)

    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "recipient": user["email"]
    }

@api_router.post("/email/send-circle-invite")
async def send_circle_invite_email(request: Request, body: SendCircleInviteRequest):
    """Send circle invitation email"""
    user = await get_user_from_request(request)
    
    from emails import get_email_service, EmailRecipient
    
    # Verify user is member/owner of the circle
    membership = await db.circle_memberships.find_one({
        "circle_id": body.circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Get circle info
    circle = await db.circles.find_one({"circle_id": body.circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    # Generate invite link - use dynamic base URL
    invite_code = circle.get("invite_code", body.circle_id)
    
    # Determine base URL from request headers
    forwarded_host = request.headers.get('x-forwarded-host')
    forwarded_proto = request.headers.get('x-forwarded-proto', 'https')
    if forwarded_host:
        base_url = f"{forwarded_proto}://{forwarded_host}"
    else:
        host = request.headers.get('host', 'upsprint.io')
        base_url = f"https://{host}"
    
    # Map the canonical host and transition-only legacy host to Upsprint.
    if 'upsprint.io' in base_url or 'ultradia.io' in base_url:
        base_url = "https://upsprint.io"
    
    invite_link = f"{base_url}/join/{invite_code}"
    
    # Send email
    email_service = get_email_service()
    recipient = EmailRecipient(
        email=body.recipient_email,
        name=body.recipient_name or body.recipient_email.split("@")[0]
    )
    
    result = email_service.send_circle_invite(
        recipient=recipient,
        inviter_name=user.get("name", user["email"].split("@")[0]),
        circle_name=circle.get("name", "An Accountability Circle"),
        invite_link=invite_link
    )
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "recipient": body.recipient_email,
        "circle": circle.get("name")
    }

@api_router.post("/email/send-sprint-reminder")
async def send_sprint_reminder_email(request: Request):
    """Send sprint reminder email to the current user"""
    user = await get_user_from_request(request)
    
    from emails import get_email_service, EmailRecipient
    
    email_service = get_email_service()
    
    # Get today's sprint count
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sprints_today = await db.sprint_logs.count_documents({
        "user_id": user["user_id"],
        "date": today,
        "completed": True
    })
    
    # Get pending commitments
    pending = await db.commitments.find(
        {"user_id": user["user_id"], "status": "pending"},
        {"_id": 0, "title": 1}
    ).limit(5).to_list(5)
    
    pending_titles = [c.get("title", "Untitled") for c in pending]
    
    # Get current streak
    streak = user.get("current_streak", 0)
    
    recipient = EmailRecipient(
        email=user["email"],
        name=user.get("name", user["email"].split("@")[0])
    )
    
    result = email_service.send_sprint_reminder(
        recipient=recipient,
        reminder_data={
            "hour": datetime.now(timezone.utc).hour,
            "sprints_today": sprints_today,
            "current_streak": streak,
            "pending_commitments": pending_titles
        }
    )
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId")
    }

@api_router.post("/email/send-milestone")
async def send_milestone_email(request: Request, milestone: int = 10):
    """Send milestone celebration email to the current user"""
    user = await get_user_from_request(request)
    
    from emails import get_email_service, EmailRecipient
    
    email_service = get_email_service()
    
    recipient = EmailRecipient(
        email=user["email"],
        name=user.get("name", user["email"].split("@")[0])
    )
    
    result = email_service.send_milestone_celebration(
        recipient=recipient,
        milestone_data={"milestone": milestone}
    )
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "milestone": milestone
    }

@api_router.get("/email/test")
async def test_email_connection(request: Request):
    """Test email service connection (admin only)"""
    await verify_admin(request)
    from emails import get_email_service
    
    email_service = get_email_service()
    
    return {
        "configured": bool(email_service.api_key),
        "sender_email": email_service.sender_email,
        "sender_name": email_service.sender_name
    }

@api_router.get("/email/preview/welcome")
async def preview_welcome_email(request: Request):
    """Preview welcome email template (admin only)"""
    await verify_admin(request)
    from emails import get_email_service
    from fastapi.responses import HTMLResponse
    
    email_service = get_email_service()
    
    context = {
        "first_name": "Alex",
        "referral_link": "https://upsprint.io/r/sample123",
        "app_url": "https://upsprint.io/app",
        "unsubscribe_url": "https://upsprint.io/settings/notifications",
    }
    
    html = email_service.render_template("welcome.html", context)
    return HTMLResponse(content=html)

@api_router.get("/email/preview/sprint-reminder")
async def preview_sprint_reminder_email(request: Request):
    """Preview sprint reminder email template (admin only)"""
    await verify_admin(request)
    from emails import get_email_service
    from fastapi.responses import HTMLResponse
    
    email_service = get_email_service()
    
    context = {
        "user_name": "Alex Johnson",
        "greeting": "Good morning",
        "message": "Great start! Keep the momentum going with another focused sprint.",
        "sprints_today": 2,
        "sprints_remaining": 4,
        "current_streak": 7,
        "pending_commitments": [
            "Review Q1 marketing report",
            "Draft email to investors",
            "Complete API documentation"
        ],
        "daily_quote": "The secret of getting ahead is getting started.",
        "quote_author": "Mark Twain",
        "app_url": "https://upsprint.io/app",
        "unsubscribe_url": "https://upsprint.io/settings/notifications"
    }
    
    html = email_service.render_template("sprint_reminder.html", context)
    return HTMLResponse(content=html)

@api_router.get("/email/preview/circle-invite")
async def preview_circle_invite_email(request: Request):
    """Preview circle invite email template (admin only)"""
    await verify_admin(request)
    from emails import get_email_service
    from fastapi.responses import HTMLResponse
    
    email_service = get_email_service()
    
    context = {
        "recipient_name": "Alex Johnson",
        "inviter_name": "Sarah Chen",
        "circle_name": "Sales Professionals",
        "circle_description": "A circle for sales professionals committed to daily execution and accountability.",
        "member_count": 8,
        "invite_url": "https://upsprint.io/join/abc123",
        "inviter_message": "Hey Alex! I think you'd be a great fit for our circle. We're focused on hitting our sales targets through daily sprints."
    }
    
    html = email_service.render_template("circle_invite.html", context)
    return HTMLResponse(content=html)

@api_router.post("/email/trigger-all-digests")
async def trigger_all_digests(request: Request):
    """
    Manually trigger sending digests to all users with daily_digest enabled.
    Requires coaching tier (admin) access.
    """
    user = await get_user_from_request(request)
    
    # This is a bulk-send administrative action, not a coaching entitlement.
    if not user.get("is_admin"):
        raise HTTPException(status_code=403, detail="Admin access required")
    
    from digest_scheduler import send_all_digests_now
    
    result = await send_all_digests_now()
    
    return {
        "success": True,
        "sent": result["sent"],
        "total": result["total"],
        "message": f"Sent {result['sent']}/{result['total']} digest emails"
    }


# ======
# REFERRAL SYSTEM
# ======

@api_router.get("/referral/me")
async def get_my_referral_info(request: Request):
    """Get current user's referral information"""
    user = await get_user_from_request(request)
    
    from services.referral_service import generate_referral_code, referral_link as _mk_referral_link

    # Backfill a permanent code for any legacy user that predates referral codes.
    if not user.get("referral_code"):
        code = generate_referral_code()
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"referral_code": code, "referrals_count": 0, "invitations_remaining": 12}}
        )
        user["referral_code"] = code
        user["referrals_count"] = 0
        user["invitations_remaining"] = 12

    code = user["referral_code"]

    # Users referred by this user (link_referral stamps referred_by=referrer_user_id at signup).
    referred_user_docs = await db.users.find(
        {"referred_by": user["user_id"]},
        {"_id": 0, "name": 1, "subscription_tier": 1}
    ).to_list(20)
    referred_users = [
        {
            "name": r.get("name") or "UpSprint.io Member",
            "subscription_tier": r.get("subscription_tier") or "free",
        }
        for r in referred_user_docs
    ]

    referrals_count = user.get("referrals_count", 0)
    progress_to_reward = referrals_count % 10
    rewards_earned = referrals_count // 10

    return {
        "referral_code": code,
        "referral_link": _mk_referral_link(code),
        "referrals_count": referrals_count,
        "invitations_remaining": user.get("invitations_remaining", 12),
        "progress_to_reward": progress_to_reward,
        "referrals_until_reward": 10 - progress_to_reward,
        "rewards_earned": rewards_earned,
        "pro_credits_months": user.get("pro_credits_months", 0),
        "referred_users": referred_users
    }

@api_router.post("/referral/attribute")
async def attribute_referral(request: Request):
    """Post-OAuth referral attribution. AuthCallback calls this after Google sign-in
    when is_new_user=1 with the ?ref= code captured in localStorage before the round-trip."""
    user = await get_user_from_request(request)
    body = await request.json()
    code = (body.get("referral_code") or "").strip()
    if not code:
        return {"ok": False, "detail": "no referral_code"}
    from services.referral_service import link_referral
    referrer_id = await link_referral(db, code, user["user_id"], user.get("email"))
    return {"ok": bool(referrer_id)}


@api_router.get("/referral/validate/{code}")
async def validate_referral_code(code: str):
    """Validate a referral code and get referrer info"""
    referrer = await db.users.find_one(
        {"referral_code": code},
        {"_id": 0, "name": 1, "referral_code": 1, "invitations_remaining": 1}
    )
    
    if not referrer:
        raise HTTPException(status_code=404, detail="Invalid referral code")
    
    # Check if referrer has invitations remaining
    if referrer.get("invitations_remaining", 0) <= 0:
        raise HTTPException(status_code=400, detail="This referral link has reached its limit")
    
    return {
        "valid": True,
        "referrer_name": referrer.get("name"),
        "message": f"You were invited by {referrer.get('name')}! You'll get a 10-day Pro trial."
    }

@api_router.post("/referral/use/{code}")
async def use_referral_invitation(code: str, request: Request):
    """Decrement invitation count when someone uses a referral link"""
    referrer = await db.users.find_one({"referral_code": code})
    
    if not referrer:
        raise HTTPException(status_code=404, detail="Invalid referral code")
    
    remaining = referrer.get("invitations_remaining", 12)
    if remaining <= 0:
        raise HTTPException(status_code=400, detail="This referral link has reached its limit")
    
    # Decrement invitation count
    await db.users.update_one(
        {"referral_code": code},
        {"$inc": {"invitations_remaining": -1}}
    )
    
    return {"success": True, "invitations_remaining": remaining - 1}

@api_router.get("/trial/status")
async def get_trial_status(request: Request):
    """Get current user's trial status"""
    user = await get_user_from_request(request)
    
    if user.get("subscription_tier") != "trial":
        return {
            "is_trial": False,
            "subscription_tier": user.get("subscription_tier"),
            "message": "You are not on a trial"
        }
    
    trial_expires_at = user.get("trial_expires_at")
    if trial_expires_at:
        expires = datetime.fromisoformat(trial_expires_at.replace('Z', '+00:00'))
        now = datetime.now(timezone.utc)
        days_remaining = (expires - now).days
        
        if days_remaining < 0:
            # Trial expired - downgrade to free
            await db.users.update_one(
                {"user_id": user["user_id"]},
                {"$set": {"subscription_tier": "free"}}
            )
            return {
                "is_trial": False,
                "trial_expired": True,
                "subscription_tier": "free",
                "message": "Your trial has expired. Upgrade to Pro to continue accessing circles."
            }
        
        return {
            "is_trial": True,
            "trial_expires_at": trial_expires_at,
            "days_remaining": days_remaining,
            "subscription_tier": "trial",
            "message": f"You have {days_remaining} days left in your Pro trial"
        }
    
    return {"is_trial": False, "subscription_tier": user.get("subscription_tier")}

@api_router.post("/trial/end")
async def end_trial(request: Request, upgrade: bool = False):
    """End trial and either upgrade to Pro or downgrade to Free"""
    user = await get_user_from_request(request)
    
    if user.get("subscription_tier") != "trial":
        raise HTTPException(status_code=400, detail="Not on a trial")
    
    if upgrade:
        # Redirect to Stripe checkout
        return {"action": "redirect_to_checkout", "message": "Redirecting to payment..."}
    else:
        # Downgrade to free
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"subscription_tier": "free"}}
        )
        return {"success": True, "subscription_tier": "free", "message": "You've been moved to the Free tier"}


# ======
# CIRCLE INVITE LINKS
# ======

@api_router.get("/circles/{circle_id}/invite-link")
async def get_circle_invite_link(circle_id: str, request: Request):
    """Get or generate a unique invite link for a circle"""
    user = await get_user_from_request(request)
    
    # Check if user is circle owner
    circle = await db.circles.find_one({"circle_id": circle_id}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Circle not found")
    
    if circle.get("owner_id") != user["user_id"]:
        raise HTTPException(status_code=403, detail="Only circle owner can get invite link")
    
    invite_code = circle.get("invite_code")
    if not invite_code:
        invite_code = secrets.token_urlsafe(8)
        await db.circles.update_one(
            {"circle_id": circle_id},
            {"$set": {"invite_code": invite_code}}
        )
    
    # Determine base URL from request headers
    forwarded_host = request.headers.get('x-forwarded-host')
    forwarded_proto = request.headers.get('x-forwarded-proto', 'https')
    if forwarded_host:
        base_url = f"{forwarded_proto}://{forwarded_host}"
    else:
        host = request.headers.get('host', 'upsprint.io')
        base_url = f"https://{host}"
    
    # Map the canonical host and transition-only legacy host to Upsprint.
    if 'upsprint.io' in base_url or 'ultradia.io' in base_url:
        base_url = "https://upsprint.io"
    
    return {
        "circle_id": circle_id,
        "circle_name": circle.get("name"),
        "invite_code": invite_code,
        "invite_link": f"{base_url}/join/{invite_code}",
        "max_members": circle.get("max_members", 12),
        "current_members": circle.get("member_count", 1)
    }

@api_router.get("/circles/invite/{invite_code}")
async def get_circle_by_invite_code(invite_code: str):
    """Get circle info from invite code (public endpoint for landing on invite link)"""
    circle = await db.circles.find_one({"invite_code": invite_code}, {"_id": 0})
    
    if not circle:
        raise HTTPException(status_code=404, detail="Invalid invite link")
    
    # Get member count
    member_count = await db.circle_memberships.count_documents({
        "circle_id": circle["circle_id"],
        "status": "active"
    })
    
    # Get owner name
    owner = await db.users.find_one({"user_id": circle.get("owner_id")}, {"_id": 0, "name": 1})
    
    return {
        "circle_id": circle["circle_id"],
        "name": circle.get("name"),
        "description": circle.get("description"),
        "circle_type": circle.get("circle_type"),
        "owner_name": owner.get("name") if owner else "Unknown",
        "member_count": member_count,
        "max_members": circle.get("max_members", 12),
        "spots_available": circle.get("max_members", 12) - member_count
    }

@api_router.post("/circles/join-via-link/{invite_code}")
async def join_circle_via_invite_link(invite_code: str, request: Request):
    """Join a circle directly via invite link (skips approval for invite links)"""
    user = await get_user_from_request(request)
    
    # Check tier
    tier = user.get("subscription_tier", "free")
    if tier not in ["trial", "pro", "coaching"]:
        raise HTTPException(
            status_code=403, 
            detail="Circles are available for Trial and Pro tier members. Upgrade to join circles."
        )
    
    circle = await db.circles.find_one({"invite_code": invite_code}, {"_id": 0})
    if not circle:
        raise HTTPException(status_code=404, detail="Invalid invite link")
    
    circle_id = circle["circle_id"]
    
    # Check if already a member
    existing = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    })
    if existing:
        raise HTTPException(status_code=400, detail="You're already a member of this circle")
    
    # Check circle capacity
    member_count = await db.circle_memberships.count_documents({
        "circle_id": circle_id,
        "status": "active"
    })
    if member_count >= circle.get("max_members", 12):
        raise HTTPException(status_code=400, detail="This circle is full")
    
    # Add user directly (invite links bypass approval)
    membership = CircleMembership(
        circle_id=circle_id,
        user_id=user["user_id"],
        role="member",
        status="active"
    )
    membership_doc = membership.model_dump()
    membership_doc.pop("_id", None)
    await db.circle_memberships.insert_one(membership_doc)
    
    # Post to feed
    feed_item = FeedItem(
        circle_id=circle_id,
        user_id=user["user_id"],
        user_name=user.get("name", "Unknown"),
        action="joined the circle via invite link",
        action_type="milestone"
    )
    feed_doc = feed_item.model_dump()
    feed_doc["created_at"] = feed_doc["created_at"].isoformat()
    feed_doc.pop("_id", None)
    await db.feed.insert_one(feed_doc)
    
    return {
        "success": True,
        "circle_id": circle_id,
        "circle_name": circle.get("name"),
        "message": f"Welcome to {circle.get('name')}!"
    }


# ======
# CIRCLE MILESTONES
# ======

@api_router.get("/circles/{circle_id}/milestones")
async def get_circle_milestones(circle_id: str, request: Request):
    """Get recent milestone achievements for circle members"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # Milestone thresholds
    MILESTONES = [10, 25, 50, 100, 250, 500]
    
    # Get all members
    memberships = await db.circle_memberships.find(
        {"circle_id": circle_id, "status": "active"},
        {"_id": 0}
    ).to_list(50)
    
    recent_milestones = []
    
    for m in memberships:
        user_doc = await db.users.find_one({"user_id": m["user_id"]}, {"_id": 0, "name": 1, "picture": 1})
        if not user_doc:
            continue
        
        # Count total completed sprints for this user
        total_sprints = await db.sprint_logs.count_documents({
            "user_id": m["user_id"],
            "completed": True
        })
        
        # Check which milestones they've hit
        for milestone in MILESTONES:
            if total_sprints >= milestone:
                # Check if this milestone was achieved recently (within last 7 days)
                sprint_at_milestone = await db.sprint_logs.find(
                    {"user_id": m["user_id"], "completed": True},
                    {"_id": 0, "completed_at": 1}
                ).sort("completed_at", 1).skip(milestone - 1).limit(1).to_list(1)
                
                if sprint_at_milestone:
                    milestone_date = sprint_at_milestone[0].get("completed_at")
                    if milestone_date:
                        if isinstance(milestone_date, str):
                            milestone_date = datetime.fromisoformat(milestone_date.replace("Z", "+00:00"))
                        
                        # Check if within last 7 days
                        if (datetime.now(timezone.utc) - milestone_date).days <= 7:
                            recent_milestones.append({
                                "user_id": m["user_id"],
                                "name": user_doc.get("name", ""),
                                "picture": user_doc.get("picture"),
                                "milestone": milestone,
                                "achieved_at": milestone_date.isoformat() if hasattr(milestone_date, 'isoformat') else milestone_date,
                                "total_sprints": total_sprints
                            })
    
    # Sort by most recent and return top 5
    recent_milestones.sort(key=lambda x: x.get("achieved_at", ""), reverse=True)
    
    return {
        "circle_id": circle_id,
        "milestones": recent_milestones[:5]
    }


@api_router.get("/circles/{circle_id}/member-stats/{member_id}")
async def get_circle_member_stats(circle_id: str, member_id: str, request: Request):
    """Get detailed stats for a specific circle member"""
    user = await get_user_from_request(request)
    
    # Check membership
    membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": user["user_id"],
        "status": "active"
    }, {"_id": 0})
    
    if not membership:
        raise HTTPException(status_code=403, detail="Not a member of this circle")
    
    # The target must also be an active member of this circle
    target_membership = await db.circle_memberships.find_one({
        "circle_id": circle_id,
        "user_id": member_id,
        "status": "active"
    }, {"_id": 0, "user_id": 1})
    if not target_membership:
        raise HTTPException(status_code=404, detail="Member not found")
    
    # Get member info
    member = await db.users.find_one({"user_id": member_id}, {"_id": 0, "password_hash": 0})
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    
    # Get total sprints
    total_sprints = await db.sprint_logs.count_documents({
        "user_id": member_id,
        "completed": True
    })
    
    # Get next milestone
    MILESTONES = [10, 25, 50, 100, 250, 500, 1000]
    next_milestone = None
    for ms in MILESTONES:
        if total_sprints < ms:
            next_milestone = ms
            break
    
    # Get this week's sprints
    today = datetime.now(timezone.utc).date()
    week_start = (today - timedelta(days=today.weekday())).isoformat()
    
    sprints_this_week = await db.sprint_logs.count_documents({
        "user_id": member_id,
        "completed": True,
        "date": {"$gte": week_start}
    })
    
    return {
        "user_id": member_id,
        "name": member.get("name", ""),
        "picture": member.get("picture"),
        "total_sprints": total_sprints,
        "sprints_this_week": sprints_this_week,
        "next_milestone": next_milestone,
        "sprints_to_next_milestone": next_milestone - total_sprints if next_milestone else 0
    }


# ======
# CIRCLE SEARCH
# ======

@api_router.get("/circles/search")
async def search_circles(request: Request, q: str = "", circle_type: str = "all"):
    """Search circles by name or description"""
    user = await get_user_from_request(request)
    
    # Check tier
    tier = user.get("subscription_tier", "free")
    if tier not in ["trial", "pro", "coaching"]:
        raise HTTPException(
            status_code=403,
            detail="Circle search is available for Trial and Pro tier members."
        )
    
    q = (q or "").strip()
    if len(q) > 100:
        raise HTTPException(status_code=400, detail="Search query too long (max 100 characters)")

    # Build search query. Only public circles are discoverable; circles the
    # caller already belongs to are skipped from results below anyway.
    query = {"is_public": True}
    if q:
        q_pattern = re.escape(q)
        query["$or"] = [
            {"name": {"$regex": q_pattern, "$options": "i"}},
            {"description": {"$regex": q_pattern, "$options": "i"}}
        ]
    
    # Filter by circle type
    if circle_type == "trial":
        query["circle_type"] = "trial"
    elif circle_type == "regular":
        query["circle_type"] = {"$ne": "trial"}
    
    circles = await db.circles.find(query, {"_id": 0}).to_list(50)
    
    # Get user's current memberships
    user_memberships = await db.circle_memberships.find({
        "user_id": user["user_id"],
        "status": "active"
    }).to_list(100)
    user_circle_ids = {m["circle_id"] for m in user_memberships}
    
    # Get pending requests
    pending_requests = await db.circle_join_requests.find({
        "user_id": user["user_id"],
        "status": "pending"
    }).to_list(100)
    pending_circle_ids = {r["circle_id"] for r in pending_requests}
    
    results = []
    for circle in circles:
        # Skip circles user is already in
        if circle["circle_id"] in user_circle_ids:
            continue
        
        # Get member count and avg completion rate
        member_count = await db.circle_memberships.count_documents({
            "circle_id": circle["circle_id"],
            "status": "active"
        })
        
        # Get owner name
        owner = await db.users.find_one({"user_id": circle.get("owner_id")}, {"_id": 0, "name": 1})
        
        # Calculate avg completion rate for circle
        members = await db.circle_memberships.find({
            "circle_id": circle["circle_id"],
            "status": "active"
        }).to_list(100)
        
        avg_completion = 0
        if members:
            member_ids = [m["user_id"] for m in members]
            member_users = await db.users.find(
                {"user_id": {"$in": member_ids}},
                {"_id": 0, "profile_stats": 1}
            ).to_list(100)
            rates = [u.get("profile_stats", {}).get("completion_rate", 0) for u in member_users]
            avg_completion = round(sum(rates) / len(rates)) if rates else 0
        
        results.append({
            "circle_id": circle["circle_id"],
            "name": circle.get("name"),
            "description": circle.get("description"),
            "circle_type": circle.get("circle_type", "private"),
            "owner_name": owner.get("name") if owner else "Unknown",
            "member_count": member_count,
            "max_members": circle.get("max_members", 12),
            "spots_available": circle.get("max_members", 12) - member_count,
            "avg_completion_rate": avg_completion,
            "has_pending_request": circle["circle_id"] in pending_circle_ids
        })
    
    return results


# ======
# COACHING SYSTEM
# ======

# Helper to verify coach authentication
async def get_coach_from_request(request: Request):
    """Extract and verify coach from request token"""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Coach authentication required")
    
    token = auth_header.split(" ")[1]
    
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        coach_id = payload.get("coach_id")
        if not coach_id:
            raise HTTPException(status_code=401, detail="Invalid coach token")
        
        coach = await db.coaches.find_one({"coach_id": coach_id}, {"_id": 0})
        if not coach:
            raise HTTPException(status_code=401, detail="Coach not found")
        
        if not coach.get("is_active", True):
            raise HTTPException(status_code=403, detail="Coach account is deactivated")
        
        return coach
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")

# Coaches allowed to manage other coaches and coach-client assignments.
# A coach is a coach-admin if their coach record has is_admin=True or their
# email is listed in COACH_ADMIN_EMAILS (comma-separated).
COACH_ADMIN_EMAILS = {
    e.strip().lower()
    for e in os.environ.get("COACH_ADMIN_EMAILS", "peter@ultradianpartners.com").split(",")
    if e.strip()
}


async def get_coach_admin_from_request(request: Request):
    """Like get_coach_from_request, but also requires coach-admin rights."""
    coach = await get_coach_from_request(request)
    if coach.get("is_admin") or str(coach.get("email", "")).strip().lower() in COACH_ADMIN_EMAILS:
        return coach
    raise HTTPException(status_code=403, detail="Coach admin access required")


def create_coach_jwt_token(coach_id: str, email: str):
    """Create JWT token for coach"""
    expiration = datetime.now(timezone.utc) + timedelta(days=JWT_EXPIRATION_DAYS)
    payload = {
        "coach_id": coach_id,
        "email": email,
        "type": "coach",
        "exp": expiration
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


# ---- Coach Authentication ----

@api_router.post("/coach/auth/google")
async def coach_google_auth(request: Request):
    """
    Exchange a signed-in UpSprint session for a coach token.

    The caller must already be signed in to the main app with Google (the
    regular /api/oauth/start/google flow). We trust only the server-issued app
    JWT and the user record it points to; any client-supplied "user" object is
    ignored. Only @ultradianpartners.com accounts that are registered coaches
    are accepted.
    """
    try:
        body = await request.json()
    except Exception:
        body = {}
    app_token = ""
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        app_token = auth_header[7:]
    elif isinstance(body, dict) and isinstance(body.get("token"), str):
        app_token = body["token"]
    if not app_token:
        raise HTTPException(status_code=401, detail="Sign in with Google first")

    payload = decode_jwt_token(app_token)  # raises 401 on bad/expired token
    app_user = await db.users.find_one({"user_id": payload.get("user_id")}, {"_id": 0})
    if not app_user:
        raise HTTPException(status_code=401, detail="Sign in with Google first")
    # Require that this account has actually signed in with Google, so a
    # password-only account registered under a coach's email can't get in.
    if not app_user.get("google_id"):
        raise HTTPException(
            status_code=403,
            detail="Sign in with your @ultradianpartners.com Google account to access the coach portal",
        )

    email = str(app_user.get("email", "")).strip().lower()
    name = app_user.get("name", "")
    picture = app_user.get("picture", "")
    google_id = app_user.get("google_id", "")

    # Validate email domain
    if not email.endswith("@ultradianpartners.com"):
        raise HTTPException(
            status_code=403, 
            detail="Coach access is restricted to @ultradianpartners.com email addresses"
        )
    
    # Check if coach exists
    coach = await db.coaches.find_one({"email": email}, {"_id": 0})
    
    if not coach:
        raise HTTPException(
            status_code=403,
            detail="You are not registered as a coach. Please contact an administrator."
        )
    
    # Update coach with Google info if needed
    if not coach.get("google_id"):
        await db.coaches.update_one(
            {"email": email},
            {"$set": {
                "google_id": google_id,
                "picture": picture,
                "name": name or coach.get("name")
            }}
        )
        coach["google_id"] = google_id
        coach["picture"] = picture
    
    if not coach.get("is_active", True):
        raise HTTPException(status_code=403, detail="Your coach account has been deactivated")
    
    # Create coach JWT token
    token = create_coach_jwt_token(coach["coach_id"], email)
    
    return {
        "token": token,
        "coach": {
            "coach_id": coach["coach_id"],
            "email": email,
            "name": coach.get("name", name),
            "picture": coach.get("picture", picture),
            "bio": coach.get("bio"),
            "title": coach.get("title", "Coach"),
            "is_active": coach.get("is_active", True)
        }
    }

@api_router.get("/coach/auth/me")
async def get_current_coach(request: Request):
    """Get current authenticated coach"""
    coach = await get_coach_from_request(request)
    
    # Get client count
    clients_count = await db.users.count_documents({"coach_id": coach["coach_id"]})
    
    return {
        "coach_id": coach["coach_id"],
        "email": coach["email"],
        "name": coach.get("name"),
        "picture": coach.get("picture"),
        "bio": coach.get("bio"),
        "title": coach.get("title", "Coach"),
        "specialties": coach.get("specialties", []),
        "is_active": coach.get("is_active", True),
        "clients_count": clients_count,
        "created_at": coach.get("created_at")
    }


# ---- Coach Admin Portal ----

@api_router.get("/coach/admin/coaches")
async def list_all_coaches(request: Request):
    """List all coaches (admin access - all coaches can see)"""
    coach = await get_coach_from_request(request)
    
    coaches = await db.coaches.find({}, {"_id": 0}).to_list(100)
    
    result = []
    for c in coaches:
        clients_count = await db.users.count_documents({"coach_id": c["coach_id"]})
        result.append({
            "coach_id": c["coach_id"],
            "email": c["email"],
            "name": c.get("name"),
            "picture": c.get("picture"),
            "title": c.get("title", "Coach"),
            "is_active": c.get("is_active", True),
            "clients_count": clients_count,
            "created_at": c.get("created_at")
        })
    
    return result

@api_router.post("/coach/admin/coaches")
async def add_coach(data: CoachCreate, request: Request):
    """Add a new coach (admin access)"""
    coach = await get_coach_admin_from_request(request)
    
    # Validate email domain
    if not data.email.endswith("@ultradianpartners.com"):
        raise HTTPException(
            status_code=400,
            detail="Coach email must be @ultradianpartners.com"
        )
    
    # Check if coach already exists
    existing = await db.coaches.find_one({"email": data.email})
    if existing:
        raise HTTPException(status_code=400, detail="Coach with this email already exists")
    
    new_coach = Coach(
        email=data.email,
        name=data.name,
        bio=data.bio,
        title=data.title or "Coach",
        specialties=data.specialties or []
    )
    
    coach_doc = new_coach.model_dump()
    coach_doc["created_at"] = coach_doc["created_at"].isoformat()
    coach_doc.pop("_id", None)
    
    await db.coaches.insert_one(coach_doc)
    
    return {
        "success": True,
        "coach": {
            "coach_id": new_coach.coach_id,
            "email": data.email,
            "name": data.name,
            "title": data.title or "Coach"
        }
    }

@api_router.put("/coach/admin/coaches/{coach_id}")
async def update_coach(coach_id: str, data: CoachUpdate, request: Request):
    """Update a coach's profile (admin access)"""
    admin_coach = await get_coach_admin_from_request(request)
    
    target_coach = await db.coaches.find_one({"coach_id": coach_id})
    if not target_coach:
        raise HTTPException(status_code=404, detail="Coach not found")
    
    update_data = {k: v for k, v in data.model_dump().items() if v is not None}
    
    if update_data:
        await db.coaches.update_one(
            {"coach_id": coach_id},
            {"$set": update_data}
        )
    
    return {"success": True, "updated": list(update_data.keys())}

@api_router.delete("/coach/admin/coaches/{coach_id}")
async def remove_coach(coach_id: str, request: Request):
    """Remove/deactivate a coach (admin access)"""
    admin_coach = await get_coach_admin_from_request(request)
    
    # Can't remove yourself
    if admin_coach["coach_id"] == coach_id:
        raise HTTPException(status_code=400, detail="Cannot remove yourself")
    
    target_coach = await db.coaches.find_one({"coach_id": coach_id})
    if not target_coach:
        raise HTTPException(status_code=404, detail="Coach not found")
    
    # Deactivate instead of delete (preserve history)
    await db.coaches.update_one(
        {"coach_id": coach_id},
        {"$set": {"is_active": False}}
    )
    
    # Unassign all clients
    await db.users.update_many(
        {"coach_id": coach_id},
        {"$set": {"coach_id": None, "coach_consent_given": False}}
    )
    
    return {"success": True, "message": "Coach deactivated and clients unassigned"}

@api_router.get("/coach/admin/users")
async def list_all_users_for_admin(request: Request):
    """List all users for coach assignment (admin access)"""
    coach = await get_coach_admin_from_request(request)
    
    users = await db.users.find(
        {},
        {"_id": 0, "password_hash": 0}
    ).to_list(500)
    
    result = []
    for u in users:
        # Get profile stats
        profile = await db.users.find_one(
            {"user_id": u["user_id"]},
            {"_id": 0, "profile_stats": 1}
        )
        stats = profile.get("profile_stats", {}) if profile else {}
        
        result.append({
            "user_id": u["user_id"],
            "email": u["email"],
            "name": u.get("name"),
            "subscription_tier": u.get("subscription_tier", "free"),
            "coach_id": u.get("coach_id"),
            "completion_rate": stats.get("completion_rate", 0),
            "current_streak": stats.get("current_streak_days", 0),
            "created_at": u.get("created_at")
        })
    
    return result

@api_router.post("/coach/admin/assign")
async def assign_user_to_coach(data: CoachClientAssignment, request: Request):
    """Assign a user to a coach (admin access)"""
    admin_coach = await get_coach_admin_from_request(request)
    
    # Verify target coach exists
    target_coach = await db.coaches.find_one({"coach_id": data.coach_id})
    if not target_coach:
        raise HTTPException(status_code=404, detail="Coach not found")
    
    # Verify user exists
    user = await db.users.find_one({"user_id": data.user_id})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Assign user to coach. Store provenance for the coaching entitlement so a
    # self-selected coach id or legacy coaching tier cannot grant Pro by itself.
    assignment = {
        "coach_id": data.coach_id,
        "coach_consent_given": True,  # Admin assignment implies consent
        "coach_assigned_at": datetime.now(timezone.utc).isoformat(),
        "coaching_client_active": True,
        "coaching_status": "active",
        "coaching_assignment_source": "coach_admin",
        "coaching_assigned_by": admin_coach["coach_id"],
    }
    paid = bool(user.get("stripe_subscription_id")) or (
        user.get("subscription_status") == "active"
        and user.get("subscription_tier") not in {"free", "trial", None}
    )
    if not paid:
        assignment.update({
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "coaching_entitlement": "complimentary",
        })
    await db.users.update_one(
        {"user_id": data.user_id},
        {"$set": assignment},
    )
    
    return {
        "success": True,
        "message": f"User assigned to coach {target_coach.get('name')}"
    }


# ---- Coach Dashboard ----



# ---- Coach Dashboard ----

@api_router.get("/coach/clients")
async def get_coach_clients(request: Request):
    """Get all clients assigned to the current coach"""
    coach = await get_coach_from_request(request)
    
    clients = await db.users.find(
        {"coach_id": coach["coach_id"]},
        {"_id": 0, "password_hash": 0}
    ).to_list(100)
    
    result = []
    for client in clients:
        # Get execution stats
        total_sprints = await db.sprint_logs.count_documents({
            "user_id": client["user_id"],
            "completed": True
        })
        total_commitments = await db.commitments.count_documents({
            "user_id": client["user_id"]
        })
        completed_commitments = await db.commitments.count_documents({
            "user_id": client["user_id"],
            "completed": True
        })
        completion_rate = round((completed_commitments / total_commitments * 100) if total_commitments > 0 else 0, 1)
        
        # Get recent activity
        recent_activity = await db.feed.find(
            {"user_id": client["user_id"]},
            {"_id": 0}
        ).sort("created_at", -1).limit(1).to_list(1)
        
        last_active = recent_activity[0].get("created_at") if recent_activity else None
        
        result.append({
            "user_id": client["user_id"],
            "email": client["email"],
            "name": client.get("name"),
            "picture": client.get("picture"),
            "subscription_tier": client.get("subscription_tier", "free"),
            "total_sprints_completed": total_sprints,
            "total_commitments": total_commitments,
            "completed_commitments": completed_commitments,
            "completion_rate": completion_rate,
            "last_active": last_active,
            "coach_assigned_at": client.get("coach_assigned_at"),
            "created_at": client.get("created_at")
        })
    
    return result

@api_router.get("/coach/clients/{user_id}")
async def get_client_detail(user_id: str, request: Request):
    """Get detailed view of a specific client"""
    coach = await get_coach_from_request(request)
    
    # Verify this client belongs to this coach
    client = await db.users.find_one(
        {"user_id": user_id, "coach_id": coach["coach_id"]},
        {"_id": 0, "password_hash": 0}
    )
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found or not assigned to you")
    
    # Get execution stats
    total_sprints = await db.sprint_logs.count_documents({
        "user_id": user_id,
        "completed": True
    })
    total_commitments = await db.commitments.count_documents({"user_id": user_id})
    completed_commitments = await db.commitments.count_documents({
        "user_id": user_id,
        "completed": True
    })
    completion_rate = round((completed_commitments / total_commitments * 100) if total_commitments > 0 else 0, 1)
    
    # Get recent commitments
    recent_commitments = await db.commitments.find(
        {"user_id": user_id},
        {"_id": 0}
    ).sort("created_at", -1).limit(10).to_list(10)
    
    # Get circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active"},
        {"_id": 0, "circle_id": 1}
    ).to_list(10)
    circle_ids = [m["circle_id"] for m in memberships]
    
    circles = []
    for cid in circle_ids:
        circle = await db.circles.find_one({"circle_id": cid}, {"_id": 0, "name": 1})
        if circle:
            circles.append(circle["name"])
    
    # Calculate streak
    profile_stats = client.get("profile_stats", {})
    
    return {
        "user_id": client["user_id"],
        "email": client["email"],
        "name": client.get("name"),
        "picture": client.get("picture"),
        "bio": client.get("bio"),
        "title": client.get("title"),
        "subscription_tier": client.get("subscription_tier", "free"),
        "statistics": {
            "total_sprints_completed": total_sprints,
            "total_commitments": total_commitments,
            "completed_commitments": completed_commitments,
            "completion_rate": completion_rate,
            "current_streak_days": profile_stats.get("current_streak_days", 0),
            "longest_streak_days": profile_stats.get("longest_streak_days", 0)
        },
        "circles": circles,
        "recent_commitments": recent_commitments,
        "coach_assigned_at": client.get("coach_assigned_at"),
        "member_since": client.get("created_at")
    }

@api_router.get("/coach/clients/{user_id}/activity")
async def get_client_activity(user_id: str, request: Request, limit: int = 50):
    """Get activity feed for a specific client"""
    coach = await get_coach_from_request(request)
    
    # Verify this client belongs to this coach
    client = await db.users.find_one(
        {"user_id": user_id, "coach_id": coach["coach_id"]}
    )
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found or not assigned to you")
    
    # Get feed items for this user
    feed_items = await db.feed.find(
        {"user_id": user_id},
        {"_id": 0}
    ).sort("created_at", -1).limit(limit).to_list(limit)
    
    return feed_items

@api_router.post("/coach/clients/{user_id}/terminate")
async def terminate_coaching_relationship(user_id: str, request: Request):
    """Coach terminates relationship with a client"""
    coach = await get_coach_from_request(request)
    
    body = await request.json()
    reason = body.get("reason", "")
    
    # Verify this client belongs to this coach
    client = await db.users.find_one(
        {"user_id": user_id, "coach_id": coach["coach_id"]}
    )
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found or not assigned to you")
    
    # Remove coach assignment but keep coaching tier for grace period
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {
            "coach_id": None,
            "coach_consent_given": False,
            "coach_terminated_at": datetime.now(timezone.utc).isoformat(),
            "coach_termination_reason": reason,
            "previous_coach_id": coach["coach_id"]
        }}
    )
    
    return {
        "success": True,
        "message": "Coaching relationship terminated"
    }

@api_router.get("/coach/dashboard/stats")
async def get_coach_dashboard_stats(request: Request):
    """Get aggregate stats for coach dashboard"""
    coach = await get_coach_from_request(request)
    
    # Client counts
    total_clients = await db.users.count_documents({"coach_id": coach["coach_id"]})
    
    # Get all client IDs
    clients = await db.users.find(
        {"coach_id": coach["coach_id"]},
        {"_id": 0, "user_id": 1}
    ).to_list(100)
    client_ids = [c["user_id"] for c in clients]
    
    # Aggregate stats
    total_sprints = 0
    total_commitments = 0
    completed_commitments = 0
    active_today = 0
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    for uid in client_ids:
        sprints = await db.sprint_logs.count_documents({
            "user_id": uid,
            "completed": True
        })
        total_sprints += sprints
        
        commits = await db.commitments.count_documents({"user_id": uid})
        total_commitments += commits
        
        completed = await db.commitments.count_documents({
            "user_id": uid,
            "completed": True
        })
        completed_commitments += completed
        
        # Check if active today
        today_activity = await db.feed.find_one({
            "user_id": uid,
            "created_at": {"$regex": f"^{today}"}
        })
        if today_activity:
            active_today += 1
    
    avg_completion = round((completed_commitments / total_commitments * 100) if total_commitments > 0 else 0, 1)
    
    return {
        "total_clients": total_clients,
        "active_today": active_today,
        "total_sprints_completed": total_sprints,
        "total_commitments": total_commitments,
        "completed_commitments": completed_commitments,
        "average_completion_rate": avg_completion
    }


# ---- User Coach Selection ----

@api_router.get("/coaches")
async def list_available_coaches(request: Request):
    """List all active coaches (for users to select)"""
    user = await get_user_from_request(request)
    
    coaches = await db.coaches.find(
        {"is_active": True},
        {"_id": 0}
    ).to_list(50)
    
    result = []
    for c in coaches:
        clients_count = await db.users.count_documents({"coach_id": c["coach_id"]})
        result.append({
            "coach_id": c["coach_id"],
            "name": c.get("name"),
            "picture": c.get("picture"),
            "bio": c.get("bio"),
            "title": c.get("title", "Coach"),
            "specialties": c.get("specialties", []),
            "clients_count": clients_count
        })
    
    return result

@api_router.get("/user/coach")
async def get_user_coach(request: Request):
    """Get user's current coach"""
    user = await get_user_from_request(request)
    
    if not user.get("coach_id"):
        return {"has_coach": False, "coach": None}
    
    coach = await db.coaches.find_one(
        {"coach_id": user["coach_id"]},
        {"_id": 0}
    )
    
    if not coach:
        return {"has_coach": False, "coach": None}
    
    return {
        "has_coach": True,
        "coach": {
            "coach_id": coach["coach_id"],
            "name": coach.get("name"),
            "picture": coach.get("picture"),
            "bio": coach.get("bio"),
            "title": coach.get("title", "Coach"),
            "email": coach.get("email")
        },
        "consent_given": user.get("coach_consent_given", False),
        "assigned_at": user.get("coach_assigned_at")
    }

@api_router.post("/user/coach/select")
async def select_coach(data: UserCoachSelection, request: Request):
    """User selects a coach (requires consent)"""
    user = await get_user_from_request(request)
    
    if not data.consent_given:
        raise HTTPException(
            status_code=400,
            detail="You must consent to sharing your data with the coach"
        )
    
    # Verify coach exists and is active
    coach = await db.coaches.find_one({"coach_id": data.coach_id, "is_active": True})
    if not coach:
        raise HTTPException(status_code=404, detail="Coach not found or inactive")
    
    # Check if user already has a coach
    if user.get("coach_id") and user.get("coach_id") != data.coach_id:
        raise HTTPException(
            status_code=400,
            detail="You already have a coach. Please request a change first."
        )
    
    # Assign coach
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "coach_id": data.coach_id,
            "coach_consent_given": True,
            "coach_assigned_at": datetime.now(timezone.utc).isoformat(),
        }}
    )
    
    return {
        "success": True,
        "coach_name": coach.get("name"),
        "message": f"You are now being coached by {coach.get('name')}"
    }

@api_router.post("/user/coach/request-change")
async def request_coach_change(data: CoachChangeRequest, request: Request):
    """User requests to change their coach"""
    user = await get_user_from_request(request)
    
    if not user.get("coach_id"):
        raise HTTPException(status_code=400, detail="You don't have a coach to change")
    
    # Store change request
    change_request = {
        "request_id": f"cchange_{uuid.uuid4().hex[:12]}",
        "user_id": user["user_id"],
        "current_coach_id": user["coach_id"],
        "new_coach_id": data.new_coach_id,
        "reason": data.reason,
        "status": "pending",
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.coach_change_requests.insert_one(change_request)
    
    return {
        "success": True,
        "request_id": change_request["request_id"],
        "message": "Your request to change coaches has been submitted"
    }

@api_router.delete("/user/coach")
async def remove_user_coach(request: Request):
    """User removes their coach (ends coaching relationship)"""
    user = await get_user_from_request(request)
    
    if not user.get("coach_id"):
        raise HTTPException(status_code=400, detail="You don't have a coach")
    
    # Remove coach but keep record
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "coach_id": None,
            "coach_consent_given": False,
            "coach_removed_at": datetime.now(timezone.utc).isoformat(),
            "previous_coach_id": user["coach_id"],
            "subscription_tier": "pro"  # Downgrade to pro
        }}
    )
    
    return {
        "success": True,
        "message": "You have removed your coach. Your account has been moved to Pro tier."
    }


# ---- Initialize First Coach ----

@api_router.post("/coach/init")
async def initialize_first_coach(request: Request):
    """Initialize the first coach (peter@ultradianpartners.com) - one-time setup.

    Platform admins only: this used to be callable by anyone while the coaches
    collection was empty.
    """
    await verify_admin(request)
    # Check if any coaches exist
    existing = await db.coaches.find_one({})
    if existing:
        raise HTTPException(status_code=400, detail="Coaches already initialized")
    
    # Create the first coach
    first_coach = Coach(
        email="peter@ultradianpartners.com",
        name="Peter",
        title="Founder & Lead Coach",
        bio="Founder of Ultradian Partners. Helping professionals achieve peak performance through the Ultradian Rhythm methodology.",
        specialties=["Executive Coaching", "Productivity", "Leadership"]
    )
    
    coach_doc = first_coach.model_dump()
    coach_doc["created_at"] = coach_doc["created_at"].isoformat()
    coach_doc.pop("_id", None)
    
    await db.coaches.insert_one(coach_doc)
    
    return {
        "success": True,
        "coach_id": first_coach.coach_id,
        "message": "First coach (peter@ultradianpartners.com) has been initialized"
    }


# ======
# TIMEZONE & LINKEDIN PROFILE
# ======



# ======
# TIMEZONE & LINKEDIN PROFILE
# ======

@api_router.post("/user/timezone")
async def update_user_timezone(data: TimezoneUpdate, request: Request):
    """Update user's timezone setting"""
    user = await get_user_from_request(request)
    
    # Validate timezone
    try:
        import pytz
        pytz.timezone(data.timezone)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid timezone: {data.timezone}")
    
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"timezone": data.timezone, "timezone_updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    logger.info(f"User {user['user_id']} updated timezone to {data.timezone}")
    
    return {
        "success": True,
        "timezone": data.timezone,
        "message": f"Timezone updated to {data.timezone}"
    }

@api_router.get("/user/timezone")
async def get_user_timezone(request: Request):
    """Get user's current timezone"""
    user = await get_user_from_request(request)
    return {"timezone": user.get("timezone", "UTC")}


class TimezoneUpdate(BaseModel):
    timezone: str


@api_router.post("/user/timezone")
async def update_user_timezone(data: TimezoneUpdate, request: Request):
    """Update user's timezone setting"""
    user = await get_user_from_request(request)
    
    # Validate timezone
    try:
        import pytz
        pytz.timezone(data.timezone)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid timezone: {data.timezone}")
    
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"timezone": data.timezone, "timezone_updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    logger.info(f"User {user['user_id']} updated timezone to {data.timezone}")
    
    return {
        "success": True,
        "timezone": data.timezone,
        "message": f"Timezone updated to {data.timezone}"
    }


# Also create an alias endpoint for the frontend


# Also create an alias endpoint for the frontend
@api_router.post("/users/timezone")
async def update_user_timezone_alias(request: Request):
    """Update user's timezone setting (alias endpoint)"""
    user = await get_user_from_request(request)
    body = await request.json()
    tz = body.get("timezone")
    
    if not tz:
        raise HTTPException(status_code=400, detail="timezone is required")
    
    # Validate timezone
    try:
        import pytz
        pytz.timezone(tz)
    except Exception:
        raise HTTPException(status_code=400, detail=f"Invalid timezone: {tz}")
    
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"timezone": tz, "timezone_updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    logger.info(f"User {user['user_id']} updated timezone to {tz}")
    
    return {
        "success": True,
        "timezone": tz,
        "message": f"Timezone updated to {tz}"
    }


@api_router.post("/user/onboarding-complete")
async def mark_onboarding_complete(request: Request):
    """Mark user onboarding as complete"""
    user = await get_user_from_request(request)
    
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {"onboarding_completed": True, "onboarding_completed_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    return {"status": "completed"}

@api_router.get("/user/preferences")
async def get_user_preferences(request: Request):
    """Get user preferences including sprint durations"""
    user = await get_user_from_request(request)
    
    prefs = await db.user_preferences.find_one(
        {"user_id": user["user_id"]},
        {"_id": 0}
    )
    
    return prefs or {"user_id": user["user_id"], "sprint_durations": {}}

@api_router.put("/user/preferences")
async def update_user_preferences(request: Request):
    """Update user preferences including sprint durations"""
    user = await get_user_from_request(request)
    body = await request.json()
    
    update_data = {
        "user_id": user["user_id"],
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    # Update sprint durations if provided
    if "sprint_durations" in body:
        from sprint_windows import SPRINT_FOCUS_MINUTES
        update_data["sprint_durations"] = {
            str(slot): minutes for slot, minutes in SPRINT_FOCUS_MINUTES.items()
        }

    # Break duration (minutes between sprints)
    if "break_duration" in body:
        from sprint_windows import RECOVERY_MINUTES
        update_data["break_duration"] = RECOVERY_MINUTES

    # Sprints-per-day plan (1–6). 1–2 is the beginner norm; 6 is mastery.
    if "sprints_per_day" in body:
        try:
            n = int(body["sprints_per_day"])
            update_data["sprints_per_day"] = max(1, min(6, n))
        except (TypeError, ValueError):
            pass

    # Personal day-start time ("HH:MM", 24h local). Shifts only the user's
    # PERSONAL sprint schedule/timer; shared coworking rooms stay on the
    # community clock. Ignore malformed values rather than 400 the whole save.
    if "day_start_time" in body:
        raw = body["day_start_time"]
        if isinstance(raw, str):
            parts = raw.split(":")
            if len(parts) == 2 and parts[0].isdigit() and parts[1].isdigit():
                hh, mm = int(parts[0]), int(parts[1])
                if 0 <= hh <= 23 and 0 <= mm <= 59:
                    update_data["day_start_time"] = f"{hh:02d}:{mm:02d}"
    
    await db.user_preferences.update_one(
        {"user_id": user["user_id"]},
        {"$set": update_data},
        upsert=True
    )
    
    return {"status": "updated", "preferences": update_data}

@api_router.post("/user/linkedin/import")
async def import_linkedin_profile(data: LinkedInImport, request: Request):
    """Import LinkedIn profile data (via URL scrape or manual paste)"""
    user = await get_user_from_request(request)
    
    linkedin_data = {}
    
    if data.manual_data:
        # Manual paste option
        linkedin_data = {
            "headline": data.manual_data.get("headline", ""),
            "company": data.manual_data.get("company", ""),
            "about": data.manual_data.get("about", ""),
            "picture_url": data.manual_data.get("picture_url"),
            "import_method": "manual"
        }
    elif data.linkedin_url:
        # URL scrape option
        linkedin_data = await scrape_linkedin_profile(data.linkedin_url)
        linkedin_data["import_method"] = "scrape"
    else:
        raise HTTPException(status_code=400, detail="Provide either linkedin_url or manual_data")
    
    # Update user profile
    update_data = {}
    if linkedin_data.get("headline"):
        update_data["title"] = linkedin_data["headline"]
    if linkedin_data.get("company"):
        update_data["company"] = linkedin_data["company"]
    if linkedin_data.get("about"):
        update_data["bio"] = linkedin_data["about"]
    if linkedin_data.get("picture_url"):
        update_data["picture"] = linkedin_data["picture_url"]
    
    update_data["linkedin_data"] = linkedin_data
    update_data["linkedin_imported_at"] = datetime.now(timezone.utc).isoformat()
    
    if update_data:
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": update_data}
        )
    
    return {
        "success": True,
        "imported": linkedin_data,
        "message": "LinkedIn profile imported successfully"
    }

async def scrape_linkedin_profile(url: str) -> Dict[str, Any]:
    """Attempt to scrape public LinkedIn profile data"""
    import httpx
    from urllib.parse import urlparse
    
    # Clean URL
    url = (url or "").strip()
    if url and "://" not in url:
        url = "https://" + url
    
    # Validate URL strictly (SSRF): https, exact LinkedIn host, /in/ profile path
    try:
        parsed = urlparse(url)
        port = parsed.port
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid LinkedIn URL")
    if (
        parsed.scheme != "https"
        or (parsed.hostname or "").lower() not in ("linkedin.com", "www.linkedin.com")
        or port is not None
        or parsed.username is not None
        or parsed.password is not None
        or not parsed.path.startswith("/in/")
    ):
        raise HTTPException(status_code=400, detail="Invalid LinkedIn URL")
    
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            # Add headers to mimic browser
            headers = {
                "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36",
                "Accept": "text/html,application/xhtml+xml",
                "Accept-Language": "en-US,en;q=0.9"
            }
            
            # Never follow redirects: they could point at an internal host.
            response = await client.get(url, headers=headers, follow_redirects=False)
            
            if response.status_code != 200:
                logger.info(f"LinkedIn scrape non-200: status={response.status_code}")
                return {
                    "error": "Could not access LinkedIn profile",
                }
            
            html = response.text
            
            # Basic parsing - LinkedIn obfuscates a lot, so this is limited
            # Extract from meta tags which are more accessible
            import re
            
            # Try to get title/headline from og:title or page title
            headline = ""
            title_match = re.search(r'<title[^>]*>([^<]+)</title>', html, re.IGNORECASE)
            if title_match:
                title_text = title_match.group(1)
                # LinkedIn titles are like "Name - Title - Company | LinkedIn"
                parts = title_text.split(" - ")
                if len(parts) >= 2:
                    headline = parts[1].split(" | ")[0].strip()
            
            # Try og:description for about
            about = ""
            desc_match = re.search(r'<meta[^>]*property=["\']og:description["\'][^>]*content=["\']([^"\']+)["\']', html, re.IGNORECASE)
            if desc_match:
                about = desc_match.group(1)
            
            # Try og:image for picture
            picture = ""
            img_match = re.search(r'<meta[^>]*property=["\']og:image["\'][^>]*content=["\']([^"\']+)["\']', html, re.IGNORECASE)
            if img_match:
                picture = img_match.group(1)
            
            # Extract company from headline if possible
            company = ""
            if " at " in headline:
                company = headline.split(" at ")[-1].strip()
                headline = headline.split(" at ")[0].strip()
            elif " @ " in headline:
                company = headline.split(" @ ")[-1].strip()
                headline = headline.split(" @ ")[0].strip()
            
            return {
                "headline": headline,
                "company": company,
                "about": about[:500] if about else "",  # Limit length
                "picture_url": picture if picture and "linkedin" in picture else None,
                "scraped_from": url
            }
            
    except Exception as e:
        logger.warning(f"LinkedIn scrape failed: {type(e).__name__}")
        return {
            "error": "Could not access LinkedIn profile",
            "headline": "",
            "company": "",
            "about": ""
        }

@api_router.get("/user/linkedin")
async def get_linkedin_data(request: Request):
    """Get user's imported LinkedIn data"""
    user = await get_user_from_request(request)
    
    return {
        "has_linkedin": bool(user.get("linkedin_data")),
        "linkedin_data": user.get("linkedin_data"),
        "imported_at": user.get("linkedin_imported_at"),
        "title": user.get("title"),
        "company": user.get("company"),
        "bio": user.get("bio")
    }


# ======
# DAILY & WEEKLY DIGEST EMAILS
# ======

@api_router.post("/digest/user/preview")
async def preview_user_daily_digest(request: Request):
    """Preview the daily digest email for the current user"""
    user = await get_user_from_request(request)
    
    # Generate recap data
    recap_data = await generate_user_daily_recap_data(user["user_id"])
    
    return recap_data

@api_router.post("/digest/user/send")
async def send_user_daily_digest(request: Request):
    """Send daily digest email to the current user"""
    from emails import get_email_service, EmailRecipient
    
    user = await get_user_from_request(request)
    
    # Generate recap data
    recap_data = await generate_user_daily_recap_data(user["user_id"])
    
    # Send email
    email_service = get_email_service()
    recipient = EmailRecipient(email=user["email"], name=user.get("name", ""))
    result = email_service.send_user_daily_recap(recipient, recap_data)
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "status": result.get("status")
    }

@api_router.post("/digest/coach/preview")
async def preview_coach_weekly_digest(request: Request):
    """Preview the weekly digest email for the current coach"""
    coach = await get_coach_from_request(request)
    
    # Generate recap data
    recap_data = await generate_coach_weekly_recap_data(coach["coach_id"])
    
    return recap_data

@api_router.post("/digest/coach/send")
async def send_coach_weekly_digest(request: Request):
    """Send weekly digest email to the current coach"""
    from emails import get_email_service, EmailRecipient
    
    coach = await get_coach_from_request(request)
    
    # Generate recap data
    recap_data = await generate_coach_weekly_recap_data(coach["coach_id"])
    
    # Send email
    email_service = get_email_service()
    recipient = EmailRecipient(email=coach["email"], name=coach.get("name", ""))
    result = email_service.send_coach_weekly_recap(recipient, recap_data)
    
    return {
        "success": result.get("status") == "sent",
        "message_id": result.get("messageId"),
        "status": result.get("status")
    }


async def generate_user_daily_recap_data(user_id: str) -> Dict[str, Any]:
    """Generate all data needed for user daily recap email"""
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    display_date = datetime.now(timezone.utc).strftime("%B %d, %Y")
    
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        return {}
    
    # Get today's commitments
    commitments = await db.commitments.find(
        {"user_id": user_id, "date": today},
        {"_id": 0}
    ).to_list(20)
    
    total_commitments = len(commitments)
    completed_commitments = len([c for c in commitments if c.get("completed")])
    completion_rate = round((completed_commitments / total_commitments * 100) if total_commitments > 0 else 0)
    
    # Get sprints completed today
    sprints = await db.sprint_logs.find(
        {"user_id": user_id, "date": today, "completed": True},
        {"_id": 0}
    ).to_list(10)
    sprints_completed = len(sprints)
    focus_hours = round(sum(s.get("actual_duration", 90) for s in sprints) / 60, 1)
    
    # Count revenue-related items
    revenue_items = len([c for c in commitments if c.get("completed") and "revenue" in c.get("text", "").lower()])
    
    # Get user's circle comparison
    circle_avg_rate = 0
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active"},
        {"_id": 0}
    ).to_list(10)
    
    if memberships:
        circle_ids = [m["circle_id"] for m in memberships]
        circle_members = await db.circle_memberships.find(
            {"circle_id": {"$in": circle_ids}, "status": "active"},
            {"_id": 0}
        ).to_list(100)
        
        member_rates = []
        for m in circle_members:
            if m["user_id"] != user_id:
                m_commits = await db.commitments.find(
                    {"user_id": m["user_id"], "date": today},
                    {"_id": 0}
                ).to_list(20)
                if m_commits:
                    m_completed = len([c for c in m_commits if c.get("completed")])
                    member_rates.append(round(m_completed / len(m_commits) * 100))
        
        if member_rates:
            circle_avg_rate = round(sum(member_rates) / len(member_rates))
    
    # Get platform average
    all_users_today = await db.commitments.aggregate([
        {"$match": {"date": today}},
        {"$group": {
            "_id": "$user_id",
            "total": {"$sum": 1},
            "completed": {"$sum": {"$cond": ["$completed", 1, 0]}}
        }}
    ]).to_list(1000)
    
    platform_rates = [round(u["completed"] / u["total"] * 100) for u in all_users_today if u["total"] > 0]
    platform_avg_rate = round(sum(platform_rates) / len(platform_rates)) if platform_rates else 0
    
    # Calculate percentile
    platform_percentile = None
    if platform_rates and completion_rate > 0:
        better_than = len([r for r in platform_rates if r < completion_rate])
        platform_percentile = 100 - round(better_than / len(platform_rates) * 100)
    
    # Get current streak
    profile_stats = user.get("profile_stats", {})
    current_streak = profile_stats.get("current_streak_days", 0)
    
    # Get circle activity
    circle_activity = []
    if memberships:
        feed_items = await db.feed.find(
            {"circle_id": {"$in": circle_ids}, "user_id": {"$ne": user_id}},
            {"_id": 0}
        ).sort("created_at", -1).limit(5).to_list(5)
        
        for item in feed_items:
            circle_activity.append({
                "user_name": item.get("user_name", "A member"),
                "action": item.get("action", "completed a sprint"),
                "time": item.get("created_at", "")[:10] if item.get("created_at") else ""
            })
    
    # Get tomorrow's commitments
    tomorrow = (datetime.now(timezone.utc) + timedelta(days=1)).strftime("%Y-%m-%d")
    tomorrow_commits = await db.commitments.find(
        {"user_id": user_id, "date": tomorrow},
        {"_id": 0, "text": 1, "category": 1}
    ).to_list(10)
    
    tomorrow_commitments = [
        {"text": c.get("text", ""), "category": c.get("category")}
        for c in tomorrow_commits
    ]
    
    # Execution items
    execution_items = [
        {"text": c.get("text", ""), "completed": c.get("completed", False)}
        for c in commitments
    ]
    
    return {
        "date": display_date,
        "hour": datetime.now(timezone.utc).hour,
        "completion_rate": completion_rate,
        "current_streak": current_streak,
        "sprints_completed": sprints_completed,
        "commitments_completed": completed_commitments,
        "total_commitments": total_commitments,
        "focus_hours": focus_hours,
        "revenue_items": revenue_items,
        "circle_avg_rate": circle_avg_rate,
        "platform_avg_rate": platform_avg_rate,
        "platform_percentile": platform_percentile,
        "execution_items": execution_items,
        "circle_activity": circle_activity,
        "tomorrow_commitments": tomorrow_commitments
    }


async def generate_coach_weekly_recap_data(coach_id: str) -> Dict[str, Any]:
    """Generate all data needed for coach weekly recap email"""
    # Date calculations
    today = datetime.now(timezone.utc)
    week_start = today - timedelta(days=today.weekday())
    week_end = week_start + timedelta(days=6)
    week_range = f"{week_start.strftime('%b %d')} - {week_end.strftime('%b %d, %Y')}"
    
    coach = await db.coaches.find_one({"coach_id": coach_id}, {"_id": 0})
    if not coach:
        return {}
    
    # Get all clients
    clients = await db.users.find(
        {"coach_id": coach_id},
        {"_id": 0, "password_hash": 0}
    ).to_list(100)
    
    total_clients = len(clients)
    active_clients = 0
    total_sprints = 0
    all_completion_rates = []
    
    all_clients_data = []
    needs_attention = []
    top_performers = []
    
    # Weekly activity by day
    week_activity = []
    for i in range(7):
        day = week_start + timedelta(days=i)
        day_str = day.strftime("%Y-%m-%d")
        day_label = day.strftime("%a")
        
        day_activity = 0
        for client in clients:
            sprints = await db.sprint_logs.count_documents({
                "user_id": client["user_id"],
                "date": day_str,
                "completed": True
            })
            day_activity += sprints
        
        week_activity.append({
            "label": day_label,
            "count": day_activity,
            "percentage": min(day_activity * 10, 100)  # Scale for visualization
        })
    
    # Process each client
    for client in clients:
        # Get weekly stats
        sprints_this_week = 0
        commitments_completed = 0
        total_commitments = 0
        days_active = 0
        
        for i in range(7):
            day = week_start + timedelta(days=i)
            day_str = day.strftime("%Y-%m-%d")
            
            day_sprints = await db.sprint_logs.count_documents({
                "user_id": client["user_id"],
                "date": day_str,
                "completed": True
            })
            sprints_this_week += day_sprints
            if day_sprints > 0:
                days_active += 1
            
            day_commits = await db.commitments.find(
                {"user_id": client["user_id"], "date": day_str},
                {"_id": 0}
            ).to_list(20)
            total_commitments += len(day_commits)
            commitments_completed += len([c for c in day_commits if c.get("completed")])
        
        if days_active > 0:
            active_clients += 1
        
        total_sprints += sprints_this_week
        completion_rate = round((commitments_completed / total_commitments * 100) if total_commitments > 0 else 0)
        all_completion_rates.append(completion_rate)
        
        # Get streak
        profile_stats = client.get("profile_stats", {})
        streak = profile_stats.get("current_streak_days", 0)
        
        client_data = {
            "name": client.get("name", "Unknown"),
            "email": client.get("email", ""),
            "sprints_this_week": sprints_this_week,
            "completion_rate": completion_rate,
            "commitments_completed": commitments_completed,
            "total_commitments": total_commitments,
            "days_active": days_active,
            "streak": streak,
            "status": "Active" if days_active >= 3 else "Moderate" if days_active >= 1 else "Inactive"
        }
        
        all_clients_data.append(client_data)
        
        # Check if needs attention (low activity or declining)
        if days_active < 2 or completion_rate < 30:
            needs_attention.append({
                **client_data,
                "alert_reason": "Low Activity" if days_active < 2 else "Low Completion",
                "trend_message": f"Only {days_active} days active this week" if days_active < 2 else f"Completion rate dropped to {completion_rate}%"
            })
        
        # Check if top performer
        if completion_rate >= 80 and days_active >= 5:
            top_performers.append({
                **client_data,
                "percentile": 10,
                "trend_message": f"Maintaining {streak} day streak"
            })
    
    # Sort top performers by completion rate
    top_performers = sorted(top_performers, key=lambda x: x["completion_rate"], reverse=True)[:3]
    
    # Calculate averages
    avg_completion = round(sum(all_completion_rates) / len(all_completion_rates)) if all_completion_rates else 0
    
    # Generate action items
    action_items = []
    if needs_attention:
        action_items.append({
            "icon": "📞",
            "title": f"Check in with {len(needs_attention)} client(s)",
            "description": "Some clients may need extra support or motivation"
        })
    if active_clients < total_clients * 0.7:
        action_items.append({
            "icon": "📧",
            "title": "Send engagement reminder",
            "description": f"{total_clients - active_clients} clients haven't been active this week"
        })
    
    return {
        "week_range": week_range,
        "total_clients": total_clients,
        "active_clients": active_clients,
        "avg_completion": avg_completion,
        "total_sprints": total_sprints,
        "week_activity": week_activity,
        "needs_attention": needs_attention[:5],  # Limit to 5
        "top_performers": top_performers,
        "all_clients": all_clients_data,
        "action_items": action_items
    }


# ======
# ROOT AND HEALTH
# ======

# ===== ADMIN ENDPOINTS =====

# Admin emails - can be set via environment variable or defaults
ADMIN_EMAILS = os.environ.get('ADMIN_EMAILS', 'peter@1691inc.com').split(',')

async def verify_admin(request: Request):
    """Verify that the current user is an admin"""
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    token = auth_header.split(" ")[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
        user_id = payload.get("user_id")
        user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        if not user:
            raise HTTPException(status_code=401, detail="User not found")
        
        # Check if user is admin by email or is_admin flag
        is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
        if not is_admin:
            raise HTTPException(status_code=403, detail="Admin access required")
        
        return user
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=401, detail="Token expired")
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")


@api_router.get("/admin/customer-program-summary")
async def get_admin_customer_program_summary(request: Request):
    """Return read-only, privacy-safe program aggregates for the Overview."""
    await verify_admin(request)
    from services.admin_customer_program_summary import (
        AdminCustomerProgramSummaryLimitExceeded,
        build_admin_customer_program_summary,
    )

    try:
        return await build_admin_customer_program_summary(db)
    except AdminCustomerProgramSummaryLimitExceeded as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc


@api_router.get("/admin/users")
async def get_all_users(
    request: Request,
    skip: int = 0,
    limit: int = 50,
    sort_by: str = "activity",
    customer_program: Optional[str] = None,
    search: Optional[str] = None,
):
    """Get all users (admin only)"""
    admin = await verify_admin(request)

    # Keep these query filters bounded and validate them only after confirming
    # admin access, so unauthenticated callers cannot use the endpoint as a
    # search/validation oracle.
    from services.admin_customer_programs import (
        MAX_ADMIN_PROGRAM_USERS,
        AdminCustomerProgramResolutionLimitExceeded,
        resolve_admin_customer_programs,
    )
    if skip < 0:
        raise HTTPException(status_code=422, detail="skip must be non-negative")
    if limit < 1 or limit > 500:
        raise HTTPException(status_code=422, detail="limit must be between 1 and 500")
    if sort_by not in {"activity", "created", "name"}:
        raise HTTPException(status_code=422, detail="sort_by must be activity, created, or name")
    if customer_program not in {None, "oneday", "upsprint"}:
        raise HTTPException(status_code=422, detail="customer_program must be oneday or upsprint")
    if search is not None and len(search) > 200:
        raise HTTPException(status_code=422, detail="search must be at most 200 characters")

    import re as _re
    user_query = {}
    if search and search.strip():
        escaped_search = _re.escape(search.strip())
        user_query = {
            "$or": [
                {"name": {"$regex": escaped_search, "$options": "i"}},
                {"email": {"$regex": escaped_search, "$options": "i"}},
            ]
        }
    cursor = db.users.find(user_query, {"_id": 0, "password_hash": 0})
    all_users = await cursor.to_list(length=MAX_ADMIN_PROGRAM_USERS + 1)
    if len(all_users) > MAX_ADMIN_PROGRAM_USERS:
        raise HTTPException(
            status_code=503,
            detail="Admin user population exceeded the safe customer-program resolution limit.",
        )
    try:
        program_by_user = await resolve_admin_customer_programs(all_users, db)
    except AdminCustomerProgramResolutionLimitExceeded as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    if customer_program is not None:
        all_users = [
            user for user in all_users
            if program_by_user.get(user.get("user_id"), {}).get("customer_program")
            == customer_program
        ]
    total_count = len(all_users)

    # PERF: batch the "last completed sprint date" per user in ONE aggregation
    # (no N+1). Sprint counts / recency live ONLY in sprint_logs completed:True.
    last_completed_by_user = {}
    completed_count_by_user = {}
    async for row in db.sprint_logs.aggregate([
        {"$match": {"completed": True}},
        {"$group": {
            "_id": "$user_id",
            "last_date": {"$max": "$date"},
            "count": {"$sum": 1},
        }},
    ]):
        last_completed_by_user[row["_id"]] = row.get("last_date")
        completed_count_by_user[row["_id"]] = row.get("count", 0)

    today_str = datetime.now(timezone.utc).strftime("%Y-%m-%d")

    def _days_since(date_str):
        if not date_str:
            return None
        try:
            d = datetime.strptime(date_str[:10], "%Y-%m-%d")
            return max(0, (datetime.strptime(today_str, "%Y-%m-%d") - d).days)
        except Exception:
            return None

    # Enrich with additional stats and last activity
    from services.revenue_classification import (
        classify_access_cohort,
        classify_revenue_user,
    )
    enriched_users = []
    for user in all_users:
        user_id = user.get("user_id")
        program = program_by_user.get(user_id, {
            "customer_program": "upsprint",
            "oneday_membership_status": None,
            "is_oneday_member": False,
            "oneday_role": None,
            "oneday_staff_role": None,
        })
        
        # Get commitment count and last commitment
        commitment_count = await db.commitments.count_documents({"user_id": user_id})
        last_commitment = await db.commitments.find_one(
            {"user_id": user_id}, 
            {"_id": 0, "created_at": 1},
            sort=[("created_at", -1)]
        )
        
        # Get sprint count and last sprint
        sprint_count = await db.sprints.count_documents({"user_id": user_id})
        last_sprint = await db.sprints.find_one(
            {"user_id": user_id},
            {"_id": 0, "started_at": 1},
            sort=[("started_at", -1)]
        )
        
        # Get circle membership count
        circle_count = await db.circle_memberships.count_documents({"user_id": user_id})
        
        # Helper to parse dates (handles both datetime objects and ISO strings)
        # Returns timezone-aware datetime or None
        def parse_date(d):
            if d is None:
                return None
            if isinstance(d, datetime):
                # If naive datetime, assume UTC
                if d.tzinfo is None:
                    return d.replace(tzinfo=timezone.utc)
                return d
            if isinstance(d, str):
                try:
                    parsed = datetime.fromisoformat(d.replace('Z', '+00:00'))
                    # If naive datetime, assume UTC
                    if parsed.tzinfo is None:
                        return parsed.replace(tzinfo=timezone.utc)
                    return parsed
                except:
                    return None
            return None
        
        # Calculate last activity date
        activity_dates = []
        
        # Add created_at
        created = parse_date(user.get("created_at"))
        if created:
            activity_dates.append(created)
        
        # Add last commitment
        if last_commitment:
            commit_date = parse_date(last_commitment.get("created_at"))
            if commit_date:
                activity_dates.append(commit_date)
        
        # Add last sprint
        if last_sprint:
            sprint_date = parse_date(last_sprint.get("started_at"))
            if sprint_date:
                activity_dates.append(sprint_date)
        
        # Add last login
        login_date = parse_date(user.get("last_login"))
        if login_date:
            activity_dates.append(login_date)
        
        # Get most recent activity
        last_activity = max(activity_dates) if activity_dates else None
        
        # Convert to ISO string for JSON serialization
        last_activity_str = last_activity.isoformat() if last_activity else None
        created_at_str = user.get("created_at")
        if isinstance(created_at_str, datetime):
            created_at_str = created_at_str.isoformat()
        
        # Churn signal — days since last COMPLETED sprint (sprint_logs is source of truth)
        completed_sprint_count = completed_count_by_user.get(user_id, 0)
        days_since_sprint = _days_since(last_completed_by_user.get(user_id))
        finance = classify_revenue_user(user, ADMIN_EMAILS)
        cohort = classify_access_cohort(finance, program["is_oneday_member"])
        # Churn risk is financial only for external paying customers. Beta,
        # complimentary, trial, and founder accounts are engagement cohorts.
        is_paying = finance["is_external_paying_customer"]
        recent_sprints_14d = 0
        if days_since_sprint is not None and days_since_sprint <= 14:
            recent_sprints_14d = 1  # at least one within window
        churn_risk = bool(is_paying and recent_sprints_14d == 0)

        enriched_users.append({
            **user,
            "commitment_count": commitment_count,
            "sprint_count": sprint_count,
            "completed_sprint_count": completed_sprint_count,
            "circle_count": circle_count,
            "last_activity": last_activity_str,
            "created_at": created_at_str,
            "days_since_sprint": days_since_sprint,
            "churn_risk": churn_risk,
            **finance,
            **cohort,
            "customer_program": program["customer_program"],
            "oneday_membership_status": program["oneday_membership_status"],
            "oneday_role": program["oneday_role"],
            "oneday_staff_role": program["oneday_staff_role"],
            "is_test_account": bool(user.get("is_test_account", False)),
            "is_admin": user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
        })
    
    # Sort users (using ISO strings which sort correctly alphabetically)
    if sort_by == "activity":
        enriched_users.sort(key=lambda x: x.get("last_activity") or "", reverse=True)
    elif sort_by == "created":
        enriched_users.sort(key=lambda x: x.get("created_at") or "", reverse=True)
    elif sort_by == "name":
        enriched_users.sort(key=lambda x: str(x.get("name") or "").lower())
    
    # Apply pagination after sorting
    paginated_users = enriched_users[skip:skip + limit]
    
    return {
        "users": paginated_users,
        "total": total_count,
        "skip": skip,
        "limit": limit
    }

from routes.account import (
    AdminDeleteBody,
    admin_delete_preview,
    delete_account_as_admin,
)


@api_router.get("/admin/users/{user_id}/delete-preview")
async def preview_admin_user_deletion(user_id: str, request: Request):
    admin = await verify_admin(request)
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Account not found")
    return await admin_delete_preview(target, admin)


@api_router.post("/admin/users/{user_id}/delete")
async def delete_admin_user(
    user_id: str,
    body: AdminDeleteBody,
    request: Request,
):
    admin = await verify_admin(request)
    target = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Account not found")
    return await delete_account_as_admin(target, admin, body, "main_admin")


@api_router.get("/admin/users/export")
async def export_all_users_csv(request: Request):
    """Download every user's profile data as a CSV file (admin only).

    Includes ALL non-sensitive fields on each user document: the column set is
    the union of keys across users, so nothing is silently dropped. Credentials
    and tokens are excluded by exact name AND by substring pattern so newly
    added secret-ish fields stay out by default (fail-safe). Nested objects
    (notifications, registration_utm, ...) are JSON-encoded in their cell.
    """
    await verify_admin(request)

    import csv as _csv
    import io as _io
    import json as _json

    # Fail-safe exclusion: exact names plus substring patterns.
    _EXCLUDE_EXACT = {"password_hash", "password"}
    _EXCLUDE_PATTERNS = ("token", "secret", "password", "lock", "_key", "session")

    def _excluded(field: str) -> bool:
        f = field.lower()
        return f in _EXCLUDE_EXACT or any(p in f for p in _EXCLUDE_PATTERNS)

    from services.admin_customer_programs import (
        MAX_ADMIN_PROGRAM_USERS,
        AdminCustomerProgramResolutionLimitExceeded,
        resolve_admin_customer_programs,
    )
    users = await db.users.find({}, {"_id": 0}).to_list(
        length=MAX_ADMIN_PROGRAM_USERS + 1
    )
    if len(users) > MAX_ADMIN_PROGRAM_USERS:
        raise HTTPException(
            status_code=503,
            detail="Admin user population exceeded the safe customer-program resolution limit.",
        )
    try:
        program_by_user = await resolve_admin_customer_programs(users, db)
    except AdminCustomerProgramResolutionLimitExceeded as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    from services.revenue_classification import classify_revenue_user
    users = [
        {
            **u,
            **classify_revenue_user(u, ADMIN_EMAILS),
            **program_by_user.get(u.get("user_id"), {
                "customer_program": "upsprint",
                "oneday_membership_status": None,
            }),
        }
        for u in users
    ]

    # Stable, readable column order: common identity fields first, then the
    # rest of the union alphabetically.
    preferred = [
        "user_id", "email", "name", "auth_type", "created_at", "last_login",
        "customer_program", "oneday_membership_status",
        "subscription_tier", "subscription_status", "trial_expires_at",
        "revenue_segment", "is_stripe_paid", "is_external_paying_customer",
        "is_beta_user", "is_internal_payer", "payment_evidence",
        "first_stripe_payment_at", "last_stripe_payment_at",
        "stripe_paid_invoice_count", "lifetime_stripe_revenue_cents",
        "stripe_customer_id", "stripe_subscription_id",
        "occupation", "industry", "chronotype", "timezone", "phone",
        "sms_consent", "sms_opted_out", "referral_code", "referred_by",
        "referrals_count", "registration_source", "registration_landing_page",
    ]
    all_keys = set()
    for u in users:
        all_keys.update(k for k in u.keys() if not _excluded(k))
    all_keys.update({"customer_program", "oneday_membership_status"})
    columns = [c for c in preferred if c in all_keys]
    columns += sorted(all_keys - set(columns))

    def _cell(value):
        if value is None:
            return ""
        if isinstance(value, datetime):
            value = value.isoformat()
        elif isinstance(value, (dict, list)):
            try:
                value = _json.dumps(value, default=str)
            except Exception:
                value = str(value)
        # Neutralize spreadsheet formula injection: a user-controlled value
        # starting with = + - @ (or tab/CR) would execute as a formula when the
        # CSV is opened in Excel/Sheets. Prefix with a single quote.
        if isinstance(value, str) and (
            value.lstrip()[:1] in ("=", "+", "-", "@") or value[:1] in ("\t", "\r")
        ):
            return "'" + value
        return value

    buf = _io.StringIO()
    writer = _csv.DictWriter(buf, fieldnames=columns, extrasaction="ignore")
    writer.writeheader()
    for u in users:
        writer.writerow({k: _cell(u.get(k)) for k in columns})

    filename = f"ultradia-users-{datetime.now(timezone.utc).strftime('%Y-%m-%d')}.csv"
    return Response(
        content=buf.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )

@api_router.get("/admin/stats")
async def get_admin_stats(request: Request, range: str = "7d"):
    """Get overall platform statistics (admin only).

    `range` scopes the Recent Signups figure: 7d / 30d / ytd / all.
    Test accounts (is_test_account:true) are excluded from paid-user and
    Activation Health metrics so internal accounts never inflate the numbers.
    """
    admin = await verify_admin(request)

    # Exclude test/internal accounts from every "real user" metric.
    not_test = {"is_test_account": {"$ne": True}}

    # User stats
    total_users = await db.users.count_documents({})
    google_users = await db.users.count_documents({"auth_type": "google"})
    email_users = await db.users.count_documents({"auth_type": "email"})

    # Access stats. These describe product access, not revenue.
    free_users = await db.users.count_documents({"subscription_tier": "free"})
    pro_users = await db.users.count_documents({"subscription_tier": "pro"})
    coaching_users = await db.users.count_documents({"subscription_tier": "coaching"})
    trial_users = await db.users.count_documents({"subscription_tier": "trial"})

    from services.oneday_membership import list_active_oneday_members
    from services.revenue_classification import (
        classify_access_cohort,
        classify_revenue_user,
    )
    active_oneday_ids = {
        membership["user_id"]
        for membership in await list_active_oneday_members()
        if membership.get("user_id")
    }
    finance_users = await db.users.find(
        not_test,
        {
            "_id": 0,
            "user_id": 1,
            "email": 1,
            "is_test_account": 1,
            "demo_mode": 1,
            "first_stripe_payment_at": 1,
            "stripe_paid_invoice_count": 1,
            "admin_paid_alert_sent": 1,
        },
    ).to_list(length=None)
    classified = [
        {
            **u,
            **(finance := classify_revenue_user(u, ADMIN_EMAILS)),
            **classify_access_cohort(finance, u.get("user_id") in active_oneday_ids),
        }
        for u in finance_users
    ]
    customer_paid_users = [u for u in classified if u["is_external_paying_customer"]]
    founder_paid_users = [u for u in classified if u["is_internal_payer"]]
    general_beta_users = [u for u in classified if u["is_general_beta_user"]]
    oneday_free_users = [u for u in classified if u["is_oneday_free_user"]]
    non_paying_users = [*general_beta_users, *oneday_free_users]

    # Activity stats
    total_commitments = await db.commitments.count_documents({})
    total_sprints = await db.sprint_logs.count_documents({"completed": True})
    total_circles = await db.circles.count_documents({})

    # ---- Beta activation: beta members who ran a completed sprint in last 7 days ----
    # Sprint counts live ONLY in sprint_logs (completed:True); user.total_sprints is phantom.
    activation_user_ids = [u["user_id"] for u in non_paying_users]
    activation_denominator = len(activation_user_ids)
    activation_active = 0
    if activation_user_ids:
        seven_days_str = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
        active_ids = await db.sprint_logs.distinct("user_id", {
            "user_id": {"$in": activation_user_ids},
            "completed": True,
            "date": {"$gte": seven_days_str},
        })
        activation_active = len(active_ids)
    activation_pct = round((activation_active / activation_denominator) * 100) if activation_denominator else 0

    # Recent signups — scoped by range (7d / 30d / ytd / all)
    now = datetime.now(timezone.utc)
    range_key = (range or "7d").lower()
    if range_key == "30d":
        signup_cutoff = now - timedelta(days=30)
    elif range_key == "ytd":
        signup_cutoff = now.replace(month=1, day=1, hour=0, minute=0, second=0, microsecond=0)
    elif range_key == "all":
        signup_cutoff = None
    else:
        range_key = "7d"
        signup_cutoff = now - timedelta(days=7)

    if signup_cutoff is None:
        recent_signups = await db.users.count_documents({})
    else:
        recent_signups = await db.users.count_documents({"created_at": {"$gte": signup_cutoff}})

    # Keep the always-7d field for backward compatibility with existing UI reads.
    seven_days_ago = now - timedelta(days=7)
    recent_signups_7d = await db.users.count_documents({"created_at": {"$gte": seven_days_ago}})

    # Today's signups
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_signups = await db.users.count_documents({"created_at": {"$gte": today_start}})

    return {
        "users": {
            "total": total_users,
            "google_auth": google_users,
            "email_auth": email_users,
            "recent_signups_7d": recent_signups_7d,
            "recent_signups": recent_signups,
            "recent_signups_range": range_key,
            "today_signups": today_signups
        },
        "subscriptions": {
            "free": free_users,
            "trial": trial_users,
            "pro": pro_users,
            "coaching": coaching_users,
            "paid": len(customer_paid_users),
            "customer_paid": len(customer_paid_users),
            "founder_paid": len(founder_paid_users),
            "beta": len(general_beta_users),
            "general_beta": len(general_beta_users),
            "oneday_free": len(oneday_free_users),
            "non_paying": len(non_paying_users),
            "stage": "prerevenue" if len(customer_paid_users) == 0 else "revenue",
            "definition": "Paid requires evidence of a positive Stripe invoice. Pro access and trials are not counted as revenue.",
        },
        "activity": {
            "total_commitments": total_commitments,
            "total_sprints": total_sprints,
            "total_circles": total_circles
        },
        "activation_health": {
            "active": activation_active,
            "paid_total": activation_denominator,
            "beta_total": activation_denominator,
            "non_paying_total": activation_denominator,
            "cohort": "non_paying",
            "percentage": activation_pct,
            "target": 50,
            "window_days": 7,
        }
    }


@api_router.get("/admin/engagement-overview")
async def get_admin_engagement_overview(request: Request, range: str = "30d"):
    """Return the admin's unified, privacy-protected engagement report.

    Focus time is intentionally sourced from completed sprint logs only. A
    Commitment is often completed inside a sprint, so adding Commitment
    duration to sprint duration would double-count the member's focus time.
    """
    await verify_admin(request)

    now = datetime.now(timezone.utc)
    range_key = (range or "30d").lower()
    range_days = {"7d": 7, "30d": 30}.get(range_key)
    if range_days:
        range_start = (now - timedelta(days=range_days - 1)).date()
    else:
        range_key = "all"
        range_start = None
    today = now.date()

    def parse_datetime(value):
        if isinstance(value, datetime):
            parsed = value
        elif isinstance(value, str) and value:
            try:
                parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
            except ValueError:
                try:
                    parsed = datetime.strptime(value[:10], "%Y-%m-%d")
                except ValueError:
                    return None
        else:
            return None
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=timezone.utc)
        return parsed.astimezone(timezone.utc)

    def date_from(value):
        parsed = parse_datetime(value)
        return parsed.date() if parsed else None

    def in_range(value):
        value_date = value if hasattr(value, "year") and not isinstance(value, datetime) else date_from(value)
        if not value_date:
            return False
        return (range_start is None or value_date >= range_start) and value_date <= today

    def safe_minutes(value):
        try:
            return max(0.0, float(value or 0))
        except (TypeError, ValueError):
            return 0.0

    real_user_filter = {
        "is_test_account": {"$ne": True},
        "demo_mode": {"$ne": True},
    }
    users = await db.users.find(
        real_user_filter,
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "email": 1,
            "auth_type": 1,
            "subscription_tier": 1,
            "created_at": 1,
            "demo_mode": 1,
        },
    ).to_list(None)
    user_ids = [user.get("user_id") for user in users if user.get("user_id")]

    sprint_logs = []
    commitments = []
    if user_ids:
        sprint_logs = await db.sprint_logs.find(
            {"user_id": {"$in": user_ids}, "is_demo": {"$ne": True}},
            {"_id": 0, "user_id": 1, "date": 1, "completed": 1, "duration_minutes": 1, "created_at": 1, "is_demo": 1},
        ).to_list(None)
        commitments = await db.commitments.find(
            {
                "user_id": {"$in": user_ids},
                "is_demo": {"$ne": True},
            },
            {
                "_id": 0,
                "user_id": 1,
                "completed": 1,
                "status": 1,
                "duration_minutes": 1,
                "created_at": 1,
                "completed_at": 1,
                "updated_at": 1,
                "is_demo": 1,
            },
        ).to_list(None)

    user_by_id = {user.get("user_id"): user for user in users}
    member_stats = {
        user_id: {
            "user_id": user_id,
            "name": user_by_id[user_id].get("name"),
            "email": user_by_id[user_id].get("email"),
            "subscription_tier": user_by_id[user_id].get("subscription_tier", "free"),
            "focus_minutes": 0,
            "sprints_total": 0,
            "sprints_completed": 0,
            "commitments_created": 0,
            "commitments_completed": 0,
            "last_activity": None,
            "active": False,
        }
        for user_id in user_ids
    }
    trend_by_date = {}

    def trend_for(date_value):
        if date_value not in trend_by_date:
            trend_by_date[date_value] = {
                "date": date_value.isoformat(),
                "focus_minutes": 0,
                "sprints_completed": 0,
                "commitments_completed": 0,
            }
        return trend_by_date[date_value]

    def record_last_activity(stats, value):
        parsed = parse_datetime(value)
        if not parsed:
            return
        current = parse_datetime(stats.get("last_activity"))
        if current is None or parsed > current:
            stats["last_activity"] = parsed.isoformat()

    for sprint in sprint_logs:
        user_id = sprint.get("user_id")
        stats = member_stats.get(user_id)
        sprint_date = date_from(sprint.get("date")) or date_from(sprint.get("created_at"))
        if not stats or not in_range(sprint_date):
            continue
        stats["sprints_total"] += 1
        stats["active"] = True
        record_last_activity(stats, sprint.get("created_at") or sprint.get("date"))
        if sprint.get("completed") is True:
            duration = safe_minutes(sprint.get("duration_minutes"))
            stats["sprints_completed"] += 1
            stats["focus_minutes"] += duration
            if sprint_date:
                day = trend_for(sprint_date)
                day["focus_minutes"] += duration
                day["sprints_completed"] += 1

    for commitment in commitments:
        user_id = commitment.get("user_id")
        stats = member_stats.get(user_id)
        if not stats:
            continue
        created_date = date_from(commitment.get("created_at"))
        completed = commitment.get("completed") is True or commitment.get("status") == "completed"
        completed_date = (
            date_from(commitment.get("completed_at"))
            or date_from(commitment.get("updated_at"))
            or created_date
        )
        created_in_range = in_range(created_date)
        completed_in_range = completed and in_range(completed_date)
        if not created_in_range and not completed_in_range:
            continue
        stats["active"] = True
        record_last_activity(
            stats,
            commitment.get("completed_at") or commitment.get("updated_at") or commitment.get("created_at"),
        )
        if created_in_range:
            stats["commitments_created"] += 1
            if completed:
                stats["commitments_completed"] += 1
        if completed_in_range and completed_date:
            trend_for(completed_date)["commitments_completed"] += 1

    member_rows = []
    for stats in member_stats.values():
        stats["focus_minutes"] = round(stats["focus_minutes"], 1)
        stats["sprints_completion_rate"] = round(
            stats["sprints_completed"] / stats["sprints_total"] * 100,
            1,
        ) if stats["sprints_total"] else 0
        stats["commitment_completion_rate"] = round(
            stats["commitments_completed"] / stats["commitments_created"] * 100,
            1,
        ) if stats["commitments_created"] else 0
        row = dict(stats)
        row.pop("sprints_total")
        row.pop("active")
        member_rows.append(row)

    total_sprints = sum(stats["sprints_completed"] for stats in member_stats.values())
    # Reconstruct the denominator from the in-range logs because the member
    # response intentionally exposes only completed sprints.
    total_sprint_records = sum(
        1
        for sprint in sprint_logs
        if in_range(date_from(sprint.get("date")) or date_from(sprint.get("created_at")))
    )
    total_commitments_created = sum(stats["commitments_created"] for stats in member_stats.values())
    total_commitments_completed = sum(stats["commitments_completed"] for stats in member_stats.values())
    total_focus_minutes = round(sum(stats["focus_minutes"] for stats in member_stats.values()), 1)

    observed_dates = sorted(trend_by_date)
    if range_start is not None:
        trend_start = range_start
        trend_end = today
    elif observed_dates:
        trend_start = observed_dates[0]
        trend_end = max(today, observed_dates[-1])
    else:
        trend_start = trend_end = None

    trend = []
    if trend_start and trend_end:
        cursor = trend_start
        while cursor <= trend_end:
            trend.append(trend_by_date.get(cursor, {
                "date": cursor.isoformat(),
                "focus_minutes": 0,
                "sprints_completed": 0,
                "commitments_completed": 0,
            }))
            cursor += timedelta(days=1)

    platform = {
        "member_count": len(users),
        "test_accounts_excluded": await db.users.count_documents({"is_test_account": True}),
        "signups_in_range": sum(
            1 for user in users if in_range(date_from(user.get("created_at")))
        ),
        "subscription_tiers": {
            tier: sum(1 for user in users if user.get("subscription_tier", "free") == tier)
            for tier in ("free", "trial", "pro", "coaching")
        },
        "auth_types": {
            auth_type: sum(1 for user in users if user.get("auth_type") == auth_type)
            for auth_type in ("google", "email")
        },
        "circles": await db.circles.count_documents({}),
        "active_circle_memberships": await db.circle_memberships.count_documents(
            {"status": "active", "user_id": {"$in": user_ids}}
        ),
    }

    return {
        "range": range_key,
        "summary": {
            "member_count": len(users),
            "active_members": sum(1 for stats in member_stats.values() if stats["active"]),
            "total_focus_minutes": total_focus_minutes,
            "total_sprints_completed": total_sprints,
            "total_sprint_records": total_sprint_records,
            "total_commitments_completed": total_commitments_completed,
            "total_commitments_created": total_commitments_created,
            "sprint_completion_rate": round(total_sprints / total_sprint_records * 100, 1) if total_sprint_records else 0,
            "commitment_completion_rate": round(
                total_commitments_completed / total_commitments_created * 100, 1
            ) if total_commitments_created else 0,
        },
        "platform": platform,
        "trend": trend,
        "members": sorted(member_rows, key=lambda row: (-row["focus_minutes"], row.get("name") or row.get("email") or "")),
        "metric_definitions": [
            {
                "key": "total_focus_minutes",
                "label": "Focused time",
                "definition": "Sum of duration_minutes from completed sprint logs. This is active execution time, not time since a sprint was opened, and it excludes paused, recovery, hidden-tab, and abandoned time.",
            },
            {
                "key": "total_sprints_completed",
                "label": "Completed sprints",
                "definition": "Completed records in sprint_logs. The sprint log is the source of truth for sprint counts.",
            },
            {
                "key": "total_commitments_completed",
                "label": "Completed Commitments",
                "definition": "Commitments created in the selected range that are currently marked completed, accepting both the current completed flag and the legacy completed status.",
            },
            {
                "key": "active_members",
                "label": "Active members",
                "definition": "Members with a sprint or Commitment record in the selected range. Test accounts are excluded from this report.",
            },
            {
                "key": "completion_rates",
                "label": "Completion rates",
                "definition": "Completed records divided by records created or logged in the selected range. Commitment completion is cohort-based: created in range and completed by the time of this report.",
            },
        ],
    }


# ======
# LIVE VISITOR MONITOR - real-time site traffic for admin
# ======
def _visitors_parse_device(ua):
    """Best-effort device + browser label from a user-agent string."""
    low = (ua or "").lower()
    if "ipad" in low or "tablet" in low:
        device = "Tablet"
    elif any(t in low for t in ("mobi", "iphone", "android")):
        device = "Mobile"
    else:
        device = "Desktop"
    if "edg" in low:
        browser = "Edge"
    elif "opr" in low or "opera" in low:
        browser = "Opera"
    elif "firefox" in low or "fxios" in low:
        browser = "Firefox"
    elif "chrome" in low or "crios" in low or "chromium" in low:
        browser = "Chrome"
    elif "safari" in low:
        browser = "Safari"
    else:
        browser = "Other"
    return device, browser


def _visitors_referrer_source(ref):
    """Reduce a referrer URL to a readable source label."""
    if not ref:
        return "Direct"
    try:
        from urllib.parse import urlparse
        host = (urlparse(ref).hostname or "").lower().replace("www.", "")
        return host or "Direct"
    except Exception:
        return "Direct"


@api_router.get("/admin/visitors/live")
async def get_live_visitors(request: Request, window_minutes: int = 5):
    """Real-time site-visitor monitor (admin only).

    Every tracked analytics event carries the visitor's current page, referrer,
    device and session id, so we aggregate recent events to surface who is on
    the site right now, what they are viewing and where they came from.
    """
    await verify_admin(request)

    window_minutes = max(1, min(int(window_minutes or 5), 60))
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(minutes=window_minutes)).isoformat()
    today = now.strftime("%Y-%m-%d")

    window_match = {"created_at": {"$gte": cutoff}, "session_id": {"$nin": [None, ""]}}

    # Latest activity per active session within the window.
    session_pipeline = [
        {"$match": window_match},
        {"$sort": {"created_at": -1}},
        {"$group": {
            "_id": "$session_id",
            "user_id": {"$first": "$user_id"},
            "page": {"$first": "$properties.page"},
            "page_name": {"$first": "$properties.page_name"},
            "referrer": {"$first": "$properties.referrer"},
            "user_agent": {"$first": "$properties.userAgent"},
            "last_event": {"$first": "$event"},
            "first_seen": {"$min": "$created_at"},
            "last_seen": {"$max": "$created_at"},
            "events": {"$sum": 1},
        }},
        {"$sort": {"last_seen": -1}},
        {"$limit": 75},
    ]
    raw_sessions = await db.analytics_events.aggregate(session_pipeline).to_list(75)

    user_ids = [s["user_id"] for s in raw_sessions if s.get("user_id")]
    users_by_id = {}
    if user_ids:
        async for u in db.users.find(
            {"user_id": {"$in": user_ids}},
            {"_id": 0, "user_id": 1, "name": 1, "email": 1, "picture": 1},
        ):
            users_by_id[u["user_id"]] = u

    sessions = []
    authed = 0
    for s in raw_sessions:
        uid = s.get("user_id")
        u = users_by_id.get(uid) if uid else None
        if uid:
            authed += 1
        device, browser = _visitors_parse_device(s.get("user_agent"))
        sessions.append({
            "session_id": s.get("_id"),
            "is_authenticated": bool(uid),
            "name": (u or {}).get("name") or (u or {}).get("email"),
            "email": (u or {}).get("email"),
            "picture": (u or {}).get("picture"),
            "page": s.get("page") or s.get("page_name") or "—",
            "last_event": s.get("last_event"),
            "source": _visitors_referrer_source(s.get("referrer")),
            "device": device,
            "browser": browser,
            "events": s.get("events", 0),
            "first_seen": s.get("first_seen"),
            "last_seen": s.get("last_seen"),
        })

    # Hottest pages right now.
    pages_pipeline = [
        {"$match": {**window_match, "properties.page": {"$nin": [None, ""]}}},
        {"$group": {
            "_id": "$properties.page",
            "events": {"$sum": 1},
            "sessions": {"$addToSet": "$session_id"},
        }},
        {"$project": {"_id": 0, "page": "$_id", "events": 1, "visitors": {"$size": "$sessions"}}},
        {"$sort": {"visitors": -1, "events": -1}},
        {"$limit": 10},
    ]
    top_pages = await db.analytics_events.aggregate(pages_pipeline).to_list(10)

    # Today context.
    today_match = {"created_at": {"$gte": today}, "session_id": {"$nin": [None, ""]}}
    events_today = await db.analytics_events.count_documents(today_match)
    uniq_today = await db.analytics_events.distinct("session_id", today_match)

    return {
        "window_minutes": window_minutes,
        "as_of": now.isoformat(),
        "live_visitors": len(sessions),
        "authenticated_visitors": authed,
        "anonymous_visitors": len(sessions) - authed,
        "events_today": events_today,
        "unique_visitors_today": len(uniq_today),
        "active_sessions": sessions,
        "top_pages": top_pages,
    }


# ======
# STRIPE HEALTH DASHBOARD - Live revenue & subscription metrics
# ======

@api_router.get("/admin/stripe-health")
async def get_stripe_health(request: Request):
    """
    Live Stripe revenue + subscription health metrics for admin.
    Returns MRR, ARR, active count, trialing count, churn $ this month,
    trial conversion %, and a 6-month new-paid trend.
    Falls back gracefully if Stripe API is unreachable.
    """
    admin = await verify_admin(request)

    now = datetime.now(timezone.utc)
    month_start = datetime(now.year, now.month, 1, tzinfo=timezone.utc)

    out = {
        "mrr_cents": 0,
        "arr_cents": 0,
        "active_count": 0,
        "trialing_count": 0,
        "past_due_count": 0,
        "churn_cents_this_month": 0,
        "churn_count_this_month": 0,
        "new_trials_this_month": 0,
        "trial_conversion_rate": 0.0,
        "permanent_count": 0,
        "monthly_subs": 0,
        "annual_subs": 0,
        "stripe_connected": False,
        "stripe_error": None,
        "mrr_trend": [],
        "gross_mrr_cents": 0,
        "gross_arr_cents": 0,
        "internal_mrr_cents": 0,
        "internal_arr_cents": 0,
        "gross_active_count": 0,
        "internal_active_count": 0,
        "external_paying_count": 0,
        "business_stage": "prerevenue",
        "beta_total": 0,
        "general_beta_total": 0,
        "oneday_free_total": 0,
    }

    # ----- Active + trialing subs from Stripe (source of truth for $$) -----
    api_key = os.environ.get("STRIPE_API_KEY")
    if api_key:
        try:
            import stripe
            stripe.api_key = api_key
            internal_customers = set()
            normalized_admins = {email.strip().lower() for email in ADMIN_EMAILS}
            async for candidate in db.users.find(
                {"stripe_customer_id": {"$exists": True, "$ne": None}},
                {"_id": 0, "email": 1, "stripe_customer_id": 1},
            ):
                if str(candidate.get("email") or "").strip().lower() in normalized_admins:
                    internal_customers.add(candidate["stripe_customer_id"])
            # Active subs - sum recurring amounts normalized to monthly
            active_iter = stripe.Subscription.list(
                status="active",
                limit=100,
                expand=["data.items.data.price", "data.customer"],
            )
            for sub in active_iter.auto_paging_iter():
                sub = sub.to_dict()
                out["gross_active_count"] += 1
                customer = sub.get("customer")
                if isinstance(customer, dict):
                    customer_id = customer.get("id")
                    customer_email = str(customer.get("email") or "").strip().lower()
                else:
                    customer_id = customer
                    customer_email = ""
                is_internal = (
                    customer_id in internal_customers
                    or customer_email in normalized_admins
                )
                if is_internal:
                    out["internal_active_count"] += 1
                else:
                    out["active_count"] += 1
                for item in sub["items"]["data"]:
                    price = item.get("price") or {}
                    amount = price.get("unit_amount") or 0
                    qty = item.get("quantity") or 1
                    recurring = price.get("recurring") or {}
                    interval = recurring.get("interval", "month")
                    interval_count = recurring.get("interval_count", 1) or 1
                    if interval == "month":
                        monthly_cents = amount * qty / interval_count
                        out["monthly_subs"] += 1
                    elif interval == "year":
                        monthly_cents = amount * qty / (12 * interval_count)
                        out["annual_subs"] += 1
                    elif interval == "week":
                        monthly_cents = amount * qty * 4.33 / interval_count
                    elif interval == "day":
                        monthly_cents = amount * qty * 30 / interval_count
                    else:
                        monthly_cents = 0
                    monthly_cents = int(monthly_cents)
                    out["gross_mrr_cents"] += monthly_cents
                    if is_internal:
                        out["internal_mrr_cents"] += monthly_cents
                    else:
                        out["mrr_cents"] += monthly_cents

            # Trialing
            trial_iter = stripe.Subscription.list(status="trialing", limit=100)
            for _ in trial_iter.auto_paging_iter():
                out["trialing_count"] += 1

            # Past due (cards declined - at-risk MRR)
            pd_iter = stripe.Subscription.list(status="past_due", limit=100)
            for _ in pd_iter.auto_paging_iter():
                out["past_due_count"] += 1

            out["stripe_connected"] = True
            out["arr_cents"] = out["mrr_cents"] * 12
            out["gross_arr_cents"] = out["gross_mrr_cents"] * 12
            out["internal_arr_cents"] = out["internal_mrr_cents"] * 12
            out["external_paying_count"] = out["active_count"]
            out["business_stage"] = "prerevenue" if out["active_count"] == 0 else "revenue"
        except Exception as e:
            logger.error(f"Stripe API error in stripe-health: {e}")
            out["stripe_error"] = str(e)[:200]
    else:
        out["stripe_error"] = "STRIPE_API_KEY missing"

    # ----- Churn $ this month from local cancellation_feedback -----
    try:
        cancellations = await db.cancellation_feedback.find(
            {"created_at": {"$gte": month_start.isoformat()}},
            {"_id": 0, "user_id": 1}
        ).to_list(500)
        out["churn_count_this_month"] = len(cancellations)

        for c in cancellations:
            uid = c.get("user_id")
            if not uid:
                continue
            txn = await db.payment_transactions.find_one(
                {"user_id": uid, "payment_status": "completed"},
                {"_id": 0, "billing_period": 1, "amount": 1},
                sort=[("created_at", -1)]
            )
            if not txn:
                continue
            bp = txn.get("billing_period", "monthly")
            if bp == "annual":
                out["churn_cents_this_month"] += 2208  # $265/12
            else:
                out["churn_cents_this_month"] += 2900  # $29/mo
    except Exception as e:
        logger.error(f"Cancellation aggregation error in stripe-health: {e}")

    # ----- New trials this month -----
    try:
        out["new_trials_this_month"] = await db.users.count_documents({
            "created_at": {"$gte": month_start.isoformat()},
            "subscription_status": {"$in": ["trialing", "active", "needs_checkout"]}
        })
    except Exception as e:
        logger.error(f"new_trials count error: {e}")

    # ----- Trial conversion rate (external positive-payment users / trial starters) -----
    try:
        total_trial_starters = await db.users.count_documents({
            "stripe_customer_id": {"$exists": True, "$ne": None}
        })
        from services.revenue_classification import classify_revenue_user
        conversion_users = await db.users.find(
            {"is_test_account": {"$ne": True}},
            {"_id": 0, "email": 1, "admin_paid_alert_sent": 1,
             "first_stripe_payment_at": 1, "stripe_paid_invoice_count": 1},
        ).to_list(length=None)
        total_active_paid = sum(
            1 for u in conversion_users
            if classify_revenue_user(u, ADMIN_EMAILS)["is_external_paying_customer"]
        )
        if total_trial_starters > 0:
            out["trial_conversion_rate"] = round((total_active_paid / total_trial_starters) * 100, 1)
    except Exception as e:
        logger.error(f"conversion rate error: {e}")

    # ----- Permanent (comp/coaching) count -----
    try:
        out["permanent_count"] = await db.users.count_documents({"is_permanent_pro": True})
    except Exception:
        pass

    # ----- Beta cohort: every real user without positive Stripe evidence -----
    try:
        from services.oneday_membership import list_active_oneday_members
        from services.revenue_classification import (
            classify_access_cohort,
            classify_revenue_user,
        )
        active_oneday_ids = {
            membership["user_id"]
            for membership in await list_active_oneday_members()
            if membership.get("user_id")
        }
        beta_candidates = await db.users.find(
            {"is_test_account": {"$ne": True}},
            {
                "_id": 0,
                "user_id": 1,
                "email": 1,
                "demo_mode": 1,
                "admin_paid_alert_sent": 1,
                "first_stripe_payment_at": 1,
                "stripe_paid_invoice_count": 1,
            },
        ).to_list(length=None)
        cohort_rows = []
        for candidate in beta_candidates:
            finance = classify_revenue_user(candidate, ADMIN_EMAILS)
            cohort_rows.append(classify_access_cohort(
                finance,
                candidate.get("user_id") in active_oneday_ids,
            ))
        out["general_beta_total"] = sum(
            1 for cohort in cohort_rows if cohort["is_general_beta_user"]
        )
        out["oneday_free_total"] = sum(
            1 for cohort in cohort_rows if cohort["is_oneday_free_user"]
        )
        out["beta_total"] = out["general_beta_total"] + out["oneday_free_total"]
    except Exception as e:
        logger.error(f"beta cohort count error: {e}")

    # ----- 6-month new external-paid trend (positive Stripe invoices only) -----
    try:
        trend = []
        for i in range(5, -1, -1):
            # bucket = month i months back
            year = now.year
            month = now.month - i
            while month < 1:
                month += 12
                year -= 1
            bucket_month = datetime(year, month, 1, tzinfo=timezone.utc)
            next_month = month + 1
            next_year = year
            if next_month > 12:
                next_month = 1
                next_year += 1
            bucket_next = datetime(next_year, next_month, 1, tzinfo=timezone.utc)
            internal_user_ids = [
                u["user_id"] async for u in db.users.find(
                    {"email": {"$in": list(ADMIN_EMAILS)}},
                    {"_id": 0, "user_id": 1},
                )
            ]
            paid_starters = len(await db.stripe_revenue_events.distinct("user_id", {
                "paid_at": {
                    "$gte": bucket_month.isoformat(),
                    "$lt": bucket_next.isoformat()
                },
                "user_id": {"$nin": internal_user_ids},
            }))
            trend.append({
                "month": bucket_month.strftime("%b"),
                "new_paid": paid_starters,
            })
        out["mrr_trend"] = trend
    except Exception as e:
        logger.error(f"trend error: {e}")
        out["mrr_trend"] = []

    return out


# ---- Admin: manual trigger for seed-circle auto-decline (and visibility into pending leads) ----
@api_router.get("/admin/seed-circle-leads")
async def get_seed_circle_leads(request: Request):
    """List currently pending and recently auto-declined seed-circle join requests.
    Lets Pete see hot leads at a glance from the admin UI."""
    admin = await verify_admin(request)

    # Pending (still within 24h window) — these are HOT
    pending = await db.circle_join_requests.find(
        {"is_seed_circle_request": True, "status": "pending"},
        {"_id": 0}
    ).sort("created_at", -1).to_list(100)

    # Recently auto-declined (last 30 days)
    cutoff = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    declined = await db.circle_join_requests.find(
        {
            "is_seed_circle_request": True,
            "status": "auto_declined_seed",
            "auto_declined_at": {"$gte": cutoff},
        },
        {"_id": 0}
    ).sort("auto_declined_at", -1).to_list(200)

    # Enrich with user info
    async def enrich(requests):
        out = []
        for r in requests:
            user = await db.users.find_one({"user_id": r.get("user_id")}, {"_id": 0, "name": 1, "email": 1})
            out.append({
                **r,
                "user_name": user.get("name") if user else None,
                "user_email": user.get("email") if user else None,
            })
        return out

    return {
        "pending": await enrich(pending),
        "auto_declined": await enrich(declined),
    }


@api_router.post("/admin/seed-circle-leads/process-expired")
async def trigger_seed_circle_processor(request: Request):
    """Manually fire the seed-circle auto-decline job (admin only).
    Useful for testing or processing immediately without waiting for the hourly scheduler."""
    admin = await verify_admin(request)
    try:
        from seed_circle_processor import auto_decline_expired_seed_requests
        result = await auto_decline_expired_seed_requests()
        return {"success": True, **result}
    except Exception as e:
        logger.error(f"Manual seed-circle processor error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ---- Weekly Pete-voiced wins digest (admin previews + manual trigger) ----

@api_router.get("/admin/weekly-digest/preview")
async def preview_weekly_digest(request: Request, user_email: Optional[str] = None):
    """Preview the rendered weekly Pete-voice digest for an admin (or any specified user).
    Returns {subject, html, context, target_email}."""
    admin = await verify_admin(request)
    target = await db.users.find_one({"email": user_email or admin.get("email")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found")

    try:
        from weekly_wins_digest import build_digest_context
        from emails.service import get_email_service
        context = await build_digest_context(db, target)
        email_service = get_email_service()
        html = email_service.render_template("weekly_wins_digest.html", context)

        c = context["commitments_completed"]
        s = context["streak_days"]
        first_name = context["first_name"]
        if c == 0:
            subject = f"{first_name}, the week was quiet. Let's fix Monday."
        elif s >= 5 or c >= 15:
            subject = f"{first_name}, you executed {c} this week. Don't slow down."
        else:
            subject = f"{first_name}, here's what you executed this week."

        return {
            "target_email": target["email"],
            "subject": subject,
            "html": html,
            "context": context,
        }
    except Exception as e:
        logger.error(f"Weekly digest preview error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.post("/admin/weekly-digest/send-test")
async def send_weekly_digest_test(request: Request):
    """Send a test weekly digest to the admin's own email (does not respect scheduler timing)."""
    admin = await verify_admin(request)
    try:
        from weekly_wins_digest import send_weekly_digest_to_user
        ok = await send_weekly_digest_to_user(admin)
        return {"success": ok, "sent_to": admin.get("email")}
    except Exception as e:
        logger.error(f"Weekly digest test send error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.post("/admin/weekly-digest/send-all")
async def send_weekly_digest_all(request: Request):
    """Send the weekly digest to ALL eligible users right now (admin override).
    Use with care — bypasses Sunday-5pm timing check."""
    admin = await verify_admin(request)
    try:
        from weekly_wins_digest import send_weekly_digests_now
        result = await send_weekly_digests_now()
        return {"success": True, **result}
    except Exception as e:
        logger.error(f"Weekly digest send-all error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ======
# Six-Touch Friday health report — admin preview/test/send-all
# ======
@api_router.get("/admin/health-digest/preview")
async def preview_health_digest(request: Request, user_email: Optional[str] = None):
    """Preview the rendered Friday Six-Touch health report for an admin (or any specified user).
    Returns {target_email, subject, html, context}."""
    admin = await verify_admin(request)
    target = await db.users.find_one({"email": user_email or admin.get("email")}, {"_id": 0})
    if not target:
        raise HTTPException(status_code=404, detail="Target user not found")

    try:
        from six_touch_health_digest import build_health_context, _pete_subject
        from emails.service import get_email_service
        context = await build_health_context(db, target)
        if not context:
            raise HTTPException(
                status_code=400,
                detail="Target user has no FUB outreach config. Connect FUB and set up Relationship Management first.",
            )
        email_service = get_email_service()
        html = email_service.render_template("six_touch_health_report.html", context)
        subject = _pete_subject(
            context["first_name"],
            context["week_total"],
            context["stale_total"],
            context["streak_days"],
        )
        return {
            "target_email": target["email"],
            "subject": subject,
            "html": html,
            "context": context,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Health digest preview error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.post("/admin/health-digest/send-test")
async def send_health_digest_test(request: Request):
    """Send a test Friday health report to the admin's own email (bypasses scheduler timing).
    Admin must have a FUB outreach config to receive a meaningful preview."""
    admin = await verify_admin(request)
    try:
        from six_touch_health_digest import send_health_digest_to_user
        ok = await send_health_digest_to_user(admin)
        return {"success": ok, "sent_to": admin.get("email")}
    except Exception as e:
        logger.error(f"Health digest test send error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


@api_router.post("/admin/health-digest/send-all")
async def send_health_digest_all(request: Request):
    """Send the Friday health report to ALL eligible users right now (admin override).
    Use with care — bypasses Friday-8am timing check."""
    admin = await verify_admin(request)
    try:
        from six_touch_health_digest import send_health_digests_now
        result = await send_health_digests_now()
        return {"success": True, **result}
    except Exception as e:
        logger.error(f"Health digest send-all error: {e}")
        raise HTTPException(status_code=500, detail=str(e))


# ======
# Admin bulk email ("Broadcast")
# Audience is chosen per send:
#   - registered_users -> transactional, one message per user via Resend Batch
#   - marketing_general -> the ~14k Resend audience via Resend Broadcasts
# Safety: preview -> send-test -> typed confirmation -> send, with an atomic
# draft state guard against accidental double-sends. Drafts live in
# `admin_broadcasts` and carry the exact rendered HTML that will be sent.
# ======
BROADCAST_AUDIENCES = {
    "registered_users": {
        "label": "All registered users",
        "mechanism": "transactional_batch",
    },
    "marketing_general": {
        "label": "Marketing list (~14k beta subscribers)",
        "mechanism": "resend_broadcast",
    },
}
BROADCAST_DRAFT_TTL_MIN = 60


async def _registered_recipient_emails() -> list:
    """Normalized, de-duplicated emails for every registered user."""
    from emails.broadcast import normalize_emails
    cursor = db.users.find(
        {"email": {"$exists": True, "$nin": [None, ""]}},
        {"_id": 0, "email": 1},
    )
    docs = await cursor.to_list(length=None)
    return normalize_emails([d.get("email") for d in docs])


@api_router.get("/admin/broadcast/audiences")
async def broadcast_audiences(request: Request):
    """List the audiences available in the bulk-email picker, with counts."""
    await verify_admin(request)
    reg = await _registered_recipient_emails()
    return {
        "audiences": [
            {
                "id": "registered_users",
                "label": BROADCAST_AUDIENCES["registered_users"]["label"],
                "mechanism": "transactional_batch",
                "recipient_count": len(reg),
                "quota_warning": False,
            },
            {
                "id": "marketing_general",
                "label": BROADCAST_AUDIENCES["marketing_general"]["label"],
                "mechanism": "resend_broadcast",
                "recipient_count": None,  # managed by Resend; not cheaply countable
                "quota_warning": True,
            },
        ]
    }


@api_router.post("/admin/broadcast/preview")
async def broadcast_preview(request: Request):
    """Render the email, persist a draft, and return it for confirmation.

    Body: {audience, subject, mode: 'simple'|'html', body}
    Returns draft_id + rendered html/text + recipient_count + the exact
    confirmation phrase the admin must type to actually send.
    """
    admin = await verify_admin(request)
    payload = await request.json()
    audience = (payload.get("audience") or "").strip()
    subject = (payload.get("subject") or "").strip()
    mode = (payload.get("mode") or "simple").strip()
    body = payload.get("body") or ""

    if audience not in BROADCAST_AUDIENCES:
        raise HTTPException(status_code=400, detail="Unknown audience")
    if mode not in ("simple", "html"):
        raise HTTPException(status_code=400, detail="mode must be 'simple' or 'html'")
    if not subject:
        raise HTTPException(status_code=400, detail="Subject is required")
    if not body.strip():
        raise HTTPException(status_code=400, detail="Email body is required")

    from emails.broadcast import render_broadcast
    is_marketing = audience == "marketing_general"
    rendered = render_broadcast(mode, body, is_marketing=is_marketing)

    warnings = []
    frozen_recipients = None
    if is_marketing:
        recipient_count = None
        confirmation_phrase = "SEND TO MARKETING LIST"
        warnings.append(
            "Sends to the full Resend marketing audience. Resend manages delivery, "
            "unsubscribes, and the footer. A contacts-quota upgrade may be required to send."
        )
    else:
        # Freeze the exact recipient set at preview time so the send can't drift
        # if accounts change between preview and confirmation.
        frozen_recipients = await _registered_recipient_emails()
        recipient_count = len(frozen_recipients)
        confirmation_phrase = f"SEND TO {recipient_count} USERS"
        if recipient_count == 0:
            warnings.append("No registered users have a usable email address.")
    if mode == "html":
        warnings.append(
            "Raw HTML is sent exactly as written."
            + ("" if is_marketing
               else " A minimal UpSprint.io preferences/unsubscribe footer is appended automatically.")
        )

    draft_id = f"bcast_{uuid.uuid4().hex[:16]}"
    now = datetime.now(timezone.utc)
    draft = {
        "draft_id": draft_id,
        "audience": audience,
        "mechanism": BROADCAST_AUDIENCES[audience]["mechanism"],
        "subject": subject,
        "mode": mode,
        "body": body,
        "html": rendered["html"],
        "text": rendered["text"],
        "recipient_count": recipient_count,
        "recipients": frozen_recipients,
        "confirmation_phrase": confirmation_phrase,
        "status": "draft",
        "created_by": admin.get("email"),
        "created_by_id": admin.get("user_id"),
        "created_at": now.isoformat(),
        "expires_at": (now + timedelta(minutes=BROADCAST_DRAFT_TTL_MIN)).isoformat(),
    }
    await db.admin_broadcasts.insert_one(dict(draft))

    draft.pop("_id", None)
    return {
        "draft_id": draft_id,
        "audience": audience,
        "mechanism": draft["mechanism"],
        "subject": subject,
        "html": rendered["html"],
        "text": rendered["text"],
        "recipient_count": recipient_count,
        "confirmation_phrase": confirmation_phrase,
        "warnings": warnings,
    }


async def _load_broadcast_draft(draft_id: str, admin: dict) -> dict:
    draft = await db.admin_broadcasts.find_one({"draft_id": draft_id}, {"_id": 0})
    if not draft:
        raise HTTPException(status_code=404, detail="Draft not found")
    if draft.get("created_by_id") != admin.get("user_id"):
        raise HTTPException(status_code=403, detail="Draft belongs to another admin")
    try:
        expires = datetime.fromisoformat(draft["expires_at"])
        if expires < datetime.now(timezone.utc):
            raise HTTPException(status_code=410, detail="Draft expired — re-generate the preview")
    except (KeyError, ValueError):
        pass
    return draft


@api_router.post("/admin/broadcast/send-test")
async def broadcast_send_test(request: Request):
    """Send the drafted email only to the requesting admin's own address."""
    admin = await verify_admin(request)
    payload = await request.json()
    draft_id = (payload.get("draft_id") or "").strip()
    if not draft_id:
        raise HTTPException(status_code=400, detail="draft_id is required")
    draft = await _load_broadcast_draft(draft_id, admin)

    admin_email = admin.get("email")
    if not admin_email:
        raise HTTPException(status_code=400, detail="Your admin account has no email address")

    # The marketing unsubscribe token only resolves inside a real Resend broadcast;
    # swap it for the settings link so the test renders a clickable preview.
    test_html = (draft.get("html") or "").replace(
        "{{{RESEND_UNSUBSCRIBE_URL}}}", "https://upsprint.io/settings"
    )
    from emails.service import get_email_service, EmailRecipient
    service = get_email_service()
    result = await service.send_email_async(
        to=[EmailRecipient(admin_email)],
        subject=f"[TEST] {draft.get('subject')}",
        html_content=test_html,
        text_content=draft.get("text"),
        tags=["admin-broadcast-test"],
    )
    if result.get("status") == "error":
        raise HTTPException(status_code=502, detail=f"Test send failed: {result.get('error')}")
    return {"success": result.get("status") == "sent", "sent_to": admin_email, "status": result.get("status")}


@api_router.post("/admin/broadcast/send")
async def broadcast_send(request: Request):
    """Execute the real send after a typed confirmation. Irreversible.

    Body: {draft_id, confirmation}. Atomically claims the draft so a duplicate
    request can't double-send.
    """
    admin = await verify_admin(request)
    payload = await request.json()
    draft_id = (payload.get("draft_id") or "").strip()
    confirmation = (payload.get("confirmation") or "").strip()
    if not draft_id:
        raise HTTPException(status_code=400, detail="draft_id is required")

    draft = await _load_broadcast_draft(draft_id, admin)
    if confirmation != draft.get("confirmation_phrase"):
        raise HTTPException(status_code=400, detail="Confirmation phrase does not match")

    # Atomic claim: only a not-yet-sent draft can transition to in_progress.
    # "draft" = never attempted. "quota_blocked"/"send_failed" = MARKETING only,
    # where create() already succeeded; a retry reuses the stored broadcast_id and
    # only re-runs send(), so it can't spawn a duplicate. We deliberately do NOT
    # allow re-claiming "failed" or "partial" — a transactional batch that already
    # sent to some recipients must not be re-run against the whole list.
    claimed = await db.admin_broadcasts.find_one_and_update(
        {"draft_id": draft_id, "status": {"$in": ["draft", "send_failed", "quota_blocked"]}},
        {"$set": {"status": "in_progress", "send_started_at": datetime.now(timezone.utc).isoformat()}},
    )
    if not claimed:
        raise HTTPException(status_code=409, detail="This broadcast was already sent or is in progress")

    try:
        if draft["audience"] == "marketing_general":
            from emails.broadcast import resolve_resend_audience, create_and_send_resend_broadcast
            audience_id, audience_name = await resolve_resend_audience()
            result = await create_and_send_resend_broadcast(
                audience_id=audience_id,
                subject=draft["subject"],
                html=draft["html"],
                name=f"Admin broadcast {draft['draft_id']}",
                existing_broadcast_id=claimed.get("broadcast_id"),
            )
            final_status = "sent" if result.get("status") in ("sent", "scheduled") else result.get("status")
            await db.admin_broadcasts.update_one(
                {"draft_id": draft_id},
                {"$set": {
                    "status": final_status,
                    "result": result,
                    "audience_name": audience_name,
                    "broadcast_id": result.get("broadcast_id"),
                    "sent_at": datetime.now(timezone.utc).isoformat(),
                }},
            )
            return {
                "success": result.get("status") in ("sent", "scheduled"),
                "mechanism": "resend_broadcast",
                **result,
            }
        else:
            from emails.broadcast import send_registered_user_batch
            # Use the list frozen at preview time (not a fresh query) so we send to
            # exactly the set the admin saw the count for and confirmed.
            recipients = draft.get("recipients")
            if recipients is None:
                recipients = await _registered_recipient_emails()
            if not recipients:
                await db.admin_broadcasts.update_one(
                    {"draft_id": draft_id}, {"$set": {"status": "failed", "result": {"error": "no recipients"}}}
                )
                raise HTTPException(status_code=400, detail="No registered users with a usable email")
            stats = await send_registered_user_batch(
                recipients=recipients,
                subject=draft["subject"],
                html=draft["html"],
                text=draft.get("text"),
                tags=["admin-broadcast"],
                idempotency_prefix=draft_id,
            )
            await db.admin_broadcasts.update_one(
                {"draft_id": draft_id},
                {"$set": {
                    "status": "sent" if stats.get("failed", 0) == 0 else "partial",
                    "result": stats,
                    "sent_at": datetime.now(timezone.utc).isoformat(),
                }},
            )
            return {"success": True, "mechanism": "transactional_batch", **stats}
    except HTTPException:
        raise
    except Exception as e:
        logger.error(f"Broadcast send error ({draft_id}): {e}")
        await db.admin_broadcasts.update_one(
            {"draft_id": draft_id}, {"$set": {"status": "failed", "result": {"error": str(e)}}}
        )
        raise HTTPException(status_code=500, detail=str(e))


@api_router.get("/admin/seed-circle-leads/real-circles")
async def list_admin_owned_real_circles(request: Request):
    """List real (non-seed) circles the admin owns or coaches.
    Used by the Hot Leads tab to populate the 'Invite to real Circle' dropdown."""
    admin = await verify_admin(request)

    circles = await db.circles.find(
        {
            "owner_id": admin["user_id"],
            "is_seed": {"$ne": True},
        },
        {"_id": 0}
    ).sort("created_at", -1).to_list(50)

    out = []
    for c in circles:
        member_count = await db.circle_memberships.count_documents({
            "circle_id": c["circle_id"],
            "status": "active"
        })
        out.append({
            "circle_id": c["circle_id"],
            "name": c["name"],
            "invite_code": c.get("invite_code"),
            "member_count": member_count,
            "max_members": c.get("max_members", 12),
            "is_full": member_count >= c.get("max_members", 12),
        })

    return {"circles": out}


@api_router.post("/admin/seed-circle-leads/{request_id}/redirect")
async def redirect_seed_lead_to_real_circle(request_id: str, request: Request):
    """Redirect a seed-circle hot lead into a real circle:
    - Mark the seed request as 'redirected_to_real_circle'
    - Send the agent a circle-invite email with the real circle's invite link
    Body: {"target_circle_id": "circle_..."}
    """
    admin = await verify_admin(request)
    body = await request.json()
    target_circle_id = body.get("target_circle_id")
    if not target_circle_id:
        raise HTTPException(status_code=400, detail="target_circle_id required")

    # Look up the seed request
    seed_req = await db.circle_join_requests.find_one(
        {"request_id": request_id, "is_seed_circle_request": True},
        {"_id": 0}
    )
    if not seed_req:
        raise HTTPException(status_code=404, detail="Seed circle request not found")
    if seed_req.get("status") not in {"pending", "auto_declined_seed"}:
        raise HTTPException(
            status_code=400,
            detail=f"Cannot redirect: request is in status '{seed_req.get('status')}'"
        )

    # Look up real circle (must be admin-owned and not seed)
    target_circle = await db.circles.find_one(
        {"circle_id": target_circle_id, "owner_id": admin["user_id"], "is_seed": {"$ne": True}},
        {"_id": 0}
    )
    if not target_circle:
        raise HTTPException(status_code=404, detail="Target circle not found or not owned by you")

    # Look up user
    user = await db.users.find_one({"user_id": seed_req["user_id"]}, {"_id": 0})
    if not user or not user.get("email"):
        raise HTTPException(status_code=400, detail="User has no email")

    # Build invite link
    forwarded_host = request.headers.get('x-forwarded-host')
    forwarded_proto = request.headers.get('x-forwarded-proto', 'https')
    if forwarded_host:
        base_url = f"{forwarded_proto}://{forwarded_host}"
    else:
        host = request.headers.get('host', 'upsprint.io')
        base_url = f"https://{host}"
    # Preserve legacy-host request compatibility while emitting canonical links.
    if 'upsprint.io' in base_url or 'ultradia.io' in base_url:
        base_url = "https://upsprint.io"

    invite_code = target_circle.get("invite_code", target_circle_id)
    invite_link = f"{base_url}/join/{invite_code}"

    # Send invite email
    try:
        from emails import get_email_service, EmailRecipient
        email_service = get_email_service()
        recipient = EmailRecipient(
            email=user["email"],
            name=user.get("name") or user["email"].split("@")[0]
        )
        email_service.send_circle_invite(
            recipient=recipient,
            inviter_name=admin.get("name") or "Pete Moulton",
            circle_name=target_circle.get("name", "An UpSprint.io Circle"),
            invite_link=invite_link,
        )
    except Exception as e:
        logger.error(f"Failed to send circle-invite email to {user.get('email')}: {e}")
        raise HTTPException(status_code=500, detail=f"Email send failed: {str(e)[:120]}")

    # Mark request as redirected
    await db.circle_join_requests.update_one(
        {"request_id": request_id},
        {"$set": {
            "status": "redirected_to_real_circle",
            "redirected_at": datetime.now(timezone.utc).isoformat(),
            "redirected_to_circle_id": target_circle_id,
            "redirected_to_circle_name": target_circle.get("name"),
        }}
    )

    return {
        "success": True,
        "user_email": user["email"],
        "target_circle_name": target_circle.get("name"),
        "invite_link": invite_link,
    }


class AccessToggleUpdate(BaseModel):
    enabled: bool


def _access_revision_filter(user: dict) -> dict:
    revision = int(user.get("access_control_revision") or 0)
    if revision:
        return {"access_control_revision": revision}
    return {"$or": [
        {"access_control_revision": 0},
        {"access_control_revision": {"$exists": False}},
    ]}


def _has_permanent_pro_access(user: dict) -> bool:
    """Recognize both current and legacy permanent-Pro markers."""
    return bool(
        user.get("is_permanent_pro")
        or (
            user.get("is_permanent_member")
            and user.get("subscription_tier") == "pro"
            and user.get("coaching_entitlement") != "complimentary"
        )
    )


@api_router.put("/admin/users/{user_id}/toggle-admin")
async def toggle_user_admin(user_id: str, data: AccessToggleUpdate, request: Request):
    """Set admin status for a user (admin only)."""
    admin = await verify_admin(request)
    
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if bool(user.get("is_admin")) == data.enabled:
        email_status = "not_sent"
        event_id = user.get("admin_access_activation_event_id")
        if data.enabled and event_id and user.get("admin_access_email_status") != "sent":
            email_status = await _send_access_activation_email(user, "admin", event_id)
        return {"user_id": user_id, "is_admin": data.enabled, "email_status": email_status}

    event_id = uuid.uuid4().hex if data.enabled else None
    result = await db.users.update_one(
        {"user_id": user_id, **_access_revision_filter(user)},
        {"$set": {
            "is_admin": data.enabled,
            "admin_access_updated_at": datetime.now(timezone.utc).isoformat(),
            "admin_access_updated_by": admin.get("email"),
            **({"admin_access_activation_event_id": event_id,
                "admin_access_email_status": "pending"} if data.enabled else {}),
        }, "$inc": {"access_control_revision": 1}}
    )
    if not result.modified_count:
        raise HTTPException(
            status_code=409,
            detail="This member's access changed at the same time. Refresh and try again.",
        )

    email_status = await _send_access_activation_email(user, "admin", event_id) if data.enabled else "not_sent"
    
    return {"user_id": user_id, "is_admin": data.enabled, "email_status": email_status}


@api_router.post("/admin/users/{user_id}/test-flag")
async def toggle_user_test_flag(user_id: str, request: Request):
    """Toggle the is_test_account flag on a user (admin only).

    Test/internal accounts are excluded from Activation Health and paid-user
    metrics so they never inflate real numbers.
    """
    await verify_admin(request)

    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    new_flag = not bool(user.get("is_test_account", False))
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"is_test_account": new_flag}}
    )

    return {"user_id": user_id, "is_test_account": new_flag}


async def _send_access_activation_email(user: dict, access_kind: str, event_id: str) -> str:
    """Send a benefit-led notice after an admin activates new account access."""
    from emails.service import get_email_service, EmailRecipient

    access_copy = {
        "admin": {
            "subject": "Your UpSprint.io admin access is ready",
            "heading": "You now have admin access",
            "body": (
                "You can now open the Admin area to support members, review account "
                "activity, and manage access across UpSprint.io."
            ),
        },
        "coaching_client": {
            "subject": "Your UpSprint.io Coaching Client access is ready",
            "heading": "Your Coaching Client access is active",
            "body": (
                "You can now use the private coaching experience, including your "
                "coaching workspace, progress reports, and the Commitments you choose "
                "to carry forward."
            ),
        },
        "permanent_pro": {
            "subject": "Your permanent UpSprint.io Pro access is ready",
            "heading": "You now have permanent Pro access",
            "body": (
                "You have ongoing access to UpSprint.io Pro at no cost. There is no "
                "trial deadline and no payment is required for this access."
            ),
        },
    }
    copy = access_copy[access_kind]
    try:
        result = await get_email_service().send_email_async(
            to=[EmailRecipient(email=user["email"], name=user.get("name", ""))],
            subject=copy["subject"],
            html_content=f"""
            <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#24313a;">
              <h2 style="color:#934149;">{copy["heading"]}</h2>
              <p style="font-size:16px;line-height:1.6;">{copy["body"]}</p>
              <p><a href="https://upsprint.io/app" style="display:inline-block;background:#C15E5F;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:700;">Open UpSprint.io</a></p>
            </div>
            """,
            text_content=f'{copy["heading"]}\n\n{copy["body"]}\n\nOpen UpSprint.io: https://upsprint.io/app',
            tags=["access-activated", access_kind],
            idempotency_key=f"access-activated-{access_kind}-{event_id}",
        )
        status = result.get("status", "error")
    except Exception as exc:
        logger.warning(
            "Access activation email failed kind=%s user_id=%s error=%s",
            access_kind, user.get("user_id"), type(exc).__name__,
        )
        status = "error"
    await db.users.update_one(
        {
            "user_id": user["user_id"],
            f"{access_kind}_access_activation_event_id": event_id,
        },
        {"$set": {
            f"{access_kind}_access_email_status": status,
            f"{access_kind}_access_email_updated_at": datetime.now(timezone.utc).isoformat(),
        }},
    )
    return status


@api_router.put("/admin/users/{user_id}/toggle-coaching-client")
async def toggle_coaching_client(user_id: str, data: AccessToggleUpdate, request: Request):
    """Activate or revoke Coaching Client access without changing paid billing."""
    admin = await verify_admin(request)
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    current_status = bool(
        user.get("coaching_client_active")
        or user.get("coaching_status") == "active"
        or user.get("coach_id")
    )
    event_id = user.get("coaching_client_access_activation_event_id")
    if current_status == data.enabled:
        email_status = "not_sent"
        if data.enabled and event_id and user.get("coaching_client_access_email_status") != "sent":
            email_status = await _send_access_activation_email(
                user, "coaching_client", event_id
            )
        return {
            "user_id": user_id,
            "is_coaching_client": current_status,
            "email_status": email_status,
        }

    now = datetime.now(timezone.utc).isoformat()
    update_fields = {
        "customer_designation": "coaching_client" if data.enabled else None,
        "coaching_status": "active" if data.enabled else "inactive",
        "coaching_client_active": data.enabled,
        "coaching_started_at": now if data.enabled else user.get("coaching_started_at"),
        "coaching_ended_at": None if data.enabled else now,
        "coaching_updated_at": now,
        "coaching_updated_by": admin.get("email"),
    }
    unset_fields = {}
    if data.enabled:
        event_id = uuid.uuid4().hex
        update_fields.update({
            "coaching_client_access_activation_event_id": event_id,
            "coaching_client_access_email_status": "pending",
        })
        paid_or_included = bool(
            user.get("stripe_subscription_id")
            or user.get("is_permanent_pro")
            or (
                user.get("subscription_status") in {"active", "trialing", "past_due"}
                and user.get("subscription_tier") not in {"free", "trial", None}
            )
        )
        if not paid_or_included:
            update_fields.update({
                "coaching_entitlement": "complimentary",
                "coaching_previous_subscription": {
                    "subscription_tier": user.get("subscription_tier", "free"),
                    "subscription_status": user.get("subscription_status", "inactive"),
                    "trial_expires_at": user.get("trial_expires_at"),
                    "trial_ends_at": user.get("trial_ends_at"),
                    "is_permanent_member": bool(user.get("is_permanent_member")),
                },
                "subscription_tier": "coaching",
                "subscription_status": "active",
                "is_permanent_member": True,
                "trial_expires_at": None,
                "trial_ends_at": None,
            })
    else:
        update_fields["previous_coach_id"] = user.get("coach_id")
        update_fields["coach_id"] = None
        if user.get("coaching_entitlement") == "complimentary":
            prior = user.get("coaching_previous_subscription") or {}
            if not user.get("stripe_subscription_id") and not user.get("is_permanent_pro"):
                update_fields.update({
                    "subscription_tier": prior.get("subscription_tier", "free"),
                    "subscription_status": prior.get("subscription_status", "inactive"),
                    "trial_expires_at": prior.get("trial_expires_at"),
                    "trial_ends_at": prior.get("trial_ends_at"),
                    "is_permanent_member": bool(prior.get("is_permanent_member")),
                })
            unset_fields.update({
                "coaching_entitlement": "",
                "coaching_previous_subscription": "",
            })

    update = {"$set": update_fields, "$inc": {"access_control_revision": 1}}
    if unset_fields:
        update["$unset"] = unset_fields
    result = await db.users.update_one(
        {"user_id": user_id, **_access_revision_filter(user)},
        update,
    )
    if not result.modified_count:
        raise HTTPException(
            status_code=409,
            detail="This member's access changed at the same time. Refresh and try again.",
        )
    email_status = (
        await _send_access_activation_email(user, "coaching_client", event_id)
        if data.enabled else "not_sent"
    )
    return {
        "user_id": user_id,
        "is_coaching_client": data.enabled,
        "email_status": email_status,
    }


@api_router.put("/admin/users/{user_id}/toggle-permanent-pro")
async def toggle_permanent_pro(user_id: str, data: AccessToggleUpdate, request: Request):
    """Grant or revoke complimentary permanent Pro without disrupting paid Pro."""
    admin = await verify_admin(request)
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    current_status = _has_permanent_pro_access(user)
    event_id = user.get("permanent_pro_access_activation_event_id")
    if current_status == data.enabled:
        email_status = "not_sent"
        if data.enabled and event_id and user.get("permanent_pro_access_email_status") != "sent":
            email_status = await _send_access_activation_email(
                user, "permanent_pro", event_id
            )
        return {
            "user_id": user_id,
            "is_permanent_pro": current_status,
            "subscription_tier": user.get("subscription_tier"),
            "email_status": email_status,
        }
    if data.enabled and (
        user.get("stripe_subscription_id") or user.get("stripe_customer_id")
    ):
        raise HTTPException(
            status_code=409,
            detail="This member has a Stripe billing record. Resolve paid billing before granting complimentary permanent Pro.",
        )

    now = datetime.now(timezone.utc).isoformat()
    update_data = {
        "is_permanent_pro": data.enabled,
        "permanent_updated_at": now,
        "permanent_updated_by": admin.get("email"),
    }
    if data.enabled:
        event_id = uuid.uuid4().hex
        update_data.update({
            "is_permanent_member": True,
            "permanent_pro_previous_subscription": {
                "subscription_tier": user.get("subscription_tier", "free"),
                "subscription_status": user.get("subscription_status", "inactive"),
                "trial_expires_at": user.get("trial_expires_at"),
                "trial_ends_at": user.get("trial_ends_at"),
                "is_permanent_member": bool(user.get("is_permanent_member")),
            },
            "permanent_pro_access_activation_event_id": event_id,
            "permanent_pro_access_email_status": "pending",
            "subscription_tier": "pro",
            "subscription_status": "active",
            "trial_expires_at": None,
            "trial_ends_at": None,
        })
    elif not user.get("stripe_subscription_id"):
        prior = user.get("permanent_pro_previous_subscription") or {}
        if not prior and user.get("coaching_entitlement") == "complimentary":
            prior = {
                "subscription_tier": "coaching",
                "subscription_status": "active",
                "is_permanent_member": True,
            }
        update_data.update({
            "subscription_tier": prior.get("subscription_tier", "free"),
            "subscription_status": prior.get("subscription_status", "inactive"),
            "trial_expires_at": prior.get("trial_expires_at"),
            "trial_ends_at": prior.get("trial_ends_at"),
            "is_permanent_member": bool(
                prior.get("is_permanent_member")
                or user.get("coaching_entitlement") == "complimentary"
            ),
        })
    else:
        update_data["is_permanent_member"] = bool(
            user.get("coaching_entitlement") == "complimentary"
        )

    update = {"$set": update_data, "$inc": {"access_control_revision": 1}}
    if not data.enabled:
        update["$unset"] = {"permanent_pro_previous_subscription": ""}
    result = await db.users.update_one(
        {"user_id": user_id, **_access_revision_filter(user)},
        update,
    )
    if not result.modified_count:
        raise HTTPException(
            status_code=409,
            detail="This member's access changed at the same time. Refresh and try again.",
        )
    await db.subscription_history.insert_one({
        "user_id": user_id,
        "old_tier": user.get("subscription_tier", "free"),
        "new_tier": update_data.get("subscription_tier", user.get("subscription_tier", "free")),
        "is_permanent": data.enabled,
        "changed_by": admin.get("email"),
        "notes": "Permanent Pro switch",
        "changed_at": now,
    })
    email_status = (
        await _send_access_activation_email(user, "permanent_pro", event_id)
        if data.enabled else "not_sent"
    )
    return {
        "user_id": user_id,
        "is_permanent_pro": data.enabled,
        "subscription_tier": update_data.get("subscription_tier", user.get("subscription_tier")),
        "email_status": email_status,
    }


class UserSubscriptionUpdate(BaseModel):
    """Update user subscription"""
    subscription_tier: str  # free, trial, pro, coaching
    is_permanent: bool = False
    notes: Optional[str] = None


class CoachingClientInviteCreate(BaseModel):
    first_name: str
    last_name: str = ""
    email: EmailStr
    coaching_start_date: Optional[str] = None
    complimentary_access_end_date: Optional[str] = None
    welcome_message: Optional[str] = None


def _coaching_invite_dto(invite: dict) -> dict:
    return {
        "invite_id": invite.get("invite_id"),
        "user_id": invite.get("user_id"),
        "name": invite.get("name"),
        "email": invite.get("email"),
        "status": invite.get("status"),
        "coaching_start_date": invite.get("coaching_start_date"),
        "complimentary_access_end_date": invite.get("complimentary_access_end_date"),
        "existing_paid_account": bool(invite.get("existing_paid_account")),
        "created_at": invite.get("created_at"),
        "sent_at": invite.get("sent_at"),
        "activated_at": invite.get("activated_at"),
        "revoked_at": invite.get("revoked_at"),
        "resend_count": invite.get("resend_count", 0),
        "delivery_status": invite.get("delivery_status"),
    }


async def _send_coaching_client_invite(invite: dict, request: Request) -> bool:
    from routes.magic_link import _base_url_from_request, _mint_request_jwt
    from emails.service import get_email_service, EmailRecipient

    now_dt = datetime.now(timezone.utc)
    expires_at = now_dt + timedelta(days=7)
    nonce = secrets.token_urlsafe(24)
    await db.magic_email_tokens.update_many(
        {"coaching_invite_id": invite["invite_id"], "status": "unused"},
        {"$set": {"status": "superseded", "superseded_at": now_dt}},
    )
    await db.magic_email_tokens.insert_one({
        "email": invite["email"],
        "nonce": nonce,
        "final_destination": "/app",
        "status": "unused",
        "created_at": now_dt,
        "expires_at": expires_at,
        "ip": request.client.host if request.client else None,
        "coaching_invite_id": invite["invite_id"],
    })
    token = _mint_request_jwt(invite["email"], nonce, ttl_minutes=7 * 24 * 60)
    activation_url = f"{_base_url_from_request(request)}/auth/magic/{token}"
    first_name = html.escape((invite.get("name") or "there").split()[0])
    optional_message = html.escape(invite.get("welcome_message") or "")
    message_html = f"<p>{optional_message}</p>" if optional_message else ""
    result = get_email_service().send_email(
        to=[EmailRecipient(email=invite["email"], name=invite.get("name", ""))],
        subject="Peter invited you to UpSprint",
        html_content=f"""
        <div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#263238">
          <img src="https://upsprint.io/upsprint-logo-red-dots.png" width="56" height="56" alt="UpSprint.io">
          <h1 style="font-size:24px">Your coaching membership is ready</h1>
          <p>Hi {first_name},</p>
          <p>Your UpSprint access is included while you’re actively coaching with Peter. It gives you one place to review the commitments you choose during coaching and keep your progress moving between sessions.</p>
          {message_html}
          <p><a href="{activation_url}" style="display:inline-block;background:#AE4F56;color:white;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700">Activate my UpSprint account</a></p>
          <p style="font-size:13px;color:#607D8B">This secure, one-time invitation expires in seven days. You remain in control of the commitments in your account.</p>
        </div>""",
        text_content=f"Hi {first_name},\n\nYour UpSprint access is included while you’re actively coaching with Peter. Activate your account:\n{activation_url}\n\nThis secure, one-time invitation expires in seven days.",
        tags=["auth", "coaching-client-invite"],
        from_email="peter@upsprint.io",
        from_name="Pete (UpSprint.io)",
        idempotency_key=f"coaching-invite-{invite['invite_id']}-{invite.get('resend_count', 0)}",
    )
    return result.get("status") == "sent"


@api_router.get("/admin/coaching-client-invites")
async def list_coaching_client_invites(request: Request):
    await verify_admin(request)
    rows = await db.coaching_client_invites.find({}, {"_id": 0}).sort("created_at", -1).to_list(100)
    return {"invites": [_coaching_invite_dto(row) for row in rows]}


@api_router.post("/admin/coaching-client-invites")
async def create_coaching_client_invite(data: CoachingClientInviteCreate, request: Request):
    admin = await verify_admin(request)
    email = data.email.lower().strip()
    name = " ".join(part for part in [data.first_name.strip(), data.last_name.strip()] if part).strip()
    if not name:
        raise HTTPException(status_code=400, detail="Name is required")
    existing_invite = await db.coaching_client_invites.find_one(
        {"email": email, "status": {"$in": ["invited", "activated"]}},
        {"_id": 0},
    )
    if existing_invite:
        raise HTTPException(status_code=409, detail="This person already has an active coaching invitation or membership")

    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    user = await db.users.find_one({"email": email}, {"_id": 0})
    existing_paid = bool(user and (
        user.get("stripe_subscription_id")
        or (user.get("subscription_status") == "active" and user.get("subscription_tier") in {"pro", "student", "team"})
    ))
    if not user:
        user_id = f"user_{uuid.uuid4().hex[:12]}"
        user = {
            "user_id": user_id,
            "email": email,
            "name": name,
            "picture": None,
            "auth_type": "invited",
            "auth_methods": [],
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "signup_access_type": "included",
            "is_permanent_member": True,
            "trial_expires_at": None,
            "created_at": now_iso,
            "invitations_remaining": 12,
        }
        await db.users.insert_one(dict(user))
    else:
        user_id = user["user_id"]

    coaching_fields = {
        "customer_designation": "coaching_client",
        "coaching_status": "active",
        "coaching_started_at": data.coaching_start_date or now_iso[:10],
        "coaching_access_end_date": data.complimentary_access_end_date,
        "coach_email": admin.get("email"),
        "coaching_updated_at": now_iso,
    }
    if not existing_paid:
        coaching_fields.update({
            "subscription_tier": "coaching",
            "subscription_status": "active",
            "is_permanent_member": True,
            "trial_expires_at": None,
            "trial_ends_at": None,
        })
    await db.users.update_one({"user_id": user_id}, {"$set": coaching_fields})

    invite = {
        "invite_id": f"cci_{uuid.uuid4().hex}",
        "user_id": user_id,
        "name": name,
        "email": email,
        "status": "invited",
        "coaching_start_date": coaching_fields["coaching_started_at"],
        "complimentary_access_end_date": data.complimentary_access_end_date,
        "welcome_message": data.welcome_message,
        "existing_paid_account": existing_paid,
        "created_at": now_dt,
        "created_by": admin.get("email"),
        "resend_count": 0,
    }
    await db.coaching_client_invites.insert_one(dict(invite))
    dispatched = await _send_coaching_client_invite(invite, request)
    sent_at = datetime.now(timezone.utc) if dispatched else None
    await db.coaching_client_invites.update_one(
        {"invite_id": invite["invite_id"]},
        {"$set": {"delivery_status": "sent" if dispatched else "error", "sent_at": sent_at}},
    )
    invite.update({"delivery_status": "sent" if dispatched else "error", "sent_at": sent_at})
    return {"invite": _coaching_invite_dto(invite)}


@api_router.post("/admin/coaching-client-invites/{invite_id}/resend")
async def resend_coaching_client_invite(invite_id: str, request: Request):
    await verify_admin(request)
    invite = await db.coaching_client_invites.find_one({"invite_id": invite_id}, {"_id": 0})
    if not invite:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if invite.get("status") == "activated":
        raise HTTPException(status_code=409, detail="This invitation has already been activated")
    resend_count = int(invite.get("resend_count", 0)) + 1
    invite.update({"status": "invited", "resend_count": resend_count})
    dispatched = await _send_coaching_client_invite(invite, request)
    await db.coaching_client_invites.update_one(
        {"invite_id": invite_id},
        {"$set": {
            "status": "invited",
            "resend_count": resend_count,
            "delivery_status": "sent" if dispatched else "error",
            "sent_at": datetime.now(timezone.utc) if dispatched else None,
        }},
    )
    return {"ok": True, "dispatched": dispatched}


@api_router.delete("/admin/coaching-client-invites/{invite_id}")
async def revoke_coaching_client_invite(invite_id: str, request: Request):
    admin = await verify_admin(request)
    invite = await db.coaching_client_invites.find_one({"invite_id": invite_id}, {"_id": 0})
    if not invite:
        raise HTTPException(status_code=404, detail="Invitation not found")
    if invite.get("status") == "activated":
        raise HTTPException(status_code=409, detail="End coaching access from the member record")
    now_dt = datetime.now(timezone.utc)
    await db.coaching_client_invites.update_one(
        {"invite_id": invite_id},
        {"$set": {"status": "revoked", "revoked_at": now_dt, "revoked_by": admin.get("email")}},
    )
    await db.magic_email_tokens.update_many(
        {"coaching_invite_id": invite_id, "status": "unused"},
        {"$set": {"status": "revoked", "revoked_at": now_dt}},
    )
    return {"ok": True}


@api_router.get("/admin/users/{user_id}")
async def get_user_detail(user_id: str, request: Request):
    """Get detailed user information (admin only)"""
    admin = await verify_admin(request)
    
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    from services.admin_customer_programs import (
        AdminCustomerProgramResolutionLimitExceeded,
        resolve_admin_customer_programs,
    )
    try:
        program = (await resolve_admin_customer_programs([user], db)).get(
            user_id,
            {
                "customer_program": "upsprint",
                "oneday_membership_status": None,
            },
        )
    except AdminCustomerProgramResolutionLimitExceeded as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    
    # Get user's commitments count
    commitment_count = await db.commitments.count_documents({"user_id": user_id})
    completed_commitments = await db.commitments.count_documents({"user_id": user_id, "completed": True})
    
    # Get user's sprints count
    sprint_count = await db.sprint_history.count_documents({"user_id": user_id})
    
    # Get user's circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active"},
        {"_id": 0, "circle_id": 1}
    ).to_list(20)
    circle_ids = [m["circle_id"] for m in memberships]
    circles = await db.circles.find(
        {"circle_id": {"$in": circle_ids}},
        {"_id": 0, "circle_id": 1, "name": 1}
    ).to_list(20) if circle_ids else []
    
    # Get subscription history if exists
    subscription_history = await db.subscription_history.find(
        {"user_id": user_id},
        {"_id": 0}
    ).sort("changed_at", -1).to_list(10)
    
    # Get user's recent activity
    recent_sprints = await db.sprint_history.find(
        {"user_id": user_id},
        {"_id": 0, "started_at": 1, "completed_at": 1, "duration": 1}
    ).sort("completed_at", -1).limit(5).to_list(5)
    
    return {
        "user": {
            "user_id": user.get("user_id"),
            "name": user.get("name"),
            "email": user.get("email"),
            "picture": user.get("picture"),
            "auth_type": user.get("auth_type", "email"),
            "subscription_tier": user.get("subscription_tier", "free"),
            "is_permanent_member": user.get("is_permanent_member", False),
            "is_admin": user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS,
            "customer_program": program["customer_program"],
            "oneday_membership_status": program["oneday_membership_status"],
            "timezone": user.get("timezone", "America/Chicago"),
            "created_at": user.get("created_at"),
            "last_activity": user.get("last_activity"),
            "stripe_customer_id": user.get("stripe_customer_id"),
            "trial_ends_at": user.get("trial_ends_at"),
        },
        "stats": {
            "total_commitments": commitment_count,
            "completed_commitments": completed_commitments,
            "completion_rate": round(completed_commitments / max(1, commitment_count) * 100, 1),
            "total_sprints": sprint_count,
            "circles_joined": len(circles),
        },
        "circles": circles,
        "subscription_history": subscription_history,
        "recent_sprints": recent_sprints
    }


@api_router.put("/admin/users/{user_id}/subscription")
async def update_user_subscription(user_id: str, data: UserSubscriptionUpdate, request: Request):
    """Update user's subscription tier (admin only)"""
    admin = await verify_admin(request)
    
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    valid_tiers = ["free", "trial", "pro", "coaching"]
    if data.subscription_tier not in valid_tiers:
        raise HTTPException(status_code=400, detail=f"Invalid tier. Must be one of: {valid_tiers}")
    
    old_tier = user.get("subscription_tier", "free")
    now = datetime.now(timezone.utc).isoformat()
    
    # Record subscription change in history
    history_entry = {
        "user_id": user_id,
        "old_tier": old_tier,
        "new_tier": data.subscription_tier,
        "is_permanent": data.is_permanent,
        "changed_by": admin.get("email"),
        "notes": data.notes,
        "changed_at": now
    }
    await db.subscription_history.insert_one(history_entry)
    
    # Update user
    update_data = {
        "subscription_tier": data.subscription_tier,
        "is_permanent_member": data.is_permanent,
        "is_permanent_pro": data.is_permanent and data.subscription_tier == "pro",
        "subscription_updated_at": now,
        "subscription_updated_by": admin.get("email")
    }
    
    # If upgrading to pro/coaching and making permanent, clear trial end
    if data.is_permanent and data.subscription_tier in ["pro", "coaching"]:
        update_data["subscription_status"] = "active"
        update_data["trial_expires_at"] = None
        update_data["trial_ends_at"] = None
    
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": update_data}
    )
    
    # Send notification email to user
    try:
        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()
        
        tier_names = {"free": "Free", "trial": "Trial", "pro": "Pro", "coaching": "Coaching"}
        new_tier_name = tier_names.get(data.subscription_tier, data.subscription_tier)
        
        if data.subscription_tier in ["pro", "coaching"]:
            subject = f"Welcome to UpSprint.io {new_tier_name}!"
            message = f"Your account has been upgraded to {new_tier_name}."
            if data.is_permanent:
                message += " This is a permanent membership - no payment required!"
        else:
            subject = "Your UpSprint.io Account Updated"
            message = f"Your account tier has been changed to {new_tier_name}."
        
        email_service.send_email(
            to=[EmailRecipient(email=user["email"], name=user.get("name", ""))],
            subject=subject,
            html_content=f"""
            <div style="font-family: sans-serif; max-width: 500px; margin: 0 auto;">
                <h2 style="color: #C5A059;">{subject}</h2>
                <p>{message}</p>
                <p><a href="https://upsprint.io/app" style="display: inline-block; background: #C15E5F; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: bold;">Go to UpSprint.io</a></p>
            </div>
            """,
            tags=["subscription-change", "admin"]
        )
    except Exception as e:
        logger.warning(f"Failed to send subscription update email: {e}")
    
    return {
        "success": True,
        "user_id": user_id,
        "old_tier": old_tier,
        "new_tier": data.subscription_tier,
        "is_permanent": data.is_permanent,
        "message": f"User subscription updated from {old_tier} to {data.subscription_tier}"
    }


@api_router.put("/admin/users/{user_id}/permanent")
async def toggle_permanent_membership(user_id: str, request: Request):
    """Toggle permanent membership status (admin only)"""
    admin = await verify_admin(request)
    
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    new_status = not user.get("is_permanent_member", False)
    
    update_data = {
        "is_permanent_member": new_status,
        "is_permanent_pro": (
            new_status and user.get("subscription_tier") == "pro"
        ),
        "permanent_updated_at": datetime.now(timezone.utc).isoformat(),
        "permanent_updated_by": admin.get("email"),
    }
    if new_status and user.get("subscription_tier") in {"pro", "coaching"}:
        update_data.update({
            "subscription_status": "active",
            "trial_expires_at": None,
            "trial_ends_at": None,
        })

    await db.users.update_one(
        {"user_id": user_id},
        {"$set": update_data}
    )
    
    return {
        "user_id": user_id,
        "is_permanent_member": new_status,
        "message": f"Permanent membership {'enabled' if new_status else 'disabled'}"
    }


@api_router.get("/admin/failed-logins")
async def get_failed_logins(request: Request, hours: int = 72, limit: int = 100):
    """Get failed login attempts (admin only)"""
    admin = await verify_admin(request)
    
    # Get failed logins from the last X hours
    since = datetime.now(timezone.utc) - timedelta(hours=hours)
    
    cursor = db.failed_logins.find(
        {"timestamp": {"$gte": since}},
        {"_id": 0}
    ).sort("timestamp", -1).limit(limit)
    
    failed_logins = await cursor.to_list(length=limit)
    
    # Convert datetime to ISO string for JSON serialization
    for login in failed_logins:
        if isinstance(login.get("timestamp"), datetime):
            login["timestamp"] = login["timestamp"].isoformat()
    
    # Get summary stats
    total_count = await db.failed_logins.count_documents({"timestamp": {"$gte": since}})
    
    # Group by email to find most targeted accounts
    pipeline = [
        {"$match": {"timestamp": {"$gte": since}}},
        {"$group": {"_id": "$email", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10}
    ]
    targeted_emails = await db.failed_logins.aggregate(pipeline).to_list(length=10)
    
    # Group by IP to find suspicious IPs
    ip_pipeline = [
        {"$match": {"timestamp": {"$gte": since}}},
        {"$group": {"_id": "$ip_address", "count": {"$sum": 1}}},
        {"$sort": {"count": -1}},
        {"$limit": 10}
    ]
    suspicious_ips = await db.failed_logins.aggregate(ip_pipeline).to_list(length=10)
    
    return {
        "failed_logins": failed_logins,
        "total_count": total_count,
        "hours": hours,
        "targeted_emails": targeted_emails,
        "suspicious_ips": suspicious_ips
    }

@api_router.get("/admin/check")
async def check_admin_status(request: Request):
    """Check if current user is admin"""
    try:
        admin = await verify_admin(request)
        return {"is_admin": True, "email": admin.get("email")}
    except HTTPException:
        return {"is_admin": False}

# ===== END ADMIN ENDPOINTS =====

# ======
# ALPHA FEEDBACK
# ======

class FeedbackSubmission(BaseModel):
    """Global feedback affordance + legacy alpha feedback"""
    # New global-feedback fields
    category: Optional[str] = None  # Bug | Idea | Confusing | Praise | Other
    message: Optional[str] = None
    page_url: Optional[str] = None
    screenshot: Optional[str] = None  # base64 data URL or raw base64 JPEG
    # Legacy alpha-feedback fields (kept for backward compatibility)
    rating: Optional[int] = None  # 1-5
    working_well: Optional[str] = ""
    frustrating: Optional[str] = ""
    feature_request: Optional[str] = ""
    user_id: Optional[str] = None
    user_email: Optional[str] = None
    sprints_completed: Optional[int] = 0
    submitted_at: Optional[str] = None

# Screenshot cap: ~500KB after base64 decode
FEEDBACK_SCREENSHOT_MAX_BYTES = 500 * 1024
# The encoded cap is derived from the decoded cap (base64 inflates 4/3) plus
# data-URL prefix headroom, and is enforced BEFORE any decode so an attacker
# can't ship a multi-MB string that "decodes" small.
FEEDBACK_SCREENSHOT_MAX_ENCODED = (FEEDBACK_SCREENSHOT_MAX_BYTES * 4) // 3 + 4096
FEEDBACK_TEXT_MAX_CHARS = 10_000
FEEDBACK_ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}
# Keep feedback context and triage history, but do not retain the bulky image
# payload indefinitely. This applies to new feedback and safely backfills
# legacy records the next time feedback is submitted or reviewed.
FEEDBACK_SCREENSHOT_RETENTION_DAYS = 90
# Anonymous abuse control: fixed-window per-IP cap (auth'd users get their own cap).
FEEDBACK_RATE_LIMIT_PER_HOUR = 10


async def _prune_expired_feedback_screenshots() -> int:
    """Remove expired screenshot data while preserving the feedback record."""
    now = datetime.now(timezone.utc)
    cutoff_iso = (now - timedelta(days=FEEDBACK_SCREENSHOT_RETENTION_DAYS)).isoformat()
    now_iso = now.isoformat()
    try:
        result = await db.alpha_feedback.update_many(
            {
                "screenshot": {"$type": "string", "$ne": ""},
                "$or": [
                    {"screenshot_expires_at": {"$lte": now}},
                    {
                        "screenshot_expires_at": {"$exists": False},
                        "created_at": {"$lte": cutoff_iso},
                    },
                ],
            },
            {
                "$unset": {"screenshot": "", "screenshot_expires_at": ""},
                "$set": {"screenshot_purged_at": now_iso},
            },
        )
        return result.modified_count
    except Exception as exc:
        # Feedback submission and review must remain available if a best-effort
        # retention sweep is temporarily unavailable.
        logger.warning("Feedback screenshot retention sweep failed: %s", type(exc).__name__)
        return 0


@api_router.post("/feedback")
async def submit_feedback(feedback: FeedbackSubmission, request: Request):
    """Submit feedback (global affordance). Auth optional - anonymous allowed."""
    # Optional auth - allow anonymous feedback too
    user_id = feedback.user_id
    user_email = feedback.user_email
    authed = False
    try:
        user = await get_user_from_request(request)
        user_id = user.get("user_id") or user_id
        user_email = user.get("email") or user_email
        authed = True
    except:
        pass

    # --- Abuse control: fixed-window rate limit before persisting anything. ---
    # Key on the verified identity when authed, else the client IP (behind the
    # Replit proxy the client address is in X-Forwarded-For's first hop).
    if authed and user_id:
        rl_key = f"feedback:user:{user_id}"
    else:
        fwd = request.headers.get("x-forwarded-for", "")
        client_ip = (fwd.split(",")[0].strip() if fwd else None) or (
            request.client.host if request.client else "unknown"
        )
        rl_key = f"feedback:ip:{client_ip}"
    window_start = datetime.now(timezone.utc).replace(minute=0, second=0, microsecond=0).isoformat()
    try:
        rl_doc = await db.rate_limits.find_one_and_update(
            {"key": rl_key, "window": window_start},
            {"$inc": {"count": 1}},
            upsert=True,
            return_document=True,
        )
        if rl_doc and rl_doc.get("count", 1) > FEEDBACK_RATE_LIMIT_PER_HOUR:
            raise HTTPException(status_code=429, detail="Too many feedback submissions. Please try again later.")
    except HTTPException:
        raise
    except Exception as _rl_err:
        # Fail-open on infrastructure errors only (consistent with other limiters).
        logger.warning(f"Feedback rate-limit check failed (allowing): {_rl_err}")

    await _prune_expired_feedback_screenshots()

    # --- Reject oversized text fields outright. ---
    for _field in ("message", "working_well", "frustrating", "feature_request", "page_url"):
        _val = getattr(feedback, _field, None)
        if _val and len(_val) > FEEDBACK_TEXT_MAX_CHARS:
            raise HTTPException(status_code=413, detail=f"{_field} is too long")

    # --- Validate screenshot strictly; reject (never silently store) bad input. ---
    screenshot = feedback.screenshot
    if screenshot:
        import base64 as _b64
        # 1) Encoded-size limit BEFORE decoding.
        if len(screenshot) > FEEDBACK_SCREENSHOT_MAX_ENCODED:
            raise HTTPException(status_code=413, detail="Screenshot too large")
        # 2) Allowed image data-URL MIME (raw base64 defaults to jpeg for legacy clients).
        raw = screenshot
        if screenshot.startswith("data:"):
            header, _, raw = screenshot.partition(",")
            mime = header[5:].split(";", 1)[0].strip().lower()
            if mime not in FEEDBACK_ALLOWED_IMAGE_MIMES:
                raise HTTPException(status_code=400, detail="Screenshot must be a JPEG, PNG, or WebP image")
        # 3) Strict base64 validation — invalid characters are an error, not ignored.
        try:
            decoded = _b64.b64decode(raw, validate=True)
        except Exception:
            raise HTTPException(status_code=400, detail="Screenshot is not valid base64")
        if len(decoded) > FEEDBACK_SCREENSHOT_MAX_BYTES:
            raise HTTPException(status_code=413, detail="Screenshot too large")
        # 4) Magic-byte sniff: must actually look like an allowed image.
        if not (
            decoded[:3] == b"\xff\xd8\xff"  # JPEG
            or decoded[:8] == b"\x89PNG\r\n\x1a\n"  # PNG
            or (decoded[:4] == b"RIFF" and decoded[8:12] == b"WEBP")  # WebP
        ):
            raise HTTPException(status_code=400, detail="Screenshot is not a recognized image")

    now_iso = datetime.now(timezone.utc).isoformat()
    feedback_doc = {
        "feedback_id": f"fb_{uuid.uuid4().hex[:12]}",
        # New global-feedback fields
        "category": feedback.category,
        "message": feedback.message,
        "page_url": feedback.page_url,
        "screenshot": screenshot,
        "status": "unread",  # unread | in_progress | resolved
        "read": False,
        # Legacy alpha-feedback fields
        "rating": feedback.rating,
        "working_well": feedback.working_well,
        "frustrating": feedback.frustrating,
        "feature_request": feedback.feature_request,
        "user_id": user_id,
        "user_email": user_email,
        "sprints_completed": feedback.sprints_completed,
        "submitted_at": feedback.submitted_at or now_iso,
        "created_at": now_iso,
    }
    if screenshot:
        feedback_doc["screenshot_expires_at"] = (
            datetime.now(timezone.utc)
            + timedelta(days=FEEDBACK_SCREENSHOT_RETENTION_DAYS)
        )
    
    # Store in MongoDB
    await db.alpha_feedback.insert_one(feedback_doc)
    
    logger.info(f"Feedback received: category={feedback.category}, rating={feedback.rating}, email={user_email}")
    
    # Send email notification to Peter
    try:
        from emails import get_email_service, EmailRecipient
        
        email_service = get_email_service()
        
        # Rating emoji mapping (legacy alpha feedback only)
        rating_emojis = {1: "😫", 2: "😕", 3: "😐", 4: "🙂", 5: "😍"}
        rating_emoji = rating_emojis.get(feedback.rating, "") if feedback.rating else ""

        import html as _html

        if feedback.message:
            # New global-feedback shape
            body_html = f"""
                <p style="margin: 0 0 15px 0;"><strong>Category:</strong> {_html.escape(feedback.category or 'Other')}</p>
                <p style="margin: 0 0 15px 0;"><strong>Page:</strong> {_html.escape(feedback.page_url or '—')}</p>
                <hr style="border: none; border-top: 1px solid #e0e0e0; margin: 20px 0;">
                <div style="margin-bottom: 20px;">
                    <h3 style="color: #C8862C; margin: 0 0 10px 0;">Message</h3>
                    <p style="margin: 0; background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #C8862C; white-space: pre-wrap;">
                        {_html.escape(feedback.message)}
                    </p>
                </div>
            """
            subject = f"UpSprint.io Feedback [{feedback.category or 'Other'}] from {user_email or 'Anonymous'}"
        else:
            # Legacy alpha feedback shape
            body_html = f"""
                <p style="margin: 0 0 15px 0;"><strong>Rating:</strong> {feedback.rating}/5 {rating_emoji}</p>
                <p style="margin: 0 0 15px 0;"><strong>Sprints Completed:</strong> {feedback.sprints_completed or 0}</p>
                <hr style="border: none; border-top: 1px solid #e0e0e0; margin: 20px 0;">
                <div style="margin-bottom: 20px;">
                    <h3 style="color: #22c55e; margin: 0 0 10px 0;">✅ What's Working Well</h3>
                    <p style="margin: 0; background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #22c55e;">
                        {feedback.working_well or '<em>No response</em>'}
                    </p>
                </div>
                <div style="margin-bottom: 20px;">
                    <h3 style="color: #DC143C; margin: 0 0 10px 0;">😤 What's Frustrating</h3>
                    <p style="margin: 0; background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #DC143C;">
                        {feedback.frustrating or '<em>No response</em>'}
                    </p>
                </div>
                <div style="margin-bottom: 20px;">
                    <h3 style="color: #C8862C; margin: 0 0 10px 0;">💡 Feature Request</h3>
                    <p style="margin: 0; background: white; padding: 15px; border-radius: 8px; border-left: 4px solid #C8862C;">
                        {feedback.feature_request or '<em>No response</em>'}
                    </p>
                </div>
            """
            subject = f"UpSprint.io Feedback {rating_emoji} - {feedback.rating}/5 from {user_email or 'Anonymous'}"

        # Build email content
        html_content = f"""
        <html>
        <body style="font-family: Arial, sans-serif; padding: 20px; max-width: 600px; margin: 0 auto;">
            <div style="background: linear-gradient(135deg, #C8862C 0%, #B57522 100%); padding: 20px; border-radius: 10px 10px 0 0;">
                <h1 style="color: white; margin: 0; font-size: 24px;">New Feedback {rating_emoji}</h1>
            </div>
            <div style="background: #f9f9f9; padding: 20px; border: 1px solid #e0e0e0; border-top: none; border-radius: 0 0 10px 10px;">
                <p style="margin: 0 0 15px 0;"><strong>From:</strong> {user_email or 'Anonymous'}</p>
                {body_html}
                <hr style="border: none; border-top: 1px solid #e0e0e0; margin: 20px 0;">
                <p style="color: #888; font-size: 12px; margin: 0;">
                    Feedback ID: {feedback_doc['feedback_id']}<br>
                    Submitted: {feedback_doc['submitted_at']}
                </p>
            </div>
        </body>
        </html>
        """
        
        recipient = EmailRecipient(
            email="peter@1691inc.com",
            name="Peter"
        )
        
        email_service.send_email(
            to=[recipient],
            subject=subject,
            html_content=html_content,
            tags=["feedback"]
        )
        
        logger.info(f"Feedback notification email sent to peter@1691inc.com")
        
    except Exception as e:
        logger.error(f"Failed to send feedback notification email: {e}")
        # Don't fail the request if email fails
    
    return {"status": "received", "feedback_id": feedback_doc["feedback_id"]}

@api_router.get("/admin/feedback")
async def get_all_feedback(request: Request):
    """Get feedback metadata for the admin list (admin only).

    Screenshot payloads are intentionally excluded from this response. They
    can be several hundred KB each and are fetched only when an admin expands
    an entry via the dedicated screenshot endpoint below.
    """
    await verify_admin(request)
    await _prune_expired_feedback_screenshots()

    feedbacks = await db.alpha_feedback.find(
        {},
        {"_id": 0, "screenshot": 0},
    ).sort("created_at", -1).to_list(500)

    # Keep the list useful without transferring the image itself. This
    # metadata query returns only identifiers, so it remains small even when
    # every feedback row has an attached screenshot.
    feedback_ids = [
        feedback.get("feedback_id")
        for feedback in feedbacks
        if feedback.get("feedback_id")
    ]
    screenshot_rows = await db.alpha_feedback.find(
        {
            "feedback_id": {"$in": feedback_ids},
            "screenshot": {"$type": "string", "$ne": ""},
        },
        {"_id": 0, "feedback_id": 1},
    ).to_list(500)
    screenshot_ids = {
        row.get("feedback_id") for row in screenshot_rows if row.get("feedback_id")
    }
    for f in feedbacks:
        f["has_screenshot"] = f.get("feedback_id") in screenshot_ids

    # Triage status: docs written before the triage feature have no status —
    # they count as unread so nothing silently slips past the admin.
    for f in feedbacks:
        f["status"] = f.get("status") or "unread"
    
    # Calculate stats
    ratings = [f["rating"] for f in feedbacks if f.get("rating")]
    avg_rating = sum(ratings) / len(ratings) if ratings else 0
    
    return {
        "feedbacks": feedbacks,
        "total_count": len(feedbacks),
        "average_rating": round(avg_rating, 1),
        "rating_distribution": {
            "1": len([r for r in ratings if r == 1]),
            "2": len([r for r in ratings if r == 2]),
            "3": len([r for r in ratings if r == 3]),
            "4": len([r for r in ratings if r == 4]),
            "5": len([r for r in ratings if r == 5]),
        },
        "unread_count": len([f for f in feedbacks if f["status"] == "unread"]),
    }


@api_router.get("/admin/feedback/{feedback_id}/screenshot")
async def get_feedback_screenshot(request: Request, feedback_id: str):
    """Fetch one feedback screenshot for an authenticated admin.

    This endpoint is deliberately separate from the list endpoint so image
    bytes are transferred only for the feedback item the admin is viewing.
    """
    await verify_admin(request)
    await _prune_expired_feedback_screenshots()

    feedback_doc = await db.alpha_feedback.find_one(
        {
            "feedback_id": feedback_id,
            "screenshot": {"$type": "string", "$ne": ""},
        },
        {"_id": 0, "screenshot": 1, "screenshot_expires_at": 1},
    )
    if not feedback_doc:
        raise HTTPException(status_code=404, detail="Feedback screenshot not found")

    return {
        "feedback_id": feedback_id,
        "screenshot": feedback_doc["screenshot"],
        "screenshot_expires_at": feedback_doc.get("screenshot_expires_at"),
    }


_FEEDBACK_STATUSES = {"unread", "in_progress", "resolved"}


@api_router.patch("/admin/feedback/{feedback_id}/status")
async def set_feedback_status(request: Request, feedback_id: str):
    """Triage an alpha feedback entry: unread → in_progress → resolved (admin only)."""
    await verify_admin(request)
    try:
        payload = await request.json()
    except Exception:
        payload = None
    status = (payload or {}).get("status")
    if status not in _FEEDBACK_STATUSES:
        raise HTTPException(status_code=422, detail=f"status must be one of {sorted(_FEEDBACK_STATUSES)}")
    result = await db.alpha_feedback.update_one(
        {"feedback_id": feedback_id},
        {"$set": {"status": status, "status_updated_at": datetime.now(timezone.utc).isoformat()}},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Feedback not found")
    return {"feedback_id": feedback_id, "status": status}

@api_router.get("/admin/login-attempts")
async def get_login_attempts(request: Request):
    """Get all login attempts (admin only)"""
    await verify_admin(request)
    
    # Get login attempts from both collections
    login_attempts = await db.login_attempts.find({}, {"_id": 0}).sort("timestamp", -1).to_list(500)
    failed_logins = await db.failed_logins.find({}, {"_id": 0}).sort("timestamp", -1).to_list(500)
    
    # Combine and sort
    all_attempts = login_attempts + failed_logins
    all_attempts.sort(key=lambda x: x.get("timestamp", ""), reverse=True)
    
    # Calculate stats
    successful = len([a for a in all_attempts if a.get("status") == "success"])
    failed = len([a for a in all_attempts if a.get("status") == "failed"])
    google_logins = len([a for a in all_attempts if a.get("auth_type") == "google"])
    new_users = len([a for a in all_attempts if a.get("is_new_user") == True])
    
    return {
        "login_attempts": all_attempts[:100],  # Limit to last 100
        "total_count": len(all_attempts),
        "stats": {
            "successful": successful,
            "failed": failed,
            "google_oauth": google_logins,
            "new_registrations": new_users
        }
    }

# ======
# LEADS - Capture leads from exit intent popup and other sources
# ======

class LeadCapture(BaseModel):
    """Lead capture for PDF downloads"""
    name: str
    email: str
    source: Optional[str] = "unknown"
    pdf_name: Optional[str] = None

@api_router.post("/leads/pdf-download")
async def capture_lead(lead: LeadCapture, request: Request):
    """Capture lead from PDF download popup"""
    if lead.source == "book-download":
        from services.book_download import capture_book_download
        return await capture_book_download(db, request, lead.name, lead.email)
    
    # Check if email already exists
    existing_lead = await db.leads.find_one({"email": lead.email.lower()})
    
    lead_doc = {
        "lead_id": f"lead_{uuid.uuid4().hex[:12]}",
        "name": lead.name.strip(),
        "email": lead.email.lower().strip(),
        "source": lead.source,
        "pdf_name": lead.pdf_name,
        "ip_address": request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown"),
        "user_agent": request.headers.get("user-agent", "unknown"),
        "is_repeat": existing_lead is not None,
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.leads.insert_one(lead_doc)
    
    logger.info(f"Lead captured: {lead.email} from {lead.source}")
    
    # Send PDF to their email as well
    try:
        from emails import get_email_service, EmailRecipient
        
        email_service = get_email_service()
        
        pdf_email_html = f"""
        <html>
        <body style="font-family: 'Georgia', serif; padding: 0; margin: 0; background-color: #faf9f7;">
            <div style="max-width: 600px; margin: 0 auto; padding: 40px 20px;">
                <div style="text-align: center; margin-bottom: 30px;">
                    <h1 style="color: #DC143C; font-size: 28px; margin: 0;">Your Free PDF is Here!</h1>
                </div>
                
                <div style="background: white; border-radius: 16px; padding: 30px; box-shadow: 0 2px 10px rgba(0,0,0,0.05);">
                    <p style="color: #0F0F0F; font-size: 16px; line-height: 1.6;">
                        Hi {lead.name.split()[0]},
                    </p>
                    
                    <p style="color: #0F0F0F; font-size: 16px; line-height: 1.6;">
                        Thank you for your interest in the <span style="color: #DC143C; font-weight: bold;">Ultradian Method©</span>. Here's your free copy:
                    </p>
                    
                    <div style="text-align: center; margin: 30px 0;">
                        <a href="https://customer-assets.n.com/job_795a23ec-63f2-463e-bd2b-f483bc1719a2/artifacts/5b40yc2g_The_Ultradian_Method_Complete%200226%20%282%29.pdf" 
                           style="display: inline-block; background: #C5A059; color: white; padding: 14px 30px; border-radius: 50px; text-decoration: none; font-weight: bold;">
                            Download PDF
                        </a>
                    </div>
                    
                    <p style="color: #6B7280; font-size: 14px; line-height: 1.6;">
                        This guide contains the complete methodology that powers <span style="color: #C15E5F;">UpSprint.io</span>. Inside you'll learn how to work with your body's natural 90-minute cognitive cycles for peak performance.
                    </p>
                    
                    <div style="background: #f5f3ef; border-radius: 8px; padding: 15px; margin: 25px 0;">
                        <p style="color: #6B7280; font-size: 14px; margin: 0;">
                            <strong style="color: #C15E5F;">Ready to put it into practice?</strong> Try UpSprint.io free for 10 days.
                        </p>
                    </div>
                    
                    <div style="text-align: center;">
                        <a href="https://upsprint.io"
                           style="color: #DC143C; font-weight: bold; text-decoration: none;">
                            Start Your Free Trial →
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
        
        recipient = EmailRecipient(
            email=lead.email.lower().strip(),
            name=lead.name.strip()
        )
        
        email_service.send_email(
            to=[recipient],
            subject="Your Free Copy: The Ultradian Method©",
            html_content=pdf_email_html,
            tags=["lead-magnet", "pdf-download"]
        )
        
        logger.info(f"PDF email sent to lead: {lead.email}")
        
    except Exception as e:
        logger.error(f"Failed to send PDF email to lead: {e}")
    
    # Also notify Peter of new lead
    try:
        from emails import get_email_service, EmailRecipient
        
        email_service = get_email_service()
        
        notification_html = f"""
        <html>
        <body style="font-family: Arial, sans-serif; padding: 20px;">
            <h2 style="color: #DC143C;">New Lead Captured!</h2>
            <p><strong>Name:</strong> {lead.name}</p>
            <p><strong>Email:</strong> {lead.email}</p>
            <p><strong>Source:</strong> {lead.source}</p>
            <p><strong>PDF:</strong> {lead.pdf_name}</p>
            <p><strong>Time:</strong> {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')}</p>
            <p><strong>Repeat Lead:</strong> {'Yes' if existing_lead else 'No'}</p>
        </body>
        </html>
        """
        
        admin_recipient = EmailRecipient(
            email="peter@1691inc.com",
            name="Peter"
        )
        
        email_service.send_email(
            to=[admin_recipient],
            subject=f"New Lead: {lead.name} ({lead.email})",
            html_content=notification_html,
            tags=["lead-notification"]
        )
        
    except Exception as e:
        logger.error(f"Failed to send lead notification: {e}")
    
    return {"status": "success", "lead_id": lead_doc["lead_id"]}

@api_router.get("/admin/leads")
async def get_leads(request: Request):
    """Get all leads (admin only)"""
    await verify_admin(request)
    
    leads = await db.leads.find({}, {"_id": 0}).sort("created_at", -1).to_list(500)
    
    return {
        "leads": leads,
        "total_count": len(leads)
    }

# ======
# ANALYTICS - Track user events for alpha insights
# ======

class AnalyticsEvent(BaseModel):
    """Analytics event tracking"""
    event: str
    properties: Optional[dict] = {}
    session_id: Optional[str] = None

@api_router.post("/analytics/track")
async def track_analytics_event(event_data: AnalyticsEvent, request: Request):
    """Track analytics events from frontend"""
    # Get user ID if authenticated
    user_id = None
    try:
        user = await get_user_from_request(request)
        user_id = user.get("user_id")
    except:
        pass
    
    # Store event in MongoDB
    event_doc = {
        "event": event_data.event,
        "properties": event_data.properties or {},
        "session_id": event_data.session_id,
        "user_id": user_id,
        "ip_address": request.headers.get("x-forwarded-for", request.client.host if request.client else "unknown"),
        "created_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.analytics_events.insert_one(event_doc)
    
    return {"status": "tracked"}

@api_router.get("/admin/analytics")
async def get_analytics_summary(request: Request):
    """Get analytics summary (admin only)"""
    await verify_admin(request)
    
    # Get events from last 7 days
    seven_days_ago = (datetime.now(timezone.utc) - timedelta(days=7)).isoformat()
    
    pipeline = [
        {"$match": {"created_at": {"$gte": seven_days_ago}}},
        {"$group": {
            "_id": "$event",
            "count": {"$sum": 1}
        }},
        {"$sort": {"count": -1}}
    ]
    
    event_counts = await db.analytics_events.aggregate(pipeline).to_list(100)
    
    # Get unique users
    unique_users = await db.analytics_events.distinct("user_id", {"created_at": {"$gte": seven_days_ago}, "user_id": {"$ne": None}})
    unique_sessions = await db.analytics_events.distinct("session_id", {"created_at": {"$gte": seven_days_ago}})
    
    # Get recent events
    recent_events = await db.analytics_events.find(
        {},
        {"_id": 0}
    ).sort("created_at", -1).limit(50).to_list(50)
    
    return {
        "period": "last_7_days",
        "event_counts": {e["_id"]: e["count"] for e in event_counts},
        "unique_users": len(unique_users),
        "unique_sessions": len(unique_sessions),
        "recent_events": recent_events
    }


@api_router.get("/admin/analytics/feature-usage")
async def get_feature_usage_analytics(request: Request, days: int = 30):
    """Get detailed feature usage analytics (admin only)"""
    await verify_admin(request)
    
    start_date = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    
    # Define feature categories
    feature_events = {
        "Sprint Timer": ["sprint_started", "sprint_completed", "sprint_paused", "sprint_abandoned"],
        "Task Management": ["task_created", "task_completed", "task_deleted"],
        "Google Tasks Sync": ["google_tasks_connected", "google_tasks_synced", "google_tasks_disconnected"],
        "Voice Input": ["voice_input_used"],
        "Circles": ["circle_joined", "circle_created"],
        "AI Features": ["ai_classification_used", "ai_planner_used"],
        "Bulk Import": ["bulk_import_started", "bulk_import_completed"],
        "Subscription": ["pricing_viewed", "trial_started", "subscription_started"],
    }
    
    # Aggregate by feature category
    feature_usage = {}
    for feature_name, events in feature_events.items():
        pipeline = [
            {"$match": {
                "event": {"$in": events},
                "created_at": {"$gte": start_date}
            }},
            {"$group": {
                "_id": "$event",
                "count": {"$sum": 1},
                "unique_users": {"$addToSet": "$user_id"}
            }}
        ]
        results = await db.analytics_events.aggregate(pipeline).to_list(100)
        
        total_count = sum(r["count"] for r in results)
        unique_users = set()
        for r in results:
            unique_users.update([u for u in r["unique_users"] if u])
        
        feature_usage[feature_name] = {
            "total_events": total_count,
            "unique_users": len(unique_users),
            "breakdown": {r["_id"]: r["count"] for r in results}
        }
    
    # Get daily usage trend
    daily_pipeline = [
        {"$match": {"created_at": {"$gte": start_date}}},
        {"$addFields": {
            "date": {"$substr": ["$created_at", 0, 10]}
        }},
        {"$group": {
            "_id": "$date",
            "events": {"$sum": 1},
            "unique_users": {"$addToSet": "$user_id"}
        }},
        {"$sort": {"_id": 1}}
    ]
    daily_trend = await db.analytics_events.aggregate(daily_pipeline).to_list(days)
    daily_trend = [{"date": d["_id"], "events": d["events"], "unique_users": len([u for u in d["unique_users"] if u])} for d in daily_trend]
    
    return {
        "period_days": days,
        "feature_usage": feature_usage,
        "daily_trend": daily_trend
    }

@api_router.get("/admin/analytics/retention")
async def get_retention_analytics(request: Request):
    """Get user retention/cohort analytics (admin only)"""
    await verify_admin(request)
    
    # Get all users with signup dates
    users = await db.users.find({}, {"_id": 0, "user_id": 1, "created_at": 1, "email": 1}).to_list(10000)
    
    # Build retention data
    retention_data = {
        "day_1": {"retained": 0, "total": 0},
        "day_7": {"retained": 0, "total": 0},
        "day_14": {"retained": 0, "total": 0},
        "day_30": {"retained": 0, "total": 0},
    }
    
    now = datetime.now(timezone.utc)
    
    for user in users:
        user_id = user.get("user_id")
        created_at_str = user.get("created_at")
        
        if not created_at_str or not user_id:
            continue
        
        # Parse signup date
        try:
            if isinstance(created_at_str, str):
                signup_date = datetime.fromisoformat(created_at_str.replace('Z', '+00:00'))
            else:
                signup_date = created_at_str
            if signup_date.tzinfo is None:
                signup_date = signup_date.replace(tzinfo=timezone.utc)
        except:
            continue
        
        days_since_signup = (now - signup_date).days
        
        # Check activity on specific days
        for day_label, day_num in [("day_1", 1), ("day_7", 7), ("day_14", 14), ("day_30", 30)]:
            if days_since_signup >= day_num:
                retention_data[day_label]["total"] += 1
                
                # Check if user had activity on or after that day
                target_date = (signup_date + timedelta(days=day_num)).isoformat()
                activity = await db.analytics_events.find_one({
                    "user_id": user_id,
                    "created_at": {"$gte": target_date}
                })
                
                if activity:
                    retention_data[day_label]["retained"] += 1
    
    # Calculate percentages
    for key in retention_data:
        total = retention_data[key]["total"]
        retained = retention_data[key]["retained"]
        retention_data[key]["percentage"] = round((retained / total * 100) if total > 0 else 0, 1)
    
    # Get weekly cohorts (last 8 weeks)
    cohorts = []
    for weeks_ago in range(8):
        week_start = now - timedelta(weeks=weeks_ago + 1)
        week_end = now - timedelta(weeks=weeks_ago)
        
        # Count users who signed up in this week
        cohort_users = [u for u in users if u.get("created_at")]
        cohort_count = 0
        active_count = 0
        
        for u in cohort_users:
            try:
                created = u["created_at"]
                if isinstance(created, str):
                    created = datetime.fromisoformat(created.replace('Z', '+00:00'))
                if created.tzinfo is None:
                    created = created.replace(tzinfo=timezone.utc)
                
                if week_start <= created < week_end:
                    cohort_count += 1
                    # Check if active in the last 7 days
                    seven_days_ago = (now - timedelta(days=7)).isoformat()
                    activity = await db.analytics_events.find_one({
                        "user_id": u["user_id"],
                        "created_at": {"$gte": seven_days_ago}
                    })
                    if activity:
                        active_count += 1
            except:
                continue
        
        cohorts.append({
            "week": f"{weeks_ago + 1} weeks ago",
            "week_start": week_start.strftime("%Y-%m-%d"),
            "signups": cohort_count,
            "still_active": active_count,
            "retention_rate": round((active_count / cohort_count * 100) if cohort_count > 0 else 0, 1)
        })
    
    # Get most active users
    active_users_pipeline = [
        {"$match": {"user_id": {"$ne": None}}},
        {"$group": {
            "_id": "$user_id",
            "event_count": {"$sum": 1},
            "last_activity": {"$max": "$created_at"}
        }},
        {"$sort": {"event_count": -1}},
        {"$limit": 10}
    ]
    most_active = await db.analytics_events.aggregate(active_users_pipeline).to_list(10)
    
    # Get user emails for most active
    for user_activity in most_active:
        user_doc = await db.users.find_one({"user_id": user_activity["_id"]}, {"_id": 0, "email": 1, "name": 1})
        if user_doc:
            user_activity["email"] = user_doc.get("email", "Unknown")
            user_activity["name"] = user_doc.get("name", "")
    
    return {
        "retention": retention_data,
        "weekly_cohorts": cohorts,
        "most_active_users": most_active
    }

@api_router.get("/admin/analytics/conversion")
async def get_conversion_analytics(request: Request):
    """Get conversion funnel analytics (admin only)"""
    await verify_admin(request)
    
    thirty_days_ago = (datetime.now(timezone.utc) - timedelta(days=30)).isoformat()
    
    # Funnel stages
    funnel = {}
    
    # Stage 1: Page views (visitors)
    visitors = await db.analytics_events.distinct("session_id", {
        "event": "page_view",
        "created_at": {"$gte": thirty_days_ago}
    })
    funnel["visitors"] = len(visitors)
    
    # Stage 2: Signup started
    signup_started = await db.analytics_events.distinct("session_id", {
        "event": "signup_started",
        "created_at": {"$gte": thirty_days_ago}
    })
    funnel["signup_started"] = len(signup_started)
    
    # Stage 3: Signup completed (registered users)
    signup_completed = await db.analytics_events.distinct("user_id", {
        "event": "signup_completed",
        "created_at": {"$gte": thirty_days_ago},
        "user_id": {"$ne": None}
    })
    funnel["registered"] = len(signup_completed)
    
    # Stage 4: First sprint completed
    first_sprint = await db.analytics_events.distinct("user_id", {
        "event": "sprint_completed",
        "created_at": {"$gte": thirty_days_ago},
        "user_id": {"$ne": None}
    })
    funnel["first_sprint"] = len(first_sprint)
    
    # Stage 5: Pricing viewed
    pricing_viewed = await db.analytics_events.distinct("user_id", {
        "event": "pricing_viewed",
        "created_at": {"$gte": thirty_days_ago},
        "user_id": {"$ne": None}
    })
    funnel["pricing_viewed"] = len(pricing_viewed)
    
    # Stage 6: First external positive Stripe payment. Instrumentation events,
    # checkout completion, trial starts, and Pro access do not establish revenue.
    internal_user_ids = [
        u["user_id"] async for u in db.users.find(
            {"email": {"$in": list(ADMIN_EMAILS)}},
            {"_id": 0, "user_id": 1},
        )
    ]
    subscribed = await db.stripe_revenue_events.distinct("user_id", {
        "paid_at": {"$gte": thirty_days_ago},
        "amount_paid": {"$gt": 0},
        "user_id": {"$nin": internal_user_ids},
    })
    funnel["subscribed"] = len(subscribed)
    
    # Calculate conversion rates
    conversion_rates = {}
    stages = ["visitors", "signup_started", "registered", "first_sprint", "pricing_viewed", "subscribed"]
    for i, stage in enumerate(stages):
        if i == 0:
            conversion_rates[stage] = 100
        else:
            prev_stage = stages[i - 1]
            prev_count = funnel[prev_stage]
            curr_count = funnel[stage]
            conversion_rates[stage] = round((curr_count / prev_count * 100) if prev_count > 0 else 0, 1)
    
    return {
        "period": "last_30_days",
        "funnel": funnel,
        "conversion_rates": conversion_rates,
        "paid_definition": "A paid customer has a positive Stripe invoice. Founder payments and beta access are excluded.",
    }


def _funnel_parse_ts(v):
    """Parse a created_at that may be an ISO string (with Z) or a datetime."""
    if not v:
        return None
    try:
        if isinstance(v, str):
            dt = datetime.fromisoformat(v.replace("Z", "+00:00"))
        else:
            dt = v
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except Exception:
        return None


def _percentile(sorted_vals, pct):
    """Linear-interpolation percentile on a pre-sorted list. pct in [0,100]."""
    if not sorted_vals:
        return None
    if len(sorted_vals) == 1:
        return round(sorted_vals[0], 2)
    k = (len(sorted_vals) - 1) * (pct / 100.0)
    lo = int(k)
    hi = min(lo + 1, len(sorted_vals) - 1)
    frac = k - lo
    return round(sorted_vals[lo] * (1 - frac) + sorted_vals[hi] * frac, 2)


@api_router.get("/admin/analytics/activation-funnel")
async def get_activation_funnel(request: Request):
    """Activation funnel + time-to-first-sprint from SOURCE-OF-TRUTH collections
    (users / commitments / sprint_logs), NOT analytics_events.

    The event-based /conversion funnel drops user_ids on optional-auth endpoints
    and double-counts anonymous sessions, so it can't be trusted for activation.
    This funnel is keyed on real user_ids:
      signed up -> created a commitment -> started a sprint -> completed a sprint
    Demo/preview accounts (demo_mode / is_demo) are excluded. Completed sprints
    come ONLY from sprint_logs.completed == True (user.total_sprints is phantom).
    """
    await verify_admin(request)

    # Real (non-demo) users and their signup timestamps.
    users = await db.users.find(
        {"demo_mode": {"$ne": True}},
        {"_id": 0, "user_id": 1, "created_at": 1},
    ).to_list(100000)
    signup_at = {}
    real_user_ids = set()
    for u in users:
        uid = u.get("user_id")
        if not uid:
            continue
        real_user_ids.add(uid)
        ts = _funnel_parse_ts(u.get("created_at"))
        if ts:
            signup_at[uid] = ts
    total_signups = len(real_user_ids)

    # Earliest commitment per real user (exclude demo rows). Compute the min in
    # Python because created_at is a mix of ISO strings and datetimes, which a
    # MongoDB $min would order by BSON type bracket, not chronologically.
    first_commit = {}
    async for c in db.commitments.find(
        {"is_demo": {"$ne": True}}, {"_id": 0, "user_id": 1, "created_at": 1}
    ):
        uid = c.get("user_id")
        if uid not in real_user_ids:
            continue
        ts = _funnel_parse_ts(c.get("created_at"))
        if not ts:
            continue
        if uid not in first_commit or ts < first_commit[uid]:
            first_commit[uid] = ts

    # Earliest sprint (any status) + set of users with a COMPLETED sprint.
    first_sprint = {}
    completed_sprint_users = set()
    async for s in db.sprint_logs.find(
        {"is_demo": {"$ne": True}},
        {"_id": 0, "user_id": 1, "created_at": 1, "completed": 1},
    ):
        uid = s.get("user_id")
        if uid not in real_user_ids:
            continue
        if s.get("completed") is True:
            completed_sprint_users.add(uid)
        ts = _funnel_parse_ts(s.get("created_at"))
        if not ts:
            continue
        if uid not in first_sprint or ts < first_sprint[uid]:
            first_sprint[uid] = ts

    created_commitment_users = set(first_commit.keys())
    started_sprint_users = set(first_sprint.keys())

    funnel = {
        "signed_up": total_signups,
        "created_commitment": len(created_commitment_users),
        "started_sprint": len(started_sprint_users),
        "completed_sprint": len(completed_sprint_users),
    }

    def _rate(n):
        return round((n / total_signups * 100) if total_signups else 0, 1)

    # Each stage as a % of all signups (a true activation rate).
    conversion_rates = {
        "signed_up": 100.0 if total_signups else 0,
        "created_commitment": _rate(funnel["created_commitment"]),
        "started_sprint": _rate(funnel["started_sprint"]),
        "completed_sprint": _rate(funnel["completed_sprint"]),
    }

    def _durations(first_map):
        vals = []
        for uid, ts in first_map.items():
            s = signup_at.get(uid)
            if not s:
                continue
            hours = (ts - s).total_seconds() / 3600.0
            if hours < 0:
                continue  # data quirk (row predates recorded signup); skip
            vals.append(hours)
        vals.sort()
        return vals

    ttfc = _durations(first_commit)
    ttfs = _durations(first_sprint)

    def _summary(vals):
        return {
            "n": len(vals),
            "median_hours": _percentile(vals, 50),
            "p25_hours": _percentile(vals, 25),
            "p75_hours": _percentile(vals, 75),
        }

    return {
        "total_signups": total_signups,
        "funnel": funnel,
        "conversion_rates": conversion_rates,
        "time_to_first_commitment": _summary(ttfc),
        "time_to_first_sprint": _summary(ttfs),
        "excludes_demo": True,
    }


# ======
# TESTIMONIALS - User testimonials management
# ======

@api_router.get("/testimonials")
async def get_featured_testimonials():
    """Get all featured testimonials for public display"""
    cursor = db.testimonials.find(
        {"is_featured": True},
        {"_id": 0}
    ).sort("created_at", -1).limit(6)
    testimonials = await cursor.to_list(length=6)
    return testimonials

@api_router.get("/admin/testimonials")
async def get_all_testimonials(request: Request):
    """Get all testimonials (admin only)"""
    admin = await verify_admin(request)
    
    cursor = db.testimonials.find({}, {"_id": 0}).sort("created_at", -1)
    testimonials = await cursor.to_list(length=100)
    return testimonials

@api_router.post("/admin/testimonials")
async def create_testimonial(request: Request, testimonial: TestimonialCreate):
    """Create a new testimonial (admin only)"""
    admin = await verify_admin(request)
    
    new_testimonial = Testimonial(
        name=testimonial.name,
        role=testimonial.role,
        company=testimonial.company,
        content=testimonial.content,
        avatar_url=testimonial.avatar_url,
        rating=testimonial.rating,
        is_featured=False
    )
    
    await db.testimonials.insert_one(new_testimonial.model_dump())
    
    return {"message": "Testimonial created", "testimonial": new_testimonial.model_dump()}

@api_router.put("/admin/testimonials/{testimonial_id}")
async def update_testimonial(request: Request, testimonial_id: str, testimonial: TestimonialCreate):
    """Update a testimonial (admin only)"""
    admin = await verify_admin(request)
    
    existing = await db.testimonials.find_one({"id": testimonial_id})
    if not existing:
        raise HTTPException(status_code=404, detail="Testimonial not found")
    
    update_data = {
        "name": testimonial.name,
        "role": testimonial.role,
        "company": testimonial.company,
        "content": testimonial.content,
        "avatar_url": testimonial.avatar_url,
        "rating": testimonial.rating,
        "updated_at": datetime.now(timezone.utc).isoformat()
    }
    
    await db.testimonials.update_one(
        {"id": testimonial_id},
        {"$set": update_data}
    )
    
    return {"message": "Testimonial updated"}

@api_router.put("/admin/testimonials/{testimonial_id}/toggle-featured")
async def toggle_testimonial_featured(request: Request, testimonial_id: str):
    """Toggle whether a testimonial is featured (admin only)"""
    admin = await verify_admin(request)
    
    existing = await db.testimonials.find_one({"id": testimonial_id}, {"_id": 0})
    if not existing:
        raise HTTPException(status_code=404, detail="Testimonial not found")
    
    new_featured = not existing.get("is_featured", False)
    
    # Check if we already have 6 featured testimonials
    if new_featured:
        featured_count = await db.testimonials.count_documents({"is_featured": True})
        if featured_count >= 6:
            raise HTTPException(status_code=400, detail="Maximum 6 featured testimonials allowed. Uncheck another first.")
    
    await db.testimonials.update_one(
        {"id": testimonial_id},
        {"$set": {"is_featured": new_featured, "updated_at": datetime.now(timezone.utc).isoformat()}}
    )
    
    return {"message": f"Testimonial {'featured' if new_featured else 'unfeatured'}", "is_featured": new_featured}

@api_router.delete("/admin/testimonials/{testimonial_id}")
async def delete_testimonial(request: Request, testimonial_id: str):
    """Delete a testimonial (admin only)"""
    admin = await verify_admin(request)
    
    result = await db.testimonials.delete_one({"id": testimonial_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="Testimonial not found")
    
    return {"message": "Testimonial deleted"}


@api_router.get("/admin/feedback/testimonial-candidates")
async def get_testimonial_candidates(request: Request):
    """Alpha feedback entries that look like usable testimonials (rating>=4, working_well filled)."""
    await verify_admin(request)
    cursor = db.alpha_feedback.find(
        {"rating": {"$gte": 4}, "working_well": {"$exists": True, "$nin": ["", None]}},
        {"_id": 0}
    ).sort("rating", -1)
    candidates = await cursor.to_list(length=100)
    # Mark ones already promoted so the UI can grey them out
    for c in candidates:
        promoted = await db.testimonials.find_one({"source_feedback_id": c["feedback_id"]}, {"_id": 0, "id": 1})
        c["already_promoted"] = promoted is not None
        c["promoted_testimonial_id"] = promoted["id"] if promoted else None
    return candidates


@api_router.post("/admin/feedback/{feedback_id}/promote-to-testimonial")
async def promote_feedback_to_testimonial(request: Request, feedback_id: str):
    """Create a testimonial from an alpha feedback entry."""
    await verify_admin(request)
    feedback = await db.alpha_feedback.find_one({"feedback_id": feedback_id}, {"_id": 0})
    if not feedback:
        raise HTTPException(status_code=404, detail="Feedback not found")
    if await db.testimonials.find_one({"source_feedback_id": feedback_id}):
        raise HTTPException(status_code=409, detail="Already promoted")
    email = feedback.get("user_email") or ""
    name = email.split("@")[0].replace(".", " ").replace("_", " ").title() if email else "UpSprint.io User"
    new_t = Testimonial(
        name=name,
        role="Member",
        company="",
        content=feedback.get("working_well", ""),
        avatar_url="",
        rating=feedback.get("rating", 5),
        is_featured=False,
    )
    doc = new_t.model_dump()
    doc["source_feedback_id"] = feedback_id
    await db.testimonials.insert_one(doc)
    return {"message": "Promoted", "testimonial": doc}


# ======
# DAILY BRIEFING - Morning Email Notifications
# ======

class DailyBriefingPreferences(BaseModel):
    """User preferences for daily briefing"""
    enabled: bool = True
    preferred_time: str = "07:00"  # 24hr format

@api_router.post("/briefing/send-now")
async def send_daily_briefing_now(request: Request):
    """Send immediate daily briefing email to the current user"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    try:
        # Get user's timezone
        user_data = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        user_timezone = user_data.get("timezone", "America/Chicago")
        user_email = user_data.get("email")
        user_name = user_data.get("name", "")
        
        import pytz
        tz = pytz.timezone(user_timezone)
        now = datetime.now(tz)
        today_str = now.strftime("%Y-%m-%d")
        today_display = now.strftime("%A, %B %d")
        
        # Get today's commitments
        commitments = await db.commitments.find({
            "user_id": user_id,
            "completed": False,
            "$or": [
                {"scheduled_date": today_str},
                {"due": "Today"},
                {"deadline": today_str}
            ]
        }, {"_id": 0}).to_list(20)
        
        # Get sprint schedule
        sprint_schedule = [
            {"slot": 1, "time": "8:00 AM", "name": "Revenue Generation", "focus": "Highest-value work"},
            {"slot": 2, "time": "9:30 AM", "name": "Creative & Strategic", "focus": "Deep Work"},
            {"slot": 3, "time": "11:00 AM", "name": "Revenue Rhythm", "focus": "Meetings/Calls"},
            {"slot": 4, "time": "12:30 PM", "name": "Administrative", "focus": "Tasks/Emails"},
            {"slot": 5, "time": "2:00 PM", "name": "Field & Development", "focus": "Learning/Research"},
            {"slot": 6, "time": "3:00 PM", "name": "Close Loops", "focus": "Planning/Review"},
        ]
        
        # Map commitments to sprints
        for sprint in sprint_schedule:
            sprint["tasks"] = [c for c in commitments if c.get("sprint_slot") == sprint["slot"]]
        
        # Get user stats
        total_today = len(commitments)
        high_priority = len([c for c in commitments if c.get("priority") == "High"])
        
        # Generate motivational message based on workload
        if total_today == 0:
            motivation = "Your calendar is clear today. Time to set some intentions!"
        elif total_today <= 3:
            motivation = "Light day ahead. Perfect for deep, focused work."
        elif total_today <= 6:
            motivation = "Balanced day planned. You've got this!"
        else:
            motivation = "Full day ahead. Remember: one sprint at a time."
        
        # Send email via Brevo
        from emails.service import get_email_service, EmailRecipient
        email_service = get_email_service()
        
        # Build HTML email content
        html_content = f"""
        <!DOCTYPE html>
        <html>
        <head>
            <style>
                body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background: #f5f5f5; margin: 0; padding: 20px; }}
                .container {{ max-width: 600px; margin: 0 auto; background: white; border-radius: 12px; overflow: hidden; }}
                .header {{ background: linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%); color: white; padding: 30px; text-align: center; }}
                .header h1 {{ margin: 0; font-size: 24px; }}
                .header p {{ margin: 10px 0 0; opacity: 0.8; }}
                .content {{ padding: 30px; }}
                .motivation {{ background: #fffbeb; border-left: 4px solid #C5A059; padding: 15px; margin-bottom: 25px; border-radius: 0 8px 8px 0; }}
                .stats {{ display: flex; gap: 20px; margin-bottom: 25px; }}
                .stat {{ flex: 1; text-align: center; padding: 15px; background: #f8f8f8; border-radius: 8px; }}
                .stat-value {{ font-size: 28px; font-weight: bold; color: #1a1a1a; }}
                .stat-label {{ font-size: 12px; color: #666; text-transform: uppercase; }}
                .sprint {{ margin-bottom: 15px; padding: 15px; background: #f8f8f8; border-radius: 8px; }}
                .sprint-header {{ display: flex; justify-content: space-between; margin-bottom: 10px; }}
                .sprint-time {{ font-weight: bold; color: #C5A059; }}
                .sprint-focus {{ font-size: 12px; color: #666; }}
                .task {{ padding: 8px 12px; background: white; border-radius: 4px; margin-top: 8px; border-left: 3px solid #C5A059; }}
                .task-high {{ border-left-color: #DC143C; }}
                .cta {{ text-align: center; margin-top: 30px; }}
                .cta a {{ display: inline-block; background: #C5A059; color: white; padding: 12px 30px; border-radius: 8px; text-decoration: none; font-weight: bold; }}
                .footer {{ padding: 20px; text-align: center; color: #999; font-size: 12px; }}
            </style>
        </head>
        <body>
            <div class="container">
                <div class="header">
                    <h1>Good Morning, {user_name.split()[0] if user_name else 'there'}!</h1>
                    <p>{today_display}</p>
                </div>
                <div class="content">
                    <div class="motivation">
                        {motivation}
                    </div>
                    <div class="stats">
                        <div class="stat">
                            <div class="stat-value">{total_today}</div>
                            <div class="stat-label">Commitments</div>
                        </div>
                        <div class="stat">
                            <div class="stat-value">{high_priority}</div>
                            <div class="stat-label">High Priority</div>
                        </div>
                        <div class="stat">
                            <div class="stat-value">6</div>
                            <div class="stat-label">Sprints</div>
                        </div>
                    </div>
                    <h3 style="margin-bottom: 15px;">Today's Sprint Schedule</h3>
        """
        
        for sprint in sprint_schedule[:4]:  # Show first 4 sprints
            tasks_html = ""
            for task in sprint["tasks"][:2]:  # Max 2 tasks per sprint in email
                priority_class = "task-high" if task.get("priority") == "High" else ""
                tasks_html += f'<div class="task {priority_class}">{task.get("title", "Untitled")}</div>'
            
            if not tasks_html:
                tasks_html = '<div style="color: #999; font-size: 12px; padding: 8px;">No tasks scheduled</div>'
            
            html_content += f"""
                    <div class="sprint">
                        <div class="sprint-header">
                            <span class="sprint-time">{sprint["time"]} - {sprint["name"]}</span>
                            <span class="sprint-focus">{sprint["focus"]}</span>
                        </div>
                        {tasks_html}
                    </div>
            """
        
        html_content += """
                    <div class="cta">
                        <a href="https://upsprint.io/app">Start Your First Sprint</a>
                    </div>
                </div>
                <div class="footer">
                    <p style="color:#C15E5F;">UpSprint.io - Execute Your Best Work</p>
                    <p><a href="https://upsprint.io/settings" style="color: #999;">Manage notification preferences</a></p>
                </div>
            </div>
        </body>
        </html>
        """
        
        result = email_service.send_email(
            to=[EmailRecipient(email=user_email, name=user_name)],
            subject=f"Your Daily Briefing - {today_display}",
            html_content=html_content,
            tags=["daily-briefing", "ultradia"]
        )
        
        logger.info(f"Daily briefing sent to {user_email}: {result}")
        
        return {
            "success": True,
            "message": f"Daily briefing sent to {user_email}",
            "date": today_display,
            "commitments_count": total_today,
            "message_id": result.get("messageId")
        }
        
    except Exception as e:
        logger.error(f"Failed to send daily briefing: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to send briefing: {str(e)}")

@api_router.put("/briefing/preferences")
async def update_briefing_preferences(prefs: DailyBriefingPreferences, request: Request):
    """Update user's daily briefing preferences"""
    user = await get_user_from_request(request)
    
    await db.users.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "notifications.daily_briefing": prefs.enabled,
            "notifications.briefing_time": prefs.preferred_time
        }}
    )
    
    return {"success": True, "preferences": prefs.model_dump()}

@api_router.get("/briefing/preview")
async def preview_daily_briefing(request: Request):
    """Get a preview of today's daily briefing data"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    # Get user's timezone
    user_data = await db.users.find_one({"user_id": user_id}, {"_id": 0})
    user_timezone = user_data.get("timezone", "America/Chicago")
    
    import pytz
    tz = pytz.timezone(user_timezone)
    now = datetime.now(tz)
    today_str = now.strftime("%Y-%m-%d")
    
    # Get today's commitments
    commitments = await db.commitments.find({
        "user_id": user_id,
        "completed": False,
        "$or": [
            {"scheduled_date": today_str},
            {"due": "Today"},
            {"deadline": today_str}
        ]
    }, {"_id": 0}).to_list(20)
    
    # Organize by sprint slot
    by_sprint = {}
    for c in commitments:
        slot = c.get("sprint_slot", 4)
        if slot not in by_sprint:
            by_sprint[slot] = []
        by_sprint[slot].append({
            "title": c.get("title"),
            "priority": c.get("priority"),
            "scheduled_time": c.get("scheduled_time")
        })
    
    return {
        "date": now.strftime("%A, %B %d, %Y"),
        "timezone": user_timezone,
        "total_commitments": len(commitments),
        "high_priority": len([c for c in commitments if c.get("priority") == "High"]),
        "by_sprint": by_sprint,
        "briefing_enabled": user_data.get("notifications", {}).get("daily_briefing", True),
        "briefing_time": user_data.get("notifications", {}).get("briefing_time", "07:00")
    }

# ======
# COGNITIVE STRATEGY SYSTEM
# ======

from services.cognitive_strategy import (
    CognitiveStrategyEngine, 
    COGNITIVE_LOAD_TYPES, 
    SPRINT_SCHEDULE,
    classify_task_cognitive_load,
    EnergyState,
    SprintCompletion,
    CognitiveSession,
    ContextSwitchEvent,
    RecoveryRecommendation,
    BurnoutDetector,
    BurnoutIndicator
)

# Request/Response models for cognitive endpoints
class EnergyUpdateRequest(BaseModel):
    energy_level: int = Field(ge=0, le=100)
    source: str = "manual"

class SprintCompletionRequest(BaseModel):
    sprint_slot: int = 4
    duration_minutes: int = 45
    energy_before: int = 70
    energy_after: int = 60
    focus_quality: int = Field(ge=1, le=5, default=3)
    commitment_id: Optional[str] = None
    cognitive_load: str = "moderate"
    task_completed: bool = False
    interruptions: int = 0
    context_switches: int = 0

class ContextSwitchRequest(BaseModel):
    from_task_id: Optional[str] = None
    to_task_id: Optional[str] = None


@api_router.get("/cognitive/status")
async def get_cognitive_status(request: Request):
    """Get current cognitive status including energy, budget, and recommendations"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    
    # Get today's session
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    session = await engine.get_or_create_session(user_id, today)
    
    # Get current hour for time-based calculations
    current_hour = datetime.now(timezone.utc).hour
    
    # DYNAMIC BRAIN ENERGY CALCULATION
    # Base energy follows circadian rhythm (peaks around 10am and 3pm, lowest at 2pm and after 6pm)
    circadian_energy = {
        6: 60, 7: 70, 8: 80, 9: 90, 10: 95, 11: 90,  # Morning rise
        12: 75, 13: 65, 14: 60,  # Post-lunch dip
        15: 80, 16: 85, 17: 80,  # Afternoon recovery
        18: 70, 19: 60, 20: 50, 21: 40, 22: 30, 23: 25,  # Evening decline
        0: 20, 1: 15, 2: 10, 3: 10, 4: 15, 5: 30  # Night
    }
    
    base_energy = circadian_energy.get(current_hour, 50)
    
    # Deduct energy for each sprint completed (cognitive fatigue)
    # Each 90-min sprint depletes about 15% of brain capacity
    sprint_depletion = session.sprints_completed * 15
    
    # Deduct for total focus time (mental fatigue accumulates)
    # Every 60 minutes of focus depletes about 8%
    focus_depletion = (session.total_focus_minutes / 60) * 8
    
    # Recovery from breaks (each break recovers some energy)
    break_recovery = session.breaks_taken * 5
    
    # SKIPPED BREAK PENALTY
    # Breaks are MANDATORY after each sprint. Skipping breaks has cognitive cost.
    # If sprints > breaks, user is skipping mandatory rest periods
    skipped_breaks = max(0, session.sprints_completed - session.breaks_taken)
    # Each skipped break adds 12% penalty (compounds the fatigue)
    skipped_break_penalty = skipped_breaks * 12
    
    # Calculate final dynamic energy
    dynamic_energy = max(5, min(100, base_energy - sprint_depletion - focus_depletion + break_recovery - skipped_break_penalty))
    
    # If user has manually set energy, blend it with calculated
    if session.current_energy != 100:  # 100 is default
        dynamic_energy = (dynamic_energy * 0.6) + (session.current_energy * 0.4)
    
    dynamic_energy = round(dynamic_energy)
    
    # Get current sprint slot
    current_sprint = 4  # Default to afternoon
    for slot, info in SPRINT_SCHEDULE.items():
        hour = int(info["time"].split(":")[0])
        if hour <= current_hour < hour + 3:
            current_sprint = slot
            break
    
    # Get energy level category
    if dynamic_energy >= 80:
        energy_level = "high"
        energy_message = "Peak cognitive performance! Great time for complex tasks."
    elif dynamic_energy >= 60:
        energy_level = "medium-high"
        energy_message = "Good energy levels. Suitable for focused work."
    elif dynamic_energy >= 40:
        energy_level = "medium"
        energy_message = "Moderate energy. Consider a break after this sprint."
    elif dynamic_energy >= 25:
        energy_level = "low"
        energy_message = "Energy depleting. Take a break or switch to lighter tasks."
    else:
        energy_level = "depleted"
        energy_message = "Brain capacity very low. Rest recommended before next sprint."
    
    # Calculate remaining budget
    deep_work_remaining = max(0, session.deep_work_budget_minutes - session.deep_work_used_minutes)
    
    # Time-based recommendations
    if current_hour < 11:
        time_recommendation = "Morning peak - ideal for your most challenging tasks"
    elif current_hour < 14:
        time_recommendation = "Post-lunch dip approaching - consider lighter work or a power nap"
    elif current_hour < 17:
        time_recommendation = "Afternoon recovery - good for collaborative or creative work"
    else:
        time_recommendation = "Evening wind-down - focus on planning tomorrow or low-stakes tasks"
    
    return {
        "energy": {
            "level": energy_level,
            "score": dynamic_energy,
            "message": energy_message,
            "circadian_base": base_energy,
            "sprint_depletion": round(sprint_depletion),
            "focus_depletion": round(focus_depletion),
            "break_recovery": round(break_recovery),
            "skipped_break_penalty": round(skipped_break_penalty),
            "history": session.energy_history[-10:] if session.energy_history else []
        },
        "cognitive_budget": {
            "deep_work_total_minutes": session.deep_work_budget_minutes,
            "deep_work_used_minutes": session.deep_work_used_minutes,
            "deep_work_remaining_minutes": deep_work_remaining,
            "total_focus_minutes": session.total_focus_minutes
        },
        "sprints": {
            "completed_today": session.sprints_completed,
            "current_sprint": current_sprint,
            "current_sprint_info": SPRINT_SCHEDULE.get(current_sprint, {})
        },
        "breaks": {
            "taken": session.breaks_taken,
            "required": session.sprints_completed,
            "skipped": skipped_breaks,
            "mandatory": True,
            "penalty_per_skip": 12
        },
        "context_switches": {
            "total_today": session.total_context_switches,
            "warnings_heeded_rate": session.switch_warnings_heeded / max(1, session.switch_warnings_shown)
        },
        "recovery": {
            "breaks_taken": session.breaks_taken,
            "recovery_minutes": session.recovery_minutes
        },
        "time_of_day": {
            "current_hour": current_hour,
            "recommendation": time_recommendation
        }
    }


@api_router.post("/cognitive/energy")
async def update_energy_level(energy_req: EnergyUpdateRequest, request: Request):
    """Update current energy level"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    energy_state = await engine.update_energy(user_id, energy_req.energy_level, energy_req.source)
    
    return {
        "success": True,
        "energy": energy_state.model_dump()
    }


async def _load_daily_focus(user_id: str, local_date: str) -> dict:
    """Read the user's LOCAL-day focus stats (sprints / focus minutes / breaks)
    written by record_daily_focus + record-break. Returns zeros when absent."""
    stats = await db.daily_focus_stats.find_one(
        {"user_id": user_id, "local_date": local_date}, {"_id": 0}
    ) or {}
    return {
        "sprints_today": max(0, int(stats.get("sprints_completed", 0) or 0)),
        "focus_minutes_today": max(0, int(stats.get("total_focus_minutes", 0) or 0)),
        "breaks_taken_today": max(0, int(stats.get("breaks_taken", 0) or 0)),
    }


@api_router.post("/cognitive/record-break")
async def record_break_taken(request: Request):
    """Record that the user took their break after a sprint.

    Breaks are tracked against the user's LOCAL day (db.daily_focus_stats), in
    lockstep with how completions are counted, so break-debt math stays honest.
    """
    user = await get_user_from_request(request)
    user_id = user["user_id"]

    from services.cognitive_popup import (
        resolve_local_now,
        build_post_sprint_status,
        compute_break_status,
        recommend_break_duration,
    )

    body = {}
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    local_hour, local_date, _src = resolve_local_now(
        body.get("timezone") or user.get("timezone"),
        body.get("local_hour"),
        body.get("local_date"),
    )
    now_iso = datetime.now(timezone.utc).isoformat()

    await db.daily_focus_stats.update_one(
        {"user_id": user_id, "local_date": local_date},
        {
            "$inc": {"breaks_taken": 1},
            "$setOnInsert": {"sprints_completed": 0, "total_focus_minutes": 0},
            "$set": {"updated_at": now_iso, "last_break_at": now_iso, "last_local_hour": local_hour},
        },
        upsert=True,
    )

    daily = await _load_daily_focus(user_id, local_date)
    status = build_post_sprint_status(local_hour=local_hour, local_date=local_date, **daily)
    breaks = compute_break_status(daily["sprints_today"], daily["breaks_taken_today"])

    return {
        "success": True,
        "breaks_taken": daily["breaks_taken_today"],
        "break_is_due": breaks["break_is_due"],
        "break_debt": breaks["break_debt"],
        "break_debt_cleared": breaks["break_debt"] == 0,
        "readiness": status["readiness"],
        "recommendation": status["recommendation"],
        "break_duration_recommended": recommend_break_duration(
            daily["sprints_today"], daily["focus_minutes_today"]
        ),
        "message": (
            "Break logged — nice reset."
            if breaks["break_debt"] == 0
            else f"Break logged. {breaks['break_debt']} break(s) still owed."
        ),
    }


async def _capacity_reconciliation_inputs(user: Dict[str, Any], local_hour: int):
    """Resolve (chronotype, measured_window) for the time-of-day capacity model.

    The declared chronotype anchors the curve from day one; the measured window
    (from the rhythm engine, centred on the user's current local hour) overrides
    it once the sample is sufficient. Best-effort: any failure degrades to the
    population prior anchored to chronotype (low_confidence), never blocks.
    """
    chronotype = user.get("chronotype")
    measured_window = None
    try:
        from services.rhythm_stats import get_user_rhythm_stats
        from services.cognitive_popup import measured_window_for_slot
        from services.capacity_model import current_slot_for_time

        # The comparable window is the SLOT containing this hour. In a rest/lunch
        # gap there is no slot, so there is nothing to reconcile (population prior).
        slot = current_slot_for_time(local_hour)
        if slot is not None:
            stats = await get_user_rhythm_stats(db, user)
            measured_window = measured_window_for_slot(stats.get("by_hour"), slot)
    except Exception as e:
        logger.info(f"Capacity reconciliation inputs unavailable: {type(e).__name__}")
        measured_window = None
    return chronotype, measured_window


@api_router.get("/cognitive/post-sprint-status")
async def get_post_sprint_brain_status(
    request: Request,
    tz: Optional[str] = None,
    local_hour: Optional[int] = None,
    local_date: Optional[str] = None,
    this_sprint_minutes: Optional[int] = None,
):
    """Honest, instant, deterministic data for the post-sprint popup.

    Replaces the old "brain energy %" model (which scored a LOCAL-time circadian
    table against the SERVER's UTC hour and read counters the live timer never
    wrote). Now: body-clock band from the user's LOCAL hour, real same-local-day
    effort from db.daily_focus_stats, and an honest "next-sprint readiness" state.
    No AI here — coaching is fetched separately (/cognitive/recovery-coaching).
    """
    user = await get_user_from_request(request)
    user_id = user["user_id"]

    from services.cognitive_popup import resolve_local_now, build_post_sprint_status
    from services.user_time import persist_browser_timezone

    # Self-heal: persist a valid browser timezone when the user has none set.
    await persist_browser_timezone(db, user, tz)

    rl_hour, rl_date, src = resolve_local_now(
        tz or user.get("timezone"), local_hour, local_date
    )
    # No resolvable timezone (pure UTC fallback) => treat tz as a required setup
    # item; the capacity model returns a neutral, low-confidence message, never a
    # confident band computed against a guessed (formerly Eastern) timezone.
    timezone_known = src != "utc"
    daily = await _load_daily_focus(user_id, rl_date)

    this_sprint = None
    if this_sprint_minutes is not None:
        try:
            this_sprint = max(0, int(this_sprint_minutes))
        except (TypeError, ValueError):
            this_sprint = None

    chronotype, measured_window = await _capacity_reconciliation_inputs(user, rl_hour)

    return build_post_sprint_status(
        local_hour=rl_hour,
        local_date=rl_date,
        this_sprint_minutes=this_sprint,
        chronotype=chronotype,
        measured_window=measured_window,
        timezone_known=timezone_known,
        **daily,
    )


# In-memory TTL cache for AI recovery insights. Keyed by the GROUNDING inputs so
# the same situation reuses one Claude call (cheap + instant on popup re-open).
# Per-worker is fine: a miss just regenerates a fail-soft, non-critical insight.
_RECOVERY_COACH_CACHE: Dict[str, Any] = {}
_RECOVERY_COACH_TTL_SECONDS = 900  # 15 minutes


def _recovery_cache_key(user_id: str, ctx: Dict[str, Any]) -> str:
    focus_bucket = int(ctx.get("focus_minutes_today", 0)) // 30
    return "|".join(str(x) for x in [
        user_id,
        ctx.get("sprints_today", 0),
        focus_bucket,
        ctx.get("break_debt", 0),
        ctx.get("local_hour", 0),
        ctx.get("body_clock_band", ""),
        ctx.get("readiness_state", ""),
        ctx.get("capacity_band", ""),
        ctx.get("capacity_source", ""),
        1 if ctx.get("capacity_low_confidence") else 0,
        ctx.get("next_sprint_category", ""),
    ])


@api_router.post("/cognitive/recovery-coaching")
async def get_recovery_coaching(request: Request):
    """Optional, fail-soft AI recovery insight for the post-sprint popup.

    Two-phase by design: the popup renders instant deterministic stats from
    /post-sprint-status first, THEN calls this for a grounded AI note. On any
    failure (AI not configured, timeout, empty) it returns the same deterministic
    grounded tip with source="fallback" and HTTP 200 — the popup never breaks.
    """
    import asyncio

    user = await get_user_from_request(request)
    user_id = user["user_id"]

    from services.cognitive_popup import (
        resolve_local_now,
        build_post_sprint_status,
        body_clock_band,
    )

    body = {}
    try:
        body = await request.json()
    except Exception:
        body = {}
    if not isinstance(body, dict):
        body = {}

    from services.user_time import persist_browser_timezone

    body_tz = body.get("timezone")
    await persist_browser_timezone(db, user, body_tz)

    rl_hour, rl_date, src = resolve_local_now(
        body_tz or user.get("timezone"),
        body.get("local_hour"),
        body.get("local_date"),
    )
    timezone_known = src != "utc"
    daily = await _load_daily_focus(user_id, rl_date)

    this_sprint = body.get("this_sprint_minutes")
    try:
        this_sprint = int(this_sprint) if this_sprint is not None else None
    except (TypeError, ValueError):
        this_sprint = None

    chronotype, measured_window = await _capacity_reconciliation_inputs(user, rl_hour)

    status = build_post_sprint_status(
        local_hour=rl_hour,
        local_date=rl_date,
        this_sprint_minutes=this_sprint,
        chronotype=chronotype,
        measured_window=measured_window,
        timezone_known=timezone_known,
        **daily,
    )
    band = body_clock_band(rl_hour)
    capacity = status["capacity"]
    next_sprint = status["next_sprint"]

    ctx = {
        "sprints_today": daily["sprints_today"],
        "focus_minutes_today": daily["focus_minutes_today"],
        "break_debt": status["break_debt"],
        "local_hour": rl_hour,
        "body_clock_band": band["band"],
        "body_clock_label": band["label"],
        "readiness_state": status["readiness"]["state"],
        "this_sprint_minutes": this_sprint,
        # Time-of-day capacity model (population prior reconciled with measured data)
        "capacity_band": capacity["band"],
        "capacity_label": capacity["label"],
        "capacity_description": capacity["description"],
        "capacity_source": capacity["source"],
        "capacity_low_confidence": capacity["low_confidence"],
        "capacity_measured_strength": capacity["measured_strength"],
        "capacity_contradicts_population": capacity["contradicts_population"],
        "capacity_sample_size": capacity["sample_size"],
        "chronotype": capacity["chronotype"],
        "next_sprint_category": next_sprint["category"],
    }
    fallback = status["recovery_tip"]

    # Serve a cached insight if still fresh.
    cache_key = _recovery_cache_key(user_id, ctx)
    now_ts = datetime.now(timezone.utc).timestamp()
    cached = _RECOVERY_COACH_CACHE.get(cache_key)
    if cached and (now_ts - cached["ts"]) < _RECOVERY_COACH_TTL_SECONDS:
        return {"insight": cached["insight"], "source": "ai", "cached": True}

    # Cost guard: cap AI calls per user (cache hits above don't consume quota).
    # Over-quota gets the deterministic tip — endpoint contract is "always 200,
    # the popup never breaks", so never surface the 429 here.
    try:
        await check_rate_limit(user_id, "recovery-coaching", 30, 3600)
    except HTTPException as e:
        if e.status_code == 429:
            return {"insight": fallback, "source": "fallback", "cached": False}
        raise

    from services.recovery_coaching_generator import (
        generate_recovery_insight,
        RecoveryCoachingError,
    )

    try:
        result = await asyncio.wait_for(generate_recovery_insight(ctx), timeout=12)
        insight = result["insight"]
        _RECOVERY_COACH_CACHE[cache_key] = {"insight": insight, "ts": now_ts}
        # Opportunistic prune so the dict can't grow unbounded across a long uptime.
        if len(_RECOVERY_COACH_CACHE) > 2000:
            for k in [k for k, v in _RECOVERY_COACH_CACHE.items()
                      if (now_ts - v["ts"]) >= _RECOVERY_COACH_TTL_SECONDS]:
                _RECOVERY_COACH_CACHE.pop(k, None)
        return {"insight": insight, "source": "ai", "cached": False}
    except (RecoveryCoachingError, asyncio.TimeoutError) as e:
        logger.info(f"Recovery coaching fell back to static tip: {type(e).__name__}")
        return {"insight": fallback, "source": "fallback", "cached": False}
    except Exception as e:
        logger.warning(f"Recovery coaching unexpected error: {type(e).__name__}")
        return {"insight": fallback, "source": "fallback", "cached": False}


@api_router.get("/cognitive/task-suggestions")
async def get_task_suggestions(request: Request):
    """Get task suggestions based on current energy and time"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    
    # Get current session
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    session = await engine.get_or_create_session(user_id, today)
    
    # Get current sprint
    current_hour = datetime.now(timezone.utc).hour
    current_sprint = 4
    for slot, info in SPRINT_SCHEDULE.items():
        hour = int(info["time"].split(":")[0])
        if hour <= current_hour < hour + 3:
            current_sprint = slot
            break
    
    # Get user's commitments
    commitments = await db.commitments.find({
        "user_id": user_id,
        "completed": False
    }, {"_id": 0}).to_list(50)
    
    # Get suggestions
    suggestions = engine.get_task_suggestions(commitments, session.current_energy, current_sprint)
    
    return {
        "current_energy": session.current_energy,
        "current_sprint": current_sprint,
        "suggestions": suggestions[:10],  # Top 10
        "message": f"Based on your energy ({session.current_energy}%) and current sprint ({SPRINT_SCHEDULE[current_sprint]['name']})"
    }


@api_router.post("/cognitive/context-switch")
async def check_context_switch(switch_req: ContextSwitchRequest, request: Request):
    """Check context switch cost between two tasks"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    
    # Get task details
    from_task = {}
    to_task = {}
    
    if switch_req.from_task_id:
        from_task = await db.commitments.find_one({"id": switch_req.from_task_id, "user_id": user_id}, {"_id": 0}) or {}
    
    if switch_req.to_task_id:
        to_task = await db.commitments.find_one({"id": switch_req.to_task_id, "user_id": user_id}, {"_id": 0}) or {}
    
    # Calculate switch cost
    switch_cost = engine.calculate_context_switch_cost(from_task, to_task)
    
    # Record event if warning is shown
    if switch_cost["should_warn"]:
        today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        await db.cognitive_sessions.update_one(
            {"user_id": user_id, "date": today},
            {"$inc": {"switch_warnings_shown": 1}},
            upsert=True
        )
    
    return switch_cost


@api_router.post("/cognitive/context-switch/proceed")
async def record_context_switch_decision(request: Request):
    """Record user's decision on context switch warning"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    body = await request.json()
    proceeded = body.get("proceeded", True)
    
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    
    if not proceeded:
        # User heeded the warning
        await db.cognitive_sessions.update_one(
            {"user_id": user_id, "date": today},
            {"$inc": {"switch_warnings_heeded": 1}}
        )
    else:
        # User proceeded anyway
        await db.cognitive_sessions.update_one(
            {"user_id": user_id, "date": today},
            {"$inc": {"total_context_switches": 1}}
        )
    
    return {"success": True, "proceeded": proceeded}


@api_router.get("/cognitive/recovery")
async def get_recovery_recommendations(request: Request):
    """Get personalized recovery recommendations"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    
    # Get current session
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    session = await engine.get_or_create_session(user_id, today)
    
    # Calculate hours worked
    hours_worked = session.total_focus_minutes / 60
    
    # Estimate time since last break (rough estimate based on recovery minutes)
    last_break_minutes_ago = max(30, 90 - session.recovery_minutes)
    
    recommendations = engine.get_recovery_recommendations(
        session.current_energy,
        hours_worked,
        last_break_minutes_ago
    )
    
    return {
        "current_energy": session.current_energy,
        "hours_worked": round(hours_worked, 1),
        "recommendations": [r.model_dump() for r in recommendations]
    }


@api_router.post("/cognitive/sprint-complete")
async def record_sprint_completion(completion_req: SprintCompletionRequest, request: Request):
    """Record a completed sprint with cognitive metrics"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    
    completion = await engine.record_sprint_completion(user_id, {
        "sprint_slot": completion_req.sprint_slot,
        "duration_minutes": completion_req.duration_minutes,
        "energy_before": completion_req.energy_before,
        "energy_after": completion_req.energy_after,
        "focus_quality": completion_req.focus_quality,
        "commitment_id": completion_req.commitment_id,
        "cognitive_load": completion_req.cognitive_load,
        "task_completed": completion_req.task_completed,
        "interruptions": completion_req.interruptions,
        "context_switches": completion_req.context_switches,
        "started_at": datetime.now(timezone.utc) - timedelta(minutes=completion_req.duration_minutes),
        "completed_at": datetime.now(timezone.utc)
    })
    
    return {
        "success": True,
        "completion": completion.model_dump(),
        "effectiveness_score": completion.effectiveness_score
    }


@api_router.get("/cognitive/weekly-report")
async def get_weekly_report(request: Request):
    """Get weekly cognitive performance report"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    engine = CognitiveStrategyEngine(db)
    report = await engine.generate_weekly_report(user_id)
    
    return report.model_dump()


@api_router.get("/cognitive/load-types")
async def get_cognitive_load_types():
    """Get cognitive load type definitions"""
    return {
        "load_types": COGNITIVE_LOAD_TYPES,
        "sprint_schedule": SPRINT_SCHEDULE
    }


@api_router.post("/cognitive/classify-task")
async def classify_task(request: Request):
    """Classify a task's cognitive load"""
    body = await request.json()
    title = body.get("title", "")
    description = body.get("description", "")
    
    classification = classify_task_cognitive_load(title, description)
    load_info = COGNITIVE_LOAD_TYPES.get(classification, COGNITIVE_LOAD_TYPES["moderate"])
    
    return {
        "cognitive_load": classification,
        "load_info": load_info
    }


@api_router.get("/cognitive/burnout-risk")
async def get_burnout_risk(request: Request):
    """Analyze user's burnout risk based on recent patterns"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    detector = BurnoutDetector(db)
    burnout_data = await detector.analyze_burnout_risk(user_id)
    
    return burnout_data.model_dump()


@api_router.post("/cognitive/burnout-alert/send")
async def send_burnout_alert(request: Request):
    """Manually trigger burnout alert email (admin or self)"""
    user = await get_user_from_request(request)
    
    detector = BurnoutDetector(db)
    burnout_data = await detector.analyze_burnout_risk(user["user_id"])
    
    if burnout_data.risk_level in ["low"]:
        return {"sent": False, "message": "Burnout risk is low - no alert needed"}
    
    success = await detector.send_burnout_alert_email(user, burnout_data)
    
    return {
        "sent": success,
        "risk_level": burnout_data.risk_level,
        "risk_score": burnout_data.risk_score
    }


# ======
# AI FEATURES - Sprint Coach & Voice-to-Commitment
# ======

from emergentintegrations.llm.chat import LlmChat, UserMessage
import base64

EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY')

class AICoachRequest(BaseModel):
    """Request for AI Sprint Coach insights"""
    focus_area: Optional[str] = "general"  # general, productivity, scheduling, motivation

class VoiceCommitmentRequest(BaseModel):
    """Request for voice-to-commitment"""
    audio_base64: str  # Base64 encoded audio
    audio_format: str = "webm"  # webm, mp3, wav


@api_router.post("/ai/parse-tasks")
async def parse_tasks_from_text(request: Request):
    """Parse natural language text into structured tasks (for voice-to-commitment)"""
    auth_header = request.headers.get('Authorization')
    if not auth_header or not auth_header.startswith('Bearer '):
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    token = auth_header.split(' ')[1]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get('user_id')
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=401, detail="Invalid token")
    
    if not EMERGENT_LLM_KEY:
        raise HTTPException(status_code=500, detail="AI service not configured")
    
    body = await request.json()
    text_input = body.get("text", "")
    
    if not text_input:
        raise HTTPException(status_code=400, detail="No text provided")
    
    system_message = """You are an AI assistant for UpSprint.io, a productivity app based on 90-minute focus sprints.
Parse the user's natural language input and extract tasks/commitments.

For each task, determine:
1. title: Brief, actionable task name (max 50 chars)
2. description: Optional details
3. priority: "High", "Med", or "Low" (infer from urgency words like "urgent", "important", "asap")
4. sprint_slot: Suggested sprint (1-6) based on task type:
   - 1 (8:00 AM): Revenue generation, highest-value income work
   - 2 (9:30 AM): Creative work, deep thinking, strategy
   - 3 (11:00 AM): Revenue rhythm, follow-ups, meetings, calls
   - 4 (12:30 PM): Administrative tasks, emails, paperwork
   - 5 (2:00 PM): Field work, development, learning, light tasks
   - 6 (3:00 PM): Close loops, planning, review
5. scheduled_date: If user mentions a date (today, tomorrow, Monday, next week, Dec 15), return ISO date (YYYY-MM-DD)
6. scheduled_time: If user mentions a specific time (3pm, 15:00, morning), return 24hr format (HH:MM)
7. deadline: If user mentions "by", "before", or "due", extract as ISO date (YYYY-MM-DD)

Return ONLY valid JSON (no markdown, no explanation):
{"tasks": [{"title": "...", "description": "...", "priority": "...", "sprint_slot": N, "scheduled_date": "YYYY-MM-DD or null", "scheduled_time": "HH:MM or null", "deadline": "YYYY-MM-DD or null"}]}

If no clear tasks, return: {"tasks": [], "message": "Could not identify tasks"}"""
    
    # Get user's timezone for date parsing
    user = await db.users.find_one({"user_id": user_id}, {"_id": 0, "timezone": 1})
    user_timezone = user.get("timezone", "America/Chicago") if user else "America/Chicago"
    
    # Include current date context for AI
    from datetime import timedelta
    import pytz
    tz = pytz.timezone(user_timezone)
    now = datetime.now(tz)
    today_str = now.strftime("%A, %B %d, %Y")
    tomorrow_str = (now + timedelta(days=1)).strftime("%A, %B %d, %Y")
    
    enhanced_input = f"""Current date/time: {today_str} at {now.strftime('%I:%M %p')} ({user_timezone})
Tomorrow is: {tomorrow_str}

User input: {text_input}"""
    
    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"parse-{user_id}-{datetime.now().timestamp()}",
            system_message=system_message
        ).with_model("gemini", "gemini-2.5-flash")
        
        user_message = UserMessage(text=enhanced_input)
        
        response = await chat.send_message(user_message)
        
        # Try to parse the JSON response
        import json
        try:
            # Clean up response if it has markdown code blocks
            clean_response = response.strip()
            if clean_response.startswith("```"):
                clean_response = clean_response.split("```")[1]
                if clean_response.startswith("json"):
                    clean_response = clean_response[4:]
            clean_response = clean_response.strip()
            
            parsed = json.loads(clean_response)
            
            return {
                "success": True,
                "tasks": parsed.get("tasks", []),
                "message": parsed.get("message"),
                "raw_input": text_input
            }
        except json.JSONDecodeError:
            # If JSON parsing fails, return the raw response
            return {
                "success": True,
                "tasks": [],
                "message": response,
                "raw_input": text_input
            }
        
    except Exception as e:
        logger.error(f"Parse tasks error: {e}")
        raise HTTPException(status_code=500, detail=f"AI service error: {str(e)}")

# ===== END AI FEATURES =====

# ======
# 6-WEEK SPRINT INTEGRATION PROGRAM ENDPOINTS
# ======

# Weekly targets for the 6-week program
SPRINT_PROGRAM_WEEKLY_TARGETS = {
    1: 1,  # Week 1: 1 sprint/day
    2: 2,  # Week 2: 2 sprints/day
    3: 3,  # Week 3: 3 sprints/day
    4: 4,  # Week 4: 4 sprints/day
    5: 5,  # Week 5: 5 sprints/day
    6: 6,  # Week 6: 6 sprints/day (full capacity)
}

@api_router.get("/sprint-program/status")
async def get_sprint_program_status(request: Request):
    """Get user's current status in the 6-week sprint program"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Get or create program progress
    progress = await db.sprint_program_progress.find_one(
        {"user_id": user["user_id"]},
        {"_id": 0}
    )
    
    if not progress:
        return {
            "enrolled": False,
            "message": "Not enrolled in the 6-week sprint program"
        }
    
    # Calculate current week based on start date
    start_date = progress.get("program_start_date")
    if isinstance(start_date, str):
        start_date = datetime.fromisoformat(start_date.replace('Z', '+00:00'))
    
    days_since_start = (datetime.now(timezone.utc) - start_date).days
    calculated_week = min(6, max(1, (days_since_start // 7) + 1))
    
    # Update current week if program not completed
    if not progress.get("program_completed") and calculated_week != progress.get("current_week"):
        await db.sprint_program_progress.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"current_week": calculated_week, "sprints_target_today": SPRINT_PROGRAM_WEEKLY_TARGETS.get(calculated_week, 1)}}
        )
        progress["current_week"] = calculated_week
        progress["sprints_target_today"] = SPRINT_PROGRAM_WEEKLY_TARGETS.get(calculated_week, 1)
    
    # Get today's sprint count
    today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    today_end = today_start + timedelta(days=1)
    
    today_sprints = await db.sprint_logs.count_documents({
        "user_id": user["user_id"],
        "date": {"$gte": today_start.isoformat(), "$lt": today_end.isoformat()}
    })
    
    return {
        "enrolled": True,
        "current_week": progress.get("current_week", 1),
        "sprints_target_today": progress.get("sprints_target_today", 1),
        "sprints_completed_today": today_sprints,
        "preferred_sprint_duration": progress.get("preferred_sprint_duration", 75),
        "preferred_break_duration": progress.get("preferred_break_duration", 15),
        "total_sprints_completed": progress.get("total_sprints_completed", 0),
        "current_streak_days": progress.get("current_streak_days", 0),
        "longest_streak_days": progress.get("longest_streak_days", 0),
        "week_progress": progress.get("week_progress", {}),
        "program_completed": progress.get("program_completed", False),
        "program_start_date": progress.get("program_start_date"),
        "days_in_program": days_since_start,
        "days_until_next_week": 7 - (days_since_start % 7)
    }

@api_router.post("/sprint-program/enroll")
async def enroll_in_sprint_program(enrollment: dict, request: Request):
    """Enroll user in the 6-week sprint integration program"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Check if already enrolled
    existing = await db.sprint_program_progress.find_one({"user_id": user["user_id"]})
    if existing:
        return {
            "success": False,
            "message": "Already enrolled in the sprint program",
            "current_week": existing.get("current_week", 1)
        }
    
    # Create new program progress
    now = datetime.now(timezone.utc)
    progress = {
        "user_id": user["user_id"],
        "program_start_date": now.isoformat(),
        "current_week": 1,
        "preferred_sprint_duration": enrollment.get("preferred_sprint_duration", 75),
        "preferred_break_duration": enrollment.get("preferred_break_duration", 15),
        "sprints_target_today": 1,
        "total_sprints_completed": 0,
        "current_streak_days": 0,
        "longest_streak_days": 0,
        "last_sprint_date": None,
        "week_progress": {
            "week_1": {"target": 1, "days_completed": 0, "total_sprints": 0},
            "week_2": {"target": 2, "days_completed": 0, "total_sprints": 0},
            "week_3": {"target": 3, "days_completed": 0, "total_sprints": 0},
            "week_4": {"target": 4, "days_completed": 0, "total_sprints": 0},
            "week_5": {"target": 5, "days_completed": 0, "total_sprints": 0},
            "week_6": {"target": 6, "days_completed": 0, "total_sprints": 0},
        },
        "program_completed": False,
        "program_completed_date": None,
        "created_at": now.isoformat()
    }
    
    await db.sprint_program_progress.insert_one(progress)
    
    # Try to create calendar events for Week 1 (optional - don't fail if calendar not connected)
    calendar_events_created = False
    try:
        tokens = await db.google_tokens.find_one({"user_id": user["user_id"]}, {"_id": 0})
        if tokens and tokens.get("access_token"):
            # Schedule sprint events for the next 7 days (Week 1)
            # Default to 9 AM start time
            import httpx
            
            sprint_duration = progress["preferred_sprint_duration"]
            
            for day_offset in range(7):
                day = now + timedelta(days=day_offset)
                # Skip weekends for default scheduling
                if day.weekday() < 5:  # Monday = 0, Friday = 4
                    start_time = day.replace(hour=9, minute=0, second=0, microsecond=0)
                    end_time = start_time + timedelta(minutes=sprint_duration)
                    
                    event_body = {
                        "summary": f"🎯 Focus Sprint (Week 1)",
                    "description": f"UpSprint.io 6-Week Program - Week 1\nTarget: 1 sprint/day\nDuration: {sprint_duration} minutes\n\nFocus on building the habit!",
                        "start": {"dateTime": start_time.isoformat(), "timeZone": "UTC"},
                        "end": {"dateTime": end_time.isoformat(), "timeZone": "UTC"},
                        "colorId": "11",  # Red
                        "reminders": {
                            "useDefault": False,
                            "overrides": [
                                {"method": "popup", "minutes": 10}
                            ]
                        }
                    }
                    
                    async with httpx.AsyncClient() as client:
                        await client.post(
                            "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                            headers={
                                "Authorization": f"Bearer {tokens['access_token']}",
                                "Content-Type": "application/json"
                            },
                            json=event_body
                        )
            
            calendar_events_created = True
            logger.info(f"Created Week 1 calendar events for user {user['user_id']}")
    except Exception as e:
        logger.warning(f"Could not create calendar events: {e}")
    
    return {
        "success": True,
        "message": "Welcome to the 6-Week Sprint Integration Program!",
        "current_week": 1,
        "sprints_target_today": 1,
        "preferred_sprint_duration": progress["preferred_sprint_duration"],
        "preferred_break_duration": progress["preferred_break_duration"],
        "calendar_events_created": calendar_events_created
    }

@api_router.put("/sprint-program/preferences")
async def update_sprint_program_preferences(preferences: dict, request: Request):
    """Update user's sprint preferences"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    update_data = {}
    if "preferred_sprint_duration" in preferences:
        if preferences["preferred_sprint_duration"] in [20, 45, 60, 75, 90]:
            update_data["preferred_sprint_duration"] = preferences["preferred_sprint_duration"]
    
    if "preferred_break_duration" in preferences:
        if preferences["preferred_break_duration"] in [10, 15, 20]:
            update_data["preferred_break_duration"] = preferences["preferred_break_duration"]
    
    if not update_data:
        raise HTTPException(status_code=400, detail="No valid preferences provided")
    
    result = await db.sprint_program_progress.update_one(
        {"user_id": user["user_id"]},
        {"$set": update_data}
    )
    
    if result.matched_count == 0:
        raise HTTPException(status_code=404, detail="Not enrolled in sprint program")
    
    return {"success": True, "updated": update_data}

@api_router.post("/sprint-program/sync-calendar")
async def sync_sprint_program_to_calendar(request: Request):
    """Sync current week's sprints to Google Calendar"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Get program progress
    progress = await db.sprint_program_progress.find_one({"user_id": user["user_id"]})
    if not progress:
        raise HTTPException(status_code=404, detail="Not enrolled in sprint program")
    
    # Get Google tokens
    tokens = await db.google_tokens.find_one({"user_id": user["user_id"]}, {"_id": 0})
    if not tokens or not tokens.get("access_token"):
        raise HTTPException(status_code=400, detail="Google Calendar not connected")
    
    current_week = progress.get("current_week", 1)
    sprints_per_day = current_week  # Week 1 = 1 sprint, Week 2 = 2 sprints, etc.
    sprint_duration = progress.get("preferred_sprint_duration", 75)
    break_duration = progress.get("preferred_break_duration", 15)
    
    now = datetime.now(timezone.utc)
    events_created = 0
    
    # Schedule sprints for the next 7 days
    for day_offset in range(7):
        day = now + timedelta(days=day_offset)
        # Skip weekends
        if day.weekday() < 5:
            # Start at 9 AM
            base_time = day.replace(hour=9, minute=0, second=0, microsecond=0)
            
            for sprint_num in range(sprints_per_day):
                # Each sprint starts after previous sprint + break
                start_time = base_time + timedelta(minutes=(sprint_duration + break_duration) * sprint_num)
                end_time = start_time + timedelta(minutes=sprint_duration)
                
                event_body = {
                    "summary": f"🎯 Focus Sprint {sprint_num + 1} (Week {current_week})",
                    "description": f"UpSprint.io 6-Week Program - Week {current_week}\nTarget: {sprints_per_day} sprints/day\nSprint {sprint_num + 1} of {sprints_per_day}",
                    "start": {"dateTime": start_time.isoformat(), "timeZone": "UTC"},
                    "end": {"dateTime": end_time.isoformat(), "timeZone": "UTC"},
                    "colorId": "11",  # Red
                    "reminders": {
                        "useDefault": False,
                        "overrides": [{"method": "popup", "minutes": 5}]
                    }
                }
                
                try:
                    async with httpx.AsyncClient() as client:
                        response = await client.post(
                            "https://www.googleapis.com/calendar/v3/calendars/primary/events",
                            headers={
                                "Authorization": f"Bearer {tokens['access_token']}",
                                "Content-Type": "application/json"
                            },
                            json=event_body
                        )
                        if response.status_code in [200, 201]:
                            events_created += 1
                except Exception as e:
                    logger.warning(f"Failed to create calendar event: {e}")
    
    return {
        "success": True,
        "events_created": events_created,
        "week": current_week,
        "sprints_per_day": sprints_per_day
    }

@api_router.post("/sprint-program/record-sprint")
async def record_sprint_for_program(request: Request):
    """Record a completed sprint and get suggestion for next action"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    # Get program progress
    progress = await db.sprint_program_progress.find_one({"user_id": user["user_id"]})
    if not progress:
        return {
            "enrolled": False,
            "suggestion": {
                "message": "Great sprint! Want to join the 6-Week Sprint Program to build a consistent habit?",
                "suggestion_type": "enrollment_prompt",
                "show_next_sprint_prompt": False
            }
        }
    
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    today_end = today_start + timedelta(days=1)
    
    # Count today's sprints
    today_sprints = await db.sprint_logs.count_documents({
        "user_id": user["user_id"],
        "date": {"$gte": today_start.isoformat(), "$lt": today_end.isoformat()}
    })
    
    current_week = progress.get("current_week", 1)
    target_today = progress.get("sprints_target_today", 1)
    
    # Update streak
    last_sprint = progress.get("last_sprint_date")
    current_streak = progress.get("current_streak_days", 0)
    longest_streak = progress.get("longest_streak_days", 0)
    
    if last_sprint:
        if isinstance(last_sprint, str):
            last_sprint = datetime.fromisoformat(last_sprint.replace('Z', '+00:00'))
        days_diff = (now.date() - last_sprint.date()).days
        if days_diff == 0:
            # Same day, streak continues
            pass
        elif days_diff == 1:
            # Consecutive day
            current_streak += 1
        else:
            # Streak broken
            current_streak = 1
    else:
        current_streak = 1
    
    longest_streak = max(longest_streak, current_streak)
    
    # Update week progress
    week_key = f"week_{current_week}"
    week_progress = progress.get("week_progress", {})
    if week_key in week_progress:
        week_progress[week_key]["total_sprints"] = week_progress[week_key].get("total_sprints", 0) + 1
        if today_sprints >= target_today:
            week_progress[week_key]["days_completed"] = week_progress[week_key].get("days_completed", 0) + 1
    
    # Check if program completed (week 6 with consistent performance)
    program_completed = current_week >= 6 and week_progress.get("week_6", {}).get("days_completed", 0) >= 5
    
    # Update database
    await db.sprint_program_progress.update_one(
        {"user_id": user["user_id"]},
        {"$set": {
            "total_sprints_completed": progress.get("total_sprints_completed", 0) + 1,
            "current_streak_days": current_streak,
            "longest_streak_days": longest_streak,
            "last_sprint_date": now.isoformat(),
            "week_progress": week_progress,
            "program_completed": program_completed,
            "program_completed_date": now.isoformat() if program_completed else None
        }}
    )
    
    # Generate suggestion
    if today_sprints >= target_today:
        if today_sprints == target_today:
            suggestion = {
                "message": f"Amazing! You've hit your Week {current_week} goal of {target_today} sprint{'s' if target_today > 1 else ''} today! 🎉",
                "suggestion_type": "goal_complete",
                "show_next_sprint_prompt": True if today_sprints < 6 else False,
                "sprints_completed_today": today_sprints,
                "sprints_target_today": target_today,
                "week_number": current_week,
                "current_streak": current_streak
            }
        else:
            suggestion = {
                "message": f"Bonus sprint! You're exceeding your Week {current_week} goal. Keep up the momentum! 💪",
                "suggestion_type": "exceeding_goal",
                "show_next_sprint_prompt": True if today_sprints < 6 else False,
                "sprints_completed_today": today_sprints,
                "sprints_target_today": target_today,
                "week_number": current_week,
                "current_streak": current_streak
            }
    else:
        remaining = target_today - today_sprints
        suggestion = {
            "message": f"Great sprint! {remaining} more to hit your Week {current_week} goal. Ready for the next one?",
            "suggestion_type": "encouragement",
            "show_next_sprint_prompt": True,
            "sprints_completed_today": today_sprints,
            "sprints_target_today": target_today,
            "week_number": current_week,
            "current_streak": current_streak
        }
    
    if program_completed:
        suggestion = {
            "message": "🏆 CONGRATULATIONS! You've completed the 6-Week Sprint Integration Program! You're now a certified Ultradian Method© practitioner!",
            "suggestion_type": "program_complete",
            "show_next_sprint_prompt": True,
            "sprints_completed_today": today_sprints,
            "sprints_target_today": target_today,
            "week_number": current_week,
            "current_streak": current_streak,
            "program_completed": True
        }
    
    return {
        "enrolled": True,
        "suggestion": suggestion
    }

@api_router.delete("/sprint-program/reset")
async def reset_sprint_program(request: Request):
    """Reset user's sprint program progress (start over)"""
    user = await get_user_from_request(request)
    if not user:
        raise HTTPException(status_code=401, detail="Not authenticated")
    
    result = await db.sprint_program_progress.delete_one({"user_id": user["user_id"]})
    
    return {
        "success": True,
        "message": "Sprint program progress reset. You can enroll again anytime.",
        "deleted": result.deleted_count > 0
    }

# ======
async def root():
    return {"message": "UpSprint.io API v1.0", "status": "healthy"}

@api_router.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.now(timezone.utc).isoformat()}

@api_router.get("/sentry-test")
async def sentry_test(request: Request):
    """Test endpoint to verify Sentry is working - only for admins"""
    await verify_admin(request)
    sentry_sdk.capture_message("Sentry test message from Upsprint backend", level="info")
    return {"status": "ok", "message": "Test event sent to Sentry"}


@api_router.get("/health/db")
async def health_db_check():
    """Readiness probe: verifies MongoDB is reachable AND has a writable primary.

    A no-primary replica-set outage still serves reads from a secondary, so we
    force PRIMARY selection to detect write-impacting outages. Returns 200 only
    when a primary is available; 503 otherwise. Point an external uptime monitor
    at this endpoint to get alerted on outages. (`/api/health` stays a liveness
    check that never touches the DB, so process health checks don't flap during
    replica-set elections.)
    """
    import asyncio
    from pymongo import ReadPreference

    result = {
        "status": "ok",
        "read_ok": False,
        "primary_ok": False,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }

    # Any reachable node (read availability).
    try:
        await asyncio.wait_for(client.admin.command("ping"), timeout=3)
        result["read_ok"] = True
    except Exception:
        result["read_ok"] = False

    # Writable primary (the write-path health that actually matters).
    try:
        await asyncio.wait_for(
            client.admin.command("ping", read_preference=ReadPreference.PRIMARY),
            timeout=3,
        )
        result["primary_ok"] = True
    except Exception as exc:
        result["primary_ok"] = False
        maybe_alert_db_down(exc)

    if not result["primary_ok"]:
        result["status"] = "error"
        return JSONResponse(status_code=503, content=result)
    return result


@api_router.get("/admin/data-health")
async def admin_data_health(request: Request, limit: int = 10000):
    """Admin-only report of malformed/legacy records per registered collection."""
    user = await get_user_from_request(request)
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")

    collections = {}
    for coll_name, model in DATA_HEALTH_REGISTRY.items():
        docs = await db[coll_name].find({}, {"_id": 0}).limit(limit).to_list(limit)
        summary = summarize_health(model, docs)
        summary["scanned"] = len(docs)
        summary["capped"] = len(docs) >= limit
        collections[coll_name] = summary

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "collections": collections,
    }


@api_router.post("/admin/data-health/repair")
async def admin_data_health_repair(
    request: Request, collection: str, apply: bool = False, limit: int = 10000
):
    """Admin-only repair of recoverable records. Dry-run unless apply=true.

    A record is "recoverable" when a non-optional field was stored as null; the
    fix unsets those null fields so the schema default applies on read. Records
    missing a required field are reported as "broken" and never auto-modified.
    Every run (dry or applied) is recorded in the data_health_audit collection.
    """
    user = await get_user_from_request(request)
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")
    if collection not in DATA_HEALTH_REGISTRY:
        raise HTTPException(status_code=400, detail="Unknown collection")

    model = DATA_HEALTH_REGISTRY[collection]
    docs = await db[collection].find({}, {"_id": 0}).limit(limit).to_list(limit)

    plan = []
    broken = []
    for doc in docs:
        analysis = analyze_doc(model, doc)
        if analysis["status"] == "recoverable" and analysis["unset_fields"]:
            plan.append(analysis)
        elif analysis["status"] == "broken":
            broken.append({"id": analysis["id"], "fields": analysis["error_fields"]})

    repaired = 0
    if apply:
        for analysis in plan:
            # Guard: only fix if the fields are STILL null, so a concurrent edit
            # is never clobbered. No-match -> modified_count 0 (safe no-op).
            filt = {"id": analysis["id"]}
            for field in analysis["unset_fields"]:
                filt[field] = None
            res = await db[collection].update_one(
                filt, {"$unset": {field: "" for field in analysis["unset_fields"]}}
            )
            repaired += res.modified_count

    audit = {
        "id": str(uuid.uuid4()),
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "admin": user.get("email"),
        "collection": collection,
        "dry_run": not apply,
        "scanned": len(docs),
        "recoverable": len(plan),
        "repaired": repaired,
        "broken": len(broken),
        "repaired_ids": [a["id"] for a in plan][:200],
    }
    await db.data_health_audit.insert_one({**audit})

    return {
        "dry_run": not apply,
        "collection": collection,
        "scanned": len(docs),
        "capped": len(docs) >= limit,
        "recoverable_count": len(plan),
        "repaired_count": repaired,
        "broken_count": len(broken),
        "recoverable_sample": [
            {"id": a["id"], "fields": a["unset_fields"]} for a in plan[:50]
        ],
        "broken_sample": broken[:50],
    }


# ======
# ASSESSMENT QUIZ ENDPOINTS
# ======

@api_router.post("/assessment/save")
async def save_assessment(request: Request):
    """Save user's assessment quiz results"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    body = await request.json()
    
    assessment_data = {
        "user_id": user_id,
        "answers": body.get("answers", {}),
        "scores": body.get("scores", {}),
        "profile_type": body.get("profile_type"),
        "completed_at": body.get("completed_at", datetime.now(timezone.utc).isoformat()),
        "created_at": datetime.now(timezone.utc)
    }
    
    # Upsert - replace existing assessment
    await db.assessments.update_one(
        {"user_id": user_id},
        {"$set": assessment_data},
        upsert=True
    )
    
    # Also update user profile with profile type
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"assessment_profile": body.get("profile_type")}}
    )
    
    return {"success": True, "profile_type": body.get("profile_type")}


@api_router.get("/assessment/results")
async def get_assessment_results(request: Request):
    """Get user's assessment results"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    assessment = await db.assessments.find_one({"user_id": user_id}, {"_id": 0})
    
    if not assessment:
        return {"has_completed": False}
    
    return {
        "has_completed": True,
        **assessment
    }


# ======
# EXECUTION COMPARISON ENDPOINTS
# ======

@api_router.get("/stats/community-comparison")
async def get_community_comparison(request: Request):
    """Get community-wide stats for comparison (anonymous)"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    # Get all users with stats
    all_users = await db.users.find(
        {},
        {"_id": 0, "user_id": 1, "current_streak": 1, "completion_rate": 1, "total_sprints_completed": 1}
    ).to_list(10000)
    
    total_users = len(all_users)
    
    if total_users == 0:
        return {
            "community_stats": {
                "total_users": 0,
                "avg_completion_rate": 0,
                "avg_streak": 0,
                "max_streak": 0,
                "avg_weekly_sprints": 0,
                "max_weekly_sprints": 0,
                "total_sprints_today": 0
            },
            "user_rank": None
        }
    
    # Calculate community stats
    completion_rates = [u.get("completion_rate", 0) or 0 for u in all_users]
    streaks = [u.get("current_streak", 0) or 0 for u in all_users]
    
    avg_completion = round(sum(completion_rates) / total_users, 1) if total_users > 0 else 0
    avg_streak = round(sum(streaks) / total_users, 1) if total_users > 0 else 0
    max_streak = max(streaks) if streaks else 0
    
    # Count sprints completed today
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    sprints_today = await db.sprint_logs.count_documents({"date": today, "completed": True})
    
    # Get weekly sprints for users
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
    pipeline = [
        {"$match": {"date": {"$gte": week_ago}, "completed": True}},
        {"$group": {"_id": "$user_id", "count": {"$sum": 1}}}
    ]
    weekly_sprints_agg = await db.sprint_logs.aggregate(pipeline).to_list(10000)
    weekly_sprints_map = {item["_id"]: item["count"] for item in weekly_sprints_agg}
    
    weekly_counts = list(weekly_sprints_map.values())
    avg_weekly = round(sum(weekly_counts) / len(weekly_counts), 1) if weekly_counts else 0
    max_weekly = max(weekly_counts) if weekly_counts else 0
    
    # Calculate user's rank (percentile)
    current_user = next((u for u in all_users if u["user_id"] == user_id), None)
    user_completion = current_user.get("completion_rate", 0) or 0 if current_user else 0
    user_streak = current_user.get("current_streak", 0) or 0 if current_user else 0
    user_weekly = weekly_sprints_map.get(user_id, 0)
    
    # Calculate percentile (what % of users you're better than)
    users_below = sum(1 for u in all_users if (u.get("completion_rate", 0) or 0) < user_completion)
    percentile = round((users_below / total_users) * 100) if total_users > 0 else 0
    
    return {
        "community_stats": {
            "total_users": total_users,
            "avg_completion_rate": avg_completion,
            "avg_streak": avg_streak,
            "max_streak": max_streak,
            "avg_weekly_sprints": avg_weekly,
            "max_weekly_sprints": max_weekly,
            "total_sprints_today": sprints_today
        },
        "user_rank": {
            "percentile": percentile,
            "completion_rate": user_completion,
            "current_streak": user_streak,
            "weekly_sprints": user_weekly
        }
    }


@api_router.get("/stats/circle-comparison")
async def get_circle_comparison(request: Request):
    """Get circle member stats with names for comparison"""
    user = await get_user_from_request(request)
    user_id = user["user_id"]
    
    # Get user's circles
    memberships = await db.circle_memberships.find(
        {"user_id": user_id, "status": "active", "layer_managed": {"$ne": True}}
    ).to_list(10)
    
    if not memberships:
        return {"circles": []}
    
    circle_ids = [m["circle_id"] for m in memberships]
    circles = await db.circles.find(
        {"circle_id": {"$in": circle_ids}}
    ).to_list(10)
    
    # Get weekly sprint counts
    week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
    
    result = []
    for circle in circles:
        # Get all members of this circle
        circle_members = await db.circle_memberships.find(
            {"circle_id": circle["circle_id"], "status": "active"}
        ).to_list(100)
        
        member_ids = [m["user_id"] for m in circle_members]
        
        # Get member details
        members_data = await db.users.find(
            {"user_id": {"$in": member_ids}},
            {"_id": 0, "user_id": 1, "name": 1, "picture": 1, "current_streak": 1, "completion_rate": 1}
        ).to_list(100)
        
        # Get weekly sprints for each member
        weekly_pipeline = [
            {"$match": {"user_id": {"$in": member_ids}, "date": {"$gte": week_ago}, "completed": True}},
            {"$group": {"_id": "$user_id", "count": {"$sum": 1}}}
        ]
        weekly_sprints = await db.sprint_logs.aggregate(weekly_pipeline).to_list(100)
        weekly_map = {item["_id"]: item["count"] for item in weekly_sprints}
        
        # Build member list with stats
        members_list = []
        for m in members_data:
            members_list.append({
                "user_id": m["user_id"],
                "name": m.get("name", "Unknown"),
                "picture": m.get("picture"),
                "current_streak": m.get("current_streak", 0) or 0,
                "completion_rate": m.get("completion_rate", 0) or 0,
                "sprints_this_week": weekly_map.get(m["user_id"], 0)
            })
        
        # Sort by completion rate (descending)
        members_list.sort(key=lambda x: (x["completion_rate"], x["sprints_this_week"]), reverse=True)
        
        result.append({
            "circle_id": circle["circle_id"],
            "circle_name": circle.get("name", "Unnamed Circle"),
            "members": members_list
        })
    
    return {"circles": result}


# ======
# DEMO MODE ENDPOINTS
# ======

@api_router.get("/demo/status")
async def get_demo_status(request: Request):
    """Check if demo mode is active for the current user."""
    user = await get_user_from_request(request)
    return {"demo_mode": user.get("demo_mode", False)}

@api_router.post("/demo/generate")
async def generate_demo_data_endpoint(request: Request):
    """Generate 30 days of realistic demo data for the current user.

    ADMIN-ONLY: filling a paying customer's real account with 30 days of fake
    sprint history is a data-integrity bomb (it pollutes every stat and the
    activation metric). Only admins can generate demo data.
    """
    import random
    
    user = await get_user_from_request(request)
    if not (user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS):
        raise HTTPException(status_code=403, detail="Admin only")
    user_id = user["user_id"]
    user_name = user.get("name", "Demo User")
    
    now = datetime.now(timezone.utc)
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    
    # Clear existing demo data first
    await db.sprint_logs.delete_many({"user_id": user_id, "is_demo": True})
    await db.commitments.delete_many({"user_id": user_id, "is_demo": True})
    await db.activity_logs.delete_many({"user_id": user_id, "is_demo": True})
    
    TASK_TITLES = {
        "high": [
            "Finalize Series A pitch deck", "Review investor term sheet", "Close partnership deal",
            "Ship v2.0 release to production", "Prepare board meeting agenda", "Enterprise onboarding call",
            "Draft quarterly revenue projections", "Fix critical production bug", "Finalize Q2 hiring plan",
            "Complete SOC2 compliance checklist", "Negotiate cloud contract", "Product roadmap review",
        ],
        "medium": [
            "Design sprint retrospective", "Update API documentation", "Code review: payment integration",
            "Write blog post on productivity", "Analyze retention metrics", "CI/CD pipeline improvements",
            "Customer feedback report", "Team 1-on-1 meetings", "Update landing page copy",
            "Configure monitoring alerts", "Research competitor features", "Sprint planning for next cycle",
            "Database optimization", "Draft partnership emails", "Review QA test results",
        ],
        "low": [
            "Organize Notion workspace", "Clean up Slack channels", "Update LinkedIn profile",
            "Read industry research paper", "Archive old Figma files", "Update team wiki",
            "Review support tickets", "Bookkeeping - reconcile expenses", "Update status page",
        ]
    }
    
    DURATIONS = [45, 60, 75, 90]
    BREAK_DURATIONS = [10, 15, 20]
    
    sprint_logs = []
    commitments = []
    activity_logs = []
    total_sprints = 0
    current_streak = 0
    max_streak = 0
    
    for day_offset in range(30, -1, -1):
        day = today - timedelta(days=day_offset)
        weekday = day.weekday()
        
        if weekday < 5:
            if random.random() < 0.12:
                num_sprints = 0
            else:
                num_sprints = random.choices([3, 4, 5, 6], weights=[15, 35, 35, 15])[0]
        else:
            if random.random() < 0.3:
                num_sprints = 0
            else:
                num_sprints = random.choices([1, 2, 3], weights=[30, 50, 20])[0]
        
        if num_sprints > 0:
            current_streak += 1
            max_streak = max(max_streak, current_streak)
        else:
            current_streak = 0
        
        sprint_start_hour = random.choice([7, 8, 9])
        for sprint_num in range(1, num_sprints + 1):
            duration = random.choice(DURATIONS)
            start_time = day.replace(hour=sprint_start_hour, minute=random.randint(0, 15))
            end_time = start_time + timedelta(minutes=duration)
            
            sprint_logs.append({
                "log_id": str(uuid.uuid4()),
                "user_id": user_id,
                "sprint_number": sprint_num,
                "date": day.strftime("%Y-%m-%d"),
                "started_at": start_time.isoformat(),
                "completed": True,
                "completed_at": end_time.isoformat(),
                "duration_minutes": duration,
                "is_demo": True,
            })
            total_sprints += 1
            
            break_dur = random.choice(BREAK_DURATIONS)
            sprint_start_hour = end_time.hour
            if end_time.minute + break_dur >= 60:
                sprint_start_hour += 1
    
    # Completed tasks over 30 days
    for day_offset in range(30, 0, -1):
        day = today - timedelta(days=day_offset)
        for _ in range(random.randint(2, 5)):
            priority = random.choices(["high", "medium", "low"], weights=[25, 55, 20])[0]
            title = random.choice(TASK_TITLES[priority])
            duration = random.choice([15, 25, 35, 45, 60, 75, 90])
            started_at = day.replace(hour=random.randint(8, 17), minute=random.randint(0, 59))
            completed_at = started_at + timedelta(minutes=duration)
            
            commitments.append({
                "id": str(uuid.uuid4()),
                "user_id": user_id,
                "title": title,
                "description": "",
                "priority": priority,
                "due": "Today",
                "completed": True,
                "cognitive_load": random.choice(["light", "moderate", "deep"]),
                "sprint_slot": random.randint(1, 6),
                "estimated_minutes": random.choice([30, 45, 60, 90]),
                "google_task_id": None,
                "created_at": (started_at - timedelta(hours=random.randint(1, 12))).isoformat(),
                "updated_at": completed_at.isoformat(),
                "completed_at": completed_at.isoformat(),
                "started_at": started_at.isoformat(),
                "duration_minutes": duration,
                "status": "completed",
                "is_demo": True,
            })
    
    # Active tasks for today
    active_titles = [
        "Prepare investor demo walkthrough", "Review v2.1 feature specs",
        "Draft investor email updates", "Finalize partnership agreement",
        "Code review: messaging feature", "Update product roadmap for Q2",
    ]
    for i, title in enumerate(active_titles):
        priority = ["high", "high", "medium", "high", "medium", "medium"][i]
        commitments.append({
            "id": str(uuid.uuid4()),
            "user_id": user_id,
            "title": title,
            "description": "",
            "priority": priority,
            "due": "Today",
            "completed": False,
            "cognitive_load": random.choice(["light", "moderate", "deep"]),
            "sprint_slot": i + 1,
            "estimated_minutes": random.choice([45, 60, 75, 90]),
            "google_task_id": None,
            "created_at": (now - timedelta(hours=random.randint(1, 6))).isoformat(),
            "updated_at": now.isoformat(),
            "completed_at": None,
            "started_at": None,
            "duration_minutes": None,
            "status": None,
            "is_demo": True,
        })
    
    # Activity logs
    for day_offset in range(30, 0, -1):
        day = today - timedelta(days=day_offset)
        for _ in range(random.randint(2, 6)):
            activity_logs.append({
                "activity_id": str(uuid.uuid4()),
                "user_id": user_id,
                "type": random.choice(["sprint_completed", "task_completed", "circle_joined", "streak_milestone"]),
                "description": "Completed a focus sprint",
                "created_at": day.replace(hour=random.randint(8, 20), minute=random.randint(0, 59)).isoformat(),
                "is_demo": True,
            })
    
    # Insert all data
    if sprint_logs:
        await db.sprint_logs.insert_many(sprint_logs)
    if commitments:
        await db.commitments.insert_many(commitments)
    if activity_logs:
        await db.activity_logs.insert_many(activity_logs)
    
    completed_count = len([c for c in commitments if c["completed"]])
    total_focus = sum(s["duration_minutes"] for s in sprint_logs)
    
    # Update user with demo mode flag and stats
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {
            "demo_mode": True,
            "total_sprints": total_sprints,
            "current_streak": current_streak,
            "max_streak": max_streak,
            "total_focus_minutes": total_focus,
            "avg_sprint_duration": round(total_focus / len(sprint_logs), 1) if sprint_logs else 0,
        }}
    )
    
    return {
        "success": True,
        "demo_mode": True,
        "stats": {
            "sprints": total_sprints,
            "tasks_completed": completed_count,
            "tasks_active": len(commitments) - completed_count,
            "current_streak": current_streak,
            "max_streak": max_streak,
            "total_focus_minutes": total_focus,
        }
    }


@api_router.post("/demo/clear")
async def clear_demo_data_endpoint(request: Request):
    """Clear all demo data for the current user."""
    user = await get_user_from_request(request)
    # Admin-only: mirror the generate endpoint's gate.
    if not (user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS):
        raise HTTPException(status_code=403, detail="Admin access required")
    user_id = user["user_id"]
    
    # Remove demo-flagged data
    sprints_deleted = await db.sprint_logs.delete_many({"user_id": user_id, "is_demo": True})
    commits_deleted = await db.commitments.delete_many({"user_id": user_id, "is_demo": True})
    activity_deleted = await db.activity_logs.delete_many({"user_id": user_id, "is_demo": True})
    
    # Recalculate real stats from non-demo data
    real_sprints = await db.sprint_logs.count_documents({"user_id": user_id})
    real_focus_pipeline = [
        {"$match": {"user_id": user_id}},
        {"$group": {"_id": None, "total": {"$sum": "$duration_minutes"}}}
    ]
    real_focus_result = await db.sprint_logs.aggregate(real_focus_pipeline).to_list(length=1)
    real_focus = real_focus_result[0]["total"] if real_focus_result else 0
    
    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {
            "demo_mode": False,
            "total_sprints": real_sprints,
            "total_focus_minutes": real_focus,
            "avg_sprint_duration": round(real_focus / real_sprints, 1) if real_sprints > 0 else 0,
        }}
    )
    
    return {
        "success": True,
        "demo_mode": False,
        "cleared": {
            "sprints": sprints_deleted.deleted_count,
            "commitments": commits_deleted.deleted_count,
            "activity_logs": activity_deleted.deleted_count,
        }
    }


# ======
# RESEND EMAIL DELIVERY WEBHOOK + STATS
# ======
# Resend signs delivery webhooks with Svix. We verify the signature, then store
# each event (sent/delivered/bounced/complained/opened/clicked) keyed by the
# Svix message id. Svix delivers at-least-once, so storage is an idempotent
# upsert on svix_id. An admin-only endpoint aggregates events into per-broadcast
# delivery stats so we don't depend on the Resend dashboard.

@api_router.post("/webhooks/resend")
async def resend_email_webhook(request: Request):
    """Receive and store Resend (Svix-signed) email delivery events."""
    import hmac as _hmac, hashlib as _hashlib, base64 as _b64, json as _json

    body = await request.body()  # raw bytes are required for signature verification

    svix_id = request.headers.get("svix-id") or request.headers.get("webhook-id")
    svix_ts = request.headers.get("svix-timestamp") or request.headers.get("webhook-timestamp")
    svix_sig = request.headers.get("svix-signature") or request.headers.get("webhook-signature")

    secret = os.environ.get("RESEND_WEBHOOK_SECRET")
    verified = False

    if secret:
        if not (svix_id and svix_ts and svix_sig):
            raise HTTPException(status_code=400, detail="Missing signature headers")
        try:
            raw_secret = secret.split("_", 1)[1] if secret.startswith("whsec_") else secret
            key_bytes = _b64.b64decode(raw_secret)
            signed = f"{svix_id}.{svix_ts}.{body.decode('utf-8')}".encode("utf-8")
            expected = _b64.b64encode(
                _hmac.new(key_bytes, signed, _hashlib.sha256).digest()
            ).decode()
            # svix-signature is a space-separated list of "v1,<sig>" tokens.
            ok = False
            for token in svix_sig.split(" "):
                candidate = token.split(",", 1)[1] if "," in token else token
                if _hmac.compare_digest(candidate, expected):
                    ok = True
                    break
            if not ok:
                logger.warning("Resend webhook: signature mismatch")
                raise HTTPException(status_code=400, detail="Invalid signature")
            verified = True
        except HTTPException:
            raise
        except Exception as e:
            logger.error(f"Resend webhook: verification error: {e}")
            raise HTTPException(status_code=400, detail="Invalid signature")
    else:
        # No signing secret configured. Allow only in development (where the
        # endpoint isn't publicly registered anyway); fail closed in production.
        _build_dir = os.path.abspath(
            os.path.join(os.path.dirname(__file__), "..", "frontend", "build")
        )
        if os.path.isdir(_build_dir) or os.environ.get("REPLIT_DEPLOYMENT"):
            logger.error("Resend webhook: RESEND_WEBHOOK_SECRET not configured (prod)")
            raise HTTPException(status_code=503, detail="Webhook secret not configured")
        logger.warning("Resend webhook: no secret set — accepting unverified event (dev only)")

    try:
        payload = _json.loads(body.decode("utf-8"))
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid JSON")

    data = payload.get("data", {}) or {}
    event_type = payload.get("type")
    doc = {
        "svix_id": svix_id,
        "type": event_type,
        "email_id": data.get("email_id"),
        "broadcast_id": data.get("broadcast_id"),
        "to": data.get("to"),
        "subject": data.get("subject"),
        "event_created_at": payload.get("created_at") or data.get("created_at"),
        "received_at": datetime.now(timezone.utc).isoformat(),
        "verified": verified,
        "raw": payload,
    }

    try:
        if svix_id:
            # Idempotent: a re-delivered event (same Svix id) is a no-op.
            await db.email_events.update_one(
                {"svix_id": svix_id},
                {"$setOnInsert": doc},
                upsert=True,
            )
        else:
            await db.email_events.insert_one(doc)
    except Exception as e:
        # Unique-index race on a duplicate we already stored: treat as success.
        if "duplicate key" in str(e).lower():
            return {"status": "ok", "duplicate": True}
        logger.error(f"Resend webhook: failed to store event type={event_type}: {e}")
        raise HTTPException(status_code=500, detail="storage error")

    logger.info(f"Resend webhook stored: type={event_type} broadcast={doc['broadcast_id']}")
    return {"status": "ok"}


@api_router.get("/admin/email-stats")
async def admin_email_stats(request: Request, broadcast_id: str = None):
    """Admin-only: aggregate stored Resend delivery events into stats.

    Pass ?broadcast_id=<id> to scope to one broadcast, or omit for all events.
    Returns total event count and unique-recipient count per event type.
    """
    user = await get_user_from_request(request)
    is_admin = user.get("is_admin", False) or user.get("email") in ADMIN_EMAILS
    if not is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")

    match = {"broadcast_id": broadcast_id} if broadcast_id else {}
    pipeline = [
        {"$match": match},
        {"$group": {
            "_id": "$type",
            "total": {"$sum": 1},
            "unique_emails": {"$addToSet": "$email_id"},
        }},
    ]
    rows = await db.email_events.aggregate(pipeline).to_list(length=100)

    by_type = {}
    for r in rows:
        uniq = [e for e in (r.get("unique_emails") or []) if e]
        by_type[r["_id"] or "unknown"] = {"total": r["total"], "unique": len(uniq)}

    return {
        "broadcast_id": broadcast_id,
        "events_recorded": sum(v["total"] for v in by_type.values()),
        "by_type": by_type,
    }


@api_router.get("/subscription/details")
async def get_subscription_details(request: Request):
    """Return the authenticated user's real subscription + billing data.

    Resolves live Stripe data for paying members: plan name/price/interval,
    status, renewal date, next charge amount, payment method, cancel-at-period-end,
    and the last ~10 invoices. Users without a Stripe subscription (trialing /
    free / team members) receive a graceful shape:
        { has_subscription: false, tier, status, trial_expires_at }

    Fail-safe: any Stripe error degrades to the graceful shape rather than 5xx.
    """
    import stripe

    user = await get_user_from_request(request)

    tier = user.get("subscription_tier", "free")
    status = user.get("subscription_status", "active")
    trial_expires_at = user.get("trial_expires_at")

    graceful = {
        "has_subscription": False,
        "tier": tier,
        "status": status,
        "trial_expires_at": trial_expires_at,
    }

    customer_id = user.get("stripe_customer_id")
    subscription_id = user.get("stripe_subscription_id")
    if not customer_id:
        return graceful

    api_key = os.environ.get("STRIPE_API_KEY")
    if not api_key:
        return graceful
    stripe.api_key = api_key

    try:
        # Resolve the active subscription. Prefer the stored id; otherwise list.
        sub = None
        if subscription_id:
            try:
                sub = (await stripe.Subscription.retrieve_async(
                    subscription_id,
                    expand=["default_payment_method", "items.data.price"],
                ))
            except Exception as e:
                logger.warning(f"subscription/details retrieve failed: {e}")
                sub = None
        if sub is None:
            try:
                subs = (await stripe.Subscription.list_async(
                    customer=customer_id,
                    status="all",
                    limit=10,
                    expand=["data.default_payment_method", "data.items.data.price"],
                ))
                sub_list = _sobj(subs).get("data", []) or []
                # Prefer an active/trialing/past_due subscription over canceled ones.
                priority = {"active": 0, "trialing": 1, "past_due": 2, "unpaid": 3}
                sub_list = sorted(
                    sub_list, key=lambda s: priority.get(_sobj(s).get("status"), 9)
                )
                sub = sub_list[0] if sub_list else None
            except Exception as e:
                logger.warning(f"subscription/details list failed: {e}")
                sub = None

        if sub is None:
            return graceful

        s = _sobj(sub)

        # Resolve plan / price / interval from the first subscription item price.
        items = _sobj(s.get("items")).get("data", []) or []
        price = _sobj(items[0]).get("price", {}) if items else {}
        price = _sobj(price)
        recurring = _sobj(price.get("recurring"))
        interval = recurring.get("interval")  # 'month' | 'year' | None
        unit_amount = price.get("unit_amount")  # cents
        currency = price.get("currency", "usd")
        lookup_key = price.get("lookup_key")
        product_name = None
        product = price.get("product")
        if isinstance(product, str):
            try:
                product_name = _sobj((await stripe.Product.retrieve_async(product))).get("name")
            except Exception:
                product_name = None
        else:
            product_name = _sobj(product).get("name")
        plan_name = (
            product_name
            or price.get("nickname")
            or lookup_key
            or user.get("subscription_tier", "UpSprint.io")
        )

        # Payment method (brand + last4).
        pm = _sobj(s.get("default_payment_method"))
        card = _sobj(pm.get("card"))
        payment_method = None
        if card:
            payment_method = {
                "brand": card.get("brand"),
                "last4": card.get("last4"),
                "exp_month": card.get("exp_month"),
                "exp_year": card.get("exp_year"),
            }

        from services.stripe_payloads import subscription_period_end
        current_period_end = subscription_period_end(s)
        current_period_end_iso = None
        if current_period_end:
            try:
                current_period_end_iso = datetime.fromtimestamp(
                    current_period_end, tz=timezone.utc
                ).isoformat()
            except Exception:
                current_period_end_iso = None

        # Recent billing history (last ~10 invoices).
        invoices = []
        try:
            inv_list = (await stripe.Invoice.list_async(customer=customer_id, limit=10))
            for inv in _sobj(inv_list).get("data", []) or []:
                iv = _sobj(inv)
                created = iv.get("created")
                created_iso = None
                if created:
                    try:
                        created_iso = datetime.fromtimestamp(
                            created, tz=timezone.utc
                        ).isoformat()
                    except Exception:
                        created_iso = None
                invoices.append({
                    "id": iv.get("id"),
                    "date": created_iso,
                    "amount": iv.get("amount_paid")
                    if iv.get("amount_paid") is not None
                    else iv.get("amount_due"),
                    "currency": iv.get("currency", currency),
                    "status": iv.get("status"),
                    "hosted_invoice_url": iv.get("hosted_invoice_url"),
                })
        except Exception as e:
            logger.warning(f"subscription/details invoices failed: {e}")

        return {
            "has_subscription": True,
            "tier": tier,
            "status": s.get("status", status),
            "plan_name": plan_name,
            "price_amount": unit_amount,
            "currency": currency,
            "interval": interval,
            "lookup_key": lookup_key,
            "current_period_end": current_period_end_iso,
            "next_charge_amount": unit_amount,
            "cancel_at_period_end": bool(s.get("cancel_at_period_end")),
            "payment_method": payment_method,
            "trial_expires_at": trial_expires_at,
            "invoices": invoices,
        }
    except Exception as e:
        logger.error(f"subscription/details unexpected error: {e}")
        return graceful
