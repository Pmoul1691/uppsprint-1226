import { mapCommitmentForFocus } from "./commitmentMapper";

test("preserves a Project action timeframe during immediate refresh", () => {
  const mapped = mapCommitmentForFocus({
    id: "commitment-1",
    title: "Donate unused items",
    due: "Next week",
    deadline: null,
    project_id: "project-1",
    estimated_minutes: 60,
  });

  expect(mapped.due).toBe("Next week");
  expect(mapped.deadline).toBeNull();
  expect(mapped.project_id).toBe("project-1");
  expect(mapped.estimatedMins).toBe(60);
});