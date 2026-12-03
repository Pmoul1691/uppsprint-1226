import test from "node:test";
import assert from "node:assert/strict";
import { QUIZ_QUESTIONS, getFocusQuizResult, isAnswerComplete, formatQuizTime } from "../src/lib/focusQuiz.mjs";

const answers = (overrides = {}) => ({
  clarity: 75, protectedTime: 75, distractions: 75, recovery: 75,
  wake: "early", sleep: "early", sharpest: "early",
  incomeShare: 25, availableStart: "flexible", ...overrides,
});

test("focus score is the transparent average of four habits", () => {
  assert.equal(getFocusQuizResult(answers()).focusScore, 75);
  assert.equal(getFocusQuizResult(answers({ clarity: 0, protectedTime: 25, distractions: 50, recovery: 100 })).focusScore, 44);
  for (const value of [0, 25, 50, 75, 100]) {
    const result = getFocusQuizResult(answers({ clarity: value, protectedTime: value, distractions: value, recovery: value }));
    assert.equal(result.focusScore, value);
  }
});

test("revenue and work availability do not change focus score or chronotype", () => {
  for (const incomeShare of [0, 25, 100, "not_sure", "not_relevant"]) {
    for (const availableStart of ["flexible", "07:00", "23:30"]) {
      const result = getFocusQuizResult(answers({ incomeShare, availableStart }));
      assert.equal(result.focusScore, 75);
      assert.equal(result.chronotype, "early");
    }
  }
});

test("timing preferences estimate each compatible chronotype, ties remain tentative", () => {
  for (const type of ["early", "afternoon", "evening"]) {
    const result = getFocusQuizResult(answers({ wake: type, sleep: type, sharpest: type }));
    assert.equal(result.chronotype, type);
    assert.equal(result.mixedRhythm, false);
  }
  assert.equal(getFocusQuizResult(answers({ wake: "evening", sleep: "evening", sharpest: "early" })).chronotype, "evening");
  const mixed = getFocusQuizResult(answers({ wake: "early", sleep: "afternoon", sharpest: "evening" }));
  assert.equal(mixed.chronotype, "afternoon");
  assert.equal(mixed.mixedRhythm, true);
  assert.match(mixed.chronotypeDescription, /not a firm classification/);
});

test("each eight-hour plan tiles the window with four Sprints and honest recovery", () => {
  for (const type of ["early", "afternoon", "evening"]) {
    for (const availableStart of ["flexible", "00:00", "09:45", "23:30"]) {
      const result = getFocusQuizResult(answers({ wake: type, sleep: type, sharpest: type, availableStart }));
      assert.equal(result.workWindow.endMinute - result.workWindow.startMinute, 480);
      assert.equal(result.blocks.reduce((sum, block) => sum + block.duration, 0), 480);
      assert.equal(result.blocks[0].startMinute, result.workWindow.startMinute);
      assert.equal(result.blocks.at(-1).endMinute, result.workWindow.endMinute);
      result.blocks.slice(1).forEach((block, index) => assert.equal(block.startMinute, result.blocks[index].endMinute));
      const sprints = result.blocks.filter(block => block.focusMinutes);
      assert.equal(sprints.length, 4);
      sprints.forEach(block => {
        assert.equal(block.focusMinutes, 75);
        assert.equal(block.recoveryMinutes, 15);
        assert.equal(block.duration, 90);
        assert.equal(block.focusEndMinute - block.startMinute, 75);
        assert.equal(block.focusEndMinute, block.recoveryStartMinute);
        assert.equal(block.recoveryEndMinute - block.recoveryStartMinute, 15);
        assert.equal(block.recoveryEndMinute, block.endMinute);
        assert.equal(block.steps.length, 3);
        assert.ok(block.steps.every(step => typeof step === "string" && step.length > 10));
        assert.ok(block.recoveryDescription.length > 10);
      });
      assert.equal(new Set(sprints.map(block => block.purpose)).size, 4);
      assert.equal(result.workWindow.nextDay, result.workWindow.endMinute >= 1440);
    }
  }
});

test("ideal-day demanding work follows the suggested rhythm instead of a fixed Sprint order", () => {
  for (const type of ["early", "afternoon", "evening"]) {
    const result = getFocusQuizResult(answers({ wake: type, sleep: type, sharpest: type }));
    const main = result.blocks.find(block => block.purpose === "Move your main Commitment forward");
    assert.equal(main.preferred, true);
    assert.equal(main.id, type === "early" ? "sprint-1" : "sprint-3");
  }
  const overnight = getFocusQuizResult(answers({ availableStart: "23:30" }));
  assert.equal(overnight.blocks.filter(block => block.purpose).length, 4);
  assert.ok(overnight.blocks.some(block => block.purpose === "Move your main Commitment forward"));
});

test("income zero is a valid answer, not an unselected default", () => {
  const question = QUIZ_QUESTIONS.find(question => question.id === "incomeShare");
  assert.equal(isAnswerComplete(question, {}), false);
  assert.equal(isAnswerComplete(question, { incomeShare: 0 }), true);
  const result = getFocusQuizResult(answers({ incomeShare: 0 }));
  assert.equal(result.incomeShare, 0);
  assert.equal(result.incomeHours, 0);
  assert.equal(getFocusQuizResult(answers({ incomeShare: "not_relevant" })).incomeHours, null);
});

test("incomplete, tampered, and invalid responses never produce a score", () => {
  for (const override of [
    { clarity: undefined }, { clarity: "100" }, { recovery: 99 },
    { wake: "wolf" }, { sleep: null }, { incomeShare: -1 },
    { incomeShare: 101 }, { incomeShare: NaN }, { incomeShare: "25" },
    { availableStart: "24:00" }, { availableStart: "9:00" },
  ]) {
    assert.throws(() => getFocusQuizResult(answers(override)), /Answer each question/);
  }
  assert.throws(() => getFocusQuizResult(null), /Answer each question/);
});

test("time labels support fractional-hour starts and overnight windows", () => {
  assert.equal(formatQuizTime(585), "9:45 am");
  assert.equal(formatQuizTime(1440), "12 am");
  assert.equal(formatQuizTime(1470), "12:30 am");
  assert.equal(getFocusQuizResult(answers({ availableStart: "23:30" })).workWindow.end, "7:30 am");
});