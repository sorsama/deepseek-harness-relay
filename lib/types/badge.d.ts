/**
 * A way back to the relay's own pages from inside the harness UI.
 *
 * The relay ships its operational pages on its own listener, so a person
 * looking at the chat had no way to reach pairing, the device list, or the
 * password form except by typing a path they had to already know.
 *
 * `ctx.webServer.tapIndex` is the seam: a pure html-to-html transform the SPA
 * server runs over every index response, the same mechanism the client module
 * system uses to inject its boot manifest.
 *
 * The href stays relative, which reads correctly through the relay and works
 * with no script at all. Served from the relay's own origin, `/relay/...` is
 * answered by the relay itself. Served from the harness's own loopback port it
 * falls through to the harness, which does not claim that prefix — the link is
 * then inert, and deliberately so: redirecting it to the relay's TLS origin
 * would send an embedding shell (the desktop app's Electron window) to a
 * self-signed certificate it cannot load, and a failed main-frame navigation
 * there is fatal. A dead link is the right failure; a broken application is
 * not. See the note in `src/index.ts` where the redirect used to live.
 *
 * An embedding page can hide it by putting `data-dsh-relay-badge="off"` on
 * its `<html>` element, which the stylesheet honours. The transform sees only
 * the HTML, never the request, so the relay cannot tell an embedded WebView
 * from a browser tab; the embedder says so itself, from a document-start
 * script, early enough for the link never to paint (the client guide shows
 * the fallback for a hook that runs before `<html>` exists). It stays a
 * stylesheet rule rather than a script, so the link still needs no script at
 * all, and it works on the harness's own port too.
 * @module dsh-relay/badge
 */
/** The `<html>` attribute an embedder sets to `off` to hide the link. */
export declare const BADGE_ATTRIBUTE = "data-dsh-relay-badge";
/**
 * Add the link to one index document.
 *
 * Applied to every index response, including each single-page-application
 * route fallback, so it is idempotent and never throws: it runs inside the
 * harness's own response path, where a failure would break the page rather
 * than just this link.
 * @param html - the index document as the frontend server rendered it.
 * @returns the document with the link before `</body>`, or unchanged when it
 * is already present or there is no body element to inject into.
 */
export declare function injectRelayLink(html: string): string;
//# sourceMappingURL=badge.d.ts.map