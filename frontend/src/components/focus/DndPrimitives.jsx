import React from 'react';
import { useDraggable, useDroppable } from '@dnd-kit/core';

/* Draggable wrapper for a commitment card. */
export const DraggableCommitment = ({ commitment, children }) => {
  const { attributes, listeners, setNodeRef, transform, isDragging } = useDraggable({
    id: `commitment-${commitment.id}`,
    data: { commitment },
  });
  const style = {
    transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined,
    opacity: isDragging ? 0.4 : 1,
    cursor: isDragging ? "grabbing" : "grab",
    // Allow native vertical scrolling over a resting card; only lock touch
    // gestures once a drag is actually active so the page scrolls on mobile.
    touchAction: isDragging ? "none" : "pan-y",
  };
  return (
    <div ref={setNodeRef} style={style} {...listeners} {...attributes} data-testid={`draggable-commitment-${commitment.id}`}>
      {children}
    </div>
  );
};

/* Droppable wrapper for a sprint group. */
export const DroppableSprintGroup = ({ groupId, children }) => {
  const { setNodeRef, isOver } = useDroppable({
    id: `group-${groupId}`,
    data: { groupId },
  });
  return (
    <div
      ref={setNodeRef}
      className={`rounded-xl transition-colors ${isOver ? "bg-app-action/10 ring-2 ring-app-action/60" : ""}`}
      data-testid={`droppable-sprint-group-${groupId}`}
    >
      {children}
    </div>
  );
};
