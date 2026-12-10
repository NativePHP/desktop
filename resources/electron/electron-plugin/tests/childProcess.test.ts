import axios from 'axios';
import { EventEmitter } from 'events';
import express from 'express';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import state from '../src/server/state.js';

type ForkOptions = { env: Record<string, string | undefined> };
type FakeProcess = EventEmitter & {
    pid: number;
    stdout: EventEmitter;
    stderr: EventEmitter;
    postMessage: ReturnType<typeof vi.fn>;
    kill: ReturnType<typeof vi.fn>;
};

const { forks } = vi.hoisted(() => ({
    forks: [] as { proc: FakeProcess; options: ForkOptions }[],
}));

vi.unmock('../src/server/api/childProcess.js');

vi.mock('electron', () => ({
    BrowserWindow: vi.fn(),
    Notification: vi.fn(),
    Tray: vi.fn(),
    utilityProcess: {
        fork: vi.fn((_entry: string, _args: string[], options: ForkOptions) => {
            const proc = new EventEmitter() as FakeProcess;
            proc.pid = 1000 + forks.length;
            proc.stdout = new EventEmitter();
            proc.stderr = new EventEmitter();
            proc.postMessage = vi.fn();
            proc.kill = vi.fn(() => proc.emit('exit', 0));

            forks.push({ proc, options });

            return proc;
        }),
    },
}));

vi.mock('kill-sync', () => ({ default: vi.fn() }));

vi.mock('../src/server/php.js', () => ({
    getAppPath: vi.fn(() => '/fake/app/path'),
    getDefaultEnvironmentVariables: vi.fn(() => ({})),
    getDefaultPhpIniSettings: vi.fn(() => ({})),
    runningSecureBuild: vi.fn(() => false),
}));

vi.mock('../src/server/utils.js', () => ({
    notifyLaravel: vi.fn(),
}));

import childProcessRoutes from '../src/server/api/childProcess.js';

let server: Server;

const nodeRuntime = (index: number) => forks[index].options.env.USE_NODE_RUNTIME;

async function startNode(alias: string, persistent = false) {
    const response = await axios.post('/api/child-process/start-node', {
        alias,
        cmd: ['node', 'script.js'],
        cwd: '/tmp',
        env: {},
        persistent,
    });

    forks.at(-1)!.proc.emit('spawn');

    return response;
}

describe('child process runtime mode', () => {
    beforeEach(async () => {
        forks.length = 0;
        state.processes = {};
        vi.clearAllMocks();

        const app = express();
        app.use(express.json());
        app.use('/api/child-process', childProcessRoutes);

        await new Promise<void>((resolve) => {
            server = app.listen(0, '127.0.0.1', () => resolve());
        });

        const { port } = server.address() as AddressInfo;
        axios.defaults.baseURL = `http://127.0.0.1:${port}`;
    });

    afterEach(async () => {
        await new Promise<void>((resolve) => {
            server.close(() => resolve());
        });
    });

    it('keeps the Node runtime when the watchdog restarts a persistent process', async () => {
        const response = await startNode('node-watchdog', true);

        expect(nodeRuntime(0)).toBe('1');
        expect(JSON.stringify(response.data)).not.toContain('useNodeRuntime');

        vi.useFakeTimers();
        try {
            forks[0].proc.emit('exit', 1);
            await vi.advanceTimersByTimeAsync(1000);
        } finally {
            vi.useRealTimers();
        }

        expect(forks).toHaveLength(2);
        expect(nodeRuntime(1)).toBe('1');
    });

    it('keeps the Node runtime when restarted through the API', async () => {
        const startResponse = await startNode('node-restart', true);

        expect(nodeRuntime(0)).toBe('1');
        expect(JSON.stringify(startResponse.data)).not.toContain('useNodeRuntime');

        const response = await axios.post('/api/child-process/restart', {
            alias: 'node-restart',
        });

        expect(response.status).toBe(200);
        expect(forks).toHaveLength(2);
        expect(nodeRuntime(1)).toBe('1');
        expect(JSON.stringify(response.data)).not.toContain('useNodeRuntime');
    });

    it('does not mark a regular process as using the Node runtime', async () => {
        const response = await axios.post('/api/child-process/start', {
            alias: 'plain',
            cmd: ['php', 'artisan'],
            cwd: '/tmp',
            env: {},
            persistent: false,
        });

        forks.at(-1)!.proc.emit('spawn');

        expect(nodeRuntime(0)).toBe('0');
        expect(JSON.stringify(response.data)).not.toContain('useNodeRuntime');
    });
});
