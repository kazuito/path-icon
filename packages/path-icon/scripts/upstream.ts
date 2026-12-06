import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { LanguageIdAssoc } from "./language-id-extensions.ts";

export const DEFAULT_ACTIVE_ICON_PACK = "angular";
export const FOLDER_THEME = "specific";
export const SUBMODULE_PATH = "vendor/vscode-material-icon-theme";
export const VSCODE_LANGUAGE_MAP_PATH =
  "scripts/generated/vscode-language-map.json";

export type VscodeLanguageMap = {
  vscodeTag: string;
  languages: Record<string, LanguageIdAssoc>;
};

export function loadVscodeLanguageMap(packageRoot: string): VscodeLanguageMap {
  return JSON.parse(
    readFileSync(resolve(packageRoot, VSCODE_LANGUAGE_MAP_PATH), "utf8"),
  );
}

export type UpstreamIcon = {
  name: string;
  fileNames?: string[];
  fileExtensions?: string[];
  folderNames?: string[];
  rootFolderNames?: string[];
  disabled?: boolean;
  enabledFor?: string[];
  clone?: unknown;
};

export type UpstreamLanguageIcon = UpstreamIcon & { ids: string[] };

export type UpstreamFolderTheme = {
  name: string;
  defaultIcon: { name: string };
  rootFolder?: { name: string };
  icons?: UpstreamIcon[];
};

export type UpstreamFileIcons = {
  defaultIcon: { name: string };
  icons: UpstreamIcon[];
};

export const FOLDER_VARIANTS: ReadonlyArray<readonly [string, string]> = [
  ["", ""],
  [".", ""],
  ["_", ""],
  ["-", ""],
  ["__", "__"],
];

export const folderNameVariants = (n: string) =>
  FOLDER_VARIANTS.map(([pre, suf]) => `${pre}${n}${suf}`);

export const isPackGated = (icon: UpstreamIcon) =>
  icon.enabledFor !== undefined &&
  !icon.enabledFor.includes(DEFAULT_ACTIVE_ICON_PACK);

export function isEnabled(icon: UpstreamIcon) {
  if (icon.disabled) return false;
  // Clone icons are dynamically generated at runtime by upstream and not
  // published as static SVGs, so they cannot be served from CDN.
  if (icon.clone !== undefined) return false;
  return !isPackGated(icon);
}

export function resolveUpstreamDir(packageRoot: string): string {
  const raw = process.env.MATERIAL_ICON_THEME_REPO;
  const dir = raw
    ? raw.replace(/^~/, homedir())
    : resolve(packageRoot, SUBMODULE_PATH);
  if (!existsSync(resolve(dir, "package.json"))) {
    throw new Error(
      `upstream repo not found at ${dir}.\n` +
        (raw
          ? "Check MATERIAL_ICON_THEME_REPO points at a valid clone of vscode-material-icon-theme."
          : `Run 'git submodule update --init --recursive' to fetch ${SUBMODULE_PATH}.`),
    );
  }
  return dir;
}

export async function loadUpstream(dir: string): Promise<{
  fileIcons: UpstreamFileIcons;
  folderIcons: UpstreamFolderTheme[];
  languageIcons: UpstreamLanguageIcon[];
}> {
  const load = (file: string) =>
    import(pathToFileURL(resolve(dir, "src/core/icons", file)).href);
  const [{ fileIcons }, { folderIcons }, { languageIcons }] = await Promise.all(
    [load("fileIcons.ts"), load("folderIcons.ts"), load("languageIcons.ts")],
  );
  return { fileIcons, folderIcons, languageIcons };
}

export function findFolderTheme(
  folderIcons: UpstreamFolderTheme[],
): UpstreamFolderTheme {
  const theme = folderIcons.find((t) => t.name === FOLDER_THEME);
  if (!theme) throw new Error(`folder theme '${FOLDER_THEME}' not found`);
  return theme;
}
