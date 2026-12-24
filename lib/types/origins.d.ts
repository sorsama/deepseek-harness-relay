/**
 * Which origin a pairing QR should carry, and how the pairing page should
 * label it.
 *
 * A QR is scanned by a phone, so it must name an address the phone can route
 * to. The pairing page is normally opened on the machine running the harness,
 * and that page's own origin is `https://127.0.0.1:3443` — loopback, which is
 * the one address no other device on the network can reach. Encoding that
 * origin produced a QR that scanned successfully and then failed to connect:
 * the bug this module exists to remove.
 *
 * The machine usually has several non-loopback addresses, and only one of them
 * is the network the phone is on. Nothing here can know which — a virtual
 * machine adapter, a VPN, and the real Ethernet port all look like addresses —
 * so this module offers an ordering as a best guess and keeps the whole list so
 * the operator can pick. It deliberately mirrors what the relay logs at
 * startup, so the address in the QR is one the operator can see named.
 *
 * Each address also carries the label the picker shows. A raw
 * `https://[2405:9800:…]:3443` is nearly unreadable on a phone, so the label
 * names the adapter and keeps only the numeric address: `Wi-Fi — 192.168.1.5`.
 * A Tailscale-like adapter earns the `Tailscale` name only when the address is
 * verified to belong to Tailscale (see {@link isTailscaleAddress}); an adapter
 * that merely has "Tailscale" in its name is not proof, because a VPN client
 * or a renamed NIC can claim that string.
 * @module dsh-relay/origins
 */
import { networkInterfaces } from 'node:os';
/** One address as `node:os` reports it. */
export interface NetworkEntry {
    readonly address: string;
    readonly family: string;
    readonly internal?: boolean;
}
/** The interface map, as `node:os.networkInterfaces()` returns it. */
export type NetworkMap = Readonly<Record<string, readonly NetworkEntry[] | undefined>>;
/** One address a device could reach this relay at, with the label a person reads. */
export interface PairingAddress {
    /** `scheme://host:port`, ready for a QR payload or a form value. */
    readonly origin: string;
    /** The numeric address alone, unbracketed. */
    readonly address: string;
    /** The adapter name `node:os` reported, kept for diagnostics. */
    readonly interfaceName: string;
    readonly family: 'IPv4' | 'IPv6';
    /** Whether the address is verified to belong to Tailscale. */
    readonly tailscale: boolean;
    /** What the picker shows: `Tailscale — 100.121.55.94`. */
    readonly label: string;
}
/**
 * The origins a phone could plausibly reach this relay at, best guess first.
 * @param interfaces - the interface map; injectable so the ordering is testable.
 * @param scheme - the primary listener's scheme.
 * @param port - the primary listener's port.
 * @returns deduplicated candidates, most likely first, each labelled.
 */
export declare function pairingOrigins(interfaces: NetworkMap, scheme: 'http' | 'https', port: number): PairingAddress[];
/**
 * Whether an address is verified Tailscale.
 *
 * The interface name alone is not enough: a VPN client can create an adapter
 * called "Tailscale", and the 100.64.0.0/10 range is CGNAT that a carrier
 * network also hands out. Verification therefore needs an address only
 * Tailscale assigns — its `fd7a:115c:a1e0::/48` ULA, either on this address or
 * on the same adapter — or a 100.64/10 address on an adapter whose name says
 * Tailscale. A 100.64/10 address on any other adapter stays unverified.
 * @param name - the adapter name from `node:os`.
 * @param address - one address on that adapter.
 * @param adapterVerified - whether another address on the same adapter is
 * Tailscale's ULA (callers that inspect a whole adapter pass this).
 * @returns true only when the address is proven to be Tailscale's.
 */
export declare function isTailscaleAddress(name: string, address: string, adapterVerified?: boolean): boolean;
/**
 * The origins to offer on the pairing page, with the origin the operator is
 * already using kept in front.
 *
 * A loopback origin is never offered as a candidate: the phone cannot reach it,
 * so the page would present a QR that cannot work. When no network address
 * exists at all the loopback origin stays, because a QR that names the wrong
 * address is recoverable on the page while an empty page is not.
 * @param origin - the origin this page was requested on.
 * @param candidates - the machine's network origins, from {@link pairingOrigins}.
 * @returns one or more candidates, the default first.
 */
export declare function pairingOriginOptions(origin: string, candidates: readonly PairingAddress[]): PairingAddress[];
/**
 * Whether an origin names loopback.
 * @param origin - a `scheme://host[:port]` string.
 * @returns true for 127.0.0.0/8, ::1, and `localhost`.
 */
export declare function isLoopbackOrigin(origin: string): boolean;
/** The operating system's interface map; a named export so tests need no stub of `node:os`. */
export declare const systemInterfaces: typeof networkInterfaces;
//# sourceMappingURL=origins.d.ts.map