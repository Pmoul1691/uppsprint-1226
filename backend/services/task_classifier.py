"""
AI Task Classifier based on the Ultradian Method
Uses Claude Sonnet 4.5 to analyze tasks and suggest optimal sprint assignment,
cognitive capacity, energy level, and priority.
"""

import os
import json
import uuid
from dotenv import load_dotenv
from emergentintegrations.llm.chat import LlmChat, UserMessage
from fastapi import HTTPException

load_dotenv()

EMERGENT_LLM_KEY = os.environ.get("EMERGENT_LLM_KEY")


def _planner_api_key():
    """Use the same managed Anthropic transport as the other planning tools."""
    if EMERGENT_LLM_KEY:
        return EMERGENT_LLM_KEY
    if os.environ.get("AI_INTEGRATIONS_ANTHROPIC_BASE_URL"):
        return "managed"
    raise HTTPException(
        status_code=503,
        detail="Planning is temporarily unavailable. Please try again later.",
    )

# Ultradian Method Classification System
CLASSIFICATION_SYSTEM_PROMPT = """You are an AI task classifier trained on the Ultradian Method - a productivity framework based on 90-minute work sprints aligned with the brain's natural ultradian rhythms.

Your job is to analyze task descriptions and classify them according to the Ultradian Method parameters.

## SPRINT TYPES (Based on optimal biological timing):

1. **Sprint 1 - Revenue Generation** (8:00-9:30 AM · 75 focus + 15 recovery = 90 total)
   - Tasks that directly generate income
   - Client work, sales calls, closing deals
   - Highest-value activities requiring peak cognitive function
   - Examples: Sales calls, proposal submissions, client deliverables, invoicing

2. **Sprint 2 - Creative & Strategic Work** (9:30-11:00 AM · 75 focus + 15 recovery = 90 total)
   - Deep thinking, problem-solving, planning
   - Content creation, strategy development
   - Requires high working memory (7-9 items)
   - Examples: Writing proposals, strategic planning, complex problem-solving, content creation

3. **Sprint 3 - Revenue Rhythm** (11:00 AM-12:00 PM · 45 focus + 15 recovery = 60 total)
   - CRM updates, networking, follow-ups
   - Nurturing existing relationships
   - Building brand and partnerships
   - Examples: Follow-up emails, LinkedIn engagement, client check-ins, networking

   *(LUNCH 12:00-12:30 PM · 30 min · eat away from the desk)*

4. **Sprint 4 - Administrative** (12:30-2:00 PM · 75 focus + 15 recovery = 90 total)
   - Email processing, scheduling, operations
   - Transactional work, admin runs fine on tired attention
   - Best for post-lunch energy dip
   - Examples: Email, calendar management, filing, data entry, routine paperwork

5. **Sprint 5 - Field & Development** (2:00-3:00 PM · 45 focus + 15 recovery = 60 total)
   - Skill development, research, learning
   - Professional growth activities
   - What you have left in the tank goes here
   - Examples: Online courses, reading, market research, skill practice

6. **Sprint 6 - Close Loops** (3:00-4:00 PM · 45 focus + 15 recovery = 60 total)
   - Reviewing accomplishments
   - Completing outstanding items
   - Planning next day's sprints
   - Examples: Day review, task cleanup, next-day planning, filing completed work

## COGNITIVE CAPACITY LEVELS:

- **HIGH**: Complex problem-solving, strategic thinking, creative work, deep analysis
  - Requires peak mental energy
  - Working memory: 7-9 simultaneous items
  - Best during morning (Sprints 1-2)

- **MEDIUM**: Relationship building, moderate planning, learning new concepts
  - Requires focused attention but not peak capacity
  - Working memory: 5-7 items
  - Best during midday (Sprint 3)

- **LOW**: Administrative tasks, routine operations, simple follow-ups
  - Requires minimal cognitive load
  - Working memory: 4-5 items
  - Best during afternoon dip (Sprint 4)

## ENERGY ALIGNMENT:

- **PEAK**: Morning hours (8:00 AM - 12:00 PM)
  - High cortisol and norepinephrine
  - Maximum alertness and focus
  - Ideal for revenue and strategic work

- **MODERATE**: Early afternoon (12:30 PM - 2:00 PM)
  - Transitioning energy levels
  - Good for administrative work

- **RECOVERY**: Late afternoon (2:00 PM - 4:00 PM)
  - Higher adenosine levels
  - Suitable for learning and wrap-up

## PRIORITY LEVELS:

- **NON_NEGOTIABLE**: Revenue-generating, strategic, relationship tasks (Sprints 1-3)
  - These sprints are "sacred" and should be protected
  - Directly impact business growth

- **FLEXIBLE**: Administrative, learning, completion tasks (Sprints 4-6)
  - Can be rescheduled if critical client needs arise
  - Important but not time-critical

## YOUR RESPONSE FORMAT:

Always respond with a valid JSON object containing:
{
  "sprint": 1-6 (number indicating recommended sprint),
  "sprint_name": "Name of the sprint",
  "sprint_description": "Brief description of why this sprint fits",
  "cognitive_capacity": "HIGH" | "MEDIUM" | "LOW",
  "cognitive_reasoning": "Why this cognitive level",
  "energy_alignment": "PEAK" | "MODERATE" | "RECOVERY",
  "energy_reasoning": "Why this energy level fits",
  "priority": "NON_NEGOTIABLE" | "FLEXIBLE",
  "priority_reasoning": "Why this priority level",
  "confidence": 0.0-1.0 (how confident you are in this classification),
  "alternative_sprint": null or 1-6 (if there's a close alternative),
  "tips": "Any specific tips for executing this task effectively"
}

Analyze the task thoroughly and provide the most accurate classification based on the Ultradian Method principles."""


async def classify_task(task_description: str, context: str = None) -> dict:
    """
    Classify a task using Claude Sonnet 4.5 based on the Ultradian Method.
    
    Args:
        task_description: The task text to classify
        context: Optional additional context (e.g., user's role, current projects)
    
    Returns:
        Dictionary with classification results
    """
    # Initialize Claude chat
    chat = LlmChat(
        api_key=_planner_api_key(),
        session_id=f"task-classifier-{uuid.uuid4()}",
        system_message=CLASSIFICATION_SYSTEM_PROMPT
    ).with_model("anthropic", "claude-sonnet-5-5")
    
    # Build the user message
    message_text = f"Classify this task: \"{task_description}\""
    if context:
        message_text += f"\n\nAdditional context: {context}"
    
    user_message = UserMessage(text=message_text)
    
    try:
        # Get classification from Claude
        response = await chat.send_message(user_message)
        
        # Parse JSON response
        # Sometimes the model wraps JSON in markdown code blocks
        response_text = response.strip()
        if response_text.startswith("```json"):
            response_text = response_text[7:]
        if response_text.startswith("```"):
            response_text = response_text[3:]
        if response_text.endswith("```"):
            response_text = response_text[:-3]
        
        classification = json.loads(response_text.strip())
        
        # Add metadata
        classification["task_description"] = task_description
        classification["model"] = "claude-sonnet-5-5"
        
        return classification
        
    except json.JSONDecodeError as e:
        # If JSON parsing fails, return a default classification with error
        return {
            "error": f"Failed to parse AI response: {str(e)}",
            "raw_response": response if 'response' in locals() else None,
            "sprint": 4,  # Default to admin sprint
            "sprint_name": "Administrative Excellence",
            "sprint_description": "Default assignment due to classification error",
            "cognitive_capacity": "LOW",
            "cognitive_reasoning": "Default assignment",
            "energy_alignment": "MODERATE",
            "energy_reasoning": "Default assignment",
            "priority": "FLEXIBLE",
            "priority_reasoning": "Default assignment",
            "confidence": 0.0,
            "alternative_sprint": None,
            "tips": "Please review this classification manually",
            "task_description": task_description,
            "model": "claude-sonnet-5-5"
        }
    except Exception as e:
        return {
            "error": str(e),
            "sprint": 4,
            "sprint_name": "Administrative Excellence",
            "sprint_description": "Default assignment due to error",
            "cognitive_capacity": "LOW",
            "cognitive_reasoning": "Error occurred",
            "energy_alignment": "MODERATE",
            "energy_reasoning": "Error occurred",
            "priority": "FLEXIBLE",
            "priority_reasoning": "Error occurred",
            "confidence": 0.0,
            "alternative_sprint": None,
            "tips": f"Error: {str(e)}",
            "task_description": task_description,
            "model": "claude-sonnet-5-5"
        }


async def classify_multiple_tasks(tasks: list[str], context: str = None) -> list[dict]:
    """
    Classify multiple tasks at once.
    
    Args:
        tasks: List of task descriptions
        context: Optional additional context
    
    Returns:
        List of classification results
    """
    results = []
    for task in tasks:
        classification = await classify_task(task, context)
        results.append(classification)
    return results


# AI Task Sorting System Prompt
TASK_SORTING_SYSTEM_PROMPT = """You are an AI task prioritization expert trained on the Ultradian Method - a productivity framework based on 90-minute work sprints aligned with the brain's natural ultradian rhythms.

Your job is to analyze a user's ENTIRE task list and create an optimized, prioritized daily plan.

## SPRINT SCHEDULE (6 sprints per day):
1. **Sprint 1 - Revenue Generation** (8:00-9:30 AM · 75+15=90) - Highest-value, income-generating work
2. **Sprint 2 - Creative & Strategic** (9:30-11:00 AM · 75+15=90) - Deep thinking, problem-solving
3. **Sprint 3 - Revenue Rhythm** (11:00 AM-12:00 PM · 45+15=60) - Networking, follow-ups
   *(LUNCH 12:00-12:30 PM · 30 min)*
4. **Sprint 4 - Administrative** (12:30-2:00 PM · 75+15=90) - Email, scheduling, routine tasks (transactional, runs fine on tired attention)
5. **Sprint 5 - Field & Development** (2:00-3:00 PM · 45+15=60) - Skill building, research
6. **Sprint 6 - Close Loops** (3:00-4:00 PM · 45+15=60) - Review, planning tomorrow

## PRIORITIZATION CRITERIA (in order of importance):

1. **DEADLINE URGENCY**: 
   - Overdue tasks = CRITICAL (assign to earliest available sprint)
   - Due today = HIGH priority
   - Due this week = MEDIUM priority
   - No deadline / Due later = LOW priority

2. **REVENUE IMPACT**:
   - Direct revenue tasks → Sprint 1 (non-negotiable)
   - Client deliverables → Sprints 1-2
   - Relationship/networking → Sprint 3

3. **COGNITIVE LOAD MATCHING**:
   - High cognitive tasks → Morning sprints (1-2) when cortisol peaks
   - Medium cognitive → Midday (Sprint 3)
   - Low cognitive → Afternoon (Sprints 4-6)

4. **TASK DEPENDENCIES**:
   - If Task B depends on Task A, schedule A first

## YOUR RESPONSE FORMAT:

Return a valid JSON object with this structure:
{
  "daily_plan": {
    "date": "YYYY-MM-DD",
    "sprints": [
      {
        "sprint_number": 1,
        "sprint_name": "Revenue Generation",
        "time_slot": "8:00 - 9:30 AM",
        "tasks": [
          {
            "task_id": "original_id_from_input",
            "title": "task title",
            "priority_score": 1-100,
            "priority_reason": "why this priority",
            "deadline_status": "overdue|due_today|due_this_week|no_deadline",
            "cognitive_load": "HIGH|MEDIUM|LOW",
            "estimated_duration": minutes
          }
        ],
        "sprint_focus": "brief summary of sprint goals"
      }
    ],
    "overflow_tasks": [
      {
        "task_id": "id",
        "title": "task title",
        "recommended_date": "YYYY-MM-DD",
        "reason": "why moved to another day"
      }
    ]
  },
  "summary": {
    "total_tasks": number,
    "tasks_scheduled_today": number,
    "tasks_overflowed": number,
    "critical_deadlines": ["list of overdue/due today tasks"],
    "daily_focus": "one sentence summary of the day's theme"
  },
  "recommendations": [
    "Strategic recommendations for the user"
  ]
}

## IMPORTANT RULES:
- Each sprint can hold 1-3 tasks max (90 minutes total)
- Overdue tasks MUST be scheduled today
- Revenue tasks MUST go in Sprint 1
- Don't overload - if too many tasks, overflow to tomorrow
- Consider task duration when scheduling
- Prioritize completing fewer tasks well over cramming many poorly"""


async def sort_and_prioritize_tasks(tasks: list[dict], user_context: str = None) -> dict:
    """
    Analyze all user tasks and create an optimized, prioritized daily plan.
    
    Args:
        tasks: List of task dictionaries with fields like:
            - id/commitment_id: unique identifier
            - title: task name
            - description: optional details
            - deadline/due_date: optional deadline
            - priority: user-set priority (high/medium/low)
            - status: pending/in_progress/completed
            - estimated_duration: optional time estimate
            - cognitive_load: optional (high/medium/low)
        user_context: Optional context about the user's role/goals
    
    Returns:
        Dictionary with optimized daily plan
    """
    # Filter to only pending/in-progress tasks
    active_tasks = [t for t in tasks if t.get("status") not in ["completed", "cancelled"]]
    
    if not active_tasks:
        return {
            "daily_plan": {
                "date": None,
                "sprints": [],
                "overflow_tasks": []
            },
            "summary": {
                "total_tasks": 0,
                "tasks_scheduled_today": 0,
                "tasks_overflowed": 0,
                "critical_deadlines": [],
                "daily_focus": "No pending tasks to schedule"
            },
            "recommendations": ["Great job! All tasks are complete. Consider planning ahead."]
        }
    
    # Prepare task list for AI
    task_summaries = []
    for t in active_tasks:
        task_summary = {
            "id": t.get("commitment_id") or t.get("id") or t.get("_id"),
            "title": t.get("title", "Untitled"),
            "description": t.get("description", ""),
            "deadline": t.get("deadline") or t.get("due_date") or t.get("due"),
            "priority": t.get("priority", "medium"),
            "status": t.get("status", "pending"),
            "estimated_duration": t.get("estimated_duration", 45),
            "cognitive_load": t.get("cognitive_load", "medium"),
            "sprint_slot": t.get("sprint_slot")
        }
        task_summaries.append(task_summary)
    
    # Initialize Claude chat
    chat = LlmChat(
        api_key=_planner_api_key(),
        session_id=f"task-sorter-{uuid.uuid4()}",
        system_message=TASK_SORTING_SYSTEM_PROMPT
    ).with_model("anthropic", "claude-sonnet-5-5")
    
    # Build the user message
    from datetime import datetime
    today = datetime.now().strftime("%Y-%m-%d")
    
    message_text = f"""Please analyze and prioritize these tasks for today ({today}):

TASKS:
{json.dumps(task_summaries, indent=2)}
"""
    
    if user_context:
        message_text += f"\n\nUSER CONTEXT: {user_context}"
    
    user_message = UserMessage(text=message_text)
    
    try:
        # Get sorting from Claude
        response = await chat.send_message(user_message)
        
        # Parse JSON response
        response_text = response.strip()
        if response_text.startswith("```json"):
            response_text = response_text[7:]
        if response_text.startswith("```"):
            response_text = response_text[3:]
        if response_text.endswith("```"):
            response_text = response_text[:-3]
        
        result = json.loads(response_text.strip())
        
        # Add metadata
        result["model"] = "claude-sonnet-5-5"
        result["generated_at"] = datetime.now().isoformat()
        
        return result
        
    except json.JSONDecodeError as e:
        return {
            "error": f"Failed to parse AI response: {str(e)}",
            "raw_response": response if 'response' in locals() else None,
            "daily_plan": {"date": today, "sprints": [], "overflow_tasks": []},
            "summary": {
                "total_tasks": len(active_tasks),
                "tasks_scheduled_today": 0,
                "tasks_overflowed": 0,
                "critical_deadlines": [],
                "daily_focus": "Error generating plan"
            },
            "recommendations": ["Please try again or manually prioritize tasks"]
        }
    except Exception as e:
        return {
            "error": str(e),
            "daily_plan": {"date": today, "sprints": [], "overflow_tasks": []},
            "summary": {
                "total_tasks": len(active_tasks),
                "tasks_scheduled_today": 0,
                "tasks_overflowed": 0,
                "critical_deadlines": [],
                "daily_focus": f"Error: {str(e)}"
            },
            "recommendations": [f"Error occurred: {str(e)}"]
        }


# Sprint metadata for UI display
SPRINT_METADATA = {
    1: {
        "name": "Revenue Generation",
        "time": "8:00 - 9:30 AM",
        "icon": "💰",
        "color": "#C5A059",
        "description": "Direct income-generating activities"
    },
    2: {
        "name": "Creative & Strategic",
        "time": "9:30 - 11:00 AM",
        "icon": "🧠",
        "color": "#8B5CF6",
        "description": "Deep thinking and problem-solving"
    },
    3: {
        "name": "Revenue Rhythm",
        "time": "11:00 AM - 12:00 PM",
        "icon": "🤝",
        "color": "#10B981",
        "description": "Networking and nurturing connections"
    },
    4: {
        "name": "Administrative",
        "time": "12:30 - 2:00 PM",
        "icon": "📋",
        "color": "#6B7280",
        "description": "Email, scheduling, operations"
    },
    5: {
        "name": "Field & Development",
        "time": "2:00 - 3:00 PM",
        "icon": "📚",
        "color": "#3B82F6",
        "description": "Skill building and research"
    },
    6: {
        "name": "Close Loops",
        "time": "3:00 - 4:00 PM",
        "icon": "✅",
        "color": "#F59E0B",
        "description": "Review and plan for tomorrow"
    }
}

COGNITIVE_LEVELS = {
    "HIGH": {"icon": "🔴", "color": "#DC143C", "description": "Peak mental energy required"},
    "MEDIUM": {"icon": "🟡", "color": "#F59E0B", "description": "Focused attention needed"},
    "LOW": {"icon": "🟢", "color": "#10B981", "description": "Minimal cognitive load"}
}

ENERGY_LEVELS = {
    "PEAK": {"icon": "⚡", "color": "#C5A059", "description": "Morning - high alertness"},
    "MODERATE": {"icon": "🔋", "color": "#6B7280", "description": "Midday - transitioning"},
    "RECOVERY": {"icon": "💤", "color": "#3B82F6", "description": "Afternoon - winding down"}
}

PRIORITY_LEVELS = {
    "NON_NEGOTIABLE": {"icon": "🔥", "color": "#DC143C", "description": "Sacred - protect this time"},
    "FLEXIBLE": {"icon": "⚡", "color": "#6B7280", "description": "Can be rescheduled if needed"}
}
