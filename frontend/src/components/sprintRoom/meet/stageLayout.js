export const stageLayoutFor = (participantCount, isPhone = false) => {
  const count = Math.max(0, Number(participantCount) || 0);
  if (count <= 1) return { mode: "solo", columns: 1, rows: 1, visibleCount: count, overflowCount: 0 };
  const maxVisible = isPhone ? 7 : 15;
  const visibleCount = Math.min(count, maxVisible);
  const overflowCount = Math.max(0, count - visibleCount);
  const cellCount = visibleCount + (overflowCount ? 1 : 0);
  const columns = isPhone ? 2 : count === 2 ? 2 : count <= 4 ? 2 : count <= 9 ? 3 : 4;
  const mode = count === 2 ? "pair" : count <= 4 ? "quad" : "adaptive";
  return {
    mode,
    columns,
    rows: Math.ceil(cellCount / columns),
    visibleCount,
    overflowCount,
  };
};

export default stageLayoutFor;
