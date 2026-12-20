<?php

use Native\Desktop\Alert;
use Native\Desktop\Client\Client;
use Native\Desktop\Dialog;
use Native\Desktop\Notification;
use Native\Desktop\ProgressBar;

it('lets a driver replace the client behind the static constructors', function (string $class, string $method, array $arguments) {
    $client = Mockery::mock(Client::class);
    $this->app->instance(Client::class, $client);

    $instance = $class::$method(...$arguments);

    expect((new ReflectionProperty($instance, 'client'))->getValue($instance))->toBe($client);
})->with([
    'alert' => [Alert::class, 'new', []],
    'dialog' => [Dialog::class, 'new', []],
    'notification' => [Notification::class, 'new', []],
    'progress bar' => [ProgressBar::class, 'create', [10]],
]);
