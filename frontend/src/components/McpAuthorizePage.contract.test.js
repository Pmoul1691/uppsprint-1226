import fs from 'fs';
import path from 'path';

describe('MCP authorize consent contract', () => {
  const source = () => fs.readFileSync(path.join(__dirname, 'McpAuthorizePage.jsx'), 'utf8');
  const appSource = () => fs.readFileSync(path.join(__dirname, '..', 'App.js'), 'utf8');

  it('uses the authenticated authorization GET and approve/deny POST contract', () => {
    const code = source();
    expect(code).toContain('/api/mcp/oauth/authorize/${encodeURIComponent(requestId)}');
    expect(code).toContain("method: 'POST'");
    expect(code).toContain("JSON.stringify({ decision })");
    expect(code).toContain("decide('approve')");
    expect(code).toContain("decide('deny')");
    expect(code).toContain('window.location.assign(result.redirect_url)');
  });

  it('preserves the request through the existing sign-in flow', () => {
    const code = source();
    expect(code).toContain("localStorage.getItem('ultradia-token')");
    expect(code).toContain('/auth?redirect=');
    expect(code).toContain('encodeURIComponent(relativeRoute)');
  });

  it('shows the official UpSprint connector mark', () => {
    expect(source()).toContain('/upsprint-logo-red-dots.svg');
    expect(source()).toContain('alt="UpSprint.io"');
  });

  it('exposes the dedicated route without changing authenticated shell routing', () => {
    expect(appSource()).toContain('path="/mcp/authorize"');
    expect(appSource()).toContain('<McpAuthorizePage isDarkMode={isDarkMode} />');
  });
});