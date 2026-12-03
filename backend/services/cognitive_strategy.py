"""
Cognitive Strategy System - Upsprint.io
Based on Ultradian Rhythm science and cognitive load theory

This module provides:
- Task-Energy Matching
- Cognitive Load Tracking
- Context Switch Protection
- Recovery Optimization
- Predictive Performance Analytics
"""

from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any
from pydantic import BaseModel, Field
import uuid


# =============================================================================
# COGNITIVE LOAD DEFINITIONS
# =============================================================================

COGNITIVE_LOAD_TYPES = {
    "deep": {
        "name": "Deep Work",
        "description": "Complex problem-solving, creative work, strategic thinking",
        "energy_cost": 3,
        "optimal_sprints": [1, 2],  # Morning sprints
        "color": "#DC2626",  # Red
        "examples": ["Writing", "Coding", "Analysis", "Strategy", "Design"]
    },
    "moderate": {
        "name": "Focused Work",
        "description": "Tasks requiring attention but not peak cognition",
        "energy_cost": 2,
        "optimal_sprints": [2, 3, 4],  # Mid-day
        "color": "#F97316",  # Orange
        "examples": ["Meetings", "Calls", "Reviews", "Planning", "Research"]
    },
    "light": {
        "name": "Light Work",
        "description": "Routine tasks, administrative work",
        "energy_cost": 1,
        "optimal_sprints": [4, 5, 6],  # Afternoon/Evening
        "color": "#22C55E",  # Green
        "examples": ["Email", "Filing", "Scheduling", "Updates", "Browsing"]
    },
    "recovery": {
        "name": "Recovery",
        "description": "Restorative activities, breaks",
        "energy_cost": 0,
        "optimal_sprints": [3, 5, 6],  # Between intense sprints
        "color": "#3B82F6",  # Blue
        "examples": ["Walking", "Stretching", "Meditation", "Snack", "Social"]
    }
}

# Sprint schedule with optimal cognitive activities
SPRINT_SCHEDULE = {
    1: {"time": "8:00 AM", "name": "Revenue Generation", "peak_energy": True, "optimal_load": ["deep", "moderate"]},
    2: {"time": "9:30 AM", "name": "Creative & Strategic", "peak_energy": True, "optimal_load": ["deep"]},
    3: {"time": "11:00 AM", "name": "Revenue Rhythm", "peak_energy": False, "optimal_load": ["moderate", "light"]},
    4: {"time": "12:30 PM", "name": "Administrative", "peak_energy": False, "optimal_load": ["moderate", "light"]},
    5: {"time": "2:00 PM", "name": "Field & Development", "peak_energy": False, "optimal_load": ["light", "recovery"]},
    6: {"time": "3:00 PM", "name": "Close Loops", "peak_energy": False, "optimal_load": ["light", "recovery"]},
}


# =============================================================================
# DATA MODELS
# =============================================================================

class EnergyState(BaseModel):
    """Current energy/cognitive state"""
    level: str = "medium"  # high, medium, low, depleted
    score: int = Field(default=70, ge=0, le=100)  # 0-100
    last_updated: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    factors: Dict[str, Any] = Field(default_factory=dict)


class SprintCompletion(BaseModel):
    """Record of a completed sprint"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    sprint_slot: int
    started_at: datetime
    completed_at: datetime
    duration_minutes: int
    
    # Cognitive metrics
    energy_before: int = Field(ge=0, le=100)  # Self-reported 0-100
    energy_after: int = Field(ge=0, le=100)
    focus_quality: int = Field(ge=1, le=5)  # 1-5 stars
    
    # Task info
    commitment_id: Optional[str] = None
    cognitive_load: str = "moderate"
    task_completed: bool = False
    
    # Context
    interruptions: int = 0
    context_switches: int = 0
    
    # Computed
    energy_delta: int = 0  # energy_after - energy_before
    effectiveness_score: float = 0.0


class CognitiveSession(BaseModel):
    """Daily cognitive tracking session"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    date: str  # YYYY-MM-DD
    
    # Energy tracking
    morning_energy: Optional[int] = None
    current_energy: int = 70
    energy_history: List[Dict[str, Any]] = Field(default_factory=list)
    
    # Cognitive budget
    deep_work_budget_minutes: int = 240  # 4 hours default
    deep_work_used_minutes: int = 0
    total_focus_minutes: int = 0
    
    # Sprint completions
    sprints_completed: int = 0
    sprints_data: List[str] = Field(default_factory=list)  # Sprint completion IDs
    
    # Context switches
    total_context_switches: int = 0
    switch_warnings_shown: int = 0
    switch_warnings_heeded: int = 0
    
    # Recovery
    breaks_taken: int = 0
    recovery_minutes: int = 0
    
    # Computed metrics
    cognitive_efficiency: float = 0.0  # Actual output vs. energy spent
    peak_hours_utilized: float = 0.0  # % of peak hours used for deep work
    
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class ContextSwitchEvent(BaseModel):
    """Record of a context switch"""
    id: str = Field(default_factory=lambda: str(uuid.uuid4()))
    user_id: str
    timestamp: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    
    from_task_id: Optional[str] = None
    from_task_type: str = "unknown"
    to_task_id: Optional[str] = None
    to_task_type: str = "unknown"
    
    similarity_score: float = 0.0  # 0-1, how similar the tasks are
    estimated_refocus_minutes: int = 15
    warning_shown: bool = False
    user_proceeded: bool = True


class RecoveryRecommendation(BaseModel):
    """Personalized recovery recommendation"""
    type: str  # physical, mental, visual, social
    activity: str
    duration_minutes: int
    reason: str
    priority: int = 1


class WeeklyReport(BaseModel):
    """Weekly cognitive performance report"""
    user_id: str
    week_start: str
    week_end: str
    
    # Summary stats
    total_deep_work_hours: float
    total_focus_hours: float
    average_energy: float
    sprints_completed: int
    
    # Patterns
    peak_performance_hours: List[str]
    most_productive_days: List[str]
    cognitive_load_distribution: Dict[str, float]
    
    # Trends
    deep_work_trend: float  # % change from last week
    energy_trend: float
    efficiency_trend: float
    
    # Insights
    insights: List[str]
    recommendations: List[str]
    
    generated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# =============================================================================
# COGNITIVE STRATEGY ENGINE
# =============================================================================

class CognitiveStrategyEngine:
    """Main engine for cognitive strategy calculations"""
    
    def __init__(self, db):
        self.db = db
    
    async def get_or_create_session(self, user_id: str, date: str) -> CognitiveSession:
        """Get or create a cognitive session for today"""
        session = await self.db.cognitive_sessions.find_one(
            {"user_id": user_id, "date": date},
            {"_id": 0}
        )
        
        if session:
            return CognitiveSession(**session)
        
        # Create new session
        new_session = CognitiveSession(
            user_id=user_id,
            date=date
        )
        
        await self.db.cognitive_sessions.insert_one(new_session.model_dump())
        return new_session
    
    async def update_energy(self, user_id: str, energy_level: int, source: str = "manual") -> EnergyState:
        """Update user's current energy level"""
        date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        await self.get_or_create_session(user_id, date)
        
        # Add to history
        energy_entry = {
            "level": energy_level,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "source": source
        }
        
        await self.db.cognitive_sessions.update_one(
            {"user_id": user_id, "date": date},
            {
                "$set": {"current_energy": energy_level, "updated_at": datetime.now(timezone.utc)},
                "$push": {"energy_history": energy_entry}
            }
        )
        
        # Determine level category
        if energy_level >= 80:
            level = "high"
        elif energy_level >= 50:
            level = "medium"
        elif energy_level >= 25:
            level = "low"
        else:
            level = "depleted"
        
        return EnergyState(level=level, score=energy_level)
    
    def calculate_task_energy_fit(self, task_cognitive_load: str, current_energy: int, current_sprint: int) -> Dict[str, Any]:
        """Calculate how well a task fits current energy state"""
        load_info = COGNITIVE_LOAD_TYPES.get(task_cognitive_load, COGNITIVE_LOAD_TYPES["moderate"])
        sprint_info = SPRINT_SCHEDULE.get(current_sprint, SPRINT_SCHEDULE[4])
        
        # Energy fit score (0-100)
        energy_cost = load_info["energy_cost"]
        
        if energy_cost == 3:  # Deep work
            energy_fit = min(100, current_energy * 1.2) if current_energy >= 60 else current_energy * 0.5
        elif energy_cost == 2:  # Moderate
            energy_fit = current_energy
        elif energy_cost == 1:  # Light
            energy_fit = min(100, 50 + current_energy * 0.5)
        else:  # Recovery
            energy_fit = 100
        
        # Sprint fit score (0-100)
        if task_cognitive_load in sprint_info["optimal_load"]:
            sprint_fit = 100
        elif current_sprint in load_info["optimal_sprints"]:
            sprint_fit = 80
        else:
            sprint_fit = 50
        
        # Combined score
        overall_fit = (energy_fit * 0.6) + (sprint_fit * 0.4)
        
        # Generate recommendation
        if overall_fit >= 80:
            recommendation = "Great fit for right now!"
        elif overall_fit >= 60:
            recommendation = "Good choice, but not optimal"
        elif overall_fit >= 40:
            recommendation = "Consider a different task"
        else:
            recommendation = "This task may drain you - save for later"
        
        return {
            "overall_fit": round(overall_fit),
            "energy_fit": round(energy_fit),
            "sprint_fit": round(sprint_fit),
            "recommendation": recommendation,
            "task_type": load_info["name"],
            "energy_cost": energy_cost,
            "optimal_sprints": load_info["optimal_sprints"]
        }
    
    def get_task_suggestions(self, commitments: List[Dict], current_energy: int, current_sprint: int) -> List[Dict]:
        """Get task suggestions sorted by energy fit"""
        suggestions = []
        
        for task in commitments:
            if task.get("completed"):
                continue
            
            cognitive_load = task.get("cognitive_load", "moderate")
            fit = self.calculate_task_energy_fit(cognitive_load, current_energy, current_sprint)
            
            suggestions.append({
                "task_id": task.get("id"),
                "title": task.get("title"),
                "cognitive_load": cognitive_load,
                "priority": task.get("priority", "Med"),
                "fit_score": fit["overall_fit"],
                "recommendation": fit["recommendation"],
                "task_type": fit["task_type"],
                "energy_cost": fit["energy_cost"]
            })
        
        # Sort by fit score (best first)
        suggestions.sort(key=lambda x: (-x["fit_score"], x["energy_cost"]))
        
        return suggestions
    
    def calculate_context_switch_cost(self, from_task: Dict, to_task: Dict) -> Dict[str, Any]:
        """Calculate the cognitive cost of switching between tasks"""
        from_load = from_task.get("cognitive_load", "moderate")
        to_load = to_task.get("cognitive_load", "moderate")
        from_type = COGNITIVE_LOAD_TYPES.get(from_load, {}).get("name", "Unknown")
        to_type = COGNITIVE_LOAD_TYPES.get(to_load, {}).get("name", "Unknown")
        
        # Calculate similarity based on cognitive load
        load_similarity = 1.0 if from_load == to_load else 0.5
        
        # Check if same sprint slot (context continuity)
        sprint_similarity = 1.0 if from_task.get("sprint_slot") == to_task.get("sprint_slot") else 0.7
        
        # Overall similarity
        similarity = (load_similarity * 0.6) + (sprint_similarity * 0.4)
        
        # Estimate refocus time (higher for dissimilar tasks and deep work)
        base_refocus = 5  # minutes
        if to_load == "deep":
            base_refocus = 15
        elif to_load == "moderate":
            base_refocus = 10
        
        refocus_time = int(base_refocus * (2 - similarity))
        
        # Should we warn?
        should_warn = similarity < 0.7 and to_load in ["deep", "moderate"]
        
        return {
            "similarity_score": round(similarity, 2),
            "estimated_refocus_minutes": refocus_time,
            "should_warn": should_warn,
            "from_type": from_type,
            "to_type": to_type,
            "warning_message": f"Switching from {from_type} to {to_type} may cost ~{refocus_time} minutes of refocus time." if should_warn else None
        }
    
    def get_recovery_recommendations(self, energy_level: int, hours_worked: float, last_break_minutes_ago: int) -> List[RecoveryRecommendation]:
        """Get personalized recovery recommendations"""
        recommendations = []
        
        # Based on energy level
        if energy_level < 30:
            recommendations.append(RecoveryRecommendation(
                type="physical",
                activity="Take a 15-minute walk outside",
                duration_minutes=15,
                reason="Your energy is very low. Physical movement will help restore alertness.",
                priority=1
            ))
            recommendations.append(RecoveryRecommendation(
                type="nutrition",
                activity="Have a healthy snack and water",
                duration_minutes=10,
                reason="Low blood sugar may be affecting your focus.",
                priority=2
            ))
        elif energy_level < 50:
            recommendations.append(RecoveryRecommendation(
                type="mental",
                activity="5-minute breathing exercise",
                duration_minutes=5,
                reason="Quick mental reset to boost focus.",
                priority=1
            ))
        
        # Based on hours worked
        if hours_worked >= 4:
            recommendations.append(RecoveryRecommendation(
                type="physical",
                activity="Stretch break - neck, shoulders, back",
                duration_minutes=5,
                reason="You've been working for a while. Prevent muscle tension.",
                priority=2
            ))
        
        # Based on time since last break
        if last_break_minutes_ago > 90:
            recommendations.append(RecoveryRecommendation(
                type="visual",
                activity="20-20-20 eye rest (look 20ft away for 20 seconds)",
                duration_minutes=1,
                reason="Reduce eye strain from screen time.",
                priority=1
            ))
        
        # Default recommendation
        if not recommendations:
            recommendations.append(RecoveryRecommendation(
                type="mental",
                activity="Quick mindfulness moment - 3 deep breaths",
                duration_minutes=1,
                reason="Maintain your current energy level.",
                priority=3
            ))
        
        return sorted(recommendations, key=lambda x: x.priority)
    
    async def record_sprint_completion(self, user_id: str, sprint_data: Dict) -> SprintCompletion:
        """Record a completed sprint with cognitive metrics"""
        completion = SprintCompletion(
            user_id=user_id,
            sprint_slot=sprint_data.get("sprint_slot", 4),
            started_at=sprint_data.get("started_at", datetime.now(timezone.utc)),
            completed_at=sprint_data.get("completed_at", datetime.now(timezone.utc)),
            duration_minutes=sprint_data.get("duration_minutes", 45),
            energy_before=sprint_data.get("energy_before", 70),
            energy_after=sprint_data.get("energy_after", 60),
            focus_quality=sprint_data.get("focus_quality", 3),
            commitment_id=sprint_data.get("commitment_id"),
            cognitive_load=sprint_data.get("cognitive_load", "moderate"),
            task_completed=sprint_data.get("task_completed", False),
            interruptions=sprint_data.get("interruptions", 0),
            context_switches=sprint_data.get("context_switches", 0)
        )
        
        # Calculate derived metrics
        completion.energy_delta = completion.energy_after - completion.energy_before
        
        # Effectiveness: focus quality weighted by completion and energy preservation
        base_effectiveness = completion.focus_quality / 5.0
        completion_bonus = 0.2 if completion.task_completed else 0
        energy_factor = max(0, 1 + (completion.energy_delta / 100))
        interruption_penalty = completion.interruptions * 0.05
        
        completion.effectiveness_score = min(1.0, max(0, 
            (base_effectiveness + completion_bonus) * energy_factor - interruption_penalty
        ))
        
        # Save to database
        await self.db.sprint_completions.insert_one(completion.model_dump())
        
        # Update daily session
        date = completion.completed_at.strftime("%Y-%m-%d")
        
        deep_work_minutes = completion.duration_minutes if completion.cognitive_load == "deep" else 0
        
        await self.db.cognitive_sessions.update_one(
            {"user_id": user_id, "date": date},
            {
                "$inc": {
                    "sprints_completed": 1,
                    "deep_work_used_minutes": deep_work_minutes,
                    "total_focus_minutes": completion.duration_minutes,
                    "total_context_switches": completion.context_switches
                },
                "$push": {"sprints_data": completion.id},
                "$set": {"current_energy": completion.energy_after, "updated_at": datetime.now(timezone.utc)}
            },
            upsert=True
        )
        
        return completion
    
    async def generate_weekly_report(self, user_id: str) -> WeeklyReport:
        """Generate weekly cognitive performance report"""
        # Get date range for past week
        today = datetime.now(timezone.utc)
        week_start = (today - timedelta(days=7)).strftime("%Y-%m-%d")
        week_end = today.strftime("%Y-%m-%d")
        
        # Fetch sprint completions for the week
        completions = await self.db.sprint_completions.find({
            "user_id": user_id,
            "completed_at": {
                "$gte": datetime.fromisoformat(week_start + "T00:00:00+00:00"),
                "$lte": datetime.fromisoformat(week_end + "T23:59:59+00:00")
            }
        }, {"_id": 0}).to_list(100)
        
        # Calculate stats
        total_deep_minutes = sum(c.get("duration_minutes", 0) for c in completions if c.get("cognitive_load") == "deep")
        total_focus_minutes = sum(c.get("duration_minutes", 0) for c in completions)
        avg_energy = sum(c.get("energy_after", 50) for c in completions) / max(1, len(completions))
        
        # Analyze patterns
        hour_performance = {}
        day_performance = {}
        load_distribution = {"deep": 0, "moderate": 0, "light": 0, "recovery": 0}
        
        for c in completions:
            completed_at = c.get("completed_at")
            if isinstance(completed_at, str):
                completed_at = datetime.fromisoformat(completed_at.replace("Z", "+00:00"))
            
            hour = completed_at.hour
            day = completed_at.strftime("%A")
            load = c.get("cognitive_load", "moderate")
            
            if hour not in hour_performance:
                hour_performance[hour] = []
            hour_performance[hour].append(c.get("effectiveness_score", 0.5))
            
            if day not in day_performance:
                day_performance[day] = []
            day_performance[day].append(c.get("effectiveness_score", 0.5))
            
            load_distribution[load] = load_distribution.get(load, 0) + c.get("duration_minutes", 0)
        
        # Find peak hours
        peak_hours = sorted(hour_performance.items(), key=lambda x: sum(x[1])/len(x[1]) if x[1] else 0, reverse=True)[:3]
        peak_hour_names = [f"{h}:00" for h, _ in peak_hours]
        
        # Find productive days
        productive_days = sorted(day_performance.items(), key=lambda x: sum(x[1])/len(x[1]) if x[1] else 0, reverse=True)[:3]
        productive_day_names = [d for d, _ in productive_days]
        
        # Normalize load distribution to percentages
        total_load_minutes = sum(load_distribution.values()) or 1
        load_distribution = {k: round(v / total_load_minutes * 100, 1) for k, v in load_distribution.items()}
        
        # Generate insights
        insights = []
        recommendations = []
        
        if total_deep_minutes / 60 < 10:
            insights.append("Your deep work time was below target this week")
            recommendations.append("Try scheduling deep work during your peak hours")
        else:
            insights.append(f"Great job! You logged {round(total_deep_minutes/60, 1)} hours of deep work")
        
        if avg_energy < 50:
            insights.append("Your average energy was lower than optimal")
            recommendations.append("Consider taking more frequent breaks between sprints")
        
        if peak_hour_names:
            insights.append(f"Your most productive hours are around {', '.join(peak_hour_names[:2])}")
            recommendations.append(f"Schedule your hardest tasks during {peak_hour_names[0]}")
        
        return WeeklyReport(
            user_id=user_id,
            week_start=week_start,
            week_end=week_end,
            total_deep_work_hours=round(total_deep_minutes / 60, 1),
            total_focus_hours=round(total_focus_minutes / 60, 1),
            average_energy=round(avg_energy, 1),
            sprints_completed=len(completions),
            peak_performance_hours=peak_hour_names,
            most_productive_days=productive_day_names,
            cognitive_load_distribution=load_distribution,
            deep_work_trend=0.0,  # Would compare to previous week
            energy_trend=0.0,
            efficiency_trend=0.0,
            insights=insights,
            recommendations=recommendations
        )


# =============================================================================
# TASK CLASSIFICATION
# =============================================================================

def classify_task_cognitive_load(title: str, description: str = "") -> str:
    """Classify a task's cognitive load based on keywords"""
    text = (title + " " + (description or "")).lower()
    
    # Deep work indicators
    deep_keywords = ["write", "code", "design", "analyze", "create", "develop", "build", 
                     "strategy", "plan", "research", "solve", "architect", "compose"]
    
    # Light work indicators
    light_keywords = ["email", "reply", "check", "update", "review", "file", "organize",
                      "schedule", "book", "order", "pay", "submit", "send", "forward"]
    
    # Recovery indicators
    recovery_keywords = ["break", "walk", "lunch", "coffee", "exercise", "gym", "meditate",
                         "rest", "relax", "stretch", "nap"]
    
    # Count matches
    deep_score = sum(1 for kw in deep_keywords if kw in text)
    light_score = sum(1 for kw in light_keywords if kw in text)
    recovery_score = sum(1 for kw in recovery_keywords if kw in text)
    
    # Determine classification
    if recovery_score > 0:
        return "recovery"
    elif deep_score > light_score:
        return "deep"
    elif light_score > deep_score:
        return "light"
    else:
        return "moderate"


# =============================================================================
# BURNOUT DETECTION & ALERTS
# =============================================================================

class BurnoutIndicator(BaseModel):
    """Burnout risk assessment"""
    risk_level: str = "low"  # low, moderate, high, critical
    risk_score: int = Field(default=0, ge=0, le=100)
    indicators: List[str] = Field(default_factory=list)
    recommendations: List[str] = Field(default_factory=list)
    should_alert: bool = False


class BurnoutDetector:
    """Detects burnout patterns and triggers alerts"""
    
    def __init__(self, db):
        self.db = db
    
    async def analyze_burnout_risk(self, user_id: str) -> BurnoutIndicator:
        """Analyze user's recent patterns for burnout risk"""
        indicators = []
        recommendations = []
        risk_score = 0
        
        # Get last 7 days of cognitive sessions
        week_ago = (datetime.now(timezone.utc) - timedelta(days=7)).strftime("%Y-%m-%d")
        sessions = await self.db.cognitive_sessions.find({
            "user_id": user_id,
            "date": {"$gte": week_ago}
        }, {"_id": 0}).to_list(7)
        
        if not sessions:
            return BurnoutIndicator(risk_level="low", risk_score=0)
        
        # Indicator 1: Declining energy trend
        energy_values = [s.get("current_energy", 70) for s in sessions if s.get("current_energy")]
        if len(energy_values) >= 3:
            recent_avg = sum(energy_values[-3:]) / 3
            earlier_avg = sum(energy_values[:3]) / 3 if len(energy_values) >= 6 else energy_values[0]
            
            if recent_avg < earlier_avg - 15:
                risk_score += 25
                indicators.append("Energy levels declining over the past week")
                recommendations.append("Take a longer recovery break today")
        
        # Indicator 2: Consistently low energy
        avg_energy = sum(energy_values) / len(energy_values) if energy_values else 70
        if avg_energy < 40:
            risk_score += 30
            indicators.append("Average energy consistently below 40%")
            recommendations.append("Consider scheduling a recovery day")
        elif avg_energy < 55:
            risk_score += 15
            indicators.append("Average energy below optimal levels")
            recommendations.append("Increase recovery time between sprints")
        
        # Indicator 3: Excessive deep work without recovery
        total_deep_minutes = sum(s.get("deep_work_used_minutes", 0) for s in sessions)
        total_recovery = sum(s.get("recovery_minutes", 0) for s in sessions)
        
        if total_deep_minutes > 0:
            recovery_ratio = total_recovery / total_deep_minutes
            if recovery_ratio < 0.2:
                risk_score += 20
                indicators.append("Deep work to recovery ratio is too low")
                recommendations.append("For every 90 minutes of deep work, take at least 15-20 minutes of true recovery")
        
        # Indicator 4: Too many context switches
        total_switches = sum(s.get("total_context_switches", 0) for s in sessions)
        avg_daily_switches = total_switches / len(sessions) if sessions else 0
        
        if avg_daily_switches > 10:
            risk_score += 15
            indicators.append("High frequency of context switching")
            recommendations.append("Try batching similar tasks together to reduce cognitive drain")
        
        # Indicator 5: Declining sprint effectiveness
        completions = await self.db.sprint_completions.find({
            "user_id": user_id,
            "completed_at": {"$gte": datetime.fromisoformat(week_ago + "T00:00:00+00:00")}
        }, {"_id": 0}).to_list(50)
        
        if len(completions) >= 5:
            effectiveness_scores = [c.get("effectiveness_score", 0.5) for c in completions]
            recent_effectiveness = sum(effectiveness_scores[-5:]) / 5
            
            if recent_effectiveness < 0.4:
                risk_score += 20
                indicators.append("Sprint effectiveness has dropped significantly")
                recommendations.append("Focus on fewer, higher-quality sprints rather than quantity")
        
        # Indicator 6: Consecutive days without breaks
        days_without_proper_breaks = sum(1 for s in sessions if s.get("breaks_taken", 0) < 2)
        if days_without_proper_breaks >= 3:
            risk_score += 15
            indicators.append(f"{days_without_proper_breaks} days with insufficient breaks")
            recommendations.append("Schedule at least 2 proper breaks per day")
        
        # Determine risk level
        if risk_score >= 70:
            risk_level = "critical"
        elif risk_score >= 50:
            risk_level = "high"
        elif risk_score >= 30:
            risk_level = "moderate"
        else:
            risk_level = "low"
        
        # Should we alert?
        should_alert = risk_level in ["high", "critical"]
        
        # Add default recommendation if none
        if not recommendations:
            recommendations.append("Keep up the good work! Your cognitive patterns look healthy.")
        
        return BurnoutIndicator(
            risk_level=risk_level,
            risk_score=risk_score,
            indicators=indicators,
            recommendations=recommendations,
            should_alert=should_alert
        )
    
    async def send_burnout_alert_email(self, user: Dict[str, Any], burnout_data: BurnoutIndicator) -> bool:
        """Send burnout alert email to user"""
        try:
            # Import email service
            import sys
            sys.path.insert(0, '/app/backend')
            from emails import get_email_service, EmailRecipient
            
            email_service = get_email_service()
            
            user_email = user.get("email")
            user_name = user.get("name", user_email.split("@")[0])
            
            # Build alert email
            risk_colors = {
                "critical": "#DC2626",
                "high": "#F97316",
                "moderate": "#FBBF24",
                "low": "#22C55E"
            }
            
            html_content = f"""
            <html>
            <head>
                <style>
                    body {{ font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; line-height: 1.6; color: #333; }}
                    .container {{ max-width: 600px; margin: 0 auto; padding: 20px; }}
                    .header {{ background: {risk_colors.get(burnout_data.risk_level, "#F97316")}; color: white; padding: 30px; border-radius: 12px 12px 0 0; text-align: center; }}
                    .header h1 {{ margin: 0; font-size: 24px; }}
                    .content {{ background: #faf9f7; padding: 30px; border-radius: 0 0 12px 12px; }}
                    .section {{ background: white; border-radius: 8px; padding: 20px; margin-bottom: 20px; border: 1px solid #e5e2dc; }}
                    .section h2 {{ margin: 0 0 15px; color: #3d3d3d; font-size: 18px; }}
                    .indicator {{ padding: 10px; background: #FEF3C7; border-left: 4px solid #F59E0B; margin-bottom: 10px; border-radius: 4px; }}
                    .recommendation {{ padding: 10px; background: #ECFDF5; border-left: 4px solid #10B981; margin-bottom: 10px; border-radius: 4px; }}
                    .cta {{ display: block; text-align: center; background: #C5A059; color: white; padding: 15px 30px; border-radius: 8px; text-decoration: none; font-weight: 600; margin-top: 20px; }}
                    .footer {{ text-align: center; padding: 20px; color: #6b6b6b; font-size: 12px; }}
                    .risk-badge {{ display: inline-block; padding: 8px 16px; border-radius: 20px; font-weight: bold; color: white; background: {risk_colors.get(burnout_data.risk_level, "#F97316")}; }}
                </style>
            </head>
            <body>
                <div class="container">
                    <div class="header">
                        <h1>Cognitive Health Alert</h1>
                        <p>We've noticed some patterns that need attention</p>
                    </div>
                    <div class="content">
                        <div class="section" style="text-align: center;">
                            <p style="margin-bottom: 10px;">Your Current Burnout Risk Level:</p>
                            <span class="risk-badge">{burnout_data.risk_level.upper()}</span>
                            <p style="margin-top: 10px; color: #6b6b6b;">Risk Score: {burnout_data.risk_score}/100</p>
                        </div>
                        
                        <div class="section">
                            <h2>Warning Signs Detected</h2>
                            {"".join([f'<div class="indicator">{ind}</div>' for ind in burnout_data.indicators]) if burnout_data.indicators else '<p>No specific warnings at this time.</p>'}
                        </div>
                        
                        <div class="section">
                            <h2>Recommendations</h2>
                            {"".join([f'<div class="recommendation">{rec}</div>' for rec in burnout_data.recommendations])}
                        </div>
                        
                        <div class="section" style="background: #FEF3C7; border: 1px solid #F59E0B;">
                            <h2 style="color: #92400E;">Remember: Recovery is Not Optional</h2>
                            <p style="color: #78350F; margin: 0;">
                                The Ultradian Rhythm method only works when you honor both the execution AND recovery phases. 
                                Your brain needs these cycles to maintain peak performance.
                            </p>
                        </div>
                        
                        <a href="https://upsprint.io/focus" class="cta">Take a Recovery Break Now</a>
                    </div>
                    <div class="footer">
                        <p style="color:#C15E5F;">UpSprint.io - Protecting Your Cognitive Health</p>
                        <p>This alert was generated based on your recent activity patterns</p>
                    </div>
                </div>
            </body>
            </html>
            """
            
            recipient = EmailRecipient(email=user_email, name=user_name)
            
            result = email_service.send_email(
                recipient=recipient,
                subject=f"⚠️ Cognitive Health Alert - {burnout_data.risk_level.title()} Burnout Risk",
                html_content=html_content,
                tags=["burnout-alert", "ultradia", "cognitive-health"]
            )
            
            return result.get("status") == "sent"
            
        except Exception as e:
            print(f"Error sending burnout alert: {e}")
            return False
