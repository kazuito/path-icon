import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as fileTables from "../src/generated/file-icons.ts";
import * as folderTables from "../src/generated/folder-icons.ts";
import { getIcon, getIconByLanguageId } from "../src/index.ts";

const DEFAULT_ACTIVE_ICON_PACK = "angular";
const FOLDER_THEME = "specific";
const SUBMODULE_PATH = "vendor/vscode-material-icon-theme";
const PROBE_PREFIX = "probe-root/deep";

type UpstreamIcon = {
  name: string;
  fileNames?: string[];
  fileExtensions?: string[];
  folderNames?: string[];
  rootFolderNames?: string[];
  ids?: string[];
  disabled?: boolean;
  enabledFor?: string[];
  clone?: unknown;
};

type Exclusion =
  | "theme variant (_light / _highContrast)"
  | "gated by a non-default icon pack"
  | "disabled upstream"
  | "language icon without ids";

function upstreamDir(root: string): string {
  const env = process.env.MATERIAL_ICON_THEME_REPO;
  const dir = env
    ? env.replace(/^~/, homedir())
    : resolve(root, SUBMODULE_PATH);
  if (!existsSync(resolve(dir, "package.json"))) {
    throw new Error(
      `upstream repo not found at ${dir}. Run 'git submodule update --init --recursive'.`,
    );
  }
  return dir;
}

async function loadUpstream(dir: string) {
  const load = (file: string) =>
    import(pathToFileURL(resolve(dir, "src/core/icons", file)).href);
  const [{ fileIcons }, { folderIcons }, { languageIcons }] = await Promise.all(
    [load("fileIcons.ts"), load("folderIcons.ts"), load("languageIcons.ts")],
  );
  const theme = (
    folderIcons as Array<{ name: string; icons?: UpstreamIcon[] }>
  ).find((t) => t.name === FOLDER_THEME);
  if (!theme) throw new Error(`folder theme '${FOLDER_THEME}' not found`);
  return {
    fileIcons: fileIcons as { icons: UpstreamIcon[] },
    folderTheme: theme,
    languageIcons: languageIcons as UpstreamIcon[],
  };
}

const isEnabled = (icon: UpstreamIcon) =>
  !icon.disabled &&
  icon.clone === undefined &&
  (!icon.enabledFor || icon.enabledFor.includes(DEFAULT_ACTIVE_ICON_PACK));

const hasAssociations = (icon: UpstreamIcon) =>
  [icon.fileNames, icon.fileExtensions, icon.folderNames, icon.ids].some(
    (keys) => (keys?.length ?? 0) > 0,
  );

const folderNameVariants = (n: string) => [
  n,
  `.${n}`,
  `_${n}`,
  `-${n}`,
  `__${n}__`,
];

function checkInventory(
  dir: string,
  upstream: Awaited<ReturnType<typeof loadUpstream>>,
): string[] {
  const svgs = new Set(
    readdirSync(resolve(dir, "icons"))
      .filter((f) => f.endsWith(".svg"))
      .map((f) => f.slice(0, -".svg".length)),
  );
  const inventory = [...svgs].filter(
    (n) => !(n.endsWith("-open") && svgs.has(n.slice(0, -"-open".length))),
  );

  const probes: Array<[string, boolean]> = [
    ...Object.keys(fileTables.fileNames).map((k): [string, boolean] => [
      `${PROBE_PREFIX}/${k}`,
      false,
    ]),
    ...Object.keys(fileTables.fileNamesWithPath).map((k): [string, boolean] => [
      `${PROBE_PREFIX}/${k}`,
      false,
    ]),
    ...Object.keys(fileTables.fileExtensions).map((k): [string, boolean] => [
      `${PROBE_PREFIX}/zz-probe.${k}`,
      false,
    ]),
    ...Object.keys(folderTables.folderNames).map((k): [string, boolean] => [
      `${PROBE_PREFIX}/${k}/`,
      true,
    ]),
  ];
  const reachable = new Set<string>([
    fileTables.defaultFile,
    folderTables.defaultFolder,
  ]);
  for (const [probe, isFolder] of probes) {
    const hit = getIcon(probe, { isFolder, fallback: "none" });
    if (hit) reachable.add(hit.name);
  }
  const languageOnly = new Set(Object.values(fileTables.languageIds));

  const definitions = new Map<string, UpstreamIcon[]>();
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
    const packGated = (d: UpstreamIcon) =>
      d.disabled ||
      (d.enabledFor !== undefined &&
        !d.enabledFor.includes(DEFAULT_ACTIVE_ICON_PACK));
    return defs.every(packGated) ? "gated by a non-default icon pack" : null;
  };

  const excluded = new Map<Exclusion, string[]>();
  const failures: string[] = [];
  let reachableCount = 0;
  for (const name of inventory.sort()) {
    if (reachable.has(name)) {
      reachableCount++;
      continue;
    }
    const reason = classify(name);
    if (reason) {
      excluded.set(reason, [...(excluded.get(reason) ?? []), name]);
    } else if (languageOnly.has(name)) {
      failures.push(`${name}.svg: reachable only through languageId`);
    } else {
      failures.push(`${name}.svg: no resolution path`);
    }
  }

  console.log(
    `inventory: ${inventory.length} icons, ${reachableCount} reachable from a path`,
  );
  for (const [reason, names] of excluded) {
    console.log(`  excluded — ${reason}: ${names.length}`);
    console.log(`    ${names.join(" ")}`);
  }
  return failures;
}

function checkAssociations(
  upstream: Awaited<ReturnType<typeof loadUpstream>>,
): string[] {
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
  const dir = upstreamDir(root);
  const upstream = await loadUpstream(dir);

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
