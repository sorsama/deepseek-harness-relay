/**
 * The namespace-scoped settings calls a remote client may make under
 * `privilegedMethods: loopback-only`.
 *
 * The rest of the pinned set is refused on its path alone. These two need the
 * body read, because the path does not say which namespace a call touches:
 *
 * - `settings/mutate` names its namespace in the payload, so the relay parses
 *   the request, refuses any namespace but {@link REMOTE_SETTINGS_NAMESPACE},
 *   and forwards a request it rebuilt from the fields it checked. Forwarding
 *   the client's own bytes instead would leave room for the harness to read
 *   them differently from the relay (a duplicate key, an encoding, a field the
 *   relay ignored); rebuilt, the harness sees exactly what was judged.
 * - `settings/describe` takes no namespace at all and answers every one, with
 *   schemas and values. It is forwarded with empty arguments, and the answer is
 *   cut down to the one namespace before it leaves the relay. An answer the
 *   relay cannot parse is refused rather than passed through, so nothing else
 *   can leak on a malformed or unexpected reply.
 *
 * Both are unary calls on `POST /api/<namespace>/<method>`; the harness refuses
 * to open a unary method over its WebSocket stream carrier, so this path is the
 * only one they can take.
 * @module dsh-relay/proxy/scoped-settings
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import { type ScopedSettingsMethod } from '../privileged.ts';
import { type UpstreamTarget } from './http.ts';
/** A request the relay rebuilt, or the reason it was refused. */
type Rebuilt = {
    readonly ok: true;
    readonly body: Record<string, unknown>;
} | {
    readonly ok: false;
    readonly message: string;
};
/**
 * Check one client request against the allowance and rebuild it from the
 * checked fields only.
 * @param method - the endpoint the path addressed.
 * @param parsed - the request body, parsed.
 * @returns the envelope to forward, or why it was refused.
 */
export declare function rebuildScopedRequest(method: ScopedSettingsMethod, parsed: unknown): Rebuilt;
/**
 * Cut a `settings/describe` answer down to the one namespace a remote client
 * may read.
 * @param parsed - the upstream answer, parsed.
 * @returns the filtered answer, or undefined when it is not a shape the relay
 * can vouch for.
 */
export declare function filterDescribeAnswer(parsed: unknown): Record<string, unknown> | undefined;
/**
 * Serve one namespace-scoped settings call for a remote client.
 * @param req - the inbound request, already authenticated.
 * @param res - the response, owned entirely by this call.
 * @param method - the scoped endpoint the path addressed.
 * @param target - the loopback harness.
 * @param log - where refusals are reported.
 * @returns resolution once the response is finished.
 */
export declare function serveScopedSettings(req: IncomingMessage, res: ServerResponse, method: ScopedSettingsMethod, target: UpstreamTarget, log: (message: string) => void): Promise<void>;
export {};
//# sourceMappingURL=scoped-settings.d.ts.map