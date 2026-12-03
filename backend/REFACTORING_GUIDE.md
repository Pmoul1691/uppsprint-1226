# Backend Refactoring Guide

## Overview

The backend `server.py` has grown to **11,396 lines** with **196 routes**. This document outlines the refactoring strategy to modularize the codebase.

## Current State

- `server.py`: Monolithic file containing all routes and business logic
- `routes/`: Directory with prepared route modules (NOT YET INTEGRATED with main server)

## Prepared Route Modules

| Module | Routes | Status |
|--------|--------|--------|
| `auth.py` | Auth, OAuth, Sessions | Ready |
| `circles.py` | Circle management | Ready |
| `commitments.py` | Task commitments | Ready |
| `sprints.py` | Sprint logging | Ready |
| `tasks.py` | Google Tasks sync | Ready |
| `calendar.py` | Google Calendar | NEW - Ready |
| `admin.py` | Admin dashboard | NEW - Ready |
| `coach.py` | Coach management | NEW - Ready |
| `user.py` | User profile/prefs | NEW - Ready |
| `subscription.py` | Stripe payments | NEW - Ready |
| `analytics.py` | Analytics & stats | NEW - Ready |
| `cognitive.py` | Cognitive features | NEW - Ready |
| `sprint_program.py` | 6-week program | NEW - Ready |
| `misc.py` | Feed, health, etc. | NEW - Ready |

## Integration Strategy (Safe Incremental Approach)

### Phase 1: Preparation (COMPLETED)
- ✅ Create all route modules with proper structure
- ✅ Define init functions for dependency injection
- ✅ Update routes/__init__.py with all exports

### Phase 2: Integration (NEXT)
1. Add imports to server.py (do not remove existing routes yet)
2. Initialize route modules with dependencies
3. Include routers with `/api` prefix
4. Test each module individually
5. Once verified, remove duplicate routes from server.py

### Phase 3: Cleanup
1. Remove all duplicate route code from server.py
2. Move remaining helper functions to utils/
3. Move Pydantic models to models/
4. Final testing and verification

## How to Integrate Routes

Add this to the top of server.py (after existing imports):

```python
# Import refactored route modules
from routes import (
    calendar_router, init_calendar_routes,
    admin_router, init_admin_routes,
    coach_router, init_coach_routes,
    user_router, init_user_routes,
    subscription_router, init_subscription_routes,
    analytics_router, init_analytics_routes,
    cognitive_router, init_cognitive_routes,
    sprint_program_router, init_sprint_program_routes,
    misc_router, init_misc_routes,
)
```

Then before `app.include_router(api_router)`:

```python
# Initialize and include refactored routes
init_calendar_routes(db, get_user_from_request, ...)
init_admin_routes(db, get_user_from_request, ADMIN_EMAILS)
# ... etc

app.include_router(calendar_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
# ... etc
```

## Dependencies Required for Each Module

### calendar_router
- db, get_user_from_request
- classify_calendar_events, analyze_calendar_time
- suggest_sprint_times, create_sprint_calendar_event
- analyze_weekly_calendar, EVENT_CATEGORIES, SPRINT_SCHEDULE

### admin_router
- db, get_user_from_request, ADMIN_EMAILS

### coach_router
- db, get_user_from_request, ADMIN_EMAILS

### user_router
- db, get_user_from_request

### subscription_router
- db, get_user_from_request
- stripe module, STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET
- SUBSCRIPTION_TIERS

### analytics_router
- db, get_user_from_request

### cognitive_router
- db, get_user_from_request
- COGNITIVE_LEVELS, ENERGY_LEVELS

### sprint_program_router
- db, get_user_from_request

### misc_router
- db, get_user_from_request

## Testing Checklist

After integrating each module:
- [ ] Health check: GET /api/health
- [ ] Auth flow works
- [ ] Module-specific routes respond correctly
- [ ] No duplicate route conflicts
- [ ] Error handling works

## Rollback Plan

If issues occur:
1. The original routes remain in server.py
2. Simply comment out the new router includes
3. Restart backend

## Files Created

```
/app/backend/routes/
├── __init__.py      # Exports all routers
├── auth.py          # Authentication
├── circles.py       # Circle management
├── commitments.py   # Commitments/tasks
├── sprints.py       # Sprint logging
├── tasks.py         # Google Tasks
├── calendar.py      # Google Calendar (NEW)
├── admin.py         # Admin routes (NEW)
├── coach.py         # Coach routes (NEW)
├── user.py          # User profile (NEW)
├── subscription.py  # Payments (NEW)
├── analytics.py     # Analytics (NEW)
├── cognitive.py     # Cognitive (NEW)
├── sprint_program.py # 6-week program (NEW)
└── misc.py          # Miscellaneous (NEW)
```

## Goal

Reduce server.py from 11,396 lines to ~500 lines containing only:
- App initialization
- Middleware setup
- Database connection
- Route imports and initialization
- Shutdown handlers
