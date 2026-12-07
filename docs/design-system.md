# Design System

Distilled from `getpaseo/paseo/docs/design.md` and `tomgrin10`'s Paseo plugins. Every plugin in this repo should look and feel like Paseo itself, never like a custom skin injected on top.

## Core aesthetic

Paseo is quiet, spacious, and confident: a row, a label, a control.

- Never invent custom brand palettes, neon badges, or custom fonts. Derive fills and borders from `theme.colors` (`surface0`, `surface1`, `surface2`, `border`, `foreground`, `foregroundMuted`, `accent`, `accentForeground`, `statusSuccess`, `statusWarning`, `statusDanger`).
- Establish hierarchy through font weight (`500` for section titles/labels, `400` for content) and text tone (`foreground` vs `foregroundMuted`), not oversized headings or noisy borders.
- Put at most one `accent`-filled primary action button per card or modal. Secondary actions stay subtle/outline.
- Use `fontVariant: ["tabular-nums"]` (`tabular` from `client/theme.ts`) for all numbers, percentages, timers, counts, and byte sizes so numbers do not jitter as values tick.
- Reserve monospace font strictly for paths, CLI commands, and code snippets.
- Avoid layout shift: give loading states realistic heights or fixed column widths so arriving data does not jump rows up and down.

## Reuse Paseo SDK UI primitives

Always reach for `@getpaseo/plugin/client` components before building custom Views/Pressables:

- **Settings:** `SettingsSection`, `SettingsCard`, `SettingsRow`, `SettingsSwitch`, `SettingsSelect`, `SettingsInput`, `SettingsAction`.
- **Navigation & Badges:** `SidebarRow`, `SidebarSeparator`, `WorkspaceRowBadge`.
- **Overlays & Feedback:** `Modal`, `Modal.Content`, `useToast()` (`toast.show` / `toast.error`), `copyText(text)`. Never use `Alert.alert()`.
- **Content Display:** `Markdown`, `StreamedText`, `DocumentFrame`, `Icon`, `ProviderIcon`, `Loading`, `ScrollView`, `FlatList`, `TextInput`, `ExternalLink`.
- **Composer Controls:** `Toggle`, `Select`, `Action`, `Combobox` (`useComposer`, `useComposers`).

## Responsive behavior (desktop, web, mobile)

Every plugin loads on desktop, web, iOS, and Android.

- Check `layout.compact` from `PluginHostProps` and `Platform.OS` from `react-native`.
- Guard any web DOM features behind `Platform.OS === "web" && typeof document !== "undefined"` so mobile clients degrade cleanly instead of crashing on load.
- Touch targets should stay at least 44pt high on compact/mobile layouts, while desktop rows stay tight and aligned to glyph edges.
- Put secondary metadata into expandable rows or modals instead of cramming four metrics onto a phone row.

## Shared kit (`client/theme.ts`)

Every plugin gets `client/theme.ts` synced from `templates/paseo-kit/theme.ts` (`npm run sync:kit`):

- `isLight(colors)` - Luminance check on `surface0` so light and dark themes get balanced contrast.
- `withAlpha(color, alpha)` - Converts host hex/rgb colors into translucent fills.
- `tint(color, colors)` - Standard status pill fill (12% on light, 16% on dark).
- `raised(colors)` - Subtle hairline ring/elevation matching light and dark themes.
- `tabular` and `mono` - Standard numeric and monospace style snippets.
