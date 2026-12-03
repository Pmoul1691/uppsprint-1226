import fs from "fs";
import path from "path";

const readSource = (relativePath) =>
  fs.readFileSync(path.join(__dirname, relativePath), "utf8");

const RETIRED_LIGHT_TREATMENTS =
  /#(?:ffffff|dadce0|f8f9fa|ea4335)\b|\bbg-white\b|\b(?:text|bg|border|hover:bg)-neutral-\d+\b|shadow-\[[^\]]*rgba\(/gi;
const RETIRED_LIGHT_OR_BLUE_TREATMENTS =
  /#(?:ffffff|dadce0|f8f9fa|0f9d58|1a73e8|4285f4)\b|\bbg-white\b|\b(?:text|bg|border|hover:bg|focus:border)-neutral-(?:50|100|200|500)\b|\b(?:text|bg|border|border-t|hover:bg|focus:border)-blue-\d+\b/gi;

test("scheduled rooms use member-theme tokens instead of Material light literals", () => {
  const source = readSource("ScheduledRoomsSection.jsx");

  expect(source.match(RETIRED_LIGHT_TREATMENTS) || []).toEqual([]);
  expect(source).toContain("bg-[var(--surface)]");
  expect(source).toContain("border-[var(--border-light)]");
  expect(source).toContain("border-[var(--section-tint)]");
  expect(source).toContain("text-[var(--ink)]");
});

test("reachable sprint-room surfaces follow the shared theme with a neutral backdrop", () => {
  const modal = readSource("SprintRoomModal.jsx");
  const context = readSource("../contexts/SprintRoomContext.jsx");

  expect(modal.match(RETIRED_LIGHT_TREATMENTS) || []).toEqual([]);
  expect(context).not.toContain("border-[#dadce0]");
  expect(context).not.toContain("bg-white");
  expect(context).not.toContain("shadow-[0_8px_40px");
  expect(modal).toContain("bg-[var(--surface)]");
  expect(modal).toContain("bg-app-action");
  expect(modal).toContain('step === "live"');
  expect(modal).toContain('"relative w-full h-full bg-[var(--canvas)] overflow-hidden"');
  expect(context).toContain("bg-black/70");
});

test("recovery RGB channels match every theme-specific recovery color", () => {
  const css = readSource("../index.css");
  const tailwind = fs.readFileSync(
    path.join(__dirname, "../../tailwind.config.js"),
    "utf8",
  );

  const themeBlock = (selector) =>
    [...css.matchAll(new RegExp(`${selector.replace(".", "\\.")}\\s*\\{([\\s\\S]*?)\\n\\}`, "g"))].at(-1)[1];
  const expectRecovery = (block, hex, rgb) => {
    expect(block).toContain(`--recovery: ${hex};`);
    expect(block).toContain("--status-recovery: var(--recovery);");
    expect(block).toContain(`--status-recovery-rgb: ${rgb};`);
  };

  expectRecovery(themeBlock(":root"), "#3E9A64", "62 154 100");
  expectRecovery(themeBlock(".theme-app-dark"), "#5FBF86", "95 191 134");
  // Light compatibility scopes inherit the central recovery role. They may
  // not replace it with the former Google green.
  for (const selector of [".theme-warm", ".theme-app-warm"]) {
    expect(themeBlock(selector)).not.toMatch(/--(?:status-)?recovery:\s*#0f9d58/i);
  }
  expect(tailwind).toContain(
    "'status-recovery': 'rgb(var(--status-recovery-rgb) / <alpha-value>)'",
  );
});

test("authenticated light-mode sprint and planning surfaces use semantic tokens", () => {
  const sources = [
    "SprintRoomFocusCard.jsx",
    "SprintScheduleDay.jsx",
    "BirthdayCard.jsx",
    "AISmartPlanner.jsx",
    "AssessmentQuiz.jsx",
    "BrainHealthPopup.jsx",
    "SprintProgramEnrollModal.jsx",
    "BulkImportModal.jsx",
    "CalendarAnalysis.jsx",
    "CalendarGuide.jsx",
    "CalendarSelector.jsx",
    "CognitiveDashboard.jsx",
    "ExperiencesPage.jsx",
    "GoogleTasksImportModal.jsx",
    "IdealCalendarView.jsx",
    "InlinePrompt.jsx",
    "NotificationSettings.jsx",
    "OperatingPlansPage.jsx",
    "OperatingPlanTemplate.jsx",
    "QuickCapture.jsx",
    "ShareStreakCard.jsx",
    "TimezoneSelector.jsx",
    "VoiceToCommitment.jsx",
    "WhyTooltip.jsx",
    "WinsSection.jsx",
    "ui/enhanced-button.jsx",
    "ui/progress-indicator.jsx",
    "onboarding/FirstRunFlow.jsx",
    "onboarding/MethodExplainerModal.jsx",
  ].map(readSource);

  sources.forEach((source) => {
    expect(source).not.toMatch(/\bbg-white(?!\/)\b|\bbg-gray-(?:50|100|200)\b|\bborder-gray-\d+\b/);
  });

  expect(sources[0]).toContain("border-[var(--status-error)]");
  expect(sources[1]).toContain('const REST_COLOR = "var(--status-success)"');
  expect(sources[5]).toContain("border-t-app-action");
  expect(sources[6]).toContain("bg-status-success");
  expect(sources[7]).toContain("bg-[var(--surface)]");
  expect(sources[8]).toContain("bg-[var(--bg-primary)]");
  expect(sources[17]).toContain("bg-[var(--surface)]");
  expect(sources[22]).toContain("bg-[var(--surface)]");
});