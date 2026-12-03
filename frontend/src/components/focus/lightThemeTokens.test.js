import fs from "fs";
import path from "path";

const read = (relativePath) => fs.readFileSync(path.join(__dirname, relativePath), "utf8");

test("focus surfaces use the shared surface and border contract", () => {
  const sources = [
    "DayPlanCard.jsx",
    "ActiveTimerCard.jsx",
    "SprintRhythmBar.jsx",
    "../ScheduleRoomModal.jsx",
    "../SmartScheduleModal.jsx",
    "../coworking/LiveRoomsSection.jsx",
  ].map(read);

  sources.forEach((source) => {
    expect(source).toContain("var(--surface)");
    expect(source).toContain("var(--border-light)");
  });
  sources.forEach((source) => {
    // Official third-party identity marks keep their colors. Product surfaces
    // and controls must still use the shared palette.
    const productStyles = source.replace(/<svg\b[^>]*aria-label="Google"[\s\S]*?<\/svg>/g, '');
    expect(productStyles).not.toMatch(/#202124|#ea4335/i);
  });
});