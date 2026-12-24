/**
 * The harness browser session the relay presents upstream.
 *
 * From harness 0.1.2 the harness authenticates its complete `/api` surface —
 * every Remote call, the `/api/remote.mux` upgrade, and the session-log
 * download — against a signed, authority-bound cookie, and answers 401 without
 * one. The relay strips the client's own `Cookie` before forwarding (that
 * header authenticates the phone to the *relay* and means nothing upstream),
 * so without a session of its own every proxied request is refused.
 *
 * The relay cannot obtain one the way a browser does: the launch token is
 * printed once per harness process, is only accepted on the index route, and is
 * never persisted. What it can do is what the harness itself does — read the
 * durable signing secret from the credential store it shares and mint a cookie
 * directly. That is not a bypass. The relay already runs inside the harness
 * process with the operator's authority; a plugin that can read `ctx.credentials`
 * could call any harness API in-process without a cookie at all. Minting one
 * only lets it speak the same HTTP contract as the browser.
 *
 * @module dsh-relay/harness-session
 */
import type { Context } from '@deepseek-ai/cordis';
/** Mints harness browser-session cookies for proxied requests. */
export declare class HarnessSession {
    private readonly secret;
    private readonly nonce;
    private constructor();
    /**
     * Load the harness's cookie-signing secret.
     *
     * @param ctx - plugin context; `ctx.credentials` is the harness's own store.
     * @returns a minter, or undefined when the store holds no such secret yet.
     */
    static load(ctx: Context): Promise<HarnessSession | undefined>;
    /**
     * A minter backed by a secret of the caller's choosing. Tests only.
     * @param secret - a 32-byte signing secret.
     * @returns a minter over that secret.
     */
    static forTesting(secret?: Buffer): HarnessSession;
    /**
     * The `Cookie` header value proving a browser session for [authority].
     * @param authority - the upstream `host:port` this request will carry.
     * @returns one `name=value` pair, ready to send as `Cookie`.
     */
    cookieFor(authority: string): string;
}
/** Supplies the harness browser session a forwarded request presents. */
export interface HarnessSessionSource {
    /**
     * The `Cookie` header value for [authority], or undefined while the harness
     * has no secret for the relay to sign with.
     * @param authority - the upstream `host:port` this request will carry.
     * @returns one `name=value` pair, or undefined when unauthenticated.
     */
    cookieFor(authority: string): Promise<string | undefined>;
}
/**
 * The relay's live handle on the harness browser session, resolved from the
 * request path rather than once at startup.
 *
 * On a cold start this plugin mounts before `dsh-client-connection` has
 * written its signing secret, and the credentials service itself may attach
 * later still. A single read at startup froze that miss into every request for
 * the life of the process: the relay's own pages kept working while every
 * proxied call was answered 401, which a phone reports as a stream that would
 * not open. Here a miss is never remembered — each request that finds no
 * session reads the store again, so the first request after the secret exists
 * already carries it.
 *
 * A found secret is kept for the life of this relay. That matches the harness:
 * the connection loads the secret once when it activates and verifies every
 * cookie against that copy, so the stored record changing under a running
 * harness would not change what it accepts either.
 */
export declare class HarnessSessionResolver implements HarnessSessionSource {
    #private;
    private readonly ctx;
    private readonly onAvailable;
    /**
     * @param ctx - plugin context; `ctx.credentials` is the harness's own store.
     * @param onAvailable - called once, when the secret is first found.
     */
    constructor(ctx: Context, onAvailable?: () => void);
    /** Whether a session has been found, so forwarded requests authenticate. */
    get available(): boolean;
    /**
     * The current minter, reading the store while none has been found.
     * @returns the minter, or undefined while the harness has no such secret.
     */
    current(): Promise<HarnessSession | undefined>;
    /**
     * The `Cookie` header value for [authority].
     * @param authority - the upstream `host:port` this request will carry.
     * @returns one `name=value` pair, or undefined while unauthenticated.
     */
    cookieFor(authority: string): Promise<string | undefined>;
}
//# sourceMappingURL=harness-session.d.ts.map