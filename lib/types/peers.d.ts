/**
 * The transport behind computer linking.
 *
 * Two relays on two computers talk to each other over the same TLS listeners
 * they serve to browsers. Each side pins the other's SPKI, so a certificate
 * that changes under a link is a hard failure rather than a silent new trust
 * anchor. Calls are server-to-server: no browser cookies, one bearer token per
 * direction, no redirects followed, and a small body cap.
 *
 * The pinned request deliberately accepts the peer's self-signed certificate
 * first and then verifies its SPKI itself. Node's default verification cannot
 * be used here for the same reason a paired phone pins a key: there is no CA
 * behind a relay's self-signed certificate.
 * @module dsh-relay/peers
 */
/** This machine's name, as a peer should show it. */
export declare function peerName(): string;
/**
 * Whether a string is a base64 SHA-256 SPKI fingerprint, the form the pairing
 * page publishes and a QR carries.
 * @param value - the candidate.
 * @returns true for 44 base64 characters that decode to 32 bytes.
 */
export declare function isFingerprint(value: string): boolean;
/**
 * Normalize a relay's origin for storage, refusing anything a link cannot use.
 *
 * A link needs a TLS origin reachable from the other computer. Loopback names
 * this machine itself, and link-local or unspecified addresses reach nothing
 * the other PC can use, so both are refused rather than stored and discovered
 * broken later.
 * @param raw - the string an operator typed, or a peer answered with.
 * @returns the canonical `https://host:port` origin, or undefined.
 */
export declare function normalizePeerOrigin(raw: string): string | undefined;
/** One peer's answer. */
export interface PeerResponse {
    /** HTTP status. */
    readonly status: number;
    /** Body text, at most 64 KiB. */
    readonly body: string;
    /** SPKI fingerprint observed during the TLS handshake, when one completed. */
    readonly fingerprint?: string;
}
/** One call to a linked relay. */
export interface PeerRequestOptions {
    /** The peer's stored origin. */
    readonly origin: string;
    readonly method: 'GET' | 'POST';
    /** Path on the peer, always absolute. */
    readonly path: string;
    /** Link token for this direction, when the endpoint wants one. */
    readonly token?: string | undefined;
    /** JSON body, for a POST. */
    readonly json?: unknown;
    /** Pin to enforce against the presented certificate. */
    readonly pin?: string | undefined;
    /** Whole-call deadline. */
    readonly timeoutMs: number;
}
/**
 * Call one linked relay over pinned TLS.
 * @param options - where, how, and how long.
 * @returns the answer, with the fingerprint that was actually presented.
 * @throws {Error} with message `pin-mismatch`, `timeout`, or `response-too-large`,
 *   or the underlying socket error.
 */
export declare function peerRequest(options: PeerRequestOptions): Promise<PeerResponse>;
/**
 * One-use nonces for the open handoff.
 *
 * Held in memory on purpose: a relay restart invalidates every outstanding
 * handoff, which is the safe direction, and nothing here outlives a minute.
 */
export declare class OpenNonceStore {
    #private;
    /**
     * Mint a nonce for one peer.
     * @param peerId - the linked computer opening this relay.
     * @param now - current epoch millis.
     * @param ttlMs - how long it stays claimable.
     * @returns the opaque nonce.
     */
    issue(peerId: string, now: number, ttlMs?: number): string;
    /**
     * Claim a nonce, once.
     * @param nonce - the value from the handoff URL.
     * @param now - current epoch millis.
     * @returns the peer it was minted for, or undefined when unknown or expired.
     */
    consume(nonce: string, now: number): string | undefined;
}
//# sourceMappingURL=peers.d.ts.map