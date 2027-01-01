import { describe, expect, it } from 'vitest';
import { createLatestTickets } from '../latest-ticket';

describe('最新票据', () => {
  it('新票作废旧票', () => {
    const tickets = createLatestTickets();
    const first = tickets.open();
    const second = tickets.open();
    expect(first.current()).toBe(false);
    expect(second.current()).toBe(true);
    expect([first.id, second.id]).toEqual([1, 2]);
  });

  it('作废与重置', () => {
    const tickets = createLatestTickets();
    const first = tickets.open();
    tickets.invalidate();
    expect(first.current()).toBe(false);
    tickets.reset();
    expect(tickets.currentId()).toBe(0);
    expect(tickets.open().id).toBe(1);
  });
});
