import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import UltradianDial from './UltradianDial';

test.each([
  ['Ready when you are', 'execution', false],
  ['Focused work', 'execution', true],
  ['Recovery', 'recovery', false],
  ['Paused', 'execution', true],
])('keeps the %s label constrained and the countdown tabular', (label, phase, dark) => {
  const markup = renderToStaticMarkup(
    <UltradianDial
      remaining={phase === 'recovery' ? 15 * 60 : 75 * 60}
      phase={phase}
      label={label}
      dark={dark}
      countdownTestId="dial-countdown"
    />
  );

  expect(markup).toContain('[container-type:inline-size]');
  expect(markup).toContain('w-[60%] max-w-[60%]');
  expect(markup).toContain('overflow-wrap:anywhere');
  expect(markup).toContain('5.5cqi');
  expect(markup).toContain('26cqi');
  expect(markup).toContain('4.5rem');
  expect(markup).toContain('font-heading');
  expect(markup).toContain('font-variant-numeric:tabular-nums');
  expect(markup).toContain(`>${label}</span>`);
});
