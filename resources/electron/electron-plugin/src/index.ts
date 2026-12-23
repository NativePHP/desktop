import { electronApp, optimizer } from '@electron-toolkit/utils';
import { initialize } from '@electron/remote/main/index.js';
import { ChildProcessWithoutNullStreams } from 'child_process';
import CrossProcessExports, { app, powerMonitor, session } from 'electron';
import killSync from 'kill-sync';
import { resolve } from 'path';
import ps from 'ps-node';
import { applyChannel } from './server/api/autoUpdater.js';
import { stopAllProcesses } from './server/api/childProcess.js';
import {
    killScheduler,
    restartPhpServer,
    retrieveNativePHPConfig,
    retrievePhpIniSettings,
    runScheduler,
    startAPI,
    startPhpApp,
} from './server/index.js';
import state from './server/state.js';
import { notifyLaravel, pingPhpServer, reloadWindows } from './server/utils.js';
import { PhpServerWatchdog, watchdogOptionsFromConfig } from './server/watchdog.js';

// Workaround for CommonJS module
import electronUpdater from 'electron-updater';
const { autoUpdater } = electronUpdater;

class NativePHP {
    processes: ChildProcessWithoutNullStreams[] = [];
    mainWindow = null;
    schedulerInterval = undefined;
    phpWatchdog: PhpServerWatchdog | null = null;
    quitting = false;

    public bootstrap(app: CrossProcessExports.App, icon: string, phpBinary: string, cert: string, appPath: string) {
        initialize();

        state.icon = icon;
        state.php = phpBinary;
        state.caCert = cert;
        state.appPath = appPath;

        this.bootstrapApp(app);
        this.addEventListeners(app);
    }

    private addEventListeners(app: Electron.CrossProcessExports.App) {
        app.on('open-url', (event, url) => {
            notifyLaravel('events', {
                event: '\\Native\\Desktop\\Events\\App\\OpenedFromURL',
                payload: [url],
            });
        });

        app.on('open-file', (event, path) => {
            notifyLaravel('events', {
                event: '\\Native\\Desktop\\Events\\App\\OpenFile',
                payload: [path],
            });
        });

        app.on('window-all-closed', () => {
            if (process.platform !== 'darwin') {
                app.quit();
            }
        });

        app.on('before-quit', async (event) => {
            // We call app.quit() again at the end, which fires this handler a
            // second time. Let that pass straight through so the quit happens.
            if (this.quitting) {
                return;
            }
            this.quitting = true;
            event.preventDefault();

            // Stand the watchdog down, so it doesn't restart the PHP server we're about to stop.
            this.phpWatchdog?.stop();

            // Stop the framework's own processes first (the PHP server and the
            // like). While they're still up, an incoming request could boot the
            // app and spawn fresh child processes that we'd never clean up here.
            this.killChildProcesses();

            // Now the app's child processes. The ones started with `handlesOwnShutdown`
            // get a plain SIGTERM rather than a tree-kill, so they can bring down
            // their own children themselves before they exit.
            stopAllProcesses();

            // Give them a moment to act on that SIGTERM (flush, persist, whatever
            // they need) before we pull the plug. Each one drops out of state as
            // it exits; the deadline stops a stuck process from blocking the quit.
            const deadline = Date.now() + 12_000;
            while (Object.keys(state.processes).length > 0 && Date.now() < deadline) {
                await new Promise((resolve) => setTimeout(resolve, 200));
            }

            // Quit on the next tick. Without running processes the loop above never
            // awaits, and a synchronous app.quit() inside this handler is undone by
            // the preventDefault() above: the windows close, but the app keeps running.
            setImmediate(() => app.quit());
        });

        // Default open or close DevTools by F12 in development
        // and ignore CommandOrControl + R in production.
        // see https://github.com/alex8088/electron-toolkit/tree/master/packages/utils
        app.on('browser-window-created', (_, window) => {
            optimizer.watchWindowShortcuts(window);
        });

        app.on('activate', function (event, hasVisibleWindows) {
            // On macOS it's common to re-create a window in the app when the
            // dock icon is clicked and there are no other windows open.
            if (!hasVisibleWindows) {
                notifyLaravel('booted');
            }

            event.preventDefault();
        });
    }

    private async bootstrapApp(app: Electron.CrossProcessExports.App) {
        await app.whenReady();

        const config = await this.loadConfig();

        this.setDockIcon();
        this.setAppUserModelId(config);

        // Another instance holds the lock, so this one is quitting. app.quit() is
        // asynchronous: carrying on could still boot the app and run the migrations.
        if (!this.setDeepLinkHandler(config)) {
            return;
        }

        this.startAutoUpdater(config);

        await this.startElectronApi();

        state.phpIni = await this.loadPhpIni();

        await this.startPhpApp(config);
        this.startScheduler();

        powerMonitor.on('suspend', () => {
            this.stopScheduler();
            this.phpWatchdog?.pause();
        });

        powerMonitor.on('resume', () => {
            this.stopScheduler();
            this.startScheduler();
            this.phpWatchdog?.resume();
        });

        const filter = {
            urls: [`http://127.0.0.1:${state.phpPort}/*`],
        };

        session.defaultSession.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
            details.requestHeaders['X-NativePHP-Secret'] = state.randomSecret;

            callback({ requestHeaders: details.requestHeaders });
        });

        if (process.env.NATIVEPHP_NO_FOCUS) {
            state.noFocusOnRestart = true;
        }

        await notifyLaravel('booted');
    }

    private async loadConfig() {
        let config = {};

        try {
            const result = await retrieveNativePHPConfig();

            config = JSON.parse(result.stdout);
        } catch (error) {
            console.error(error);
        }

        return config;
    }

    private setDockIcon() {
        // Only run this on macOS
        if (process.platform === 'darwin' && process.env.NODE_ENV === 'development') {
            app.dock.setIcon(state.icon);
        }
    }

    private setAppUserModelId(config) {
        electronApp.setAppUserModelId(config?.app_id);
    }

    private setDeepLinkHandler(config): boolean {
        const deepLinkProtocol = config?.deeplink_scheme;

        if (deepLinkProtocol) {
            if (process.defaultApp) {
                if (process.argv.length >= 2) {
                    app.setAsDefaultProtocolClient(deepLinkProtocol, process.execPath, [resolve(process.argv[1])]);
                }
            } else {
                app.setAsDefaultProtocolClient(deepLinkProtocol);
            }

            /**
             * Handle protocol url for windows and linux
             * This code will be different in Windows and Linux compared to MacOS.
             * This is due to both platforms emitting the second-instance event rather
             * than the open-url event and Windows requiring additional code in order to
             * open the contents of the protocol link within the same Electron instance.
             */
            if (process.platform !== 'darwin') {
                const gotTheLock = app.requestSingleInstanceLock();
                if (!gotTheLock) {
                    app.quit();
                    return false;
                } else {
                    app.on('second-instance', (event, commandLine) => {
                        // Someone tried to run a second instance, we should focus our window.
                        if (this.mainWindow) {
                            if (this.mainWindow.isMinimized()) this.mainWindow.restore();
                            this.mainWindow.focus();
                        }

                        // the commandLine is array of strings in which last element is deep link url
                        notifyLaravel('events', {
                            event: '\\Native\\Desktop\\Events\\App\\OpenedFromURL',
                            payload: {
                                url: commandLine[commandLine.length - 1],
                            },
                        });
                    });
                }
            }
        }

        return true;
    }

    private startAutoUpdater(config) {
        if (config?.updater?.enabled === true) {
            autoUpdater.autoInstallOnAppQuit = config?.updater?.auto_install_on_app_quit !== false;

            // If a public URL is configured for the current provider, use it for updates
            const defaultProvider = config?.updater?.default;
            const publicUrl = config?.updater?.providers?.[defaultProvider]?.public_url;

            if (publicUrl) {
                autoUpdater.setFeedURL({
                    provider: 'generic',
                    url: publicUrl,
                });
            }

            // With auto_download disabled, the startup check only reports the update
            // (UpdateAvailable); the app downloads it with AutoUpdater::downloadUpdate().
            autoUpdater.autoDownload = config?.updater?.auto_download !== false;

            applyChannel(config?.updater?.channel);

            autoUpdater.checkForUpdatesAndNotify();
        }
    }

    private async startElectronApi() {
        // Start an Express server so that the Electron app can be controlled from PHP via API
        const electronApi = await startAPI();

        state.electronApiPort = electronApi.port;

        console.log('Electron API server started on port', electronApi.port);
    }

    private async loadPhpIni() {
        let config = {};

        try {
            const result = await retrievePhpIniSettings();

            config = JSON.parse(result.stdout);
        } catch (error) {
            console.error(error);
        }

        return config;
    }

    private async startPhpApp(config) {
        const phpServer = await startPhpApp();

        this.processes.push(phpServer);

        if (config?.watchdog?.enabled === false) {
            return;
        }

        this.phpWatchdog = new PhpServerWatchdog(
            {
                start: restartPhpServer,
                ping: pingPhpServer,
                reloadWindows,
                onRestart: (previous, next) => {
                    this.processes = this.processes.filter((p) => p !== previous);
                    this.processes.push(next as ChildProcessWithoutNullStreams);
                },
            },
            watchdogOptionsFromConfig(config?.watchdog),
        );

        this.phpWatchdog.watch(phpServer);
    }

    private stopScheduler() {
        if (this.schedulerInterval) {
            clearInterval(this.schedulerInterval);
            this.schedulerInterval = null;
        }
        killScheduler();
    }

    private startScheduler() {
        const now = new Date();
        const delay = (60 - now.getSeconds()) * 1000 + (1000 - now.getMilliseconds());

        setTimeout(() => {
            console.log('Running scheduler...');

            runScheduler();

            this.schedulerInterval = setInterval(() => {
                console.log('Running scheduler...');

                runScheduler();
            }, 60 * 1000);
        }, delay);
    }

    private killChildProcesses() {
        this.stopScheduler();

        this.processes
            .filter((p) => p !== undefined)
            .forEach((process) => {
                if (!process || !process.pid) return;
                if (process.killed && process.exitCode !== null) return;

                try {
                    // @ts-ignore
                    killSync(process.pid, 'SIGTERM', true); // Kill tree
                    ps.kill(process.pid); // Sometimes does not kill the subprocess of php server
                } catch (err) {
                    console.error(err);
                }
            });
    }
}

export default new NativePHP();
