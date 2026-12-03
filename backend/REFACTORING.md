# Backend Refactoring Plan for Ultradia.io

## Current State
- `server.py` is ~7,600 lines - too large and difficult to maintain
- Route modules exist in `/backend/routes/` but are not fully integrated
- Each route module exports a router and init function for dependency injection

## Modularization Strategy

### Phase 1: Task Routes (COMPLETED)
- [x] Created `/backend/routes/tasks.py` for AI classification
- [x] Exports: `router`, `init_task_routes()`
- [x] Endpoints moved: `/tasks/classify`, `/tasks/classify-bulk`, `/tasks/classification-metadata`

### Phase 2: Existing Route Modules (Ready for Integration)
These modules exist but aren't wired up to main server:

1. **Auth Routes** (`/routes/auth.py`)
   - `/auth/register`, `/auth/login`, `/auth/google/*`
   - Dependencies: db, JWT config, Google OAuth config

2. **Circles Routes** (`/routes/circles.py`)
   - `/circles/*` endpoints
   - Dependencies: db, get_user_from_request

3. **Commitments Routes** (`/routes/commitments.py`)
   - `/commitments/*` endpoints
   - Dependencies: db, get_user_from_request

4. **Sprints Routes** (`/routes/sprints.py`)
   - `/sprints/*` endpoints
   - Dependencies: db, get_user_from_request

### Phase 3: New Route Modules to Create
Create these to further reduce server.py:

1. **Profile Routes** (`/routes/profile.py`)
   - `/profile/me`, `/profile/update`, `/profile/stats`
   
2. **Admin Routes** (`/routes/admin.py`)
   - `/admin/*` endpoints
   
3. **Coach Routes** (`/routes/coach.py`)
   - `/coach/*`, `/coaching/*` endpoints
   
4. **Google Integration Routes** (`/routes/google.py`)
   - Google Tasks sync, Calendar integration
   
5. **Subscription Routes** (`/routes/subscriptions.py`)
   - Stripe integration, subscription management

### Phase 4: Services Layer
Move business logic out of routes:

1. **`/services/task_classifier.py`** (COMPLETED)
   - AI classification using Claude

2. **`/services/email_service.py`**
   - Brevo integration, email templates

3. **`/services/analytics_service.py`**
   - User stats, leaderboards, streak calculation

4. **`/services/google_service.py`**
   - Google Tasks/Calendar API interactions

## Integration Steps

To integrate a route module:

```python
# In server.py

# 1. Import
from routes.tasks import router as tasks_router, init_task_routes

# 2. Initialize with dependencies (after db is created)
init_task_routes(
    db=db,
    get_user_from_request=get_user_from_request,
    classify_task=classify_task,
    classify_multiple_tasks=classify_multiple_tasks,
    sprint_metadata=SPRINT_METADATA,
    cognitive_levels=COGNITIVE_LEVELS,
    energy_levels=ENERGY_LEVELS,
    priority_levels=PRIORITY_LEVELS
)

# 3. Include router
app.include_router(tasks_router, prefix="/api")

# 4. Remove corresponding endpoints from server.py
```

## Risk Mitigation

1. **Incremental Migration**: Move one route group at a time
2. **Test After Each Move**: Run test suite after each module migration
3. **Keep Backup**: Original endpoints remain in server.py until verified
4. **Feature Flags**: Can toggle between old/new routes if needed

## Progress Tracking

| Module | Status | Lines Removed | Tested |
|--------|--------|---------------|--------|
| tasks.py | ✅ Created | ~80 | ✅ |
| auth.py | 🔄 Ready | ~300 | Pending |
| circles.py | 🔄 Ready | ~400 | Pending |
| commitments.py | 🔄 Ready | ~200 | Pending |
| sprints.py | 🔄 Ready | ~200 | Pending |
| profile.py | ⏳ Todo | ~150 | - |
| admin.py | ⏳ Todo | ~500 | - |
| coach.py | ⏳ Todo | ~400 | - |

## Target State
- `server.py` reduced to ~2,000 lines (app setup, middleware, core utilities)
- All routes in dedicated modules under `/routes/`
- All business logic in `/services/`
- Clear separation of concerns
- Easier testing and maintenance
