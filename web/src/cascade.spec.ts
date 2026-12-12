import { APP_IDS } from '@tunako/contracts/apps';
import { describe, expect, it } from 'vitest';
import { previewDisable, previewEnable } from './cascade';
import { launcherApps } from './launcher';

// Against the real manifest of @tunako/contracts, not a copy of it.
const all = [...APP_IDS];

describe('disable preview (real manifest)', () => {
  it('vault takes devices with it', () => {
    const p = previewDisable(all, 'vault');
    expect(p.alsoDisabled).toEqual(['devices']);
    expect(p.remaining).not.toContain('vault');
    expect(p.remaining).toContain('id');
    expect(p.command).toBe('node scripts/apps.mjs disable vault --yes');
    // People uses Vault and stays on: a lost link, not a cascade.
    expect(p.lostLinks).toContainEqual({ app: 'people', via: ['vault', 'devices'] });
  });

  it('drive takes mail, docs, expenses and sign with it', () => {
    const p = previewDisable(all, 'drive');
    expect(p.alsoDisabled).toEqual(['mail', 'docs', 'expenses', 'sign']);
    expect(p.lostLinks.map((l) => l.app)).toContain('chat');
    // An app that goes with Drive is not also reported as a lost link.
    for (const gone of p.alsoDisabled) expect(p.lostLinks.map((l) => l.app)).not.toContain(gone);
  });

  it('home and id cannot be disabled', () => {
    for (const app of ['home', 'id'] as const) {
      const p = previewDisable(all, app);
      expect(p.locked).toBe(true);
      expect(p.alsoDisabled).toEqual([]);
      expect(p.remaining).toEqual(all);
    }
  });

  it('a leaf app disables only itself, and only warns the apps that use it', () => {
    const p = previewDisable(all, 'tasks');
    expect(p.alsoDisabled).toEqual([]);
    expect(p.lostLinks.map((l) => l.app)).toContain('chat');
  });

  it('only counts what is enabled: no devices running, nothing to cascade', () => {
    expect(
      previewDisable(
        all.filter((a) => a !== 'devices'),
        'vault',
      ).alsoDisabled,
    ).toEqual([]);
  });

  it('enabling mail brings drive first', () => {
    const p = previewEnable(['id', 'home'], 'mail');
    expect(p.alsoEnabled).toEqual(['drive']);
    expect(p.command).toBe('node scripts/apps.mjs enable mail');
  });
});

describe('launcher', () => {
  const enabled = ['id', 'home', 'chat', 'tasks'];

  it('hides disabled apps, even when pinned', () => {
    const { pinned, others } = launcherApps(enabled, ['drive', 'tasks', 'mail']);
    expect(pinned).toEqual(['tasks']);
    expect([...pinned, ...others].sort()).toEqual([...enabled].sort());
    expect(others).not.toContain('drive');
  });

  it('puts pins first in the user order, the rest in bar order', () => {
    const { pinned, others } = launcherApps(enabled, ['tasks', 'chat']);
    expect(pinned).toEqual(['tasks', 'chat']);
    expect(others).toEqual(['home', 'id']);
  });

  it('shows every enabled app when nothing is pinned', () => {
    expect(launcherApps(enabled, [])).toEqual({ pinned: [], others: ['chat', 'tasks', 'home', 'id'] });
  });
});
