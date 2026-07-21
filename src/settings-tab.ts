import { App, PluginSettingTab, Setting } from "obsidian";
import type GraphStylerPlugin from "./main";
import { ACCENT, applyPreset, PRESETS } from "./presets";
import { SettingsGraphPreview } from "./settings-preview";
import type { AttachmentShape, EdgeColorMode, GraphStylerSettings, NodeShape, SizeMode } from "./types";

type SegmentOption<T extends string> = { value: T; label: string };

export class GraphStylerSettingsTab extends PluginSettingTab {
  private preview: SettingsGraphPreview | null = null;

  constructor(app: App, private readonly plugin: GraphStylerPlugin) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("graph-styler-settings");

    const hero = containerEl.createDiv({ cls: "graph-styler-settings-hero" });
    hero.createEl("h2", { text: "Graph Styler" });
    hero.createEl("p", { text: "Color, shape, and explore your vault in two or three dimensions." });

    const previewEl = containerEl.createDiv();
    this.preview = new SettingsGraphPreview(previewEl, () => {
      void this.plugin.activateView();
    });
    this.preview.render(this.plugin.settings);

    this.addSection("View");
    new Setting(containerEl)
      .setName("3D graph")
      .setDesc("Floating depth view with glow, orbit, and zoom.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.view3D).onChange(async (value) => {
          await this.patch({ view3D: value });
        }),
      );
    new Setting(containerEl)
      .setName("Auto-rotate")
      .setDesc("Slowly orbit the camera while the 3D view is idle.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.autoRotate).onChange(async (value) => {
          await this.patch({ autoRotate: value });
        }),
      );
    this.addSliderSetting("Globe radius", "Set the diameter of the 3D globe layout.", 8, 24, 1, "globeRadius");
    this.addSliderSetting("Globe stretch", "Let each cluster gently expand across the globe surface.", 0, 0.45, 0.01, "globePulse");

    this.addSection("Layout & spacing");
    this.addSliderSetting("Graph spacing", "Spread clusters further apart before the graph settles.", 0.6, 2.5, 0.1, "layoutSpacing");
    this.addSliderSetting("Link length", "Set the preferred distance between connected notes.", 0.5, 2.4, 0.1, "linkDistance");
    this.addSliderSetting("Node repulsion", "Control how strongly nearby nodes push apart.", 0.25, 2.5, 0.05, "nodeRepulsion");

    this.addSection("Presets");
    const presetGrid = containerEl.createDiv({ cls: "graph-styler-presets" });
    for (const preset of PRESETS) {
      const button = presetGrid.createEl("button", {
        cls: `graph-styler-preset${this.plugin.settings.activePreset === preset.id ? " is-active" : ""}`,
        attr: { type: "button", "aria-label": `Apply ${preset.label} color preset` },
      });
      const dots = button.createDiv({ cls: "graph-styler-preset-dots" });
      for (const color of preset.colors) {
        const dot = dots.createSpan({ cls: "graph-styler-preset-dot" });
        dot.style.backgroundColor = color;
      }
      button.createSpan({ text: preset.label });
      button.addEventListener("click", async () => {
        await this.plugin.replaceSettings(applyPreset(this.plugin.settings, preset.id));
        this.display();
      });
    }

    this.addSection("Color groups");
    const groupList = containerEl.createDiv({ cls: "graph-styler-group-list" });
    this.plugin.settings.colorGroups.forEach((group, index) => {
      const setting = new Setting(groupList).setClass("graph-styler-group-setting");
      setting.infoEl.empty();
      setting.addColorPicker((picker) =>
        picker.setValue(group.color).onChange(async (color) => {
          const colorGroups = this.plugin.settings.colorGroups.map((item, itemIndex) =>
            itemIndex === index ? { ...item, color } : item,
          );
          await this.patch({ colorGroups, activePreset: "custom" });
        }),
      );
      setting.addText((text) =>
        text
          .setPlaceholder("Group name")
          .setValue(group.name)
          .onChange(async (name) => this.updateGroup(index, { name })),
      );
      setting.addText((text) =>
        text
          .setPlaceholder("tag: #research or folder: Projects/")
          .setValue(group.rule)
          .onChange(async (rule) => this.updateGroup(index, { rule })),
      );
      setting.addExtraButton((button) =>
        button
          .setIcon("trash-2")
          .setTooltip(`Remove ${group.name}`)
          .onClick(async () => {
            const colorGroups = this.plugin.settings.colorGroups.filter((_, itemIndex) => itemIndex !== index);
            await this.patch({ colorGroups, activePreset: "custom" });
            this.display();
          }),
      );
    });
    new Setting(containerEl)
      .setName("Add color group")
      .setDesc("Rules support “tag:” and “folder:” prefixes.")
      .addButton((button) =>
        button.setButtonText("Add group").setCta().onClick(async () => {
          const colorGroups = [
            ...this.plugin.settings.colorGroups,
            {
              id: globalThis.crypto.randomUUID(),
              name: "New group",
              rule: "tag: #tag",
              color: ACCENT,
            },
          ];
          await this.patch({ colorGroups, activePreset: "custom" });
          this.display();
        }),
      );

    this.addSection("Node size");
    this.addSegmentedSetting<SizeMode>(
      "Size nodes by",
      "Choose which vault signal controls node size.",
      [
        { value: "connections", label: "Connections" },
        { value: "backlinks", label: "Backlinks" },
        { value: "fixed", label: "Fixed" },
      ],
      this.plugin.settings.sizeBy,
      async (sizeBy) => this.patch({ sizeBy }),
    );
    new Setting(containerEl)
      .setName("Size scale")
      .setDesc("Scale every node without changing their relative importance.")
      .addSlider((slider) =>
        slider
          .setLimits(0.5, 2, 0.1)
          .setValue(this.plugin.settings.sizeScale)
          .setDynamicTooltip()
          .onChange(async (value) => this.patch({ sizeScale: value })),
      );
    this.addSliderSetting("Base radius", "Set the minimum size for quiet notes.", 5, 22, 1, "nodeBaseSize");
    this.addSliderSetting("Maximum radius", "Cap the size of highly connected notes.", 14, 72, 1, "nodeMaxSize");

    this.addSection("Advanced nodes");
    this.addSliderSetting("Node opacity", "Fade non-active notes without changing their colors.", 0.2, 1, 0.05, "nodeOpacity");
    this.addSliderSetting("Glow intensity", "Control the halo around nodes in 2D and 3D.", 0, 1.5, 0.05, "nodeGlow");
    this.addSliderSetting("Outline thickness", "Strengthen node borders and the active note ring.", 0, 4, 0.1, "nodeBorderWidth");
    this.addSliderSetting("Active note scale", "Make the currently open note stand out.", 1, 1.8, 0.05, "activeNodeScale");
    new Setting(containerEl)
      .setName("Attachment shape")
      .setDesc("Optionally give linked non-Markdown files a distinct shape.")
      .addDropdown((dropdown) =>
        dropdown
          .addOption("inherit", "Use default")
          .addOption("circle", "Circle")
          .addOption("square", "Square")
          .addOption("diamond", "Diamond")
          .addOption("hexagon", "Hexagon")
          .setValue(this.plugin.settings.attachmentShape)
          .onChange(async (attachmentShape) => this.patch({ attachmentShape: attachmentShape as AttachmentShape })),
      );

    this.addSection("Edges");
    this.addSegmentedSetting<EdgeColorMode>(
      "Edge color",
      "Use the source group color or a quiet neutral line.",
      [
        { value: "group", label: "By group" },
        { value: "neutral", label: "Neutral" },
      ],
      this.plugin.settings.edgeColorMode,
      async (edgeColorMode) => this.patch({ edgeColorMode }),
    );
    new Setting(containerEl)
      .setName("Thickness")
      .addSlider((slider) =>
        slider
          .setLimits(0.5, 2.5, 0.1)
          .setValue(this.plugin.settings.edgeThickness)
          .setDynamicTooltip()
          .onChange(async (value) => this.patch({ edgeThickness: value })),
      );
    new Setting(containerEl)
      .setName("Curved lines")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.curvedEdges).onChange(async (value) => {
          await this.patch({ curvedEdges: value });
        }),
      );
    this.addSliderSetting("Curve amount", "Increase the bend in curved edge paths.", 0, 1.6, 0.1, "edgeCurve");
    new Setting(containerEl)
      .setName("Always show node links")
      .setDesc("Draw links through the globe so connections stay visible while orbiting.")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.alwaysShowLinks).onChange(async (value) => {
          await this.patch({ alwaysShowLinks: value });
        }),
      );

    this.addSection("Labels");
    new Setting(containerEl)
      .setName("Show all labels")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.showAllLabels).onChange(async (value) => {
          await this.patch({ showAllLabels: value });
        }),
      );
    new Setting(containerEl)
      .setName("Always show open note")
      .addToggle((toggle) =>
        toggle.setValue(this.plugin.settings.alwaysShowOpenNoteLabel).onChange(async (value) => {
          await this.patch({ alwaysShowOpenNoteLabel: value });
        }),
      );
    new Setting(containerEl)
      .setName("Font size")
      .addSlider((slider) =>
        slider
          .setLimits(9, 16, 1)
          .setValue(this.plugin.settings.labelFontSize)
          .setDynamicTooltip()
          .onChange(async (value) => this.patch({ labelFontSize: value })),
      );
    this.addSliderSetting("Text fade threshold", "Hide labels when their rendered node size falls below this pixel threshold.", 0, 40, 1, "labelFadeThreshold");
    this.addSliderSetting("3D label limit", "Keep three-dimensional views readable by showing the most connected labels first.", 8, 120, 1, "threeLabelLimit");

    this.addSection("Node shape");
    this.addShapeSetting();
  }

  private addSection(title: string): void {
    this.containerEl.createEl("h3", { text: title, cls: "graph-styler-section-title" });
  }

  private async updateGroup(index: number, patch: { name?: string; rule?: string }): Promise<void> {
    const colorGroups = this.plugin.settings.colorGroups.map((group, itemIndex) =>
      itemIndex === index ? { ...group, ...patch } : group,
    );
    await this.patch({ colorGroups, activePreset: "custom" });
  }

  private async patch(patch: Partial<GraphStylerSettings>): Promise<void> {
    await this.plugin.patchSettings(patch);
    this.preview?.render(this.plugin.settings);
  }

  private addSliderSetting<K extends keyof GraphStylerSettings>(
    name: string,
    description: string,
    minimum: number,
    maximum: number,
    step: number,
    key: K,
  ): void {
    new Setting(this.containerEl)
      .setName(name)
      .setDesc(description)
      .addSlider((slider) =>
        slider
          .setLimits(minimum, maximum, step)
          .setValue(this.plugin.settings[key] as number)
          .setDynamicTooltip()
          .onChange(async (value) => this.patch({ [key]: value } as Partial<GraphStylerSettings>)),
      );
  }

  private addSegmentedSetting<T extends string>(
    name: string,
    description: string,
    options: SegmentOption<T>[],
    currentValue: T,
    onChange: (value: T) => Promise<void>,
  ): void {
    const setting = new Setting(this.containerEl).setName(name).setDesc(description);
    const control = setting.controlEl.createDiv({ cls: "graph-styler-segmented" });
    for (const option of options) {
      const button = control.createEl("button", {
        text: option.label,
        cls: option.value === currentValue ? "is-active" : "",
        attr: { type: "button", "aria-pressed": String(option.value === currentValue) },
      });
      button.addEventListener("click", async () => {
        await onChange(option.value);
        for (const sibling of Array.from(control.children)) {
          const active = sibling === button;
          sibling.toggleClass("is-active", active);
          sibling.setAttribute("aria-pressed", String(active));
        }
      });
    }
  }

  private addShapeSetting(): void {
    const setting = new Setting(this.containerEl).setName("Shape").setDesc("Use one shape across the graph.");
    const control = setting.controlEl.createDiv({ cls: "graph-styler-shapes" });
    const shapes: NodeShape[] = ["circle", "square", "diamond", "hexagon"];
    for (const shape of shapes) {
      const button = control.createEl("button", {
        cls: this.plugin.settings.nodeShape === shape ? "is-active" : "",
        attr: { type: "button", title: shape, "aria-label": shape, "aria-pressed": String(this.plugin.settings.nodeShape === shape) },
      });
      button.createSpan({ cls: `graph-styler-shape graph-styler-shape-${shape}` });
      button.addEventListener("click", async () => {
        await this.patch({ nodeShape: shape });
        for (const sibling of Array.from(control.children)) {
          const active = sibling === button;
          sibling.toggleClass("is-active", active);
          sibling.setAttribute("aria-pressed", String(active));
        }
      });
    }
  }
}
