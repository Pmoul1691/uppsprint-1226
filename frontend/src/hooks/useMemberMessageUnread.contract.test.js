import fs from 'fs';
import path from 'path';

describe('useMemberMessageUnread held polling contract', () => {
  it('keeps server-held probes one-shot and only starts polling outside the held branch', () => {
    const source = fs.readFileSync(path.join(__dirname, 'useMemberMessageUnread.js'), 'utf8');
    expect(source).toContain('const isHeldProbe = serverHeld && probeRequested;');
    expect(source).toContain('if (isHeldProbe) return () => { cancelled = true; };');
    expect(source).toContain('setProbeRequested(false);');
    expect(source).toContain('setServerHeld(false);');
  });
});