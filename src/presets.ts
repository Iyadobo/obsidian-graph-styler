import type { GraphStylerSettings, PresetDefinition } from "./types";

export const ACCENT = "#b875f5";
export const FALLBACK_NODE_COLOR = "#7f8392";
export const AUTO_CLUSTER_COLORS = ["#7b8cff", "#45bfff", "#37c996", "#f2b84b", "#f47cad", "#a77af7", "#7bcf68"];

export const PRESETS: PresetDefinition[] = [
  {
    id: "sunset",
    label: "Sunset",
    colors: ["#fa7364", "#e98e32", "#e95b85", "#e171b2", "#c9a53b"],
  },
  {
    id: "forest",
    label: "Forest",
    colors: ["#45bd75", "#22b89b", "#87b642", "#a9953b", "#27b4b4"],
  },
  {
    id: "nebula",
    label: "Nebula",
    colors: ["#b875f5", "#5c95ef", "#e87fc1", "#28afcd", "#8f86f2"],
  },
  {
    id: "mono",
    label: "Mono",
    colors: ["#d9a9ff", "#af75e9", "#8855bf", "#663c96", "#492b6e"],
  },
];

const DEFAULT_GROUPS = [
  { name: "Projects", rule: "folder: Projects/" },
  { name: "Research", rule: "tag: #research" },
  { name: "Journal", rule: "folder: Journal/" },
  { name: "People", rule: "tag: #people" },
  { name: "Ideas", rule: "tag: #idea" },
];

export const DEFAULT_SETTINGS: GraphStylerSettings = {
  colorGroups: DEFAULT_GROUPS.map((group, index) => ({
    id: `group-${index + 1}`,
    ...group,
    color: PRESETS[2]?.colors[index] ?? FALLBACK_NODE_COLOR,
  })),
  activePreset: "nebula",
  sizeBy: "connections",
  sizeScale: 1,
  nodeBaseSize: 9,
  nodeMaxSize: 34,
  nodeOpacity: 1,
  nodeGlow: 0.72,
  nodeBorderWidth: 0.8,
  activeNodeScale: 1.18,
  attachmentShape: "inherit",
  layoutSpacing: 1,
  linkDistance: 1,
  nodeRepulsion: 1,
  edgeColorMode: "group",
  edgeThickness: 1,
  edgeCurve: 1,
  curvedEdges: true,
  alwaysShowLinks: false,
  showAllLabels: true,
  alwaysShowOpenNoteLabel: true,
  labelFontSize: 11,
  labelFadeThreshold: 12,
  threeLabelLimit: 36,
  nodeShape: "circle",
  view3D: true,
  autoRotate: true,
  globeRadius: 13,
  globePulse: 0.16,
};

export function mergeSettings(saved: Partial<GraphStylerSettings> | null): GraphStylerSettings {
  const merged: GraphStylerSettings = {
    ...DEFAULT_SETTINGS,
    ...saved,
    colorGroups: saved?.colorGroups?.length
      ? saved.colorGroups.map((group, index) => ({
          id: group.id || `group-${Date.now()}-${index}`,
          name: group.name || `Group ${index + 1}`,
          rule: group.rule || "tag: #tag",
          color: group.color || FALLBACK_NODE_COLOR,
        }))
      : DEFAULT_SETTINGS.colorGroups.map((group) => ({ ...group })),
  };

  merged.sizeScale = clamp(merged.sizeScale, 0.5, 2);
  merged.nodeBaseSize = clamp(merged.nodeBaseSize, 5, 22);
  merged.nodeMaxSize = Math.max(merged.nodeBaseSize + 6, clamp(merged.nodeMaxSize, 14, 72));
  merged.nodeOpacity = clamp(merged.nodeOpacity, 0.2, 1);
  merged.nodeGlow = clamp(merged.nodeGlow, 0, 1.5);
  merged.nodeBorderWidth = clamp(merged.nodeBorderWidth, 0, 4);
  merged.activeNodeScale = clamp(merged.activeNodeScale, 1, 1.8);
  merged.attachmentShape = isNodeShape(merged.attachmentShape) ? merged.attachmentShape : "inherit";
  merged.layoutSpacing = clamp(merged.layoutSpacing, 0.6, 2.5);
  merged.linkDistance = clamp(merged.linkDistance, 0.5, 2.4);
  merged.nodeRepulsion = clamp(merged.nodeRepulsion, 0.25, 2.5);
  merged.edgeThickness = clamp(merged.edgeThickness, 0.5, 2.5);
  merged.edgeCurve = clamp(merged.edgeCurve, 0, 1.6);
  merged.labelFontSize = Math.round(clamp(merged.labelFontSize, 9, 16));
  merged.labelFadeThreshold = Math.round(clamp(merged.labelFadeThreshold, 0, 40));
  merged.threeLabelLimit = Math.round(clamp(merged.threeLabelLimit, 8, 120));
  merged.globeRadius = clamp(merged.globeRadius, 8, 24);
  merged.globePulse = clamp(merged.globePulse, 0, 0.45);
  return merged;
}

export function applyPreset(settings: GraphStylerSettings, presetId: PresetDefinition["id"]): GraphStylerSettings {
  const preset = PRESETS.find((candidate) => candidate.id === presetId);
  if (!preset) return settings;

  return {
    ...settings,
    activePreset: preset.id,
    colorGroups: settings.colorGroups.map((group, index) => ({
      ...group,
      color: preset.colors[index % preset.colors.length] ?? group.color,
    })),
  };
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, Number.isFinite(value) ? value : minimum));
}

function isNodeShape(value: unknown): value is GraphStylerSettings["nodeShape"] {
  return value === "circle" || value === "square" || value === "diamond" || value === "hexagon";
}
