"""End-to-end MCP OAuth/HTTP contract against the isolated local harness.

The shared ``local_test_server`` fixture removes production credentials and
forces both the subprocess and fixture database to 127.0.0.1.
"""
import base64
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
import secrets
import urllib.parse
from datetime import datetime, timezone

import jwt
import pytest
import requests


pytestmark = pytest.mark.usefixtures("local_test_server")


def _challenge(value):
    return base64.urlsafe_b64encode(hashlib.sha256(value.encode()).digest()).rstrip(b"=").decode()


def test_mcp_oauth_and_tools_http(local_test_server, db):
    suffix = secrets.token_hex(8)
    uid1, uid2 = f"mcp-test-a-{suffix}", f"mcp-test-b-{suffix}"
    cid1, cid2 = f"mcp-c-{suffix}-1", f"mcp-c-{suffix}-2"
    today = datetime.now(timezone.utc).date().isoformat()
    user = {"user_id": uid1, "email": f"{uid1}@example.test", "name": "MCP A",
            "auth_type": "email", "subscription_tier": "free", "subscription_status": "active"}
    other = {"user_id": uid2, "email": f"{uid2}@example.test", "name": "MCP B",
             "auth_type": "email", "subscription_tier": "free", "subscription_status": "active"}
    secret = os.environ["JWT_SECRET"]
    normal = jwt.encode({"user_id": uid1, "email": user["email"]}, secret, algorithm="HS256")
    auth = {"Authorization": f"Bearer {normal}"}
    db.users.insert_many([user, other])
    db.commitments.insert_many([
        {"id": cid1, "user_id": uid1, "title": "low", "priority": "Low", "due": "This Week",
         "completed": False, "sprint_slot": 2, "scheduled_date": today},
        {"id": cid1 + "-h", "user_id": uid1, "title": "high", "priority": "High", "due": "Today",
         "completed": False, "sprint_slot": 1},
        {"id": cid2, "user_id": uid2, "title": "private", "priority": "High", "due": "Today",
         "completed": False, "sprint_slot": 1},
    ])
    db.operating_plans.insert_one({"plan_id": f"plan-{suffix}", "user_id": uid1, "status": "active",
                                   "targets": {"daily_action": {"label": "Call three clients"}}})
    db.sprint_plan_objectives.insert_one({"objective_id": f"obj-{suffix}", "user_id": uid1,
                                          "plan_id": f"plan-{suffix}", "objective_set_id": f"set-{suffix}",
                                          "date": today, "urgency": "High", "status": "pending"})
    try:
        base = local_test_server
        resource = base + "/api/mcp"
        assert requests.get(base + "/.well-known/oauth-protected-resource").status_code == 200
        metadata = requests.get(base + "/.well-known/oauth-authorization-server").json()
        assert metadata["token_endpoint"].endswith("/api/mcp/token")

        dcr = requests.post(base + "/api/mcp/register", json={
            "client_name": "MCP integration test", "redirect_uris": ["http://localhost:8765/callback"]
        })
        assert dcr.status_code == 200, dcr.text
        client_id = dcr.json()["client_id"]
        verifier = "v" * 43
        query = urllib.parse.urlencode({
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://localhost:8765/callback", "scope": "mcp:read mcp:write",
            "state": "state-" + suffix, "code_challenge": _challenge(verifier),
            "code_challenge_method": "S256", "resource": resource,
        })
        ar = requests.get(base + "/api/mcp/authorize?" + query, allow_redirects=False)
        assert ar.status_code == 303
        consent = urllib.parse.urlparse(ar.headers["location"])
        assert consent.path == "/mcp/authorize"
        request_id = urllib.parse.parse_qs(consent.query)["request_id"][0]
        detail = requests.get(base + f"/api/mcp/oauth/authorize/{request_id}", headers=auth)
        assert detail.status_code == 200
        approved = requests.post(base + f"/api/mcp/oauth/authorize/{request_id}",
                                 headers={**auth, "Content-Type": "application/json"},
                                 json={"decision": "approve"})
        assert approved.status_code == 200
        callback = urllib.parse.urlparse(approved.json()["redirect_url"])
        code = urllib.parse.parse_qs(callback.query)["code"][0]
        token_data = {"grant_type": "authorization_code", "code": code, "client_id": client_id,
                      "redirect_uri": "http://localhost:8765/callback", "code_verifier": verifier,
                      "resource": resource}
        with ThreadPoolExecutor(max_workers=2) as pool:
            exchanges = list(pool.map(lambda _: requests.post(base + "/api/mcp/token", data=token_data), range(2)))
        assert sorted(r.status_code for r in exchanges) == [200, 400]
        token = next(r for r in exchanges if r.status_code == 200)
        tokens = token.json()
        mcp_auth = {"Authorization": f"Bearer {tokens['access_token']}",
                    "Accept": "application/json, text/event-stream"}

        def rpc(method, params=None):
            return requests.post(base + "/api/mcp", headers={**mcp_auth, "Content-Type": "application/json"},
                                 json={"jsonrpc": "2.0", "id": secrets.token_hex(3),
                                       "method": method, "params": params or {}})
        assert rpc("initialize").json()["result"]["protocolVersion"] == "2025-11-25"
        initialized = rpc("initialize", {"protocolVersion": "2025-11-25"}).json()["result"]
        assert initialized["serverInfo"]["icons"] == [{
            "src": f"{base}/upsprint-logo-red-dots.png",
            "mimeType": "image/png",
            "sizes": ["512x512"],
        }]
        tools = rpc("tools/list").json()["result"]["tools"]
        assert [t["name"] for t in tools] == ["list_commitments", "get_today_plan",
            "list_sprint_plan_objectives", "create_commitment", "update_commitment", "complete_commitment"]
        unfiltered = rpc("tools/call", {"name": "list_commitments", "arguments": {}}).json()
        unfiltered_text = unfiltered["result"]["content"][0]["text"]
        assert unfiltered_text.index('"title": "high"') < unfiltered_text.index('"title": "low"')
        listed = rpc("tools/call", {"name": "list_commitments", "arguments": {"priority": "High"}}).json()
        text = listed["result"]["content"][0]["text"]
        assert "private" not in text and "high" in text
        today_result = rpc("tools/call", {"name": "get_today_plan"}).json()["result"]["content"][0]["text"]
        assert "Call three clients" in today_result and "low" in today_result
        assert "obj-" + suffix in rpc("tools/call", {"name": "list_sprint_plan_objectives",
            "arguments": {"urgency": "High"}}).text

        created = rpc("tools/call", {"name": "create_commitment",
            "arguments": {"title": "created", "priority": "Med", "due": "Today"}})
        assert created.json()["result"]["isError"] is False
        created_doc = db.commitments.find_one({"user_id": uid1, "title": "created"})
        created_id = created_doc["id"]
        updated = rpc("tools/call", {"name": "update_commitment", "arguments": {
            "commitment_id": created_id, "title": "updated", "priority": "High",
            "scheduled_date": today}})
        assert updated.json()["result"]["isError"] is False
        assert db.commitments.find_one({"id": created_id})["title"] == "updated"
        completed = rpc("tools/call", {"name": "complete_commitment",
            "arguments": {"commitment_id": created_id}})
        assert completed.json()["result"]["isError"] is False
        assert db.commitments.find_one({"id": created_id})["completed"] is True
        other_write = rpc("tools/call", {"name": "update_commitment",
            "arguments": {"commitment_id": cid2, "title": "must not change"}})
        assert other_write.json()["result"]["isError"] is True
        assert db.commitments.find_one({"id": cid2})["title"] == "private"
        assert db.mcp_audit_logs.count_documents({"user_id": uid1}) >= 4
        apps = requests.get(base + "/api/mcp/connected-apps", headers=auth)
        assert apps.status_code == 200
        grant_id = apps.json()[0]["grant_id"]
        assert requests.get(base + "/api/auth/me", headers=mcp_auth).status_code in (401, 403)
        refresh_data = {"grant_type": "refresh_token", "refresh_token": tokens["refresh_token"],
                        "client_id": client_id, "resource": resource}
        with ThreadPoolExecutor(max_workers=2) as pool:
            refreshes = list(pool.map(lambda _: requests.post(base + "/api/mcp/token", data=refresh_data), range(2)))
        assert sorted(r.status_code for r in refreshes) == [200, 400]
        rotated = next(r for r in refreshes if r.status_code == 200)
        new_tokens = rotated.json()
        assert requests.post(base + "/api/mcp", headers=mcp_auth,
                             json={"jsonrpc": "2.0", "id": "old", "method": "initialize"}).status_code == 401
        new_auth = {"Authorization": f"Bearer {new_tokens['access_token']}",
                    "Accept": "application/json, text/event-stream"}
        assert requests.post(base + "/api/mcp", headers={**new_auth, "Content-Type": "application/json"},
                             json={"jsonrpc": "2.0", "id": "new", "method": "initialize"}).status_code == 200
        reused = requests.post(base + "/api/mcp/token", data={"grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"], "client_id": client_id, "resource": resource})
        assert reused.status_code == 400
        # Replay is rejected, while the winner's replacement remains usable.
        assert requests.post(base + "/api/mcp", headers={**new_auth, "Content-Type": "application/json"},
                             json={"jsonrpc": "2.0", "id": "reused", "method": "initialize"}).status_code == 200

        # A fresh grant proves connected-app revocation, rather than merely
        # observing the family revocation above.
        verifier2 = "w" * 43
        query2 = urllib.parse.urlencode({
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "http://localhost:8765/callback", "scope": "mcp:read mcp:write",
            "state": "state-2-" + suffix, "code_challenge": _challenge(verifier2),
            "code_challenge_method": "S256", "resource": resource,
        })
        ar2 = requests.get(base + "/api/mcp/authorize?" + query2, allow_redirects=False)
        rid2 = urllib.parse.parse_qs(urllib.parse.urlparse(ar2.headers["location"]).query)["request_id"][0]
        ok2 = requests.post(base + f"/api/mcp/oauth/authorize/{rid2}", headers={**auth, "Content-Type": "application/json"}, json={"decision":"approve"}).json()
        code2 = urllib.parse.parse_qs(urllib.parse.urlparse(ok2["redirect_url"]).query)["code"][0]
        fresh = requests.post(base + "/api/mcp/token", data={"grant_type":"authorization_code","code":code2,
            "client_id":client_id,"redirect_uri":"http://localhost:8765/callback","code_verifier":verifier2,"resource":resource}).json()
        apps2 = requests.get(base + "/api/mcp/connected-apps", headers=auth).json()
        grant2 = next(x["grant_id"] for x in apps2 if x["grant_id"] != grant_id)
        assert requests.delete(base + f"/api/mcp/connected-apps/{grant2}", headers=auth).status_code == 200
        assert requests.post(base + "/api/mcp", headers={"Authorization": f"Bearer {fresh['access_token']}", "Accept":"application/json"},
                             json={"jsonrpc":"2.0","id":"revoked","method":"initialize"}).status_code == 401
    finally:
        for collection, field, values in (
            (db.users, "user_id", [uid1, uid2]), (db.commitments, "user_id", [uid1, uid2]),
            (db.mcp_clients, "client_id", [client_id] if "client_id" in locals() else []),
        ):
            if values:
                collection.delete_many({field: {"$in": values}})
        for collection in (db.mcp_requests, db.mcp_codes, db.mcp_tokens, db.mcp_grants,
                           db.mcp_audit_logs, db.operating_plans, db.sprint_plan_objectives):
            collection.delete_many({"$or": [{"user_id": uid1}, {"client_id": client_id}]}
                                   if "client_id" in locals() else {"user_id": uid1})


def test_dcr_callback_policy_and_bounded_pagination(local_test_server, db):
    """Claude callback registration and cursor pagination are HTTP contracts."""
    suffix = secrets.token_hex(8)
    uid = f"mcp-pagination-{suffix}"
    user = {"user_id": uid, "email": f"{uid}@example.test", "name": "Pagination",
            "auth_type": "email", "subscription_tier": "free", "subscription_status": "active"}
    db.users.insert_one(user)
    ids = [f"{uid}-{p}" for p in ("high", "med", "low")]
    db.commitments.insert_many([
        {"id": ids[0], "user_id": uid, "title": "High review", "priority": "High", "due": "This Week"},
        {"id": ids[1], "user_id": uid, "title": "Med review", "priority": "Med", "due": "This Week"},
        {"id": ids[2], "user_id": uid, "title": "Low review", "priority": "Low", "due": "This Week"},
    ])
    base = local_test_server
    created_clients = []
    try:
        valid_uris = [
            "https://claude.ai/api/mcp/oauth/callback",
            "https://claude.com/oauth/callback",
            "http://localhost:8765/callback",
            "http://127.0.0.1:8765/callback",
        ]
        for uri in valid_uris:
            response = requests.post(base + "/api/mcp/register",
                                     json={"client_name": "Callback test", "redirect_uris": [uri]})
            assert response.status_code == 200, (uri, response.text)
            created_clients.append(response.json()["client_id"])
        for uri in ["/relative", "https://claude.ai/callback#fragment",
                    "https://user:password@claude.ai/callback", "http://example.com/callback"]:
            response = requests.post(base + "/api/mcp/register",
                                     json={"client_name": "Invalid callback", "redirect_uris": [uri]})
            assert response.status_code == 400, (uri, response.text)

        callback = valid_uris[0]
        client_id = created_clients[0]
        resource = base + "/api/mcp"
        verifier = "p" * 43
        query = urllib.parse.urlencode({
            "response_type": "code", "client_id": client_id,
            "redirect_uri": "https://claude.ai/not-registered",
            "scope": "mcp:read", "state": "state-" + suffix,
            "code_challenge": _challenge(verifier), "code_challenge_method": "S256",
            "resource": resource,
        })
        assert requests.get(base + "/api/mcp/authorize?" + query).status_code == 400

        # Complete local OAuth once, then exercise the actual MCP endpoint.
        # parse_qs values are lists; urlencode(..., doseq=True) preserves OAuth fields.
        query_values = urllib.parse.parse_qs(query)
        query_values["redirect_uri"] = [callback]
        query = urllib.parse.urlencode(query_values, doseq=True)
        auth = {"Authorization": "Bearer " + jwt.encode(
            {"user_id": uid, "email": user["email"]},
            os.environ["JWT_SECRET"], algorithm="HS256")}
        approval = requests.get(base + "/api/mcp/authorize?" + query, allow_redirects=False)
        assert approval.status_code == 303
        request_id = urllib.parse.parse_qs(
            urllib.parse.urlparse(approval.headers["location"]).query)["request_id"][0]
        approved = requests.post(base + f"/api/mcp/oauth/authorize/{request_id}",
                                 headers={**auth, "Content-Type": "application/json"},
                                 json={"decision": "approve"}).json()
        code = urllib.parse.parse_qs(
            urllib.parse.urlparse(approved["redirect_url"]).query)["code"][0]
        tokens = requests.post(base + "/api/mcp/token", data={
            "grant_type": "authorization_code", "code": code, "client_id": client_id,
            "redirect_uri": callback, "code_verifier": verifier, "resource": resource,
        }).json()
        mcp_auth = {"Authorization": f"Bearer {tokens['access_token']}",
                    "Accept": "application/json"}

        def rpc(arguments):
            response = requests.post(base + "/api/mcp",
                                     headers={**mcp_auth, "Content-Type": "application/json"},
                                     json={"jsonrpc": "2.0", "id": secrets.token_hex(3),
                                           "method": "tools/call",
                                           "params": {"name": "list_commitments",
                                                      "arguments": arguments}})
            return response.json()["result"]["content"][0]["text"]

        first = json.loads(rpc({"limit": 2}))
        assert first["next_cursor"] and len(first["next_cursor"]) > 8
        second = json.loads(rpc({"limit": 2, "cursor": first["next_cursor"]}))
        first_ids = [row["commitment_id"] for row in first["commitments"]]
        second_ids = [row["commitment_id"] for row in second["commitments"]]
        assert not set(first_ids) & set(second_ids)
        assert first_ids + second_ids == ids
        assert [row["priority"] for row in first["commitments"] + second["commitments"]] == [
            "High", "Med", "Low"]
    finally:
        db.users.delete_many({"user_id": uid})
        db.commitments.delete_many({"user_id": uid})
        if created_clients:
            db.mcp_clients.delete_many({"client_id": {"$in": created_clients}})
            db.mcp_requests.delete_many({"client_id": {"$in": created_clients}})
            db.mcp_codes.delete_many({"client_id": {"$in": created_clients}})
            db.mcp_tokens.delete_many({"client_id": {"$in": created_clients}})
            db.mcp_grants.delete_many({"client_id": {"$in": created_clients}})