const { test, expect } = require("@playwright/test");

const SEEN_KEY = "upsprint-focus-quiz-seen-v1";
const ANSWERS_KEY = "upsprint-focus-quiz-answers-v1";
const focusAnswers = { clarity: 75, protectedTime: 75, distractions: 75, recovery: 75 };
const rhythmAnswers = { wake: "early", sleep: "early", sharpest: "early" };

async function startQuiz(page) {
  await page.goto("/");
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-dialog")).toBeVisible();
  await page.getByTestId("focus-quiz-start").click();
  await expect(page.getByTestId("focus-quiz-question")).toBeVisible();
}

async function answerChoices(page, answers) {
  for (const [id, value] of Object.entries(answers)) {
    await page.getByTestId(`focus-quiz-option-${id}-${value}`).check();
    await page.getByTestId("focus-quiz-next").click();
  }
}

for (const width of [1280, 390]) {
  test(`first visitor can request and finish the focus and chronotype quiz at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 850 });
    const transmittedAnswers = [];
    page.on("request", request => {
      if (request.postData()?.includes("protectedTime")) transmittedAnswers.push(request.url());
    });
    await startQuiz(page);
    await expect(page.getByTestId("focus-quiz-next")).toBeDisabled();
    await answerChoices(page, { ...focusAnswers, ...rhythmAnswers });
    await expect(page.getByTestId("focus-quiz-question")).toContainText("percentage of your workday");
    await expect(page.getByTestId("focus-quiz-next")).toBeDisabled();
    await page.getByTestId("focus-quiz-income-zero").click();
    await expect(page.getByTestId("focus-quiz-next")).toBeEnabled();
    await page.getByTestId("focus-quiz-next").click();
    await expect(page.getByTestId("focus-quiz-next")).toBeDisabled();
    await page.getByTestId("focus-quiz-availability-flexible").click();
    await page.getByTestId("focus-quiz-next").click();
    await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
    await expect(page.getByTestId("focus-quiz-chronotype")).toContainText("Morning type");
    await expect(page.getByTestId("focus-quiz-work-window")).toContainText("8 am to 4 pm");
    const result = page.getByTestId("focus-quiz-result");
    await expect(result).toContainText("Sprint 4");
    await expect(result).toContainText("75 minutes of focus, then 15 minutes of recovery.");
    await expect(page.getByTestId("focus-quiz-ideal-day")).toContainText("Your ideal day");
    await expect(page.getByTestId("focus-quiz-day-start")).toContainText("8 am");
    await expect(page.getByTestId("focus-quiz-day-stop")).toContainText("4 pm");
    await expect(page.getByTestId("focus-quiz-sprint-focus")).toHaveCount(4);
    await expect(page.getByTestId("focus-quiz-sprint-recovery")).toHaveCount(4);
    await expect(page.getByTestId("focus-quiz-day-block-sprint-1")).toContainText("Move your main Commitment forward");
    await expect(page.getByTestId("focus-quiz-day-block-sprint-1")).toContainText("9:45 am");
    await expect(page.getByTestId("focus-quiz-day-block-sprint-3")).toContainText("Calls, messages, and follow-through");
    const firstSprint = page.getByTestId("focus-quiz-day-block-sprint-1");
    await firstSprint.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(firstSprint.getByTestId("focus-quiz-sprint-focus")).toBeVisible();
    await expect(firstSprint.getByTestId("focus-quiz-sprint-recovery")).toBeVisible();
    await expect(firstSprint).toContainText("Put messages aside");
    await expect(firstSprint.getByTestId("focus-quiz-sprint-recovery")).toContainText("9:45 am to 10 am");
    await expect(result).toContainText("not a validated assessment");
    expect(await page.getByTestId("focus-quiz-dialog").evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
    expect(transmittedAnswers).toEqual([]);
    await page.getByTestId("focus-quiz-done").click();
    await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
    await page.reload();
    await page.waitForTimeout(1800);
    await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
    await page.getByTestId("focus-quiz-reopen").click();
    await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
    await page.getByTestId("focus-quiz-retake").click();
    await expect(page.getByTestId("focus-quiz-next")).toBeDisabled();
    await expect(page.getByTestId("focus-quiz-option-clarity-75")).not.toBeChecked();
  });
}

test("first visit stays quiet and requested quiz restores keyboard focus", async ({ page }) => {
  await page.goto("/");
  const dialog = page.getByTestId("focus-quiz-dialog");
  await page.waitForTimeout(1800);
  await expect(dialog).toHaveCount(0);
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute("aria-modal", "true");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(key => localStorage.getItem(key), SEEN_KEY)).toBe("1");
  await page.reload();
  await page.waitForTimeout(1800);
  await expect(dialog).toHaveCount(0);
  const opener = page.getByTestId("focus-quiz-reopen");
  await opener.click();
  for (let index = 0; index < 12; index += 1) {
    await page.keyboard.press(index % 2 ? "Shift+Tab" : "Tab");
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.getByTestId("focus-quiz-not-now").click();
  await expect(opener).toBeFocused();
  expect(await page.evaluate(() => document.body.style.overflow)).not.toBe("hidden");
});

test("a middle-type ideal day puts the main Commitment in its afternoon Sprint", async ({ page }) => {
  await page.addInitScript(({ seenKey, answersKey, draft }) => {
    localStorage.setItem(seenKey, "1");
    localStorage.setItem(answersKey, JSON.stringify(draft));
  }, {
    seenKey: SEEN_KEY, answersKey: ANSWERS_KEY,
    draft: { version: 1, answers: { ...focusAnswers, wake: "afternoon", sleep: "afternoon", sharpest: "afternoon", incomeShare: 25, availableStart: "flexible" } },
  });
  await page.goto("/");
  await page.getByTestId("focus-quiz-reopen").click();
  await expect(page.getByTestId("focus-quiz-day-start")).toContainText("9 am");
  await expect(page.getByTestId("focus-quiz-day-stop")).toContainText("5 pm");
  const sprint = page.getByTestId("focus-quiz-day-block-sprint-3");
  await expect(sprint).toContainText("Move your main Commitment forward");
  await sprint.locator("summary").click();
  await expect(sprint.getByTestId("focus-quiz-sprint-focus")).toBeVisible();
  await expect(sprint.getByTestId("focus-quiz-sprint-focus")).toContainText("1 pm to 2:15 pm");
  await expect(sprint.getByTestId("focus-quiz-sprint-recovery")).toContainText("2:15 pm to 2:30 pm");
});

test("a partial draft resumes at the first unanswered question after reload", async ({ page }) => {
  await startQuiz(page);
  await answerChoices(page, { clarity: 100, protectedTime: 25 });
  await page.getByTestId("focus-quiz-close").click();
  await page.reload();
  await page.getByTestId("focus-quiz-reopen").click();
  await page.getByTestId("focus-quiz-start").click();
  await expect(page.getByTestId("focus-quiz-question")).toContainText("notifications");
  await page.getByTestId("focus-quiz-back").click();
  await expect(page.getByTestId("focus-quiz-option-protectedTime-25")).toBeChecked();
});

test("fixed hours can cross midnight without changing the chronotype result", async ({ page }) => {
  await page.addInitScript(({ key, draft }) => {
    localStorage.setItem(key, JSON.stringify(draft));
  }, { key: ANSWERS_KEY, draft: { version: 1, answers: { ...focusAnswers, wake: "evening", sleep: "evening", sharpest: "evening", incomeShare: "not_relevant" } } });
  await startQuiz(page);
  await expect(page.getByTestId("focus-quiz-question")).toContainText("eight-hour workday starts");
  await page.getByTestId("focus-quiz-availability-fixed").click();
  await page.getByTestId("focus-quiz-start-time").fill("23:30");
  await page.getByTestId("focus-quiz-next").click();
  await expect(page.getByTestId("focus-quiz-chronotype")).toContainText("Evening type");
  await expect(page.getByTestId("focus-quiz-work-window")).toContainText("11:30 pm to 7:30 am next day");
  await expect(page.getByTestId("focus-quiz-day-start")).toContainText("11:30 pm");
  await expect(page.getByTestId("focus-quiz-day-stop")).toContainText("7:30 am next day");
  await expect(page.getByTestId("focus-quiz-day-block-sprint-1")).toContainText("1:15 am next day");
  await expect(page.getByTestId("focus-quiz-result")).toContainText("natural rhythm suggests");
  await page.getByTestId("focus-quiz-start-free").click();
  await expect(page).toHaveURL(/\/auth\?mode=signup$/);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
});

test("invalid saved answers do not create fabricated results", async ({ page }) => {
  await page.addInitScript(({ key }) => {
    localStorage.setItem(key, JSON.stringify({ version: 1, answers: { clarity: "100", wake: "wolf", incomeShare: 150 } }));
  }, { key: ANSWERS_KEY });
  await startQuiz(page);
  await expect(page.getByTestId("focus-quiz-next")).toBeDisabled();
  await expect(page.getByTestId("focus-quiz-score")).toHaveCount(0);
});

test("quiz storage failures do not prevent completion and show an honest notice", async ({ page }) => {
  await page.addInitScript(() => {
    // Isolate this feature's storage contract from the legacy CRA providers.
    // Completely disabled browser storage is checked against the public SSG
    // build, which does not mount those authenticated-app providers.
    for (const method of ["getItem", "setItem"]) {
      const original = Storage.prototype[method];
      Storage.prototype[method] = function (key, ...args) {
        if (key.startsWith("upsprint-focus-quiz-")) throw new DOMException("Blocked", "SecurityError");
        return original.call(this, key, ...args);
      };
    }
  });
  await startQuiz(page);
  await expect(page.getByRole("status")).toContainText("cannot be saved");
  await answerChoices(page, { ...focusAnswers, ...rhythmAnswers });
  await page.getByTestId("focus-quiz-income-not-sure").click();
  await page.getByTestId("focus-quiz-next").click();
  await page.getByTestId("focus-quiz-availability-flexible").click();
  await page.getByTestId("focus-quiz-next").click();
  await expect(page.getByTestId("focus-quiz-score")).toContainText("75");
});

test("deep links and open pricing dialogs are not interrupted by the requested-only quiz", async ({ page }) => {
  await page.goto("/#pricing");
  await page.waitForTimeout(1800);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
  await page.goto("/");
  await page.getByTestId("pricing-teams-cta").click();
  await expect(page.getByTestId("teams-checkout-modal")).toBeVisible();
  await page.waitForTimeout(1800);
  await expect(page.getByTestId("focus-quiz-dialog")).toHaveCount(0);
});