"""
Calendar Weekly Analysis Service

Deep analysis of user's calendar using the Ultradian Method principles:
- Sprint structure implementation
- Cognitive recovery time assessment
- Weekly productivity patterns
- Reorganization suggestions
"""

import os
import json
import uuid
from datetime import datetime, timedelta
from typing import List, Dict, Any
from emergentintegrations.llm.chat import LlmChat, UserMessage

EMERGENT_LLM_KEY = os.environ.get('EMERGENT_LLM_KEY')

# Ultradian Method Constants
OPTIMAL_SPRINT_DURATION = 90  # minutes
OPTIMAL_RECOVERY_TIME = 15  # minutes between sprints
RECOMMENDED_SPRINTS_PER_DAY = 6
COGNITIVE_RECOVERY_MINIMUM = 2.5  # hours per day recommended

WEEKLY_ANALYSIS_PROMPT = """You are an expert productivity coach specializing in the Ultradian Method - a science-based approach to peak performance based on the brain's natural 90-minute ultradian rhythms.

## THE ULTRADIAN METHOD FRAMEWORK

### Core Principles:
1. **90-Minute Sprints**: The brain naturally cycles through 90-minute periods of high alertness followed by 20-minute periods of lower alertness (ultradian rhythms)
2. **Sprint Hierarchy**: Not all work is equal. The first 3 sprints of the day should be dedicated to highest-value activities:
   - Sprint 1 (8:00-9:30 · 75+15=90): Revenue Generation - Direct money-making activities
   - Sprint 2 (9:30-11:00 · 75+15=90): Creative & Strategic - Deep thinking, strategy
   - Sprint 3 (11:00-12:00 · 45+15=60): Revenue Rhythm - High-value connections
   - LUNCH (12:00-12:30 · 30 min): eat away from the desk
   - Sprint 4 (12:30-2:00 · 75+15=90): Administrative - Transactional, runs fine on tired attention
   - Sprint 5 (2:00-3:00 · 45+15=60): Field & Development - Learning, growth
   - Sprint 6 (3:00-4:00 · 45+15=60): Close Loops - Review, planning

3. **Cognitive Recovery**: Between sprints, the brain MUST have 15-20 minutes of recovery:
   - No screens, no email, no "quick tasks"
   - Movement, nature, or meditation
   - This recovery is where creativity and memory consolidation happen

4. **Energy Management**: Different tasks require different energy levels:
   - HIGH ENERGY: Sales calls, negotiations, creative writing, strategic planning
   - MEDIUM ENERGY: Meetings, collaboration, learning new skills
   - LOW ENERGY: Email, admin, routine tasks

### What Makes a GOOD Calendar:
- Clear 90-minute blocks for focused work
- Visible recovery time between blocks
- High-value activities in morning sprints
- Administrative tasks batched in afternoon
- At least 2.5 hours of "white space" for cognitive recovery
- No back-to-back meetings with no breaks

### What Makes a BAD Calendar:
- Fragmented time (many 30-minute gaps)
- Back-to-back meetings all day
- High-value work scheduled in afternoon
- No clear sprint structure
- Administrative tasks scattered throughout day
- No dedicated recovery time

## YOUR TASK

Analyze the provided weekly calendar data and provide a full assessment following this exact JSON structure:

{
  "overall_score": 0-100,
  "summary": "2-3 sentence executive summary of calendar health",
  
  "sprint_analysis": {
    "score": 0-100,
    "current_sprints_per_day": 0.0,
    "optimal_sprints_implemented": false,
    "morning_protection": "strong|weak|none",
    "findings": ["list of specific findings about sprint structure"],
    "issues": ["specific problems identified"]
  },
  
  "cognitive_recovery": {
    "score": 0-100,
    "daily_recovery_hours": 0.0,
    "has_adequate_breaks": true/false,
    "back_to_back_meetings": 0,
    "findings": ["findings about recovery time"],
    "issues": ["problems with recovery"]
  },
  
  "time_allocation": {
    "revenue_percentage": 0.0,
    "creative_percentage": 0.0,
    "relationship_percentage": 0.0,
    "administrative_percentage": 0.0,
    "development_percentage": 0.0,
    "first_3_sprints_percentage": 0.0,
    "assessment": "excellent|good|needs_improvement|poor"
  },
  
  "daily_patterns": {
    "best_day": "Monday",
    "worst_day": "Friday", 
    "consistent_structure": true/false,
    "daily_scores": {"Monday": 85, "Tuesday": 72, ...}
  },
  
  "reorganization_suggestions": [
    {
      "priority": "high|medium|low",
      "current_issue": "What's wrong currently",
      "suggested_change": "Specific actionable change",
      "expected_impact": "What improvement this will create",
      "implementation": "How to implement this change"
    }
  ],
  
  "quick_wins": [
    "Immediate actions that can be taken this week"
  ],
  
  "long_term_recommendations": [
    "Structural changes for sustained improvement"
  ],
  
  "weekly_action_plan": {
    "monday": "Specific focus/change for Monday",
    "tuesday": "...",
    "wednesday": "...",
    "thursday": "...",
    "friday": "..."
  }
}

Be specific, actionable, and encouraging. Reference actual events from their calendar when giving examples."""


async def analyze_weekly_calendar(
    events: List[Dict],
    start_date: datetime,
    end_date: datetime,
    user_timezone: str = "America/Chicago",
    use_ai: bool = False  # Default to fast analysis
) -> Dict[str, Any]:
    """
    Perform analysis of user's weekly calendar using Ultradian Method.
    
    Args:
        events: List of classified calendar events for the week
        start_date: Start of analysis period
        end_date: End of analysis period
        user_timezone: User's timezone
        use_ai: Whether to use AI analysis (slower but more detailed)
    
    Returns:
        Full analysis with scores, findings, and reorganization suggestions
    """
    # Prepare event data for analysis
    events_by_day = {}
    total_hours = 0
    category_hours = {
        "revenue": 0,
        "creative": 0,
        "relationship": 0,
        "administrative": 0,
        "development": 0,
        "personal": 0
    }
    
    for event in events:
        # Get event date - with safety checks
        try:
            start_obj = event.get('start')
            if not start_obj:
                continue
            
            if 'dateTime' in start_obj:
                event_datetime = start_obj['dateTime']
                event_date = event_datetime.split('T')[0]
            elif 'date' in start_obj:
                event_date = start_obj['date']
            else:
                continue
            
            # Get day of week
            dt = datetime.strptime(event_date, '%Y-%m-%d')
            day_name = dt.strftime('%A')
        except (ValueError, KeyError, TypeError) as e:
            print(f"Skipping event due to date parsing error: {e}")
            continue
        
        if day_name not in events_by_day:
            events_by_day[day_name] = []
        
        # Calculate duration
        duration_mins = _get_event_duration(event)
        duration_hours = duration_mins / 60
        total_hours += duration_hours
        
        # Track category
        category = event.get('category', 'administrative')
        if category in category_hours:
            category_hours[category] += duration_hours
        
        # Simplify event data for AI - only include essential info
        start_time_str = start_obj.get('dateTime', start_obj.get('date', ''))
        if 'T' in start_time_str:
            # Extract just time portion like "09:00"
            time_part = start_time_str.split('T')[1][:5]
        else:
            time_part = "all-day"
        
        events_by_day[day_name].append({
            "title": event.get('summary', 'Untitled')[:50],  # Truncate long titles
            "time": time_part,
            "duration": duration_mins,
            "category": category
        })
    
    # Sort events within each day by time
    for day in events_by_day:
        events_by_day[day].sort(key=lambda x: x['time'])
    
    # Prepare summary statistics
    num_days = (end_date - start_date).days + 1
    work_days = min(num_days, 5)  # Assume 5 work days max
    
    stats = {
        "total_events": len(events),
        "total_scheduled_hours": round(total_hours, 1),
        "avg_hours_per_day": round(total_hours / work_days, 1) if work_days > 0 else 0,
        "category_breakdown": {k: round(v, 1) for k, v in category_hours.items()},
        "category_percentages": {
            k: round(v / total_hours * 100, 1) if total_hours > 0 else 0 
            for k, v in category_hours.items()
        },
        "first_3_sprint_percentage": round(
            (category_hours["revenue"] + category_hours["creative"] + category_hours["relationship"]) 
            / total_hours * 100, 1
        ) if total_hours > 0 else 0
    }
    
    # By default, use fast enhanced analysis (no AI) - much faster response
    if not use_ai or not EMERGENT_LLM_KEY:
        return _enhanced_basic_analysis(events, events_by_day, stats, start_date, end_date)
    
    # AI analysis path (only if explicitly requested and key available)
    is_single_day = (start_date.date() == end_date.date())
    period_label = "single-day" if is_single_day else "weekly"

    daily_system_addendum = """

## DAILY ANALYSIS OVERRIDES
You are analyzing a SINGLE DAY, not a week. This means:
- Speak about TODAY (or this date), not "this week"
- `quick_wins` should be 2-4 things the user can change BEFORE the day starts or in the next hour
- `weekly_action_plan` should be returned as an EMPTY OBJECT {}, the user is not planning a whole week
- `daily_patterns.best_day` / `worst_day` should be set to the analyzed date (one value)
- `daily_patterns.daily_scores` should contain ONE key: the analyzed date
- `current_sprints_per_day` is just the count of sprint-shaped blocks on this day
- `daily_recovery_hours` is hours of recovery/white space on this day (not weekly average)
"""

    system_message_final = WEEKLY_ANALYSIS_PROMPT + (daily_system_addendum if is_single_day else "")

    chat = LlmChat(
        api_key=EMERGENT_LLM_KEY,
        session_id=f"{period_label}-analysis-{uuid.uuid4()}",
        system_message=system_message_final
    ).with_model("anthropic", "claude-sonnet-5-5")
    
    try:
        import asyncio
        
        analysis_header = (
            f"Analyze this user's single day on the calendar:\n\n**Date**: {start_date.strftime('%A, %B %d, %Y')}\n**Timezone**: {user_timezone}"
            if is_single_day
            else f"Analyze this user's weekly calendar data:\n\n**Date Range**: {start_date.strftime('%Y-%m-%d')} to {end_date.strftime('%Y-%m-%d')}\n**Timezone**: {user_timezone}"
        )

        closing_ask = (
            "Give a tight Ultradian Method read of this single day. The user is reviewing it BEFORE the day runs, so frame recommendations as 'do this before the day starts' or 'reshuffle these two blocks now'. Keep quick_wins concrete and immediately actionable."
            if is_single_day
            else "Please provide a full Ultradian Method analysis with specific, actionable recommendations for reorganizing this calendar to maximize productivity and ensure adequate cognitive recovery."
        )

        user_message = f"""{analysis_header}

**Summary Statistics**:
{json.dumps(stats, indent=2)}

**Events by Day**:
{json.dumps(events_by_day, indent=2)}

{closing_ask}"""

        # Add timeout of 45 seconds for AI response
        response = await asyncio.wait_for(
            chat.send_message(UserMessage(text=user_message)),
            timeout=45.0
        )
        
        # Parse JSON response
        response_text = response.strip()
        if response_text.startswith("```"):
            # Extract from code block
            parts = response_text.split("```")
            if len(parts) >= 2:
                response_text = parts[1]
                if response_text.startswith("json"):
                    response_text = response_text[4:]
        
        analysis = json.loads(response_text.strip())
        
        # Add metadata
        analysis["generated_by"] = "claude-sonnet-5-5"
        analysis["analysis_date"] = datetime.utcnow().isoformat()
        analysis["date_range"] = {
            "start": start_date.strftime('%Y-%m-%d'),
            "end": end_date.strftime('%Y-%m-%d')
        }
        analysis["raw_stats"] = stats
        
        return analysis
    
    except asyncio.TimeoutError:
        print("AI analysis timed out after 45 seconds, using basic analysis")
        return _enhanced_basic_analysis(events, events_by_day, stats, start_date, end_date)
    except json.JSONDecodeError as e:
        print(f"JSON parsing error in weekly analysis: {e}")
        print(f"Response was: {response_text[:500] if 'response_text' in dir() else 'N/A'}")
        return _enhanced_basic_analysis(events, events_by_day, stats, start_date, end_date)
    except Exception as e:
        print(f"Weekly analysis error: {e}")
        return _enhanced_basic_analysis(events, events_by_day, stats, start_date, end_date)


def _get_event_duration(event: Dict) -> int:
    """Get event duration in minutes"""
    try:
        start = event.get('start', {})
        end = event.get('end', {})
        
        if 'dateTime' in start and 'dateTime' in end:
            start_str = start['dateTime'].replace('Z', '+00:00')
            end_str = end['dateTime'].replace('Z', '+00:00')
            
            # Handle timezone offset
            if '+' in start_str or '-' in start_str[10:]:
                start_dt = datetime.fromisoformat(start_str)
                end_dt = datetime.fromisoformat(end_str)
            else:
                start_dt = datetime.fromisoformat(start_str)
                end_dt = datetime.fromisoformat(end_str)
            
            return int((end_dt - start_dt).total_seconds() / 60)
        elif 'date' in start:
            return 480  # All-day event = 8 hours
    except Exception as e:
        print(f"Duration calc error: {e}")
    return 60  # Default 1 hour


def _basic_weekly_analysis(events: List[Dict], start_date: datetime, end_date: datetime) -> Dict:
    """Basic analysis when AI is unavailable"""
    total_hours = sum(_get_event_duration(e) / 60 for e in events)
    num_days = (end_date - start_date).days + 1
    
    category_hours = {}
    for e in events:
        cat = e.get('category', 'administrative')
        duration = _get_event_duration(e) / 60
        category_hours[cat] = category_hours.get(cat, 0) + duration
    
    return {
        "overall_score": 50,
        "summary": f"Your calendar has {len(events)} events totaling {round(total_hours, 1)} hours across {num_days} days. Connect AI analysis for detailed recommendations.",
        "sprint_analysis": {
            "score": 50,
            "current_sprints_per_day": round(len(events) / num_days, 1),
            "optimal_sprints_implemented": False,
            "morning_protection": "unknown",
            "findings": ["AI analysis required for detailed sprint assessment"],
            "issues": []
        },
        "cognitive_recovery": {
            "score": 50,
            "daily_recovery_hours": 0,
            "has_adequate_breaks": None,
            "back_to_back_meetings": 0,
            "findings": ["AI analysis required for recovery assessment"],
            "issues": []
        },
        "time_allocation": {
            "revenue_percentage": round(category_hours.get('revenue', 0) / total_hours * 100, 1) if total_hours > 0 else 0,
            "creative_percentage": round(category_hours.get('creative', 0) / total_hours * 100, 1) if total_hours > 0 else 0,
            "relationship_percentage": round(category_hours.get('relationship', 0) / total_hours * 100, 1) if total_hours > 0 else 0,
            "administrative_percentage": round(category_hours.get('administrative', 0) / total_hours * 100, 1) if total_hours > 0 else 0,
            "development_percentage": round(category_hours.get('development', 0) / total_hours * 100, 1) if total_hours > 0 else 0,
            "first_3_sprints_percentage": 0,
            "assessment": "needs_improvement"
        },
        "reorganization_suggestions": [
            {
                "priority": "high",
                "current_issue": "Unable to perform AI analysis",
                "suggested_change": "Enable AI analysis for personalized recommendations",
                "expected_impact": "Get specific, actionable calendar optimization suggestions",
                "implementation": "Ensure API key is configured"
            }
        ],
        "quick_wins": [
            "Block 90-minute focus time each morning",
            "Add 15-minute breaks between meetings"
        ],
        "long_term_recommendations": [
            "Implement full Ultradian Method© sprint structure"
        ],
        "generated_by": "basic-algorithm",
        "analysis_date": datetime.utcnow().isoformat(),
        "date_range": {
            "start": start_date.strftime('%Y-%m-%d'),
            "end": end_date.strftime('%Y-%m-%d')
        }
    }


def _enhanced_basic_analysis(events: List[Dict], events_by_day: Dict, stats: Dict, start_date: datetime, end_date: datetime) -> Dict:
    """Enhanced basic analysis using pre-computed stats - no AI needed"""
    total_hours = stats.get('total_scheduled_hours', 0)
    num_days = (end_date - start_date).days + 1
    work_days = min(num_days, 5)
    
    # Calculate category percentages
    category_pct = stats.get('category_percentages', {})
    first_3_pct = stats.get('first_3_sprint_percentage', 0)
    
    # ========== MULTI-PERSPECTIVE SCORING SYSTEM ==========
    
    # 1. PRODUCTIVITY SCORE (0-100)
    # Based on percentage of time spent on high-value activities (revenue, creative, relationship)
    # Target: 66%+ of time on first 3 sprint categories
    productivity_score = min(100, int(first_3_pct * 1.5))
    productivity_assessment = (
        "excellent" if productivity_score >= 80 else
        "good" if productivity_score >= 60 else
        "needs_improvement" if productivity_score >= 40 else
        "poor"
    )
    
    # 2. EXECUTION SCORE (0-100)
    # Based on whether events are scheduled and structured (vs scattered/unplanned)
    # Measures: event density, consistent scheduling, time blocking
    events_per_day = len(events) / work_days if work_days > 0 else 0
    
    # Good execution = 4-8 structured events per day
    if 4 <= events_per_day <= 8:
        execution_base = 80
    elif 2 <= events_per_day < 4 or 8 < events_per_day <= 12:
        execution_base = 60
    elif events_per_day > 12:
        execution_base = 40  # Over-scheduled
    else:
        execution_base = 50  # Under-scheduled
    
    # Bonus for having variety of categories (well-rounded day)
    categories_used = sum(1 for cat, pct in category_pct.items() if pct > 5)
    execution_variety_bonus = min(20, categories_used * 5)
    
    execution_score = min(100, execution_base + execution_variety_bonus)
    execution_assessment = (
        "excellent" if execution_score >= 80 else
        "good" if execution_score >= 60 else
        "needs_improvement" if execution_score >= 40 else
        "poor"
    )
    
    # 3. SPRINT ADHERENCE SCORE (0-100)
    # Based on how well events align with Ultradian sprint structure
    # Ideal: Revenue/Creative in morning, Admin in afternoon
    sprint_adherence_score = 50  # Base score
    
    # Check morning vs afternoon distribution
    morning_high_value = 0
    afternoon_admin = 0
    total_categorized = 0
    
    for day, day_events in events_by_day.items():
        for event in day_events:
            time_str = event.get('time', '')
            category = event.get('category', 'administrative')
            
            if time_str and time_str != 'all-day':
                try:
                    hour = int(time_str.split(':')[0])
                    total_categorized += 1
                    
                    # Morning (before noon) should have high-value work
                    if hour < 12:
                        if category in ['revenue', 'creative', 'relationship']:
                            morning_high_value += 1
                    # Afternoon (after 1pm) is fine for admin
                    elif hour >= 13:
                        if category == 'administrative':
                            afternoon_admin += 1
                except:
                    pass
    
    if total_categorized > 0:
        morning_ratio = morning_high_value / total_categorized
        sprint_adherence_score = min(100, int(50 + (morning_ratio * 50)))
    
    sprint_adherence_assessment = (
        "excellent" if sprint_adherence_score >= 80 else
        "good" if sprint_adherence_score >= 60 else
        "needs_improvement" if sprint_adherence_score >= 40 else
        "poor"
    )
    
    # 4. LONGEVITY SCORE (0-100) - BURNOUT RISK INDICATOR
    # Based on cognitive break adherence
    # Low breaks = Low longevity = High burnout risk
    work_hours_available = work_days * 10  # 10 hours per day
    utilization = (total_hours / work_hours_available * 100) if work_hours_available > 0 else 0
    
    # Count back-to-back meetings (no breaks)
    back_to_back_count = 0
    total_transitions = 0
    
    for day, day_events in events_by_day.items():
        sorted_events = sorted(day_events, key=lambda x: x.get('time', '99:99'))
        for i in range(len(sorted_events) - 1):
            total_transitions += 1
            current_time = sorted_events[i].get('time', '')
            next_time = sorted_events[i + 1].get('time', '')
            current_duration = sorted_events[i].get('duration', 60)
            
            if current_time and next_time and current_time != 'all-day' and next_time != 'all-day':
                try:
                    current_hour = int(current_time.split(':')[0])
                    current_min = int(current_time.split(':')[1]) if ':' in current_time else 0
                    next_hour = int(next_time.split(':')[0])
                    next_min = int(next_time.split(':')[1]) if ':' in next_time else 0
                    
                    current_end_mins = current_hour * 60 + current_min + current_duration
                    next_start_mins = next_hour * 60 + next_min
                    
                    gap_mins = next_start_mins - current_end_mins
                    
                    # If gap is less than 15 minutes, it's back-to-back
                    if gap_mins < 15:
                        back_to_back_count += 1
                except:
                    pass
    
    # Calculate longevity score
    # Penalize: high utilization (>70%), back-to-back meetings, no recovery time
    longevity_base = 100
    
    # Utilization penalty (over 70% is concerning, over 85% is dangerous)
    if utilization > 85:
        longevity_base -= 40
    elif utilization > 70:
        longevity_base -= 25
    elif utilization > 60:
        longevity_base -= 10
    
    # Back-to-back penalty
    if total_transitions > 0:
        back_to_back_ratio = back_to_back_count / total_transitions
        longevity_base -= int(back_to_back_ratio * 40)
    
    longevity_score = max(0, min(100, longevity_base))
    
    # Longevity assessment with burnout warning
    if longevity_score >= 80:
        longevity_assessment = "sustainable"
        burnout_risk = "low"
    elif longevity_score >= 60:
        longevity_assessment = "moderate"
        burnout_risk = "moderate"
    elif longevity_score >= 40:
        longevity_assessment = "concerning"
        burnout_risk = "high"
    else:
        longevity_assessment = "unsustainable"
        burnout_risk = "critical"
    
    # ========== OVERALL SCORE ==========
    # Weighted combination of all four perspectives
    overall_score = int(
        (productivity_score * 0.30) +
        (execution_score * 0.20) +
        (sprint_adherence_score * 0.25) +
        (longevity_score * 0.25)
    )
    
    # Determine overall assessment
    if overall_score >= 80:
        overall_assessment = "excellent"
    elif overall_score >= 60:
        overall_assessment = "good"
    elif overall_score >= 40:
        overall_assessment = "needs_improvement"
    else:
        overall_assessment = "poor"
    
    # ========== GENERATE FINDINGS ==========
    sprint_findings = []
    sprint_issues = []
    
    if first_3_pct < 50:
        sprint_issues.append(f"Only {first_3_pct:.0f}% of time on high-value activities (target: 66%+)")
    else:
        sprint_findings.append(f"{first_3_pct:.0f}% of time dedicated to high-value work")
    
    admin_pct = category_pct.get('administrative', 0)
    if admin_pct > 40:
        sprint_issues.append(f"Administrative tasks taking {admin_pct:.0f}% of time (target: <25%)")
    
    recovery_findings = []
    recovery_issues = []
    
    if utilization > 80:
        recovery_issues.append(f"Calendar is {utilization:.0f}% full - no room for deep work or recovery")
    elif utilization > 60:
        recovery_findings.append(f"Calendar is {utilization:.0f}% scheduled - consider blocking focus time")
    else:
        recovery_findings.append(f"Good amount of open time ({100-utilization:.0f}%) for deep work")
    
    if back_to_back_count > 3:
        recovery_issues.append(f"{back_to_back_count} back-to-back meetings detected - high burnout risk")
    
    # Generate suggestions
    suggestions = []
    
    if productivity_score < 60:
        suggestions.append({
            "priority": "high",
            "current_issue": f"Low productivity score ({productivity_score}/100)",
            "suggested_change": "Block morning hours (8:00-12:00) for revenue and creative work only",
            "expected_impact": "Increase productive output by focusing peak energy hours",
            "implementation": "Decline or reschedule admin meetings before noon"
        })
    
    if longevity_score < 60:
        suggestions.append({
            "priority": "high",
            "current_issue": f"Burnout risk is {burnout_risk} (Longevity score: {longevity_score}/100)",
            "suggested_change": "Add 15-minute recovery breaks between all meetings",
            "expected_impact": "Restore cognitive function and prevent burnout",
            "implementation": "Set default meeting duration to 25 or 50 minutes"
        })
    
    if sprint_adherence_score < 60:
        suggestions.append({
            "priority": "medium",
            "current_issue": f"Sprint adherence is low ({sprint_adherence_score}/100)",
            "suggested_change": "Move high-value work to morning sprints (before noon)",
            "expected_impact": "Align work with natural energy cycles",
            "implementation": "Reschedule admin tasks to Sprint 4 (1:15-2:45 PM)"
        })
    
    if execution_score < 60:
        suggestions.append({
            "priority": "medium",
            "current_issue": f"Execution structure needs improvement ({execution_score}/100)",
            "suggested_change": "Implement consistent daily sprint structure",
            "expected_impact": "Better task completion and reduced decision fatigue",
            "implementation": "Use UpSprint.io to plan and track daily sprints"
        })
    
    if not suggestions:
        suggestions.append({
            "priority": "low",
            "current_issue": "Calendar is well-structured",
            "suggested_change": "Continue current practices and fine-tune",
            "expected_impact": "Maintain high performance",
            "implementation": "Review weekly and adjust as needed"
        })
    
    # Generate ideal day
    ideal_day = _generate_ideal_day(events_by_day, stats)
    
    return {
        "overall_score": overall_score,
        "overall_assessment": overall_assessment,
        "summary": f"Your calendar has {len(events)} events totaling {total_hours:.1f} hours. Overall score: {overall_score}/100 ({overall_assessment}).",
        
        # Multi-perspective scores
        "scores": {
            "productivity": {
                "score": productivity_score,
                "assessment": productivity_assessment,
                "description": "Time spent on high-value activities (revenue, creative, relationships)",
                "target": "66%+ of time on first 3 sprint categories"
            },
            "execution": {
                "score": execution_score,
                "assessment": execution_assessment,
                "description": "How well-structured and balanced your schedule is",
                "target": "4-8 focused events per day with variety"
            },
            "sprint_adherence": {
                "score": sprint_adherence_score,
                "assessment": sprint_adherence_assessment,
                "description": "Alignment with Ultradian sprint structure",
                "target": "High-value work in morning, admin in afternoon"
            },
            "longevity": {
                "score": longevity_score,
                "assessment": longevity_assessment,
                "description": "Sustainability and burnout risk indicator",
                "burnout_risk": burnout_risk,
                "target": "Adequate breaks and <70% calendar utilization",
                "warning": f"⚠️ Burnout risk is {burnout_risk.upper()}" if burnout_risk in ['high', 'critical'] else None
            }
        },
        
        "sprint_analysis": {
            "score": sprint_adherence_score,
            "current_sprints_per_day": round(events_per_day, 1),
            "optimal_sprints_implemented": first_3_pct >= 50,
            "morning_protection": "strong" if sprint_adherence_score >= 70 else ("weak" if sprint_adherence_score >= 40 else "none"),
            "findings": sprint_findings if sprint_findings else ["Schedule shows potential for improvement"],
            "issues": sprint_issues
        },
        "cognitive_recovery": {
            "score": longevity_score,
            "daily_recovery_hours": round((work_hours_available - total_hours) / work_days, 1) if work_days > 0 else 0,
            "has_adequate_breaks": back_to_back_count < 3,
            "back_to_back_meetings": back_to_back_count,
            "utilization_percentage": round(utilization, 1),
            "findings": recovery_findings if recovery_findings else ["Consider adding buffer time between meetings"],
            "issues": recovery_issues
        },
        "time_allocation": {
            "revenue_percentage": round(category_pct.get('revenue', 0), 1),
            "creative_percentage": round(category_pct.get('creative', 0), 1),
            "relationship_percentage": round(category_pct.get('relationship', 0), 1),
            "administrative_percentage": round(category_pct.get('administrative', 0), 1),
            "development_percentage": round(category_pct.get('development', 0), 1),
            "first_3_sprints_percentage": round(first_3_pct, 1),
            "assessment": overall_assessment
        },
        "daily_patterns": {
            "best_day": max(events_by_day.keys(), key=lambda d: len(events_by_day[d])) if events_by_day else "N/A",
            "worst_day": min(events_by_day.keys(), key=lambda d: len(events_by_day[d])) if events_by_day else "N/A",
            "consistent_structure": len(set(len(v) for v in events_by_day.values())) <= 2 if events_by_day else False,
            "daily_scores": {}
        },
        "ideal_day": ideal_day,
        "reorganization_suggestions": suggestions,
        "quick_wins": [
            "Block 8:00-9:30 AM tomorrow for your #1 revenue task",
            "Add 15-minute breaks between your next 3 meetings",
            "Move one admin task to after 1 PM"
        ] if longevity_score < 80 else [
            "Maintain your current break structure",
            "Consider batching similar tasks together",
            "Review and adjust sprint categories weekly"
        ],
        "long_term_recommendations": [
            "Implement the full 6-sprint Ultradian Method© structure",
            "Create recurring 'Focus Time' blocks on your calendar",
            "Set up auto-decline for meetings during Sprint 1-3 times"
        ],
        "generated_by": "enhanced-algorithm",
        "analysis_date": datetime.utcnow().isoformat(),
        "date_range": {
            "start": start_date.strftime('%Y-%m-%d'),
            "end": end_date.strftime('%Y-%m-%d')
        },
        "raw_stats": stats
    }


def _generate_ideal_day(events_by_day: Dict, stats: Dict, today_str: str = None) -> Dict:
    """Generate an ideal day schedule reorganizing TODAY's actual calendar items into sprints"""
    
    from datetime import datetime
    
    # Get today's day name if not provided
    if not today_str:
        today_str = datetime.now().strftime('%A')
    
    # Get today's events
    today_events = events_by_day.get(today_str, [])
    
    # If no events today, try to find the next day with events
    if not today_events:
        day_order = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
        for day in day_order:
            if day in events_by_day and events_by_day[day]:
                today_events = events_by_day[day]
                today_str = day
                break
    
    # Categorize today's events
    events_by_category = {
        "revenue": [],
        "creative": [],
        "relationship": [],
        "administrative": [],
        "development": [],
        "personal": []
    }
    
    category_colors = {
        'revenue': '#D4AF37',
        'creative': '#A855F7', 
        'relationship': '#22C55E',
        'administrative': '#6B7280',
        'development': '#3B82F6',
        'personal': '#EC4899'
    }
    
    for event in today_events:
        category = event.get('category', 'administrative')
        if category in events_by_category:
            events_by_category[category].append({
                "title": event.get('title', 'Task'),
                "time": event.get('time', ''),
                "duration": event.get('duration', 60),
                "original_time": event.get('time', ''),
                "category": category
            })
    
    # Build the "Current Schedule"
    current_schedule = []
    sorted_events = sorted(today_events, key=lambda x: x.get('time', '99:99'))
    
    for event in sorted_events:
        time_str = event.get('time', '')
        if time_str == 'all-day':
            time_display = "All Day"
        elif time_str:
            try:
                hour = int(time_str.split(':')[0])
                minute = time_str.split(':')[1] if ':' in time_str else '00'
                period = 'AM' if hour < 12 else 'PM'
                display_hour = hour if hour <= 12 else hour - 12
                if display_hour == 0:
                    display_hour = 12
                time_display = f"{display_hour}:{minute} {period}"
            except:
                time_display = time_str
        else:
            time_display = "Unscheduled"
        
        category = event.get('category', 'administrative')
        
        current_schedule.append({
            "time": time_display,
            "activity": event.get('title', 'Task'),
            "category": category.capitalize(),
            "duration": event.get('duration', 60),
            "color": category_colors.get(category, '#6B7280')
        })
    
    # Define sprint slots with their preferred categories
    sprint_definitions = [
        {
            "sprint": 1, 
            "time": "8:00 AM - 9:15 AM", 
            "label": "Sprint 1: Revenue Generation",
            "preferred_categories": ["revenue", "creative"],
            "color": "#D4AF37",
            "description": "Peak mental energy - highest-value work (75 focus + 15 recovery)"
        },
        {
            "sprint": 2, 
            "time": "9:30 AM - 10:45 AM", 
            "label": "Sprint 2: Creative & Strategic",
            "preferred_categories": ["creative", "revenue", "development"],
            "color": "#A855F7",
            "description": "Deep thinking and strategic work (75 focus + 15 recovery)"
        },
        {
            "sprint": 3, 
            "time": "11:00 AM - 11:45 AM", 
            "label": "Sprint 3: Revenue Rhythm",
            "preferred_categories": ["relationship", "creative"],
            "color": "#22C55E",
            "description": "Meetings, calls, and connections (45 focus + 15 recovery)"
        },
        {
            "sprint": 4, 
            "time": "12:30 PM - 1:45 PM", 
            "label": "Sprint 4: Administrative",
            "preferred_categories": ["administrative", "personal"],
            "color": "#6B7280",
            "description": "Email, admin, and routine tasks - transactional (75 focus + 15 recovery)"
        },
        {
            "sprint": 5, 
            "time": "2:00 PM - 2:45 PM", 
            "label": "Sprint 5: Field & Development",
            "preferred_categories": ["development", "administrative"],
            "color": "#3B82F6",
            "description": "Learning and growth activities (45 focus + 15 recovery)"
        },
        {
            "sprint": 6, 
            "time": "3:00 PM - 3:45 PM", 
            "label": "Sprint 6: Close Loops",
            "preferred_categories": ["personal", "administrative", "development"],
            "color": "#F59E0B",
            "description": "Review and next-day planning (45 focus + 15 recovery)"
        },
    ]
    
    # Build ideal schedule - place ALL events into appropriate sprints
    ideal_schedule = []
    used_events = set()
    
    for sprint_def in sprint_definitions:
        sprint_events = []
        
        # First pass: Find events matching preferred categories
        for pref_cat in sprint_def["preferred_categories"]:
            for event in events_by_category.get(pref_cat, []):
                event_key = f"{event['title']}_{event.get('time', '')}"
                if event_key not in used_events:
                    sprint_events.append(event)
                    used_events.add(event_key)
                    # Limit to reasonable number per sprint (90 mins = ~3-4 events)
                    if len(sprint_events) >= 4:
                        break
            if len(sprint_events) >= 4:
                break
        
        # Add the sprint block with its events
        if sprint_events:
            ideal_schedule.append({
                "sprint": sprint_def["sprint"],
                "time": sprint_def["time"],
                "label": sprint_def["label"],
                "color": sprint_def["color"],
                "description": sprint_def["description"],
                "events": [
                    {
                        "title": e["title"],
                        "duration": e["duration"],
                        "original_time": e.get("original_time", ""),
                        "category": e.get("category", "administrative"),
                        "color": category_colors.get(e.get("category", "administrative"), "#6B7280")
                    }
                    for e in sprint_events
                ],
                "is_open": False
            })
        else:
            # No events assigned - mark as open time
            ideal_schedule.append({
                "sprint": sprint_def["sprint"],
                "time": sprint_def["time"],
                "label": sprint_def["label"],
                "color": sprint_def["color"],
                "description": sprint_def["description"],
                "events": [],
                "is_open": True,
                "suggestion": f"Block this time for {sprint_def['preferred_categories'][0]} work"
            })
        
        # Add recovery break after each sprint (except last)
        if sprint_def["sprint"] < 6:
            recovery_times = {
                1: "9:15 AM - 9:30 AM",
                2: "10:45 AM - 11:00 AM", 
                3: "11:45 AM - 12:30 PM",
                4: "1:45 PM - 2:00 PM",
                5: "2:45 PM - 3:00 PM"
            }
            ideal_schedule.append({
                "sprint": 0,
                "time": recovery_times.get(sprint_def["sprint"], ""),
                "label": "Recovery Break" if sprint_def["sprint"] != 3 else "Recovery + Lunch Break",
                "color": "#4ADE80",
                "description": "Move. No input. Phone in the drawer." if sprint_def["sprint"] != 3 else "15-min recovery, then a 30-min lunch away from the desk",
                "events": [],
                "is_recovery": True
            })
    
    # Find any unassigned events
    unassigned_events = []
    for cat, cat_events in events_by_category.items():
        for event in cat_events:
            event_key = f"{event['title']}_{event.get('time', '')}"
            if event_key not in used_events:
                unassigned_events.append({
                    "title": event["title"],
                    "category": cat,
                    "original_time": event.get("time", ""),
                    "color": category_colors.get(cat, "#6B7280")
                })
    
    # Generate improvement notes
    improvement_notes = []
    
    revenue_count = len(events_by_category.get('revenue', []))
    admin_count = len(events_by_category.get('administrative', []))
    relationship_count = len(events_by_category.get('relationship', []))
    
    if revenue_count > 0:
        improvement_notes.append(f"✓ You have {revenue_count} revenue task(s) - schedule these in Sprint 1")
    else:
        improvement_notes.append("→ Block Sprint 1 (8:00-9:30 AM) for revenue-generating work")
    
    if admin_count > 3:
        improvement_notes.append(f"! You have {admin_count} admin tasks - batch these in Sprint 4 only")
    
    if relationship_count > 0:
        improvement_notes.append(f"✓ {relationship_count} meeting(s) should be in Sprint 3 (11:00 AM - 12:00 PM)")
    
    if len(today_events) == 0:
        improvement_notes = [
            "No events scheduled - perfect day to implement ideal sprint structure!",
            "Block Sprint 1 (8:00-9:30 AM) for your most important revenue task",
            "Schedule meetings in Sprint 3 (11:00 AM - 12:00 PM) only"
        ]
    
    return {
        "title": f"Your Ideal {today_str}",
        "subtitle": f"Reorganizing {len(today_events)} calendar item(s) into Ultradian sprints",
        "current_schedule": current_schedule,
        "ideal_schedule": ideal_schedule,
        "unassigned_events": unassigned_events,
        "events_count": len(today_events),
        "improvement_notes": improvement_notes,
        "key_principles": [
            "Sprints 1-3 (morning): High-value work when energy peaks",
            "15-20 min recovery breaks: Restore cognitive function",
            "Sprint 4 (afternoon): Batch all administrative tasks",
            "Sprint 6 (end of day): Review and plan tomorrow"
        ]
    }
