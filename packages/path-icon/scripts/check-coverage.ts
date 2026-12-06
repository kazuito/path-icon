import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import * as fileTables from "../src/generated/file-icons.ts";
import * as folderTables from "../src/generated/folder-icons.ts";
import { getIcon, getIconByLanguageId } from "../src/index.ts";
import { languageIdAssociations } from "./language-id-extensions.ts";
import {
  findFolderTheme,
  folderNameVariants,
  isEnabled,
  isPackGated,
  loadUpstream,
  loadVscodeLanguageMap,
  resolveUpstreamDir,
  type UpstreamFileIcons,
  type UpstreamFolderTheme,
  type UpstreamIcon,
  type UpstreamLanguageIcon,
  type VscodeLanguageMap,
} from "./upstream.ts";

const PROBE_PREFIX = "probe-root/deep";

type Exclusion =
  | "theme variant (_light / _highContrast)"
  | "gated by a non-default icon pack"
  | "disabled upstream"
  | "language icon without ids"
  | "languageId only (allowlisted)";

/**
 * Icons whose only route is a language id, in VS Code too: the defining
 * extension's files all carry an extension that upstream `fileIcons.ts` maps
 * explicitly to another icon, and VS Code's extension selector outranks the
 * language-id selector (`.ext-file-icon` extra class in
 * https://github.com/microsoft/vscode/blob/main/src/vs/workbench/services/themes/browser/fileIconThemeData.ts).
 */
const LANGUAGE_ID_ONLY: Record<string, string> = {
  matlab:
    "via MATLAB extension (only `.m`) — https://github.com/mathworks/MATLAB-extension-for-vscode; upstream maps `m` to objective-c",
  "github-actions-workflow":
    "via GitHub Actions extension (filenamePatterns `**/.github/workflows/**/*.y{a,}ml` only) — https://github.com/github/vscode-github-actions; upstream maps `yml`/`yaml` to yaml",
};

type AnyIcon = UpstreamIcon & { ids?: string[] };

type Upstream = {
  fileIcons: UpstreamFileIcons;
  folderTheme: UpstreamFolderTheme;
  languageIcons: UpstreamLanguageIcon[];
  vscodeLanguages: VscodeLanguageMap["languages"];
};

const hasAssociations = (icon: AnyIcon) =>
  [icon.fileNames, icon.fileExtensions, icon.folderNames, icon.ids].some(
    (keys) => (keys?.length ?? 0) > 0,
  );

function checkInventory(dir: string, upstream: Upstream): string[] {
  const svgs = new Set(
    readdirSync(resolve(dir, "icons"))
      .filter((f) => f.endsWith(".svg"))
      .map((f) => f.slice(0, -".svg".length)),
  );
  const inventory = [...svgs].filter(
    (n) => !(n.endsWith("-open") && svgs.has(n.slice(0, -"-open".length))),
  );

  const sourcedExtensions = new Set(
    [
      ...upstream.fileIcons.icons
        .filter(isEnabled)
        .flatMap((icon) => icon.fileExtensions ?? []),
      ...[
        ...Object.entries(upstream.vscodeLanguages),
        ...Object.entries(languageIdAssociations),
      ]
        .filter(([id]) => id in fileTables.languageIds)
        .flatMap(([, assoc]) => assoc.extensions ?? []),
    ].map((ext) => ext.toLowerCase()),
  );
  const filePath = (k: string) => `${PROBE_PREFIX}/${k}`;
  const probes: Array<[string, boolean, string]> = [
    ...Object.entries(fileTables.fileNames).map(
      ([k, icon]): [string, boolean, string] => [filePath(k), false, icon],
    ),
    ...Object.entries(fileTables.fileNamesWithPath).map(
      ([k, icon]): [string, boolean, string] => [filePath(k), false, icon],
    ),
    ...Object.entries(fileTables.fileExtensions)
      .filter(([k]) => sourcedExtensions.has(k))
      .map(([k, icon]): [string, boolean, string] => [
        filePath(`zz-probe.${k}`),
        false,
        icon,
      ]),
    ...Object.entries(folderTables.folderNames).map(
      ([k, icon]): [string, boolean, string] => [`${filePath(k)}/`, true, icon],
    ),
  ];
  const languageIdIcons = new Set(Object.values(fileTables.languageIds));
  const reachable = new Set<string>([
    fileTables.defaultFile,
    folderTables.defaultFolder,
  ]);
  const failures: string[] = [];
  for (const [probe, isFolder, want] of probes) {
    const hit = getIcon(probe, { isFolder, fallback: "none" });
    if (hit?.name === want) reachable.add(want);
    else {
      failures.push(
        `generated key '${probe}': expected ${want}, got ${hit?.name ?? "no match"}`,
      );
    }
  }

  const definitions = new Map<string, AnyIcon[]>();
  for (const icon of [
    ...upstream.fileIcons.icons,
    ...(upstream.folderTheme.icons ?? []),
    ...upstream.languageIcons,
  ]) {
    definitions.set(icon.name, [...(definitions.get(icon.name) ?? []), icon]);
  }

  const classify = (name: string): Exclusion | null => {
    if (/_(light|highContrast)$/.test(name)) {
      return "theme variant (_light / _highContrast)";
    }
    const defs = definitions.get(name) ?? [];
    const enabled = defs.filter(isEnabled);
    if (defs.length === 0 || enabled.some(hasAssociations)) return null;
    if (enabled.length > 0) {
      return enabled.every((d) => d.ids?.length === 0)
        ? "language icon without ids"
        : null;
    }
    if (defs.every((d) => d.disabled)) return "disabled upstream";
    return defs.every((d) => d.disabled || isPackGated(d))
      ? "gated by a non-default icon pack"
      : null;
  };

  const excluded = new Map<Exclusion, string[]>();
  let reachableCount = 0;
  for (const name of inventory.sort()) {
    if (reachable.has(name)) {
      reachableCount++;
      continue;
    }
    const allowlisted =
      Object.hasOwn(LANGUAGE_ID_ONLY, name) && languageIdIcons.has(name)
        ? "languageId only (allowlisted)"
        : null;
    const reason: Exclusion | null = classify(name) ?? allowlisted;
    if (reason) {
      excluded.set(reason, [...(excluded.get(reason) ?? []), name]);
    } else if (languageIdIcons.has(name)) {
      failures.push(
        `${name}.svg: reachable only through languageId; add a sourced entry to language-id-extensions.ts, or a cited LANGUAGE_ID_ONLY entry if VS Code also shows it only by language id`,
      );
    } else {
      failures.push(`${name}.svg: no resolution path`);
    }
  }
  for (const name of Object.keys(LANGUAGE_ID_ONLY)) {
    if (reachable.has(name)) {
      failures.push(
        `LANGUAGE_ID_ONLY '${name}': now reachable from a real path; delete the entry`,
      );
    } else if (!languageIdIcons.has(name)) {
      failures.push(
        `LANGUAGE_ID_ONLY '${name}': not reachable through any languageId either`,
      );
    }
  }

  console.log(
    `inventory: ${inventory.length} icons, ${reachableCount} reachable from a real path`,
  );
  for (const [reason, names] of excluded) {
    console.log(`  excluded — ${reason}: ${names.length}`);
    console.log(`    ${names.join(" ")}`);
  }
  return failures;
}

function checkAssociations(upstream: Upstream): string[] {
  const failures: string[] = [];
  const expectFile = (
    probe: string,
    kind: string,
    key: string,
    want: string,
  ) => {
    const got = getIcon(probe);
    if (got.name !== want) {
      failures.push(
        `${kind} '${key}': expected ${want}, got ${got.name} (${got.source}) for '${probe}'`,
      );
    }
  };
  const segmentsOk = (kind: string, key: string) => {
    if (key.split("/").length <= 2) return true;
    failures.push(
      `${kind} '${key}': more than one parent segment; resolvers only match parent/basename`,
    );
    return false;
  };

  const fileNames = new Map<string, string>();
  const fileExtensions = new Map<string, string>();
  for (const icon of upstream.fileIcons.icons) {
    if (!isEnabled(icon)) continue;
    for (const k of icon.fileNames ?? [])
      fileNames.set(k.toLowerCase(), icon.name);
    for (const k of icon.fileExtensions ?? []) {
      fileExtensions.set(k.toLowerCase(), icon.name);
    }
  }
  for (const [key, want] of fileNames) {
    if (segmentsOk("fileName", key)) {
      expectFile(`${PROBE_PREFIX}/${key}`, "fileName", key, want);
    }
  }
  for (const [key, want] of fileExtensions) {
    if (!segmentsOk("fileExtension", key)) continue;
    const probe = key.startsWith(".")
      ? `${PROBE_PREFIX}/${key}`
      : `${PROBE_PREFIX}/zz-probe.${key}`;
    expectFile(probe, "fileExtension", key, want);
  }

  const folderNames = new Map<string, string>();
  for (const icon of upstream.folderTheme.icons ?? []) {
    if (!isEnabled(icon)) continue;
    for (const k of icon.folderNames ?? []) {
      for (const v of folderNameVariants(k.toLowerCase())) {
        folderNames.set(v, icon.name);
      }
    }
    if (icon.rootFolderNames?.length) {
      failures.push(
        `${icon.name}: rootFolderNames are not supported by the folder resolver`,
      );
    }
  }
  for (const [key, want] of folderNames) {
    if (!segmentsOk("folderName", key)) continue;
    const got = getIcon(`${PROBE_PREFIX}/${key}/`, { isFolder: true });
    if (got.name !== want) {
      failures.push(
        `folderName '${key}': expected ${want}, got ${got.name} (${got.source})`,
      );
    }
  }

  let languageIdCount = 0;
  for (const icon of upstream.languageIcons) {
    if (!isEnabled(icon)) continue;
    for (const id of icon.ids ?? []) {
      languageIdCount++;
      const got = getIconByLanguageId(id);
      if (got.name !== icon.name) {
        failures.push(
          `languageId '${id}': expected ${icon.name}, got ${got.name} (${got.source})`,
        );
      }
    }
  }

  console.log(
    `associations: ${fileNames.size} fileNames, ${fileExtensions.size} fileExtensions, ` +
      `${folderNames.size} folderNames (with variants), ${languageIdCount} languageIds`,
  );
  return failures;
}

async function main() {
  const root = resolve(import.meta.dirname, "..");
  const dir = resolveUpstreamDir(root);
  const { fileIcons, folderIcons, languageIcons } = await loadUpstream(dir);
  const upstream: Upstream = {
    fileIcons,
    folderTheme: findFolderTheme(folderIcons),
    languageIcons,
    vscodeLanguages: loadVscodeLanguageMap(root).languages,
  };

  const failures = [
    ...checkInventory(dir, upstream),
    ...checkAssociations(upstream),
  ];
  if (failures.length > 0) {
    console.error(`\n${failures.length} coverage failure(s):`);
    for (const f of failures) console.error(`  ${f}`);
    process.exit(1);
  }
  console.log("\nOK: every upstream icon and association is covered");
}

void main();
