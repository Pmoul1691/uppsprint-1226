import fs from 'fs';
import path from 'path';

describe('MemberMessages safety contract', () => {
  const source = () => fs.readFileSync(path.join(__dirname, 'MemberMessages.jsx'), 'utf8');
  it('uses lowercase report enums and bounded details', () => {
    const code = source();
    expect(code).toContain("value=\"spam\"");
    expect(code).toContain('maxLength={1000}');
    expect(code).toContain('button-submit-report');
  });
  it('renders safety accessibility and blocked management contracts', () => {
    const code = source();
    expect(code).toContain('<AccessibleDialog');
    const dialog = fs.readFileSync(path.join(__dirname, 'a11y/AccessibleDialog.jsx'), 'utf8');
    expect(dialog).toContain('<Dialog.Content');
    expect(dialog).toContain('aria-modal="true"');
    expect(code).toContain('Blocked members');
    expect(code).toContain('getBlocks({ signal: controller.signal })');
    expect(code).toContain('if (data?.focus_held)');
  });
});