window.__ModuleLoader__.load({ id: "dsh-relay", factory: (require) => {
var module = { exports: {} }; var exports = module.exports;
//#region rolldown:runtime
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
	if (from && typeof from === "object" || typeof from === "function") for (var keys = __getOwnPropNames(from), i = 0, n = keys.length, key; i < n; i++) {
		key = keys[i];
		if (!__hasOwnProp.call(to, key) && key !== except) __defProp(to, key, {
			get: ((k) => from[k]).bind(null, key),
			enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable
		});
	}
	return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", {
	value: mod,
	enumerable: true
}) : target, mod));

//#endregion
let __deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
__deepseek_ai_dsh_client_ui_primitives = __toESM(__deepseek_ai_dsh_client_ui_primitives);
let react_jsx_runtime = require("react/jsx-runtime");
react_jsx_runtime = __toESM(react_jsx_runtime);

//#region \0dsh-relay-css:src/client/RelayCard.module.css.mjs
const css$1 = "._3gJNVa_card{border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-3);border-radius:12px;list-style:none;transition:border-color .16s,background .16s}._3gJNVa_card:hover{border-color:var(--dsw-alias-label-dimmed)}._3gJNVa_cardOpen{background:var(--dsw-alias-bg-layer-2);border-color:var(--dsw-alias-label-dimmed)}._3gJNVa_header{appearance:none;width:100%;font:inherit;color:inherit;text-align:left;cursor:pointer;background:0 0;border:0;border-radius:12px;align-items:center;gap:12px;padding:14px 16px;display:flex}._3gJNVa_header:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}._3gJNVa_headText{flex-direction:column;flex:1;gap:4px;min-width:0;display:flex}._3gJNVa_name{color:var(--dsw-alias-label-primary);font-size:15px;font-weight:600;line-height:1.4}._3gJNVa_description{color:var(--dsw-alias-label-tertiary);font-size:13px;line-height:1.5}._3gJNVa_chevron{color:var(--dsw-alias-label-tertiary);flex:none;transition:transform .16s}._3gJNVa_chevronOpen{transform:rotate(180deg)}._3gJNVa_pending{white-space:nowrap;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);border-radius:999px;flex:none;padding:1px 8px;font-size:11px;font-weight:500;line-height:17px}._3gJNVa_body{border-top:1px solid var(--dsw-alias-border-l2);margin:0 16px;padding-bottom:8px}._3gJNVa_readOnly{color:var(--dsw-alias-label-tertiary);margin:12px 0 0;font-size:12px;line-height:1.5}._3gJNVa_field{flex-direction:column;gap:6px;padding:12px 0;display:flex}._3gJNVa_field+._3gJNVa_field{border-top:1px solid var(--dsw-alias-border-l2)}._3gJNVa_label{min-width:0;color:var(--dsw-alias-label-primary);flex:1;font-size:13px;font-weight:500;line-height:1.5}._3gJNVa_value{color:var(--dsw-alias-label-secondary);word-break:break-word;font-size:13px;line-height:1.5}._3gJNVa_hint{color:var(--dsw-alias-label-tertiary);margin:0;font-size:12px;line-height:1.5}._3gJNVa_segmented{flex-wrap:wrap;gap:8px;display:flex}._3gJNVa_segment{appearance:none;border:1px solid var(--dsw-alias-border-l2);height:28px;font:inherit;color:var(--dsw-alias-label-primary);cursor:pointer;background:0 0;border-radius:14px;padding:0 12px;font-size:12px;line-height:18px;transition:background .16s,border-color .16s}._3gJNVa_segment:hover:not(:disabled):not(._3gJNVa_segmentOn){background:var(--dsw-alias-interactive-bg-hover)}._3gJNVa_segment:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}._3gJNVa_segment:disabled{cursor:default;opacity:.4}._3gJNVa_segmentOn{background:var(--dsw-alias-bg-module-platform);border-color:var(--dsw-static-neutral-bluish-400)}._3gJNVa_actions{border-top:1px solid var(--dsw-alias-border-l2);flex-wrap:wrap;gap:8px;padding:12px 0;display:flex}._3gJNVa_action{border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);border-radius:8px;align-items:center;padding:5px 14px;font-size:13px;line-height:1.5;text-decoration:none;transition:color .16s,border-color .16s;display:inline-flex}._3gJNVa_action:hover,._3gJNVa_action:focus-visible{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed);text-decoration:none}._3gJNVa_footer{border-top:1px solid var(--dsw-alias-border-l2);justify-content:flex-end;align-items:center;gap:8px;padding:12px 0 4px;display:flex}._3gJNVa_failed{min-width:0;color:var(--dsw-alias-state-error-primary);flex:1;margin:0;font-size:12px;line-height:1.5}._3gJNVa_discard,._3gJNVa_save{appearance:none;font:inherit;cursor:pointer;border:1px solid #0000;border-radius:8px;padding:5px 14px;font-size:13px;line-height:1.5}._3gJNVa_discard{border-color:var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);background:0 0}._3gJNVa_discard:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-dimmed)}._3gJNVa_save{background:var(--dsw-alias-label-primary);color:var(--dsw-alias-bg-layer-3)}._3gJNVa_discard:disabled,._3gJNVa_save:disabled{opacity:.4;cursor:default}._3gJNVa_discard:focus-visible,._3gJNVa_save:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}._3gJNVa_warn{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label);border-radius:8px;margin-top:12px;padding:8px 12px;font-size:13px;line-height:20px}._3gJNVa_loading{color:var(--dsw-alias-label-tertiary);margin:0;padding:14px 16px;font-size:12px;line-height:18px}";
const tagId$1 = "dsh-relay/RelayCard.module.css";
if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
	const tag = document.createElement("style");
	tag.dataset.plugin = "dsh-relay";
	tag.dataset.pluginCss = tagId$1;
	tag.textContent = css$1;
	document.head.appendChild(tag);
}
var RelayCard_module_css_default = {
	"action": "_3gJNVa_action",
	"actions": "_3gJNVa_actions",
	"body": "_3gJNVa_body",
	"card": "_3gJNVa_card",
	"cardOpen": "_3gJNVa_cardOpen",
	"chevron": "_3gJNVa_chevron",
	"chevronOpen": "_3gJNVa_chevronOpen",
	"description": "_3gJNVa_description",
	"discard": "_3gJNVa_discard",
	"failed": "_3gJNVa_failed",
	"field": "_3gJNVa_field",
	"footer": "_3gJNVa_footer",
	"headText": "_3gJNVa_headText",
	"header": "_3gJNVa_header",
	"hint": "_3gJNVa_hint",
	"label": "_3gJNVa_label",
	"loading": "_3gJNVa_loading",
	"name": "_3gJNVa_name",
	"pending": "_3gJNVa_pending",
	"readOnly": "_3gJNVa_readOnly",
	"save": "_3gJNVa_save",
	"segment": "_3gJNVa_segment",
	"segmentOn": "_3gJNVa_segmentOn",
	"segmented": "_3gJNVa_segmented",
	"value": "_3gJNVa_value",
	"warn": "_3gJNVa_warn"
};

//#endregion
//#region lib/types/client/RelayCard.js
/**
* The free-text and number fields, in the order a person reasons about them.
*
* These and the switches below must stay in step with the specs the client
* half registers on the form model: staging a field the model has no spec for
* throws on the next projection, which takes the whole page down.
*/
const FIELDS = [
	{
		field: "bind",
		label: "Listen address",
		hint: "The interface the relay binds. 0.0.0.0 reaches every network this machine is on; 127.0.0.1 makes it unreachable from any device.",
		numeric: false
	},
	{
		field: "port",
		label: "Listen port",
		hint: "The port the relay serves on. Changing it rebinds the listener.",
		numeric: true
	},
	{
		field: "proxyTimeoutMs",
		label: "Upstream timeout (ms)",
		hint: "How long a proxied request may wait on the harness before the relay gives up on it.",
		numeric: true
	},
	{
		field: "rateLimitPerMinute",
		label: "Requests per minute",
		hint: "Requests allowed per minute from one source address, across every path.",
		numeric: true
	},
	{
		field: "peerTimeoutMs",
		label: "Linked computer timeout (ms)",
		hint: "How long one call to a linked computer may take before the page shows it as not answering.",
		numeric: true
	}
];
/** The switches, after the fields. */
const CHOICES = [
	{
		field: "privilegedMethods",
		fallback: "allow-authenticated",
		label: "Configuration access for remote clients",
		hint: "The harness serves settings, credentials, model discovery, and its directory pickers only to the machine it runs on. This decides whether an authenticated remote client reaches them too. Clients admitted by network address never do.",
		options: [{
			value: "allow-authenticated",
			label: "Allow once authenticated"
		}, {
			value: "loopback-only",
			label: "This machine only"
		}]
	},
	{
		field: "uiSyncSettings",
		fallback: "true",
		label: "Phone add-on placement",
		hint: "With configuration kept to this machine, signed-in devices can still choose where each add-on shows (phone, desktop, both, or off). Nothing else in settings. Turn this off to keep that on this machine too.",
		options: [{
			value: "true",
			label: "Allowed"
		}, {
			value: "false",
			label: "This machine only"
		}]
	},
	{
		field: "uiLink",
		fallback: "true",
		label: "Relay link in this UI",
		hint: "The small link in the corner that reaches the relay pages.",
		options: [{
			value: "true",
			label: "Shown"
		}, {
			value: "false",
			label: "Hidden"
		}]
	},
	{
		field: "mdns",
		fallback: "true",
		label: "Announce on the local network",
		hint: "Publishes _dsh._tcp so a client can find this relay without scanning the subnet.",
		options: [{
			value: "true",
			label: "Announced"
		}, {
			value: "false",
			label: "Quiet"
		}]
	},
	{
		field: "peersEnabled",
		fallback: "true",
		label: "Link with other computers",
		hint: "Lets this relay share this PC and connect to another PC from its Computers page. Both sides need this on.",
		options: [{
			value: "true",
			label: "Allowed"
		}, {
			value: "false",
			label: "Off"
		}]
	}
];
/**
* The option a switch shows as selected: the staged draft when there is one,
* the stored value otherwise, and the schema default when neither exists.
* @param choice - the switch being read.
* @param state - the page's projection.
* @returns the option string the control should show as selected.
*/
function currentChoice(choice, state) {
	const text = state[choice.field].text;
	return text === "" ? choice.fallback : text;
}
/**
* Render the relay's configuration page.
* @param props - the bound snapshot hook and the form actions.
* @returns the one-liner or the form; the platform supplies the frame.
*/
function RelayCard(props) {
	const state = props.useRelayCard((current) => current);
	if (props.view === "summary") return "Authenticated remote access: TLS, device pairing, and per-device revocation.";
	const value = state.value;
	const disabled = !state.writable;
	const scheme = value?.tls === "off" ? "http" : "https";
	const plainPort = value?.compat?.plainPort ?? 0;
	return (0, react_jsx_runtime.jsxs)(__deepseek_ai_dsh_client_ui_primitives.SettingsForm, {
		labels: {
			unavailable: "This plugin is not loaded, so it cannot be configured.",
			readOnly: "This deployment stores settings read-only.",
			saveFailed: "This deployment did not accept those values. They are still staged.",
			save: "Save",
			saving: "Saving…"
		},
		state,
		onSave: props.save,
		onDiscard: props.discard,
		children: [
			FIELDS.map((field) => (0, react_jsx_runtime.jsx)(__deepseek_ai_dsh_client_ui_primitives.SettingsValueField, {
				id: `plugin-config-relay-${field.field}`,
				label: field.label,
				hint: field.hint,
				overriddenLabel: "Overridden",
				resetLabel: "Reset",
				invalidLabel: "Enter a number, or leave blank to use the default.",
				numeric: field.numeric,
				disabled,
				...state[field.field],
				onEdit: (text) => {
					props.edit(field.field, text);
				},
				onReset: () => {
					props.resetField(field.field);
				}
			}, field.field)),
			(0, react_jsx_runtime.jsxs)("div", {
				className: RelayCard_module_css_default.field,
				children: [(0, react_jsx_runtime.jsx)("span", {
					className: RelayCard_module_css_default.label,
					children: "Listening"
				}), (0, react_jsx_runtime.jsxs)("span", {
					className: RelayCard_module_css_default.value,
					children: [`${scheme}://<this machine>:${String(value?.port ?? 3443)}`, value?.bind === "127.0.0.1" ? " — loopback only, no device can reach it" : ""]
				})]
			}),
			(0, react_jsx_runtime.jsxs)("div", {
				className: RelayCard_module_css_default.field,
				children: [(0, react_jsx_runtime.jsx)("span", {
					className: RelayCard_module_css_default.label,
					children: "Transport"
				}), (0, react_jsx_runtime.jsx)("span", {
					className: RelayCard_module_css_default.value,
					children: value?.tls === "off" ? "Plaintext — anything on the network path can read the traffic and the credentials on it" : value?.tls === "files" ? "A certificate you supplied" : "Self-signed, with a pin published on the pairing page"
				})]
			}),
			plainPort > 0 && (0, react_jsx_runtime.jsx)("div", {
				className: RelayCard_module_css_default.warn,
				children: `A plain listener is running on port ${String(plainPort)} for DSH Mobile 0.5.0. It carries no configuration access, and the clients it admits are recognised by network address rather than a credential.`
			}),
			CHOICES.map((choice) => (0, react_jsx_runtime.jsxs)("div", {
				className: RelayCard_module_css_default.field,
				children: [
					(0, react_jsx_runtime.jsx)("span", {
						className: RelayCard_module_css_default.label,
						children: choice.label
					}),
					(0, react_jsx_runtime.jsx)("div", {
						className: RelayCard_module_css_default.segmented,
						role: "group",
						"aria-label": choice.label,
						children: choice.options.map((option) => {
							const on = option.value === currentChoice(choice, state);
							return (0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: on ? `${RelayCard_module_css_default.segment} ${RelayCard_module_css_default.segmentOn}` : RelayCard_module_css_default.segment,
								"aria-pressed": on,
								disabled: disabled || state.saving,
								onClick: () => {
									props.edit(choice.field, option.value);
								},
								children: option.label
							}, option.value);
						})
					}),
					(0, react_jsx_runtime.jsx)("p", {
						className: RelayCard_module_css_default.hint,
						children: choice.hint
					})
				]
			}, choice.field)),
			(0, react_jsx_runtime.jsxs)("div", {
				className: RelayCard_module_css_default.actions,
				children: [
					(0, react_jsx_runtime.jsx)("a", {
						className: RelayCard_module_css_default.action,
						href: "/relay/pair",
						children: "Pair a device"
					}),
					(0, react_jsx_runtime.jsx)("a", {
						className: RelayCard_module_css_default.action,
						href: "/relay/devices",
						children: "Paired devices"
					}),
					(0, react_jsx_runtime.jsx)("a", {
						className: RelayCard_module_css_default.action,
						href: "/relay/computers",
						children: "Computers"
					}),
					(0, react_jsx_runtime.jsx)("a", {
						className: RelayCard_module_css_default.action,
						href: "/relay/password",
						children: "Change the password"
					})
				]
			}),
			(0, react_jsx_runtime.jsx)("p", {
				className: RelayCard_module_css_default.hint,
				children: "Saving rebinds the listeners, which drops connections in flight — a phone mid-session reconnects on its own."
			})
		]
	});
}

//#endregion
//#region \0dsh-relay-css:src/client/RelayFooterAction.module.css.mjs
const css = ".VDs0eG_action{appearance:none;height:28px;color:var(--dsw-alias-label-secondary,#61666b);font:inherit;cursor:pointer;background:0 0;border:0;border-radius:8px;align-items:center;gap:8px;padding:0 8px;font-size:12px;line-height:18px;transition:background .16s,color .16s;display:inline-flex}.VDs0eG_action:hover,.VDs0eG_action:focus-visible{color:var(--dsw-alias-label-primary,#0f1115);background:var(--dsw-alias-interactive-bg-hover,#2631480f)}.VDs0eG_action:focus-visible{outline:2px solid var(--dsw-alias-border-focus,#4d6bfe);outline-offset:1px}.VDs0eG_rail{justify-content:center;width:28px;padding:0}.VDs0eG_label{white-space:nowrap}@media (prefers-reduced-motion:reduce){.VDs0eG_action{transition:none}}";
const tagId = "dsh-relay/RelayFooterAction.module.css";
if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
	const tag = document.createElement("style");
	tag.dataset.plugin = "dsh-relay";
	tag.dataset.pluginCss = tagId;
	tag.textContent = css;
	document.head.appendChild(tag);
}
var RelayFooterAction_module_css_default = {
	"action": "VDs0eG_action",
	"label": "VDs0eG_label",
	"rail": "VDs0eG_rail"
};

//#endregion
//#region lib/types/client/RelayFooterAction.js
/** Accessible name; also the rail's only label, which is icon-only. */
const LABEL = "Relay — pairing, devices, and password";
/**
* One sidebar footer button for the relay.
* @param props - sidebar width state and the injected opener.
* @returns the button.
*/
function RelayFooterAction({ wide, open }) {
	return (0, react_jsx_runtime.jsxs)("button", {
		type: "button",
		className: wide ? RelayFooterAction_module_css_default.action : `${RelayFooterAction_module_css_default.action} ${RelayFooterAction_module_css_default.rail}`,
		"aria-label": LABEL,
		title: LABEL,
		onClick: () => {
			open();
		},
		children: [(0, react_jsx_runtime.jsxs)("svg", {
			width: wide ? 16 : 18,
			height: wide ? 16 : 18,
			viewBox: "0 0 22 22",
			fill: "none",
			"aria-hidden": "true",
			children: [(0, react_jsx_runtime.jsx)("circle", {
				cx: "11",
				cy: "11",
				r: "2.4",
				fill: "currentColor"
			}), (0, react_jsx_runtime.jsx)("path", {
				d: "M6.6 6.6a6.2 6.2 0 0 0 0 8.8M15.4 6.6a6.2 6.2 0 0 1 0 8.8",
				stroke: "currentColor",
				strokeWidth: "1.8",
				strokeLinecap: "round"
			})]
		}), wide && (0, react_jsx_runtime.jsx)("span", {
			className: RelayFooterAction_module_css_default.label,
			children: "Relay"
		})]
	});
}

//#endregion
//#region lib/types/client/index.js
/** Package name; the Plugins page lists this bundle under it. */
const PACKAGE_NAME = "dsh-relay";
/** Namespace the node half's row declares; the join key between the two halves. */
const RELAY_NAMESPACE = "relay";
/** Slot the Plugins page dispatches for one row's configuration page. */
const CARD_SLOT = "plugins.row.config";
/**
* Slot at the sidebar foot, rendered directly above the account launcher.
*
* The account popover itself has no seat in harness 0.2.1 — its rows are a
* hardcoded list in `@deepseek-ai/dsh-client-ui-settings-account` — so this is
* the supported place to put the relay one click from that menu. See
* `RelayFooterAction.tsx`.
*/
const FOOTER_SLOT = "sidebar.footer.action";
/**
* The relay page the sidebar action opens, relative to whatever served it.
*
* The host half serves `/relay` on the harness's own web server as well as on
* its listener, so a relative navigation works from every page that loads this
* bundle: the desktop window (a `dsh-app:` page proxied to the harness), a
* browser on the machine, and a phone already viewing through the relay.
*/
const RELAY_PAGES_PATH = "/relay/devices";
/** The cell this page occupies: `<package name>#<row id>`, as the Plugins page keys rows. */
const ROW_KEY = `${PACKAGE_NAME}#${RELAY_NAMESPACE}`;
/** A free-text field. An empty draft clears the field. */
function textField(field) {
	return {
		field,
		format: (value) => typeof value === "string" ? value : "",
		parse: (text) => {
			const trimmed = text.trim();
			return trimmed === "" ? { kind: "clear" } : {
				kind: "set",
				value: trimmed
			};
		}
	};
}
/** A whole-number field. An empty draft clears it; a non-number blocks the save. */
function numberField(field) {
	return {
		field,
		format: (value) => typeof value === "number" ? String(value) : "",
		parse: (text) => {
			const trimmed = text.trim();
			if (trimmed === "") return { kind: "clear" };
			const parsed = Number(trimmed);
			return Number.isFinite(parsed) ? {
				kind: "set",
				value: parsed
			} : void 0;
		}
	};
}
/**
* A field picked from a fixed set of strings, staged by a segmented control.
* @param field - field name inside the namespace section.
* @param options - the values the schema accepts.
*/
function choiceField(field, options) {
	return {
		field,
		format: (value) => typeof value === "string" ? value : "",
		parse: (text) => {
			if (text === "") return { kind: "clear" };
			return options.includes(text) ? {
				kind: "set",
				value: text
			} : void 0;
		}
	};
}
/** An on/off field, staged by a segmented control as the text `true` or `false`. */
function booleanField(field) {
	return {
		field,
		format: (value) => typeof value === "boolean" ? String(value) : "",
		parse: (text) => {
			if (text === "") return { kind: "clear" };
			if (text === "true") return {
				kind: "set",
				value: true
			};
			if (text === "false") return {
				kind: "set",
				value: false
			};
		}
	};
}
/**
* Every field the page stages, in the order a person reasons about them.
*
* A control the page renders must have its spec here. The form model plans
* its writes from these specs, and staging a field it has no spec for throws
* on the next projection — which takes the whole page down, not one control.
*/
const FIELD_SPECS = [
	textField("bind"),
	numberField("port"),
	numberField("proxyTimeoutMs"),
	numberField("rateLimitPerMinute"),
	numberField("peerTimeoutMs"),
	choiceField("privilegedMethods", ["allow-authenticated", "loopback-only"]),
	booleanField("uiSyncSettings"),
	booleanField("uiLink"),
	booleanField("mdns"),
	booleanField("peersEnabled")
];
/** Services the renderer must have before this bundle registers anything. */
const inject = ["slots", "configForms"];
/**
* Stage the page's edits over the relay namespace and register the page.
* @param ctx - the browser plugin context.
*/
function apply(ctx) {
	const controller = new RelayCardController(ctx.configForms.get(RELAY_NAMESPACE));
	ctx.effect(() => () => {
		controller.dispose();
	}, "dsh-relay: settings form subscription");
	ctx.effect(() => ctx.configForms.whileServed([RELAY_NAMESPACE], () => ctx.slots.inject(CARD_SLOT, () => ctx.slots.register({
		name: CARD_SLOT,
		key: ROW_KEY,
		inject: () => controller.inject()
	}, RelayCard))), "dsh-relay: settings page");
	ctx.effect(() => ctx.slots.inject(FOOTER_SLOT, () => ctx.slots.register({
		name: FOOTER_SLOT,
		id: RELAY_NAMESPACE,
		order: 100,
		inject: () => ({ open: openRelayPages })
	}, RelayFooterAction)), "dsh-relay: sidebar action");
}
/**
* Change the page to the relay's own, in this window.
*
* In place is the point: the host half serves these pages on the harness origin
* too, so the desktop app's window shows them inside the app rather than
* handing off to a browser. It is also the only safe navigation — the relay's
* listener carries a self-signed certificate that the desktop shell cannot load,
* and a failed main-frame navigation there is fatal.
*/
function openRelayPages() {
	window.location.assign(RELAY_PAGES_PATH);
}
/**
* The relay page's staged form, bound to the namespace the Host serves.
*
* `SettingsFormModel` owns the staging, the revision fencing, and the write,
* but publishes through `bind(project)` and offers no `inject()` of its own —
* the slot's inject face is the page's business. The harness's own pages each
* carry a small controller like this one composing the two.
*/
var RelayCardController = class {
	#scope;
	#form;
	#store;
	/**
	* @param scope - the shared configuration form for the relay entry.
	*/
	constructor(scope) {
		this.#scope = scope;
		this.#form = new __deepseek_ai_dsh_client_ui_primitives.SettingsFormModel(scope, [...FIELD_SPECS]);
		this.#store = this.#form.bind(() => this.#projection());
	}
	/** One projection of the form, rebuilt whenever the scope or a draft moves. */
	#projection() {
		const raw = this.#scope.getSnapshot().value;
		const value = raw !== null && typeof raw === "object" ? raw : void 0;
		return {
			...this.#form.shell(),
			value,
			bind: this.#form.field("bind"),
			port: this.#form.field("port"),
			proxyTimeoutMs: this.#form.field("proxyTimeoutMs"),
			rateLimitPerMinute: this.#form.field("rateLimitPerMinute"),
			peerTimeoutMs: this.#form.field("peerTimeoutMs"),
			privilegedMethods: this.#form.field("privilegedMethods"),
			uiSyncSettings: this.#form.field("uiSyncSettings"),
			uiLink: this.#form.field("uiLink"),
			mdns: this.#form.field("mdns"),
			peersEnabled: this.#form.field("peersEnabled")
		};
	}
	/**
	* Build the face the page's slot entry injects.
	* @returns the bound snapshot hook plus the form's edit, reset, save, and discard actions.
	*/
	inject() {
		return {
			hooks: { relayCard: this.#store },
			...this.#form.actions()
		};
	}
	/** Release the form's accepted-value subscription. */
	dispose() {
		this.#form.dispose();
	}
};

//#endregion
exports.apply = apply;
exports.inject = inject;
return module.exports; } });
//# sourceMappingURL=client.js.map