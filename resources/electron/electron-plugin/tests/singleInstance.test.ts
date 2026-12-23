import { beforeEach, describe, expect, it, vi } from 'vitest';
import NativePHP from '../src/index';
import { retrieveNativePHPConfig, startAPI, startPhpApp } from '../src/server/index';
import { notifyLaravel } from '../src/server/utils';

const { app, autoUpdater } = vi.hoisted(() => ({
    app: {
        on: vi.fn(),
        quit: vi.fn(),
        whenReady: vi.fn(() => Promise.resolve()),
        setAsDefaultProtocolClient: vi.fn(),
        requestSingleInstanceLock: vi.fn(),
    },
    autoUpdater: { checkForUpdatesAndNotify: vi.fn() },
}));

vi.mock('electron', () => ({
    default: {},
    app,
    powerMonitor: { on: vi.fn() },
    session: { defaultSession: { webRequest: { onBeforeSendHeaders: vi.fn() } } },
}));

vi.mock('@electron/remote/main/index.js', () => ({ initialize: vi.fn() }));

vi.mock('@electron-toolkit/utils', () => ({
    electronApp: { setAppUserModelId: vi.fn() },
    optimizer: { watchWindowShortcuts: vi.fn() },
}));

vi.mock('electron-updater', () => ({ default: { autoUpdater } }));

vi.mock('../src/server/api/autoUpdater', () => ({ applyChannel: vi.fn() }));

vi.mock('../src/server/index', () => ({
    retrieveNativePHPConfig: vi.fn(),
    retrievePhpIniSettings: vi.fn(async () => ({ stdout: '{}' })),
    startAPI: vi.fn(async () => ({ port: 4000 })),
    startPhpApp: vi.fn(async () => ({})),
    restartPhpServer: vi.fn(),
    runScheduler: vi.fn(),
    killScheduler: vi.fn(),
}));

vi.mock('../src/server/utils', () => ({
    notifyLaravel: vi.fn(),
    pingPhpServer: vi.fn(),
    reloadWindows: vi.fn(),
}));

const config = {
    deeplink_scheme: 'nativephp',
    updater: { enabled: true },
    watchdog: { enabled: false },
};

describe('Single instance lock', () => {
    const platform = process.platform;

    beforeEach(() => {
        vi.clearAllMocks();
        vi.useFakeTimers();
        vi.mocked(retrieveNativePHPConfig).mockResolvedValue({ stdout: JSON.stringify(config) } as Awaited<
            ReturnType<typeof retrieveNativePHPConfig>
        >);
        Object.defineProperty(process, 'platform', { value: 'win32' });

        return () => {
            vi.useRealTimers();
            Object.defineProperty(process, 'platform', { value: platform });
        };
    });

    async function boot(gotTheLock: boolean) {
        app.requestSingleInstanceLock.mockReturnValue(gotTheLock);

        const electronApp = app as unknown as Parameters<typeof NativePHP.bootstrap>[0];

        NativePHP.bootstrap(electronApp, 'icon', 'php', 'cert', 'appPath');

        // Let the mocked bootstrap chain run to completion.
        await vi.advanceTimersByTimeAsync(0);
    }

    it('quits without booting the app when another instance holds the lock', async () => {
        await boot(false);

        expect(app.quit).toHaveBeenCalled();
        expect(startPhpApp).not.toHaveBeenCalled();
        expect(startAPI).not.toHaveBeenCalled();
        expect(autoUpdater.checkForUpdatesAndNotify).not.toHaveBeenCalled();
        expect(notifyLaravel).not.toHaveBeenCalled();
    });

    it('boots the app when it gets the lock', async () => {
        await boot(true);

        expect(app.quit).not.toHaveBeenCalled();
        expect(startPhpApp).toHaveBeenCalled();
        expect(notifyLaravel).toHaveBeenCalledWith('booted');
    });
});
