import { notarize } from '@electron/notarize';

const MAX_ATTEMPTS = 3;
const RETRY_DELAYS = [1000, 3000];

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default async (context) => {
    // Only notarize when process is running on a Mac
    if (process.platform !== 'darwin') return;

    // And the current build target is macOS
    if (context.packager.platform.name !== 'mac') return;

    // BuildCommand always passes these, as empty strings when they aren't configured
    if (
        !process.env.NATIVEPHP_APPLE_ID ||
        !process.env.NATIVEPHP_APPLE_ID_PASS ||
        !process.env.NATIVEPHP_APPLE_TEAM_ID
    ) {
        console.warn(
            'skipping notarizing, NATIVEPHP_APPLE_ID, NATIVEPHP_APPLE_ID_PASS and NATIVEPHP_APPLE_TEAM_ID env variables must be set.',
        );
        return;
    }

    console.log('aftersign hook triggered, start to notarize app.');

    const appId = process.env.NATIVEPHP_APP_ID;

    const { appOutDir } = context;

    const appName = context.packager.appInfo.productFilename;

    let lastError;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
        try {
            await notarize({
                appBundleId: appId,
                appPath: `${appOutDir}/${appName}.app`,
                appleId: process.env.NATIVEPHP_APPLE_ID,
                appleIdPassword: process.env.NATIVEPHP_APPLE_ID_PASS,
                teamId: process.env.NATIVEPHP_APPLE_TEAM_ID,
                tool: 'notarytool',
            });

            console.log(`done notarizing ${appId}.`);

            return;
        } catch (error) {
            lastError = error;

            console.error(error);

            if (attempt < MAX_ATTEMPTS) {
                const delay = RETRY_DELAYS[attempt - 1];

                console.warn(
                    `notarizing ${appId} failed (attempt ${attempt}/${MAX_ATTEMPTS}), retrying in ${delay}ms.`,
                );

                await sleep(delay);
            }
        }
    }

    console.error(`notarizing ${appId} failed after ${MAX_ATTEMPTS} attempts.`);

    throw lastError;
};
