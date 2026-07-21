import { ItemView, Notice, setIcon, type WorkspaceLeaf } from "obsidian";
import { buildGraphData } from "./graph-data";
import type GraphStylerPlugin from "./main";
import { TwoDimensionalGraphRenderer, type ViewState2D } from "./renderer-2d";
import { ThreeDimensionalGraphRenderer, type ViewState3D } from "./renderer-3d";
import type { GraphData, GraphFilters, GraphNode, GraphStylerSettings } from "./types";

export const GRAPH_STYLER_VIEW_TYPE = "graph-styler-view";

interface DisposableRenderer {
  destroy(): void;
}

interface SettingsController {
  open(): void;
  openTabById(id: string): void;
}

export class GraphStylerView extends ItemView {
  private stageEl!: HTMLDivElement;
  private countEl!: HTMLSpanElement;
  private modeEl!: HTMLSpanElement;
  private renderer: DisposableRenderer | null = null;
  private refreshTimer: number | null = null;
  private railCollapsed = false;
  private savedView2D: ViewState2D | null = null;
  private savedView3D: ViewState3D | null = null;
  private lastData: GraphData | null = null;
  private readonly positionCache = new Map<string, { x: number; y: number; z: number }>();
  private layoutKey = "";
  private readonly filterButtons = new Map<keyof GraphFilters, HTMLButtonElement>();
  private readonly filters: GraphFilters = {
    tagRules: true,
    attachments: false,
    existingFiles: true,
  };

  constructor(leaf: WorkspaceLeaf, private readonly plugin: GraphStylerPlugin) {
    super(leaf);
  }

  getViewType(): string {
    return GRAPH_STYLER_VIEW_TYPE;
  }

  getDisplayText(): string {
    return "Graph Styler";
  }

  getIcon(): string {
    return "git-fork";
  }

  async onOpen(): Promise<void> {
    const root = this.contentEl;
    root.empty();
    root.addClass("graph-styler-view");

    const toolbar = root.createDiv({ cls: "graph-styler-toolbar" });
    const titleBlock = toolbar.createDiv({ cls: "graph-styler-title-block" });
    const titleRow = titleBlock.createDiv({ cls: "graph-styler-title-row" });
    titleRow.createSpan({ text: "Graph Styler", cls: "graph-styler-title" });
    this.modeEl = titleRow.createSpan({ cls: "graph-styler-mode" });
    this.countEl = titleBlock.createSpan({ cls: "graph-styler-count" });

    const actions = toolbar.createDiv({ cls: "graph-styler-actions" });
    this.createIconButton(actions, "refresh-cw", "Refresh graph", () => this.scheduleRefresh(true));
    this.createIconButton(actions, "settings-2", "Open Graph Styler settings", () => this.openSettings());

    this.stageEl = root.createDiv({ cls: "graph-styler-stage" });
    const filters = root.createDiv({ cls: "graph-styler-filters" });
    this.createFilter(filters, "tagRules", "Tags", "Use tag rules when assigning color groups");
    this.createFilter(filters, "attachments", "Attachments", "Include linked non-Markdown files");
    this.createFilter(filters, "existingFiles", "Existing files", "Include notes with no resolved links");
    this.refresh();
  }

  async onClose(): Promise<void> {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    this.renderer?.destroy();
    this.renderer = null;
  }

  scheduleRefresh(immediate: boolean): void {
    if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
    if (immediate) {
      this.refreshTimer = null;
      this.refresh();
      return;
    }
    this.refreshTimer = window.setTimeout(() => {
      this.refreshTimer = null;
      this.refresh();
    }, 260);
  }

  private refresh(): void {
    if (!this.stageEl?.isConnected) return;
    if (this.renderer instanceof TwoDimensionalGraphRenderer) this.savedView2D = this.renderer.getViewState();
    else if (this.renderer instanceof ThreeDimensionalGraphRenderer) this.savedView3D = this.renderer.getViewState();
    this.renderer?.destroy();
    this.renderer = null;
    this.stageEl.empty();

    const settings = this.plugin.settings;
    const layoutKey = [
      settings.layoutSpacing,
      settings.linkDistance,
      settings.nodeRepulsion,
      this.filters.tagRules,
      this.filters.attachments,
      this.filters.existingFiles,
    ].join("|");
    if (layoutKey !== this.layoutKey) {
      // Layout inputs changed: let the graph re-settle and the 2D camera refit.
      this.layoutKey = layoutKey;
      this.positionCache.clear();
      this.savedView2D = null;
    } else if (this.lastData) {
      for (const node of this.lastData.nodes) {
        this.positionCache.set(node.id, { x: node.x, y: node.y, z: node.z });
      }
    }

    const data = buildGraphData(this.app, this.plugin.settings.colorGroups, this.filters, this.plugin.settings);
    // Reapply remembered 2D positions (including manual drags) so re-renders don't scramble the layout.
    // ponytail: new nodes keep their fresh relaxed spots and may overlap cached ones until layout settings change.
    for (const node of data.nodes) {
      const cached = this.positionCache.get(node.id);
      if (cached) {
        node.x = cached.x;
        node.y = cached.y;
        node.z = cached.z;
      }
    }
    this.lastData = data;
    const visibleText = `${data.nodes.length.toLocaleString()} node${data.nodes.length === 1 ? "" : "s"}`;
    this.countEl.setText(data.truncated ? `${visibleText} · top ${data.nodes.length.toLocaleString()} of ${data.totalNodes.toLocaleString()}` : visibleText);
    this.modeEl.setText(this.plugin.settings.view3D ? "3D" : "2D");

    if (data.nodes.length === 0) {
      const empty = this.stageEl.createDiv({ cls: "graph-styler-empty" });
      setIcon(empty.createDiv({ cls: "graph-styler-empty-icon" }), "git-fork");
      empty.createEl("h3", { text: "Nothing to connect yet" });
      empty.createEl("p", { text: "Add links between notes, or turn on Existing files to include unlinked notes." });
      return;
    }

    const openNode = (node: GraphNode) => {
      void this.app.workspace.getLeaf(false).openFile(node.file);
    };

    if (this.plugin.settings.view3D) {
      try {
        this.renderer = new ThreeDimensionalGraphRenderer(this.stageEl, data, this.plugin.settings, openNode, this.savedView3D);
      } catch (error) {
        console.error("Graph Styler: WebGL renderer failed", error);
        this.stageEl.empty();
        this.modeEl.setText("2D fallback");
        new Notice("Graph Styler could not start WebGL, so this view is using 2D.");
        this.renderer = new TwoDimensionalGraphRenderer(this.stageEl, data, this.plugin.settings, openNode, this.savedView2D);
      }
    } else {
      this.renderer = new TwoDimensionalGraphRenderer(this.stageEl, data, this.plugin.settings, openNode, this.savedView2D);
    }
    this.createControlRail();
  }

  private createControlRail(): void {
    const rail = this.stageEl.createDiv({ cls: `graph-styler-control-rail${this.railCollapsed ? " is-collapsed" : ""}` });
    const header = rail.createDiv({ cls: "graph-styler-control-rail-header" });
    const title = header.createDiv();
    title.createEl("strong", { text: "Graph controls" });
    title.createSpan({ text: "Live changes" });
    const collapse = header.createEl("button", {
      cls: "graph-styler-rail-collapse",
      attr: { type: "button", "aria-label": this.railCollapsed ? "Expand graph controls" : "Collapse graph controls" },
    });
    setIcon(collapse, this.railCollapsed ? "panel-right-open" : "panel-right-close");
    collapse.addEventListener("click", () => {
      this.railCollapsed = !this.railCollapsed;
      this.scheduleRefresh(true);
    });
    if (this.railCollapsed) return;

    const modes = rail.createDiv({ cls: "graph-styler-rail-modes" });
    this.createRailModeButton(modes, "2D", false);
    this.createRailModeButton(modes, "3D", true);
    if (this.plugin.settings.view3D) {
      this.createRailSlider(rail, "Globe size", "globeRadius", 8, 24, 1, 0);
      this.createRailSlider(rail, "Cluster spread", "layoutSpacing", 0.6, 2.5, 0.1);
      this.createRailSlider(rail, "Surface stretch", "globePulse", 0, 0.45, 0.01, 2);
      this.createRailSlider(rail, "3D labels", "threeLabelLimit", 8, 120, 1, 0);
      this.createRailToggle(rail, "Auto-rotate", "autoRotate");
    } else {
      this.createRailSlider(rail, "Spacing", "layoutSpacing", 0.6, 2.5, 0.1);
      this.createRailSlider(rail, "Link length", "linkDistance", 0.5, 2.4, 0.1);
      this.createRailSlider(rail, "Repulsion", "nodeRepulsion", 0.25, 2.5, 0.05);
    }
    this.createRailSlider(rail, "Text threshold", "labelFadeThreshold", 0, 40, 1, 0);
    this.createRailToggle(rail, "Show text", "showAllLabels");
    this.createRailToggle(rail, "Always show links", "alwaysShowLinks");
    this.createRailSlider(rail, "Glow", "nodeGlow", 0, 1.5, 0.05);
    const more = rail.createEl("button", { text: "More settings", cls: "graph-styler-rail-more", attr: { type: "button" } });
    more.addEventListener("click", () => this.openSettings());
  }

  private createRailModeButton(parent: HTMLElement, label: string, view3D: boolean): void {
    const button = parent.createEl("button", {
      text: label,
      cls: this.plugin.settings.view3D === view3D ? "is-active" : "",
      attr: { type: "button", "aria-pressed": String(this.plugin.settings.view3D === view3D) },
    });
    button.addEventListener("click", () => {
      void this.plugin.patchSettings({ view3D });
    });
  }

  private createRailSlider<K extends keyof GraphStylerSettings>(
    parent: HTMLElement,
    label: string,
    key: K,
    minimum: number,
    maximum: number,
    step: number,
    decimals = 1,
  ): void {
    const row = parent.createDiv({ cls: "graph-styler-rail-slider" });
    const line = row.createDiv();
    line.createSpan({ text: label });
    const value = line.createSpan({ text: Number(this.plugin.settings[key]).toFixed(decimals) });
    const input = row.createEl("input", {
      type: "range",
      attr: { min: String(minimum), max: String(maximum), step: String(step), value: String(this.plugin.settings[key]) },
    });
    input.addEventListener("input", () => {
      const next = Number(input.value);
      value.setText(next.toFixed(decimals));
      void this.plugin.patchSettings({ [key]: next } as Partial<GraphStylerSettings>);
    });
  }

  private createRailToggle<K extends keyof GraphStylerSettings>(parent: HTMLElement, label: string, key: K): void {
    const row = parent.createDiv({ cls: "graph-styler-rail-toggle" });
    row.createSpan({ text: label });
    const toggle = row.createEl("input", { type: "checkbox" });
    toggle.checked = Boolean(this.plugin.settings[key]);
    toggle.addEventListener("change", () => {
      void this.plugin.patchSettings({ [key]: toggle.checked } as Partial<GraphStylerSettings>);
    });
  }

  private createIconButton(parent: HTMLElement, icon: string, label: string, onClick: () => void): void {
    const button = parent.createEl("button", {
      cls: "graph-styler-icon-button",
      attr: { type: "button", "aria-label": label, title: label },
    });
    setIcon(button, icon);
    button.addEventListener("click", onClick);
  }

  private createFilter(
    parent: HTMLElement,
    key: keyof GraphFilters,
    label: string,
    tooltip: string,
  ): void {
    const button = parent.createEl("button", {
      text: label,
      cls: `graph-styler-filter${this.filters[key] ? " is-active" : ""}`,
      attr: {
        type: "button",
        title: tooltip,
        "aria-pressed": String(this.filters[key]),
      },
    });
    button.addEventListener("click", () => {
      this.filters[key] = !this.filters[key];
      button.toggleClass("is-active", this.filters[key]);
      button.setAttribute("aria-pressed", String(this.filters[key]));
      this.scheduleRefresh(true);
    });
    this.filterButtons.set(key, button);
  }

  private openSettings(): void {
    const appWithSettings = this.app as typeof this.app & { setting?: SettingsController };
    if (!appWithSettings.setting) {
      new Notice("Open Settings → Community plugins → Graph Styler.");
      return;
    }
    appWithSettings.setting.open();
    appWithSettings.setting.openTabById(this.plugin.manifest.id);
  }
}
