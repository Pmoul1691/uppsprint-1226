import fs from 'fs';
import path from 'path';

test('Add Commitment leads with the action and tucks optional settings away', () => {
  const modal = fs.readFileSync(path.join(__dirname, 'AddCommitmentModal.jsx'), 'utf8');

  expect(modal).toContain('What action will you take?');
  expect(modal).toContain('placeholder="What will you move forward?"');
  expect(modal).toContain('<summary className={`cursor-pointer font-medium ${textPrimary}`}>');
  expect(modal).toContain('Description (optional)');
  expect(modal).toContain('Choose a category');
  expect(modal).toContain('Priority');
  expect(modal).toContain('Project');
  expect(modal).toContain('Deadline');
  expect(modal).toContain('Sprint Slot');
  expect(modal).toContain('Attach to a contact? (optional)');
  expect(modal).toContain('Repeat this commitment?');
  expect(modal).toContain('data-testid="save-commitment-btn"');
  expect(modal.indexOf('<details className="group')).toBeGreaterThan(modal.indexOf('data-testid="commitment-title-input"'));
  expect(modal.indexOf('</details>')).toBeLessThan(modal.indexOf('data-testid="save-commitment-btn"'));
  expect(modal).toContain('value={newCommitment.description}');
  expect(modal).toContain('value={newCommitment.priority}');
  expect(modal).toContain('value={newCommitment.deadlineTime || \'\'}');
});
