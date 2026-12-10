import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "vite";
import { isSafePluginRelativePath, parseUiPluginManifest } from "../shared/ui-plugins.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pluginsRoot = join(root, "plugins");

export function discoverUiPlugins() {
  return readdirSync(pluginsRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
    .flatMap((entry) => {
      const directory = join(pluginsRoot, entry.name);
      const manifestPath = join(directory, "manifest.json");
      if (!existsSync(manifestPath)) return [];

      const parsed = parseUiPluginManifest(JSON.parse(readFileSync(manifestPath, "utf8")));
      if (!parsed.ok) throw new Error(`${manifestPath}: ${parsed.error}`);
      if (parsed.value.id !== entry.name) {
        throw new Error(`${manifestPath}: plugin id must match its directory name.`);
      }
      if (!isSafePluginRelativePath(parsed.value.entry)) {
        throw new Error(`${manifestPath}: entry must be a safe relative path.`);
      }

      const configFile = join(directory, "vite.config.ts");
      if (!existsSync(configFile)) {
        throw new Error(`${directory}: UI plugins must provide vite.config.ts.`);
      }

      return [{ id: parsed.value.id, directory, manifestPath, manifest: parsed.value, configFile }];
    })
    .sort((a, b) => a.id.localeCompare(b.id));
}

export async function buildUiPlugins() {
  for (const plugin of discoverUiPlugins()) {
    await build({ configFile: plugin.configFile });
    if (!existsSync(resolve(plugin.directory, plugin.manifest.entry))) {
      throw new Error(`${plugin.id}: build did not produce ${plugin.manifest.entry}.`);
    }
  }
}

export function stageUiPlugins(outputRoot) {
  for (const plugin of discoverUiPlugins()) {
    const outputDirectory = join(outputRoot, plugin.id);
    for (const relativePath of [plugin.manifest.entry, plugin.manifest.icon].filter(Boolean)) {
      const source = resolve(plugin.directory, relativePath);
      if (!existsSync(source)) {
        if (relativePath === plugin.manifest.icon) continue;
        throw new Error(`${plugin.id}: missing built entry ${relativePath}.`);
      }
      const target = join(outputDirectory, relativePath);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
    }
    copyFileSync(plugin.manifestPath, join(outputDirectory, "manifest.json"));
  }
}

