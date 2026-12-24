/**
 * How a request addressed to the harness's own web server is treated.
 *
 * Earlier releases redirected every `/relay/...` request there to the relay's
 * TLS listener. That is fatal to the desktop app: its window is an Electron
 * page, a main-frame navigation onto a self-signed certificate cannot complete,
 * and Electron reports the failure as a crash the app restarts onto.
 *
 * The route is now served instead — the same relay pages, rendered on the
 * harness origin — so the desktop window can change page in place, and a
 * browser on the machine can open `/relay/devices` directly.
 *
 * One caller still needs the redirect: DSH Mobile resolves *where* a relay is
 * by asking `/relay/health` and reading a 3xx that names the same path. So the
 * redirect survives for that probe and nothing else. A document navigation
 * (`Accept: text/html`) never receives it — that is the request the desktop app
 * makes, and the one that must never see a certificate it cannot trust.
 * @module dsh-relay/harness-origin
 */
import type { IncomingMessage } from 'node:http';
/** What to do with one request that reached the harness origin under `/relay`. */
export type HarnessOriginAction = 'serve' | 'redirect' | 'refuse';
/**
 * Decide one request's fate on the harness origin.
 * @param request - the inbound request.
 * @param loopbackPeer - whether the socket peer is this machine. The harness
 * binds loopback, so a non-loopback peer means something unexpected is in
 * front of it and the route stays closed.
 * @returns serve the relay route, answer the discovery probe with a redirect,
 * or refuse.
 */
export declare function harnessOriginAction(request: IncomingMessage, loopbackPeer: boolean): HarnessOriginAction;
/**
 * Whether a request addressed to the harness origin is addressed to this
 * server by something allowed to address it.
 *
 * The harness's own fence checks `/api` and knows nothing about `/relay`, so
 * serving these privileged pages there needs the same guards the relay's own
 * listener applies: the authority must be loopback (a page that rebinds a
 * name to this machine sends its own name as `Host`), and a browser-declared
 * cross-site request is refused outright. The `Origin` header is absent on a
 * plain navigation, which is the ordinary way these pages are opened.
 * @param request - the inbound request.
 * @returns true when the request may reach the relay's routes.
 */
export declare function harnessOriginTrusted(request: IncomingMessage): boolean;
//# sourceMappingURL=harness-origin.d.ts.map