/**
 * Who is asking, and what that entitles them to.
 *
 * Every inbound request is classified into exactly one credential class before
 * anything is proxied. The classes are ordered by strength, and only the two
 * strongest reach the harness methods that are otherwise pinned to loopback:
 * a source address is not a credential, and the compatibility class that rests
 * on one is fenced accordingly.
 *
 * Verification on the request path is one HMAC against in-memory state. The
 * mobile client opens two WebSockets inside a 3-second budget and then calls
 * `host.describe`; a filesystem read or a scrypt derivation on that path turns
 * a working connection into a reconnect loop.
 * @module dsh-relay/auth
 */
import type { IncomingHttpHeaders } from 'node:http';
import type { Config } from '../config.ts';
import type { DeviceRecord, PeerRecord, RelayStore } from '../state.ts';
import { HandoffCodes } from './handoff.ts';
import { PairingWindow } from './pairing.ts';
/** Name of the signed sign-in cookie. */
export declare const SESSION_COOKIE = "dsh_relay_session";
/**
 * Name of the signed cookie a paired device's WebView carries.
 *
 * A separate name from {@link SESSION_COOKIE}, not a second subject under the
 * same one: the two carry different authority (a sign-in is the operator, a
 * device is not), and each name accepts exactly one subject shape, so a device
 * cookie's value pasted under the sign-in name verifies as nothing.
 */
export declare const DEVICE_COOKIE = "dsh_relay_device";
/** What a revocation took away, for listeners that hold live connections. */
export type Revocation = {
    readonly kind: 'device';
    readonly deviceId: string;
} | {
    readonly kind: 'everyone';
};
/**
 * Whether a request visibly came through a forwarding proxy.
 * @param headers - the inbound request headers.
 * @returns true when any forwarding header is present.
 */
export declare function isForwarded(headers: IncomingHttpHeaders): boolean;
/**
 * How a request proved who it is.
 *
 * `device-session` is a paired device's browser session, minted by the
 * handoff for a WebView that cannot send the device's bearer token. It carries
 * exactly the device's authority: never the operator's, refused wherever the
 * device itself would be, and dead the moment the device is unpaired.
 */
export type CredentialClass = 'loopback' | 'session' | 'device' | 'device-session' | 'address-grant' | 'none';
/** The verdict for one request. */
export interface Identity {
    readonly credential: CredentialClass;
    /** Device this request belongs to, when one is known. */
    readonly deviceId?: string;
    /**
     * Whether this request may reach the methods the harness pins to loopback.
     *
     * True for a genuine loopback caller always, and for a session, device, or
     * device-session credential when the operator configured
     * `privilegedMethods` to allow it.
     * Never true for an address grant: a source address is shared behind NAT,
     * reassigned by DHCP, rotated by IPv6 privacy extensions, and spoofable on
     * the same segment, so it cannot carry the configuration plane.
     */
    readonly privileged: boolean;
}
/** A request's identifying facts. */
export interface AuthRequest {
    readonly headers: IncomingHttpHeaders;
    /** Peer address of the socket, already normalized. */
    readonly address: string;
    /** Whether the peer address is loopback. */
    readonly local: boolean;
}
/** The refusal reason, when a sign-in attempt fails. */
export type SignInFailure = 'no-password' | 'locked-out' | 'bad-password';
/** Result of a successful sign-in. */
export interface SignInSuccess {
    /** The cookie value to set. */
    readonly cookie: string;
    /** Epoch millis the cookie expires. */
    readonly expiresAt: number;
}
/**
 * The relay's authentication state.
 *
 * Owns the in-memory token index, the pairing window, and the throttles; the
 * durable half lives in {@link RelayStore}.
 */
export declare class Authenticator {
    #private;
    private readonly store;
    private readonly config;
    readonly pairing: PairingWindow;
    /** Outstanding device-to-browser handoff codes. */
    readonly handoffs: HandoffCodes;
    /**
     * @param store - the durable state store.
     * @param config - resolved plugin configuration.
     */
    constructor(store: RelayStore, config: Config);
    /** Whether a password has been set at all. */
    get hasPassword(): boolean;
    /** Live, unrevoked devices, newest first. */
    get devices(): DeviceRecord[];
    /** Linked computers, newest first. */
    get peers(): PeerRecord[];
    /**
     * Resolve a bearer token to a linked computer.
     *
     * This is a link-scoped credential, not a harness credential: it is accepted
     * only by the peer endpoints, never by the proxy or the operator routes.
     * @param token - the token as presented.
     * @returns the peer, or undefined when the token is unknown or the link is gone.
     */
    peerForToken(token: string): PeerRecord | undefined;
    /**
     * Resolve the linked computer behind an `Authorization: Bearer` header.
     * @param headers - the inbound request headers.
     * @returns the peer, or undefined when no valid link token was presented.
     */
    identifyPeer(headers: AuthRequest['headers']): PeerRecord | undefined;
    /**
     * Record one request against the per-address rate limit.
     * @param address - normalized source address.
     * @param now - current epoch millis.
     * @returns true when the request is over the limit and must be refused.
     */
    exceedsRate(address: string, now: number): boolean;
    /**
     * When an address's lockout expires, or undefined when it is not locked out.
     * @param address - the normalized source address.
     * @param now - current epoch millis.
     * @returns epoch millis the lockout lifts.
     */
    lockedUntil(address: string, now: number): number | undefined;
    /**
     * Classify one request.
     * @param request - the request's headers, source address, and locality.
     * @param now - current epoch millis.
     * @returns the credential class and what it entitles the caller to.
     */
    identify(request: AuthRequest, now: number): Identity;
    /**
     * Mint a single-use handoff code for a paired device.
     *
     * The caller must already have proved the device with its bearer token; a
     * device session cannot mint one, so a cookie lifted out of a WebView cannot
     * renew itself past its own expiry.
     * @param deviceId - the device presenting its token.
     * @param next - same-origin landing path, already validated.
     * @param now - current epoch millis.
     * @returns the code and its expiry, or undefined when the device is not live.
     */
    openDeviceSession(deviceId: string, next: string, now: number): {
        readonly code: string;
        readonly expiresAt: number;
    } | undefined;
    /**
     * Redeem a handoff code into a device-session cookie.
     *
     * The cookie lives no longer than a sign-in would (`sessionTtlMs`) and never
     * past the device token's own expiry, so a handoff cannot extend a device.
     * @param code - the code from the handoff URL.
     * @param now - current epoch millis.
     * @returns the cookie value, its expiry, the device, and where to land; or
     * undefined when the code is unknown, used, expired, or its device is gone.
     */
    enterDeviceSession(code: string, now: number): (SignInSuccess & {
        readonly deviceId: string;
        readonly next: string;
    }) | undefined;
    /**
     * Hear about revocations, to close what a request check cannot reach.
     *
     * Every request re-checks its credential, so a revoked device's next call is
     * refused on its own. An established WebSocket makes no further calls,
     * though; a listener holding one subscribes here and closes it.
     * @param listener - called after each revocation is durable.
     * @returns a function that unsubscribes.
     */
    onRevoked(listener: (revocation: Revocation) => void): () => void;
    /**
     * Set or replace the sign-in password.
     * @param password - the new plaintext.
     * @returns resolution once the hash is durable.
     */
    setPassword(password: string): Promise<void>;
    /**
     * Verify a sign-in and mint a session cookie.
     * @param password - the plaintext as typed.
     * @param address - normalized source address, for the lockout counter.
     * @param now - current epoch millis.
     * @returns the cookie to set, or the reason the attempt was refused.
     */
    signIn(password: string, address: string, now: number): Promise<SignInSuccess | SignInFailure>;
    /**
     * Mint a browser session without a password.
     *
     * Only the cross-PC open handoff calls this, after the request proved it is
     * a linked computer presenting its link token. The result is the same
     * password-subject session a sign-in would produce, so the harness and the
     * relay treat it identically from then on.
     * @param now - current epoch millis.
     * @returns the cookie to set and when it expires.
     */
    sessionGrant(now: number): SignInSuccess;
    /**
     * Enrol a device against the outstanding pairing code.
     * @param options.code - the code as presented.
     * @param options.name - the device label to record.
     * @param options.address - normalized source address.
     * @param now - current epoch millis.
     * @returns the minted token and its device, or undefined when the code did not match.
     */
    pair(options: {
        readonly code: string;
        readonly name: string;
        readonly address: string;
    }, now: number): Promise<{
        readonly token: string;
        readonly device: DeviceRecord;
    } | 'locked-out' | undefined>;
    /**
     * Accept a computer link claimed with the outstanding pairing code.
     *
     * The caller is another relay's operator, holding a code this machine issued.
     * It hands over the token it will accept calls on (`callbackToken`); this
     * relay mints the token the peer presents here and returns it. Success
     * consumes the code, exactly like device pairing.
     * @param options.code - the code as presented.
     * @param options.name - the peer's label.
     * @param options.url - the peer's reachable origin, already validated as https.
     * @param options.fingerprint - the peer's certificate pin, already validated.
     * @param options.callbackToken - token this relay will present to the peer.
     * @param options.address - normalized source address, for the lockout counter.
     * @param now - current epoch millis.
     * @returns the recorded peer and the token its operator must keep, or the reason it failed.
     */
    pairComputer(options: {
        readonly code: string;
        readonly name: string;
        readonly url: string;
        readonly fingerprint: string;
        readonly callbackToken: string;
        readonly address: string;
    }, now: number): Promise<{
        readonly peer: PeerRecord;
        readonly token: string;
    } | 'locked-out' | undefined>;
    /**
     * Record a link this relay initiated, after the peer accepted it.
     * @param input - names and tokens already exchanged with the peer.
     * @param now - current epoch millis.
     * @returns the recorded peer.
     */
    recordPeer(input: {
        readonly name: string;
        readonly url: string;
        readonly fingerprint: string;
        readonly linkId: string;
        readonly inboundToken: string;
        readonly outboundToken: string;
        readonly address: string;
    }, now: number): Promise<PeerRecord>;
    /**
     * Drop one link, on this side only. The peer learns on its next call, which
     * stops authenticating, and shows the link as gone.
     * @param peerId - the peer to unlink.
     * @returns true when a link was removed.
     */
    removePeer(peerId: string): Promise<boolean>;
    /**
     * Record that a peer was reachable, from either direction.
     * @param peerId - the peer.
     * @param address - source address of its call, when it called this relay.
     * @param now - current epoch millis.
     * @returns resolution once the record is durable.
     */
    touchPeer(peerId: string, address: string | undefined, now: number): Promise<void>;
    /**
     * Refresh a device's grant after an accepted request from a new address.
     * @param deviceId - the device.
     * @param address - normalized source address.
     * @param now - current epoch millis.
     * @returns resolution once the record is durable.
     */
    touch(deviceId: string, address: string, now: number): Promise<void>;
    /**
     * Revoke one device and every grant it created.
     * @param deviceId - the device to revoke.
     * @param now - current epoch millis.
     * @returns true when a live device was revoked.
     */
    revoke(deviceId: string, now: number): Promise<boolean>;
    /**
     * Rotate the signing key, invalidating every cookie and every device token.
     *
     * Device records are dropped rather than kept with dead hashes: a token hash
     * is keyed by the signing key, so after rotation none of them could ever
     * match again and leaving them would only misreport what is enrolled.
     * @returns resolution once the new key is durable.
     */
    signOutEverywhere(): Promise<void>;
    /** Stop the throttle sweep. */
    dispose(): void;
}
//# sourceMappingURL=index.d.ts.map