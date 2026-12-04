import type { ProgressInfo, UpdateDownloadedEvent, UpdateInfo } from 'electron-updater';
import electronUpdater from 'electron-updater';
import express from 'express';
import { notifyLaravel } from '../utils.js';
const { autoUpdater } = electronUpdater;

const router = express.Router();

const CHANNEL = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Follow an update channel ("latest", "beta", …), or electron-updater's default when null.
 * Setting autoUpdater.channel also turns allowDowngrade on: it is turned off again, so that
 * moving back from "beta" to "latest" keeps the running version until a newer one ships.
 */
export function applyChannel(channel: unknown): boolean {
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
    res.sendStatus(applyChannel(req.body?.channel) ? 200 : 422);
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

autoUpdater.addListener('update-available', (event: UpdateInfo) => {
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

autoUpdater.addListener('update-not-available', (event: UpdateInfo) => {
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

autoUpdater.addListener('error', (error: Error) => {
    notifyLaravel('events', {
        event: `\\Native\\Desktop\\Events\\AutoUpdater\\Error`,
        payload: {
            name: error.name,
            message: error.message,
            stack: error.stack,
        },
    });
});

autoUpdater.addListener('download-progress', (progressInfo: ProgressInfo) => {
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

autoUpdater.addListener('update-downloaded', (event: UpdateDownloadedEvent) => {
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

autoUpdater.addListener('update-cancelled', (event: UpdateInfo) => {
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
