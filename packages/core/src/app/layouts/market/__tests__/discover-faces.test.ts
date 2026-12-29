import { describe, expect, it } from 'vitest';
import { facesOf } from '../discover-faces';
import { createDiscoverSession } from '../discover/discover-session';
import { ENTRY, VERSION, discoverHarness } from './discover-session-harness';

async function flush(): Promise<void> {
  for (let turn = 0; turn < 16; turn += 1) await Promise.resolve();
}

describe('discover faces', () => {
  it('三张面各自只拿自己那组状态和意图', async () => {
    const harness = discoverHarness();
    const session = createDiscoverSession(harness.deps);
    session.activate();
    await flush();
    const faces = facesOf(session.snapshot(), session);
    expect(faces.query.query).toBe('');
    expect(faces.query.shown.map((entry) => entry.name)).toEqual([ENTRY.name]);
    expect(faces.sources.selected).toBe('a');
    expect(faces.sources.sources).toHaveLength(2);
    expect(faces.detail.detailEntry).toBeNull();
    expect('install' in faces.query).toBe(false);
    expect('setQuery' in faces.sources).toBe(false);
    expect('setManageOpen' in faces.detail).toBe(false);
    session.dispose();
  });

  it('意图委派回同一个会话，详情不再有 setDetailEntry', async () => {
    const harness = discoverHarness();
    const session = createDiscoverSession(harness.deps);
    session.activate();
    await flush();
    const faces = facesOf(session.snapshot(), session);
    faces.query.setQuery('alpha');
    expect(session.snapshot().query).toBe('alpha');
    faces.detail.openDetail(ENTRY.name);
    expect(session.snapshot().detailEntry?.name).toBe(ENTRY.name);
    faces.detail.setChoice({ entry: ENTRY, version: VERSION });
    expect(session.snapshot().choice?.entry.name).toBe(ENTRY.name);
    faces.detail.closeDetail();
    expect(session.snapshot().detailEntry).toBeNull();
    faces.sources.setManageOpen(true);
    expect(session.snapshot().manageOpen).toBe(true);
    expect('setDetailEntry' in session).toBe(false);
    expect('setDetailEntry' in faces.detail).toBe(false);
    session.dispose();
  });
});