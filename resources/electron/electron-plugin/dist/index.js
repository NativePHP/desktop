var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import { electronApp, optimizer } from '@electron-toolkit/utils';
import { initialize } from '@electron/remote/main/index.js';
import { app, powerMonitor, session } from 'electron';
import killSync from 'kill-sync';
import { resolve } from 'path';
import ps from 'ps-node';
import { applyChannel } from './server/api/autoUpdater.js';
import { stopAllProcesses } from './server/api/childProcess.js';
import { killScheduler, restartPhpServer, retrieveNativePHPConfig, retrievePhpIniSettings, runScheduler, startAPI, startPhpApp, } from './server/index.js';
import state from './server/state.js';
import { isSchedulerEnabled, notifyLaravel, pingPhpServer, reloadWindows } from './server/utils.js';
import { PhpServerWatchdog, watchdogOptionsFromConfig } from './server/watchdog.js';
import electronUpdater from 'electron-updater';
const { autoUpdater } = electronUpdater;
class NativePHP {
    constructor() {
        this.processes = [];
        this.mainWindow = null;
        this.schedulerInterval = undefined;
        this.phpWatchdog = null;
        this.quitting = false;
    }
    bootstrap(app, icon, phpBinary, cert, appPath) {
        initialize();
        state.icon = icon;
        state.php = phpBinary;
        state.caCert = cert;
        state.appPath = appPath;
        this.bootstrapApp(app);
        this.addEventListeners(app);
    }
    addEventListeners(app) {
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
        app.on('before-quit', (event) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (this.quitting) {
                return;
            }
            this.quitting = true;
            event.preventDefault();
            (_a = this.phpWatchdog) === null || _a === void 0 ? void 0 : _a.stop();
            this.killChildProcesses();
            stopAllProcesses();
            const deadline = Date.now() + 12000;
            while (Object.keys(state.processes).length > 0 && Date.now() < deadline) {
                yield new Promise((resolve) => setTimeout(resolve, 200));
            }
            setImmediate(() => app.quit());
        }));
        app.on('browser-window-created', (_, window) => {
            optimizer.watchWindowShortcuts(window);
        });
        app.on('activate', function (event, hasVisibleWindows) {
            if (!hasVisibleWindows) {
                notifyLaravel('booted');
            }
            event.preventDefault();
        });
    }
    bootstrapApp(app) {
        return __awaiter(this, void 0, void 0, function* () {
            yield app.whenReady();
            const config = yield this.loadConfig();
            this.setDockIcon();
            this.setAppUserModelId(config);
            this.setDeepLinkHandler(config);
            this.startAutoUpdater(config);
            yield this.startElectronApi();
            state.phpIni = yield this.loadPhpIni();
            yield this.startPhpApp(config);
            const schedulerEnabled = isSchedulerEnabled(config);
            if (schedulerEnabled) {
                this.startScheduler();
            }
            powerMonitor.on('suspend', () => {
                var _a;
                this.stopScheduler();
                (_a = this.phpWatchdog) === null || _a === void 0 ? void 0 : _a.pause();
            });
            powerMonitor.on('resume', () => {
                var _a;
                this.stopScheduler();
                if (schedulerEnabled) {
                    this.startScheduler();
                }
                (_a = this.phpWatchdog) === null || _a === void 0 ? void 0 : _a.resume();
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
            yield notifyLaravel('booted');
        });
    }
    loadConfig() {
        return __awaiter(this, void 0, void 0, function* () {
            let config = {};
            try {
                const result = yield retrieveNativePHPConfig();
                config = JSON.parse(result.stdout);
            }
            catch (error) {
                console.error(error);
            }
            return config;
        });
    }
    setDockIcon() {
        if (process.platform === 'darwin' && process.env.NODE_ENV === 'development') {
            app.dock.setIcon(state.icon);
        }
    }
    setAppUserModelId(config) {
        electronApp.setAppUserModelId(config === null || config === void 0 ? void 0 : config.app_id);
    }
    setDeepLinkHandler(config) {
        const deepLinkProtocol = config === null || config === void 0 ? void 0 : config.deeplink_scheme;
        if (deepLinkProtocol) {
            if (process.defaultApp) {
                if (process.argv.length >= 2) {
                    app.setAsDefaultProtocolClient(deepLinkProtocol, process.execPath, [resolve(process.argv[1])]);
                }
            }
            else {
                app.setAsDefaultProtocolClient(deepLinkProtocol);
            }
            if (process.platform !== 'darwin') {
                const gotTheLock = app.requestSingleInstanceLock();
                if (!gotTheLock) {
                    app.quit();
                    return;
                }
                else {
                    app.on('second-instance', (event, commandLine) => {
                        if (this.mainWindow) {
                            if (this.mainWindow.isMinimized())
                                this.mainWindow.restore();
                            this.mainWindow.focus();
                        }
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
    }
    startAutoUpdater(config) {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        if (((_a = config === null || config === void 0 ? void 0 : config.updater) === null || _a === void 0 ? void 0 : _a.enabled) === true) {
            autoUpdater.autoInstallOnAppQuit = ((_b = config === null || config === void 0 ? void 0 : config.updater) === null || _b === void 0 ? void 0 : _b.auto_install_on_app_quit) !== false;
            const defaultProvider = (_c = config === null || config === void 0 ? void 0 : config.updater) === null || _c === void 0 ? void 0 : _c.default;
            const publicUrl = (_f = (_e = (_d = config === null || config === void 0 ? void 0 : config.updater) === null || _d === void 0 ? void 0 : _d.providers) === null || _e === void 0 ? void 0 : _e[defaultProvider]) === null || _f === void 0 ? void 0 : _f.public_url;
            if (publicUrl) {
                autoUpdater.setFeedURL({
                    provider: 'generic',
                    url: publicUrl,
                });
            }
            autoUpdater.autoDownload = ((_g = config === null || config === void 0 ? void 0 : config.updater) === null || _g === void 0 ? void 0 : _g.auto_download) !== false;
            applyChannel((_h = config === null || config === void 0 ? void 0 : config.updater) === null || _h === void 0 ? void 0 : _h.channel);
            autoUpdater.checkForUpdatesAndNotify();
        }
    }
    startElectronApi() {
        return __awaiter(this, void 0, void 0, function* () {
            const electronApi = yield startAPI();
            state.electronApiPort = electronApi.port;
            console.log('Electron API server started on port', electronApi.port);
        });
    }
    loadPhpIni() {
        return __awaiter(this, void 0, void 0, function* () {
            let config = {};
            try {
                const result = yield retrievePhpIniSettings();
                config = JSON.parse(result.stdout);
            }
            catch (error) {
                console.error(error);
            }
            return config;
        });
    }
    startPhpApp(config) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const phpServer = yield startPhpApp();
            this.processes.push(phpServer);
            if (((_a = config === null || config === void 0 ? void 0 : config.watchdog) === null || _a === void 0 ? void 0 : _a.enabled) === false) {
                return;
            }
            this.phpWatchdog = new PhpServerWatchdog({
                start: restartPhpServer,
                ping: pingPhpServer,
                reloadWindows,
                onRestart: (previous, next) => {
                    this.processes = this.processes.filter((p) => p !== previous);
                    this.processes.push(next);
                },
            }, watchdogOptionsFromConfig(config === null || config === void 0 ? void 0 : config.watchdog));
            this.phpWatchdog.watch(phpServer);
        });
    }
    stopScheduler() {
        if (this.schedulerInterval) {
            clearInterval(this.schedulerInterval);
            this.schedulerInterval = null;
        }
        killScheduler();
    }
    startScheduler() {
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
    killChildProcesses() {
        this.stopScheduler();
        this.processes
            .filter((p) => p !== undefined)
            .forEach((process) => {
            if (!process || !process.pid)
                return;
            if (process.killed && process.exitCode !== null)
                return;
            try {
                killSync(process.pid, 'SIGTERM', true);
                ps.kill(process.pid);
            }
            catch (err) {
                console.error(err);
            }
        });
    }
}
export default new NativePHP();
