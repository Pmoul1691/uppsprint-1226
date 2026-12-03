# /app/backend/routes/__init__.py
"""
Routes package for Upsprint Backend.

Each live route module exposes its own ``router`` and is imported directly by
``server.py`` (e.g. ``from routes.posts import router``). This package no longer
re-exports anything: the previous aggregator imported a set of modular routers
that were never mounted (their endpoints are implemented in
``server_legacy_routes.py``), and those unused modules have been removed.
"""
