import electronUpdater from 'electron-updater';
import express from 'express';
import { notifyLaravel } from '../utils.js';
const { autoUpdater } = electronUpdater;
const router = express.Router();
const CHANNEL = /^[a-z0-9][a-z0-9-]*$/;
export function applyChannel(channel) {
    if (channel === null || channel === undefined || channel === '') {
        return true;
    }
    if (typeof channel !== 'string' || !CHANNEL.test(channel)) {
        return false;
    }
    autoUpdater.channel = channel;
    autoUpdater.allowPrerelease = channel !== 'latest';
    autoUpdater.allowDowngrade = false;
    return true;
}
router.post('/channel', (req, res) => {
    var _a;
    res.sendStatus(applyChannel((_a = req.body) === null || _a === void 0 ? void 0 : _a.channel) ? 200 : 422);
});
router.post('/check-for-updates', (req, res) => {
    autoUpdater.checkForUpdates();
    res.sendStatus(200);
});
router.post('/download-update', (req, res) => {
    autoUpdater.downloadUpdate();
    res.sendStatus(200);
});
router.post('/quit-and-install', (req, res) => {
    autoUpdater.quitAndInstall();
    res.sendStatus(200);
});
autoUpdater.addListener('checking-for-update', () => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\CheckingForUpdate`,
    });
});
autoUpdater.addListener('update-available', (event) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\UpdateAvailable`,
        payload: {
            version: event.version,
            files: event.files,
            releaseDate: event.releaseDate,
            releaseName: event.releaseName,
            releaseNotes: event.releaseNotes,
            stagingPercentage: event.stagingPercentage,
            minimumSystemVersion: event.minimumSystemVersion,
        },
    });
});
autoUpdater.addListener('update-not-available', (event) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\UpdateNotAvailable`,
        payload: {
            version: event.version,
            files: event.files,
            releaseDate: event.releaseDate,
            releaseName: event.releaseName,
            releaseNotes: event.releaseNotes,
            stagingPercentage: event.stagingPercentage,
            minimumSystemVersion: event.minimumSystemVersion,
        },
    });
});
autoUpdater.addListener('error', (error) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\Error`,
        payload: {
            name: error.name,
            message: error.message,
            stack: error.stack,
        },
    });
});
autoUpdater.addListener('download-progress', (progressInfo) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\DownloadProgress`,
        payload: {
            total: progressInfo.total,
            delta: progressInfo.delta,
            transferred: progressInfo.transferred,
            percent: progressInfo.percent,
            bytesPerSecond: progressInfo.bytesPerSecond,
        },
    });
});
autoUpdater.addListener('update-downloaded', (event) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\UpdateDownloaded`,
        payload: {
            downloadedFile: event.downloadedFile,
            version: event.version,
            files: event.files,
            releaseDate: event.releaseDate,
            releaseName: event.releaseName,
            releaseNotes: event.releaseNotes,
            stagingPercentage: event.stagingPercentage,
            minimumSystemVersion: event.minimumSystemVersion,
        },
    });
});
autoUpdater.addListener('update-cancelled', (event) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\UpdateCancelled`,
        payload: {
            version: event.version,
            files: event.files,
            releaseDate: event.releaseDate,
            releaseName: event.releaseName,
            releaseNotes: event.releaseNotes,
            stagingPercentage: event.stagingPercentage,
            minimumSystemVersion: event.minimumSystemVersion,
        },
    });
});
export default router;
