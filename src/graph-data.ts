import { getAllTags, type App, type TFile } from "obsidian";
import { AUTO_CLUSTER_COLORS, FALLBACK_NODE_COLOR } from "./presets";
import type { ColorGroup, GraphData, GraphEdge, GraphFilters, GraphNode, GraphStylerSettings } from "./types";

const MAX_VISIBLE_NODES = 750;

interface EdgeRecord {
  source: string;
  target: string;
  weight: number;
}

export function buildGraphData(
  app: App,
  groups: ColorGroup[],
  filters: GraphFilters,
  layout: Pick<GraphStylerSettings, "layoutSpacing" | "linkDistance" | "nodeRepulsion">,
): GraphData {
  const markdownFiles = app.vault.getMarkdownFiles();
  const files = filters.attachments ? app.vault.getFiles() : markdownFiles;
  const fileByPath = new Map(files.map((file) => [file.path, file]));
  const edgeRecords = collectEdges(app, fileByPath);
  const totalDegree = new Map<string, number>();

  for (const edge of edgeRecords) {
    totalDegree.set(edge.source, (totalDegree.get(edge.source) ?? 0) + edge.weight);
    totalDegree.set(edge.target, (totalDegree.get(edge.target) ?? 0) + edge.weight);
  }

  const activePath = app.workspace.getActiveFile()?.path;
  const eligibleFiles = files.filter((file) =>
    filters.existingFiles || (totalDegree.get(file.path) ?? 0) > 0 || file.path === activePath,
  );
  const rankedFiles = [...eligibleFiles].sort((a, b) => {
    if (a.path === activePath) return -1;
    if (b.path === activePath) return 1;
    const degreeDifference = (totalDegree.get(b.path) ?? 0) - (totalDegree.get(a.path) ?? 0);
    return degreeDifference || a.path.localeCompare(b.path);
  });
  const visibleFiles = rankedFiles.slice(0, MAX_VISIBLE_NODES);
  const visiblePaths = new Set(visibleFiles.map((file) => file.path));
  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();

  for (const edge of edgeRecords) {
    if (!visiblePaths.has(edge.source) || !visiblePaths.has(edge.target)) continue;
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + edge.weight);
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + edge.weight);
  }

  const nodes = visibleFiles.map((file, index) =>
    createNode(app, file, groups, filters, incoming, outgoing, activePath, index, layout.layoutSpacing),
  );
  const nodeByPath = new Map(nodes.map((node) => [node.id, node]));
  const edges: GraphEdge[] = [];

  for (const record of edgeRecords) {
    const source = nodeByPath.get(record.source);
    const target = nodeByPath.get(record.target);
    if (!source || !target || source === target) continue;
    edges.push({
      id: `${source.id}\u2192${target.id}`,
      source,
      target,
      weight: record.weight,
    });
  }

  relaxPositions(nodes, edges, layout);
  return {
    nodes,
    edges,
    totalNodes: eligibleFiles.length,
    truncated: eligibleFiles.length > MAX_VISIBLE_NODES,
  };
}

function collectEdges(app: App, fileByPath: Map<string, TFile>): EdgeRecord[] {
  const edges: EdgeRecord[] = [];
  const resolvedLinks = app.metadataCache.resolvedLinks;

  for (const [source, targets] of Object.entries(resolvedLinks)) {
    if (!fileByPath.has(source)) continue;
    for (const [target, weight] of Object.entries(targets)) {
      if (!fileByPath.has(target) || target === source) continue;
      edges.push({ source, target, weight });
    }
  }

  return edges;
}

function createNode(
  app: App,
  file: TFile,
  groups: ColorGroup[],
  filters: GraphFilters,
  incoming: Map<string, number>,
  outgoing: Map<string, number>,
  activePath: string | undefined,
  index: number,
  layoutSpacing: number,
): GraphNode {
  const cache = file.extension === "md" ? app.metadataCache.getFileCache(file) : null;
  const tags = (cache ? getAllTags(cache) ?? [] : []).map((tag) => tag.toLocaleLowerCase());
  const groupIndex = groups.findIndex((group) => matchesGroup(file, tags, group, filters.tagRules));
  const connections = (incoming.get(file.path) ?? 0) + (outgoing.get(file.path) ?? 0);
  const position = seededPosition(file.path, Math.max(groupIndex, 0), index, layoutSpacing);
  const clusterId = groupIndex >= 0 ? groups[groupIndex]?.name ?? "Group" : file.parent?.path || "Loose notes";

  return {
    id: file.path,
    label: file.basename,
    file,
    tags,
    groupIndex,
    color: groups[groupIndex]?.color ?? colorForCluster(clusterId),
    connections,
    backlinks: incoming.get(file.path) ?? 0,
    ...position,
    clusterId,
    isAttachment: file.extension !== "md",
    isActive: file.path === activePath,
  };
}

function colorForCluster(clusterId: string): string {
  if (!clusterId || clusterId === "Loose notes") return FALLBACK_NODE_COLOR;
  return AUTO_CLUSTER_COLORS[hashString(clusterId) % AUTO_CLUSTER_COLORS.length] ?? FALLBACK_NODE_COLOR;
}

function matchesGroup(file: TFile, tags: string[], group: ColorGroup, tagRulesEnabled: boolean): boolean {
  const separator = group.rule.indexOf(":");
  if (separator < 0) return false;
  const type = group.rule.slice(0, separator).trim().toLocaleLowerCase();
  const value = group.rule.slice(separator + 1).trim();
  if (!value) return false;

  if (type === "folder") {
    const normalizedRule = value.replace(/\\/g, "/").replace(/^\/+/, "").toLocaleLowerCase();
    return file.path.toLocaleLowerCase().startsWith(normalizedRule);
  }

  if (type === "tag" && tagRulesEnabled && file.extension === "md") {
    const normalizedTag = `#${value.replace(/^#/, "")}`.toLocaleLowerCase();
    return tags.some((tag) => tag === normalizedTag || tag.startsWith(`${normalizedTag}/`));
  }

  return false;
}

function seededPosition(path: string, groupIndex: number, index: number, spacing: number): { x: number; y: number; z: number } {
  const hash = hashString(path);
  const groupAngle = groupIndex * 2.399963229728653;
  const groupRadius = (groupIndex === 0 ? 0 : 170 + groupIndex * 26) * spacing;
  const centerX = Math.cos(groupAngle) * groupRadius;
  const centerY = Math.sin(groupAngle) * groupRadius;
  const localAngle = ((hash & 0xffff) / 0xffff) * Math.PI * 2;
  const localRadius = (38 + (((hash >>> 16) & 0xff) / 255) * 105 + Math.sqrt(index) * 2) * spacing;

  return {
    x: centerX + Math.cos(localAngle) * localRadius,
    y: centerY + Math.sin(localAngle) * localRadius,
    z: (((hash >>> 24) & 0xff) / 255 - 0.5) * 220 * spacing,
  };
}

function relaxPositions(
  nodes: GraphNode[],
  edges: GraphEdge[],
  layout: Pick<GraphStylerSettings, "layoutSpacing" | "linkDistance" | "nodeRepulsion">,
): void {
  if (nodes.length > 400) return;
  const connectedEdges = edges.slice(0, 2500);

  for (let iteration = 0; iteration < 36; iteration += 1) {
    for (const edge of connectedEdges) {
      const dx = edge.target.x - edge.source.x;
      const dy = edge.target.y - edge.source.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const pull = (distance - 118 * layout.layoutSpacing * layout.linkDistance) * 0.005;
      const offsetX = (dx / distance) * pull;
      const offsetY = (dy / distance) * pull;
      edge.source.x += offsetX;
      edge.source.y += offsetY;
      edge.target.x -= offsetX;
      edge.target.y -= offsetY;
    }

    for (let leftIndex = 0; leftIndex < nodes.length; leftIndex += 1) {
      const left = nodes[leftIndex];
      if (!left) continue;
      for (let rightIndex = leftIndex + 1; rightIndex < nodes.length; rightIndex += 1) {
        const right = nodes[rightIndex];
        if (!right) continue;
        let dx = right.x - left.x;
        let dy = right.y - left.y;
        let distance = Math.hypot(dx, dy);
        const repelDistance = 104 * layout.layoutSpacing;
        if (distance >= repelDistance) continue;
        if (distance < 0.01) {
          dx = ((hashString(left.id + right.id) & 1) === 0 ? -1 : 1) * 0.1;
          dy = 0.1;
          distance = Math.hypot(dx, dy);
        }
        const push = (repelDistance - distance) * 0.16 * layout.nodeRepulsion;
        const offsetX = (dx / distance) * push;
        const offsetY = (dy / distance) * push;
        left.x -= offsetX;
        left.y -= offsetY;
        right.x += offsetX;
        right.y += offsetY;
      }
    }
  }
}

function hashString(value: string): number {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
