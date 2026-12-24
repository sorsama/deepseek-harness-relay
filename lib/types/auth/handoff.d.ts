/**
 * Single-use codes that turn a paired device's bearer token into a browser
 * session.
 *
 * A paired app holds a bearer token, and an embedded WebView cannot attach a
 * header to the requests its page makes on its own: subresources, `fetch`
 * calls, and WebSocket upgrades all go out with cookies only. So the app trades
 * its token for a code over its own authenticated connection, and the WebView
 * redeems the code with one navigation, which sets the cookie.
 *
 * The code is the only secret that ever appears in a URL, and it is built to
 * survive appearing there: it works once, for one minute, and only while the
 * device that asked for it is still paired. Held in memory on purpose — a
 * relay restart drops every outstanding code, which is the safe direction.
 * @module dsh-relay/auth/handoff
 */
/** How long one code stays redeemable. */
export declare const HANDOFF_TTL_MS = 60000;
/** What a redeemed code carries. */
export interface HandoffGrant {
    /** The device the session will belong to. */
    readonly deviceId: string;
    /** Same-origin path the browser lands on after the cookie is set. */
    readonly next: string;
}
/** The outstanding handoff codes of one running relay. */
export declare class HandoffCodes {
    #private;
    /**
     * Mint a code for one device.
     * @param deviceId - the paired device asking.
     * @param next - same-origin path to land on, already validated.
     * @param now - current epoch millis.
     * @returns the opaque code and when it stops being redeemable.
     */
    issue(deviceId: string, next: string, now: number): {
        readonly code: string;
        readonly expiresAt: number;
    };
    /**
     * Redeem a code, once.
     *
     * The entry is deleted before it is judged, so a code that fails for being
     * expired is as spent as one that succeeded.
     * @param code - the value from the handoff URL.
     * @param now - current epoch millis.
     * @returns the device and landing path, or undefined when unknown, used, or expired.
     */
    consume(code: string, now: number): HandoffGrant | undefined;
    /**
     * Drop every outstanding code of one device, for when it is unpaired.
     * @param deviceId - the revoked device.
     */
    revokeDevice(deviceId: string): void;
    /** Drop every outstanding code. */
    clear(): void;
    /** How many codes are outstanding, expired ones included until the next issue. */
    get size(): number;
}
//# sourceMappingURL=handoff.d.ts.map