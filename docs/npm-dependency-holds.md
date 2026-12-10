# npm dependency holds

Some npm packages in `package.json` are intentionally kept below their latest major version. This page records each hold, why it exists, and what needs to happen before it can be lifted. Check it before running an npm update, and update it whenever a hold is added or removed. Packages that are not listed here are not held and can be upgraded normally. Dependencies use `^` ranges, so add a hold here rather than pinning an exact version without explanation.

Last reviewed: 2026-12-09

## Tooling held at the current major version

After the npm upgrade in [#1471](https://github.com/sandialabs/slycat/issues/1471) these tools were intentionally kept on their current major versions because the tools that depend on them do not support the next major versions yet. Tracked in [#1477](https://github.com/sandialabs/slycat/issues/1477).

| Package | Range | Held below | Lift when |
| --- | --- | --- | --- |
| `eslint`, `@eslint/js` | `^9` | 10 | `eslint-plugin-react` supports ESLint 10, see [jsx-eslint/eslint-plugin-react#3977](https://github.com/jsx-eslint/eslint-plugin-react/issues/3977). As of 7.37.5 its peer range stops at `^9.7`. |
| `@babel/core`, `@babel/*` plugins and presets, `@babel/runtime` | `^7` | 8 | Planned as its own upgrade, with time to update the Babel config and verify that the app still builds and tests pass. |
| `typescript` | `^6` | 7 | `typescript-eslint` supports TypeScript 7, see [typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940). As of 8.75.0 its peer range is `>=4.8.4 <6.1.0`. |

The `^` ranges already keep these on their current major version, so a plain `npm update` will not move them. Do not bump them with `npm install <pkg>@latest` until the condition in the last column is met.

## d3 version 3 alongside d3 version 7

| Package | Range | Notes |
| --- | --- | --- |
| `d3` | `^3` | Legacy code still uses the d3 v3 API and has not been converted yet. |
| `@types/d3` | `^3` | Types for the v3 package above. |
| `d3v7` | `npm:d3@^7.8.5` | Alias used by newer code and by `d3fc`. |
| `@types/d3v7` | `npm:@types/d3@^7.4.0` | Types for the v7 alias. |

Both versions are installed on purpose. Code that imports `d3` gets version 3, and code that imports `d3v7` gets version 7. New code should use `d3v7`. Once all legacy code has been converted to the v7 API, `d3` and `@types/d3` can be upgraded or removed and the `d3v7` alias retired.

## layout-jquery3 held below version 2

| Package | Range | Held below | Lift when |
| --- | --- | --- | --- |
| `layout-jquery3` | `^1.9.1` | 2 | Slycat moves to jQuery 4. Version 2.0.0 requires jQuery 4 and jQuery UI 1.14, and drops jQuery Migrate. |

## slickgrid held at version 5

| Package | Range | Held below | Lift when |
| --- | --- | --- | --- |
| `slickgrid` | `^5` | 6 | The v6 upgrade is done as its own issue and pull request. |

Version 6 removes the SortableJS dependency, so the `sortablejs` imports and `window.Sortable` assignments in the five model tables (and `@types/sortablejs`) have to go. It also renames the `.ui-widget` and `.ui-state-*` classes to `.slick-widget` and `.slick-state-*`, which affects the selectors in `web-server/css/slick-slycat-theme.scss` and the plugin CSS that styles `.slick-header-column`. Every model table needs a manual check of sorting, selection, color highlighting, header buttons and DAC table editing. See the [v6 migration guide](https://6pac.github.io/SlickGrid/migration/v6).

## Known vulnerabilities left in place

As of the last review, `npm audit` reports 29 moderate vulnerabilities and no high or critical ones. They all trace back to older versions of `glob` and `minimatch` that other packages depend on. Fixed releases of both exist (`glob` 15 and `minimatch` 11.0.12), but the packages that depend on them still require the older versions.

| Advisory | Package | Severity | Pulled in by |
| --- | --- | --- | --- |
| [GHSA-c6wh-w8c3-cv3g](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g) | `glob` <=14.0.5 | moderate | `vtk.js` (through `shelljs` 0.8.5), `jest`, `clean-webpack-plugin`, `typed-css-modules`, `typescript-plugin-css-modules`, `@babel/cli`, `babel-plugin-module-resolver` |
| [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4) | `glob` >=9.0.0 <13.0.7 | moderate | Development tools only |
| [GHSA-qxr8-q827-836c](https://github.com/advisories/GHSA-qxr8-q827-836c) | `glob` >=13.0.5 <=14.0.5 | moderate | Development tools only |
| [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249) | `minimatch` >=7.0.0 <11.0.1 | moderate | Development tools only |
| [GHSA-c859-jr93-m5j4](https://github.com/advisories/GHSA-c859-jr93-m5j4) | `minimatch` >=7.4.0 <=11.0.7 | moderate | Development tools only |

The production audit (`npm audit --omit=dev`) reports 3 moderate vulnerabilities, all from the first advisory through `vtk.js`, which pins `shelljs` 0.8.5 in its dependencies. `shelljs` is only used by vtk.js build scripts and is not included in the Slycat webpack bundle, so it does not reach the browser. No `vtk.js` release with a newer `shelljs` exists yet.

The rest are in build and test tooling that never ships to production. `npm audit fix --force` would resolve them only by downgrading or making breaking major changes to those tools, so they are left in place. Recheck these on each npm update.
