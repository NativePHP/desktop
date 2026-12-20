<?php

namespace Native\Desktop\Tests\Drivers;

use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\ServiceProvider;
use Native\Desktop\Drivers\Electron\ElectronServiceProvider;
use Native\Desktop\NativeServiceProvider;
use Orchestra\Testbench\TestCase;

class FakeDriverServiceProvider extends ServiceProvider {}

/**
 * Registers NativeServiceProvider only, unlike the package's base TestCase, so
 * that the driver provider it pulls in can be observed.
 */
class DriverProviderTest extends TestCase
{
    protected function getPackageProviders($app)
    {
        return [NativeServiceProvider::class];
    }

    // Not defineEnvironment(): Testbench calls that after the providers have registered.
    protected function resolveApplicationConfiguration($app)
    {
        parent::resolveApplicationConfiguration($app);

        if ($this->name() === 'test_a_third_party_driver_replaces_electron') {
            $app['config']->set('nativephp.driver_provider', FakeDriverServiceProvider::class);
        }
    }

    public function test_electron_is_the_default_driver(): void
    {
        $this->assertSame(ElectronServiceProvider::class, config('nativephp.driver_provider'));
        $this->assertNotNull($this->app->getProvider(ElectronServiceProvider::class));
        $this->assertArrayHasKey('native:run', Artisan::all());
    }

    public function test_a_third_party_driver_replaces_electron(): void
    {
        $this->assertNotNull($this->app->getProvider(FakeDriverServiceProvider::class));
        $this->assertNull($this->app->getProvider(ElectronServiceProvider::class));
        $this->assertArrayNotHasKey('native:run', Artisan::all());
    }
}
