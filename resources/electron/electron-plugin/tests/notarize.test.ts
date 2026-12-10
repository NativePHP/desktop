import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { notarizeMock } = vi.hoisted(() => ({ notarizeMock: vi.fn() }));

vi.mock('@electron/notarize', () => ({ notarize: notarizeMock }));

import notarizeApp from '../../build/notarize.js';

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

const usePlatform = (platform: NodeJS.Platform) => {
    Object.defineProperty(process, 'platform', { value: platform, configurable: true });
};

const macContext = {
    appOutDir: '/tmp/app',
    packager: {
        platform: { name: 'mac' },
        appInfo: { productFilename: 'My App' },
    },
};

let logSpy: ReturnType<typeof vi.spyOn>;
let warnSpy: ReturnType<typeof vi.spyOn>;
let errorSpy: ReturnType<typeof vi.spyOn>;

const doneLog = () => logSpy.mock.calls.some(([message]) => String(message).startsWith('done notarizing'));

describe('notarize build hook', () => {
    beforeEach(() => {
        vi.useFakeTimers();

        usePlatform('darwin');

        vi.stubEnv('NATIVEPHP_APP_ID', 'com.example.app');
        vi.stubEnv('NATIVEPHP_APPLE_ID', 'apple@example.com');
        vi.stubEnv('NATIVEPHP_APPLE_ID_PASS', 'app-password');
        vi.stubEnv('NATIVEPHP_APPLE_TEAM_ID', 'TEAM123456');

        logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
        warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
        errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllEnvs();
        vi.clearAllMocks();

        Object.defineProperty(process, 'platform', originalPlatform!);
    });

    it('retries a transient failure and only logs success once notarization succeeds', async () => {
        notarizeMock.mockRejectedValueOnce(new Error('transient network failure')).mockResolvedValueOnce(undefined);

        const promise = notarizeApp(macContext);
        await vi.runAllTimersAsync();

        await expect(promise).resolves.toBeUndefined();

        expect(notarizeMock).toHaveBeenCalledTimes(2);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('attempt 1/3'));
        expect(doneLog()).toBe(true);
    });

    it('rejects after all attempts fail', async () => {
        notarizeMock.mockRejectedValue(new Error('notarization failed'));

        const promise = notarizeApp(macContext);
        const rejection = expect(promise).rejects.toThrow('notarization failed');

        await vi.runAllTimersAsync();
        await rejection;

        expect(notarizeMock).toHaveBeenCalledTimes(3);
        expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('failed after 3 attempts'));
        expect(doneLog()).toBe(false);
    });

    it('skips without calling notarize when Apple credentials are missing', async () => {
        vi.stubEnv('NATIVEPHP_APPLE_ID', '');

        await expect(notarizeApp(macContext)).resolves.toBeUndefined();

        expect(notarizeMock).not.toHaveBeenCalled();
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('skipping notarizing'));
        expect(doneLog()).toBe(false);
    });
});
