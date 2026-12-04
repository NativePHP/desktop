import { beforeEach, describe, expect, it, vi } from 'vitest';
import { applyChannel } from '../src/server/api/autoUpdater';

const { updater } = vi.hoisted(() => {
    const updater: Record<string, unknown> = { allowPrerelease: false, allowDowngrade: false };
    // Like electron-updater: setting the channel turns allowDowngrade on.
    Object.defineProperty(updater, 'channel', {
        get: () => updater._channel ?? null,
        set: (value) => {
            updater._channel = value;
            updater.allowDowngrade = true;
        },
    });

    return { updater };
});

vi.mock('electron-updater', () => ({
    default: {
        autoUpdater: Object.assign(updater, {
            checkForUpdates: vi.fn(),
            quitAndInstall: vi.fn(),
            addListener: vi.fn(),
            downloadUpdate: vi.fn(),
        }),
    },
}));

describe('Auto updater channel', () => {
    beforeEach(() => {
        updater._channel = null;
        updater.allowPrerelease = false;
        updater.allowDowngrade = false;
    });

    it('follows a pre-release channel without allowing downgrades', () => {
        expect(applyChannel('beta')).toBe(true);

        expect(updater.channel).toBe('beta');
        expect(updater.allowPrerelease).toBe(true);
        expect(updater.allowDowngrade).toBe(false);
    });

    it('moves back to latest without downgrading', () => {
        applyChannel('beta');
        applyChannel('latest');

        expect(updater.channel).toBe('latest');
        expect(updater.allowPrerelease).toBe(false);
        expect(updater.allowDowngrade).toBe(false);
    });

    it('keeps the default channel when none is configured', () => {
        expect(applyChannel(null)).toBe(true);
        expect(applyChannel(undefined)).toBe(true);

        expect(updater.channel).toBeNull();
        expect(updater.allowDowngrade).toBe(false);
    });

    it('refuses an invalid channel', () => {
        expect(applyChannel('../latest')).toBe(false);
        expect(applyChannel(42)).toBe(false);

        expect(updater.channel).toBeNull();
    });
});
