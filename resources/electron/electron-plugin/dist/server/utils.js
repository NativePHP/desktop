var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
import axios from 'axios';
import { session } from 'electron';
import { signEventBody } from './nativeEventSignature.js';
import state from './state.js';
export function appendCookie() {
    return __awaiter(this, void 0, void 0, function* () {
        const cookie = {
            url: `http://localhost:${state.phpPort}`,
            name: '_php_native',
            value: state.randomSecret,
        };
        yield session.defaultSession.cookies.set(cookie);
    });
}
export function notifyLaravel(endpoint_1) {
    return __awaiter(this, arguments, void 0, function* (endpoint, payload = {}) {
        if (endpoint === 'events') {
            broadcastToWindows('native-event', payload);
        }
        const headers = {
            'X-NativePHP-Secret': state.randomSecret,
        };
        let data = payload;
        if (endpoint === 'events') {
            const body = JSON.stringify(payload);
            headers['Content-Type'] = 'application/json';
            data = body;
            const signature = signEventBody(body);
            if (signature) {
                Object.assign(headers, signature);
            }
        }
        try {
            yield axios.post(`http://127.0.0.1:${state.phpPort}/_native/api/${endpoint}`, data, {
                headers,
            });
        }
        catch (e) {
            if (parseInt(process.env.SHELL_VERBOSITY) > 0) {
                console.error(`notifyLaravel('${endpoint}') failed:`, e instanceof Error ? e.message : e);
            }
        }
    });
}
export function pingPhpServer(timeout) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            yield axios.get(`http://127.0.0.1:${state.phpPort}/_native/api/health`, {
                headers: {
                    'X-NativePHP-Secret': state.randomSecret,
                },
                timeout,
                validateStatus: () => true,
            });
            return true;
        }
        catch (_a) {
            return false;
        }
    });
}
export function reloadWindows() {
    var _a;
    const windows = Object.values(state.windows);
    if ((_a = state.activeMenuBar) === null || _a === void 0 ? void 0 : _a.window) {
        windows.push(state.activeMenuBar.window);
    }
    windows
        .filter((window) => !window.isDestroyed())
        .forEach((window) => {
        window.webContents.reload();
    });
}
export function broadcastToWindows(event, payload) {
    var _a;
    Object.values(state.windows).forEach((window) => {
        window.webContents.send(event, payload);
    });
    if ((_a = state.activeMenuBar) === null || _a === void 0 ? void 0 : _a.window) {
        state.activeMenuBar.window.webContents.send(event, payload);
    }
}
export function shouldQuitOnWindowClose(platform, quitOnWindowClose) {
    return platform !== 'darwin' && quitOnWindowClose !== false;
}
export function focusFirstWindow(windows) {
    const window = windows.find((candidate) => !candidate.isDestroyed());
    if (!window) {
        return false;
    }
    if (window.isMinimized()) {
        window.restore();
    }
    window.focus();
    return true;
}
export function trimOptions(options) {
    Object.keys(options).forEach((key) => options[key] == null && delete options[key]);
    return options;
}
export function appendWindowIdToUrl(url, id) {
    return url + (url.indexOf('?') === -1 ? '?' : '&') + '_windowId=' + id;
}
export function goToUrl(url, windowId) {
    var _a;
    (_a = state.windows[windowId]) === null || _a === void 0 ? void 0 : _a.loadURL(appendWindowIdToUrl(url, windowId));
}
