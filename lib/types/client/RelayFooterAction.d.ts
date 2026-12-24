/**
 * The **Relay** action at the sidebar foot, beside the account menu.
 *
 * The account popover (Settings / Feedback / Sign out) is the natural home for
 * this entry, but the harness does not offer a seat there: those rows are
 * rendered by `@deepseek-ai/dsh-client-ui-settings-account` from a hardcoded
 * list, and 0.2.1 declares no list slot for one more. Its single
 * `settings.launcher` seat is the whole launcher, and claiming it would mean
 * reimplementing the account menu — sign-out, profile, notices, dialogs — on
 * behalf of a package this plugin does not own.
 *
 * `sidebar.footer.action` is the supported seat in the same corner: a list at
 * the sidebar foot, rendered directly above the account launcher, so the relay
 * is one click away from the popover without duplicating it. Like every other
 * page of the harness, it changes in place: the host half serves the relay's
 * pages on the harness origin too, which is what lets the desktop window show
 * them inside the app instead of opening a browser.
 * @module dsh-relay/client/RelayFooterAction
 */
/** What the sidebar footer seat supplies, plus the action's injected opener. */
export interface RelayFooterActionProps {
    /** Whether the sidebar renders wide content (false = the 56px rail). */
    readonly wide: boolean;
    /** Change the page to the relay's own. Injected by `apply`. */
    readonly open: () => void;
}
/**
 * One sidebar footer button for the relay.
 * @param props - sidebar width state and the injected opener.
 * @returns the button.
 */
export declare function RelayFooterAction({ wide, open }: RelayFooterActionProps): import("react").JSX.Element;
//# sourceMappingURL=RelayFooterAction.d.ts.map