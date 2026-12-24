/**
 * The relay's browser half: the configuration page of its row on the
 * harness's Plugins page.
 *
 * Deliberately small. The page is the only thing this bundle contributes, and
 * everything operational — pairing, the device list, the certificate pin, the
 * password — stays on the relay's own pages, which work before a person is
 * signed in and from a device other than this one. A settings page can do
 * neither.
 *
 * **Where it sits, from dsh 0.1.7.** Three names have to line up, and each
 * mismatch fails silently:
 *
 * - The client service is `configForms`. The 0.1.5 service, `settingsScope`,
 *   exists in no current client, and a bundle that injects it never applies —
 *   which also holds the whole web boot on a pending entry.
 * - The page registers into `plugins.row.config`, the seat the Plugins page
 *   gives a row a bundle declares: the relay's row on the `dsh-relay` page
 *   gains a configure control that opens this form. `plugins.item` is the
 *   official plugins' list, and the 0.1.5 seat, `settings.plugin.item`, is
 *   gone.
 * - The form is keyed by the **Host entry id** (`relay`) — the row id this
 *   bundle's patch declares, which the settings plane also serves as the
 *   namespace. The slot key is that row id prefixed with the package name.
 *
 * The client context is declared structurally rather than imported from the
 * harness's client packages: this plugin is installed beside a harness it does
 * not control the version of, the same trade the node half makes by reaching
 * everything through `ctx`.
 *
 * The exception is `@deepseek-ai/dsh-client-ui-primitives`, a row of the
 * shell's frozen module table. `SettingsFormModel` is a **value** from it, and
 * re-implementing its staging, revision fencing, and read-back would be
 * several hundred lines of exactly the logic the harness already ships for
 * every settings page. It stays external in the bundle (see the module table
 * in `tsdown.config.ts`), so the harness's copy is the only one, and its types
 * come from the release the build is checked against.
 * @module dsh-relay/client
 */
import { type SettingsFormScope } from '@deepseek-ai/dsh-client-ui-primitives';
import { type RelayValue } from './RelayCard.tsx';
/** The shared configuration form for one Host entry, as `ctx.configForms.get` returns it. */
type ConfigFormLike = SettingsFormScope<RelayValue>;
/** The slice of the client context this plugin uses. */
interface RelayClientContext {
    configForms: {
        get: (entryId: string) => ConfigFormLike;
        whileServed: (namespaces: readonly string[], register: (served: ReadonlySet<string>) => () => void) => () => void;
    };
    slots: {
        inject: (name: string, register: () => () => void) => () => void;
        register: (spec: {
            name: string;
            /** Row cell key, for list slots whose rows own a configuration page (`plugins.row.config`). */
            key?: string;
            /** Entry id, for the ordinary list seats (`sidebar.footer.action`). */
            id?: string;
            /** Position among the seat's other entries. */
            order?: number;
            inject?: () => object;
        }, component: unknown) => () => void;
    };
    effect: (callback: () => unknown, label?: string) => void;
}
/** Services the renderer must have before this bundle registers anything. */
export declare const inject: string[];
/**
 * Stage the page's edits over the relay namespace and register the page.
 * @param ctx - the browser plugin context.
 */
export declare function apply(ctx: RelayClientContext): void;
export {};
//# sourceMappingURL=index.d.ts.map