import React from 'react';

const IdealCalendarView = ({ isDarkMode, events, selectedDate }) => {
  // Theme colors
  const cardBg = isDarkMode ? 'bg-[#202124]' : 'bg-[var(--surface)]';
  const textPrimary = isDarkMode ? 'text-white' : 'text-[var(--ink)]';
  const textSecondary = isDarkMode ? 'text-neutral-400' : 'text-[var(--text-secondary)]';
  const borderColor = isDarkMode ? 'border-neutral-800' : 'border-[var(--border-light)]';
  
  // Sprint definitions
  const sprints = [
    { sprint: 1, time: "7:30 - 9:00", label: "Revenue", color: "var(--app-action)", categories: ["revenue", "creative"] },
    { sprint: 0, time: "9:00 - 9:15", label: "Recovery", color: "#0F9D58", isRecovery: true },
    { sprint: 2, time: "9:15 - 10:45", label: "Creative", color: "#8B5CF6", categories: ["creative", "revenue", "development"] },
    { sprint: 0, time: "10:45 - 11:00", label: "Recovery", color: "#0F9D58", isRecovery: true },
    { sprint: 3, time: "11:00 - 12:30", label: "Relationship", color: "#0F9D58", categories: ["relationship", "creative"] },
    { sprint: 0, time: "12:30 - 1:15", label: "Lunch", color: "#0F9D58", isRecovery: true },
    { sprint: 4, time: "1:15 - 2:45", label: "Admin", color: "#5F6368", categories: ["administrative", "personal"] },
    { sprint: 0, time: "2:45 - 3:00", label: "Recovery", color: "#0F9D58", isRecovery: true },
    { sprint: 5, time: "3:00 - 4:30", label: "Development", color: "var(--app-action-hover)", categories: ["development", "administrative"] },
    { sprint: 0, time: "4:30 - 4:45", label: "Recovery", color: "#0F9D58", isRecovery: true },
    { sprint: 6, time: "4:45 - 6:15", label: "Completion", color: "var(--status-warning)", categories: ["personal", "administrative", "development"] },
  ];
  
  // Category colors
  const categoryColors = {
    revenue: "var(--app-action)",
    creative: "#8B5CF6",
    relationship: "#0F9D58",
    administrative: "#5F6368",
    development: "var(--app-action-hover)",
    personal: "#EC4899"
  };
  
  // Group events by category
  const eventsByCategory = {};
  const filteredEvents = events.filter(event => {
    const eventDate = event.start?.split('T')[0] || event.start;
    return eventDate === selectedDate;
  });
  
  filteredEvents.forEach(event => {
    const category = event.category || 'administrative';
    if (!eventsByCategory[category]) {
      eventsByCategory[category] = [];
    }
    eventsByCategory[category].push(event);
  });
  
  // Assign events to sprints
  const usedEvents = new Set();
  const sprintAssignments = sprints.map(sprint => {
    if (sprint.isRecovery) {
      return { ...sprint, events: [] };
    }
    
    const assignedEvents = [];
    
    // Find events that match this sprint's preferred categories
    for (const category of (sprint.categories || [])) {
      const categoryEvents = eventsByCategory[category] || [];
      for (const event of categoryEvents) {
        const eventKey = `${event.title}_${event.id}`;
        if (!usedEvents.has(eventKey)) {
          assignedEvents.push(event);
          usedEvents.add(eventKey);
          if (assignedEvents.length >= 3) break; // Max 3 per sprint
        }
      }
      if (assignedEvents.length >= 3) break;
    }
    
    return { ...sprint, events: assignedEvents };
  });
  
  // Find unassigned events
  const unassignedEvents = filteredEvents.filter(event => {
    const eventKey = `${event.title}_${event.id}`;
    return !usedEvents.has(eventKey);
  });
  
  return (
    <div className={`${cardBg} rounded-2xl border ${borderColor} overflow-hidden h-full`}>
      {/* Header */}
      <div className={`p-4 border-b ${borderColor}`}>
        <div className="flex items-center gap-2">
          <div className="w-2 h-2 rounded-full bg-green-500"></div>
          <h2 className={`font-semibold ${textPrimary}`}>Ideal Schedule</h2>
        </div>
        <p className={`text-xs ${textSecondary} mt-1`}>
          Events reorganized by Ultradian Method©
        </p>
      </div>
      
      {/* Sprint List */}
      <div className="p-4 space-y-2 overflow-y-auto" style={{ maxHeight: 'calc(100% - 80px)' }}>
        {sprintAssignments.map((sprint, index) => (
          <div 
            key={index}
            className={`rounded-lg p-3 ${
              sprint.isRecovery 
                ? 'bg-green-500/10 border border-green-500/20' 
                : isDarkMode ? 'bg-neutral-800' : 'bg-[var(--section-tint)]'
            }`}
          >
            {/* Sprint Header */}
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <div 
                  className="w-2 h-2 rounded-full"
                  style={{ backgroundColor: sprint.color }}
                />
                {sprint.sprint > 0 && (
                  <span className={`text-xs font-medium px-1.5 py-0.5 rounded ${isDarkMode ? 'bg-neutral-700' : 'bg-[var(--border-light)]'} ${textSecondary}`}>
                    S{sprint.sprint}
                  </span>
                )}
                <span className={`text-sm font-medium ${sprint.isRecovery ? 'text-green-500' : textPrimary}`}>
                  {sprint.label}
                </span>
              </div>
              <span className={`text-xs ${textSecondary}`}>{sprint.time}</span>
            </div>
            
            {/* Events in this sprint */}
            {sprint.events && sprint.events.length > 0 ? (
              <div className="space-y-1 ml-4">
                {sprint.events.map((event, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <div 
                      className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                      style={{ backgroundColor: categoryColors[event.category] || '#5F6368' }}
                    />
                    <span className={`text-sm ${textPrimary} truncate`}>
                      {event.title}
                    </span>
                  </div>
                ))}
              </div>
            ) : !sprint.isRecovery ? (
              <p className={`text-xs ${textSecondary} ml-4 italic`}>
                Open - schedule {sprint.label.toLowerCase()} work
              </p>
            ) : (
              <p className={`text-xs text-green-500 ml-4`}>
                No screens - rest & recover
              </p>
            )}
          </div>
        ))}
        
        {/* Unassigned Events */}
        {unassignedEvents.length > 0 && (
          <div className="mt-4 p-3 rounded-lg border border-status-warning/30 bg-status-warning/5">
            <p className="text-xs font-medium text-[var(--status-warning)] mb-2">
              Needs Rescheduling ({unassignedEvents.length})
            </p>
            <div className="space-y-1">
              {unassignedEvents.map((event, i) => (
                <div key={i} className="flex items-center gap-2">
                  <div 
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: categoryColors[event.category] || '#5F6368' }}
                  />
                  <span className={`text-xs ${textSecondary} truncate`}>
                    {event.title}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default IdealCalendarView;
