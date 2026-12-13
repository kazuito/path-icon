import { describe, expect, it } from "bun:test";
import { getIcon } from "../src/index.ts";

describe("getIcon (folder)", () => {
  it("matches plain folder name", () => {
    const r = getIcon("src", { isFolder: true });
    expect(r?.name).toBe("folder-src");
    expect(r?.source).toBe("folderNames");
    expect(r?.filename).toBe("folder-src.svg");
  });

  it("matches expanded folder-name variants", () => {
    for (const p of [".src", "_src", "-src", "__src__"]) {
      const r = getIcon(p, { isFolder: true });
      expect(r?.name, `for ${p}`).toBe("folder-src");
    }
  });

  it("uses -open suffix when open=true", () => {
    const r = getIcon("src", { isFolder: true, open: true });
    expect(r?.name).toBe("folder-src");
    expect(r?.filename).toBe("folder-src-open.svg");
  });

  it("matches node_modules", () => {
    const r = getIcon("packages/node_modules", {
      isFolder: true,
    });
    expect(r?.name).toBe("folder-node");
  });

  it("matches parent/name folder keys before the basename", () => {
    const cases: Array<[string, string]> = [
      [".github/workflows", "folder-gh-workflows"],
      ["repo/.github/workflows/", "folder-gh-workflows"],
      ["repo\\.github\\ISSUE_TEMPLATE", "folder-template"],
      ["__github/workflows__", "folder-gh-workflows"],
      ["prisma/schema", "folder-prisma"],
      ["src/schema", "folder-class"],
    ];
    for (const [p, name] of cases) {
      const r = getIcon(p, { isFolder: true });
      expect(r.name, `for ${p}`).toBe(name);
      expect(r.source, `for ${p}`).toBe("folderNames");
    }
  });

  it("falls back to default folder for unknown", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
    });
    expect(r?.source).toBe("default");
    expect(r?.name).toBe("folder");
  });

  it("default folder open uses -open filename", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
      open: true,
    });
    expect(r?.filename).toBe("folder-open.svg");
  });

  it("returns null with fallback=none for unknown folder", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
      fallback: "none",
    });
    expect(r).toBeNull();
  });

  it("ignores trailing slash", () => {
    const r = getIcon("src/", { isFolder: true });
    expect(r?.name).toBe("folder-src");
  });

  it("normalizes Windows separators in folder paths", () => {
    const r = getIcon("project\\src", { isFolder: true });
    expect(r?.name).toBe("folder-src");
  });

  it("matches folder name case-insensitively", () => {
    const r = getIcon("SRC", { isFolder: true });
    expect(r?.name).toBe("folder-src");
  });

  it("returns folder type and source on a miss with default fallback", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
    });
    expect(r?.type).toBe("folder");
    expect(r?.source).toBe("default");
  });

  it("fallback='file' on a missed folder returns file default", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
      fallback: "file",
    });
    expect(r?.type).toBe("file");
    expect(r?.name).toBe("file");
    expect(r?.source).toBe("default");
  });

  it("languageId option does not affect folder resolution", () => {
    const r = getIcon("totally-unknown-folder-xyz", {
      isFolder: true,
      languageId: "rust",
      fallback: "none",
    });
    expect(r).toBeNull();
  });

  it("returns empty string folder as default", () => {
    const r = getIcon("", { isFolder: true });
    expect(r?.source).toBe("default");
    expect(r?.name).toBe("folder");
  });

  it("returns empty filename as null with fallback=none", () => {
    const r = getIcon("", {
      isFolder: true,
      fallback: "none",
    });
    expect(r).toBeNull();
  });
});

describe("path edge cases", () => {
  it("resolves folders with repeated or trailing slashes", () => {
    expect(getIcon("src//", { isFolder: true }).name).toBe("folder-src");
    expect(getIcon(".github//workflows/", { isFolder: true }).name).toBe(
      "folder-gh-workflows",
    );
  });
});
