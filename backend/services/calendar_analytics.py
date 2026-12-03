"""
Calendar Analytics & AI Sprint Suggestion Service

Analyzes user's Google Calendar to:
1. Calculate scheduled vs open hours
2. Classify events by category (Revenue, Relationship, Admin, etc.)
3. Suggest optimal sprint times based on Ultradian Method
4. Score productivity based on calendar composition
"""

import os
import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional, List, Dict, Any
from emergentintegrations.llm.chat import LlmChat, UserMessage

EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY')

# Event categories for productivity scoring
EVENT_CATEGORIES = {
    "revenue": {
        "name": "Revenue Generation",
        "sprint": 1,
        "weight": 1.0,
        "color": "#C5A059",
        "description": "Direct revenue-generating activities: sales calls, client work, closing deals"
    },
    "creative": {
        "name": "Creative & Strategic",
        "sprint": 2,
        "weight": 0.9,
        "color": "#8B5CF6",
        "description": "Deep thinking, strategy, product development, creative work"
    },
    "relationship": {
        "name": "Revenue Rhythm",
        "sprint": 3,
        "weight": 0.8,
        "color": "#10B981",
        "description": "Networking, team building, partnerships, mentoring"
    },
    "administrative": {
        "name": "Administrative",
        "sprint": 4,
        "weight": 0.4,
        "color": "#6B7280",
        "description": "Email, scheduling, routine tasks, internal meetings"
    },
    "development": {
        "name": "Field & Development",
        "sprint": 5,
        "weight": 0.6,
        "color": "#3B82F6",
        "description": "Training, courses, skill building, research"
    },
    "personal": {
        "name": "Personal",
        "sprint": 0,
        "weight": 0.0,
        "color": "#F97316",
        "description": "Personal appointments, breaks, non-work activities"
    }
}

# Sprint schedule based on Ultradian Method
SPRINT_SCHEDULE = [
    {"sprint": 1, "name": "Revenue Generation", "start": "08:00", "end": "09:30", "category": "revenue"},
    {"sprint": 2, "name": "Creative & Strategic", "start": "09:30", "end": "11:00", "category": "creative"},
    {"sprint": 3, "name": "Revenue Rhythm", "start": "11:00", "end": "12:00", "category": "relationship"},
    {"sprint": 4, "name": "Administrative", "start": "12:30", "end": "14:00", "category": "administrative"},
    {"sprint": 5, "name": "Field & Development", "start": "14:00", "end": "15:00", "category": "development"},
    {"sprint": 6, "name": "Close Loops", "start": "15:00", "end": "16:00", "category": "administrative"},
]


async def classify_calendar_events(events: List[Dict], user_corrections: Dict[str, str] = None) -> List[Dict]:
    """
    Use Claude AI to classify calendar events into productivity categories.
    
    Args:
        events: List of Google Calendar events
        user_corrections: Dict of event_id -> category corrections from user
    
    Returns:
        List of events with added 'category' and 'ai_confidence' fields
    """
    if not events:
        return []
    
    if not EMERGENT_LLM_KEY:
        # Fallback to basic keyword matching if no AI
        return _basic_classification(events, user_corrections)
    
    # Apply user corrections first
    if user_corrections:
        for event in events:
            event_id = event.get('id')
            if event_id in user_corrections:
                event['category'] = user_corrections[event_id]
                event['ai_confidence'] = 1.0
                event['user_corrected'] = True
    
    # Get events that need classification
    events_to_classify = [e for e in events if 'category' not in e]
    
    if not events_to_classify:
        return events
    
    # Prepare events for AI
    events_summary = []
    for e in events_to_classify[:50]:  # Limit batch size
        events_summary.append({
            "id": e.get('id'),
            "title": e.get('summary', 'Untitled'),
            "description": e.get('description', '')[:200] if e.get('description') else '',
            "attendees": len(e.get('attendees', [])),
            "duration_minutes": _get_event_duration(e)
        })
    
    system_prompt = """You are a productivity analyst. Classify calendar events into these categories:

CATEGORIES:
- revenue: Sales calls, client meetings, pitches, deals, invoicing, customer work
- creative: Strategy sessions, product planning, writing, design, deep thinking
- relationship: Networking, 1:1s, team meetings, partnerships, mentoring, coffee chats
- administrative: Email time, scheduling, internal syncs, status updates, routine tasks
- development: Training, courses, conferences, learning, research, reading
- personal: Doctor appointments, personal errands, breaks, non-work items

Return a JSON array with this structure:
[
  {"id": "event_id", "category": "category_name", "confidence": 0.0-1.0},
  ...
]

Be accurate. Look for keywords, attendee count (more attendees = likely relationship/admin), 
and context clues. Client/customer names suggest revenue. Team names suggest relationship."""

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"calendar-classify-{uuid.uuid4()}",
        system_message=system_prompt
    ).with_model("anthropic", "claude-sonnet-5-5")
    
    try:
        response = await chat.send_message(
            UserMessage(text=f"Classify these events:\n{json.dumps(events_summary, indent=2)}")
        )
        
        # Parse response
        response_text = response.strip()
        if response_text.startswith("```"):
            response_text = response_text.split("```")[1]
            if response_text.startswith("json"):
                response_text = response_text[4:]
        
        classifications = json.loads(response_text)
        
        # Apply classifications
        class_map = {c['id']: c for c in classifications}
        for event in events:
            if event.get('id') in class_map:
                event['category'] = class_map[event['id']]['category']
                event['ai_confidence'] = class_map[event['id']]['confidence']
                event['user_corrected'] = False
        
    except Exception as e:
        print(f"AI classification error: {e}")
        # Fallback to basic classification
        events = _basic_classification(events, user_corrections)
    
    return events


def _basic_classification(events: List[Dict], user_corrections: Dict[str, str] = None) -> List[Dict]:
    """Basic keyword-based classification fallback"""
    keywords = {
        "revenue": ["sales", "client", "customer", "deal", "pitch", "demo", "proposal", "invoice", "payment"],
        "creative": ["strategy", "planning", "brainstorm", "design", "product", "roadmap", "vision"],
        "relationship": ["1:1", "one on one", "team", "sync", "standup", "all hands", "networking", "coffee", "lunch"],
        "administrative": ["email", "admin", "status", "update", "review", "weekly", "daily"],
        "development": ["training", "course", "learn", "conference", "workshop", "webinar", "reading"],
        "personal": ["doctor", "dentist", "personal", "errand", "appointment", "break"]
    }
    
    for event in events:
        if user_corrections and event.get('id') in user_corrections:
            event['category'] = user_corrections[event['id']]
            event['ai_confidence'] = 1.0
            event['user_corrected'] = True
            continue
            
        if 'category' in event:
            continue
            
        title = (event.get('summary', '') or '').lower()
        desc = (event.get('description', '') or '').lower()
        text = f"{title} {desc}"
        
        matched = "administrative"  # Default
        for category, words in keywords.items():
            if any(word in text for word in words):
                matched = category
                break
        
        event['category'] = matched
        event['ai_confidence'] = 0.6
        event['user_corrected'] = False
    
    return events


def _get_event_duration(event: Dict) -> int:
    """Get event duration in minutes"""
    try:
        start = event.get('start', {})
        end = event.get('end', {})
        
        if 'dateTime' in start and 'dateTime' in end:
            start_dt = datetime.fromisoformat(start['dateTime'].replace('Z', '+00:00'))
            end_dt = datetime.fromisoformat(end['dateTime'].replace('Z', '+00:00'))
            return int((end_dt - start_dt).total_seconds() / 60)
        elif 'date' in start:
            return 480  # All-day event = 8 hours
    except:
        pass
    return 60  # Default 1 hour


def analyze_calendar_time(events: List[Dict], start_date: datetime, end_date: datetime) -> Dict:
    """
    Analyze calendar for scheduled vs open time.
    
    Returns:
        Dict with time analysis including:
        - total_hours_in_range
        - scheduled_hours
        - open_hours
        - breakdown by category
        - daily breakdown
    """
    # Calculate total work hours in range (assuming 8am-6pm workday)
    total_days = (end_date - start_date).days + 1
    work_hours_per_day = 10  # 8am to 6pm
    total_work_hours = total_days * work_hours_per_day
    
    # Calculate scheduled hours by category
    category_hours = {cat: 0 for cat in EVENT_CATEGORIES.keys()}
    daily_breakdown = {}
    
    for event in events:
        duration = _get_event_duration(event) / 60  # Convert to hours
        category = event.get('category', 'administrative')
        
        if category in category_hours:
            category_hours[category] += duration
        
        # Daily breakdown
        start = event.get('start', {})
        if 'dateTime' in start:
            event_date = datetime.fromisoformat(start['dateTime'].replace('Z', '+00:00')).strftime('%Y-%m-%d')
        elif 'date' in start:
            event_date = start['date']
        else:
            continue
            
        if event_date not in daily_breakdown:
            daily_breakdown[event_date] = {
                "scheduled_hours": 0,
                "open_hours": work_hours_per_day,
                "categories": {cat: 0 for cat in EVENT_CATEGORIES.keys()}
            }
        
        daily_breakdown[event_date]["scheduled_hours"] += duration
        daily_breakdown[event_date]["open_hours"] = max(0, work_hours_per_day - daily_breakdown[event_date]["scheduled_hours"])
        if category in daily_breakdown[event_date]["categories"]:
            daily_breakdown[event_date]["categories"][category] += duration
    
    total_scheduled = sum(category_hours.values())
    total_open = max(0, total_work_hours - total_scheduled)
    
    # Calculate productivity metrics
    first_3_sprint_hours = category_hours.get('revenue', 0) + category_hours.get('creative', 0) + category_hours.get('relationship', 0)
    first_3_sprint_percentage = (first_3_sprint_hours / total_scheduled * 100) if total_scheduled > 0 else 0
    
    # Calculate productivity score (weighted by category importance)
    productivity_score = 0
    for cat, hours in category_hours.items():
        if cat in EVENT_CATEGORIES:
            productivity_score += hours * EVENT_CATEGORIES[cat]['weight']
    
    max_possible_score = total_scheduled * 1.0  # If all time was revenue
    productivity_percentage = (productivity_score / max_possible_score * 100) if max_possible_score > 0 else 0
    
    return {
        "date_range": {
            "start": start_date.isoformat(),
            "end": end_date.isoformat(),
            "total_days": total_days
        },
        "hours": {
            "total_work_hours": round(total_work_hours, 1),
            "scheduled_hours": round(total_scheduled, 1),
            "open_hours": round(total_open, 1),
            "utilization_percentage": round(total_scheduled / total_work_hours * 100, 1) if total_work_hours > 0 else 0
        },
        "category_breakdown": {
            cat: {
                "hours": round(hours, 1),
                "percentage": round(hours / total_scheduled * 100, 1) if total_scheduled > 0 else 0,
                "color": EVENT_CATEGORIES.get(cat, {}).get('color', '#6B7280')
            }
            for cat, hours in category_hours.items()
        },
        "productivity": {
            "score": round(productivity_percentage, 1),
            "first_3_sprints_hours": round(first_3_sprint_hours, 1),
            "first_3_sprints_percentage": round(first_3_sprint_percentage, 1),
            "revenue_hours": round(category_hours.get('revenue', 0), 1),
            "relationship_hours": round(category_hours.get('relationship', 0), 1)
        },
        "daily_breakdown": daily_breakdown
    }


async def suggest_sprint_times(
    events: List[Dict], 
    target_date: datetime,
    user_preferences: Dict = None
) -> Dict:
    """
    Use Claude AI to suggest optimal sprint times based on existing calendar.
    
    Args:
        events: Classified calendar events
        target_date: Date to suggest sprints for
        user_preferences: User's timezone, work hours, etc.
    
    Returns:
        Dict with suggested sprint schedule and reasoning
    """
    if not EMERGENT_LLM_KEY:
        return _basic_sprint_suggestion(events, target_date)
    
    # Get events for target date
    target_str = target_date.strftime('%Y-%m-%d')
    day_events = [
        e for e in events 
        if e.get('start', {}).get('dateTime', '').startswith(target_str) or 
           e.get('start', {}).get('date', '') == target_str
    ]
    
    # Prepare event summary
    event_summary = []
    for e in day_events:
        start = e.get('start', {}).get('dateTime', e.get('start', {}).get('date', ''))
        end = e.get('end', {}).get('dateTime', e.get('end', {}).get('date', ''))
        event_summary.append({
            "title": e.get('summary', 'Untitled'),
            "start": start,
            "end": end,
            "category": e.get('category', 'unknown')
        })
    
    system_prompt = """You are an Ultradian Method productivity coach. Your job is to analyze a user's calendar and suggest optimal 90-minute sprint blocks.

THE ULTRADIAN METHOD SPRINT SCHEDULE:
1. Sprint 1 (8:00-9:30 AM · 75 focus + 15 recovery = 90): Revenue Generation - Sales, client work, money-making activities
2. Sprint 2 (9:30-11:00 AM · 75+15=90): Creative & Strategic - Deep thinking, strategy, product work
3. Sprint 3 (11:00 AM-12:00 PM · 45+15=60): Revenue Rhythm - Networking, team, partnerships
   LUNCH (12:00-12:30 PM · 30 min): eat away from the desk
4. Sprint 4 (12:30-2:00 PM · 75+15=90): Administrative - Email, scheduling, routine tasks (transactional, runs fine on tired attention)
5. Sprint 5 (2:00-3:00 PM · 45+15=60): Field & Development - Learning, training, skill building
6. Sprint 6 (3:00-4:00 PM · 45+15=60): Close Loops - Review, tomorrow prep, wrap-up

RULES:
- Each sprint is a focus block + 15 min recovery (window length = focus + recovery)
- 15-minute recovery inside every sprint window; move, no input
- Morning sprints (1-3) should be protected for high-value work
- Existing meetings can't be moved
- Find gaps in the calendar for sprints
- Prioritize completing Sprints 1-3 (the most important)

Return JSON:
{
  "suggested_sprints": [
    {
      "sprint_number": 1,
      "sprint_name": "Revenue Generation",
      "suggested_start": "ISO datetime",
      "suggested_end": "ISO datetime",
      "status": "available|partial|blocked",
      "conflict": "description if blocked",
      "recommendation": "what to work on"
    }
  ],
  "summary": {
    "sprints_available": 0-6,
    "best_focus_time": "morning/afternoon",
    "main_conflicts": ["list of blocking events"]
  },
  "tips": ["productivity tips based on their calendar"]
}"""

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"sprint-suggest-{uuid.uuid4()}",
        system_message=system_prompt
    ).with_model("anthropic", "claude-sonnet-5-5")
    
    try:
        tz = user_preferences.get('timezone', 'UTC') if user_preferences else 'UTC'
        response = await chat.send_message(
            UserMessage(text=f"""Analyze this calendar for {target_str} and suggest sprint times.

Timezone: {tz}
Existing events:
{json.dumps(event_summary, indent=2)}

Suggest optimal sprint blocks for available time slots.""")
        )
        
        # Parse response
        response_text = response.strip()
        if response_text.startswith("```"):
            response_text = response_text.split("```")[1]
            if response_text.startswith("json"):
                response_text = response_text[4:]
        
        result = json.loads(response_text)
        result['generated_by'] = 'claude-ai'
        result['target_date'] = target_str
        return result
        
    except Exception as e:
        print(f"AI sprint suggestion error: {e}")
        return _basic_sprint_suggestion(events, target_date)


def _basic_sprint_suggestion(events: List[Dict], target_date: datetime) -> Dict:
    """Basic sprint suggestion without AI"""
    target_str = target_date.strftime('%Y-%m-%d')
    
    # Get blocked times
    blocked_times = []
    for e in events:
        start = e.get('start', {}).get('dateTime', '')
        end = e.get('end', {}).get('dateTime', '')
        if start.startswith(target_str):
            blocked_times.append((start, end))
    
    suggested_sprints = []
    for sprint in SPRINT_SCHEDULE:
        sprint_start = f"{target_str}T{sprint['start']}:00"
        sprint_end = f"{target_str}T{sprint['end']}:00"
        
        # Check for conflicts
        status = "available"
        conflict = None
        for blocked_start, blocked_end in blocked_times:
            if blocked_start < sprint_end and blocked_end > sprint_start:
                status = "blocked"
                conflict = "Existing event"
                break
        
        suggested_sprints.append({
            "sprint_number": sprint['sprint'],
            "sprint_name": sprint['name'],
            "suggested_start": sprint_start,
            "suggested_end": sprint_end,
            "status": status,
            "conflict": conflict,
            "recommendation": f"Focus on {sprint['category']} activities"
        })
    
    available = sum(1 for s in suggested_sprints if s['status'] == 'available')
    
    return {
        "suggested_sprints": suggested_sprints,
        "summary": {
            "sprints_available": available,
            "best_focus_time": "morning" if available >= 3 else "afternoon",
            "main_conflicts": [s['conflict'] for s in suggested_sprints if s['conflict']]
        },
        "tips": [
            "Protect your morning sprints for revenue and creative work",
            "Use Sprint 4 (afternoon) for email and admin tasks"
        ],
        "generated_by": "basic-algorithm",
        "target_date": target_str
    }


def create_sprint_calendar_event(sprint: Dict, user_timezone: str = 'UTC') -> Dict:
    """
    Create a Google Calendar event object for a sprint.
    
    Args:
        sprint: Sprint suggestion dict
        user_timezone: User's timezone
    
    Returns:
        Google Calendar event object ready for insertion
    """
    category = SPRINT_SCHEDULE[sprint['sprint_number'] - 1]['category'] if sprint['sprint_number'] <= 6 else 'administrative'
    color_map = {
        "revenue": "5",      # Yellow/gold
        "creative": "1",     # Lavender
        "relationship": "10", # Green
        "administrative": "8", # Gray
        "development": "9",   # Blue
    }
    
    return {
        "summary": f"🎯 Sprint {sprint['sprint_number']}: {sprint['sprint_name']}",
        "description": f"Ultradian Method© Sprint\n\nFocus: {sprint.get('recommendation', sprint['sprint_name'])}\n\n⏱️ 90 minutes of deep work\n🧠 No distractions\n✅ Check off your commitments",
        "start": {
            "dateTime": sprint['suggested_start'],
            "timeZone": user_timezone
        },
        "end": {
            "dateTime": sprint['suggested_end'],
            "timeZone": user_timezone
        },
        "colorId": color_map.get(category, "8"),
        "reminders": {
            "useDefault": False,
            "overrides": [
                {"method": "popup", "minutes": 5}
            ]
        }
    }
