<?php

namespace Native\Desktop\Http\Middleware;

use Closure;
use Illuminate\Http\Request;

class PreventRegularBrowserAccess
{
    public function handle(Request $request, Closure $next)
    {
        if (! config('nativephp-internal.running')) {
            return $next($request);
        }

        $secret = (string) config('nativephp-internal.secret');

        if ($secret === '') {
            return abort(403);
        }

        $cookie = $request->cookie('_php_native');
        $header = $request->header('X-NativePHP-Secret');

        if (is_string($cookie) && hash_equals($secret, $cookie)) {
            return $next($request);
        }

        if (is_string($header) && hash_equals($secret, $header)) {
            return $next($request);
        }

        return abort(403);
    }
}
