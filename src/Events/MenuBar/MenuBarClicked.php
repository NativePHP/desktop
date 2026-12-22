<?php

namespace Native\Desktop\Events\MenuBar;

use Illuminate\Broadcasting\Channel;
use Illuminate\Broadcasting\InteractsWithSockets;
use Illuminate\Contracts\Broadcasting\ShouldBroadcastNow;
use Illuminate\Foundation\Events\Dispatchable;
use Illuminate\Queue\SerializesModels;
use Native\Desktop\Events\Contracts\DispatchableFromNative;

/**
 * @deprecated v3 moves this event to SupaNative\Desktop\MenuBar\Events\MenuBarClicked, with the key of the item. Nothing changes in v2.
 */
class MenuBarClicked implements DispatchableFromNative, ShouldBroadcastNow
{
    use Dispatchable, InteractsWithSockets, SerializesModels;

    public function __construct(public array $combo, public array $bounds, public array $position) {}

    public function broadcastOn()
    {
        return [
            new Channel('nativephp'),
        ];
    }
}
