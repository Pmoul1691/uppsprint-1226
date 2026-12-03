#!/usr/bin/env python3
"""Print a short-lived local magic-login URL (never writes credentials)."""
import argparse
import os
from urllib.parse import urlparse


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--user-id", required=True)
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--allow-local-login-mint", action="store_true")
    args = parser.parse_args()
    if urlparse(args.base_url).hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing a non-loopback base URL")
    mongo = os.environ.get("MONGO_URL", "")
    if not mongo or urlparse(mongo).hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise SystemExit("Refusing to mint while MONGO_URL points to non-loopback MongoDB")
    if not args.allow_local_login_mint:
        raise SystemExit("Pass --allow-local-login-mint explicitly")
    if args.user_id != "mcp-reviewer-local":
        raise SystemExit("Only the fixed local MCP reviewer is allowed")
    print(f"{args.base_url.rstrip('/')}/api/mcp/local-reviewer-login")


if __name__ == "__main__":
    main()