import type { TFile } from "obsidian";

export type PresetId = "sunset" | "forest" | "nebula" | "mono" | "custom";
export type SizeMode = "connections" | "backlinks" | "fixed";
export type EdgeColorMode = "group" | "neutral";
export type NodeShape = "circle" | "square" | "diamond" | "hexagon";
export type AttachmentShape = NodeShape | "inherit";

export interface ColorGroup {
  id: string;
  name: string;
  rule: string;
  color: string;
}

export interface GraphStylerSettings {
  colorGroups: ColorGroup[];
  activePreset: PresetId;
  sizeBy: SizeMode;
  sizeScale: number;
  nodeBaseSize: number;
  nodeMaxSize: number;
  nodeOpacity: number;
  nodeGlow: number;
  nodeBorderWidth: number;
  activeNodeScale: number;
  attachmentShape: AttachmentShape;
  layoutSpacing: number;
  linkDistance: number;
  nodeRepulsion: number;
  edgeColorMode: EdgeColorMode;
  edgeThickness: number;
  edgeCurve: number;
  curvedEdges: boolean;
  alwaysShowLinks: boolean;
  showAllLabels: boolean;
  alwaysShowOpenNoteLabel: boolean;
  labelFontSize: number;
  labelFadeThreshold: number;
  threeLabelLimit: number;
  nodeShape: NodeShape;
  view3D: boolean;
  autoRotate: boolean;
  globeRadius: number;
  globePulse: number;
}

export interface GraphFilters {
  tagRules: boolean;
  attachments: boolean;
  existingFiles: boolean;
}

export interface GraphNode {
  id: string;
  label: string;
  file: TFile;
  tags: string[];
  groupIndex: number;
  color: string;
  connections: number;
  backlinks: number;
  x: number;
  y: number;
  z: number;
  clusterId: string;
  isAttachment: boolean;
  isActive: boolean;
}

export interface GraphEdge {
  id: string;
  source: GraphNode;
  target: GraphNode;
  weight: number;
}

export interface GraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
  totalNodes: number;
  truncated: boolean;
}

export interface PresetDefinition {
  id: Exclude<PresetId, "custom">;
  label: string;
  colors: string[];
}
