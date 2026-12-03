// Existing page tests explicitly use a returning visitor. The quiz tests own
// the fresh-browser first-visit behavior instead of letting a timer interfere.
async function returningVisitor({ page }) {
  const { QUIZ_SEEN_KEY } = await import("../../../src/lib/focusQuiz.mjs");
  await page.addInitScript(({ key }) => {
    localStorage.setItem(key, "1");
  }, { key: QUIZ_SEEN_KEY });
}

module.exports = { returningVisitor };