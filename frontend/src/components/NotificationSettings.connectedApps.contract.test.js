import fs from 'fs';
import path from 'path';

describe('NotificationSettings connected apps contract', () => {
  const source = () => fs.readFileSync(path.join(__dirname, 'NotificationSettings.jsx'), 'utf8');

  it('keeps connected app access authenticated and revocable', () => {
    const code = source();
    expect(code).toContain("authFetch('/api/mcp/connected-apps')");
    expect(code).toContain("method: 'DELETE'");
    expect(code).toContain('/api/mcp/connected-apps/${encodeURIComponent(grant.grant_id)}');
    expect(code).toContain('This stops future Claude access');
  });

  it('shows the access details and resilient UI states', () => {
    const code = source();
    expect(code).toContain('Connected apps');
    expect(code).toContain('grant.capabilities || grant.scopes');
    expect(code).toContain('grant.connected_at || grant.created_at');
    expect(code).toContain('grant.last_used_at');
    expect(code).toContain('connected-apps-empty');
    expect(code).toContain('connected-apps-retry');
    expect(code).toContain('Loading connected apps');
    expect(code).toContain('/upsprint-logo-red-dots.svg');
  });
});