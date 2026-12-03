import fs from 'fs';
import path from 'path';

describe('MemberMessages favorites contract', () => {
  const source = () => fs.readFileSync(path.join(__dirname, 'MemberMessages.jsx'), 'utf8');

  it('hydrates favorites from the backend members envelope', () => {
    expect(source()).toContain("list(data, 'members')");
  });

  it('waits for a non-held conversation response before requesting favorites', () => {
    const code = source();
    expect(code.indexOf('const data = await getConversations')).toBeLessThan(code.indexOf('const favoritesData = await getFavorites'));
    expect(code).toContain('if (data?.focus_held)');
    expect(code).toContain('getFavorites({ signal: controller.signal })');
  });
});