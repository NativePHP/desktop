import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeEmitter {
    on(event: string, callback: (...args: unknown[]) => void): void;
    emit(event: string, ...args: unknown[]): void;
}

type FakeProcess = FakeEmitter & {
    pid: number;
    stdout: FakeEmitter;
    stderr: FakeEmitter;
    kill: () => void;
};

vi.mock('electron', () => {
    class Emitter {
        listeners: Record<string, ((...args: unknown[]) => void)[]> = {};

        on(event: string, callback: (...args: unknown[]) => void) {
            (this.listeners[event] ??= []).push(callback);
        }

        emit(event: string, ...args: unknown[]) {
            (this.listeners[event] ?? []).forEach((callback) => callback(...args));
        }
    }

    class FakeProcess extends Emitter {
        pid = 1234;
        stdout = new Emitter();
        stderr = new Emitter();
        kill = vi.fn();
    }

    return {
        app: {
            getPath: vi.fn(() => '/tmp/opencode/nativephp-issue-205'),
            getVersion: vi.fn(() => '1.0.0'),
        },
        utilityProcess: {
            fork: vi.fn(() => new FakeProcess()),
        },
    };
});

vi.mock('../src/server/utils.js', () => ({
    notifyLaravel: vi.fn(),
}));

vi.unmock('../src/server/api/childProcess.js');

import { utilityProcess } from 'electron';
import { startProcess } from '../src/server/api/childProcess';
import { notifyLaravel } from '../src/server/utils';

const notifyLaravelMock = vi.mocked(notifyLaravel);
const forked = () =>
    vi.mocked(utilityProcess.fork).mock.results.map((result) => result.value as unknown as FakeProcess);

const MESSAGE_RECEIVED = 'Native\\Desktop\\Events\\ChildProcess\\MessageReceived';
const ERROR_RECEIVED = 'Native\\Desktop\\Events\\ChildProcess\\ErrorReceived';
const PROCESS_EXITED = 'Native\\Desktop\\Events\\ChildProcess\\ProcessExited';

const events = (name: string) =>
    notifyLaravelMock.mock.calls
        .filter(([endpoint, body]) => endpoint === 'events' && body.event === name)
        .map(([, body]) => body.payload);

const eventOrder = (name: string) =>
    notifyLaravelMock.mock.calls.findIndex(([endpoint, payload]) => endpoint === 'events' && payload.event === name);

function start(alias: string, settings = {}) {
    const proc = startProcess({ alias, cmd: [], cwd: '/tmp', ...settings });
    forked().at(-1)!.emit('spawn');
    return proc;
}

describe('child process stdout buffering', () => {
    beforeEach(() => {
        vi.mocked(utilityProcess.fork).mockClear();
        notifyLaravelMock.mockClear();
        vi.useFakeTimers();
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('coalesces stdout chunks within the interval into one event', () => {
        start('buffer-coalesce');
        const proc = forked()[0];

        proc.stdout.emit('data', Buffer.from('hello '));
        proc.stdout.emit('data', Buffer.from('world'));
        proc.stdout.emit('data', Buffer.from('!'));

        expect(events(MESSAGE_RECEIVED)).toHaveLength(0);

        vi.advanceTimersByTime(999);
        expect(events(MESSAGE_RECEIVED)).toHaveLength(0);

        vi.advanceTimersByTime(1);

        expect(events(MESSAGE_RECEIVED)).toEqual([{ alias: 'buffer-coalesce', data: 'hello world!' }]);
    });

    it('sends stderr immediately and leaves it unchanged', () => {
        start('buffer-stderr');
        const proc = forked()[0];

        proc.stderr.emit('data', Buffer.from('something broke'));

        expect(events(ERROR_RECEIVED)).toEqual([{ alias: 'buffer-stderr', data: 'something broke' }]);
        expect(events(MESSAGE_RECEIVED)).toHaveLength(0);
    });

    it('flushes pending stdout before ProcessExited and does not repeat it', () => {
        start('buffer-exit');
        const proc = forked()[0];

        proc.stdout.emit('data', Buffer.from('last '));
        proc.stdout.emit('data', Buffer.from('words'));
        proc.emit('exit', 0);

        expect(events(MESSAGE_RECEIVED)).toEqual([{ alias: 'buffer-exit', data: 'last words' }]);
        expect(events(PROCESS_EXITED)).toEqual([{ alias: 'buffer-exit', code: 0 }]);
        expect(eventOrder(MESSAGE_RECEIVED)).toBeLessThan(eventOrder(PROCESS_EXITED));

        vi.advanceTimersByTime(5000);

        expect(events(MESSAGE_RECEIVED)).toHaveLength(1);
    });

    it('keeps buffers isolated between aliases', () => {
        start('buffer-alpha');
        start('buffer-beta');

        const [alpha, beta] = forked();

        alpha.stdout.emit('data', Buffer.from('alpha '));
        beta.stdout.emit('data', Buffer.from('beta '));
        alpha.stdout.emit('data', Buffer.from('one'));
        beta.stdout.emit('data', Buffer.from('two'));

        vi.advanceTimersByTime(1000);

        expect(events(MESSAGE_RECEIVED)).toEqual([
            { alias: 'buffer-alpha', data: 'alpha one' },
            { alias: 'buffer-beta', data: 'beta two' },
        ]);
    });
});
