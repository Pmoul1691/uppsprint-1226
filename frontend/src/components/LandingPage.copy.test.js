const fs = require('fs');
const path = require('path');
test('homepage gives the four-cycle guideline without a hard stop', () => {
  const source = fs.readFileSync(path.join(__dirname, 'LandingPage.jsx'), 'utf8');
  expect(source).toContain('Most people stop after four cycles.');
  expect(source).not.toContain('Stop after 4 cycles.');
});
