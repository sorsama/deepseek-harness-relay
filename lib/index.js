import { homedir, hostname, networkInterfaces } from "node:os";
import { X509Certificate, createHash, createHmac, createPublicKey, randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import z from "@deepseek-ai/schemastery";
import { join, resolve } from "node:path";
import { createServer, request } from "node:http";
import { createServer as createServer$1, request as request$1 } from "node:https";
import QRCode from "qrcode";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";

//#region lib/types/fence.js
/**
* The address an Android emulator reaches its host machine by.
*
* `10.0.2.2` is a fixed alias inside the emulator's private network, NAT'd to
* the host's loopback — so a request carrying it as `Host` and arriving on a
* loopback socket can only be the emulator on this machine. It is not an
* address the relay can discover: it never appears on any interface here, and
* `localAddresses()` cannot report it.
*
* Trusting it is narrower than it looks, and does not weaken the rebinding
* defence. That attack needs a browser to resolve an attacker's name to a
* local address and send the attacker's name as `Host`; to be refused here a
* page would have to send `Host: 10.0.2.2`, which requires the browser to be
* fetching `http://10.0.2.2:<port>` — an address that does not reach this
* relay from an ordinary machine. The exemption is gated on a direct loopback
* peer besides, so a forwarded request never receives it.
*/
const EMULATOR_HOST_ALIAS = "10.0.2.2";
/**
* Read one header as a single string.
* @param headers - the request's header map.
* @param name - lowercase header name.
* @returns the value, or undefined when absent or repeated.
*/
function header(headers, name$1) {
	const value = headers[name$1];
	return typeof value === "string" ? value : void 0;
}
/**
* Parse a bare `host` or `host:port` authority through WHATWG normalization.
* @param authority - the raw authority.
* @returns the normalized URL, or undefined when it does not parse.
*/
function parseAuthority(authority) {
	try {
		return new URL(`http://${authority}`);
	} catch {
		return;
	}
}
/**
* Canonical form of a parsed authority: `hostname`, or `hostname:port` when a
* port was written. The port is judged from parses under both special schemes,
* never from the raw string, so `:80` and `:443` still count as explicit.
* @param authority - the raw authority, as written.
* @param parsed - the same authority parsed under `http:`.
* @returns the canonical authority.
*/
function canonicalAuthority(authority, parsed) {
	const port = parsed.port !== "" ? parsed.port : new URL(`https://${authority}`).port;
	return port === "" ? parsed.hostname : `${parsed.hostname}:${port}`;
}
/**
* Whether a normalized hostname names the local loopback authority.
* @param hostname - WHATWG URL hostname; IPv6 literals retain their brackets.
* @returns true for localhost, IPv6 loopback, or any IPv4 address in 127/8.
*/
function isLoopbackHostname(hostname$1) {
	if (hostname$1 === "localhost" || hostname$1 === "[::1]") return true;
	const parts = hostname$1.split(".");
	return parts.length === 4 && parts[0] === "127" && parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255);
}
/**
* Whether an address is in a private, link-local, or loopback range.
*
* Address grants are refused outside these ranges: a public address is shared
* by everyone behind the same carrier NAT, so granting one would admit
* strangers along with the operator's phone.
* @param address - a bare IPv4 or IPv6 address, brackets optional.
* @returns true when the address is private, link-local, or loopback.
*/
function isPrivateAddress(address) {
	const bare = address.replace(/^\[/, "").replace(/\]$/, "").replace(/^::ffff:/i, "");
	if (bare === "::1") return true;
	const lower = bare.toLowerCase();
	if (lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80")) return true;
	const octets = bare.split(".");
	if (octets.length !== 4) return false;
	if (!octets.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return false;
	const a = Number(octets[0]);
	const b = Number(octets[1]);
	if (a === 10 || a === 127) return true;
	if (a === 172 && b >= 16 && b <= 31) return true;
	if (a === 192 && b === 168) return true;
	if (a === 169 && b === 254) return true;
	return false;
}
/**
* Whether a bind or peer address names this machine's loopback interface.
* @param address - an IPv4 or IPv6 literal, brackets and the IPv4-mapped prefix optional, or `localhost`.
* @returns true for `localhost`, `::1`, and any IPv4 address in 127/8.
*/
function isLoopbackAddress(address) {
	const bare = address.replace(/^\[/, "").replace(/\]$/, "").replace(/^::ffff:/i, "").toLowerCase();
	return bare === "::1" || isLoopbackHostname(bare);
}
/**
* Whether an address may hold an address grant.
*
* Beyond the private ranges {@link isPrivateAddress} admits, two kinds of
* address are never granted, because a grant on either admits far more than
* the phone that paired:
*
* - **Loopback.** A loopback peer is the operator only when it carries no
*   forwarding header; a reverse proxy on this machine connects from loopback
*   on behalf of everyone it serves. A grant on 127.0.0.1 would seat every one
*   of those clients as the paired device.
* - **This machine's own addresses.** Containers and virtual machines NAT'd
*   through the host reach it from the host's own address, so a grant on that
*   address admits every workload on the machine.
* @param address - a normalized source address.
* @returns true when a grant on this address admits only what it names.
*/
function isGrantableAddress(address) {
	if (!isPrivateAddress(address) || isLoopbackAddress(address)) return false;
	const bare = address.replace(/^\[/, "").replace(/\]$/, "").replace(/^::ffff:/i, "");
	return !localAddresses().includes(bare);
}
/**
* Refuse a configured authority that is not already canonical.
*
* Anything WHATWG parsing would silently rewrite is a typo that must fail the
* load rather than quietly widening or narrowing the grant: URL parts beyond
* the authority, a dangling colon, a zero-padded port, or a non-canonical host
* spelling.
* @param entry - the configured value, verbatim.
* @throws {Error} naming the offending entry.
*/
function assertTrustedAuthority(entry) {
	const parsed = parseAuthority(entry);
	if (parsed !== void 0 && canonicalAuthority(entry, parsed) === entry.toLowerCase()) return;
	throw new Error(`dsh-relay: trustedHosts entry ${JSON.stringify(entry)} is not a bare host[:port] authority`);
}
/**
* The IPv4 literals this machine is reachable at on its own networks.
* @returns non-internal IPv4 addresses, in interface order.
*/
function localAddresses() {
	const addresses = [];
	for (const entries of Object.values(networkInterfaces())) for (const entry of entries ?? []) if (entry.family === "IPv4" && !entry.internal) addresses.push(entry.address);
	return addresses;
}
/**
* The authorities this relay answers to.
* @param options.trustedHosts - operator-declared authorities, already validated.
* @param options.publicHostnames - names a port-forwarded deployment is reached by.
* @returns port-less authorities plus loopback, deduplicated.
*/
function relayAuthorities(options) {
	return [...new Set([
		"127.0.0.1",
		"localhost",
		...localAddresses(),
		...options.publicHostnames,
		...options.trustedHosts
	])];
}
/**
* Whether the request authority matches one declared authority. An entry with
* an explicit port matches that exact authority; a port-less entry matches the
* hostname on any port, which is the shape a bind-derived IP literal takes
* when the listen port is OS-assigned.
* @param hostUrl - the parsed request authority.
* @param authorities - the declared authorities.
* @returns true on a match.
*/
function matchesAuthority(hostUrl, authorities) {
	return authorities.some((entry) => {
		const parsed = parseAuthority(entry);
		if (parsed === void 0) return false;
		return canonicalAuthority(entry, parsed) === parsed.hostname ? parsed.hostname === hostUrl.hostname : parsed.host === hostUrl.host;
	});
}
/**
* Whether this is a browser navigating to a page, rather than fetching data.
*
* `navigate` mode with a `document` destination is the shape of a person
* arriving; restricting it to GET and HEAD keeps a cross-site form post — the
* actual request-forgery vector, which shares that mode and destination —
* on the refused side.
* @param request - the inbound request's method and headers.
* @returns true when the request is a safe top-level navigation.
*/
function isReadNavigation(request$2) {
	const method = (request$2.method ?? "GET").toUpperCase();
	if (method !== "GET" && method !== "HEAD") return false;
	if (header(request$2.headers, "sec-fetch-mode") !== "navigate") return false;
	const destination = header(request$2.headers, "sec-fetch-dest");
	return destination === void 0 || destination === "document";
}
/**
* Decide whether one request may reach the relay's routes or its proxy.
* @param request - the inbound request's headers, and whether its peer is
*   directly this machine.
* @param authorities - the authorities this relay answers to.
* @returns the rejection reason, or undefined when the request passes.
*/
function checkFence(request$2, authorities) {
	const host = header(request$2.headers, "host");
	if (host === void 0) return "missing-host";
	const hostUrl = parseAuthority(host);
	if (hostUrl === void 0) return "unparsable-host";
	if (!isLoopbackHostname(hostUrl.hostname) && !(request$2.directLoopbackPeer === true && hostUrl.hostname === EMULATOR_HOST_ALIAS) && !matchesAuthority(hostUrl, authorities)) return "untrusted-host";
	if (header(request$2.headers, "sec-fetch-site") === "cross-site" && !isReadNavigation(request$2)) return "cross-site";
	const origin = header(request$2.headers, "origin");
	if (origin === void 0) return void 0;
	if (origin === "null") return "opaque-origin";
	try {
		return new URL(origin).host === hostUrl.host ? void 0 : "origin-mismatch";
	} catch {
		return "origin-mismatch";
	}
}

//#endregion
//#region lib/types/auth/handoff.js
/** Bytes of entropy in one handoff code. */
const CODE_BYTES = 24;
/** How long one code stays redeemable. */
const HANDOFF_TTL_MS = 6e4;
/**
* Outstanding codes one device may hold at once.
*
* An app asks for a code each time it creates its WebView. A handful covers a
* retry or two; more than that is a loop, and the oldest code is the one to
* drop because it is the one least likely to still be wanted.
*/
const MAX_PER_DEVICE = 8;
/** Outstanding codes across every device, so a misbehaving client cannot grow this without bound. */
const MAX_TOTAL = 512;
/** The outstanding handoff codes of one running relay. */
var HandoffCodes = class {
	#entries = /* @__PURE__ */ new Map();
	/**
	* Mint a code for one device.
	* @param deviceId - the paired device asking.
	* @param next - same-origin path to land on, already validated.
	* @param now - current epoch millis.
	* @returns the opaque code and when it stops being redeemable.
	*/
	issue(deviceId, next, now) {
		this.#sweep(now);
		const mine = [...this.#entries].filter(([, entry]) => entry.deviceId === deviceId);
		for (const [code$1] of mine.slice(0, Math.max(0, mine.length - MAX_PER_DEVICE + 1))) this.#entries.delete(code$1);
		if (this.#entries.size >= MAX_TOTAL) {
			const oldest = this.#entries.keys().next();
			if (oldest.done !== true) this.#entries.delete(oldest.value);
		}
		const code = randomBytes(CODE_BYTES).toString("base64url");
		const expiresAt = now + HANDOFF_TTL_MS;
		this.#entries.set(code, {
			deviceId,
			next,
			issuedAt: now,
			expiresAt
		});
		return {
			code,
			expiresAt
		};
	}
	/**
	* Redeem a code, once.
	*
	* The entry is deleted before it is judged, so a code that fails for being
	* expired is as spent as one that succeeded.
	* @param code - the value from the handoff URL.
	* @param now - current epoch millis.
	* @returns the device and landing path, or undefined when unknown, used, or expired.
	*/
	consume(code, now) {
		const entry = this.#entries.get(code);
		if (entry === void 0) return void 0;
		this.#entries.delete(code);
		if (now >= entry.expiresAt || now < entry.issuedAt) return void 0;
		return {
			deviceId: entry.deviceId,
			next: entry.next
		};
	}
	/**
	* Drop every outstanding code of one device, for when it is unpaired.
	* @param deviceId - the revoked device.
	*/
	revokeDevice(deviceId) {
		for (const [code, entry] of this.#entries) if (entry.deviceId === deviceId) this.#entries.delete(code);
	}
	/** Drop every outstanding code. */
	clear() {
		this.#entries.clear();
	}
	/** How many codes are outstanding, expired ones included until the next issue. */
	get size() {
		return this.#entries.size;
	}
	/** Forget expired codes. */
	#sweep(now) {
		for (const [code, entry] of this.#entries) if (now >= entry.expiresAt) this.#entries.delete(code);
	}
};

//#endregion
//#region lib/types/auth/password.js
const scryptAsync = promisify(scrypt);
/**
* scrypt work factor. Raising it later stays verifiable because each record
* carries the cost it was written with.
*/
const DEFAULT_COST = 16384;
/** scrypt block size. */
const BLOCK_SIZE = 8;
/** scrypt parallelization. */
const PARALLELISM = 1;
/** Derived key length in bytes. */
const KEY_LENGTH = 64;
/** Bytes of salt per record. */
const SALT_BYTES = 16;
/**
* Node's default maxmem (32 MiB) is below what N=16384, r=8 needs; state the
* requirement rather than lowering the work factor to fit the default.
* @param cost - the scrypt N parameter.
* @returns the memory ceiling to pass to scrypt.
*/
function maxmemFor(cost) {
	return 256 * cost * BLOCK_SIZE * 2;
}
/**
* Hash a password for storage.
* @param password - the plaintext, as typed.
* @returns the record to persist; the plaintext is never retained.
*/
async function hashPassword(password) {
	const salt = randomBytes(SALT_BYTES);
	const derived = await scryptAsync(password.normalize("NFKC"), salt, KEY_LENGTH, {
		N: DEFAULT_COST,
		r: BLOCK_SIZE,
		p: PARALLELISM,
		maxmem: maxmemFor(DEFAULT_COST)
	});
	return {
		salt: salt.toString("hex"),
		hash: derived.toString("hex"),
		cost: DEFAULT_COST,
		updatedAt: Date.now()
	};
}
/**
* Verify a candidate password against a stored record.
* @param record - the stored credential.
* @param candidate - the plaintext to check.
* @returns true on a match; comparison is constant time in the hash length.
*/
async function verifyPassword(record, candidate) {
	const expected = Buffer.from(record.hash, "hex");
	const derived = await scryptAsync(candidate.normalize("NFKC"), Buffer.from(record.salt, "hex"), expected.length, {
		N: record.cost,
		r: BLOCK_SIZE,
		p: PARALLELISM,
		maxmem: maxmemFor(record.cost)
	});
	return derived.length === expected.length && timingSafeEqual(derived, expected);
}

//#endregion
//#region lib/types/auth/tokens.js
/** Bytes of entropy in a device bearer token. */
const TOKEN_BYTES = 32;
/** Bytes of entropy in a device id. */
const DEVICE_ID_BYTES = 8;
/**
* Compare two strings without leaking their difference through timing.
* @param a - first value.
* @param b - second value.
* @returns true when the values are byte-identical.
*/
function constantTimeEqual(a, b) {
	const left = Buffer.from(a, "utf8");
	const right = Buffer.from(b, "utf8");
	if (left.length !== right.length) return false;
	return timingSafeEqual(left, right);
}
/**
* Mint a new bearer token.
* @returns a URL-safe token; only its hash is ever stored.
*/
function mintToken() {
	return randomBytes(TOKEN_BYTES).toString("base64url");
}
/**
* Mint a new device id.
* @returns a short opaque id, also the revocation handle.
*/
function mintDeviceId() {
	return randomBytes(DEVICE_ID_BYTES).toString("hex");
}
/**
* Mint the id both sides of a computer link record.
*
* Hex rather than base64url so it survives a log line, a copy-paste, and the
* page footer untouched.
* @returns a short opaque link id.
*/
function mintLinkId() {
	return randomBytes(DEVICE_ID_BYTES).toString("hex");
}
/**
* Hash a bearer token for storage and for the in-memory lookup index.
* @param signingKey - the relay's current signing key.
* @param token - the bearer token as presented.
* @returns the keyed hash, hex.
*/
function hashToken(signingKey, token) {
	return createHmac("sha256", signingKey).update(token).digest("hex");
}
/**
* Sign a set of session claims into a cookie value.
* @param signingKey - the relay's current signing key.
* @param claims - the claims to carry.
* @returns `<payload>.<signature>`, both base64url.
*/
function signSession(signingKey, claims) {
	const payload = Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
	return `${payload}.${createHmac("sha256", signingKey).update(payload).digest("base64url")}`;
}
/**
* Verify a cookie value and return its claims.
*
* A clock step backwards — suspend and resume, an NTP correction — would
* otherwise make a long-lived cookie appear freshly issued or instantly
* expired, so a cookie claiming to be issued in the future is refused rather
* than trusted.
* @param signingKey - the relay's current signing key.
* @param value - the cookie value as presented.
* @param now - current epoch millis.
* @returns the claims, or undefined when the value is forged, malformed, or expired.
*/
function verifySession(signingKey, value, now) {
	const separator = value.lastIndexOf(".");
	if (separator <= 0) return void 0;
	const payload = value.slice(0, separator);
	if (!constantTimeEqual(value.slice(separator + 1), createHmac("sha256", signingKey).update(payload).digest("base64url"))) return void 0;
	let claims;
	try {
		claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
	} catch {
		return;
	}
	if (typeof claims.subject !== "string") return void 0;
	if (typeof claims.issuedAt !== "number" || typeof claims.expiresAt !== "number") return void 0;
	if (now >= claims.expiresAt) return void 0;
	if (now < claims.issuedAt) return void 0;
	return claims;
}
/**
* Read one cookie out of a request's `Cookie` header.
* @param header - the raw header value, or undefined.
* @param name - the cookie name.
* @returns the decoded value, or undefined when absent.
*/
function readCookie(header$1, name$1) {
	if (header$1 === void 0) return void 0;
	for (const part of header$1.split(";")) {
		const separator = part.indexOf("=");
		if (separator < 0) continue;
		if (part.slice(0, separator).trim() !== name$1) continue;
		return decodeURIComponent(part.slice(separator + 1).trim());
	}
}
/**
* Read a bearer credential from an `Authorization` header.
* @param header - the raw header value, or undefined.
* @returns the token, or undefined when the header is absent or not a bearer.
*/
function readBearer(header$1) {
	if (header$1 === void 0) return void 0;
	return /^Bearer +(\S+)$/i.exec(header$1.trim())?.[1];
}

//#endregion
//#region lib/types/auth/pairing.js
/**
* The live pairing window.
*
* At most one code is outstanding: a second `issue()` replaces the first, so
* an operator who re-opens the pairing screen cannot accidentally leave a
* forgotten invitation valid behind them.
*/
var PairingWindow = class {
	#current;
	/**
	* Issue a fresh code, replacing any outstanding one.
	* @param digits - length of the numeric code.
	* @param windowMs - how long it stays claimable.
	* @param now - current epoch millis.
	* @returns the new code.
	*/
	issue(digits, windowMs, now) {
		let code = "";
		while (code.length < digits) code += String(randomInt(0, 10));
		this.#current = {
			code,
			expiresAt: now + windowMs
		};
		return this.#current;
	}
	/**
	* The outstanding code, if one is still claimable.
	* @param now - current epoch millis.
	* @returns the code, or undefined when none is outstanding or it expired.
	*/
	peek(now) {
		if (this.#current === void 0) return void 0;
		if (now >= this.#current.expiresAt) {
			this.#current = void 0;
			return;
		}
		return this.#current;
	}
	/**
	* Claim the outstanding code.
	*
	* Success consumes it, so a code intercepted in transit is worthless once
	* the intended device has used it — and an operator who sees an unexpected
	* "already paired" is being told the code leaked.
	* @param candidate - the code as presented.
	* @param now - current epoch millis.
	* @returns true when the code matched and has now been consumed.
	*/
	claim(candidate, now) {
		const current = this.peek(now);
		if (current === void 0) return false;
		if (!constantTimeEqual(candidate, current.code)) return false;
		this.#current = void 0;
		return true;
	}
	/** Withdraw any outstanding code. */
	clear() {
		this.#current = void 0;
	}
};
/**
* Build the payload a QR code or a copied link carries.
* @param parts - the relay's reachable origins, certificate identity, and live code.
* @returns the payload, ready to serialize.
*/
function pairingPayload(parts) {
	const urls = parts.urls === void 0 ? void 0 : [...new Set([parts.url, ...parts.urls])];
	return {
		v: 1,
		kind: "dsh-relay-pair",
		url: parts.url,
		...urls !== void 0 && urls.length > 1 && { urls },
		...parts.plainUrl !== void 0 && { plainUrl: parts.plainUrl },
		...parts.fingerprint !== void 0 && { fingerprint: parts.fingerprint },
		code: parts.code.code,
		expiresAt: parts.code.expiresAt
	};
}

//#endregion
//#region lib/types/auth/ratelimit.js
/**
* Per-address request throttling and sign-in lockout.
*
* Both are keyed by source address and held in memory only: they are abuse
* controls, not durable policy, and losing them on restart is correct — the
* credentials themselves are what survive.
* @module dsh-relay/auth/ratelimit
*/
/** How long an idle address's counters are kept before being dropped. */
const IDLE_EVICTION_MS = 36e5;
/** Window the request rate is measured over. */
const WINDOW_MS = 6e4;
/**
* Request and sign-in throttles, keyed by source address.
*
* The eviction sweep is the only timer; the caller owns it through
* {@link dispose} so a plugin unload leaves nothing running.
*/
var Throttle = class {
	limits;
	#addresses = /* @__PURE__ */ new Map();
	#sweep;
	/**
	* @param limits.requestsPerMinute - requests one address may make per minute.
	* @param limits.maxFailures - failed sign-ins before lockout.
	* @param limits.lockoutMs - how long a lockout lasts.
	*/
	constructor(limits) {
		this.limits = limits;
		this.#sweep = setInterval(() => {
			this.#evict();
		}, IDLE_EVICTION_MS);
		this.#sweep.unref();
	}
	/**
	* Counters for one address, created on first sight.
	* @param address - normalized source address.
	* @returns the live counters.
	*/
	#for(address) {
		let counters = this.#addresses.get(address);
		if (counters === void 0) {
			counters = {
				requests: [],
				failures: 0,
				lockedUntil: 0
			};
			this.#addresses.set(address, counters);
		}
		return counters;
	}
	/**
	* Record one request and report whether it exceeds the rate limit.
	* @param address - normalized source address.
	* @param now - current epoch millis.
	* @returns true when the request is over the limit and must be refused.
	*/
	exceedsRate(address, now) {
		const counters = this.#for(address);
		const cutoff = now - WINDOW_MS;
		while (counters.requests.length > 0 && counters.requests[0] <= cutoff) counters.requests.shift();
		counters.requests.push(now);
		return counters.requests.length > this.limits.requestsPerMinute;
	}
	/**
	* Whether sign-in from this address is currently locked out.
	* @param address - normalized source address.
	* @param now - current epoch millis.
	* @returns epoch millis the lockout ends, or undefined when not locked.
	*/
	lockedUntil(address, now) {
		const counters = this.#addresses.get(address);
		if (counters === void 0 || counters.lockedUntil <= now) return void 0;
		return counters.lockedUntil;
	}
	/**
	* Record a failed sign-in, locking the address out at the threshold.
	* @param address - normalized source address.
	* @param now - current epoch millis.
	*/
	recordFailure(address, now) {
		const counters = this.#for(address);
		counters.failures += 1;
		if (counters.failures >= this.limits.maxFailures) {
			counters.failures = 0;
			counters.lockedUntil = now + this.limits.lockoutMs;
		}
	}
	/**
	* Clear the failure counter after a successful sign-in.
	* @param address - normalized source address.
	*/
	recordSuccess(address) {
		const counters = this.#addresses.get(address);
		if (counters === void 0) return;
		counters.failures = 0;
		counters.lockedUntil = 0;
	}
	/** Drop counters for addresses that have gone quiet. */
	#evict() {
		const cutoff = Date.now() - IDLE_EVICTION_MS;
		for (const [address, counters] of this.#addresses) if ((counters.requests.at(-1) ?? 0) <= cutoff && counters.lockedUntil <= Date.now()) this.#addresses.delete(address);
	}
	/** Stop the eviction sweep and drop every counter. */
	dispose() {
		clearInterval(this.#sweep);
		this.#addresses.clear();
	}
};

//#endregion
//#region lib/types/auth/index.js
/** Name of the signed sign-in cookie. */
const SESSION_COOKIE = "dsh_relay_session";
/**
* Name of the signed cookie a paired device's WebView carries.
*
* A separate name from {@link SESSION_COOKIE}, not a second subject under the
* same one: the two carry different authority (a sign-in is the operator, a
* device is not), and each name accepts exactly one subject shape, so a device
* cookie's value pasted under the sign-in name verifies as nothing.
*/
const DEVICE_COOKIE = "dsh_relay_device";
/** Subject of a sign-in session. */
const PASSWORD_SUBJECT = "password";
/** Prefix of a device session's subject; the device id follows it. */
const DEVICE_SUBJECT_PREFIX = "device:";
/**
* Headers a forwarding proxy stamps on the traffic it relays.
*
* Funnel, Serve, and Caddy always add `X-Forwarded-For`; nginx does in any
* configuration written from its own documentation. A browser never sends any
* of these on its own, so a false positive costs one sign-in, while a false
* negative seats the internet in the operator's chair.
*/
const FORWARDING_TELLS = [
	"forwarded",
	"x-forwarded-for",
	"x-forwarded-host",
	"x-forwarded-proto",
	"x-real-ip",
	"via"
];
/**
* Whether a request visibly came through a forwarding proxy.
* @param headers - the inbound request headers.
* @returns true when any forwarding header is present.
*/
function isForwarded(headers) {
	return FORWARDING_TELLS.some((name$1) => headers[name$1] !== void 0);
}
/**
* The relay's authentication state.
*
* Owns the in-memory token index, the pairing window, and the throttles; the
* durable half lives in {@link RelayStore}.
*/
var Authenticator = class {
	store;
	config;
	/** token hash → device id, rebuilt from the store on construction and on every mutation. */
	#tokenIndex = /* @__PURE__ */ new Map();
	/** token hash → peer id, for tokens another relay presents to this one. */
	#peerIndex = /* @__PURE__ */ new Map();
	#throttle;
	#revocationListeners = /* @__PURE__ */ new Set();
	pairing = new PairingWindow();
	/** Outstanding device-to-browser handoff codes. */
	handoffs = new HandoffCodes();
	/**
	* @param store - the durable state store.
	* @param config - resolved plugin configuration.
	*/
	constructor(store, config) {
		this.store = store;
		this.config = config;
		this.#throttle = new Throttle({
			requestsPerMinute: config.rateLimitPerMinute,
			maxFailures: config.maxFailedAttempts,
			lockoutMs: config.lockoutMs
		});
		this.#reindex();
	}
	/** Rebuild the token lookup indexes from durable state. */
	#reindex() {
		const index = /* @__PURE__ */ new Map();
		for (const device of Object.values(this.store.state.devices)) {
			if (device.revokedAt !== void 0) continue;
			index.set(device.tokenHash, device.id);
		}
		this.#tokenIndex = index;
		const peers = /* @__PURE__ */ new Map();
		for (const peer of Object.values(this.store.state.peers)) peers.set(peer.inboundTokenHash, peer.id);
		this.#peerIndex = peers;
	}
	/** Whether a password has been set at all. */
	get hasPassword() {
		return this.store.state.password !== void 0;
	}
	/** Live, unrevoked devices, newest first. */
	get devices() {
		return Object.values(this.store.state.devices).filter((device) => device.revokedAt === void 0).toSorted((a, b) => b.createdAt - a.createdAt);
	}
	/** Linked computers, newest first. */
	get peers() {
		return Object.values(this.store.state.peers).toSorted((a, b) => b.createdAt - a.createdAt);
	}
	/**
	* Resolve a bearer token to a linked computer.
	*
	* This is a link-scoped credential, not a harness credential: it is accepted
	* only by the peer endpoints, never by the proxy or the operator routes.
	* @param token - the token as presented.
	* @returns the peer, or undefined when the token is unknown or the link is gone.
	*/
	peerForToken(token) {
		const peerId = this.#peerIndex.get(hashToken(this.store.state.signingKey, token));
		if (peerId === void 0) return void 0;
		return this.store.state.peers[peerId];
	}
	/**
	* Resolve the linked computer behind an `Authorization: Bearer` header.
	* @param headers - the inbound request headers.
	* @returns the peer, or undefined when no valid link token was presented.
	*/
	identifyPeer(headers) {
		const token = readBearer(headers.authorization);
		return token === void 0 ? void 0 : this.peerForToken(token);
	}
	/**
	* Record one request against the per-address rate limit.
	* @param address - normalized source address.
	* @param now - current epoch millis.
	* @returns true when the request is over the limit and must be refused.
	*/
	exceedsRate(address, now) {
		return this.#throttle.exceedsRate(address, now);
	}
	/**
	* When an address's lockout expires, or undefined when it is not locked out.
	* @param address - the normalized source address.
	* @param now - current epoch millis.
	* @returns epoch millis the lockout lifts.
	*/
	lockedUntil(address, now) {
		return this.#throttle.lockedUntil(address, now);
	}
	/**
	* Classify one request.
	* @param request - the request's headers, source address, and locality.
	* @param now - current epoch millis.
	* @returns the credential class and what it entitles the caller to.
	*/
	identify(request$2, now) {
		const allowPrivileged = this.config.privilegedMethods === "allow-authenticated";
		if (request$2.local && !isForwarded(request$2.headers)) return {
			credential: "loopback",
			privileged: true
		};
		const bearer = readBearer(request$2.headers.authorization);
		if (bearer !== void 0) {
			const device = this.#deviceForToken(bearer, now);
			if (device !== void 0) return {
				credential: "device",
				deviceId: device.id,
				privileged: allowPrivileged
			};
		}
		const cookie = readCookie(request$2.headers.cookie, SESSION_COOKIE);
		if (cookie !== void 0) {
			if (verifySession(this.store.state.signingKey, cookie, now)?.subject === PASSWORD_SUBJECT) return {
				credential: "session",
				privileged: allowPrivileged
			};
		}
		const deviceCookie = readCookie(request$2.headers.cookie, DEVICE_COOKIE);
		if (deviceCookie !== void 0) {
			const claims = verifySession(this.store.state.signingKey, deviceCookie, now);
			const deviceId = claims?.subject.startsWith(DEVICE_SUBJECT_PREFIX) === true ? claims.subject.slice(7) : void 0;
			const device = deviceId === void 0 ? void 0 : this.#liveDevice(deviceId, now);
			if (device !== void 0) return {
				credential: "device-session",
				deviceId: device.id,
				privileged: allowPrivileged
			};
		}
		if (this.config.compat.addressGrants && isGrantableAddress(request$2.address)) {
			const grant = this.store.state.grants[request$2.address];
			if (grant !== void 0 && now < grant.expiresAt && now >= grant.createdAt) {
				const device = this.store.state.devices[grant.deviceId];
				if (device !== void 0 && device.revokedAt === void 0) return {
					credential: "address-grant",
					deviceId: grant.deviceId,
					privileged: false
				};
			}
		}
		return {
			credential: "none",
			privileged: false
		};
	}
	/**
	* Resolve a bearer token to its device.
	* @param token - the token as presented.
	* @param now - current epoch millis.
	* @returns the device, or undefined when the token is unknown, revoked, or expired.
	*/
	#deviceForToken(token, now) {
		const deviceId = this.#tokenIndex.get(hashToken(this.store.state.signingKey, token));
		if (deviceId === void 0) return void 0;
		return this.#liveDevice(deviceId, now);
	}
	/**
	* A device that is still paired: present, unrevoked, and unexpired.
	* @param deviceId - the device id.
	* @param now - current epoch millis.
	* @returns the device, or undefined when it may no longer authenticate.
	*/
	#liveDevice(deviceId, now) {
		const device = Object.hasOwn(this.store.state.devices, deviceId) ? this.store.state.devices[deviceId] : void 0;
		if (device === void 0 || device.revokedAt !== void 0) return void 0;
		if (now >= device.expiresAt || now < device.createdAt) return void 0;
		return device;
	}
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
	openDeviceSession(deviceId, next, now) {
		if (this.#liveDevice(deviceId, now) === void 0) return void 0;
		return this.handoffs.issue(deviceId, next, now);
	}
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
	enterDeviceSession(code, now) {
		const grant = this.handoffs.consume(code, now);
		if (grant === void 0) return void 0;
		const device = this.#liveDevice(grant.deviceId, now);
		if (device === void 0) return void 0;
		const expiresAt = Math.min(now + this.config.sessionTtlMs, device.expiresAt);
		return {
			cookie: signSession(this.store.state.signingKey, {
				subject: `${DEVICE_SUBJECT_PREFIX}${device.id}`,
				issuedAt: now,
				expiresAt
			}),
			expiresAt,
			deviceId: device.id,
			next: grant.next
		};
	}
	/**
	* Hear about revocations, to close what a request check cannot reach.
	*
	* Every request re-checks its credential, so a revoked device's next call is
	* refused on its own. An established WebSocket makes no further calls,
	* though; a listener holding one subscribes here and closes it.
	* @param listener - called after each revocation is durable.
	* @returns a function that unsubscribes.
	*/
	onRevoked(listener) {
		this.#revocationListeners.add(listener);
		return () => {
			this.#revocationListeners.delete(listener);
		};
	}
	/** Tell every listener about one revocation; a throwing listener cannot stop the rest. */
	#announce(revocation) {
		for (const listener of this.#revocationListeners) try {
			listener(revocation);
		} catch {}
	}
	/**
	* Set or replace the sign-in password.
	* @param password - the new plaintext.
	* @returns resolution once the hash is durable.
	*/
	async setPassword(password) {
		const record = await hashPassword(password);
		await this.store.update((draft) => {
			draft.password = record;
		});
	}
	/**
	* Verify a sign-in and mint a session cookie.
	* @param password - the plaintext as typed.
	* @param address - normalized source address, for the lockout counter.
	* @param now - current epoch millis.
	* @returns the cookie to set, or the reason the attempt was refused.
	*/
	async signIn(password, address, now) {
		const record = this.store.state.password;
		if (record === void 0) return "no-password";
		if (this.#throttle.lockedUntil(address, now) !== void 0) return "locked-out";
		if (!await verifyPassword(record, password)) {
			this.#throttle.recordFailure(address, now);
			return "bad-password";
		}
		this.#throttle.recordSuccess(address);
		const expiresAt = now + this.config.sessionTtlMs;
		return {
			cookie: signSession(this.store.state.signingKey, {
				subject: "password",
				issuedAt: now,
				expiresAt
			}),
			expiresAt
		};
	}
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
	sessionGrant(now) {
		const expiresAt = now + this.config.sessionTtlMs;
		return {
			cookie: signSession(this.store.state.signingKey, {
				subject: "password",
				issuedAt: now,
				expiresAt
			}),
			expiresAt
		};
	}
	/**
	* Enrol a device against the outstanding pairing code.
	* @param options.code - the code as presented.
	* @param options.name - the device label to record.
	* @param options.address - normalized source address.
	* @param now - current epoch millis.
	* @returns the minted token and its device, or undefined when the code did not match.
	*/
	async pair(options, now) {
		if (this.#throttle.lockedUntil(options.address, now) !== void 0) return "locked-out";
		if (!this.pairing.claim(options.code, now)) {
			this.#throttle.recordFailure(options.address, now);
			return;
		}
		this.#throttle.recordSuccess(options.address);
		const token = mintToken();
		const device = {
			id: mintDeviceId(),
			name: options.name.slice(0, 64) || "device",
			tokenHash: hashToken(this.store.state.signingKey, token),
			createdAt: now,
			expiresAt: now + this.config.deviceTokenTtlMs,
			lastAddress: options.address
		};
		await this.store.update((draft) => {
			draft.devices[device.id] = device;
			if (this.config.compat.addressGrants && isGrantableAddress(options.address)) draft.grants[options.address] = {
				address: options.address,
				deviceId: device.id,
				createdAt: now,
				expiresAt: now + this.config.compat.addressGrantTtlMs
			};
		});
		this.#reindex();
		return {
			token,
			device
		};
	}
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
	async pairComputer(options, now) {
		if (this.#throttle.lockedUntil(options.address, now) !== void 0) return "locked-out";
		if (!this.pairing.claim(options.code, now)) {
			this.#throttle.recordFailure(options.address, now);
			return;
		}
		this.#throttle.recordSuccess(options.address);
		const inboundToken = mintToken();
		const peer = {
			id: mintDeviceId(),
			linkId: mintLinkId(),
			name: options.name.slice(0, 64) || "PC",
			url: options.url,
			fingerprint: options.fingerprint,
			inboundTokenHash: hashToken(this.store.state.signingKey, inboundToken),
			outboundToken: options.callbackToken,
			createdAt: now,
			lastAddress: options.address
		};
		await this.store.update((draft) => {
			draft.peers[peer.id] = peer;
		});
		this.#reindex();
		return {
			peer,
			token: inboundToken
		};
	}
	/**
	* Record a link this relay initiated, after the peer accepted it.
	* @param input - names and tokens already exchanged with the peer.
	* @param now - current epoch millis.
	* @returns the recorded peer.
	*/
	async recordPeer(input, now) {
		const peer = {
			id: mintDeviceId(),
			linkId: input.linkId,
			name: input.name.slice(0, 64) || "PC",
			url: input.url,
			fingerprint: input.fingerprint,
			inboundTokenHash: hashToken(this.store.state.signingKey, input.inboundToken),
			outboundToken: input.outboundToken,
			createdAt: now,
			lastAddress: input.address
		};
		await this.store.update((draft) => {
			draft.peers[peer.id] = peer;
		});
		this.#reindex();
		return peer;
	}
	/**
	* Drop one link, on this side only. The peer learns on its next call, which
	* stops authenticating, and shows the link as gone.
	* @param peerId - the peer to unlink.
	* @returns true when a link was removed.
	*/
	async removePeer(peerId) {
		if (this.store.state.peers[peerId] === void 0) return false;
		await this.store.update((draft) => {
			delete draft.peers[peerId];
		});
		this.#reindex();
		return true;
	}
	/**
	* Record that a peer was reachable, from either direction.
	* @param peerId - the peer.
	* @param address - source address of its call, when it called this relay.
	* @param now - current epoch millis.
	* @returns resolution once the record is durable.
	*/
	async touchPeer(peerId, address, now) {
		const peer = this.store.state.peers[peerId];
		if (peer === void 0) return;
		if ((peer.lastSeenAt ?? 0) > now - 6e4 && (address === void 0 || peer.lastAddress === address)) return;
		await this.store.update((draft) => {
			const record = draft.peers[peerId];
			if (record === void 0) return;
			record.lastSeenAt = now;
			if (address !== void 0) record.lastAddress = address;
		});
	}
	/**
	* Refresh a device's grant after an accepted request from a new address.
	* @param deviceId - the device.
	* @param address - normalized source address.
	* @param now - current epoch millis.
	* @returns resolution once the record is durable.
	*/
	async touch(deviceId, address, now) {
		const device = this.store.state.devices[deviceId];
		if (device === void 0) return;
		if (device.lastAddress === address && (device.lastSeenAt ?? 0) > now - 6e4) return;
		await this.store.update((draft) => {
			const record = draft.devices[deviceId];
			if (record === void 0) return;
			record.lastSeenAt = now;
			record.lastAddress = address;
			if (this.config.compat.addressGrants && isGrantableAddress(address)) draft.grants[address] = {
				address,
				deviceId,
				createdAt: now,
				expiresAt: now + this.config.compat.addressGrantTtlMs
			};
		});
	}
	/**
	* Revoke one device and every grant it created.
	* @param deviceId - the device to revoke.
	* @param now - current epoch millis.
	* @returns true when a live device was revoked.
	*/
	async revoke(deviceId, now) {
		const device = Object.hasOwn(this.store.state.devices, deviceId) ? this.store.state.devices[deviceId] : void 0;
		if (device === void 0 || device.revokedAt !== void 0) return false;
		await this.store.update((draft) => {
			const record = draft.devices[deviceId];
			if (record !== void 0) record.revokedAt = now;
			for (const [address, grant] of Object.entries(draft.grants)) if (grant.deviceId === deviceId) delete draft.grants[address];
		});
		this.#reindex();
		this.handoffs.revokeDevice(deviceId);
		this.#announce({
			kind: "device",
			deviceId
		});
		return true;
	}
	/**
	* Rotate the signing key, invalidating every cookie and every device token.
	*
	* Device records are dropped rather than kept with dead hashes: a token hash
	* is keyed by the signing key, so after rotation none of them could ever
	* match again and leaving them would only misreport what is enrolled.
	* @returns resolution once the new key is durable.
	*/
	async signOutEverywhere() {
		const { randomBytes: randomBytes$1 } = await import("node:crypto");
		await this.store.update((draft) => {
			draft.signingKey = randomBytes$1(32).toString("base64url");
			draft.devices = {};
			draft.grants = {};
			draft.peers = {};
		});
		this.#reindex();
		this.pairing.clear();
		this.handoffs.clear();
		this.#announce({ kind: "everyone" });
	}
	/** Stop the throttle sweep. */
	dispose() {
		this.#throttle.dispose();
		this.pairing.clear();
		this.handoffs.clear();
		this.#revocationListeners.clear();
	}
};

//#endregion
//#region lib/types/config.js
/**
* The settings form's fields, and the reason each one carries `.volatile()`.
*
* On dsh 0.1.7 the Plugins page builds an entry's form with `volatileForm()`,
* which keeps **only** the fields whose nearest marked ancestor is volatile and
* returns `undefined` for a schema with none. `describe()` then drops any entry
* whose form came back `undefined`, so a schema with no `.volatile()` is a
* schema with no settings page at all — not an empty one, an absent one.
*
* `.volatile()` also makes the resolved value a **live handle** rather than a
* copy, which is why {@link plainConfig} reads through them on every use.
*
* The annotation is deliberately `z<ConfigSchema>` rather than left to
* inference: the inferred type is schemastery's internal `ObjectS`/`ObjectT`
* pair, which cannot be written down, and the two types it must line up with —
* `Config` for plugin code and `ConfigSchema` for the handles — are already
* declared. `@deepseek-ai/dsh-agent-default-model` reaches the same place by
* inferring throughout, which only works because it never needs the plain type.
*/
const Config = z.object({
	bind: z.string().default("0.0.0.0").description("Listen address of the primary (TLS) listener.").volatile(),
	port: z.natural().max(65535).default(3443).description("Listen port of the primary listener.").volatile(),
	stateDir: z.string().required(),
	trustedHosts: z.array(String).default([]).description("Extra authorities this relay answers to, beyond those derived from its bind.").volatile(),
	publicHostnames: z.array(String).default([]).description("Extra certificate names and pairing authorities, for a port-forwarded deployment.").volatile(),
	tls: z.union([
		"self-signed",
		"files",
		"off"
	]).default("self-signed").description("Transport posture of the primary listener.").volatile(),
	tlsCertPath: z.string().default("").description("Certificate path, required when tls is \"files\".").volatile(),
	tlsKeyPath: z.string().default("").description("Private key path, required when tls is \"files\".").volatile(),
	auth: z.union([
		"password",
		"device-token",
		"both"
	]).default("both").description("Credential classes the relay accepts.").volatile(),
	sessionTtlMs: z.natural().min(6e4).default(432e5).description("Lifetime of a browser sign-in cookie, in milliseconds.").volatile(),
	deviceTokenTtlMs: z.natural().min(6e4).default(2592e6).description("Lifetime of a paired device token, in milliseconds.").volatile(),
	pairingWindowMs: z.natural().min(1e4).default(3e5).description("How long a pairing code stays claimable, in milliseconds.").volatile(),
	pairingCodeLength: z.natural().min(6).max(12).default(8).description("Digits in a numeric pairing passcode.").volatile(),
	maxFailedAttempts: z.natural().min(1).default(5).description("Failed sign-ins from one address before it is locked out.").volatile(),
	lockoutMs: z.natural().min(1e3).default(9e5).description("Lockout duration after maxFailedAttempts, in milliseconds.").volatile(),
	rateLimitPerMinute: z.natural().min(1).default(600).description("Requests per minute per source address, across every path.").volatile(),
	privilegedMethods: z.union(["allow-authenticated", "loopback-only"]).default("allow-authenticated").description("Whether an authenticated remote client reaches the harness configuration plane.").volatile(),
	uiSyncSettings: z.boolean().default(true).description("Under loopback-only, still let signed-in devices read and write the ui-sync settings namespace.").volatile(),
	peersEnabled: z.boolean().default(true).description("Allow linking with another PC as a computer, in either direction.").volatile(),
	peerTimeoutMs: z.natural().min(500).default(2e3).description("Deadline for one call to a linked computer, in milliseconds.").volatile(),
	extraProxyPaths: z.array(String).default([]).description("Path prefixes proxied beyond the built-in set; each must start with \"/\".").volatile(),
	proxyTimeoutMs: z.natural().min(1e3).default(12e4).description("Upstream response deadline for a proxied request, in milliseconds.").volatile(),
	compat: z.object({
		addressGrants: z.boolean().default(true).description("Accept requests from an address a paired device was last seen on. Not authentication.").volatile(),
		addressGrantTtlMs: z.natural().min(6e4).default(864e5).description("Lifetime of one address grant, in milliseconds.").volatile(),
		plainPort: z.natural().max(65535).default(0).description("Extra plain-HTTP listener port for clients that cannot speak TLS. Zero disables it.").volatile()
	}),
	uiLink: z.boolean().default(true).description("Add a link to the relay pages into the harness web UI.").volatile(),
	mdns: z.boolean().default(true).description("Advertise _dsh._tcp over mDNS.").volatile(),
	mdnsName: z.string().default("").description("Service name used in the mDNS advertisement; empty derives one from the hostname.").volatile()
});
/**
* Read the live values out of a resolved {@link ConfigSchema}.
*
* Every `.volatile()` field resolves to a handle rather than a value, so the
* plugin's own code — which has no business knowing about handles — reads
* through them here, once, at the boundary. Calling this on every use is the
* point: it is what makes a settings edit visible to a running relay instead of
* frozen at the value the process started with.
*
* `stateDir` is the one plain field and is copied straight across.
*
* @param config - the resolved schema instance handed to `apply`.
* @returns a snapshot of the current configuration, in plain values.
*/
function plainConfig(config) {
	return {
		bind: config.bind.get(),
		port: config.port.get(),
		stateDir: config.stateDir,
		trustedHosts: [...config.trustedHosts.get()],
		publicHostnames: [...config.publicHostnames.get()],
		tls: config.tls.get(),
		tlsCertPath: config.tlsCertPath.get(),
		tlsKeyPath: config.tlsKeyPath.get(),
		auth: config.auth.get(),
		sessionTtlMs: config.sessionTtlMs.get(),
		deviceTokenTtlMs: config.deviceTokenTtlMs.get(),
		pairingWindowMs: config.pairingWindowMs.get(),
		pairingCodeLength: config.pairingCodeLength.get(),
		maxFailedAttempts: config.maxFailedAttempts.get(),
		lockoutMs: config.lockoutMs.get(),
		rateLimitPerMinute: config.rateLimitPerMinute.get(),
		privilegedMethods: config.privilegedMethods.get(),
		uiSyncSettings: config.uiSyncSettings.get(),
		peersEnabled: config.peersEnabled.get(),
		peerTimeoutMs: config.peerTimeoutMs.get(),
		extraProxyPaths: [...config.extraProxyPaths.get()],
		proxyTimeoutMs: config.proxyTimeoutMs.get(),
		compat: {
			addressGrants: config.compat.addressGrants.get(),
			addressGrantTtlMs: config.compat.addressGrantTtlMs.get(),
			plainPort: config.compat.plainPort.get()
		},
		uiLink: config.uiLink.get(),
		mdns: config.mdns.get(),
		mdnsName: config.mdnsName.get()
	};
}
/**
* Reject a configuration whose fields contradict each other.
*
* Self-contained constraints the schema cannot express fail here, at load,
* rather than at the first request that trips over them.
* @param config - the resolved configuration.
* @throws {Error} naming the field pair that cannot hold together.
*/
function assertCoherent(config) {
	if (config.tls === "files" && (config.tlsCertPath === "" || config.tlsKeyPath === "")) throw new Error("dsh-relay: tls \"files\" requires both tlsCertPath and tlsKeyPath");
	if (config.compat.plainPort !== 0 && config.compat.plainPort === config.port) throw new Error("dsh-relay: compat.plainPort must differ from port");
	for (const path of config.extraProxyPaths) if (!path.startsWith("/")) throw new Error(`dsh-relay: extraProxyPaths entry ${JSON.stringify(path)} must start with "/"`);
}

//#endregion
//#region lib/types/badge.js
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
/** Element id, also the guard against a double injection. */
const ELEMENT_ID$1 = "dsh-relay-link";
/** Where the link points. */
const TARGET_PATH = "/relay/devices";
/** The `<html>` attribute an embedder sets to `off` to hide the link. */
const BADGE_ATTRIBUTE = "data-dsh-relay-badge";
/** The anchor and its stylesheet, injected before the closing body tag. */
const MARKUP$1 = `<a id="${ELEMENT_ID$1}" href="${TARGET_PATH}" title="dsh-relay — pairing, devices, and password">
<svg width="14" height="14" viewBox="0 0 22 22" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="2.4" fill="currentColor"/><path d="M6.6 6.6a6.2 6.2 0 0 0 0 8.8M15.4 6.6a6.2 6.2 0 0 1 0 8.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>
<span>Relay</span></a>
<style>
#${ELEMENT_ID$1} {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2147483000;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border-radius: 14px;
  border: 1px solid var(--dsw-alias-border-l2, rgba(0, 0, 0, 0.1));
  background: var(--dsw-alias-bg-layer-2, #fff);
  color: var(--dsw-alias-label-secondary, #61666b);
  font: 12px/18px var(--dsw-font-family, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif);
  text-decoration: none;
  box-shadow: var(--dsw-shadow-lv1, 0 2px 4px 0 rgba(0, 0, 0, 0.05));
  opacity: 0.75;
  transition: opacity 0.2s var(--ds-ease-in-out, cubic-bezier(0.4, 0, 0.2, 1)),
    background 0.2s var(--ds-ease-in-out, cubic-bezier(0.4, 0, 0.2, 1));
}
#${ELEMENT_ID$1}:hover, #${ELEMENT_ID$1}:focus-visible {
  opacity: 1;
  color: var(--dsw-alias-label-primary, #0f1115);
  background: var(--dsw-alias-interactive-bg-hover, rgba(38, 49, 72, 0.06));
}
@media (prefers-reduced-motion: reduce) { #${ELEMENT_ID$1} { transition: none; } }
html[${BADGE_ATTRIBUTE}="off"] #${ELEMENT_ID$1} { display: none !important; }
</style>`;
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
function injectRelayLink(html) {
	if (html.includes(ELEMENT_ID$1)) return html;
	const close = html.lastIndexOf("</body>");
	if (close < 0) return html;
	return `${html.slice(0, close)}${MARKUP$1}
${html.slice(close)}`;
}

//#endregion
//#region lib/types/harness-session.js
/** Where `dsh-client-connection` keeps its cookie-signing secret. */
const RECORD_KEY = "client-connection/browser-session";
/** Cookie-name prefix, before the hashed authority. */
const COOKIE_PREFIX = "dsh-auth-";
/** Payload version the harness accepts. */
const COOKIE_PAYLOAD_VERSION = 1;
/** Stored-secret envelope version the harness writes. */
const STORED_SECRET_VERSION = 1;
/** Length of the signing secret, in bytes. */
const SECRET_BYTES = 32;
/**
* Length of the per-session login nonce, in bytes.
*
* Harness 0.3.0 keys live browser Peers and device-hub entries by a fingerprint
* derived from `(authority, nonce)`, and synthesizes a legacy nonce from the
* cookie signature when the field is absent. Because the relay mints a fresh
* short-lived cookie per request, omitting `nonce` would change the signature
* on every call and create a new Peer per request. Generating one stable nonce
* per loaded session gives 0.3.0 one stable Peer while remaining valid on
* 0.1.7–0.2.2 harnesses, which ignore extra v1 payload keys.
*/
const NONCE_BYTES$1 = 16;
/**
* How long a minted cookie claims to be valid.
*
* Deliberately short. The harness rejects a cookie whose lifetime exceeds its
* own configured `cookieMaxAgeDays`, and the relay has no way to read that
* setting — so anything longer than the smallest plausible configuration would
* be refused on some deployments and not others. A cookie is minted per
* request and never travels further than loopback, so it needs no life at all
* beyond the request it rides.
*/
const LIFETIME_MS = 6e4;
function encodeBase64Url(value) {
	return Buffer.from(value).toString("base64").replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}
function isRecord(value) {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}
/**
* Decode the stored secret, or undefined when the record is not one this
* version understands.
*
* A record in an unexpected shape is not repaired or replaced: the harness owns
* that file, and a relay that rewrote it could invalidate every browser session
* on the machine. Failing to mint is the safe direction — it costs remote
* access until the operator restarts, where guessing could cost the operator
* their own logged-in browser.
*/
function readSecret(record) {
	if (!isRecord(record) || record.kind !== "grant" || !isRecord(record.payload)) return void 0;
	if (record.payload.version !== STORED_SECRET_VERSION) return void 0;
	const secret = record.payload.secret;
	if (typeof secret !== "string") return void 0;
	const decoded = Buffer.from(secret.replaceAll("-", "+").replaceAll("_", "/"), "base64");
	return decoded.byteLength === SECRET_BYTES ? decoded : void 0;
}
/**
* The cookie name for one authority.
*
* Authority-scoped by design upstream, so one harness home can serve several
* web ports without their cookies colliding. The relay must therefore name the
* authority it actually forwards to — the loopback one it rewrites `Host` to —
* not the edge address the client reached it on.
*/
function cookieName(authority) {
	return COOKIE_PREFIX + encodeBase64Url(createHash("sha256").update(authority).digest());
}
/** Mints harness browser-session cookies for proxied requests. */
var HarnessSession = class HarnessSession {
	secret;
	nonce;
	constructor(secret, nonce = encodeBase64Url(randomBytes(NONCE_BYTES$1))) {
		this.secret = secret;
		this.nonce = nonce;
	}
	/**
	* Load the harness's cookie-signing secret.
	*
	* @param ctx - plugin context; `ctx.credentials` is the harness's own store.
	* @returns a minter, or undefined when the store holds no such secret yet.
	*/
	static async load(ctx) {
		const credentials = ctx.get("credentials");
		if (credentials?.readRecord === void 0) return void 0;
		const secret = readSecret(await credentials.readRecord(RECORD_KEY).catch(() => void 0));
		return secret === void 0 ? void 0 : new HarnessSession(secret);
	}
	/**
	* A minter backed by a secret of the caller's choosing. Tests only.
	* @param secret - a 32-byte signing secret.
	* @returns a minter over that secret.
	*/
	static forTesting(secret = randomBytes(SECRET_BYTES)) {
		return new HarnessSession(secret);
	}
	/**
	* The `Cookie` header value proving a browser session for [authority].
	* @param authority - the upstream `host:port` this request will carry.
	* @returns one `name=value` pair, ready to send as `Cookie`.
	*/
	cookieFor(authority) {
		const issuedAt = Date.now();
		const expiresAt = issuedAt + LIFETIME_MS;
		const body = encodeBase64Url(Buffer.from(JSON.stringify({
			version: COOKIE_PAYLOAD_VERSION,
			deviceKind: "unknown",
			nonce: this.nonce,
			authority,
			issuedAt,
			expiresAt
		}), "utf8"));
		const signature = encodeBase64Url(createHmac("sha256", this.secret).update(body).digest());
		return `${cookieName(authority)}=v1.${body}.${signature}`;
	}
};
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
var HarnessSessionResolver = class {
	ctx;
	onAvailable;
	#session;
	#pending;
	/**
	* @param ctx - plugin context; `ctx.credentials` is the harness's own store.
	* @param onAvailable - called once, when the secret is first found.
	*/
	constructor(ctx, onAvailable = () => void 0) {
		this.ctx = ctx;
		this.onAvailable = onAvailable;
	}
	/** Whether a session has been found, so forwarded requests authenticate. */
	get available() {
		return this.#session !== void 0;
	}
	/**
	* The current minter, reading the store while none has been found.
	* @returns the minter, or undefined while the harness has no such secret.
	*/
	async current() {
		if (this.#session !== void 0) return this.#session;
		this.#pending ??= HarnessSession.load(this.ctx).catch(() => void 0).finally(() => {
			this.#pending = void 0;
		});
		const found = await this.#pending;
		if (found !== void 0 && this.#session === void 0) {
			this.#session = found;
			this.onAvailable();
		}
		return this.#session;
	}
	/**
	* The `Cookie` header value for [authority].
	* @param authority - the upstream `host:port` this request will carry.
	* @returns one `name=value` pair, or undefined while unauthenticated.
	*/
	async cookieFor(authority) {
		return (await this.current())?.cookieFor(authority);
	}
};

//#endregion
//#region lib/types/harness-origin.js
/** The one path the mobile client probes to find a relay. */
const DISCOVERY_PATH = "/relay/health";
/**
* Decide one request's fate on the harness origin.
* @param request - the inbound request.
* @param loopbackPeer - whether the socket peer is this machine. The harness
* binds loopback, so a non-loopback peer means something unexpected is in
* front of it and the route stays closed.
* @returns serve the relay route, answer the discovery probe with a redirect,
* or refuse.
*/
function harnessOriginAction(request$2, loopbackPeer) {
	if (!loopbackPeer || !harnessOriginTrusted(request$2)) return "refuse";
	const method = request$2.method ?? "GET";
	if (!(method === "GET" || method === "HEAD")) return "serve";
	if ((request$2.headers.accept ?? "").includes("text/html")) return "serve";
	return (request$2.url ?? "/").split("?", 1)[0] === DISCOVERY_PATH ? "redirect" : "serve";
}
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
function harnessOriginTrusted(request$2) {
	if (!isLoopbackAuthority(typeof request$2.headers.host === "string" ? request$2.headers.host : "")) return false;
	const origin = request$2.headers.origin;
	if (typeof origin === "string" && !allowedOrigin(origin)) return false;
	const site = request$2.headers["sec-fetch-site"];
	if (typeof site === "string" && site === "cross-site") return false;
	return true;
}
/**
* Whether a `Host` authority names loopback.
* @param authority - the header value, with or without a port.
* @returns true for loopback names and literals.
*/
function isLoopbackAuthority(authority) {
	return isLoopbackHostname(authority.replace(/:\d+$/, "").replace(/^\[/, "").replace(/\]$/, ""));
}
/**
* Whether an `Origin` header may drive these routes.
*
* The desktop app's window is a `dsh-app:` page whose navigations are proxied
* to the harness; a loopback `http:` page is a browser on this machine. A
* public page that POSTs here cross-site carries its own origin and is refused.
* @param origin - the header value.
* @returns true when the origin is this machine or the desktop shell.
*/
function allowedOrigin(origin) {
	if (origin === "null") return false;
	try {
		const parsed = new URL(origin);
		if (parsed.protocol === "dsh-app:") return true;
		if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
		return isLoopbackHostname(parsed.hostname);
	} catch {
		return false;
	}
}

//#endregion
//#region lib/types/mdns.js
/** The DNS-SD service type the relay publishes under. */
const SERVICE_TYPE = "dsh";
/**
* Publish the relay on the local network.
* @param advertisement - what to announce.
* @param onError - reports a failure to advertise; advertising is best-effort
* and must never take the relay down with it.
* @returns a disposer that withdraws the record.
*/
async function advertise(advertisement, onError) {
	let bonjour;
	try {
		bonjour = new (await (import("bonjour-service"))).Bonjour();
	} catch (error) {
		onError(`mDNS unavailable: ${String(error)}`);
		return async () => void 0;
	}
	try {
		bonjour.publish({
			name: advertisement.name === "" ? `DSH Relay on ${hostname()} (${String(advertisement.port)})` : advertisement.name,
			type: SERVICE_TYPE,
			port: advertisement.port,
			txt: {
				v: "1",
				relay: "dsh-relay",
				tls: advertisement.tls,
				...advertisement.plainPort !== void 0 && { plain: String(advertisement.plainPort) },
				...advertisement.fingerprint !== void 0 && { pin: advertisement.fingerprint }
			}
		}).on("error", (error) => {
			onError(`mDNS advertisement failed, continuing without it: ${String(error)}`);
		});
	} catch (error) {
		onError(`mDNS publish failed: ${String(error)}`);
		bonjour.destroy();
		return async () => void 0;
	}
	return async () => {
		await new Promise((resolve$1) => {
			bonjour.unpublishAll(() => {
				resolve$1();
			});
		});
		bonjour.destroy();
	};
}

//#endregion
//#region lib/types/origins.js
/** Interface names that are virtual or transport-only: usable, but rarely the phone's network. */
const VIRTUAL = /(vEthernet|Hyper-V|WSL|Virtual|VMware|VirtualBox|Docker|Bluetooth|Loopback|Tailscale|ZeroTier|Radmin|TAP|TUN|VPN)/i;
/** Interface names that are usually the real network the phone is on. */
const PHYSICAL = /(Wi-?Fi|WLAN|Wireless|Ethernet|LAN)/i;
/**
* Adapter names a person recognises. Ordered: the first match wins, because
* "vEthernet (WSL)" is a WSL switch before it is a Hyper-V one.
*/
const FRIENDLY_NAMES = [
	[/WSL/i, "WSL"],
	[/Docker/i, "Docker"],
	[/Hyper-?V|vEthernet/i, "Hyper-V"],
	[/VirtualBox/i, "VirtualBox"],
	[/VMware/i, "VMware"],
	[/ZeroTier/i, "ZeroTier"],
	[/Radmin/i, "Radmin"],
	[/Bluetooth/i, "Bluetooth"],
	[/Wi-?Fi|WLAN|Wireless/i, "Wi-Fi"],
	[/Ethernet/i, "Ethernet"],
	[/TAP|TUN|VPN/i, "VPN"]
];
/** First two octets of Tailscale's IPv4 CGNAT range, 100.64.0.0/10. */
const TAILSCALE_V4_FIRST = 100;
const TAILSCALE_V4_SECOND_MIN = 64;
const TAILSCALE_V4_SECOND_MAX = 127;
/** Tailscale's IPv6 ULA prefix, fd7a:115c:a1e0::/48. Assigned by Tailscale alone. */
const TAILSCALE_V6 = /^fd7a:115c:a1e0:/i;
/**
* The origins a phone could plausibly reach this relay at, best guess first.
* @param interfaces - the interface map; injectable so the ordering is testable.
* @param scheme - the primary listener's scheme.
* @param port - the primary listener's port.
* @returns deduplicated candidates, most likely first, each labelled.
*/
function pairingOrigins(interfaces, scheme, port) {
	const scored = [];
	for (const [name$1, entries] of Object.entries(interfaces)) {
		const list = entries ?? [];
		const adapterVerified = list.some((entry) => TAILSCALE_V6.test(entry.address));
		for (const entry of list) {
			if (entry.internal === true) continue;
			if (!routable(entry.address)) continue;
			const rank = entry.address.startsWith("169.254.") ? 3 : VIRTUAL.test(name$1) ? 2 : PHYSICAL.test(name$1) ? 0 : 1;
			const family = entry.family === "IPv4" || entry.family === "4" ? "IPv4" : "IPv6";
			const tailscale = isTailscaleAddress(name$1, entry.address, adapterVerified);
			scored.push({
				candidate: {
					origin: `${scheme}://${formatHost(entry.address)}:${String(port)}`,
					address: entry.address,
					interfaceName: name$1,
					family,
					tailscale,
					label: labelFor(name$1, entry.address, tailscale)
				},
				score: rank * 10 + (family === "IPv4" ? 0 : 1)
			});
		}
	}
	scored.sort((left, right) => left.score - right.score);
	return dedupe(scored.map((entry) => entry.candidate));
}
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
function isTailscaleAddress(name$1, address, adapterVerified = false) {
	if (TAILSCALE_V6.test(address)) return true;
	if (!isTailscaleV4(address)) return false;
	return adapterVerified || /tailscale/i.test(name$1);
}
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
function pairingOriginOptions(origin, candidates) {
	if (isLoopbackOrigin(origin)) return candidates.length > 0 ? dedupe(candidates) : [syntheticAddress(origin)];
	return dedupe([candidates.find((candidate) => candidate.origin === origin) ?? syntheticAddress(origin), ...candidates]);
}
/**
* Whether an origin names loopback.
* @param origin - a `scheme://host[:port]` string.
* @returns true for 127.0.0.0/8, ::1, and `localhost`.
*/
function isLoopbackOrigin(origin) {
	try {
		return isLoopbackHostname(new URL(origin).hostname.replace(/^\[|\]$/g, ""));
	} catch {
		return false;
	}
}
/**
* Whether an address is worth putting in a QR at all.
* @param address - one interface address.
* @returns false for loopback and IPv6 link-local, which need a scope id.
*/
function routable(address) {
	if (address === "") return false;
	if (address.startsWith("127.") || address === "::1") return false;
	if (/^fe80:/i.test(address)) return false;
	return true;
}
/**
* Format an address as a URL authority.
* @param address - an IPv4 or IPv6 literal.
* @returns the literal, bracketed when it is IPv6.
*/
function formatHost(address) {
	return address.includes(":") ? `[${address}]` : address;
}
/**
* The label the picker shows: the adapter a person recognises and the numeric
* address, with the scheme and port dropped because every option shares them.
* @param name - the adapter name.
* @param address - the numeric address.
* @param tailscale - whether the address is verified Tailscale.
* @returns e.g. `Tailscale — 100.121.55.94`.
*/
function labelFor(name$1, address, tailscale) {
	if (tailscale) return `Tailscale — ${address}`;
	if (address.startsWith("169.254.")) return /tailscale/i.test(name$1) ? `Link-local (Tailscale) — ${address}` : `Link-local — ${address}`;
	if (/tailscale/i.test(name$1)) return `Tailscale (unverified) — ${address}`;
	return `${friendlyName(name$1)} — ${address}`;
}
/**
* A short name for an adapter, falling back to the OS name with any trailing
* parenthetical (Windows appends the driver/bus description there) removed.
* @param name - the adapter name from `node:os`.
* @returns a name suitable for a picker label.
*/
function friendlyName(name$1) {
	for (const [pattern, label] of FRIENDLY_NAMES) if (pattern.test(name$1)) return label;
	const trimmed = name$1.replace(/\s*\(.*\)\s*$/, "").trim();
	return trimmed === "" ? "Network" : trimmed;
}
/**
* A candidate for the origin the operator is already on but which is not in
* the interface list — behind NAT, or an address that changed since startup.
* @param origin - a `scheme://host[:port]` string.
* @returns the labelled candidate.
*/
function syntheticAddress(origin) {
	try {
		const address = new URL(origin).hostname.replace(/^\[|\]$/g, "");
		return {
			origin,
			address,
			interfaceName: "",
			family: address.includes(":") ? "IPv6" : "IPv4",
			tailscale: false,
			label: `This address — ${address}`
		};
	} catch {
		return {
			origin,
			address: origin,
			interfaceName: "",
			family: "IPv4",
			tailscale: false,
			label: origin
		};
	}
}
/**
* Remove duplicate origins, keeping the first (best-ranked) occurrence.
* @param entries - candidates in preference order.
* @returns candidates with one entry per origin.
*/
function dedupe(entries) {
	const seen = /* @__PURE__ */ new Set();
	const unique = [];
	for (const entry of entries) {
		if (seen.has(entry.origin)) continue;
		seen.add(entry.origin);
		unique.push(entry);
	}
	return unique;
}
/**
* Whether a numeric address is inside Tailscale's IPv4 CGNAT range,
* 100.64.0.0/10.
* @param address - an address as `node:os` reports it.
* @returns true for 100.64.0.0 through 100.127.255.255.
*/
function isTailscaleV4(address) {
	const parts = address.split(".");
	if (parts.length !== 4) return false;
	if (parts[0] !== String(TAILSCALE_V4_FIRST)) return false;
	const second = Number(parts[1]);
	if (!Number.isInteger(second)) return false;
	return second >= TAILSCALE_V4_SECOND_MIN && second <= TAILSCALE_V4_SECOND_MAX;
}
/** The operating system's interface map; a named export so tests need no stub of `node:os`. */
const systemInterfaces = networkInterfaces;

//#endregion
//#region lib/types/paths.js
/** Directory name of the default harness home under the OS home directory. */
const DEFAULT_HOME_DIR = ".dsh";
/** Environment variable naming an explicit harness home. */
const HOME_ENV = "DSH_HOME";
/** Subdirectory of the harness home this plugin owns outright. */
const RELAY_DIR = "relay";
/**
* Expand the tilde prefixes the harness accepts in a configured path.
* @param path - configured path that may begin with `~`, `~/`, or `~\`.
* @returns the expanded path, or the original value when no prefix is present.
*/
function expandHomePath(path) {
	if (path === "~") return homedir();
	if (path.startsWith("~/") || path.startsWith("~\\")) return join(homedir(), path.slice(2));
	return path;
}
/**
* Resolve the directory holding this plugin's state, certificate, and key.
* @param ctx - plugin context, read for the optional `dshHomePath` service.
* @param configured - explicit override from plugin config; empty means unset.
* @returns the absolute directory path, not yet created on disk.
*/
function relayStateDir(ctx, configured) {
	if (configured !== void 0 && configured.trim().length > 0) return resolve(expandHomePath(configured));
	const provided = ctx.get("dshHomePath");
	if (typeof provided === "function") return provided(RELAY_DIR);
	const fromEnv = process.env[HOME_ENV];
	return join(resolve(expandHomePath(fromEnv !== void 0 && fromEnv.trim().length > 0 ? fromEnv : join(homedir(), DEFAULT_HOME_DIR))), RELAY_DIR);
}

//#endregion
//#region lib/types/settings-section.js
/**
* Following edits to the relay's configuration.
*
* **How settings work from dsh 0.1.7, which is not how they worked before.**
*
* Through 0.1.5 a plugin registered a namespace imperatively —
* `ctx.settings.register(ns, schema, { base })` — and got back a scope to read
* and watch. That API is gone. From 0.1.7 the settings plane reads the schema
* off the **loader entry** itself (`entry.fiber.runtime.Config`), serves the
* entry's own `id` as the namespace, and edits only the fields the schema
* marks `.volatile()`. A write lands in the profile patch document.
*
* So there is nothing to register here. The namespace is `relay`, the row id
* this bundle's patch declares, and it exists as soon as the row does — see
* the default export in `src/index.ts` for the half of that contract which is
* easy to miss and leaves no error behind.
*
* What is left is to **follow the changes**. When an edit touches only
* volatile fields the loader does not remount the plugin: it writes the new
* values into the live handles the plugin was given and emits
* `loader/volatile-update` to that plugin alone. The relay's listeners are
* built from those values, so the event has to reach the supervisor — and
* rebinding listeners is exactly the kind of side effect that must not happen
* while the plugin is unloading. An edit that also changes an ordinary field
* remounts the plugin instead, which needs nothing from here.
* @module dsh-relay/settings-section
*/
/**
* Value mirror of the `FiberState` members {@link isUnloading} compares
* against. A const enum has no runtime object to import, and the comparison
* happens at runtime.
*/
const FIBER_DISPOSED = 4;
const FIBER_UNLOADING = 5;
/**
* The loader event announcing new values under this plugin's volatile
* handles. Dispatched with a filter that reaches only listeners of the fiber
* whose configuration changed, so no namespace check is needed here.
*/
const VOLATILE_UPDATE = "loader/volatile-update";
/**
* Whether the consumer's own fiber is tearing down.
*
* A change notification during teardown would have the supervisor rebuilding
* listeners over resources the teardown is releasing.
* @param ctx - the consumer's plugin context.
* @returns true while this plugin is unloading or disposed.
*/
function isUnloading(ctx) {
	const state = ctx.fiber.state;
	return state === FIBER_UNLOADING || state === FIBER_DISPOSED;
}
/**
* Call [onChange] whenever an edit changes the relay's volatile configuration.
*
* The subscription belongs to the plugin's fiber and is released with it. A
* deployment without the 0.1.7 settings plane never fires the event, and the
* relay simply runs under the configuration it was composed with.
* @param ctx - the relay's plugin context.
* @param onChange - called after the new values are readable through the handles.
*/
function followSettings(ctx, onChange) {
	ctx.on(VOLATILE_UPDATE, () => {
		if (isUnloading(ctx)) return;
		onChange();
	});
}

//#endregion
//#region lib/types/secure-context.js
/**
* A UUID for a page the browser refuses to call secure.
*
* `crypto.randomUUID` is `[SecureContext]`: browsers expose it over HTTPS and
* on loopback, and nowhere else.
*
* **Harness 0.1.2 fixed this upstream.** `randomUuid()` in
* `packages/client/connection/src/client/random-uuid.ts` now builds a v4 UUID
* from `crypto.getRandomValues()`, which browsers do expose on an insecure
* origin, so a 0.1.2 page served from a plain-HTTP LAN address works without
* this shim.
*
* It is kept for the harness releases before that. Through 0.1.1 the browser
* client minted ids with `randomUUID` in three places — `mintRpcId`, which
* every unary RPC went through, `createMessage`, and the conversation plugin's
* draft attachments. Served over plain HTTP the function was simply absent,
* and the first thing to reach for it was the readiness handshake:
* `host.describe` threw, the catch aborted the generation, and both
* `/api/events.*` sockets — which held that generation's abort signal — closed
* while still CONNECTING. The supervisor retried forever, so sessions,
* workspaces and the model picker never arrived. Unary calls kept working,
* which is why sign-in looked fine and only the live page was dead.
*
* The relay reaches that page anyway. `tls: 'off'` in front of a proxy that
* terminates elsewhere is a documented configuration here, and the plain
* compatibility listener serves the same application, so this is not an
* unsupported topology the relay can decline to have.
*
* The shim is a head script rather than a rewrite of the proxied bundle:
* `ctx.webServer.tapIndex` already carries the **Relay** link, an inline
* classic script runs before the deferred module the index loads, and one
* definition on `crypto` covers all three call sites at once. Nothing in the
* response path is buffered — `proxy/http.ts` streams bodies and must keep
* streaming them.
*
* It defines nothing where the real function exists, so a TLS deployment and
* the harness's own loopback port parse it and return. Against 0.1.2 it still
* defines `randomUUID` on a plain-HTTP page, where nothing calls it any more:
* harmless, and the price of one build serving both releases.
* @module dsh-relay/secure-context
*/
/** Element id, also the guard against a double injection. */
const ELEMENT_ID = "dsh-relay-secure-context";
/** The script element spliced into the document. */
const MARKUP = `<script id="${ELEMENT_ID}">(function(){try{
var c=globalThis.crypto;
if(!c||typeof c.randomUUID==='function'||typeof c.getRandomValues!=='function')return;
var mint=function(){
var b=c.getRandomValues(new Uint8Array(16));
b[6]=(b[6]&0x0f)|0x40;b[8]=(b[8]&0x3f)|0x80;
var h='';for(var i=0;i<16;i++)h+=(b[i]+0x100).toString(16).slice(1);
return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20)};
try{Object.defineProperty(c,'randomUUID',{value:mint,configurable:true,writable:true})}
catch(e){c.randomUUID=mint}
}catch(e){}})()<\/script>`;
/**
* Add the shim to one index document.
*
* Applied to every index response, single-page-application route fallbacks
* included, so it is idempotent and never throws.
*
* Placement is the whole point: the index loads its application as
* `<script type="module">`, which is deferred to after parsing, so an inline
* classic script anywhere in the document runs first. It goes after the
* opening head tag regardless, which is where the harness renders its own
* structured head rows.
*
* A document with neither a head nor a body element is returned unchanged
* rather than having the script prepended. Prepending would put an element
* ahead of `<!doctype html>`, and a doctype that is not the first token is
* ignored — the page would render in quirks mode, which is a worse failure
* than the one this fixes.
* @param html - the index document as the frontend server rendered it.
* @returns the document with the shim, or unchanged when it is already
* present or there is no element to inject after.
*/
function injectSecureContextShim(html) {
	if (html.includes(ELEMENT_ID)) return html;
	const open = /<head(?:\s[^>]*)?>/i.exec(html) ?? /<body(?:\s[^>]*)?>/i.exec(html);
	if (open === null) return html;
	const at = open.index + open[0].length;
	return `${html.slice(0, at)}${MARKUP}${html.slice(at)}`;
}

//#endregion
//#region lib/types/privileged.js
/**
* The harness methods the relay keeps to the machine running the harness.
*
* Through harness 0.1.1 this was a mirror. The harness pinned its own
* `PRIVILEGED_METHODS` list, re-checking each entry against an empty trusted
* list so only a genuine loopback caller reached them, and the relay's `Host`
* rewrite would have silently lifted that pin — so the relay re-imposed the
* same list before proxying.
*
* **Harness 0.1.2 deleted that list.** There is no method tier left upstream:
* the whole `/api` surface is authenticated uniformly, and possession of a
* browser session authorizes all of it — the same authority the web app has
* after creating a session. So this is no longer a mirror of anything. It is
* the relay's own policy, and the only thing standing between a paired phone
* and the operator's credential store.
*
* That difference matters for how the list is maintained. A mirror could be
* checked for drift against the harness; this cannot, because there is nothing
* to check it against. It is a judgement about which operations a *remote*
* device should reach, and it is deliberately conservative: an endpoint this
* list does not name is reachable by any paired device.
* @module dsh-relay/privileged
*/
/**
* Remote endpoints the relay serves only to loopback callers under
* `privilegedMethods: 'loopback-only'`.
*
* They are privileged for two different reasons. The settings and credential
* domains mutate the operator's configuration and secret store, and READING
* them is equally sensitive: `settings/describe` returns every exposed
* namespace and `credentials/describe` reports whether an arbitrary
* environment variable is configured and where from. `directoryPicker/*` and
* `session/openWorkspacePath` act on the host desktop. `llm/discoverModels`
* carries a draft credential and makes the host issue a request to a URL the
* caller chose, which probes whatever the host can reach and the client
* cannot. Agent-preset authoring names the plugins a session runs.
*
* Endpoint names are `namespace/method`, matching the 0.1.2 wire. The 0.1.1
* `domain.method` spelling is retained alongside each so one relay build keeps
* gating correctly against either harness — a name that no longer exists
* simply never matches.
*/
const PRIVILEGED_METHODS = new Set([
	"agentPresets/read",
	"agentPresets/copy",
	"agentPresets/deletePreset",
	"agentPreset.read",
	"agentPreset.copy",
	"agentPreset.openDocument",
	"agentPreset.remove",
	"directoryPicker/pick",
	"directoryPicker/list",
	"directoryPicker/createDirectory",
	"session/openWorkspacePath",
	"host.pickDirectory",
	"host.openPath",
	"host.listDirectory",
	"host.createDirectory",
	"settings/describe",
	"settings/update",
	"settings/replace",
	"settings/mutate",
	"settings/openSettingsDocument",
	"settings/openAgentPresetDirectory",
	"settings.describe",
	"settings.openDocument",
	"settings.update",
	"settings.replace",
	"settings.mutate",
	"credentials/describe",
	"credentials/set",
	"credentials/unset",
	"credentials.describe",
	"credentials.set",
	"credentials.unset",
	"llm/discoverModels",
	"llm.discoverModels"
]);
/**
* The `/api` endpoint a pathname addresses.
*
* Everything after `/api/`, not just the first segment: 0.1.2 endpoints carry
* two (`settings/update`), and taking only the first would have matched the
* whole `settings` namespace — including calls this list does not name.
* @param pathname - the request pathname, already decoded.
* @returns the endpoint name, or undefined when the path is not an `/api` call.
*/
function apiMethodOf(pathname) {
	return pathname.startsWith("/api/") ? pathname.slice(5) : void 0;
}
/**
* Whether a request must be refused because it addresses a pinned endpoint.
* @param pathname - the request pathname.
* @param allowed - whether this credential class may reach the pinned set.
* @returns true when the request must be refused before proxying.
*/
function isPinnedMethod(pathname, allowed) {
	if (allowed) return false;
	const method = apiMethodOf(pathname);
	return method !== void 0 && PRIVILEGED_METHODS.has(method);
}
/**
* The one settings namespace a remote client reaches when the configuration
* plane is otherwise pinned to loopback.
*
* It belongs to the `dsh-ui-sync` companion and holds one thing: where each
* web plugin item shows (both, phone, desktop, or off). The phone app reads and
* writes it so its add-ons screen and its WebView agree with the desktop. It
* holds no secret and changes nothing about what the agent may do, which is the
* whole argument for exempting it — and why the exemption is this one name in
* code rather than a list an operator could widen to `relay` or a credential
* namespace by mistake.
*/
const REMOTE_SETTINGS_NAMESPACE = "ui-sync";
/**
* Whether a pinned endpoint has a namespace-scoped form a remote client may use.
*
* Only these two. `settings/update` and `settings/replace` write the same
* namespace another way and the companion does not use them; every other
* pinned endpoint (credentials, model discovery, host pickers, agent presets,
* the settings document) stays loopback-only with no exception.
* @param pathname - the request pathname.
* @returns the scoped method, or undefined when the endpoint has no scoped form.
*/
function scopedSettingsMethod(pathname) {
	const method = apiMethodOf(pathname);
	return method === "settings/describe" || method === "settings/mutate" ? method : void 0;
}

//#endregion
//#region lib/types/proxy/rewrite.js
/**
* Header translation between the relay's edge and the loopback harness.
*
* Two jobs. The first is ordinary proxy hygiene: hop-by-hop headers belong to
* one connection and must not be forwarded onto another.
*
* The second is the deliberate one. The harness answers `/api` only to a
* loopback authority, and pins its configuration plane to the same test, so
* the relay presents itself as loopback. That rewrite is only safe because the
* relay has already applied its own fence to the original headers — see
* `fence.ts`. Rewriting before that check would hand every rebound page a
* loopback identity.
* @module dsh-relay/proxy/rewrite
*/
/**
* Headers scoped to a single hop, per RFC 9110. Forwarding any of them
* confuses the upstream connection's own framing and keep-alive state.
*/
const HOP_BY_HOP = new Set([
	"connection",
	"keep-alive",
	"proxy-authenticate",
	"proxy-authorization",
	"te",
	"trailer",
	"transfer-encoding",
	"upgrade"
]);
/**
* Headers carrying the relay's own credentials. They authenticate the client
* to the relay and mean nothing upstream, so they stop here rather than
* travelling on to a process that does not expect them.
*
* `cookie` is stripped and then *replaced*: from harness 0.1.2 the upstream
* wants a browser session of its own, and the one the client sent is the
* relay's, signed with a different secret for a different authority. Passing it
* through would be as useless as passing nothing, and would leak the relay's
* session into a process that has no business seeing it.
*/
const RELAY_ONLY = new Set(["authorization", "cookie"]);
/**
* Build the header map for one upstream request.
* @param headers - the inbound headers, already past the fence.
* @param loopbackAuthority - `127.0.0.1:<port>` of the harness web server.
* @param options.keepUpgrade - retain `connection` and `upgrade` for a WebSocket handshake.
* @param options.cookie - the harness browser session to present, when this
*   harness requires one. Absent leaves the request unauthenticated, which a
*   pre-0.1.2 harness accepts and a 0.1.2 one answers 401.
* @returns the headers to send upstream.
*/
function upstreamHeaders(headers, loopbackAuthority$1, options = {}) {
	const dropped = new Set(HOP_BY_HOP);
	if (options.keepUpgrade === true) {
		dropped.delete("connection");
		dropped.delete("upgrade");
	}
	const connection = headers.connection;
	if (typeof connection === "string" && options.keepUpgrade !== true) for (const name$1 of connection.split(",")) dropped.add(name$1.trim().toLowerCase());
	const out = {};
	for (const [name$1, value] of Object.entries(headers)) {
		if (value === void 0) continue;
		const lower = name$1.toLowerCase();
		if (dropped.has(lower) || RELAY_ONLY.has(lower)) continue;
		if (lower === "host" || lower === "origin" || lower === "referer") continue;
		out[lower] = value;
	}
	out.host = loopbackAuthority$1;
	if (options.cookie !== void 0) out.cookie = options.cookie;
	if (headers.origin !== void 0) out.origin = `http://${loopbackAuthority$1}`;
	if (headers.referer !== void 0) out.referer = `http://${loopbackAuthority$1}/`;
	return out;
}
/**
* Build the header map for one downstream response.
* @param headers - the upstream response headers.
* @returns the headers to send to the client, hop-by-hop entries removed.
*/
function downstreamHeaders(headers) {
	const out = {};
	for (const [name$1, value] of Object.entries(headers)) {
		if (value === void 0) continue;
		if (HOP_BY_HOP.has(name$1.toLowerCase())) continue;
		out[name$1] = value;
	}
	return out;
}
/**
* Normalize a socket peer address for use as a grant key and log field.
*
* Node reports an IPv4 peer on a dual-stack listener as `::ffff:a.b.c.d`;
* treating that as a different address from `a.b.c.d` would make a grant
* issued over one listener invisible to the other.
* @param address - the raw `socket.remoteAddress`, possibly undefined.
* @returns the normalized address, or an empty string when unknown.
*/
function normalizeAddress(address) {
	if (address === void 0) return "";
	return (/^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)?.[1] ?? address).toLowerCase();
}

//#endregion
//#region lib/types/proxy/http.js
/** The authority the harness sees, and compares its own fence against. */
function loopbackAuthority(target) {
	return `${target.host}:${String(target.port)}`;
}
/**
* Forward one request and stream its response back.
* @param req - the inbound request; its body is piped upstream.
* @param res - the response to write; owned entirely by this call.
* @param target - the loopback harness.
* @returns resolution once the response is finished or an error was reported.
*/
async function forward(req, res, target) {
	const authority = loopbackAuthority(target);
	const cookie = await target.session?.cookieFor(authority);
	if (req.destroyed) return;
	await new Promise((resolve$1) => {
		const upstream = request({
			host: target.host,
			port: target.port,
			method: req.method ?? "GET",
			path: req.url ?? "/",
			headers: upstreamHeaders(req.headers, authority, { cookie }),
			agent: false
		});
		upstream.setTimeout(target.timeoutMs, () => {
			upstream.destroy(/* @__PURE__ */ new Error("dsh-relay: upstream timed out"));
		});
		const fail = (status, message) => {
			if (!res.headersSent) {
				res.writeHead(status, { "content-type": "text/plain; charset=utf-8" });
				res.end(message);
			} else res.destroy();
			resolve$1();
		};
		upstream.on("error", () => {
			fail(502, "upstream unavailable");
		});
		upstream.on("response", (upstreamRes) => {
			res.writeHead(upstreamRes.statusCode ?? 502, downstreamHeaders(upstreamRes.headers));
			upstreamRes.pipe(res);
			upstreamRes.on("error", () => {
				res.destroy();
			});
			res.on("close", () => {
				upstreamRes.destroy();
			});
			upstreamRes.on("end", () => {
				resolve$1();
			});
		});
		req.on("error", () => {
			upstream.destroy();
		});
		req.pipe(upstream);
	});
}

//#endregion
//#region lib/types/wire.js
/**
* Small HTTP helpers shared by the relay's own routes.
*
* Bodies here are forms and short JSON documents, never proxied traffic, so
* they are read into memory against a hard cap. Anything larger is a mistake
* or an attack, not a request this relay serves.
* @module dsh-relay/wire
*/
/** Ceiling on a request body the relay parses itself. */
const MAX_BODY_BYTES = 64 * 1024;
/** Cache directives for every relay-owned response: none of it may be stored. */
const NO_STORE = "no-store, no-cache, must-revalidate, private";
/**
* Read a bounded request body.
* @param req - the inbound request.
* @returns the body text, or undefined when it exceeded the cap.
*/
async function readBody(req) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		const buffer = chunk;
		total += buffer.length;
		if (total > MAX_BODY_BYTES) {
			req.destroy();
			return;
		}
		chunks.push(buffer);
	}
	return Buffer.concat(chunks).toString("utf8");
}
/**
* Parse a body as either a form post or a JSON document.
* @param req - the inbound request, read for its content type.
* @param body - the body text.
* @returns a flat field map; a malformed JSON body yields an empty map.
*/
function parseFields(req, body) {
	if ((req.headers["content-type"] ?? "").includes("application/json")) try {
		const parsed = JSON.parse(body);
		const fields$1 = {};
		for (const [key, value] of Object.entries(parsed)) if (typeof value === "string") fields$1[key] = value;
		return fields$1;
	} catch {
		return {};
	}
	const fields = {};
	for (const [key, value] of new URLSearchParams(body)) fields[key] = value;
	return fields;
}
/** Whether the client asked for a JSON answer rather than a page. */
function wantsJson(req) {
	if ((req.headers["content-type"] ?? "").includes("application/json")) return true;
	const accept = req.headers.accept ?? "";
	return accept.includes("application/json") && !accept.includes("text/html");
}
/**
* Send an HTML page.
* @param res - the response to write.
* @param status - HTTP status.
* @param html - the document.
* @param extraHeaders - additional headers, such as a Set-Cookie.
*/
function sendHtml(res, status, html, extraHeaders = {}) {
	res.writeHead(status, {
		"content-type": "text/html; charset=utf-8",
		"cache-control": NO_STORE,
		"referrer-policy": "same-origin",
		"x-content-type-options": "nosniff",
		"x-frame-options": "DENY",
		...extraHeaders
	});
	res.end(html);
}
/**
* Send a JSON document.
* @param res - the response to write.
* @param status - HTTP status.
* @param value - the payload.
* @param extraHeaders - additional headers.
*/
function sendJson(res, status, value, extraHeaders = {}) {
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": NO_STORE,
		"x-content-type-options": "nosniff",
		...extraHeaders
	});
	res.end(JSON.stringify(value));
}
/**
* Send a redirect.
* @param res - the response to write.
* @param location - the target path; always relative to this origin.
* @param extraHeaders - additional headers, such as a Set-Cookie.
*/
function sendRedirect(res, location, extraHeaders = {}) {
	res.writeHead(303, {
		location,
		"cache-control": NO_STORE,
		...extraHeaders
	});
	res.end();
}
/**
* Build the `Set-Cookie` value for the relay's session cookie.
* @param options.name - cookie name.
* @param options.value - cookie value; an empty value clears the cookie.
* @param options.maxAgeSeconds - lifetime; zero clears the cookie.
* @param options.secure - mark the cookie `Secure`, for a TLS listener.
* @returns the header value.
*/
function sessionCookie(options) {
	const parts = [
		`${options.name}=${encodeURIComponent(options.value)}`,
		"Path=/",
		"HttpOnly",
		"SameSite=Strict",
		`Max-Age=${String(options.maxAgeSeconds)}`
	];
	if (options.secure) parts.push("Secure");
	return parts.join("; ");
}
/**
* Confine a caller-supplied return path to this origin.
*
* A `next` parameter that could name another origin would turn the sign-in
* page into an open redirect, which is exactly the primitive a phishing page
* wants from a host the operator already trusts.
* @param value - the requested path.
* @returns a same-origin absolute path, defaulting to the root.
*/
function safeNextPath(value) {
	if (value === null || !value.startsWith("/")) return "/";
	if (value.startsWith("//") || value.startsWith("/\\")) return "/";
	return value;
}

//#endregion
//#region lib/types/proxy/scoped-settings.js
/** Ceiling on a scoped request body: one namespace's edits, far below this in practice. */
const MAX_REQUEST_BYTES = 256 * 1024;
/** Ceiling on the upstream answer the relay buffers to filter: every namespace with its schema. */
const MAX_RESPONSE_BYTES$1 = 8 * 1024 * 1024;
/** The arguments `settings/mutate` declares; anything else is refused before the harness sees it. */
const MUTATE_ARGS = new Set([
	"ns",
	"ops",
	"expectedRevision"
]);
/** A plain JSON object, not an array or null. */
function isPlainObject(value) {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}
/** The media type of a `Content-Type` value, lowercased, without parameters. */
function mediaType(value) {
	return value?.split(";", 1)[0]?.trim().toLowerCase();
}
/** A `Content-Encoding` the relay can read as-is: absent, or `identity`. */
function plainEncoding(value) {
	if (value === void 0) return true;
	return typeof value === "string" && value.trim().toLowerCase() === "identity";
}
/** Answer a refusal the client contract reads as "this credential cannot reach that". */
function refuseScoped(res, message) {
	sendJson(res, 403, {
		error: "forbidden",
		message
	});
}
/**
* Read a bounded request body.
* @param req - the inbound request.
* @returns the body, or undefined when it exceeded the cap.
*/
async function readBounded(req) {
	const chunks = [];
	let total = 0;
	for await (const chunk of req) {
		const buffer = chunk;
		total += buffer.length;
		if (total > MAX_REQUEST_BYTES) return void 0;
		chunks.push(buffer);
	}
	return Buffer.concat(chunks);
}
/** A refusal, with the sentence the client is shown. */
function refused(message) {
	return {
		ok: false,
		message
	};
}
/**
* Check one client request against the allowance and rebuild it from the
* checked fields only.
* @param method - the endpoint the path addressed.
* @param parsed - the request body, parsed.
* @returns the envelope to forward, or why it was refused.
*/
function rebuildScopedRequest(method, parsed) {
	if (!isPlainObject(parsed)) return refused("the request is not a client-request envelope");
	if (parsed.type !== "client-request" || typeof parsed.rpcId !== "string") return refused("the request is not a client-request envelope");
	if (parsed.method !== method) return refused("the envelope names a different method than the path");
	const payload = parsed.payload;
	if (!isPlainObject(payload) || Object.keys(payload).length !== 1 || !isPlainObject(payload.args)) return refused("the payload must hold exactly one args object");
	const args = payload.args;
	const envelope = (rebuiltArgs) => ({
		ok: true,
		body: {
			type: "client-request",
			rpcId: parsed.rpcId,
			method,
			payload: { args: rebuiltArgs }
		}
	});
	if (method === "settings/describe") {
		if (Object.keys(args).length !== 0) return refused("settings/describe takes no arguments here");
		return envelope({});
	}
	if (Object.keys(args).some((key) => !MUTATE_ARGS.has(key))) return refused("settings/mutate carries an argument this relay does not check");
	if (args.ns !== REMOTE_SETTINGS_NAMESPACE) return refused(`only the ${REMOTE_SETTINGS_NAMESPACE} settings namespace is served to this device`);
	if (!Array.isArray(args.ops)) return refused("settings/mutate needs an ops array");
	const expected = args.expectedRevision;
	if (Object.hasOwn(args, "expectedRevision") && expected !== null && typeof expected !== "number") return refused("expectedRevision must be a number");
	return envelope({
		ns: REMOTE_SETTINGS_NAMESPACE,
		ops: args.ops,
		...Object.hasOwn(args, "expectedRevision") && { expectedRevision: expected }
	});
}
/**
* Cut a `settings/describe` answer down to the one namespace a remote client
* may read.
* @param parsed - the upstream answer, parsed.
* @returns the filtered answer, or undefined when it is not a shape the relay
* can vouch for.
*/
function filterDescribeAnswer(parsed) {
	if (!isPlainObject(parsed) || parsed.type !== "server-response") return void 0;
	const result = parsed.result;
	if (!isPlainObject(result)) return void 0;
	if (result.ok === false) return parsed;
	if (result.ok !== true) return void 0;
	const value = result.value;
	if (!isPlainObject(value) || !Array.isArray(value.namespaces)) return void 0;
	const namespaces = value.namespaces.filter((entry) => isPlainObject(entry) && entry.ns === REMOTE_SETTINGS_NAMESPACE);
	return {
		...parsed,
		result: {
			...result,
			value: {
				...value,
				namespaces
			}
		}
	};
}
/**
* Send one rebuilt request upstream and buffer the answer.
* @param req - the inbound request, for the headers worth keeping.
* @param target - the loopback harness.
* @param body - the rebuilt request body.
* @returns the answer, or undefined when the harness did not answer usably.
*/
async function exchange(req, target, body) {
	const authority = loopbackAuthority(target);
	const cookie = await target.session?.cookieFor(authority);
	const headers = upstreamHeaders(req.headers, authority, { cookie });
	delete headers["content-length"];
	delete headers["content-encoding"];
	delete headers["accept-encoding"];
	delete headers.expect;
	headers["content-type"] = "application/json";
	headers["content-length"] = String(body.length);
	return new Promise((resolve$1) => {
		const upstream = request({
			host: target.host,
			port: target.port,
			method: "POST",
			path: req.url ?? "/",
			headers,
			agent: false
		});
		upstream.setTimeout(target.timeoutMs, () => {
			upstream.destroy(/* @__PURE__ */ new Error("dsh-relay: upstream timed out"));
		});
		upstream.on("error", () => {
			resolve$1(void 0);
		});
		upstream.on("response", (response) => {
			const chunks = [];
			let total = 0;
			response.on("data", (chunk) => {
				total += chunk.length;
				if (total > MAX_RESPONSE_BYTES$1) {
					response.destroy();
					upstream.destroy();
					resolve$1(void 0);
					return;
				}
				chunks.push(chunk);
			});
			response.on("error", () => {
				resolve$1(void 0);
			});
			response.on("end", () => {
				resolve$1({
					status: response.statusCode ?? 502,
					headers: response.headers,
					body: Buffer.concat(chunks)
				});
			});
		});
		upstream.end(body);
	});
}
/**
* Write an answer the relay produced or re-encoded.
* @param res - the response to write.
* @param status - HTTP status.
* @param contentType - the media type to declare.
* @param body - the bytes.
*/
function sendBytes(res, status, contentType, body) {
	res.writeHead(status, {
		"content-type": contentType,
		"content-length": String(body.length),
		"cache-control": "no-store",
		"x-content-type-options": "nosniff"
	});
	res.end(body);
}
/**
* Serve one namespace-scoped settings call for a remote client.
* @param req - the inbound request, already authenticated.
* @param res - the response, owned entirely by this call.
* @param method - the scoped endpoint the path addressed.
* @param target - the loopback harness.
* @param log - where refusals are reported.
* @returns resolution once the response is finished.
*/
async function serveScopedSettings(req, res, method, target, log) {
	if (req.method !== "POST") {
		refuseScoped(res, "this method is served only to the machine running the harness");
		return;
	}
	if (mediaType(req.headers["content-type"]) !== "application/json" || !plainEncoding(req.headers["content-encoding"])) {
		sendJson(res, 415, {
			error: "unsupported-media-type",
			message: "send an uncompressed application/json body"
		});
		return;
	}
	const raw = await readBounded(req);
	if (raw === void 0) {
		sendJson(res, 413, {
			error: "too-large",
			message: "Request too large."
		});
		return;
	}
	let parsed;
	try {
		parsed = JSON.parse(raw.toString("utf8"));
	} catch {
		sendJson(res, 400, {
			error: "bad-request",
			message: "body is not JSON"
		});
		return;
	}
	const rebuilt = rebuildScopedRequest(method, parsed);
	if (!rebuilt.ok) {
		log(`refused ${method}: ${rebuilt.message}`);
		refuseScoped(res, rebuilt.message);
		return;
	}
	const answer = await exchange(req, target, Buffer.from(JSON.stringify(rebuilt.body), "utf8"));
	if (answer === void 0) {
		if (!res.headersSent) sendJson(res, 502, {
			error: "bad-gateway",
			message: "upstream unavailable"
		});
		return;
	}
	const contentType = typeof answer.headers["content-type"] === "string" ? answer.headers["content-type"] : "application/octet-stream";
	if (method === "settings/mutate" || answer.status !== 200) {
		if (!plainEncoding(answer.headers["content-encoding"])) {
			sendJson(res, 502, {
				error: "bad-gateway",
				message: "the harness answered in an encoding the relay cannot check"
			});
			return;
		}
		sendBytes(res, answer.status, contentType, answer.body);
		return;
	}
	let filtered;
	if (mediaType(contentType) === "application/json" && plainEncoding(answer.headers["content-encoding"])) try {
		filtered = filterDescribeAnswer(JSON.parse(answer.body.toString("utf8")));
	} catch {
		filtered = void 0;
	}
	if (filtered === void 0) {
		log(`refused ${method}: the harness answered a shape the relay cannot filter`);
		sendJson(res, 502, {
			error: "bad-gateway",
			message: "the harness answered a shape the relay cannot filter"
		});
		return;
	}
	sendBytes(res, 200, "application/json; charset=utf-8", Buffer.from(JSON.stringify(filtered), "utf8"));
}

//#endregion
//#region lib/types/proxy/ws.js
/**
* Tracks live upgraded sockets so teardown can force them closed.
*
* Each socket remembers whose credential opened it, so a revocation can close
* exactly the downlinks it took away: one device's, or every remote one.
*/
var SocketLedger = class {
	/** socket → the device id or `password` that opened it; undefined for the operator at the machine. */
	#sockets = /* @__PURE__ */ new Map();
	/**
	* Register a socket and forget it again when it closes.
	* @param socket - the upgraded socket.
	* @param owner - the device id, `password` for a sign-in, or undefined for loopback.
	*/
	track(socket, owner) {
		this.#sockets.set(socket, owner);
		socket.once("close", () => {
			this.#sockets.delete(socket);
		});
	}
	/** Destroy every tracked socket. */
	destroyAll() {
		for (const socket of this.#sockets.keys()) socket.destroy();
		this.#sockets.clear();
	}
	/**
	* Destroy the sockets a revocation took away.
	* @param owner - one owner to close; undefined closes every socket a remote
	* credential opened, and leaves the operator's own loopback sockets alone.
	*/
	destroyOwned(owner) {
		for (const [socket, opener] of this.#sockets) {
			if (opener === void 0) continue;
			if (owner !== void 0 && opener !== owner) continue;
			socket.destroy();
			this.#sockets.delete(socket);
		}
	}
	/** How many sockets are live. */
	get size() {
		return this.#sockets.size;
	}
};
/**
* Refuse an upgrade before it is established.
* @param socket - the client socket.
* @param status - HTTP status line code.
* @param reason - reason phrase, echoed into the body.
*/
function rejectUpgrade(socket, status, reason) {
	socket.end(`HTTP/1.1 ${String(status)} ${reason}\r\nConnection: close\r\n\r\n`);
}
/**
* Prepare a socket for interactive traffic.
*
* The default server socket timeout would silently kill an idle downlink, and
* Nagle batching adds latency to the small frames a streaming chat turn is
* made of.
* @param socket - the socket to configure.
*/
function tune(socket) {
	const tunable = socket;
	tunable.setNoDelay?.(true);
	tunable.setTimeout?.(0);
	tunable.setKeepAlive?.(true, 3e4);
}
/**
* Forward one upgrade to the harness and pipe the resulting sockets together.
* @param req - the upgrade request.
* @param socket - the client socket, still holding the handshake.
* @param head - bytes the client already sent past the handshake.
* @param target - the loopback harness.
* @param ledger - registry the established socket pair joins.
* @param owner - whose credential opened it, so a revocation can close it.
*/
function forwardUpgrade(req, socket, head, target, ledger, owner) {
	const early = () => {
		socket.destroy();
	};
	socket.on("error", early);
	startUpgrade(req, socket, head, target, ledger, early, owner).catch(() => {
		if (!socket.destroyed) rejectUpgrade(socket, 502, "Bad Gateway");
	});
}
/**
* Read the harness session, open the upstream upgrade, and pipe both sockets.
*
* The session is read here rather than handed in, so a secret that appears
* after the relay started still authenticates the very upgrade that follows.
* @param req - the upgrade request.
* @param socket - the client socket, still holding the handshake.
* @param head - bytes the client already sent past the handshake.
* @param target - the loopback harness.
* @param ledger - registry the established socket pair joins.
* @param early - the provisional error listener, replaced once the upstream opens.
* @param owner - whose credential opened it, so a revocation can close it.
*/
async function startUpgrade(req, socket, head, target, ledger, early, owner) {
	const authority = loopbackAuthority(target);
	const cookie = await target.session?.cookieFor(authority);
	if (socket.destroyed) return;
	const upstream = request({
		host: target.host,
		port: target.port,
		method: req.method ?? "GET",
		path: req.url ?? "/",
		headers: upstreamHeaders(req.headers, authority, {
			keepUpgrade: true,
			cookie
		}),
		agent: false
	});
	const abandon = () => {
		upstream.destroy();
		if (!socket.destroyed) socket.destroy();
	};
	socket.on("error", abandon);
	socket.removeListener("error", early);
	upstream.on("error", () => {
		if (!socket.destroyed) rejectUpgrade(socket, 502, "Bad Gateway");
		upstream.destroy();
	});
	upstream.on("response", (response) => {
		rejectUpgrade(socket, response.statusCode ?? 502, response.statusMessage ?? "Upgrade Failed");
		response.destroy();
	});
	upstream.on("upgrade", (response, upstreamSocket, upstreamHead) => {
		const lines = [`HTTP/1.1 ${String(response.statusCode ?? 101)} ${response.statusMessage ?? "Switching Protocols"}`];
		for (const [name$1, value] of Object.entries(response.headers)) {
			if (value === void 0) continue;
			for (const single of Array.isArray(value) ? value : [value]) lines.push(`${name$1}: ${single}`);
		}
		socket.write(`${lines.join("\r\n")}\r\n\r\n`);
		tune(socket);
		tune(upstreamSocket);
		ledger.track(socket, owner);
		ledger.track(upstreamSocket, owner);
		upstreamSocket.on("error", abandon);
		socket.removeListener("error", abandon);
		socket.on("error", () => {
			upstreamSocket.destroy();
		});
		upstreamSocket.on("close", () => {
			socket.destroy();
		});
		socket.on("close", () => {
			upstreamSocket.destroy();
		});
		if (upstreamHead.length > 0) socket.write(upstreamHead);
		if (head.length > 0) upstreamSocket.write(head);
		upstreamSocket.pipe(socket);
		socket.pipe(upstreamSocket);
	});
	upstream.end();
}

//#endregion
//#region lib/types/tls.js
/** Owner-only permissions. A no-op on Windows — see {@link loadCertificate}. */
const SECRET_MODE$1 = 384;
/** File name of the generated certificate. */
const CERT_FILE = "relay-cert.pem";
/** File name of the generated private key. */
const KEY_FILE = "relay-key.pem";
/** How long a generated certificate stays valid. */
const VALIDITY_DAYS = 825;
/** subjectAltName type codes from RFC 5280, as `selfsigned` spells them. */
const SAN_DNS = 2;
const SAN_IP = 7;
/**
* SHA-256 of a certificate's DER SubjectPublicKeyInfo, base64.
*
* This is the value a pinning client compares, and it is deliberately the
* public key rather than the whole certificate: renewing with the same key
* then leaves every paired device working.
* @param certPem - the certificate, PEM encoded.
* @returns the base64 digest.
*/
function spkiFingerprint(certPem) {
	const spki = new X509Certificate(certPem).publicKey.export({
		type: "spki",
		format: "der"
	});
	return createHash("sha256").update(spki).digest("base64");
}
/**
* The names a generated certificate must cover.
* @param publicHostnames - names a forwarded deployment is reached by.
* @returns DNS names and IP literals, deduplicated.
*/
function certificateSans(publicHostnames) {
	return [...new Set([
		"localhost",
		"127.0.0.1",
		...localAddresses(),
		...publicHostnames
	])];
}
/**
* Generate a certificate and write it beside the state file.
*
* When `existingKey` is supplied the certificate is re-issued on that key
* rather than minting a new identity: paired devices pin the SPKI of the
* key (`spkiFingerprint`), not the certificate, so a re-issue preserves
* every pin and only the covered addresses change.
* @param dir - the relay state directory.
* @param sans - subject alternative names to cover.
* @param existingKey - the stored private key (PEM) to re-issue on, when present.
* @returns the generated material.
*/
async function generate(dir, sans, existingKey) {
	const { default: selfsigned } = await import("selfsigned");
	const notBefore = /* @__PURE__ */ new Date();
	const notAfter = new Date(notBefore.getTime() + VALIDITY_DAYS * 864e5);
	const options = {
		keyType: "ec",
		curve: "P-256",
		algorithm: "sha256",
		notBeforeDate: notBefore,
		notAfterDate: notAfter,
		extensions: [
			{
				name: "basicConstraints",
				cA: false,
				critical: true
			},
			{
				name: "keyUsage",
				digitalSignature: true,
				keyEncipherment: true,
				critical: true
			},
			{
				name: "extKeyUsage",
				serverAuth: true
			},
			{
				name: "subjectAltName",
				altNames: sans.map((value) => /^\d{1,3}(\.\d{1,3}){3}$/.test(value) ? {
					type: SAN_IP,
					ip: value
				} : {
					type: SAN_DNS,
					value
				})
			}
		]
	};
	if (existingKey !== void 0) options.keyPair = {
		privateKey: existingKey,
		publicKey: createPublicKey(existingKey).export({
			type: "spki",
			format: "pem"
		})
	};
	const pems = await selfsigned.generate([{
		name: "commonName",
		value: "dsh-relay"
	}], options);
	await mkdir(dir, {
		recursive: true,
		mode: 448
	});
	await writeFile(join(dir, CERT_FILE), pems.cert, { mode: SECRET_MODE$1 });
	await writeFile(join(dir, KEY_FILE), pems.private, { mode: SECRET_MODE$1 });
	return {
		cert: pems.cert,
		key: pems.private,
		record: {
			fingerprint: spkiFingerprint(pems.cert),
			sans: [...sans],
			generatedAt: notBefore.getTime(),
			expiresAt: notAfter.getTime()
		}
	};
}
/**
* Load the certificate for the configured posture, generating one if needed.
*
* A generated certificate is regenerated when it has expired or when the set
* of addresses it covers has changed — a laptop that moved networks would
* otherwise present a certificate naming an address it no longer has.
*
* A regeneration **re-issues on the stored key** instead of minting a new
* one, whenever the key file is still present: paired devices pin the key's
* SPKI, and a new key would orphan every pin the moment the address set
* changed (the 2026-10-19 outage, issue #114). Only first boot — no key on
* disk yet — creates a new identity.
*
* The private key is written mode 0600. **That is a no-op on Windows**, where
* the file inherits the ACL of the harness home directory; a deployment that
* shares that directory should restrict it with `icacls` or point `tls` at
* files it manages itself.
* @param options.mode - the configured posture; `off` returns undefined.
* @param options.dir - the relay state directory.
* @param options.certPath - operator-supplied certificate, for `files`.
* @param options.keyPath - operator-supplied key, for `files`.
* @param options.sans - names a generated certificate must cover.
* @param options.existing - the certificate record from durable state, if any.
* @returns the material to hand `https.createServer`, or undefined for plaintext.
*/
async function loadCertificate(options) {
	if (options.mode === "off") return void 0;
	if (options.mode === "files") {
		const [cert, key] = await Promise.all([readFile(options.certPath, "utf8"), readFile(options.keyPath, "utf8")]);
		const parsed = new X509Certificate(cert);
		return {
			cert,
			key,
			record: {
				fingerprint: spkiFingerprint(cert),
				sans: [...options.sans],
				generatedAt: Date.parse(parsed.validFrom),
				expiresAt: Date.parse(parsed.validTo)
			}
		};
	}
	const wanted = [...options.sans].toSorted().join(",");
	const covered = options.existing !== void 0 && [...options.existing.sans].toSorted().join(",") === wanted;
	if (options.existing !== void 0 && covered && Date.now() < options.existing.expiresAt) try {
		const [cert, key] = await Promise.all([readFile(join(options.dir, CERT_FILE), "utf8"), readFile(join(options.dir, KEY_FILE), "utf8")]);
		await chmod(join(options.dir, KEY_FILE), SECRET_MODE$1).catch(() => void 0);
		return {
			cert,
			key,
			record: options.existing
		};
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
	let existingKey;
	try {
		existingKey = await readFile(join(options.dir, KEY_FILE), "utf8");
	} catch (error) {
		if (error.code !== "ENOENT") throw error;
	}
	return generate(options.dir, options.sans, existingKey);
}

//#endregion
//#region lib/types/peers.js
/** Bytes in an SPKI SHA-256 fingerprint. */
const FINGERPRINT_BYTES = 32;
/** Bytes of entropy in an open-handoff nonce. */
const NONCE_BYTES = 24;
/** How long one open-handoff nonce stays claimable. */
const OPEN_NONCE_TTL_MS = 6e4;
/** Ceiling on a peer's JSON answer. */
const MAX_RESPONSE_BYTES = 64 * 1024;
/** This machine's name, as a peer should show it. */
function peerName() {
	const name$1 = hostname().trim();
	return name$1 === "" ? "PC" : name$1.slice(0, 64);
}
/**
* Whether a string is a base64 SHA-256 SPKI fingerprint, the form the pairing
* page publishes and a QR carries.
* @param value - the candidate.
* @returns true for 44 base64 characters that decode to 32 bytes.
*/
function isFingerprint(value) {
	if (!/^[A-Za-z0-9+/]{43}=$/.test(value)) return false;
	return Buffer.from(value, "base64").length === FINGERPRINT_BYTES;
}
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
function normalizePeerOrigin(raw) {
	const trimmed = raw.trim();
	if (trimmed === "") return void 0;
	let url;
	try {
		url = new URL(trimmed);
	} catch {
		return;
	}
	if (url.protocol !== "https:") return void 0;
	if (url.username !== "" || url.password !== "") return void 0;
	if (url.pathname !== "/" || url.search !== "" || url.hash !== "") return void 0;
	const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
	if (host === "") return void 0;
	if (isLoopbackHostname(host)) return void 0;
	if (host === "0.0.0.0" || host === "::") return void 0;
	if (host.startsWith("169.254.")) return void 0;
	if (host.startsWith("fe80:")) return void 0;
	return url.origin;
}
/** Compare two strings without leaking their difference through timing. */
function sameString(left, right) {
	const a = Buffer.from(left, "utf8");
	const b = Buffer.from(right, "utf8");
	return a.length === b.length && timingSafeEqual(a, b);
}
/**
* Call one linked relay over pinned TLS.
* @param options - where, how, and how long.
* @returns the answer, with the fingerprint that was actually presented.
* @throws {Error} with message `pin-mismatch`, `timeout`, or `response-too-large`,
*   or the underlying socket error.
*/
function peerRequest(options) {
	const url = new URL(options.path, `${options.origin}/`);
	const body = options.json === void 0 ? void 0 : JSON.stringify(options.json);
	return new Promise((resolve$1, reject) => {
		const request$2 = request$1({
			host: url.hostname.replace(/^\[|\]$/g, ""),
			port: url.port === "" ? 443 : Number(url.port),
			path: `${url.pathname}${url.search}`,
			method: options.method,
			rejectUnauthorized: false,
			minVersion: "TLSv1.2",
			headers: {
				accept: "application/json",
				connection: "close",
				...options.token === void 0 ? {} : { authorization: `Bearer ${options.token}` },
				...body === void 0 ? {} : {
					"content-type": "application/json",
					"content-length": String(Buffer.byteLength(body))
				}
			}
		}, (response) => {
			let fingerprint;
			try {
				const certificate = response.socket.getPeerCertificate();
				fingerprint = certificate.raw === void 0 ? void 0 : spkiFingerprint(certificate.raw);
			} catch {
				fingerprint = void 0;
			}
			if (options.pin !== void 0 && (fingerprint === void 0 || !sameString(fingerprint, options.pin))) {
				response.destroy();
				reject(/* @__PURE__ */ new Error("pin-mismatch"));
				return;
			}
			const chunks = [];
			let total = 0;
			response.on("data", (chunk) => {
				total += chunk.length;
				if (total > MAX_RESPONSE_BYTES) {
					request$2.destroy(/* @__PURE__ */ new Error("response-too-large"));
					return;
				}
				chunks.push(chunk);
			});
			response.on("end", () => {
				resolve$1({
					status: response.statusCode ?? 0,
					body: Buffer.concat(chunks).toString("utf8"),
					...fingerprint === void 0 ? {} : { fingerprint }
				});
			});
		});
		request$2.setTimeout(options.timeoutMs, () => {
			request$2.destroy(/* @__PURE__ */ new Error("timeout"));
		});
		request$2.on("error", reject);
		if (body !== void 0) request$2.write(body);
		request$2.end();
	});
}
/**
* One-use nonces for the open handoff.
*
* Held in memory on purpose: a relay restart invalidates every outstanding
* handoff, which is the safe direction, and nothing here outlives a minute.
*/
var OpenNonceStore = class {
	#entries = /* @__PURE__ */ new Map();
	/**
	* Mint a nonce for one peer.
	* @param peerId - the linked computer opening this relay.
	* @param now - current epoch millis.
	* @param ttlMs - how long it stays claimable.
	* @returns the opaque nonce.
	*/
	issue(peerId, now, ttlMs = OPEN_NONCE_TTL_MS) {
		for (const [nonce$1, entry] of this.#entries) if (now >= entry.expiresAt) this.#entries.delete(nonce$1);
		const nonce = randomBytes(NONCE_BYTES).toString("base64url");
		this.#entries.set(nonce, {
			peerId,
			expiresAt: now + ttlMs
		});
		return nonce;
	}
	/**
	* Claim a nonce, once.
	* @param nonce - the value from the handoff URL.
	* @param now - current epoch millis.
	* @returns the peer it was minted for, or undefined when unknown or expired.
	*/
	consume(nonce, now) {
		const entry = this.#entries.get(nonce);
		if (entry === void 0) return void 0;
		this.#entries.delete(nonce);
		return now >= entry.expiresAt ? void 0 : entry.peerId;
	}
};

//#endregion
//#region lib/types/computers.js
/** Nonces for the open handoff; one process, one store, minute-long entries. */
const openNonces = new OpenNonceStore();
/**
* Parse a peer's JSON answer.
* @param body - the response text.
* @returns the object, or undefined when it was not one.
*/
function parseObject(body) {
	try {
		const parsed = JSON.parse(body);
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? parsed : void 0;
	} catch {
		return;
	}
}
/**
* The sentence a peer's own error answer carries, when it carries one.
* @param response - the answer.
* @returns the message, if any.
*/
function answerMessage(response) {
	const message = parseObject(response.body)?.message;
	return typeof message === "string" && message !== "" ? message : void 0;
}
/**
* A sentence for a failed call, without leaking internals.
* @param error - the thrown error.
*/
function callFailure(error) {
	const message = error instanceof Error ? error.message : String(error);
	if (message === "pin-mismatch") return "The other PC presented a different certificate than the pin expected. Check the pin, or start the link again.";
	if (message === "timeout") return "The other PC did not answer in time.";
	if (message === "response-too-large") return "The other PC answered with more data than a link call should carry.";
	return `Could not reach the other PC: ${message}`;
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
async function acceptLink(context, fields) {
	if (!context.config.peersEnabled) return {
		status: 404,
		body: {
			error: "peers-disabled",
			message: "Linking computers is turned off on this relay."
		}
	};
	if (context.fingerprint === void 0) return {
		status: 409,
		body: {
			error: "tls-required",
			message: "This relay is serving plaintext, so a link cannot be pinned."
		}
	};
	if (!context.origin.startsWith("https://") || isLoopbackOrigin(context.origin)) return {
		status: 409,
		body: {
			error: "unreachable",
			message: "This relay was reached on loopback. Link it through its network address instead."
		}
	};
	const url = normalizePeerOrigin(fields.url ?? "");
	if (url === void 0) return {
		status: 400,
		body: {
			error: "bad-url",
			message: "The other PC must offer an https address on the network."
		}
	};
	const fingerprint = (fields.fingerprint ?? "").trim();
	if (!isFingerprint(fingerprint)) return {
		status: 400,
		body: {
			error: "bad-fingerprint",
			message: "The other PC did not offer a usable certificate pin."
		}
	};
	const callbackToken = (fields.callbackToken ?? "").trim();
	if (callbackToken.length < 20) return {
		status: 400,
		body: {
			error: "bad-token",
			message: "The other PC did not offer a usable link token."
		}
	};
	const paired = await context.auth.pairComputer({
		code: fields.code ?? "",
		name: (fields.name ?? "").trim() || "PC",
		url,
		fingerprint,
		callbackToken,
		address: context.address
	}, context.now);
	if (paired === "locked-out") return {
		status: 429,
		body: {
			error: "rate-limited",
			message: "Too many attempts from this computer. Try again later."
		}
	};
	if (paired === void 0) return {
		status: 403,
		body: {
			error: "pairing-failed",
			message: "That code is not valid, has expired, or was already used."
		}
	};
	return {
		status: 200,
		body: {
			linkId: paired.peer.linkId,
			name: peerName(),
			url: context.origin,
			fingerprint: context.fingerprint,
			token: paired.token
		}
	};
}
/**
* Link this relay to another one, using a code that relay issued.
* @param context - this request's relay state.
* @param input - the other relay's origin and code, and this PC's offered origin.
* @returns success, or the sentence to show above the form.
*/
async function connectToPeer(context, input) {
	if (!context.config.peersEnabled) return {
		ok: false,
		error: "Linking computers is turned off in this relay's settings."
	};
	if (context.fingerprint === void 0) return {
		ok: false,
		error: "This relay is serving plaintext. Linking needs TLS on both sides."
	};
	const peerUrl = normalizePeerOrigin(input.url);
	if (peerUrl === void 0) return {
		ok: false,
		error: "Enter the other PC's relay address as https://<address>:<port>."
	};
	const selfUrl = normalizePeerOrigin(input.selfUrl);
	if (selfUrl === void 0) return {
		ok: false,
		error: "This PC has no reachable https address to offer the other one."
	};
	if (peerUrl === selfUrl) return {
		ok: false,
		error: "That is this PC's own address."
	};
	const pin = (input.pin ?? "").trim();
	if (pin !== "" && !isFingerprint(pin)) return {
		ok: false,
		error: "A certificate pin is 44 base64 characters, copied from the other PC's pairing page."
	};
	const callbackToken = mintToken();
	let response;
	try {
		response = await peerRequest({
			origin: peerUrl,
			method: "POST",
			path: "/relay/link",
			json: {
				code: input.code.trim(),
				name: peerName(),
				url: selfUrl,
				fingerprint: context.fingerprint,
				callbackToken
			},
			pin: pin === "" ? void 0 : pin,
			timeoutMs: context.config.peerTimeoutMs
		});
	} catch (error) {
		return {
			ok: false,
			error: callFailure(error)
		};
	}
	if (response.status !== 200) return {
		ok: false,
		error: answerMessage(response) ?? `The other PC refused the link (HTTP ${String(response.status)}).`
	};
	const parsed = parseObject(response.body);
	if (parsed === void 0) return {
		ok: false,
		error: "The other PC answered something this relay does not understand."
	};
	const token = typeof parsed.token === "string" ? parsed.token : "";
	const linkId = typeof parsed.linkId === "string" ? parsed.linkId : "";
	if (token === "" || linkId === "") return {
		ok: false,
		error: "The other PC did not hand back a link token."
	};
	const observed = response.fingerprint;
	if (observed === void 0) return {
		ok: false,
		error: "The other PC did not present a certificate this relay can pin."
	};
	const reportedPin = typeof parsed.fingerprint === "string" ? parsed.fingerprint : "";
	if (reportedPin !== "" && reportedPin !== observed) return {
		ok: false,
		error: "The other PC reported a different certificate than the one it presented."
	};
	const answerUrl = typeof parsed.url === "string" ? normalizePeerOrigin(parsed.url) : void 0;
	if (answerUrl === void 0) return {
		ok: false,
		error: "The other PC answered without an address this relay can reach it at."
	};
	const name$1 = typeof parsed.name === "string" && parsed.name.trim() !== "" ? parsed.name.trim() : "PC";
	return {
		ok: true,
		peer: await context.auth.recordPeer({
			name: name$1,
			url: answerUrl,
			fingerprint: observed,
			linkId,
			inboundToken: callbackToken,
			outboundToken: token,
			address: context.address
		}, context.now)
	};
}
/**
* List linked computers and whether each answers right now.
*
* The probe is made while the page renders, not on a background timer: a
* laptop that closed its lid shows offline on the next visit without keeping
* a scheduler alive in the harness process.
* @param context - this request's relay state.
* @returns one entry per link, newest first.
*/
async function listPeers(context) {
	if (!context.config.peersEnabled) return [];
	return Promise.all(context.auth.peers.map(async (peer) => {
		try {
			const online = (await peerRequest({
				origin: peer.url,
				method: "GET",
				path: "/relay/peer/status",
				token: peer.outboundToken,
				pin: peer.fingerprint,
				timeoutMs: context.config.peerTimeoutMs
			})).status === 200;
			if (online) await context.auth.touchPeer(peer.id, void 0, context.now);
			return {
				peer,
				online
			};
		} catch {
			return {
				peer,
				online: false
			};
		}
	}));
}
/**
* The URL the browser should follow to open one linked computer's harness.
* @param context - this request's relay state.
* @param peerId - the link to open.
* @returns the peer's own handoff URL, or a sentence to show instead.
*/
async function requestOpen(context, peerId) {
	if (!context.config.peersEnabled) return { error: "Linking computers is turned off in this relay's settings." };
	const peer = context.auth.peers.find((entry) => entry.id === peerId);
	if (peer === void 0) return { error: "That computer is not linked any more." };
	let response;
	try {
		response = await peerRequest({
			origin: peer.url,
			method: "POST",
			path: "/relay/peer/open",
			token: peer.outboundToken,
			pin: peer.fingerprint,
			timeoutMs: context.config.peerTimeoutMs
		});
	} catch (error) {
		return { error: callFailure(error) };
	}
	if (response.status !== 200) return { error: answerMessage(response) ?? `The other PC refused to open (HTTP ${String(response.status)}).` };
	const reportedValue = parseObject(response.body)?.url;
	const target = enterTarget(typeof reportedValue === "string" ? reportedValue : "", peer.url);
	if (target === void 0) return { error: "The other PC answered with a handoff address this relay does not trust." };
	await context.auth.touchPeer(peer.id, void 0, context.now);
	return { url: target };
}
/**
* Check a handoff URL names the peer's own enter endpoint, so a compromised or
* broken peer cannot turn the Open button into an open redirect.
* @param raw - the URL the peer answered with.
* @param peerOrigin - the peer's stored origin.
* @returns the canonical URL, or undefined.
*/
function enterTarget(raw, peerOrigin) {
	let url;
	try {
		url = new URL(raw);
	} catch {
		return;
	}
	if (url.origin !== peerOrigin) return void 0;
	if (url.pathname !== "/relay/peer/enter") return void 0;
	const nonce = url.searchParams.get("nonce");
	if (nonce === null || nonce === "") return void 0;
	return url.toString();
}

//#endregion
//#region lib/types/pages/theme.js
/**
* The visual system the relay's own pages render in.
*
* These pages are served before the harness web application exists — a sign-in
* form cannot be a plugin inside the app it gates — so they cannot consume the
* harness's React primitives or its theme package. They reproduce the look
* instead: the same semantic `--dsw-alias-*` token names over the same values,
* the same system font stacks, and the same `body[data-ds-dark-theme]`
* switching the harness itself uses, so a person moving between the sign-in
* page and the application does not cross a visual seam.
*
* Only the tokens these pages actually use are reproduced. The upstream sheets
* are the authority for everything else; nothing here should grow into a
* second design system.
* @module dsh-relay/pages/theme
*/
/** Token definitions, the reset, and the component rules these pages need. */
const THEME_CSS = `
:root {
  --dsw-font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC',
    'Hiragino Sans GB', 'Microsoft YaHei', 'Helvetica Neue', Helvetica, Arial, sans-serif;
  --ds-font-family-code: 'SF Mono', 'JetBrains Mono', 'Fira Code', Consolas,
    'Liberation Mono', Menlo, Courier, 'PingFang SC', 'Microsoft YaHei';
  --ds-ease-in-out: cubic-bezier(0.4, 0, 0.2, 1);
  --ds-transition-duration: 0.2s;
  /* Shadows are the one family upstream does not flip between themes. */
  --dsw-shadow-lv1: 0 2px 4px 0 rgba(0, 0, 0, 0.05);
  --dsw-shadow-lv3:
    0 0 1px 0 rgba(0, 0, 0, 0.2), 0 0 4px 0 rgba(0, 0, 0, 0.02), 0 12px 32px 0 rgba(0, 0, 0, 0.08);
}

body {
  --dsw-alias-bg-base: rgb(255, 255, 255);
  --dsw-alias-bg-layer-1: rgb(255, 255, 255);
  --dsw-alias-bg-layer-2: rgb(255, 255, 255);
  --dsw-alias-bg-layer-3: rgb(255, 255, 255);
  --dsw-alias-bg-module-platform: rgb(245, 246, 247);
  --dsw-alias-border-l1: rgba(0, 0, 0, 0.04);
  --dsw-alias-border-l2: rgba(0, 0, 0, 0.1);
  --dsw-alias-border-l3: rgba(0, 0, 0, 0.12);
  --dsw-alias-brand-primary: rgb(15, 17, 21);
  --dsw-alias-button-primary-fill: rgb(15, 17, 21);
  --dsw-alias-button-primary-hover: rgb(67, 69, 74);
  --dsw-alias-interactive-bg-hover: rgba(38, 49, 72, 0.06);
  --dsw-alias-interactive-bg-active: rgba(38, 49, 72, 0.1);
  --dsw-alias-label-primary: rgb(15, 17, 21);
  --dsw-alias-label-secondary: rgb(97, 102, 107);
  --dsw-alias-label-tertiary: rgb(129, 133, 140);
  --dsw-alias-label-caption: rgb(173, 178, 184);
  --dsw-alias-label-dimmed: rgb(225, 229, 238);
  --dsw-alias-label-primary-foreground: rgb(255, 255, 255);
  --dsw-alias-scrollbar-bg-l2: rgb(229, 229, 229);
  --dsw-alias-scrollbar-hover-l2: rgb(212, 212, 212);
  --dsw-alias-state-business-primary: rgb(65, 118, 230);
  --dsw-alias-state-error-primary: rgb(236, 19, 19);
  --dsw-alias-state-success-primary: rgb(34, 197, 94);
  --dsw-alias-state-warn-primary: rgb(245, 158, 11);
  --dsw-alias-state-warn-tertiary: rgb(254, 245, 231);
  --dsw-alias-state-warn-label: rgb(221, 134, 41);
  --dsw-static-neutral-bluish-400: rgb(173, 178, 184);
  --dsw-specific-login-input: rgb(249, 250, 251);
  --dsw-specific-tip: rgb(245, 246, 247);
  /* Upstream has no state-error-tertiary alias, so an error notice was
     borrowing the amber warn surface. These are its red-100 and red-900 steps. */
  --dsw-specific-error-tip: rgb(254, 226, 226);
  --dsw-qr-ink: rgb(15, 17, 21);
  --dsw-qr-paper: rgb(255, 255, 255);
}

body[data-ds-dark-theme] {
  --dsw-alias-bg-base: rgb(21, 21, 23);
  --dsw-alias-bg-layer-1: rgb(35, 35, 36);
  --dsw-alias-bg-layer-2: rgb(44, 44, 46);
  --dsw-alias-bg-layer-3: rgb(53, 54, 56);
  --dsw-alias-bg-module-platform: rgb(53, 54, 56);
  --dsw-alias-border-l1: rgba(255, 255, 255, 0.06);
  --dsw-alias-border-l2: rgba(255, 255, 255, 0.12);
  --dsw-alias-border-l3: rgba(255, 255, 255, 0.16);
  --dsw-alias-brand-primary: rgb(249, 250, 251);
  --dsw-alias-button-primary-fill: rgb(249, 250, 251);
  --dsw-alias-button-primary-hover: rgb(235, 238, 242);
  --dsw-alias-interactive-bg-hover: rgba(255, 255, 255, 0.08);
  --dsw-alias-interactive-bg-active: rgba(255, 255, 255, 0.14);
  --dsw-alias-label-primary: rgb(249, 250, 251);
  --dsw-alias-label-secondary: rgb(207, 211, 214);
  --dsw-alias-label-tertiary: rgb(173, 178, 184);
  --dsw-alias-label-caption: rgb(129, 133, 140);
  --dsw-alias-label-dimmed: rgb(67, 69, 74);
  --dsw-alias-label-primary-foreground: rgb(15, 17, 21);
  --dsw-alias-scrollbar-bg-l2: rgb(84, 85, 87);
  --dsw-alias-scrollbar-hover-l2: rgb(101, 103, 107);
  --dsw-alias-state-business-primary: rgb(103, 158, 254);
  --dsw-alias-state-error-primary: rgb(242, 90, 90);
  --dsw-alias-state-warn-tertiary: rgb(39, 36, 31);
  --dsw-specific-login-input: rgb(27, 27, 28);
  --dsw-specific-tip: rgb(53, 54, 56);
  --dsw-specific-error-tip: rgb(87, 12, 12);
  --dsw-qr-ink: rgb(15, 17, 21);
  --dsw-qr-paper: rgb(249, 250, 251);
}

html { height: 100%; }
body { min-height: 100%; margin: 0; }

body {
  font-family: var(--dsw-font-family);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-base);
  display: flex;
  justify-content: center;
  padding: 24px;
  box-sizing: border-box;
}

button, input, select, textarea { font-family: inherit; }

/* Scrollbar skin, ported from the harness sheet so a scrolling relay page does
   not render a light native bar over the dark palette. The @supports gate is
   load-bearing rather than defensive: a non-auto scrollbar-color makes
   Chromium and Safari drop every ::-webkit-scrollbar rule, so declaring both
   paths silences the hover state on exactly the engines that implement it. */
@supports not selector(::-webkit-scrollbar) {
  body, body * {
    scrollbar-width: thin;
    scrollbar-color: var(--dsw-alias-scrollbar-bg-l2) transparent;
  }
}
@supports selector(::-webkit-scrollbar) {
  ::-webkit-scrollbar { width: 8px; height: 8px; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb { border-radius: 4px; background: var(--dsw-alias-scrollbar-bg-l2); }
  ::-webkit-scrollbar-thumb:hover { background: var(--dsw-alias-scrollbar-hover-l2); }
}

/* Centred by auto margins rather than align-items: a flex item centred on the
   cross axis is clipped past the top of the viewport once it grows taller than
   one, and the device list does. Auto margins centre while there is room and
   yield to the scroll when there is not. */
.card {
  width: min(380px, 100%);
  margin: auto 0;
  box-sizing: border-box;
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 24px;
  background: var(--dsw-alias-bg-layer-2);
  box-shadow: var(--dsw-shadow-lv3);
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.card.wide { width: min(560px, 100%); }

.brand { display: flex; align-items: center; gap: 8px; color: var(--dsw-alias-brand-primary); }
.brand svg { display: block; }
.brand .wordmark { font-size: 16px; line-height: 24px; font-weight: 600; letter-spacing: 0.08em; }

h1 { margin: 0; font-size: 20px; line-height: 28px; font-weight: 500; }
h2 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 500; }
p { margin: 0; font-size: 14px; line-height: 22px; color: var(--dsw-alias-label-secondary); }
.caption { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
code, .mono { font-family: var(--ds-font-family-code); font-size: 13px; line-height: 20px; }

form { display: flex; flex-direction: column; gap: 12px; }
label { font-size: 13px; line-height: 20px; font-weight: 500; }

input[type="text"], input[type="password"], input[type="url"] {
  height: 36px;
  box-sizing: border-box;
  width: 100%;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-specific-login-input);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 22px;
  outline: none;
  transition: border-color var(--ds-transition-duration) var(--ds-ease-in-out);
}
select {
  height: 36px;
  box-sizing: border-box;
  width: 100%;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-specific-login-input);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 14px;
  line-height: 22px;
  outline: none;
  transition: border-color var(--ds-transition-duration) var(--ds-ease-in-out);
}
input:focus-visible, select:focus-visible { border-color: var(--dsw-alias-state-business-primary); }

/* The capsule from the harness's Button primitive: h36, pad 0/14, gap 4, r18,
   with the compact form at h28/r14. The .btn class carries the same geometry
   onto an anchor, so a navigation target is a control rather than a line of
   underlined text: every action on these pages ends up with one weight and one
   hit target whether it posts a form or follows a link. */
button, .btn {
  height: 36px;
  box-sizing: border-box;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 0 14px;
  border: none;
  border-radius: 18px;
  cursor: pointer;
  font-size: 14px;
  line-height: 22px;
  font-weight: 400;
  color: var(--dsw-alias-label-primary);
  background: transparent;
  text-decoration: none;
  transition: background var(--ds-transition-duration) var(--ds-ease-in-out),
    color var(--ds-transition-duration) var(--ds-ease-in-out);
}
button:disabled { cursor: not-allowed; opacity: 0.4; }
button.primary, .btn.primary {
  background: var(--dsw-alias-button-primary-fill);
  color: var(--dsw-alias-label-primary-foreground);
}
button.primary:hover:not(:disabled), .btn.primary:hover {
  background: var(--dsw-alias-button-primary-hover);
}
button.outline, .btn.outline { border: 1px solid var(--dsw-alias-border-l2); }
button.outline:hover:not(:disabled), .btn.outline:hover {
  background: var(--dsw-alias-interactive-bg-hover);
}
button.ghost, .btn.ghost { color: var(--dsw-alias-label-secondary); }
button.ghost:hover:not(:disabled), .btn.ghost:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
button.ghost:active:not(:disabled), .btn.ghost:active {
  background: var(--dsw-alias-interactive-bg-active);
}
button.sm, .btn.sm { height: 28px; padding: 0 10px; border-radius: 14px; font-size: 12px; line-height: 18px; }
button:focus-visible, .btn:focus-visible {
  outline: 2px solid var(--dsw-alias-brand-primary);
  outline-offset: 1px;
}

/* One row of equal-weight actions. A form is a column everywhere else on these
   pages, which would otherwise put every single-button form on a line of its
   own; inside an action row it is only the wrapper its button needs to post,
   so display: contents lets the button itself be the flex item. */
.actions { display: flex; flex-wrap: wrap; align-items: stretch; gap: 8px; }
.actions form { display: contents; }
.actions > .btn, .actions > button, .actions form > button { flex: 1 1 auto; }
.actions.stack { flex-direction: column; }
.actions.stack > .btn, .actions.stack > button, .actions.stack form > button { flex: none; }

/* The pairing page's address picker. It is one decision rather than a form to
   fill in, so it stays a row; the label takes the full width above it. */
form.origins { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 8px; }
form.origins label { flex: 1 1 100%; }
form.origins select {
  flex: 1 1 200px;
  height: 36px;
  box-sizing: border-box;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-specific-login-input);
  color: var(--dsw-alias-label-primary);
  font-size: 14px;
  line-height: 22px;
  font-family: var(--ds-font-family-code);
}
form.origins button { flex: none; }

/* A link inside running prose keeps the accent treatment. A link wearing .btn
   is a control, and a control never underlines. */
a { color: var(--dsw-alias-state-business-primary); text-decoration: none; }
a:hover, a:focus-visible { text-decoration: underline; }
a.btn:hover, a.btn:focus-visible { text-decoration: none; }

.notice {
  border-radius: 12px;
  padding: 10px 12px;
  font-size: 13px;
  line-height: 20px;
}
.notice.error { background: var(--dsw-specific-error-tip); color: var(--dsw-alias-state-error-primary); }
.notice.warn { background: var(--dsw-alias-state-warn-tertiary); color: var(--dsw-alias-state-warn-label); }
.notice.tip { background: var(--dsw-specific-tip); color: var(--dsw-alias-label-secondary); }

.rows { display: flex; flex-direction: column; gap: 8px; }
.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
}
.row .meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.row .name { font-size: 14px; line-height: 22px; font-weight: 500; }
.row .sub { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.row form { display: contents; }
.row .end { display: flex; align-items: center; gap: 10px; flex: none; }

/* The StateDot halo: a full-size layer at a tenth opacity behind a solid core
   inset to 60%, both riding the colour its state sets on the element. */
.dot {
  position: relative;
  display: inline-block;
  width: 10px;
  height: 10px;
  flex: none;
}
.dot::before, .dot::after { content: ''; position: absolute; border-radius: 50%; background: currentColor; }
.dot::before { inset: 0; opacity: 0.1; }
.dot::after { inset: 20%; }
.dot.ok { color: var(--dsw-alias-state-success-primary); }
.dot.off { color: var(--dsw-alias-label-caption); }

.qr { display: flex; justify-content: center; padding: 16px; border-radius: 12px; background: var(--dsw-qr-paper); }
.qr svg { width: 100%; height: auto; max-width: 260px; shape-rendering: crispEdges; }

.code {
  text-align: center;
  font-family: var(--ds-font-family-code);
  font-size: 24px;
  line-height: 32px;
  letter-spacing: 0.24em;
  font-weight: 600;
}

.fingerprint { word-break: break-all; color: var(--dsw-alias-label-tertiary); }

@media (prefers-reduced-motion: reduce) {
  * { transition: none !important; animation: none !important; }
}
`;
/**
* Theme bootstrap, inlined right after `<body>`.
*
* The harness sets `color-scheme` and the dark attribute synchronously before
* first paint for the same reason: doing it from a stylesheet media query
* alone leaves a light flash on a dark device.
*/
const THEME_BOOT_JS = `
try {
  var dark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light';
  document.body.toggleAttribute('data-ds-dark-theme', dark);
} catch (error) { /* a browser without matchMedia simply stays light */ }
`;

//#endregion
//#region lib/types/pages/layout.js
/**
* Escape a value for interpolation into HTML text or a quoted attribute.
* @param value - the untrusted string.
* @returns the escaped string.
*/
function escapeHtml(value) {
	return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}
/**
* This project's own mark: a relay glyph, drawn in `currentColor` so it takes
* the brand ink of whichever theme is active, the way the harness's own marks
* do.
*/
const MARK = `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" aria-hidden="true">
  <circle cx="11" cy="11" r="2.4" fill="currentColor"/>
  <path d="M6.6 6.6a6.2 6.2 0 0 0 0 8.8M15.4 6.6a6.2 6.2 0 0 1 0 8.8"
        stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>
  <path d="M3.6 3.6a10.4 10.4 0 0 0 0 14.8M18.4 3.6a10.4 10.4 0 0 1 0 14.8"
        stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity="0.4"/>
</svg>`;
/**
* Render one complete page.
* @param options.title - the document title.
* @param options.body - already-escaped markup for the card's contents.
* @param options.wide - render the wider card used by the admin page.
* @param options.refresh - same-origin path to move to immediately, for the
*   open handoff: a same-origin refresh is what sends the freshly set Strict
*   cookie on the next request, where a cross-site redirect would not.
* @returns the full HTML document.
*/
function page(options) {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex, nofollow">
<meta name="color-scheme" content="light dark">
${options.refresh === void 0 ? "" : `<meta http-equiv="refresh" content="0; url=${escapeHtml(options.refresh)}">`}
<title>${escapeHtml(options.title)}</title>
<style>${THEME_CSS}</style>
</head>
<body>
<script>${THEME_BOOT_JS}<\/script>
<main class="card${options.wide === true ? " wide" : ""}">
  <div class="brand">${MARK}<span class="wordmark">DSH RELAY</span></div>
  ${options.body}
</main>
</body>
</html>
`;
}

//#endregion
//#region lib/types/pages/views.js
/** Hex digits of a device id shown next to its name. */
const DEVICE_ID_SUFFIX = 4;
/**
* The tail of a device id, for telling two rows of the same name apart.
*
* The name is deliberately the phone's own model — that is what a person
* recognises when deciding what to revoke — so two pairings from one handset
* produce two rows that read identically until the address or the last-seen
* time differs. The suffix is not a credential and is not accepted as one: the
* row's revoke form still carries the whole id.
* @param id - the device id.
* @returns the last few characters of the id.
*/
function shortId(id) {
	return id.slice(-DEVICE_ID_SUFFIX);
}
/** Render a relative timestamp the way a device list wants it. */
function since(timestamp, now) {
	if (timestamp === void 0) return "never";
	const seconds = Math.max(0, Math.round((now - timestamp) / 1e3));
	if (seconds < 60) return "just now";
	const minutes = Math.round(seconds / 60);
	if (minutes < 60) return `${String(minutes)} min ago`;
	const hours = Math.round(minutes / 60);
	if (hours < 48) return `${String(hours)} h ago`;
	return `${String(Math.round(hours / 24))} d ago`;
}
/**
* The sign-in page.
* @param options.error - message to show above the form.
* @param options.next - path to return to after a successful sign-in.
* @returns the full HTML document.
*/
function loginPage(options) {
	return page({
		title: "Sign in",
		body: `
  <h1>Sign in</h1>
  <p>This relay fronts a DeepSeek Harness on this machine.</p>
  ${options.error === void 0 ? "" : `<div class="notice error">${escapeHtml(options.error)}</div>`}
  <form method="post" action="/relay/login">
    <input type="hidden" name="next" value="${escapeHtml(options.next)}">
    <label for="password">Password</label>
    <input id="password" name="password" type="password" autocomplete="current-password" required autofocus>
    <button class="primary" type="submit">Sign in</button>
  </form>`
	});
}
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
function passwordPage(options) {
	const notice = options.error === void 0 ? "" : `<div class="notice error">${escapeHtml(options.error)}</div>`;
	const heading = options.hasPassword ? "Change the password" : "Set a password";
	const lead = options.hasPassword ? "Replacing it does not sign anyone out. Use <a href=\"/relay/devices\">sign out everywhere</a> on the devices page for that." : "Nobody can sign in from the network until you set one. Anyone who does can run commands on this machine, because that is what the agent does.";
	return page({
		title: heading,
		body: `
  <h1>${escapeHtml(heading)}</h1>
  <p>${lead}</p>
  ${notice}
  <form method="post" action="/relay/password">
    <input type="hidden" name="next" value="${escapeHtml(options.next)}">
    <label for="password">${options.hasPassword ? "New password" : "Password"}</label>
    <input id="password" name="password" type="password" autocomplete="new-password" required minlength="10" autofocus>
    <label for="confirm">Confirm</label>
    <input id="confirm" name="confirm" type="password" autocomplete="new-password" required minlength="10">
    <button class="primary" type="submit">${options.hasPassword ? "Replace password" : "Set password"}</button>
  </form>
  <p class="caption">At least 10 characters. Only reachable from the machine running the harness${options.hasPassword ? ", or with an existing session" : ""}.</p>
  <div class="actions">
    <a class="btn outline" href="/relay/devices">Paired devices</a>
  </div>
  <div class="actions">
    <a class="btn ghost" href="/">Back to the harness</a>
  </div>`
	});
}
/**
* The operator's pairing page: the QR, the code, and what a device does with them.
* @param options - the live invitation and the origins it points at.
* @returns the full HTML document.
*/
function pairPage(options) {
	const plain = options.plainUrl === void 0 ? "" : `<div class="notice tip">DSH Mobile 0.5.0 cannot use TLS, so it connects over the plain listener instead:
       <br><span class="mono">${escapeHtml(options.plainUrl)}</span></div>`;
	const pin = options.fingerprint === void 0 ? `<div class="notice warn">This relay is serving plaintext. Anything on the network path can read the traffic.</div>` : `<p class="caption fingerprint">Certificate pin (SHA-256/SPKI)<br><span class="mono">${escapeHtml(options.fingerprint)}</span></p>`;
	const picker = options.origins === void 0 ? "" : `<form method="get" action="/relay/pair" class="origins">
    <label for="origin">Address your device can reach</label>
    <select id="origin" name="origin">
      ${options.origins.map((entry) => `<option value="${escapeHtml(entry.origin)}"${entry.origin === options.url ? " selected" : ""}>${escapeHtml(entry.label)}</option>`).join("\n      ")}
    </select>
    <button class="outline" type="submit">Show this address</button>
  </form>
  <p class="caption">Labels name the adapter and its numeric IP. <strong>Tailscale</strong> is shown only for
     addresses verified to be Tailscale's own.</p>`;
	const noNetwork = options.loopbackOnly !== true ? "" : `<div class="notice warn">No network address was found, so this QR points at loopback and no other
       device can reach it. Connect this machine to the network your device is on, then reload this page — or
       open the relay's address on the device and type the code by hand.</div>`;
	return page({
		wide: true,
		title: "Pair a device",
		body: `
  <h1>Pair a device</h1>
  <p>Scan this with the DSH Mobile app, or open <span class="mono">${escapeHtml(options.url)}/relay/pair</span> on the device and type the code.</p>
  <div class="qr">${options.qrSvg}</div>
  ${picker}
  ${noNetwork}
  <div class="code">${escapeHtml(options.code)}</div>
  <p class="caption">Expires in ${String(options.expiresInSeconds)} seconds, and works once.</p>
  ${plain}
  ${pin}
  <div class="actions">
    <form method="post" action="/relay/pair/new">
      <button class="outline" type="submit">New code</button>
    </form>
    <a class="btn outline" href="/relay/devices">Paired devices</a>
    <a class="btn outline" href="/relay/computers">Computers</a>
  </div>
  <div class="actions">
    <a class="btn ghost" href="/">Back to the harness</a>
  </div>`
	});
}
/**
* The device-facing enrolment form.
* @param options.error - message to show above the form.
* @param options.code - a code carried in the URL, prefilled.
* @returns the full HTML document.
*/
function claimPage(options) {
	return page({
		title: "Pair this device",
		body: `
  <h1>Pair this device</h1>
  <p>Enter the code shown on the machine running the harness.</p>
  ${options.error === void 0 ? "" : `<div class="notice error">${escapeHtml(options.error)}</div>`}
  <form method="post" action="/relay/pair">
    <label for="code">Pairing code</label>
    <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code"
           required value="${escapeHtml(options.code ?? "")}" ${options.code === void 0 ? "autofocus" : ""}>
    <label for="name">Device name</label>
    <input id="name" name="name" type="text" required maxlength="64" placeholder="Pixel 8"
           ${options.code === void 0 ? "" : "autofocus"}>
    <button class="primary" type="submit">Pair</button>
  </form>`
	});
}
/**
* Confirmation after a device enrols, carrying the token exactly once.
* @param options - the minted credential and the addresses it works from.
* @returns the full HTML document.
*/
function pairedPage(options) {
	const grant = options.granted ? `<div class="notice tip">This device's network address is now accepted for a limited time, so DSH Mobile 0.5.0 —
       which cannot send a credential of its own — can connect. It is not a substitute for the token: it stops working
       when the address changes, and it never reaches the harness settings or credentials.</div>` : "";
	const plain = options.plainUrl === void 0 ? "" : `<p class="caption">In DSH Mobile, connect to <span class="mono">${escapeHtml(options.plainUrl)}</span>.</p>`;
	return page({
		wide: true,
		title: "Device paired",
		body: `
  <h1>Paired</h1>
  <p><strong>${escapeHtml(options.deviceName)}</strong> is enrolled. Its token is shown once and never again — a client
     that supports it sends this as <span class="mono">Authorization: Bearer &lt;token&gt;</span>.</p>
  <div class="notice tip mono" style="word-break: break-all">${escapeHtml(options.token)}</div>
  ${grant}
  ${plain}
  <div class="actions">
    <a class="btn primary" href="/">Open the harness</a>
    <a class="btn outline" href="/relay/devices">Paired devices</a>
  </div>`
	});
}
/**
* The device list, with revocation.
* @param options - the enrolled devices and the relay's current posture.
* @returns the full HTML document.
*/
function devicesPage(options) {
	const rows = options.devices.length === 0 ? "<p class=\"caption\">Nothing paired yet.</p>" : options.devices.map((device) => `
    <div class="row">
      <div class="meta">
        <span class="name">${escapeHtml(device.name)} <span class="mono">${escapeHtml(shortId(device.id))}</span></span>
        <span class="sub">paired ${escapeHtml(since(device.createdAt, options.now))} &middot; last seen ${escapeHtml(since(device.lastSeenAt, options.now))}${device.lastAddress === void 0 ? "" : ` &middot; ${escapeHtml(device.lastAddress)}`}</span>
      </div>
      <div class="end">
        <span class="dot ${device.lastSeenAt === void 0 ? "off" : "ok"}"></span>
        <form method="post" action="/relay/devices/revoke">
          <input type="hidden" name="deviceId" value="${escapeHtml(device.id)}">
          <button class="outline sm" type="submit">Revoke</button>
        </form>
      </div>
    </div>`).join("");
	const pin = options.fingerprint === void 0 ? "" : `<p class="caption fingerprint">Pin <span class="mono">${escapeHtml(options.fingerprint)}</span></p>`;
	const plain = options.plainUrl === void 0 ? "" : `<div class="row"><div class="meta"><span class="name">Plain listener</span>
       <span class="sub">${escapeHtml(options.plainUrl)} &middot; compatibility clients only</span></div>
       <span class="dot ok"></span></div>`;
	return page({
		wide: true,
		title: "Paired devices",
		body: `
  <h1>Paired devices</h1>
  <div class="rows">
    <div class="row">
      <div class="meta">
        <span class="name">Relay</span>
        <span class="sub">${escapeHtml(options.url)} &middot; TLS ${escapeHtml(options.tlsMode)}</span>
      </div>
      <span class="dot ok"></span>
    </div>
    ${plain}
  </div>
  ${pin}
  <div class="rows">${rows}</div>
  <div class="row">
    <div class="meta">
      <span class="name">Password sign-in</span>
      <span class="sub">${options.hasPassword ? "set" : "not set — nobody can sign in from the network"}</span>
    </div>
    <span class="dot ${options.hasPassword ? "ok" : "off"}"></span>
  </div>
  <div class="actions">
    <form method="post" action="/relay/pair/new">
      <button class="primary" type="submit">Pair a new device</button>
    </form>
    <a class="btn outline" href="/relay/computers">Computers</a>
  </div>
  <div class="actions">
    <a class="btn outline" href="/relay/password">${options.hasPassword ? "Change the password" : "Set a password"}</a>
    <form method="post" action="/relay/signout-everywhere">
      <button class="outline" type="submit">Sign out everywhere</button>
    </form>
  </div>
  <p class="caption">Signing out everywhere rotates the signing key: every paired device and every browser session stops working at once.</p>
  <div class="actions">
    <a class="btn ghost" href="/">Back to the harness</a>
  </div>`
	});
}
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
function computersPage(options) {
	const notices = [
		options.error === void 0 ? "" : `<div class="notice error">${escapeHtml(options.error)}</div>`,
		options.linked === true ? "<div class=\"notice tip\">Linked. The other computer records this one too, so both lists show the pair.</div>" : "",
		options.unlinked === true ? "<div class=\"notice tip\">Unlinked. The other computer sees the link stop working on its next call.</div>" : "",
		options.navigable ? "" : "<div class=\"notice warn\">Open a linked computer from a browser at this PC's own relay address, not from the harness window: the window cannot load another computer's self-signed certificate, and a failed navigation there takes the app down. Linking itself works here.</div>",
		options.enabled && options.fingerprint !== void 0 && options.origins.length === 0 ? "<div class=\"notice warn\">No network address was found, so this PC has no handoff address to offer the other computer. Connect this PC to the network the other computer is on, then reload this page.</div>" : "",
		options.enabled ? "" : "<div class=\"notice warn\">Linking computers is turned off in this relay's settings. Turn on <strong>Link with other computers</strong> under Plugins → dsh-relay → Configure.</div>"
	].join("\n  ");
	const addresses = options.origins.length === 0 ? "<span class=\"sub\">No network address was found.</span>" : options.origins.map((entry) => `<span class="sub mono">${escapeHtml(entry.origin)}</span> <span class="sub">${escapeHtml(entry.label)}</span>`).join("<br>");
	const pin = options.fingerprint === void 0 ? "<div class=\"notice warn\">This relay is serving plaintext. Linking another PC needs TLS on both sides, so it cannot start here.</div>" : `<p class="caption fingerprint">Certificate pin (SHA-256/SPKI)<br><span class="mono">${escapeHtml(options.fingerprint)}</span></p>`;
	const originOptions = options.origins.map((entry) => `<option value="${escapeHtml(entry.origin)}">${escapeHtml(entry.label)}</option>`).join("\n        ");
	const connectForm = options.enabled && options.origins.length > 0 && options.fingerprint !== void 0 ? `<h2>Connect to another PC</h2>
  <p>On the other PC, open its <strong>Pair a device</strong> page. It shows the code and pin this form asks for.</p>
  <form method="post" action="/relay/computers/connect">
    <label for="selfUrl">This PC's address the other PC will use</label>
    <select id="selfUrl" name="selfUrl" autocomplete="off">
        ${originOptions}
    </select>
    <label for="url">The other PC's relay address</label>
    <input id="url" name="url" type="url" inputmode="url" required placeholder="https://192.168.1.10:3443">
    <label for="code">Pairing code</label>
    <input id="code" name="code" type="text" inputmode="numeric" autocomplete="one-time-code" required>
    <label for="pin">Certificate pin (optional)</label>
    <input id="pin" name="pin" type="text" autocomplete="off" placeholder="The other PC's pairing page shows it">
    <button class="primary" type="submit">Connect</button>
  </form>
  <p class="caption">The pin is optional but recommended: it proves the certificate before the code is spent. Without it, the first certificate seen is recorded and checked on every later call.</p>` : "";
	const linked = options.peers.length === 0 ? "<p class=\"caption\">No computers linked yet.</p>" : options.peers.map(({ peer, online }) => `
    <div class="row">
      <div class="meta">
        <span class="name">${escapeHtml(peer.name)} <span class="mono">${escapeHtml(peer.linkId.slice(-4))}</span></span>
        <span class="sub mono">${escapeHtml(peer.url)}</span>
        <span class="sub">${online ? "reachable" : "not answering"} &middot; last seen ${escapeHtml(since(peer.lastSeenAt, options.now))}</span>
      </div>
      <div class="end">
        <span class="dot ${online ? "ok" : "off"}"></span>
        ${online && options.navigable ? `<form method="post" action="/relay/computers/open">
          <input type="hidden" name="peerId" value="${escapeHtml(peer.id)}">
          <button class="primary sm" type="submit">Open</button>
        </form>` : "<button class=\"primary sm\" type=\"button\" disabled>Open</button>"}
        <form method="post" action="/relay/computers/unlink">
          <input type="hidden" name="peerId" value="${escapeHtml(peer.id)}">
          <button class="outline sm" type="submit">Unlink</button>
        </form>
      </div>
    </div>`).join("");
	return page({
		wide: true,
		title: "Computers",
		body: `
  <h1>Computers</h1>
  <p>This PC shares its harness through this relay. Linking another PC lets this browser open that PC's harness in one click, and lets its operator open this one.</p>
  ${notices}
  <div class="rows">
    <div class="row">
      <div class="meta">
        <span class="name">${escapeHtml(options.name)}</span>
        <span class="sub">this computer &middot; TLS ${escapeHtml(options.tlsMode)}</span>
      </div>
      <span class="dot ok"></span>
    </div>
    <div class="row">
      <div class="meta">
        <span class="name">Reachable at</span>
        ${addresses}
      </div>
    </div>
    <div class="row">
      <div class="meta">
        <span class="name">Password sign-in</span>
        <span class="sub">${options.hasPassword ? "set" : "not set — nobody can sign in from the network"}</span>
      </div>
      <span class="dot ${options.hasPassword ? "ok" : "off"}"></span>
    </div>
    <div class="row">
      <div class="meta">
        <span class="name">Paired devices</span>
        <span class="sub">${String(options.deviceCount)} ${options.deviceCount === 1 ? "device" : "devices"}</span>
      </div>
      <a class="btn outline sm" href="/relay/devices">Manage</a>
    </div>
  </div>
  ${pin}
  ${connectForm}
  <h2>Linked computers</h2>
  <div class="rows">${linked}</div>
  <div class="actions">
    <a class="btn outline" href="/relay/pair">Pair a device</a>
    <a class="btn outline" href="/relay/password">${options.hasPassword ? "Change the password" : "Set a password"}</a>
  </div>
  <div class="actions">
    <a class="btn ghost" href="/">Back to the harness</a>
  </div>
  <p class="caption">Opening a linked computer leaves this relay and shows its harness on its own address; the browser may warn once about its self-signed certificate. Unlinking on either computer ends the pair's calls.</p>`
	});
}
/**
* The last step of the open handoff: the session cookie is already set, and a
* same-origin refresh carries it to the harness. A cross-site redirect would
* not, because the cookie is SameSite=Strict.
* @param peerName - the computer that was opened.
* @returns the full HTML document.
*/
function handoffPage(peerName$1) {
	return page({
		title: "Opening",
		refresh: "/",
		body: `
  <h1>Opening ${escapeHtml(peerName$1)}</h1>
  <p>Signed in to the other computer's relay. If the page does not move on its own, use the button below.</p>
  <div class="actions">
    <a class="btn primary" href="/">Open the harness</a>
  </div>
  <p class="caption">This handoff link works once. Opening it again asks for a new one.</p>`
	});
}
/**
* A standalone message, used for errors and confirmations.
* @param options.title - the heading and document title.
* @param options.message - body copy.
* @param options.kind - which notice styling to use.
* @returns the full HTML document.
*/
function messagePage(options) {
	return page({
		title: options.title,
		body: `
  <h1>${escapeHtml(options.title)}</h1>
  <div class="notice ${options.kind ?? "tip"}">${escapeHtml(options.message)}</div>
  <div class="actions">
    <a class="btn outline" href="/">Back</a>
  </div>`
	});
}

//#endregion
//#region lib/types/routes.js
/** Prefix owning every route in this module. */
const RELAY_PREFIX = "/relay";
/** Longest landing path a session handoff accepts; anything longer lands on the root. */
const MAX_NEXT_LENGTH = 2048;
/**
* Where a session handoff lands, confined to this origin.
*
* It ends up in a `Location` header, so anything outside printable ASCII is
* refused outright rather than escaped: a control character there is a header
* injection, and no harness route needs one.
* @param requested - the `next` the app asked for, if any.
* @returns a same-origin absolute path, defaulting to the root.
*/
function landingPath(requested) {
	if (requested === void 0 || requested.length > MAX_NEXT_LENGTH) return "/";
	if (!/^[\x21-\x7e]*$/.test(requested)) return "/";
	return safeNextPath(requested);
}
/** Whether this identity may issue invitations and manage devices. */
function isOperator(identity) {
	return identity.credential === "loopback" || identity.credential === "session";
}
/** Whether this identity may see the harness at all. */
function isAuthenticated(identity) {
	return identity.credential !== "none";
}
/**
* The context the linking handlers work from.
* @param context - this request's route context.
* @returns the same facts, narrowed to what computer linking needs.
*/
function computersContextOf(context) {
	return {
		auth: context.auth,
		config: context.config,
		origin: context.origin,
		fingerprint: context.fingerprint,
		address: context.address,
		now: context.now
	};
}
/**
* Render the Computers page from live state, probing each link as it does.
* @param context - this request's route context.
* @param extra - an error to show, or which confirmation was just completed.
* @returns the document.
*/
async function renderComputers(context, extra) {
	const peers = await listPeers(computersContextOf(context));
	const origins = pairingOriginOptions(context.origin, context.pairingAddresses()).filter((entry) => !isLoopbackOrigin(entry.origin));
	return computersPage({
		name: peerName(),
		now: context.now,
		origins,
		fingerprint: context.fingerprint,
		tlsMode: context.config.tls,
		hasPassword: context.auth.hasPassword,
		deviceCount: context.auth.devices.length,
		peers,
		enabled: context.config.peersEnabled,
		navigable: context.secure,
		...extra
	});
}
/**
* Refuse a request, in whichever representation the caller asked for.
* @param req - the inbound request, read for its Accept header.
* @param res - the response to write.
* @param message - the reason, safe to show a client.
*/
function refuse(req, res, message) {
	if (wantsJson(req)) {
		sendJson(res, 403, {
			error: "forbidden",
			message
		});
		return;
	}
	sendHtml(res, 403, messagePage({
		title: "Not allowed",
		message,
		kind: "error"
	}));
}
/**
* Render the QR carrying an invitation.
* @param context - the relay's origins and certificate identity.
* @param code - the live invitation.
* @param selected - the origin the QR should name: one a phone can reach.
* @param options - every reachable origin, selected first, for clients that
* support failover.
* @returns the QR as inline SVG.
*/
async function renderQr(context, code, selected, options) {
	const urls = options.map((entry) => entry.origin);
	const payload = pairingPayload({
		url: selected,
		urls: urls.length > 1 ? urls : void 0,
		plainUrl: context.plainOrigin,
		fingerprint: context.fingerprint,
		code
	});
	return QRCode.toString(JSON.stringify(payload), {
		type: "svg",
		margin: 0,
		errorCorrectionLevel: "M",
		color: {
			dark: "#0f1115",
			light: "#ffffff"
		}
	});
}
/**
* Handle one `/relay` request.
* @param req - the inbound request.
* @param res - the response, owned entirely by this call.
* @param url - the parsed request URL.
* @param context - the relay's live state for this request.
* @returns resolution once the response is finished.
*/
async function handleRelayRoute(req, res, url, context) {
	const { auth, config, identity, now } = context;
	const path = url.pathname;
	const method = req.method ?? "GET";
	if (path === "/relay/health" && (method === "GET" || method === "HEAD")) {
		sendJson(res, 200, {
			service: "dsh-relay",
			ok: true
		});
		return;
	}
	if (path === "/relay/login" && method === "GET") {
		if (!auth.hasPassword && isOperator(identity)) {
			sendRedirect(res, "/relay/password");
			return;
		}
		if (isAuthenticated(identity)) {
			sendRedirect(res, safeNextPath(url.searchParams.get("next")));
			return;
		}
		if (!auth.hasPassword) {
			refuse(req, res, "No password is set yet. Set one from the machine running the harness first.");
			return;
		}
		sendHtml(res, 200, loginPage({ next: safeNextPath(url.searchParams.get("next")) }));
		return;
	}
	if (path === "/relay/password" && method === "GET") {
		if (auth.hasPassword ? !isOperator(identity) : identity.credential !== "loopback") {
			refuse(req, res, "Set the password from the machine running the harness.");
			return;
		}
		sendHtml(res, 200, passwordPage({
			hasPassword: auth.hasPassword,
			next: safeNextPath(url.searchParams.get("next"))
		}));
		return;
	}
	if (path === "/relay/password" && method === "POST") {
		if (auth.hasPassword ? !isOperator(identity) : identity.credential !== "loopback") {
			refuse(req, res, "Set the password from the machine running the harness.");
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		const password = fields.password ?? "";
		const next = safeNextPath(fields.next ?? "/relay/devices");
		const reject = (message) => {
			sendHtml(res, 400, passwordPage({
				hasPassword: auth.hasPassword,
				error: message,
				next
			}));
		};
		if (password.length < 10) {
			reject("Use at least 10 characters.");
			return;
		}
		if (fields.confirm !== void 0 && fields.confirm !== password) {
			reject("The two passwords do not match.");
			return;
		}
		await auth.setPassword(password);
		if (wantsJson(req)) {
			sendJson(res, 200, { ok: true });
			return;
		}
		sendRedirect(res, next);
		return;
	}
	if (path === "/relay/login" && method === "POST") {
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		const next = safeNextPath(fields.next ?? "/");
		const outcome = await auth.signIn(fields.password ?? "", context.address, now);
		if (outcome === "no-password") {
			refuse(req, res, "No password is set yet.");
			return;
		}
		if (outcome === "locked-out") {
			sendHtml(res, 429, loginPage({
				error: "Too many attempts. Try again later.",
				next
			}), { "retry-after": String(Math.ceil(config.lockoutMs / 1e3)) });
			return;
		}
		if (outcome === "bad-password") {
			sendHtml(res, 403, loginPage({
				error: "That password did not match.",
				next
			}));
			return;
		}
		const cookie = sessionCookie({
			name: SESSION_COOKIE,
			value: outcome.cookie,
			maxAgeSeconds: Math.floor(config.sessionTtlMs / 1e3),
			secure: context.secure
		});
		if (wantsJson(req)) {
			sendJson(res, 200, { expiresAt: outcome.expiresAt }, { "set-cookie": cookie });
			return;
		}
		sendRedirect(res, next, { "set-cookie": cookie });
		return;
	}
	if (path === "/relay/logout" && method === "POST") {
		const cookie = sessionCookie({
			name: SESSION_COOKIE,
			value: "",
			maxAgeSeconds: 0,
			secure: context.secure
		});
		sendRedirect(res, "/relay/login", { "set-cookie": cookie });
		return;
	}
	if (path === "/relay/pair/new" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Pairing codes are issued from the machine running the harness.");
			return;
		}
		auth.pairing.issue(config.pairingCodeLength, config.pairingWindowMs, now);
		sendRedirect(res, "/relay/pair");
		return;
	}
	if (path === "/relay/pair" && method === "GET") {
		if (isOperator(identity)) {
			const code = auth.pairing.peek(now) ?? auth.pairing.issue(config.pairingCodeLength, config.pairingWindowMs, now);
			const options = pairingOriginOptions(context.origin, context.pairingAddresses());
			const requested = url.searchParams.get("origin");
			const selected = requested !== null && options.some((option) => option.origin === requested) ? requested : options[0]?.origin ?? context.origin;
			sendHtml(res, 200, pairPage({
				qrSvg: await renderQr(context, code, selected, options),
				code: code.code,
				expiresInSeconds: Math.max(0, Math.round((code.expiresAt - now) / 1e3)),
				url: selected,
				origins: options.length > 1 ? options : void 0,
				loopbackOnly: isLoopbackOrigin(selected),
				plainUrl: context.plainOrigin,
				fingerprint: context.fingerprint
			}));
			return;
		}
		sendHtml(res, 200, claimPage({ code: url.searchParams.get("code") ?? void 0 }));
		return;
	}
	if (path === "/relay/pair" && method === "POST") {
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		const paired = await auth.pair({
			code: fields.code ?? "",
			name: fields.name ?? fields.deviceName ?? "device",
			address: context.address
		}, now);
		if (paired === "locked-out") {
			const until = auth.lockedUntil(context.address, now) ?? now + config.lockoutMs;
			const retryAfter = String(Math.max(1, Math.ceil((until - now) / 1e3)));
			if (wantsJson(req)) {
				sendJson(res, 429, {
					error: "rate-limited",
					message: "Too many attempts. Try again later."
				}, { "retry-after": retryAfter });
				return;
			}
			sendHtml(res, 429, claimPage({ error: "Too many attempts from this device. Try again later." }), { "retry-after": retryAfter });
			return;
		}
		if (paired === void 0) {
			if (wantsJson(req)) {
				sendJson(res, 403, {
					error: "pairing-failed",
					message: "That code is not valid."
				});
				return;
			}
			sendHtml(res, 403, claimPage({ error: "That code is not valid, has expired, or was already used." }));
			return;
		}
		const granted = context.config.compat.addressGrants && auth.identify({
			headers: {},
			address: context.address,
			local: false
		}, now).credential === "address-grant";
		if (wantsJson(req)) {
			sendJson(res, 200, {
				deviceId: paired.device.id,
				token: paired.token,
				expiresAt: paired.device.expiresAt,
				...context.fingerprint !== void 0 && { fingerprint: context.fingerprint }
			});
			return;
		}
		const cookie = sessionCookie({
			name: SESSION_COOKIE,
			value: "",
			maxAgeSeconds: 0,
			secure: context.secure
		});
		sendHtml(res, 200, pairedPage({
			deviceName: paired.device.name,
			token: paired.token,
			granted,
			plainUrl: context.plainOrigin
		}), { "set-cookie": cookie });
		return;
	}
	if (path === "/relay/devices" && method === "GET") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to manage devices.");
			return;
		}
		sendHtml(res, 200, devicesPage({
			devices: auth.devices,
			now,
			tlsMode: config.tls,
			hasPassword: auth.hasPassword,
			fingerprint: context.fingerprint,
			url: context.origin,
			plainUrl: context.plainOrigin
		}));
		return;
	}
	if (path === "/relay/devices/revoke" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to manage devices.");
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		await auth.revoke(fields.deviceId ?? "", now);
		sendRedirect(res, "/relay/devices");
		return;
	}
	if (path === "/relay/signout-everywhere" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to manage devices.");
			return;
		}
		await auth.signOutEverywhere();
		const cookie = sessionCookie({
			name: SESSION_COOKIE,
			value: "",
			maxAgeSeconds: 0,
			secure: context.secure
		});
		sendRedirect(res, "/relay/login", { "set-cookie": cookie });
		return;
	}
	if (path === "/relay/session/open" && method === "POST") {
		if (identity.credential !== "device" || identity.deviceId === void 0) {
			sendJson(res, 403, {
				error: "forbidden",
				message: "present this device's bearer token to open a session"
			});
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			sendJson(res, 413, {
				error: "too-large",
				message: "Request too large."
			});
			return;
		}
		const opened = auth.openDeviceSession(identity.deviceId, landingPath(parseFields(req, body).next), now);
		if (opened === void 0) {
			sendJson(res, 403, {
				error: "forbidden",
				message: "this device is no longer paired"
			});
			return;
		}
		const enterPath = `/relay/session/enter?code=${encodeURIComponent(opened.code)}`;
		sendJson(res, 200, {
			code: opened.code,
			path: enterPath,
			url: `${context.origin}${enterPath}`,
			expiresAt: opened.expiresAt
		});
		return;
	}
	if (path === "/relay/session/enter" && method === "GET") {
		const entered = auth.enterDeviceSession(url.searchParams.get("code") ?? "", now);
		if (entered === void 0) {
			const message = "That handoff code was already used, has expired, or its device is no longer paired. Open it again from the app.";
			if (wantsJson(req)) {
				sendJson(res, 403, {
					error: "handoff-failed",
					message
				}, { "referrer-policy": "no-referrer" });
				return;
			}
			sendHtml(res, 403, messagePage({
				title: "Handoff not accepted",
				message,
				kind: "error"
			}), { "referrer-policy": "no-referrer" });
			return;
		}
		const cookie = sessionCookie({
			name: DEVICE_COOKIE,
			value: entered.cookie,
			maxAgeSeconds: Math.max(1, Math.floor((entered.expiresAt - now) / 1e3)),
			secure: context.secure
		});
		sendRedirect(res, entered.next, {
			"set-cookie": cookie,
			"referrer-policy": "no-referrer"
		});
		return;
	}
	if (path === "/relay/computers" && method === "GET") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to manage computers.");
			return;
		}
		sendHtml(res, 200, await renderComputers(context, {
			linked: url.searchParams.get("linked") === "1",
			unlinked: url.searchParams.get("unlinked") === "1"
		}));
		return;
	}
	if (path === "/relay/computers/connect" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to link another computer.");
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		const result = await connectToPeer(computersContextOf(context), {
			url: fields.url ?? "",
			code: fields.code ?? "",
			selfUrl: fields.selfUrl ?? "",
			pin: fields.pin
		});
		if (!result.ok) {
			sendHtml(res, 400, await renderComputers(context, { error: result.error }));
			return;
		}
		sendRedirect(res, "/relay/computers?linked=1");
		return;
	}
	if (path === "/relay/computers/open" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to open another computer.");
			return;
		}
		if (!context.secure) {
			sendHtml(res, 400, await renderComputers(context, { error: "Open from a browser at this PC's relay address. The harness window cannot load another computer's self-signed certificate." }));
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		const result = await requestOpen(computersContextOf(context), fields.peerId ?? "");
		if ("error" in result) {
			sendHtml(res, 400, await renderComputers(context, { error: result.error }));
			return;
		}
		sendRedirect(res, result.url);
		return;
	}
	if (path === "/relay/computers/unlink" && method === "POST") {
		if (!isOperator(identity)) {
			refuse(req, res, "Sign in to unlink a computer.");
			return;
		}
		const body = await readBody(req);
		if (body === void 0) {
			refuse(req, res, "Request too large.");
			return;
		}
		const fields = parseFields(req, body);
		if (!await auth.removePeer(fields.peerId ?? "")) {
			sendHtml(res, 400, await renderComputers(context, { error: "That computer is not linked." }));
			return;
		}
		sendRedirect(res, "/relay/computers?unlinked=1");
		return;
	}
	if (path === "/relay/link" && method === "POST") {
		const body = await readBody(req);
		if (body === void 0) {
			sendJson(res, 413, {
				error: "too-large",
				message: "Request too large."
			});
			return;
		}
		const answer = await acceptLink(computersContextOf(context), parseFields(req, body));
		sendJson(res, answer.status, answer.body);
		return;
	}
	if (path === "/relay/peer/status" && method === "GET") {
		if (!config.peersEnabled) {
			sendJson(res, 404, { error: "not-found" });
			return;
		}
		const peer = auth.identifyPeer(req.headers);
		if (peer === void 0) {
			sendJson(res, 403, {
				error: "forbidden",
				message: "link token not accepted"
			});
			return;
		}
		await auth.touchPeer(peer.id, context.address, now);
		sendJson(res, 200, {
			ok: true,
			service: "dsh-relay",
			name: peerName()
		});
		return;
	}
	if (path === "/relay/peer/open" && method === "POST") {
		if (!config.peersEnabled) {
			sendJson(res, 404, { error: "not-found" });
			return;
		}
		const peer = auth.identifyPeer(req.headers);
		if (peer === void 0) {
			sendJson(res, 403, {
				error: "forbidden",
				message: "link token not accepted"
			});
			return;
		}
		await auth.touchPeer(peer.id, context.address, now);
		const nonce = openNonces.issue(peer.id, now);
		sendJson(res, 200, { url: `${context.origin}/relay/peer/enter?nonce=${encodeURIComponent(nonce)}` });
		return;
	}
	if (path === "/relay/peer/enter" && method === "GET") {
		if (!config.peersEnabled) {
			sendJson(res, 404, { error: "not-found" });
			return;
		}
		const nonce = url.searchParams.get("nonce") ?? "";
		const peerId = openNonces.consume(nonce, now);
		const peer = peerId === void 0 ? void 0 : auth.peers.find((entry) => entry.id === peerId);
		if (peer === void 0) {
			sendHtml(res, 403, messagePage({
				title: "Link not accepted",
				message: "That handoff link was already used, has expired, or the link was removed. Open the computer again from the other PC.",
				kind: "error"
			}));
			return;
		}
		const cookie = sessionCookie({
			name: SESSION_COOKIE,
			value: auth.sessionGrant(now).cookie,
			maxAgeSeconds: Math.floor(config.sessionTtlMs / 1e3),
			secure: context.secure
		});
		auth.touchPeer(peer.id, context.address, now);
		sendHtml(res, 200, handoffPage(peer.name), {
			"set-cookie": cookie,
			"referrer-policy": "no-referrer"
		});
		return;
	}
	if (wantsJson(req)) {
		sendJson(res, 404, { error: "not-found" });
		return;
	}
	sendHtml(res, 404, messagePage({
		title: "Not found",
		message: "No such relay endpoint.",
		kind: "error"
	}));
}

//#endregion
//#region lib/types/server.js
/** The primary listener: every credential class, every relay route. */
const PRIMARY_POLICY = (secure) => ({
	secure,
	accepts: new Set([
		"loopback",
		"session",
		"device",
		"device-session",
		"address-grant"
	]),
	servesRelayRoutes: true
});
/**
* The plain-HTTP compatibility listener.
*
* It exists for one client — DSH Mobile 0.5.0, which hardcodes `http://` and
* cannot reach a TLS listener at all. It therefore accepts only the credential
* classes that client can actually carry, refuses browser sessions of either
* kind (a session cookie must never cross an unencrypted hop, and a device's
* WebView session is minted on the primary listener), and serves no relay
* routes except the liveness probe: pairing happens over the primary listener
* or on loopback, where the minted token is not readable off the wire.
*/
const COMPAT_POLICY = {
	secure: false,
	accepts: new Set([
		"loopback",
		"device",
		"address-grant"
	]),
	servesRelayRoutes: false
};
/** Path prefixes a write method may address without being named in config. */
const WRITE_PREFIXES = ["/api/", "/api?"];
/** Paths a write method may address exactly. */
const WRITE_PATHS = new Set(["/api"]);
/**
* Whether a write request may be proxied at all.
*
* Reads pass freely — that is the single-page application, its bundles, and
* its assets. Writes are scoped, because the harness's Connection carrier lets
* any plugin register an RPC channel of its own under a path this relay has
* never heard of, and several of them are declared loopback-only. Rewriting
* `Host` would promote every such channel to network-reachable; refusing an
* unrecognized write path keeps that promotion to the one channel this relay
* actually reasons about.
* @param pathname - the request pathname.
* @param extra - operator-declared additional prefixes.
* @returns true when the write may proceed.
*/
function writeAllowed(pathname, extra) {
	if (WRITE_PATHS.has(pathname)) return true;
	if (WRITE_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return true;
	return extra.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}
/** Whether a browser asked for a document, and so should be redirected rather than refused. */
function wantsDocument(req) {
	return (req.headers.accept ?? "").includes("text/html");
}
/** The origin a client used to reach this listener. */
function originOf(req, secure) {
	const host = typeof req.headers.host === "string" ? req.headers.host : "localhost";
	return `${secure ? "https" : "http"}://${host}`;
}
/**
* The plain listener's origin, as this client would reach it.
* @param req - the inbound request, read for the host it addressed.
* @param plainPort - the compatibility listener's port, when one is running.
* @returns the origin, or undefined when no plain listener exists.
*/
function plainOriginOf(req, plainPort) {
	if (plainPort === void 0) return void 0;
	return `http://${(typeof req.headers.host === "string" ? req.headers.host : "localhost").replace(/:\d+$/, "")}:${String(plainPort)}`;
}
/**
* Serve one request, in the order the module comment describes.
* @param req - the inbound request.
* @param res - the response, owned entirely by this call.
* @param runtime - the relay's live state.
* @param policy - what this listener accepts.
* @param authorities - the authorities this relay answers to.
* @returns resolution once the response is finished.
*/
async function serve(req, res, runtime, policy, authorities) {
	const now = Date.now();
	const address = normalizeAddress(req.socket.remoteAddress);
	const local = isLoopbackHostname(address === "" ? "x" : address);
	if ((!local || isForwarded(req.headers)) && runtime.auth.exceedsRate(address, now)) {
		res.writeHead(429, {
			"content-type": "text/plain; charset=utf-8",
			"retry-after": "60"
		});
		res.end("too many requests");
		return;
	}
	const rejection = checkFence({
		headers: req.headers,
		method: req.method,
		directLoopbackPeer: local && !isForwarded(req.headers)
	}, authorities);
	if (rejection !== void 0) {
		const named = rejection === "untrusted-host" ? `${rejection} (Host: ${String(req.headers.host ?? "")}; add it to publicHostnames)` : rejection;
		runtime.log(`refused ${req.method ?? "GET"} ${req.url ?? "/"} from ${address}: ${named}`);
		res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
		res.end("forbidden");
		return;
	}
	let url;
	try {
		url = new URL(req.url ?? "/", "http://relay.invalid");
	} catch {
		res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
		res.end("bad request");
		return;
	}
	const identity = classify(runtime.auth, req, address, local, policy, now);
	if (url.pathname === RELAY_PREFIX || url.pathname.startsWith(`${RELAY_PREFIX}/`)) {
		if (!policy.servesRelayRoutes && url.pathname !== "/relay/health") {
			res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
			res.end("not found");
			return;
		}
		await handleRelayRoute(req, res, url, {
			auth: runtime.auth,
			config: runtime.config,
			identity,
			address,
			origin: originOf(req, policy.secure),
			pairingAddresses: runtime.pairingAddresses ?? (() => []),
			plainOrigin: plainOriginOf(req, runtime.plainPort),
			fingerprint: runtime.fingerprint,
			secure: policy.secure,
			now
		});
		return;
	}
	const method = req.method ?? "GET";
	if (!(method === "GET" || method === "HEAD" || method === "OPTIONS") && !writeAllowed(url.pathname, runtime.config.extraProxyPaths)) {
		runtime.log(`refused ${method} ${url.pathname}: not a proxied write path`);
		res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
		res.end("not found");
		return;
	}
	if (!isAuthenticated(identity)) {
		if (wantsDocument(req) && policy.servesRelayRoutes) {
			sendRedirect(res, `/relay/login?next=${encodeURIComponent(url.pathname + url.search)}`);
			return;
		}
		if ((req.headers.accept ?? "").includes("application/json") || url.pathname.startsWith("/api")) {
			sendJson(res, 403, {
				error: "forbidden",
				message: "pair this device with the relay first"
			});
			return;
		}
		sendHtml(res, 403, messagePage({
			title: "Not signed in",
			message: "Pair this device with the relay, or sign in, before reaching the harness.",
			kind: "error"
		}));
		return;
	}
	if (isPinnedMethod(url.pathname, identity.privileged)) {
		const scoped = scopedSettingsMethod(url.pathname);
		if (scoped !== void 0 && runtime.config.uiSyncSettings && reachesScopedSettings(identity)) {
			if (identity.deviceId !== void 0) touchDevice(runtime, identity.deviceId, address, now);
			await serveScopedSettings(req, res, scoped, runtime.target, runtime.log);
			return;
		}
		runtime.log(`refused ${url.pathname} for ${identity.credential}: privileged method`);
		sendJson(res, 403, {
			error: "forbidden",
			message: "this method is served only to the machine running the harness"
		});
		return;
	}
	if (identity.deviceId !== void 0) touchDevice(runtime, identity.deviceId, address, now);
	await forward(req, res, runtime.target);
}
/**
* Record a device's address and last-seen time without holding the request.
*
* The write is fire-and-forget, so its failure must be caught here: a full
* disk, or a store already closed by a reload or shutdown that raced a fast
* answer, would otherwise surface as an unhandled rejection, which Node
* treats as fatal. Losing one last-seen stamp is harmless; the next request
* writes it again.
* @param runtime - the relay runtime.
* @param deviceId - the device that made the request.
* @param address - normalized source address.
* @param now - current epoch millis.
*/
function touchDevice(runtime, deviceId, address, now) {
	runtime.auth.touch(deviceId, address, now).catch((error) => {
		runtime.log(`could not record device ${deviceId} as seen: ${String(error)}`);
	});
}
/**
* Whether an identity held off the pinned set may still make the
* namespace-scoped settings calls.
*
* Every credential that proves a person or a paired device does. An address
* grant does not: it is not authentication, and the docs promise it never
* reaches settings whatever the configuration says.
* @param identity - the request's verdict.
* @returns true when the scoped calls are open to it.
*/
function reachesScopedSettings(identity) {
	return identity.credential === "session" || identity.credential === "device" || identity.credential === "device-session";
}
/**
* Which revocation closes a socket this identity opens.
* @param identity - the upgrade's verdict.
* @returns the device id, `password` for a sign-in, or undefined for the operator at the machine.
*/
function socketOwner(identity) {
	if (identity.credential === "loopback") return void 0;
	return identity.deviceId ?? "password";
}
/**
* Classify a request under one listener's policy.
* @param auth - the authenticator.
* @param req - the inbound request.
* @param address - normalized source address.
* @param local - whether the peer is loopback.
* @param policy - what this listener accepts.
* @param now - current epoch millis.
* @returns the identity, downgraded to `none` when the listener refuses that class.
*/
function classify(auth, req, address, local, policy, now) {
	const identity = auth.identify({
		headers: req.headers,
		address,
		local
	}, now);
	if (!policy.accepts.has(identity.credential)) return {
		credential: "none",
		privileged: false
	};
	return identity;
}
/**
* Handle one upgrade request.
*
* The mobile client opens both downlinks concurrently and gives them 3000 ms
* together before it abandons the connection generation, so this path does no
* I/O of its own: the fence reads headers, and the credential check is one
* HMAC against in-memory state.
* @param req - the upgrade request.
* @param socket - the client socket.
* @param head - bytes already read past the handshake.
* @param runtime - the relay's live state.
* @param policy - what this listener accepts.
* @param authorities - the authorities this relay answers to.
* @param ledger - registry the established sockets join.
*/
function serveUpgrade(req, socket, head, runtime, policy, authorities, ledger) {
	const now = Date.now();
	const address = normalizeAddress(req.socket.remoteAddress);
	const local = isLoopbackHostname(address === "" ? "x" : address);
	if (checkFence({
		headers: req.headers,
		method: req.method,
		directLoopbackPeer: local && !isForwarded(req.headers)
	}, authorities) !== void 0) {
		rejectUpgrade(socket, 403, "Forbidden");
		return;
	}
	const identity = classify(runtime.auth, req, address, local, policy, now);
	if (!isAuthenticated(identity)) {
		rejectUpgrade(socket, 403, "Forbidden");
		return;
	}
	if (identity.deviceId !== void 0) touchDevice(runtime, identity.deviceId, address, now);
	forwardUpgrade(req, socket, head, runtime.target, ledger, socketOwner(identity));
}
/**
* Start one listener.
* @param options.runtime - the relay's live state.
* @param options.bind - listen address.
* @param options.port - listen port; zero requests an OS-assigned port.
* @param options.tls - certificate material, or undefined for plaintext.
* @param options.compat - run under the compatibility policy rather than the primary one.
* @param options.authorities - the authorities this relay answers to.
* @returns the running listener.
*/
async function startListener(options) {
	const policy = options.compat === true ? COMPAT_POLICY : PRIMARY_POLICY(options.tls !== void 0);
	const ledger = new SocketLedger();
	const unsubscribe = options.runtime.auth.onRevoked((revocation) => {
		ledger.destroyOwned(revocation.kind === "device" ? revocation.deviceId : void 0);
	});
	const handler = (req, res) => {
		serve(req, res, options.runtime, policy, options.authorities).catch((error) => {
			options.runtime.log(`request failed: ${String(error)}`);
			if (!res.headersSent) {
				res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
				res.end("internal error");
			} else res.destroy();
		});
	};
	const server = options.tls === void 0 ? createServer(handler) : createServer$1({
		cert: options.tls.cert,
		key: options.tls.key,
		minVersion: "TLSv1.2"
	}, handler);
	server.on("upgrade", (req, socket, head) => {
		serveUpgrade(req, socket, head, options.runtime, policy, options.authorities, ledger);
	});
	server.setTimeout(12e4);
	await new Promise((resolve$1, reject) => {
		const failed = (error) => {
			unsubscribe();
			reject(error);
		};
		server.once("error", failed);
		server.listen(options.port, options.bind, () => {
			server.removeListener("error", failed);
			resolve$1();
		});
	});
	const bound = server.address();
	return {
		port: typeof bound === "object" && bound !== null ? bound.port : options.port,
		close: async () => {
			unsubscribe();
			ledger.destroyAll();
			server.closeAllConnections();
			await new Promise((resolve$1) => {
				server.close(() => {
					resolve$1();
				});
			});
		}
	};
}

//#endregion
//#region lib/types/state.js
/**
* On-disk format version; a file stamped with anything else is refused.
*
* 2 adds `peers`: relays this machine has linked with as another computer.
* A 1 file is upgraded on open, in place, keeping devices, grants, and the
* certificate, so an install that predates computer linking keeps working.
*/
const STATE_VERSION = 2;
/** File name under the relay state directory. */
const STATE_FILE = "state.json";
/** Owner-only permissions for every file this module writes. */
const SECRET_MODE = 384;
/** A fresh state with a new signing key and nothing enrolled. */
function emptyState() {
	return {
		version: STATE_VERSION,
		signingKey: randomBytes(32).toString("base64url"),
		devices: {},
		grants: {},
		peers: {}
	};
}
/** Serialize and atomically replace the state file. */
async function writeStateFile(file, state) {
	const temp = `${file}.${randomBytes(6).toString("hex")}.tmp`;
	await writeFile(temp, `${JSON.stringify(state, null, 2)}\n`, { mode: SECRET_MODE });
	await rename(temp, file);
}
/**
* The relay's state file.
*
* Reads are synchronous against the in-memory copy loaded at open. Every
* mutation goes through {@link update}, which applies the change in memory and
* persists the whole file before resolving, so an awaited mutation is durable.
*/
var RelayStore = class RelayStore {
	file;
	#state;
	#chain = Promise.resolve();
	#closed = false;
	constructor(file, state) {
		this.file = file;
		this.#state = state;
	}
	/**
	* Load the state file, creating it when absent.
	* @param dir - the relay state directory; created with owner-only permissions.
	* @returns the open store.
	* @throws {Error} when the file exists but is unparsable or carries another format version — a
	* corrupt credential store must fail loud rather than silently reset to "no password set".
	*/
	static async open(dir) {
		await mkdir(dir, {
			recursive: true,
			mode: 448
		});
		const file = join(dir, STATE_FILE);
		let state;
		try {
			const raw = await readFile(file, "utf8");
			const parsed = JSON.parse(raw);
			if (parsed.version !== 1 && parsed.version !== STATE_VERSION) throw new Error(`dsh-relay: ${file} has format version ${String(parsed.version)}, expected ${String(STATE_VERSION)}`);
			if (typeof parsed.signingKey !== "string") throw new Error(`dsh-relay: ${file} has no signing key, so it is not a relay state file`);
			if (parsed.version === 1) {
				state = {
					version: STATE_VERSION,
					signingKey: parsed.signingKey,
					devices: parsed.devices ?? {},
					grants: parsed.grants ?? {},
					peers: {},
					...parsed.password === void 0 ? {} : { password: parsed.password },
					...parsed.certificate === void 0 ? {} : { certificate: parsed.certificate }
				};
				await writeStateFile(file, state);
			} else state = {
				version: STATE_VERSION,
				signingKey: parsed.signingKey,
				devices: parsed.devices ?? {},
				grants: parsed.grants ?? {},
				peers: parsed.peers ?? {},
				...parsed.password === void 0 ? {} : { password: parsed.password },
				...parsed.certificate === void 0 ? {} : { certificate: parsed.certificate }
			};
		} catch (error) {
			if (error.code !== "ENOENT") throw error;
			state = emptyState();
			await writeStateFile(file, state);
		}
		return new RelayStore(file, state);
	}
	/**
	* Current state, synchronously from memory.
	* @returns the live state object; treat it as read-only and mutate through {@link update}.
	*/
	get state() {
		return this.#state;
	}
	/**
	* Apply one mutation and persist the result.
	* @param mutate - synchronous transform over a draft copy of the state.
	* @returns resolution after the new state is on disk.
	*/
	async update(mutate) {
		const task = this.#chain.then(async () => {
			if (this.#closed) throw new Error("dsh-relay: state store is closed");
			const draft = structuredClone(this.#state);
			mutate(draft);
			await writeStateFile(this.file, draft);
			this.#state = draft;
		});
		this.#chain = task.then(() => void 0, () => void 0);
		return task;
	}
	/**
	* Drain queued writes and refuse further ones.
	* @returns resolution after the last queued write has landed.
	*/
	async close() {
		const drained = this.#chain;
		this.#closed = true;
		await drained;
	}
};

//#endregion
//#region lib/types/index.js
/** Stable Cordis plugin name. */
const name = "relay";
/** The harness web server this relay fronts. */
const inject = ["webServer"];
/**
* The plugin object the Cordis loader registers, and the only reason this
* module has a default export.
*
* The loader normalizes a module's exports down to a single plugin object —
* `unwrapExports` is `exports.default ?? exports` — and then caches the
* configuration schema off **that** object, as `{ name, callback, fibers,
* Config: plugin.Config }`. The harness's settings plane reads it back with
* `entry.fiber.runtime.Config` to decide whether an entry is an editable
* namespace at all.
*
* A module that exports a bare `apply` **function** therefore has no `.Config`
* for anyone to find, and its entry is invisible to the Plugins page no matter
* how correct the rest is: the Host serves no namespace, and the browser card
* has nothing to attach to. Verified against dsh 0.1.7-rc.2, where this plugin
* with only the named exports contributes **zero** namespaces to
* `settings/describe`.
*/
var types_default = {
	name,
	inject,
	apply,
	Config
};
/** The relay's own logging, degraded to the console when no logger is mounted. */
function loggerFor(ctx) {
	const logger = ctx.get("logger");
	return {
		info: (message) => void (logger?.info?.(`[dsh-relay] ${message}`) ?? console.log(`[dsh-relay] ${message}`)),
		warn: (message) => void (logger?.warn?.(`[dsh-relay] ${message}`) ?? console.warn(`[dsh-relay] ${message}`))
	};
}
/**
* Mount the relay.
* @param ctx - plugin context; `ctx.webServer` is the harness listener to front.
* @param config - resolved configuration.
*/
function apply(ctx, config) {
	const initial = plainConfig(config);
	assertCoherent(initial);
	for (const entry of [...initial.trustedHosts, ...initial.publicHostnames]) assertTrustedAuthority(entry);
	assertFrontable(ctx.webServer);
	const log = loggerFor(ctx);
	ctx.effect(() => {
		const supervisor = new Supervisor(ctx, log);
		const read = () => plainConfig(config);
		followSettings(ctx, () => {
			supervisor.apply(read());
		});
		supervisor.apply(read());
		return async () => {
			await supervisor.stop();
		};
	}, "dsh-relay: listeners");
}
/**
* Refuse to stand in front of a harness that does not need — or cannot take —
* a relay.
*
* The relay is a fence in front of a loopback server. If the harness already
* answers the network itself, the relay is decoration in front of an open
* door: an older harness could be rebound to `0.0.0.0` by the old DSH
* Mobile LAN patch, and from 0.2.1 the web server binds any concrete interface
* address it is given. Either way the operator would be told the harness is
* protected when it is not, so the load fails loudly instead.
*
* A loopback harness serving TLS is refused for a plainer reason: the relay
* terminates TLS itself and forwards plain HTTP over loopback, which a TLS
* listener cannot answer.
* @param webServer - the harness listener this relay would front.
* @param webServer.host - its configured bind address.
* @param webServer.protocol - its protocol, on harnesses that can serve TLS.
* @throws {Error} naming what to change.
*/
function assertFrontable(webServer) {
	if (!isLoopbackAddress(webServer.host)) throw new Error(`dsh-relay: the harness web server is bound to ${webServer.host}, so it is already reachable without going through this relay, which would protect nothing. Remove the webserver row override that sets its host (the DSH Mobile LAN patch sets 0.0.0.0) so the harness stays on 127.0.0.1, and restart.`);
	if (webServer.protocol === "https:") throw new Error("dsh-relay: the harness web server is configured with tls, but the relay terminates TLS itself and forwards plain HTTP over loopback. Remove tls from the webserver row and configure the relay's own `tls` instead.");
}
/**
* Keeps exactly one relay running across configuration changes.
*
* A settings edit replaces the whole resolved configuration, including the
* listen ports, so the response is to tear the listeners down and bind again.
* Every transition runs on one chain: overlapping edits would otherwise race
* to bind the same port, and re-listening before the previous close has
* settled fails with EADDRINUSE. A generation counter lets a superseded
* transition drop out instead of starting a relay nobody asked for.
*/
var Supervisor = class {
	ctx;
	log;
	#generation = 0;
	#chain = Promise.resolve();
	#running;
	#applied;
	/**
	* @param ctx - the plugin context passed through to each launch.
	* @param log - the relay's logging.
	*/
	constructor(ctx, log) {
		this.ctx = ctx;
		this.log = log;
	}
	/**
	* Run the relay under a new configuration, replacing any current one.
	*
	* An unusable configuration leaves the running relay alone rather than
	* taking it down: a typo in a settings form should not cost the operator
	* their remote access until they can reach the machine to fix it.
	* @param config - the newly resolved configuration.
	*/
	apply(config) {
		try {
			assertCoherent(config);
		} catch (error) {
			this.log.warn(`ignoring an unusable configuration, keeping the running one: ${String(error)}`);
			return;
		}
		const fingerprint = JSON.stringify(config);
		if (fingerprint === this.#applied) return;
		this.#applied = fingerprint;
		const mine = ++this.#generation;
		this.#chain = this.#chain.then(async () => {
			if (mine !== this.#generation) return;
			await this.#running?.stop();
			this.#running = void 0;
			if (mine !== this.#generation) return;
			try {
				this.#running = await start(this.ctx, config, this.log);
			} catch (error) {
				this.log.warn(`failed to start: ${String(error)}`);
			}
		}, () => void 0);
	}
	/**
	* Stop for good.
	* @returns resolution once the last transition has settled and the listeners are closed.
	*/
	async stop() {
		this.#generation += 1;
		await this.#chain;
		await this.#running?.stop();
		this.#running = void 0;
	}
};
/**
* Open the state store, load the certificate, and bind the listeners.
* @param ctx - plugin context.
* @param config - resolved configuration.
* @param log - the relay's logging.
* @returns the running relay.
*/
async function start(ctx, config, log) {
	const upstreamPort = ctx.webServer.port;
	if (upstreamPort === void 0) throw new Error("dsh-relay: the harness web server has not bound a port yet, so the relay has no upstream to proxy to. This is a mount-ordering change in the harness, not a configuration error.");
	const dir = relayStateDir(ctx, config.stateDir);
	const store = await RelayStore.open(dir);
	const auth = new Authenticator(store, config);
	const sans = certificateSans(config.publicHostnames);
	const material = await loadCertificate({
		mode: config.tls,
		dir,
		certPath: config.tlsCertPath,
		keyPath: config.tlsKeyPath,
		sans,
		existing: store.state.certificate
	});
	const previousCertificate = store.state.certificate;
	if (material !== void 0 && (material.record.fingerprint !== previousCertificate?.fingerprint || material.record.sans.join(",") !== previousCertificate?.sans.join(","))) await store.update((draft) => {
		draft.certificate = material.record;
	});
	let missedAtStart = false;
	const session = new HarnessSessionResolver(ctx, () => {
		if (missedAtStart) log.info("harness browser session is available; proxied requests now authenticate");
	});
	if (await session.current() === void 0) {
		missedAtStart = true;
		log.info("no harness browser-session secret yet; requests are forwarded unauthenticated until the harness writes it, and each one looks again, so no reload is needed.");
	}
	const runtime = {
		auth,
		config,
		target: {
			host: "127.0.0.1",
			port: upstreamPort,
			timeoutMs: config.proxyTimeoutMs,
			session
		},
		fingerprint: material?.record.fingerprint,
		log: (message) => {
			log.warn(message);
		}
	};
	const authorities = relayAuthorities(config);
	const primary = await startListener({
		runtime,
		bind: config.bind,
		port: config.port,
		tls: material,
		authorities
	});
	const compat = config.compat.plainPort === 0 ? void 0 : await startListener({
		runtime,
		bind: config.bind,
		port: config.compat.plainPort,
		compat: true,
		authorities
	});
	if (compat !== void 0) runtime.plainPort = compat.port;
	const scheme = material === void 0 ? "http" : "https";
	runtime.pairingAddresses = () => pairingOrigins(systemInterfaces(), scheme, primary.port);
	const relayRoute = {
		kind: "prefix",
		path: RELAY_PREFIX,
		auth: "anonymous",
		handler: (req, res) => {
			const address = req.socket.remoteAddress ?? "";
			const action = harnessOriginAction(req, isLoopbackAddress(address));
			if (action === "refuse") {
				res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
				res.end("not found");
				return;
			}
			const path = req.url ?? RELAY_PREFIX;
			if (action === "redirect") {
				const hostname$1 = (typeof req.headers.host === "string" ? req.headers.host : "127.0.0.1").replace(/:\d+$/, "").replace(/^\[/, "").replace(/\]$/, "");
				res.writeHead(302, {
					location: `${scheme}://${hostname$1}:${String(primary.port)}${path}`,
					"cache-control": "no-store"
				});
				res.end();
				return;
			}
			let url;
			try {
				url = new URL(path, "http://harness.invalid");
			} catch {
				res.writeHead(400, { "content-type": "text/plain; charset=utf-8" });
				res.end("bad request");
				return;
			}
			handleRelayRoute(req, res, url, {
				auth,
				config,
				identity: {
					credential: "loopback",
					privileged: true
				},
				address,
				origin: `http://127.0.0.1:${String(upstreamPort)}`,
				pairingAddresses: runtime.pairingAddresses ?? (() => []),
				fingerprint: material?.record.fingerprint,
				secure: false,
				now: Date.now()
			}).catch((error) => {
				log.warn(`failed to answer ${path} on the harness origin: ${String(error)}`);
				if (!res.headersSent) {
					res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
					res.end("relay error");
				}
			});
		}
	};
	const unroute = ctx.webServer.register(relayRoute);
	const untap = config.uiLink ? ctx.webServer.tapIndex(injectRelayLink) : () => void 0;
	const untapShim = ctx.webServer.tapIndex(injectSecureContextShim);
	const reachable = ["127.0.0.1", ...localAddresses()].map((address) => `${scheme}://${address}:${String(primary.port)}`).join(" ");
	log.info(`listening on ${reachable} (harness on 127.0.0.1:${String(upstreamPort)})`);
	if (material === void 0) log.warn("serving plaintext: anything on the network path can read this traffic and the credentials on it");
	if (compat !== void 0) log.warn(`plain compatibility listener on port ${String(compat.port)}: DSH Mobile 0.5.0 only, no configuration access`);
	if (!auth.hasPassword) log.info(`no password set yet — open ${scheme}://127.0.0.1:${String(primary.port)}/relay/password on this machine to set one`);
	const unadvertise = config.mdns ? await advertise({
		port: primary.port,
		plainPort: compat?.port,
		tls: config.tls,
		fingerprint: material?.record.fingerprint,
		name: config.mdnsName
	}, (message) => {
		log.warn(message);
	}) : async () => void 0;
	return { stop: async () => {
		unroute();
		untapShim();
		untap();
		await unadvertise();
		await compat?.close();
		await primary.close();
		auth.dispose();
		await store.close();
	} };
}

//#endregion
export { Config, apply, types_default as default, inject, name, plainConfig };
//# sourceMappingURL=index.js.map