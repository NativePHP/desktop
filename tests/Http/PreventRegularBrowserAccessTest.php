<?php

use Illuminate\Contracts\Http\Kernel;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Route;
use Native\Desktop\Http\Middleware\PreventRegularBrowserAccess;

function setNativeEnv(string $key, ?string $value): void
{
    if ($value === null) {
        putenv($key);
        unset($_ENV[$key], $_SERVER[$key]);

        return;
    }

    putenv("{$key}={$value}");
    $_ENV[$key] = $value;
    $_SERVER[$key] = $value;
}

beforeEach(function () {
    // The provider decides whether to register the global middleware while it
    // registers, so the app has to be rebuilt with the running flag set.
    setNativeEnv('NATIVEPHP_RUNNING', 'true');
    setNativeEnv('NATIVEPHP_SECRET', 'test-secret');
    setNativeEnv('NATIVEPHP_STORAGE_PATH', sys_get_temp_dir().'/nativephp-browser-access-test');

    $this->refreshApplication();

    // The native exception handler error_logs every 403, which PHPUnit flags as output.
    Exceptions::fake();

    Route::get('/app-route', fn () => 'secret data');
});

afterEach(function () {
    setNativeEnv('NATIVEPHP_RUNNING', null);
    setNativeEnv('NATIVEPHP_SECRET', null);
    setNativeEnv('NATIVEPHP_STORAGE_PATH', null);
});

it('pushes the middleware onto the kernel that handles requests', function () {
    expect(app(Kernel::class)->hasMiddleware(PreventRegularBrowserAccess::class))->toBeTrue();
});

it('blocks app routes without the secret', function () {
    $this->get('/app-route')->assertForbidden();
});

it('allows app routes with the secret cookie', function () {
    $this->withUnencryptedCookie('_php_native', 'test-secret')
        ->get('/app-route')
        ->assertOk()
        ->assertSee('secret data');
});

it('allows app routes with the secret header', function () {
    $this->withHeader('X-NativePHP-Secret', 'test-secret')
        ->get('/app-route')
        ->assertOk();
});

it('rejects a wrong secret', function () {
    $this->withHeader('X-NativePHP-Secret', 'wrong')
        ->get('/app-route')
        ->assertForbidden();
});
