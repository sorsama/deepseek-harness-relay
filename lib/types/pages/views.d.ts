/**
 * The relay's page bodies.
 *
 * Every interaction is a plain form POST. No script runs on these pages beyond
 * the theme bootstrap, which means they work on a phone browser with scripting
 * restricted, they cannot leak a credential through an XHR that outlives the
 * page, and there is nothing to bundle. Cross-site form posts are refused by
 * the fence and the session cookie is `SameSite=Strict`, so the forms need no
 * separate token.
 *
 * Navigation is a control, not a line of prose. A page's ways onward are
 * buttons in an action row — `.btn` gives an anchor the same capsule the
 * harness's Button primitive gives a `button`, so a person reads one weight
 * and one hit target whether the action posts a form or follows a link.
 * @module dsh-relay/pages/views
 */
import type { PairingAddress } from '../origins.ts';
import type { DeviceRecord, PeerRecord } from '../state.ts';
/**
 * The sign-in page.
 * @param options.error - message to show above the form.
 * @param options.next - path to return to after a successful sign-in.
 * @returns the full HTML document.
 */
export declare function loginPage(options: {
    readonly error?: string | undefined;
    readonly next: string;
}): string;
/**
 * The page that sets a password, or replaces the one already set.
 *
 * This is deliberately separate from the sign-in page. A request from the
 * machine running the harness is already the operator — asking it for a
 * password would be theatre, since whoever is there has a shell — so the
 * sign-in page redirects it straight through. That left first-run setup with
 * nowhere to happen, which is what this page is for.
 * @param options.hasPassword - whether a password already exists.
 * @param options.error - message to show above the form.
 * @param options.next - path to return to afterwards.
 * @returns the full HTML document.
 */
export declare function passwordPage(options: {
    readonly hasPassword: boolean;
    readonly error?: string | undefined;
    readonly next: string;
}): string;
/**
 * The operator's pairing page: the QR, the code, and what a device does with them.
 * @param options - the live invitation and the origins it points at.
 * @returns the full HTML document.
 */
export declare function pairPage(options: {
    readonly qrSvg: string;
    readonly code: string;
    readonly expiresInSeconds: number;
    readonly url: string;
    /** Every network origin a phone could use, default first; absent when there is only one. */
    readonly origins?: readonly PairingAddress[] | undefined;
    /** Whether the QR had to fall back to loopback because no network address was found. */
    readonly loopbackOnly?: boolean | undefined;
    readonly plainUrl?: string | undefined;
    readonly fingerprint?: string | undefined;
}): string;
/**
 * The device-facing enrolment form.
 * @param options.error - message to show above the form.
 * @param options.code - a code carried in the URL, prefilled.
 * @returns the full HTML document.
 */
export declare function claimPage(options: {
    readonly error?: string | undefined;
    readonly code?: string | undefined;
}): string;
/**
 * Confirmation after a device enrols, carrying the token exactly once.
 * @param options - the minted credential and the addresses it works from.
 * @returns the full HTML document.
 */
export declare function pairedPage(options: {
    readonly deviceName: string;
    readonly token: string;
    readonly granted: boolean;
    readonly plainUrl?: string | undefined;
}): string;
/**
 * The device list, with revocation.
 * @param options - the enrolled devices and the relay's current posture.
 * @returns the full HTML document.
 */
export declare function devicesPage(options: {
    readonly devices: readonly DeviceRecord[];
    readonly now: number;
    readonly tlsMode: string;
    readonly hasPassword: boolean;
    readonly fingerprint?: string | undefined;
    readonly url: string;
    readonly plainUrl?: string | undefined;
}): string;
/**
 * The computers page: this PC's shared state, the form that links another PC,
 * and the linked computers with their last observed reachability.
 *
 * Linking is a two-step act on two machines: the other PC shows a pairing code
 * and its address, and this page takes them. The reverse record is written by
 * the other relay when it accepts the code, which is what makes the pair show
 * on both sides without a second visit.
 * @param options - this PC's posture and its live links.
 * @returns the full HTML document.
 */
export declare function computersPage(options: {
    readonly name: string;
    readonly now: number;
    readonly origins: readonly PairingAddress[];
    readonly fingerprint?: string | undefined;
    readonly tlsMode: string;
    readonly hasPassword: boolean;
    readonly deviceCount: number;
    readonly peers: readonly {
        readonly peer: PeerRecord;
        readonly online: boolean;
    }[];
    readonly enabled: boolean;
    /** Whether this page can navigate to a peer, which needs the relay's own TLS origin. */
    readonly navigable: boolean;
    readonly error?: string | undefined;
    readonly linked?: boolean | undefined;
    readonly unlinked?: boolean | undefined;
}): string;
/**
 * The last step of the open handoff: the session cookie is already set, and a
 * same-origin refresh carries it to the harness. A cross-site redirect would
 * not, because the cookie is SameSite=Strict.
 * @param peerName - the computer that was opened.
 * @returns the full HTML document.
 */
export declare function handoffPage(peerName: string): string;
/**
 * A standalone message, used for errors and confirmations.
 * @param options.title - the heading and document title.
 * @param options.message - body copy.
 * @param options.kind - which notice styling to use.
 * @returns the full HTML document.
 */
export declare function messagePage(options: {
    readonly title: string;
    readonly message: string;
    readonly kind?: 'error' | 'warn' | 'tip';
}): string;
//# sourceMappingURL=views.d.ts.map