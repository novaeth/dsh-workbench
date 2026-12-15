import { describe, expect, it } from 'vitest';
import { leadingSeats } from '../leading-seats.js';

describe('窗口左上角座席', () => {
  it('Desktop 且有建会话权限：展开 + 新建', () => {
    expect(leadingSeats('desktop', true)).toEqual(['opener', 'newSession']);
  });

  it('Desktop 但没有建会话权限：只留展开', () => {
    expect(leadingSeats('desktop', false)).toEqual(['opener']);
  });

  it('Web：只留展开（抽屉形态不需要新建）', () => {
    expect(leadingSeats('web', true)).toEqual(['opener']);
    expect(leadingSeats('web', false)).toEqual(['opener']);
  });
});
