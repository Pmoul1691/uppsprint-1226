"""OAuth 2.1 and Streamable HTTP MCP adapter for UpSprint.

This module intentionally does not import ``server``.  Browser authentication
is verified with the shared JWT settings and database directly.
"""
from __future__ import annotations
import base64, hashlib, html, json, secrets, urllib.parse, uuid, os
from datetime import datetime, timedelta, timezone
from typing import Any
import jwt
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse
from db import db
from models import Commitment, CommitmentCreate

router = APIRouter(tags=["mcp"])
RESOURCE = "/api/mcp"
ACCESS_LIFE = timedelta(minutes=15)
REFRESH_LIFE = timedelta(days=30)
ROTATION_GRACE = timedelta(seconds=3)
READ, WRITE = "mcp:read", "mcp:write"
PUBLIC_ORIGIN = os.environ.get("PUBLIC_URL", "").rstrip("/")

def now(): return datetime.now(timezone.utc)
def expired(value):
    if not value: return False
    if value.tzinfo is None: value=value.replace(tzinfo=timezone.utc)
    return value <= now()
def h(v): return hashlib.sha256(v.encode()).hexdigest()
def pkce(v): return base64.urlsafe_b64encode(hashlib.sha256(v.encode()).digest()).rstrip(b"=").decode()
def pkce_value_ok(v):
    return isinstance(v, str) and 43 <= len(v) <= 128 and all(c.isalnum() or c in "-._~" for c in v)
def base(request):
    if PUBLIC_ORIGIN: return PUBLIC_ORIGIN
    if os.environ.get("REPLIT_DEPLOYMENT") and (request.url.scheme != "https" or request.url.hostname not in {"upsprint.io", "www.upsprint.io"}):
        raise HTTPException(503, "MCP public origin is not configured")
    return f"{request.url.scheme}://{request.url.netloc}"
def dev(request): return request.url.hostname in {"localhost","127.0.0.1","testserver"} or not __import__("os").environ.get("REPLIT_DEPLOYMENT")

async def normal_user(request: Request):
    auth = request.headers.get("authorization","")
    if not auth.startswith("Bearer "): raise HTTPException(401, "UpSprint bearer JWT required")
    try:
        secret = os.environ["JWT_SECRET"]
        if not secret: raise HTTPException(401, "UpSprint authentication is unavailable")
        payload = jwt.decode(auth[7:], secret, algorithms=["HS256"])
    except Exception: raise HTTPException(401, "Invalid UpSprint bearer JWT")
    user = await db.users.find_one({"user_id":payload.get("user_id")},{"_id":0})
    if not user: raise HTTPException(401, "User not found")
    return user

async def mcp_user(request: Request):
    auth=request.headers.get("authorization","")
    if not auth.startswith("Bearer "):
        raise HTTPException(401,"MCP sign-in required",headers={"WWW-Authenticate":f'Bearer resource_metadata="{base(request)}/.well-known/oauth-protected-resource/api/mcp"'})
    raw=auth[7:]
    d=await db.mcp_tokens.find_one({"token_hash":h(raw),"kind":"access"})
    if not d or d.get("audience")!=RESOURCE or d.get("revoked_at") or expired(d.get("expires_at")):
        raise HTTPException(401,"MCP token expired or revoked; sign in again",headers={"WWW-Authenticate":f'Bearer resource_metadata="{base(request)}/.well-known/oauth-protected-resource/api/mcp"'})
    u=await db.users.find_one({"user_id":d["user_id"]},{"_id":0})
    if not u: raise HTTPException(401,"User not found")
    stamp=now()
    await db.mcp_tokens.update_one({"_id":d["_id"]},{"$set":{"last_used_at":stamp}})
    await db.mcp_grants.update_one({"grant_id":d.get("grant_id")},{"$set":{"last_used_at":stamp}})
    return u,d

async def audit(uid, tool, records=None, changed=None, success=True, error=None, client_id=None, grant_id=None, **extra):
    await db.mcp_audit_logs.insert_one({"audit_id":uuid.uuid4().hex,"user_id":uid,"tool":tool,
        "record_ids":records or [],"changed_record_ids":changed or [],"success":success,
        "error":error,"client_id":client_id,"grant_id":grant_id,"created_at":now(),**extra})

def token_doc(value, kind, **kw): return {"token_hash":h(value),"kind":kind,"created_at":now(),**kw}

def commitment_dto(row):
    return {k: row[k] for k in ("title", "description", "priority", "due", "scheduled_date", "sprint_slot", "completed") if k in row} | {"commitment_id": str(row["id"])}
def objective_dto(row):
    return {k: row[k] for k in ("title", "date", "status", "urgency") if k in row} | {"objective_id": str(row["objective_id"])}
def plan_dto(row):
    return None if not row else {k: row[k] for k in ("plan_id", "name", "status") if k in row}
def oauth_error(error, description, status=400):
    return JSONResponse({"error": error, "error_description": description}, status_code=status,
                        headers={"Cache-Control": "no-store"})

def _cursor(value):
    """Encode pagination state without exposing ids or query details."""
    if value is None:
        return None
    return base64.urlsafe_b64encode(json.dumps({"offset": int(value)}, separators=(",", ":")).encode()).rstrip(b"=").decode()

def _offset(value):
    if not value:
        return 0
    try:
        raw = base64.urlsafe_b64decode(str(value) + "=" * (-len(str(value)) % 4))
        offset = int(json.loads(raw)["offset"])
        if offset < 0:
            raise ValueError
        return offset
    except Exception:
        raise ValueError("invalid cursor")

def _page_args(args):
    try:
        limit = int(args.get("limit", 20))
    except (TypeError, ValueError):
        raise ValueError("limit must be an integer between 1 and 50")
    if not 1 <= limit <= 50:
        raise ValueError("limit must be between 1 and 50")
    return limit, _offset(args.get("cursor"))

def _callback_uri_valid(uri, request):
    """Only absolute HTTPS callbacks (or development loopback HTTP) are safe."""
    if not isinstance(uri, str) or len(uri) > 2048 or any(c.isspace() for c in uri):
        return False
    try:
        p = urllib.parse.urlsplit(uri)
    except ValueError:
        return False
    if not p.scheme or not p.netloc or p.fragment or p.username or p.password:
        return False
    if p.scheme == "https":
        return bool(p.hostname)
    if p.scheme != "http" or not dev(request):
        return False
    return p.hostname in {"localhost", "127.0.0.1", "::1"}

TOOLS=[
 {"name":"list_commitments","title":"List commitments","description":"List your commitments.","annotations":{"readOnlyHint":True,"destructiveHint":False,"idempotentHint":True,"openWorldHint":False},"inputSchema":{"type":"object","properties":{"status":{"type":"string","enum":["pending","completed"]},"priority":{"type":"string","enum":["High","Med","Low"]},"due":{"type":"string"},"scheduled_date":{"type":"string","format":"date"},"limit":{"type":"integer","minimum":1,"maximum":50,"default":20},"cursor":{"type":"string"}}}},
 {"name":"get_today_plan","title":"Get today's plan","description":"Read today's plan action and incomplete commitments.","annotations":{"readOnlyHint":True,"destructiveHint":False,"idempotentHint":True,"openWorldHint":False},"inputSchema":{"type":"object","properties":{"limit":{"type":"integer","minimum":1,"maximum":50,"default":20},"cursor":{"type":"string"}}}},
 {"name":"list_sprint_plan_objectives","title":"List sprint objectives","description":"List your sprint-plan objectives.","annotations":{"readOnlyHint":True,"destructiveHint":False,"idempotentHint":True,"openWorldHint":False},"inputSchema":{"type":"object","properties":{"status":{"type":"string"},"urgency":{"type":"string","enum":["High","Medium","Low"]},"limit":{"type":"integer","minimum":1,"maximum":50,"default":20},"cursor":{"type":"string"}}}},
 {"name":"create_commitment","title":"Create commitment","description":"Create a commitment. Supply an idempotency_key to safely retry this operation.","annotations":{"readOnlyHint":False,"destructiveHint":False,"idempotentHint":False,"openWorldHint":True},"inputSchema":{"type":"object","required":["title"],"properties":{"title":{"type":"string","maxLength":200},"description":{"type":"string","maxLength":5000},"priority":{"type":"string","enum":["High","Med","Low"]},"due":{"type":"string"},"scheduled_date":{"type":"string","format":"date"},"idempotency_key":{"type":"string","minLength":1,"maxLength":200}}}},
 {"name":"update_commitment","title":"Update commitment","description":"Update a commitment.","annotations":{"readOnlyHint":False,"destructiveHint":False,"idempotentHint":True,"openWorldHint":True},"inputSchema":{"type":"object","required":["commitment_id"],"properties":{"commitment_id":{"type":"string"},"title":{"type":"string","maxLength":200},"description":{"type":"string","maxLength":5000},"priority":{"type":"string","enum":["High","Med","Low"]},"due":{"type":"string"},"scheduled_date":{"type":"string","format":"date"}}}},
 {"name":"complete_commitment","title":"Complete commitment","description":"Complete a commitment.","annotations":{"readOnlyHint":False,"destructiveHint":False,"idempotentHint":True,"openWorldHint":True},"inputSchema":{"type":"object","required":["commitment_id"],"properties":{"commitment_id":{"type":"string"}}}},
]

def date_ok(v):
    if v is None:return
    try: datetime.strptime(v,"%Y-%m-%d")
    except Exception: raise ValueError("date must be YYYY-MM-DD")

async def call(user,name,a, context=None):
    uid=user["user_id"]; ids=[]; changed=[]
    context=context or {}
    log=lambda *args, **kw: audit(*args, **kw, client_id=context.get("client_id"), grant_id=context.get("grant_id"))
    if name=="list_commitments":
        limit, offset = _page_args(a)
        q={"user_id":uid}
        if a.get("status"): q["completed"]=a["status"]=="completed"
        if a.get("priority"): q["priority"]=a["priority"]
        if a.get("due"): q["due"]=a["due"]
        if a.get("scheduled_date"): date_ok(a["scheduled_date"]);q["scheduled_date"]=a["scheduled_date"]
        cursor=db.commitments.aggregate([
            {"$match": q},
            {"$addFields": {"_mcp_priority_rank": {"$switch": {
                "branches": [
                    {"case": {"$eq": ["$priority", "High"]}, "then": 0},
                    {"case": {"$eq": ["$priority", "Med"]}, "then": 1},
                    {"case": {"$eq": ["$priority", "Low"]}, "then": 2},
                ], "default": 99,
            }}}},
            {"$sort": {"_mcp_priority_rank": 1, "due": 1, "scheduled_date": 1, "id": 1}},
            {"$skip": offset}, {"$limit": limit + 1},
            {"$project": {"_id": 0, "_mcp_priority_rank": 0}},
        ])
        rows=await cursor.to_list(length=limit+1)
        page=rows[:limit]; ids=[str(x["id"]) for x in page]; await log(uid,name,ids)
        return {"commitments":[commitment_dto(x) for x in page], "next_cursor":_cursor(offset+limit) if len(rows)>limit else None}
    if name=="get_today_plan":
        limit, offset = _page_args(a)
        today=now().date().isoformat()
        plan=await db.operating_plans.find_one({"user_id":uid,"status":"active"},{"_id":0},sort=[("created_at",-1)])
        rows=await db.commitments.find({"user_id":uid,"completed":{"$ne":True},"$or":[{"scheduled_date":today},{"due":"Today"}]},{"_id":0}).sort([("sprint_slot",1),("id",1)]).skip(offset).limit(limit+1).to_list(length=limit+1)
        has_more=len(rows)>limit; rows=rows[:limit]
        groups={}
        for x in rows: groups.setdefault(str(x.get("sprint_slot",4)),[]).append(x)
        safe_groups={k:[commitment_dto(x) for x in v] for k,v in groups.items()}
        await log(uid,name,[str(x["id"]) for x in rows]); return {"plan":plan_dto(plan),"daily_action":(plan or {}).get("targets",{}).get("daily_action"),"commitments_by_sprint_slot":safe_groups,"next_cursor":_cursor(offset+limit) if has_more else None}
    if name=="list_sprint_plan_objectives":
        limit, offset = _page_args(a)
        q={"user_id":uid}
        for k in ("status","urgency"):
            if a.get(k):q[k]=a[k]
        rows=await db.sprint_plan_objectives.find(q,{"_id":0}).sort([("date",1),("objective_id",1)]).skip(offset).limit(limit+1).to_list(length=limit+1)
        has_more=len(rows)>limit; rows=rows[:limit]
        await log(uid,name,[str(x.get("objective_id")) for x in rows]);return {"objectives":[objective_dto(x) for x in rows],"next_cursor":_cursor(offset+limit) if has_more else None}
    cid=str(a.get("commitment_id") or "")
    if name=="create_commitment":
        title=str(a.get("title","")).strip()
        if not title or len(title)>200:raise ValueError("title is required and must be <= 200 characters")
        if a.get("priority") and a["priority"] not in {"High","Med","Low"}:raise ValueError("invalid priority")
        date_ok(a.get("scheduled_date"))
        idempotency_key=a.get("idempotency_key")
        if idempotency_key is not None:
            if not isinstance(idempotency_key,str) or not idempotency_key.strip() or len(idempotency_key)>200:
                raise ValueError("idempotency_key must contain 1 to 200 non-whitespace characters")
        else:
            rpc_request_id=context.get("jsonrpc_request_id")
            if isinstance(rpc_request_id,(str,int)) and not isinstance(rpc_request_id,bool):
                idempotency_key="mcp-rpc:"+h(json.dumps([uid,rpc_request_id],separators=(",",":"),ensure_ascii=False))
        allowed={"title","description","priority","due","scheduled_date"}
        vals={k:v for k,v in a.items() if k in allowed}
        if idempotency_key is not None:vals["idempotency_key"]=idempotency_key
        create_payload=CommitmentCreate(**vals)
        c=Commitment(user_id=uid,**create_payload.model_dump()); d=c.model_dump()
        d["created_at"]=now().isoformat();d["updated_at"]=now().isoformat()
        from services.commitment_allowance import create_commitment
        existing=await db.commitments.find_one({"user_id":uid,"id":d["id"]},{"_id":0})
        created=False
        if existing:
            if not _same_create_payload(existing,d):
                raise ValueError("idempotency_key was already used for a different commitment payload")
            d=existing
        else:
            created=await create_commitment(user, d, db)
            existing=await db.commitments.find_one({"user_id":uid,"id":d["id"]},{"_id":0})
            if existing:
                if not _same_create_payload(existing,d):
                    raise ValueError("idempotency_key was already used for a different commitment payload")
                d=existing
        cid=d["id"]
        google_sync_scheduled=False
        if created:
            try:
                from services.google_tasks_sync import schedule_push_change
                schedule_push_change(uid,cid,"create",user=user)
                google_sync_scheduled=True
            except Exception: pass
        changed=[cid];await log(uid,name,[cid],changed);return commitment_dto(d) | {"google_sync_scheduled":google_sync_scheduled}
    if name in {"update_commitment","complete_commitment"}:
        if not cid:raise ValueError("commitment_id is required")
        if name=="complete_commitment": vals={"completed":True,"completed_at":now().isoformat()}
        else:
            allowed={"title","description","priority","due","scheduled_date"}
            vals={k:v for k,v in a.items() if k in allowed}
            if not vals:raise ValueError("at least one update field is required")
            if "title" in vals and (not str(vals["title"]).strip() or len(vals["title"])>200):raise ValueError("invalid title")
            if "priority" in vals and vals["priority"] not in {"High","Med","Low"}:raise ValueError("invalid priority")
            date_ok(vals.get("scheduled_date"))
        vals["updated_at"]=now().isoformat();r=await db.commitments.update_one({"user_id":uid,"id":cid},{"$set":vals})
        if not r.matched_count:raise ValueError("Commitment not found")
        d=await db.commitments.find_one({"user_id":uid,"id":cid},{"_id":0})
        google_sync_scheduled=False
        try:
            from services.google_tasks_sync import schedule_push_change
            schedule_push_change(uid,cid,"update",user=user)
            google_sync_scheduled=True
        except Exception:pass
        await log(uid,name,[cid],[cid]);return commitment_dto(d) | {"google_sync_scheduled":google_sync_scheduled}
    raise ValueError("unknown tool")

def _same_create_payload(existing, requested):
    return all(
        existing.get(field) == requested.get(field)
        for field in ("title","description","priority","due","scheduled_date")
    )

@router.get("/.well-known/oauth-protected-resource")
@router.get("/.well-known/oauth-protected-resource/api/mcp")
async def resource_metadata(request:Request):
    b=base(request);return {"resource":b+RESOURCE,"authorization_servers":[b],"scopes_supported":[READ,WRITE]}

@router.get("/.well-known/oauth-authorization-server")
async def oauth_metadata(request:Request):
    b=base(request);return {"issuer":b,"authorization_endpoint":b+"/api/mcp/authorize","token_endpoint":b+"/api/mcp/token","registration_endpoint":b+"/api/mcp/register","revocation_endpoint":b+"/api/mcp/revoke","response_types_supported":["code"],"grant_types_supported":["authorization_code","refresh_token"],"code_challenge_methods_supported":["S256"],"scopes_supported":[READ,WRITE],"token_endpoint_auth_methods_supported":["none"]}

@router.get("/api/mcp/local-reviewer-login")
async def local_reviewer_login(request: Request):
    # Both peer and host must be loopback. A public preview may proxy to a
    # local socket, so a loopback peer alone is not an authorization boundary.
    local_hosts = {"127.0.0.1", "::1", "localhost"}
    if (
        os.environ.get("REPLIT_DEPLOYMENT")
        or not request.client
        or request.client.host not in {"127.0.0.1", "::1"}
        or request.url.hostname not in local_hosts
        or any(header in request.headers for header in (
            "forwarded", "x-forwarded-for", "x-forwarded-host",
        ))
    ):
        raise HTTPException(404, "Not found")
    user = await db.users.find_one({"user_id": "mcp-reviewer-local"}, {"_id": 0})
    if not user:
        raise HTTPException(404, "Local reviewer is not seeded")
    secret = os.environ["JWT_SECRET"]
    token = jwt.encode({"magic": True, "user_id": user["user_id"],
                        "exp": now() + timedelta(minutes=10)}, secret, algorithm="HS256")
    return RedirectResponse("/api/auth/magic-link/" + token, 303)

@router.post("/api/mcp/register")
async def register(request:Request):
    x=await request.json(); uris=x.get("redirect_uris") or []
    if not x.get("client_name") or not isinstance(uris,list) or not (1<=len(uris)<=20) or any(not _callback_uri_valid(u, request) for u in uris):return oauth_error("invalid_client_metadata","invalid client or redirect URI")
    cid="mcp_"+secrets.token_urlsafe(16);await db.mcp_clients.insert_one({"client_id":cid,"client_name":str(x["client_name"])[:200],"redirect_uris":uris,"created_at":now()})
    return {"client_id":cid,"client_name":x["client_name"],"redirect_uris":uris,"token_endpoint_auth_method":"none","grant_types":["authorization_code","refresh_token"],"response_types":["code"]}

@router.get("/api/mcp/authorize")
async def authorize(request:Request):
    q=request.query_params; c=await db.mcp_clients.find_one({"client_id":q.get("client_id")}); red=q.get("redirect_uri","")
    if not c or red not in c.get("redirect_uris",[]) or q.get("response_type")!="code" or q.get("code_challenge_method")!="S256":return oauth_error("invalid_request","invalid OAuth request")
    if q.get("resource") != base(request)+RESOURCE:return oauth_error("invalid_target","invalid resource")
    if not q.get("state") or len(q.get("state",""))>512 or not pkce_value_ok(q.get("code_challenge")):return oauth_error("invalid_request","invalid PKCE challenge")
    scopes=q.get("scope","").split()
    if not scopes or any(x not in {READ,WRITE} for x in scopes):return oauth_error("invalid_scope","requested scope is not supported")
    rid=secrets.token_urlsafe(24);await db.mcp_requests.insert_one({"request_id":rid,"client_id":c["client_id"],"redirect_uri":red,"code_challenge":q["code_challenge"],"scope":" ".join(dict.fromkeys(scopes)),"created_at":now(),"state":q["state"],"expires_at":now()+timedelta(minutes=10),"resource":base(request)+RESOURCE})
    return RedirectResponse("/mcp/authorize?request_id="+urllib.parse.quote(rid),303)

async def request_doc(request:Request, approve:bool):
    u=await normal_user(request); body=await request.json(); rid=body.get("request_id")
    d=await db.mcp_requests.find_one_and_delete({"request_id":rid,"expires_at":{"$gt":now()}})
    if not d:raise HTTPException(400,"invalid or expired request")
    if not approve:
        target=d["redirect_uri"]+"?"+urllib.parse.urlencode({"error":"access_denied","state":d.get("state","")});return target
    code=secrets.token_urlsafe(32);await db.mcp_codes.insert_one({"code_hash":h(code),**d,"user_id":u["user_id"],"used":False,"expires_at":now()+timedelta(minutes=10)})
    target=d["redirect_uri"]+"?"+urllib.parse.urlencode({"code":code,"state":d.get("state","")});return target

@router.get("/api/mcp/oauth/authorize/{request_id}")
async def frontend_consent_get(request_id:str, request:Request):
    await normal_user(request)
    d=await db.mcp_requests.find_one({"request_id":request_id,"expires_at":{"$gt":now()}},{"_id":0})
    if not d: raise HTTPException(404,"Consent request expired or not found")
    c=await db.mcp_clients.find_one({"client_id":d["client_id"]},{"_id":0})
    scopes=d.get("scope","").split()
    return {"request_id":request_id,"app_name":(c or {}).get("client_name"),"read_capabilities":[x for x in scopes if x==READ],"write_capabilities":[x for x in scopes if x==WRITE],"exclusions":["No access to passwords or credentials","No access to billing or administration","No delete tools"]}
@router.post("/api/mcp/oauth/authorize/{request_id}")
async def frontend_consent_post(request_id:str, request:Request):
    u=await normal_user(request);body=await request.json()
    d=await db.mcp_requests.find_one_and_delete({"request_id":request_id,"expires_at":{"$gt":now()}})
    if not d: raise HTTPException(404,"Consent request expired or not found")
    if body.get("decision")!="approve":
        await audit(u["user_id"], "consent_denied", client_id=d.get("client_id"))
        target=d["redirect_uri"]+"?"+urllib.parse.urlencode({"error":"access_denied","state":d.get("state","")})
    else:
        await audit(u["user_id"], "consent_approved", client_id=d.get("client_id"))
        code=secrets.token_urlsafe(32);await db.mcp_codes.insert_one({"code_hash":h(code),**d,"user_id":u["user_id"],"used":False,"expires_at":now()+timedelta(minutes=10)})
        target=d["redirect_uri"]+"?"+urllib.parse.urlencode({"code":code,"state":d.get("state","")})
    return {"redirect_url":target}

async def _token_impl(request:Request):
    f=await request.form();grant=f.get("grant_type");resource=f.get("resource")
    if resource != base(request)+RESOURCE:raise HTTPException(400,"invalid resource")
    if grant=="authorization_code":
        raw=str(f.get("code") or "");d=await db.mcp_codes.find_one({"code_hash":h(raw),"used":False,"expires_at":{"$gt":now()}})
        if not d or not pkce_value_ok(str(f.get("code_verifier") or "")) or pkce(str(f["code_verifier"]))!=d["code_challenge"]:raise HTTPException(400,"invalid code or PKCE")
        if f.get("client_id") != d["client_id"]: raise HTTPException(400,"client_id mismatch")
        if f.get("redirect_uri") != d["redirect_uri"]: raise HTTPException(400,"redirect_uri mismatch")
        claimed=await db.mcp_codes.find_one_and_update({"_id":d["_id"],"used":False},{"$set":{"used":True,"used_at":now()}})
        if not claimed: raise HTTPException(400,"authorization code already used")
        grantid=uuid.uuid4().hex;return await issue(d,grantid)
    if grant=="refresh_token":
        d=await db.mcp_tokens.find_one({"token_hash":h(str(f.get("refresh_token") or "")),"kind":"refresh"})
        if not f.get("client_id") or not f.get("resource") or f.get("resource") != base(request)+RESOURCE: raise HTTPException(400,"client_id and resource required")
        if d and f.get("client_id") != d.get("client_id"): raise HTTPException(400,"client_id mismatch")
        if not d or d.get("revoked_at") or expired(d.get("expires_at")):
            if d:
                grace = d.get("rotation_grace_until")
                if d.get("revoked_reason") == "rotated" and grace and not expired(grace):
                    await audit(d.get("user_id"), "concurrent_refresh_duplicate_rejected",
                                client_id=d.get("client_id"), grant_id=d.get("grant_id"))
                else:
                    await db.mcp_tokens.update_many(
                        {"family_id": d.get("family_id"), "kind": {"$in": ["access", "refresh"]},
                         "revoked_at": {"$exists": False}},
                        {"$set": {"revoked_at": now(), "revoked_reason": "refresh_reuse"}},
                    )
                    await audit(d.get("user_id"), "refresh_reuse_family_revoked",
                                client_id=d.get("client_id"), grant_id=d.get("grant_id"))
            raise HTTPException(400,"invalid refresh token")
        claimed=await db.mcp_tokens.find_one_and_update(
            {"_id":d["_id"],"kind":"refresh","revoked_at":{"$exists":False}},
            {"$set":{"revoked_at":now(),"revoked_reason":"rotated","rotated_at":now(),
                     "rotation_grace_until":now() + ROTATION_GRACE}},
        )
        if not claimed:
            current = await db.mcp_tokens.find_one({"_id": d["_id"]})
            grace = (current or {}).get("rotation_grace_until")
            if current and grace and not expired(grace):
                await audit(d.get("user_id"), "concurrent_refresh_duplicate_rejected",
                            client_id=d.get("client_id"), grant_id=d.get("grant_id"))
            else:
                await db.mcp_tokens.update_many(
                    {"family_id": d["family_id"], "kind": {"$in": ["access", "refresh"]},
                     "revoked_at": {"$exists": False}},
                    {"$set": {"revoked_at": now(), "revoked_reason": "refresh_reuse"}},
                )
                await audit(d.get("user_id"), "refresh_reuse_family_revoked",
                            client_id=d.get("client_id"), grant_id=d.get("grant_id"))
            raise HTTPException(400,"refresh token reuse detected")
        await db.mcp_tokens.update_many({"family_id":d["family_id"],"kind":"access"},{"$set":{"revoked_at":now()}})
        await audit(d.get("user_id"), "refresh_rotation", client_id=d.get("client_id"), grant_id=d.get("grant_id"))
        return await issue(d,d["grant_id"],d["family_id"])
    raise HTTPException(400,"unsupported grant")

@router.post("/api/mcp/token")
async def token(request:Request):
    try:
        return await _token_impl(request)
    except HTTPException as exc:
        description = exc.detail if isinstance(exc.detail, str) else "OAuth token request failed"
        code = "invalid_grant" if "token" in description or "code" in description or "PKCE" in description else "invalid_request"
        return oauth_error(code, description, exc.status_code)

async def issue(d,grantid,family=None):
    family=family or uuid.uuid4().hex;a=secrets.token_urlsafe(48);r=secrets.token_urlsafe(48)
    raw_scopes=d.get("scope","");scopes=raw_scopes if isinstance(raw_scopes,list) else str(raw_scopes).split()
    await db.mcp_tokens.insert_many([token_doc(a,"access",user_id=d["user_id"],client_id=d["client_id"],grant_id=grantid,family_id=family,audience=RESOURCE,scope=scopes,expires_at=now()+ACCESS_LIFE),token_doc(r,"refresh",user_id=d["user_id"],client_id=d["client_id"],grant_id=grantid,family_id=family,audience=RESOURCE,scope=scopes,expires_at=now()+REFRESH_LIFE)])
    client=await db.mcp_clients.find_one({"client_id":d["client_id"]},{"client_name":1})
    await db.mcp_grants.update_one({"grant_id":grantid},{"$set":{"grant_id":grantid,"user_id":d["user_id"],"client_id":d["client_id"],"app_name":(client or {}).get("client_name"),"scopes":scopes},"$setOnInsert":{"connected_at":now(),"last_used_at":None}},upsert=True)
    await audit(d["user_id"], "token_issued", client_id=d["client_id"], grant_id=grantid)
    return {"access_token":a,"token_type":"Bearer","expires_in":int(ACCESS_LIFE.total_seconds()),"refresh_token":r,"scope":" ".join(scopes)}

@router.post("/api/mcp/revoke")
async def revoke(request:Request):
    try:
        f=await request.form();d=await db.mcp_tokens.find_one({"token_hash":h(str(f.get("token") or ""))})
        if d:
            await db.mcp_tokens.update_many({"grant_id":d["grant_id"]},{"$set":{"revoked_at":now()}})
            await audit(d.get("user_id"), "token_revoked", client_id=d.get("client_id"), grant_id=d.get("grant_id"))
        return {}
    except HTTPException as exc:
        return oauth_error("invalid_request", str(exc.detail), exc.status_code)

async def connected_user(request):
    return await normal_user(request)

@router.get("/api/mcp/connected-apps")
async def apps(request:Request):
    u=await connected_user(request);return await db.mcp_grants.find({"user_id":u["user_id"]},{"_id":0}).to_list(length=100)
@router.delete("/api/mcp/connected-apps/{grant_id}")
async def revoke_app(grant_id:str,request:Request):
    u=await connected_user(request)
    grant=await db.mcp_grants.find_one({"grant_id":grant_id,"user_id":u["user_id"]})
    if not grant: raise HTTPException(404,"Connected app not found")
    query={"user_id":u["user_id"],"client_id":grant["client_id"]}
    await db.mcp_tokens.update_many(query,{"$set":{"revoked_at":now()}})
    await db.mcp_grants.delete_many(query)
    await audit(u["user_id"], "connected_app_revoked", client_id=grant.get("client_id"), grant_id=grant_id)
    return {"revoked":True}

@router.post(RESOURCE)
async def endpoint(request:Request):
    accept=request.headers.get("accept","")
    if accept and accept != "*/*" and "application/json" not in accept and "text/event-stream" not in accept:raise HTTPException(406,"Accept must include application/json or text/event-stream")
    u,d=await mcp_user(request);b=await request.json();rid=b.get("id");method=b.get("method")
    if method == "notifications/initialized" or rid is None:
        return JSONResponse({}, status_code=204)
    try:
        if method in {"tools/list", "tools/call"}:
            from services.freemium import ensure_pro_access
            await ensure_pro_access(u, db)
        if method=="initialize":
            requested=(b.get("params") or {}).get("protocolVersion")
            version=requested if requested in {"2025-06-18","2025-11-25"} else "2025-11-25"
            result={"protocolVersion":version,"capabilities":{"tools":{"listChanged":False}},"serverInfo":{
                "name":"UpSprint",
                "version":"1.0",
                "icons":[{
                    "src":base(request)+"/upsprint-logo-red-dots.png",
                    "mimeType":"image/png",
                    "sizes":["512x512"],
                }],
            }}
        elif method=="tools/list":result={"tools":TOOLS}
        elif method=="tools/call":
            n=b.get("params",{}).get("name","")
            needed=WRITE if n in {"create_commitment","update_commitment","complete_commitment"} else READ
            if needed not in (d.get("scope") or []): raise ValueError("scope not granted")
            call_context=dict(d)
            call_context["jsonrpc_request_id"]=rid
            result={"content":[{"type":"text","text":json.dumps(await call(u,n,b.get("params",{}).get("arguments") or {},call_context),default=str)}],"isError":False}
        else:return JSONResponse({"jsonrpc":"2.0","id":rid,"error":{"code":-32601,"message":"Method not found"}})
        return JSONResponse({"jsonrpc":"2.0","id":rid,"result":result},media_type="application/json")
    except (ValueError,KeyError) as e:
        args=b.get("params",{}).get("arguments") or {}
        rec=[str(args.get("commitment_id"))] if args.get("commitment_id") else []
        await audit(u["user_id"],b.get("params",{}).get("name","unknown"),rec,[],False,str(e),d.get("client_id"),d.get("grant_id"))
        if method=="tools/call":return JSONResponse({"jsonrpc":"2.0","id":rid,"result":{"content":[{"type":"text","text":str(e)}],"isError":True}},media_type="application/json")
        raise