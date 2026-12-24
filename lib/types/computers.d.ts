/**
 * Linking two relays as computers.
 *
 * The direction that starts a link is the one whose operator holds the other
 * machine's pairing code. That caller:
 *
 * 1. offers its own reachable origin and certificate pin, plus a token the
 *    other side may call it with;
 * 2. receives the other side's origin, pin, and the token this side must
 *    present there;
 * 3. records the link.
 *
 * The side that accepted the code records it too, so both Computers pages
 * show the pair without a second manual step. Every later call — status,
 * open — presents one of those two tokens and is checked against the pinned
 * certificate.
 *
 * Nothing here trusts a password: the handoff sets the same session a sign-in
 * would, and only after the peer proved its link token. The browser still sees
 * the peer's self-signed certificate warning once, which the docs say plainly.
 * @module dsh-relay/computers
 */
import type { Authenticator } from './auth/index.ts';
import type { Config } from './config.ts';
import { OpenNonceStore } from './peers.ts';
import type { PeerRecord } from './state.ts';
/** Nonces for the open handoff; one process, one store, minute-long entries. */
export declare const openNonces: OpenNonceStore;
/** What a linking handler needs from the request it is serving. */
export interface ComputersContext {
    readonly auth: Authenticator;
    readonly config: Config;
    /** Origin this request arrived on, as the other side would reach it. */
    readonly origin: string;
    /** This listener's pin; absent on a plaintext listener. */
    readonly fingerprint?: string | undefined;
    /** Normalized source address, for the pairing lockout counter. */
    readonly address: string;
    readonly now: number;
}
/** One linked computer, with the reachability observed while the page rendered. */
export interface PeerView {
    readonly peer: PeerRecord;
    readonly online: boolean;
}
/** The JSON answer one peer endpoint sends. */
export interface PeerAnswer {
    readonly status: number;
    readonly body: Record<string, unknown>;
}
/**
 * Accept a link claimed with this machine's pairing code.
 *
 * Answers JSON for the other relay's operator; the message never names the
 * code or whether it existed, which is the same rule device pairing follows.
 * @param context - the request's relay state.
 * @param fields - the claimed code, the caller's name, origin, pin, and token.
 * @returns the status and body to send.
 */
export declare function acceptLink(context: ComputersContext, fields: Record<string, string>): Promise<PeerAnswer>;
/**
 * Link this relay to another one, using a code that relay issued.
 * @param context - this request's relay state.
 * @param input - the other relay's origin and code, and this PC's offered origin.
 * @returns success, or the sentence to show above the form.
 */
export declare function connectToPeer(context: ComputersContext, input: {
    readonly url: string;
    readonly code: string;
    readonly selfUrl: string;
    readonly pin?: string | undefined;
}): Promise<{
    readonly ok: true;
    readonly peer: PeerRecord;
} | {
    readonly ok: false;
    readonly error: string;
}>;
/**
 * List linked computers and whether each answers right now.
 *
 * The probe is made while the page renders, not on a background timer: a
 * laptop that closed its lid shows offline on the next visit without keeping
 * a scheduler alive in the harness process.
 * @param context - this request's relay state.
 * @returns one entry per link, newest first.
 */
export declare function listPeers(context: ComputersContext): Promise<PeerView[]>;
/**
 * The URL the browser should follow to open one linked computer's harness.
 * @param context - this request's relay state.
 * @param peerId - the link to open.
 * @returns the peer's own handoff URL, or a sentence to show instead.
 */
export declare function requestOpen(context: ComputersContext, peerId: string): Promise<{
    readonly url: string;
} | {
    readonly error: string;
}>;
//# sourceMappingURL=computers.d.ts.map