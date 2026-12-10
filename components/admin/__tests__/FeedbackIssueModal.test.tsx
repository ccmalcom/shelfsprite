import { defaultIssueBody } from '../FeedbackIssueModal';
import type { AdminFeedbackItem } from '@/lib/api';

const ITEM = {
  id: 42,
  user_id: 'user-uuid-123',
  email: 'tester@example.com',
  category: 'bug',
  body: 'crash on import\nsecond line',
  trigger: null,
  run_id: null,
  page: '/library',
  app_version: 'abc123',
  status: 'open',
  github_issue_number: null,
  github_issue_url: null,
  created_at: '2026-08-19T00:00:00',
} as AdminFeedbackItem;

describe('defaultIssueBody', () => {
  it('keeps the tester’s email and user ID out of the public issue', () => {
    const body = defaultIssueBody(ITEM);
    expect(body).not.toContain('tester@example.com');
    expect(body).not.toContain('user-uuid-123');
    expect(body).not.toMatch(/\*\*From:\*\*/);
  });

  it('still carries the details needed to trace and fix the report', () => {
    const body = defaultIssueBody(ITEM);
    expect(body).toContain('- **Category:** bug');
    expect(body).toContain('- **Page:** /library');
    expect(body).toContain('- **ShelfSprite feedback ID:** 42');
    expect(body).toContain('> crash on import\n> second line');
  });
});
