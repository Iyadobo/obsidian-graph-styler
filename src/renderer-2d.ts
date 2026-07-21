import type { GraphData, GraphNode, GraphStylerSettings, NodeShape } from "./types";

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

interface Point {
  x: number;
  y: number;
}

export interface ViewState2D {
  zoom: number;
  pan: Point;
}

export class TwoDimensionalGraphRenderer {
  private readonly svg: SVGSVGElement;
  private readonly viewport: SVGGElement;
  private readonly nodeElements = new Map<string, SVGGElement>();
  private readonly labelElements = new Map<string, SVGTextElement>();
  private readonly adjacency = new Map<string, Set<string>>();
  private readonly resizeObserver: ResizeObserver;
  private zoom = 1;
  private pan: Point = { x: 0, y: 0 };
  private autoFit = true;
  private hoveredId: string | null = null;
  private draggingNode: GraphNode | null = null;
  private panning = false;
  private pointerStart: Point = { x: 0, y: 0 };
  private lastPointer: Point = { x: 0, y: 0 };
  private moved = false;

  constructor(
    private readonly container: HTMLElement,
    private readonly data: GraphData,
    private readonly settings: GraphStylerSettings,
    private readonly openNode: (node: GraphNode) => void,
    restore: ViewState2D | null = null,
  ) {
    this.svg = document.createElementNS(SVG_NAMESPACE, "svg");
    this.svg.setAttribute("class", "graph-styler-svg");
    this.svg.setAttribute("role", "application");
    this.svg.setAttribute("aria-label", "Interactive vault graph. Drag nodes, drag the background to pan, and scroll to zoom.");
    this.viewport = document.createElementNS(SVG_NAMESPACE, "g");
    this.svg.append(this.viewport);
    this.container.append(this.svg);
    this.draw();
    this.bindInteractions();
    if (restore) {
      this.autoFit = false;
      this.zoom = restore.zoom;
      this.pan = { ...restore.pan };
      this.applyTransform();
    }
    this.resizeObserver = new ResizeObserver(() => this.fitGraph());
    this.resizeObserver.observe(this.container);
    window.requestAnimationFrame(() => this.fitGraph());
  }

  getViewState(): ViewState2D {
    return { zoom: this.zoom, pan: { ...this.pan } };
  }

  destroy(): void {
    this.resizeObserver.disconnect();
    this.container.empty();
  }

  private draw(): void {
    const edgeLayer = document.createElementNS(SVG_NAMESPACE, "g");
    edgeLayer.setAttribute("class", "graph-styler-edge-layer");
    const nodeLayer = document.createElementNS(SVG_NAMESPACE, "g");
    nodeLayer.setAttribute("class", "graph-styler-node-layer");
    this.viewport.append(edgeLayer, nodeLayer);

    this.data.edges.forEach((edge, index) => {
      const path = document.createElementNS(SVG_NAMESPACE, "path");
      path.setAttribute("d", this.edgePath(edge.source, edge.target, index));
      path.setAttribute("fill", "none");
      path.setAttribute("stroke", this.settings.edgeColorMode === "group" ? edge.source.color : "#717583");
      path.setAttribute("stroke-opacity", this.settings.edgeColorMode === "group" ? "0.48" : "0.28");
      path.setAttribute("stroke-width", String(Math.max(0.5, this.settings.edgeThickness * Math.min(2.4, 0.8 + edge.weight * 0.2))));
      path.setAttribute("vector-effect", "non-scaling-stroke");
      path.dataset.source = edge.source.id;
      path.dataset.target = edge.target.id;
      edgeLayer.append(path);
      this.addAdjacency(edge.source.id, edge.target.id);
      this.addAdjacency(edge.target.id, edge.source.id);
    });

    for (const node of this.data.nodes) {
      const group = document.createElementNS(SVG_NAMESPACE, "g");
      group.setAttribute("class", `graph-styler-node${node.isActive ? " is-active" : ""}`);
      group.setAttribute("transform", `translate(${node.x} ${node.y})`);
      group.setAttribute("tabindex", "0");
      group.setAttribute("role", "button");
      group.setAttribute("aria-label", `${node.label}, ${node.connections} connections, ${node.backlinks} backlinks`);
      group.dataset.nodeId = node.id;

      const radius = this.nodeRadius(node);
      const shape = this.createShape(this.shapeForNode(node), radius);
      shape.setAttribute("class", "graph-styler-node-shape");
      shape.setAttribute("fill", node.color);
      shape.setAttribute("stroke", node.isActive ? "#ffffff" : node.color);
      shape.setAttribute("stroke-width", String(node.isActive ? this.settings.nodeBorderWidth + 1.6 : this.settings.nodeBorderWidth));
      shape.setAttribute("fill-opacity", String(node.isActive ? 1 : this.settings.nodeOpacity));
      shape.style.filter = this.settings.nodeGlow > 0
        ? `drop-shadow(0 0 ${(node.isActive ? radius * 0.8 : radius * 0.42) * this.settings.nodeGlow}px ${node.color})`
        : "none";
      group.append(shape);

      const title = document.createElementNS(SVG_NAMESPACE, "title");
      title.textContent = `${node.file.path}\n${node.connections} connections · ${node.backlinks} backlinks`;
      group.append(title);

      if (this.shouldShowLabel(node)) {
        const label = document.createElementNS(SVG_NAMESPACE, "text");
        label.setAttribute("class", "graph-styler-node-label");
        label.setAttribute("x", "0");
        label.setAttribute("y", String(radius + this.settings.labelFontSize + 3));
        label.setAttribute("text-anchor", "middle");
        label.setAttribute("font-size", String(this.settings.labelFontSize));
        label.setAttribute("fill", node.isActive ? "#ffffff" : "#c2c4cb");
        label.textContent = node.label;
        group.append(label);
        this.labelElements.set(node.id, label);
      }

      group.addEventListener("keydown", (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          this.openNode(node);
        }
      });
      nodeLayer.append(group);
      this.nodeElements.set(node.id, group);
    }
  }

  private bindInteractions(): void {
    this.svg.addEventListener("wheel", (event) => {
      event.preventDefault();
      const rect = this.svg.getBoundingClientRect();
      const cursor = { x: event.clientX - rect.left, y: event.clientY - rect.top };
      const worldBefore = this.screenToWorld(cursor);
      const factor = Math.exp(-event.deltaY * 0.0012);
      this.zoom = Math.min(4.5, Math.max(0.18, this.zoom * factor));
      this.pan = {
        x: cursor.x - worldBefore.x * this.zoom,
        y: cursor.y - worldBefore.y * this.zoom,
      };
      this.applyTransform();
    }, { passive: false });

    this.svg.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      const target = (event.target as Element).closest<SVGGElement>(".graph-styler-node");
      this.pointerStart = { x: event.clientX, y: event.clientY };
      this.lastPointer = { ...this.pointerStart };
      this.moved = false;
      if (target?.dataset.nodeId) {
        this.draggingNode = this.data.nodes.find((node) => node.id === target.dataset.nodeId) ?? null;
        target.addClass("is-dragging");
      } else {
        this.panning = true;
        this.svg.addClass("is-panning");
      }
      this.svg.setPointerCapture(event.pointerId);
    });

    this.svg.addEventListener("pointermove", (event) => {
      if (!this.draggingNode && !this.panning) return;
      const dx = event.clientX - this.lastPointer.x;
      const dy = event.clientY - this.lastPointer.y;
      if (Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 3) this.moved = true;
      this.lastPointer = { x: event.clientX, y: event.clientY };

      if (this.draggingNode) {
        this.draggingNode.x += dx / this.zoom;
        this.draggingNode.y += dy / this.zoom;
        this.redrawPositions();
      } else {
        this.pan.x += dx;
        this.pan.y += dy;
        this.applyTransform();
      }
    });

    this.svg.addEventListener("pointerup", (event) => {
      const node = this.draggingNode;
      if (node) this.nodeElements.get(node.id)?.removeClass("is-dragging");
      this.draggingNode = null;
      this.panning = false;
      this.svg.removeClass("is-panning");
      if (this.svg.hasPointerCapture(event.pointerId)) this.svg.releasePointerCapture(event.pointerId);
      if (node && !this.moved) this.openNode(node);
    });

    this.svg.addEventListener("pointercancel", () => {
      this.draggingNode = null;
      this.panning = false;
      this.svg.removeClass("is-panning");
    });

    this.svg.addEventListener("pointerover", (event) => {
      if (this.draggingNode || this.panning) return;
      const target = (event.target as Element).closest<SVGGElement>(".graph-styler-node");
      const nodeId = target?.dataset.nodeId ?? null;
      if (nodeId === this.hoveredId) return;
      this.hoveredId = nodeId;
      this.applyHoverHighlight(nodeId);
    });
    this.svg.addEventListener("pointerleave", () => {
      this.hoveredId = null;
      this.applyHoverHighlight(null);
    });
  }

  private addAdjacency(from: string, to: string): void {
    const related = this.adjacency.get(from) ?? new Set<string>();
    related.add(to);
    this.adjacency.set(from, related);
  }

  private applyHoverHighlight(nodeId: string | null): void {
    this.svg.classList.toggle("has-hover", nodeId !== null);
    const related = nodeId ? this.adjacency.get(nodeId) ?? new Set<string>() : null;
    for (const [id, element] of this.nodeElements) {
      element.classList.toggle("is-related", nodeId !== null && (id === nodeId || related?.has(id) === true));
    }
    const paths = this.viewport.querySelectorAll<SVGPathElement>(".graph-styler-edge-layer path");
    paths.forEach((path) => {
      path.classList.toggle("is-related", nodeId !== null && (path.dataset.source === nodeId || path.dataset.target === nodeId));
    });
  }

  private redrawPositions(): void {
    for (const node of this.data.nodes) {
      this.nodeElements.get(node.id)?.setAttribute("transform", `translate(${node.x} ${node.y})`);
    }
    const paths = this.viewport.querySelectorAll<SVGPathElement>(".graph-styler-edge-layer path");
    paths.forEach((path, index) => {
      const edge = this.data.edges[index];
      if (edge) path.setAttribute("d", this.edgePath(edge.source, edge.target, index));
    });
  }

  private fitGraph(): void {
    if (!this.autoFit || this.data.nodes.length === 0) return;
    const rect = this.svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const xs = this.data.nodes.map((node) => node.x);
    const ys = this.data.nodes.map((node) => node.y);
    const minX = Math.min(...xs) - 70;
    const maxX = Math.max(...xs) + 70;
    const minY = Math.min(...ys) - 70;
    const maxY = Math.max(...ys) + 70;
    this.zoom = Math.min(1.35, Math.max(0.18, Math.min(rect.width / (maxX - minX), rect.height / (maxY - minY))));
    this.pan = {
      x: rect.width / 2 - ((minX + maxX) / 2) * this.zoom,
      y: rect.height / 2 - ((minY + maxY) / 2) * this.zoom,
    };
    this.applyTransform();
  }

  private applyTransform(): void {
    this.viewport.setAttribute("transform", `translate(${this.pan.x} ${this.pan.y}) scale(${this.zoom})`);
    this.updateLabelVisibility();
  }

  private updateLabelVisibility(): void {
    for (const node of this.data.nodes) {
      const label = this.labelElements.get(node.id);
      if (!label) continue;
      const renderedDiameter = this.nodeRadius(node) * this.zoom * 2;
      const visible = (this.settings.showAllLabels && renderedDiameter >= this.settings.labelFadeThreshold)
        || (node.isActive && this.settings.alwaysShowOpenNoteLabel);
      label.style.display = visible ? "block" : "none";
    }
  }

  private screenToWorld(point: Point): Point {
    return {
      x: (point.x - this.pan.x) / this.zoom,
      y: (point.y - this.pan.y) / this.zoom,
    };
  }

  private edgePath(source: GraphNode, target: GraphNode, index: number): string {
    if (!this.settings.curvedEdges) return `M ${source.x} ${source.y} L ${target.x} ${target.y}`;
    const midX = (source.x + target.x) / 2;
    const midY = (source.y + target.y) / 2;
    const dx = target.x - source.x;
    const dy = target.y - source.y;
    const direction = index % 2 === 0 ? 1 : -1;
    const curve = Math.min(34, Math.hypot(dx, dy) * 0.12) * this.settings.edgeCurve * direction;
    const distance = Math.max(1, Math.hypot(dx, dy));
    const controlX = midX - (dy / distance) * curve;
    const controlY = midY + (dx / distance) * curve;
    return `M ${source.x} ${source.y} Q ${controlX} ${controlY} ${target.x} ${target.y}`;
  }

  private nodeRadius(node: GraphNode): number {
    const signal = this.settings.sizeBy === "backlinks"
      ? node.backlinks
      : this.settings.sizeBy === "connections"
        ? node.connections
        : 5;
    const radius = (this.settings.nodeBaseSize + Math.sqrt(Math.max(0, signal)) * 2.6) * this.settings.sizeScale;
    const activeScale = node.isActive ? this.settings.activeNodeScale : 1;
    return Math.min(this.settings.nodeMaxSize, Math.max(4, radius * activeScale));
  }

  private shapeForNode(node: GraphNode): NodeShape {
    return node.isAttachment && this.settings.attachmentShape !== "inherit"
      ? this.settings.attachmentShape
      : this.settings.nodeShape;
  }

  private shouldShowLabel(node: GraphNode): boolean {
    return this.settings.showAllLabels || (node.isActive && this.settings.alwaysShowOpenNoteLabel);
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
    const points = Array.from({ length: pointCount }, (_, index) => {
      const angle = rotation + (index / pointCount) * Math.PI * 2;
      return `${Math.cos(angle) * radius},${Math.sin(angle) * radius}`;
    });
    polygon.setAttribute("points", points.join(" "));
    return polygon;
  }
}
