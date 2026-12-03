// Server-only read transport. Never write provider payloads or errors to logs.
import { ReplitConnectors } from '../frontend/node_modules/@replit/connectors-sdk/index.js';

try {
  let input = '';
  for await (const chunk of process.stdin) input += chunk;
  const { path } = JSON.parse(input);
  if (!/^\/(users\/me|event_types|scheduled_events)(\/|\?|$)/.test(path)) throw new Error();
  const response = await new ReplitConnectors().proxy('calendly', path, {
    method: 'GET', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error();
  process.stdout.write(JSON.stringify(await response.json()));
} catch {
  process.exitCode = 1;
}
