import type { GraphStylerSettings, NodeShape } from "./types";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

interface PreviewNode {
  x: number;
  y: number;
  signal: number;
  color: string;
  label: string;
  active?: boolean;
  attachment?: boolean;
}

export class SettingsGraphPreview {
  constructor(
    private readonly container: HTMLElement,
    private readonly openGraph: () => void,
  ) {}

  render(settings: GraphStylerSettings): void {
    this.container.empty();
    this.container.addClass("graph-styler-preview");

    const header = this.container.createDiv({ cls: "graph-styler-preview-header" });
    const copy = header.createDiv();
    copy.createEl("strong", { text: "Live preview" });
    copy.createEl("span", { text: "A tiny sample graph that updates as you tune it." });
    const openButton = header.createEl("button", {
      text: "Open graph",
      attr: { type: "button", "aria-label": "Open the full Graph Styler view" },
    });
    openButton.addEventListener("click", this.openGraph);

    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("class", "graph-styler-preview-canvas");
    svg.setAttribute("viewBox", "0 0 390 168");
    svg.setAttribute("role", "img");
    svg.setAttribute("aria-label", "Preview of current Graph Styler node and edge settings");
    this.container.append(svg);

    const surface = document.createElementNS(SVG_NAMESPACE, "rect");
    surface.setAttribute("width", "390");
    surface.setAttribute("height", "168");
    surface.setAttribute("rx", "10");
    surface.setAttribute("fill", "#0d0e14");
    svg.append(surface);

    const spacing = settings.layoutSpacing;
    const nodes: PreviewNode[] = [
      { x: 82 - (spacing - 1) * 14, y: 75, signal: 2, color: settings.colorGroups[0]?.color ?? "#b875f5", label: "Projects" },
      { x: 170, y: 47 - (spacing - 1) * 18, signal: 6, color: settings.colorGroups[1]?.color ?? "#5c95ef", label: "Research" },
      { x: 248 + (spacing - 1) * 17, y: 83, signal: 4, color: settings.colorGroups[2]?.color ?? "#e87fc1", label: "Notes", active: true },
      { x: 164, y: 126 + (spacing - 1) * 14, signal: 1, color: settings.colorGroups[3]?.color ?? "#28afcd", label: "Asset", attachment: true },
      { x: 316 + (spacing - 1) * 18, y: 131, signal: 3, color: settings.colorGroups[4]?.color ?? "#8f86f2", label: "Ideas" },
    ];
    const connections: Array<[number, number]> = [[0, 1], [1, 2], [0, 3], [3, 2], [2, 4], [1, 4]];

    for (const [fromIndex, toIndex] of connections) {
      const from = nodes[fromIndex];
      const to = nodes[toIndex];
      if (!from || !to) continue;
      const edge = document.createElementNS(SVG_NAMESPACE, "path");
      const curve = settings.curvedEdges ? 16 * settings.edgeCurve : 0;
      const midpointX = (from.x + to.x) / 2;
      const midpointY = (from.y + to.y) / 2;
      const dx = to.x - from.x;
      const dy = to.y - from.y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const direction = fromIndex % 2 === 0 ? 1 : -1;
      edge.setAttribute("d", curve > 0
        ? `M ${from.x} ${from.y} Q ${midpointX - (dy / distance) * curve * direction} ${midpointY + (dx / distance) * curve * direction} ${to.x} ${to.y}`
        : `M ${from.x} ${from.y} L ${to.x} ${to.y}`);
      edge.setAttribute("fill", "none");
      edge.setAttribute("stroke", settings.edgeColorMode === "group" ? from.color : "#717583");
      edge.setAttribute("stroke-opacity", settings.edgeColorMode === "group" ? "0.56" : "0.34");
      edge.setAttribute("stroke-width", String(settings.edgeThickness));
      svg.append(edge);
    }

    for (const node of nodes) {
      const radius = this.nodeRadius(node.signal, node.active, settings);
      const shape = this.createShape(node.attachment && settings.attachmentShape !== "inherit" ? settings.attachmentShape : settings.nodeShape, radius);
      shape.setAttribute("transform", `translate(${node.x} ${node.y})`);
      shape.setAttribute("fill", node.color);
      shape.setAttribute("fill-opacity", String(node.active ? 1 : settings.nodeOpacity));
      shape.setAttribute("stroke", node.active ? "#ffffff" : node.color);
      shape.setAttribute("stroke-width", String(node.active ? settings.nodeBorderWidth + 1.6 : settings.nodeBorderWidth));
      if (settings.nodeGlow > 0) {
        shape.style.filter = `drop-shadow(0 0 ${radius * settings.nodeGlow * 0.7}px ${node.color})`;
      }
      svg.append(shape);

      if (settings.showAllLabels || node.active) {
        const label = document.createElementNS(SVG_NAMESPACE, "text");
        label.setAttribute("x", String(node.x));
        label.setAttribute("y", String(node.y + radius + settings.labelFontSize + 2));
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("font-size", String(Math.max(9, settings.labelFontSize - 1)));
        label.setAttribute("fill", node.active ? "#fff" : "#c2c4cb");
        label.textContent = node.label;
        svg.append(label);
      }
    }
  }

  private nodeRadius(signal: number, active: boolean | undefined, settings: GraphStylerSettings): number {
    const radius = (settings.nodeBaseSize + Math.sqrt(signal) * 2.6) * settings.sizeScale;
    return Math.min(settings.nodeMaxSize, Math.max(4, radius * (active ? settings.activeNodeScale : 1))) * 0.52;
  }

  private createShape(shape: NodeShape, radius: number): SVGElement {
    if (shape === "circle") {
      const circle = document.createElementNS(SVG_NAMESPACE, "circle");
      circle.setAttribute("r", String(radius));
      return circle;
    }
    if (shape === "square") {
      const square = document.createElementNS(SVG_NAMESPACE, "rect");
      square.setAttribute("x", String(-radius));
      square.setAttribute("y", String(-radius));
      square.setAttribute("width", String(radius * 2));
      square.setAttribute("height", String(radius * 2));
      square.setAttribute("rx", String(Math.max(2, radius * 0.22)));
      return square;
    }
    const polygon = document.createElementNS(SVG_NAMESPACE, "polygon");
    const pointCount = shape === "diamond" ? 4 : 6;
    const rotation = shape === "diamond" ? -Math.PI / 2 : 0;
    polygon.setAttribute("points", Array.from({ length: pointCount }, (_, index) => {
      const angle = rotation + (index / pointCount) * Math.PI * 2;
      return `${Math.cos(angle) * radius},${Math.sin(angle) * radius}`;
    }).join(" "));
    return polygon;
  }
}
