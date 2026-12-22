<?php

namespace Native\Desktop;

use Illuminate\Support\Traits\Conditionable;
use Native\Desktop\Client\Client;

class AutoUpdater
{
    use Conditionable;

    public function __construct(protected Client $client) {}

    public function checkForUpdates(): void
    {
        $this->client->post('auto-updater/check-for-updates');
    }

    public function quitAndInstall(): void
    {
        $this->client->post('auto-updater/quit-and-install');
    }

    public function downloadUpdate(): void
    {
        $this->client->post('auto-updater/download-update');
    }

    /**
     * Follow another update channel ("latest", "beta", …) from the next check on.
     * Moving back to "latest" never downgrades: the running version is kept until
     * a newer one is released on that channel.
     */
    public function setChannel(string $channel): void
    {
        $this->client->post('auto-updater/channel', ['channel' => $channel]);
    }
}
