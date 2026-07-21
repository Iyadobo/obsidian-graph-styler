import { Plugin } from "obsidian";
import { GraphStylerSettingsTab } from "./settings-tab";
import { GraphStylerView, GRAPH_STYLER_VIEW_TYPE } from "./graph-view";
import { DEFAULT_SETTINGS, mergeSettings } from "./presets";
import type { GraphStylerSettings } from "./types";

export default class GraphStylerPlugin extends Plugin {
  settings: GraphStylerSettings = mergeSettings(DEFAULT_SETTINGS);

  async onload(): Promise<void> {
    this.settings = mergeSettings((await this.loadData()) as Partial<GraphStylerSettings> | null);

    this.registerView(GRAPH_STYLER_VIEW_TYPE, (leaf) => new GraphStylerView(leaf, this));
    this.addRibbonIcon("git-fork", "Open Graph Styler", () => {
      void this.activateView();
    });
    this.addCommand({
      id: "open-graph-styler",
      name: "Open Graph Styler",
      callback: () => {
        void this.activateView();
      },
    });
    this.addCommand({
      id: "refresh-graph-styler",
      name: "Refresh Graph Styler",
      checkCallback: (checking) => {
        const leaves = this.app.workspace.getLeavesOfType(GRAPH_STYLER_VIEW_TYPE);
        if (leaves.length === 0) return false;
        if (!checking) this.refreshViews(true);
        return true;
      },
    });
    this.addSettingTab(new GraphStylerSettingsTab(this.app, this));

    const refresh = () => this.refreshViews(false);
    this.registerEvent(this.app.metadataCache.on("resolved", refresh));
    this.registerEvent(this.app.metadataCache.on("changed", refresh));
    this.registerEvent(this.app.vault.on("create", refresh));
    this.registerEvent(this.app.vault.on("delete", refresh));
    this.registerEvent(this.app.vault.on("rename", refresh));
    this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.refreshViews(false)));
  }

  onunload(): void {
    // Obsidian guideline: don't detach leaves in onunload, so the user's layout survives plugin updates.
  }

  async activateView(): Promise<void> {
    const existing = this.app.workspace.getLeavesOfType(GRAPH_STYLER_VIEW_TYPE)[0];
    const leaf = existing ?? this.app.workspace.getLeaf("tab");
    await leaf.setViewState({ type: GRAPH_STYLER_VIEW_TYPE, active: true });
    this.app.workspace.revealLeaf(leaf);
  }

  async replaceSettings(settings: GraphStylerSettings): Promise<void> {
    this.settings = mergeSettings(settings);
    await this.saveData(this.settings);
    // Debounced: rebuilding immediately would destroy in-graph rail controls mid-drag.
    this.refreshViews(false);
  }

  async patchSettings(patch: Partial<GraphStylerSettings>): Promise<void> {
    await this.replaceSettings({ ...this.settings, ...patch });
  }

  refreshViews(immediate: boolean): void {
    for (const leaf of this.app.workspace.getLeavesOfType(GRAPH_STYLER_VIEW_TYPE)) {
      const view = leaf.view;
      if (view instanceof GraphStylerView) view.scheduleRefresh(immediate);
    }
  }
}
