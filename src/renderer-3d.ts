import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GraphData, GraphNode, GraphStylerSettings, NodeShape } from "./types";

interface NodeVisual {
  node: GraphNode;
  mesh: THREE.Mesh;
  glow: THREE.Sprite;
  baseDirection: THREE.Vector3;
  patchNormal: THREE.Vector3;
  normal: THREE.Vector3;
  elevation: number;
  patchPhase: number;
  glowSize: number;
  speed: number;
  phase: number;
}

interface LabelVisual {
  node: GraphNode;
  element: HTMLDivElement;
}

interface GlobePosition {
  position: THREE.Vector3;
  normal: THREE.Vector3;
  patchNormal: THREE.Vector3;
  elevation: number;
  patchPhase: number;
}

interface GlobePatch {
  normal: THREE.Vector3;
  color: string;
  coverage: number;
  phase: number;
}

export interface ViewState3D {
  position: [number, number, number];
  target: [number, number, number];
}

export class ThreeDimensionalGraphRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(50, 1, 0.1, 240);
  private readonly controls: OrbitControls;
  private readonly root = new THREE.Group();
  private readonly timer = new THREE.Timer();
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointer = new THREE.Vector2();
  private readonly nodeVisuals: NodeVisual[] = [];
  private readonly visualByPath = new Map<string, NodeVisual>();
  private readonly labels: LabelVisual[] = [];
  private readonly globePositions = new Map<string, GlobePosition>();
  private readonly globePatches: GlobePatch[] = [];
  private readonly edgeGeometry = new THREE.BufferGeometry();
  private readonly resizeObserver: ResizeObserver;
  private edgePositions = new Float32Array();
  private pointerStart = { x: 0, y: 0 };
  private destroyed = false;
  private globeRadius = 13;

  constructor(
    private readonly container: HTMLElement,
    private readonly data: GraphData,
    private readonly settings: GraphStylerSettings,
    private readonly openNode: (node: GraphNode) => void,
    restore: ViewState3D | null = null,
  ) {
    const canvas = this.container.createEl("canvas", {
      cls: "graph-styler-three-canvas",
      attr: { "aria-label": "Interactive 3D vault graph. Drag to orbit and scroll to zoom." },
    });
    this.container.createDiv({ cls: "graph-styler-three-labels" });
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.camera.position.set(0, 2.5, 22);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.autoRotate = this.settings.autoRotate;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 52;
    this.timer.connect(document);

    this.scene.fog = new THREE.FogExp2(0x0b0b12, 0.015);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.52));
    const pointLight = new THREE.PointLight(0xffffff, 1.35, 90);
    pointLight.position.set(12, 18, 22);
    this.scene.add(pointLight, this.root);
    this.buildStarfield();
    this.buildGraph();
    this.fitCamera();
    if (restore) {
      this.camera.position.set(...restore.position);
      this.controls.target.set(...restore.target);
      this.controls.update();
    }

    canvas.addEventListener("pointerdown", (event) => {
      this.pointerStart = { x: event.clientX, y: event.clientY };
    });
    canvas.addEventListener("pointerup", (event) => {
      if (Math.hypot(event.clientX - this.pointerStart.x, event.clientY - this.pointerStart.y) > 4) return;
      this.pickNode(event);
    });

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.container);
    this.resize();
    this.renderer.setAnimationLoop((timestamp) => this.animate(timestamp));
  }

  getViewState(): ViewState3D {
    return {
      position: this.camera.position.toArray() as [number, number, number],
      target: this.controls.target.toArray() as [number, number, number],
    };
  }

  destroy(): void {
    this.destroyed = true;
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.timer.dispose();
    this.controls.dispose();
    this.disposeObject(this.scene);
    this.edgeGeometry.dispose();
    this.renderer.dispose();
    this.container.empty();
  }

  private buildGraph(): void {
    const glowTexture = this.makeGlowTexture();
    this.buildGlobePositions();
    this.buildGlobeShell(glowTexture);
    const visibleLabels = this.data.nodes
      .filter((node) => this.settings.showAllLabels || (node.isActive && this.settings.alwaysShowOpenNoteLabel))
      .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.connections - a.connections)
      .slice(0, this.settings.threeLabelLimit);
    const labelPaths = new Set(visibleLabels.map((node) => node.id));
    const labelLayer = this.container.querySelector<HTMLElement>(".graph-styler-three-labels");

    this.data.nodes.forEach((node, index) => {
      const radius = this.nodeRadius(node) * 0.055;
      const color = new THREE.Color(node.color);
      const material = new THREE.MeshStandardMaterial({
        color,
        emissive: color,
        emissiveIntensity: (node.isActive ? 1.15 : 0.52) * Math.max(0.18, this.settings.nodeGlow),
        roughness: 0.34,
        metalness: 0.16,
        transparent: this.settings.nodeOpacity < 1,
        opacity: node.isActive ? 1 : this.settings.nodeOpacity,
      });
      const mesh = new THREE.Mesh(this.makeGeometry(this.shapeForNode(node), radius), material);
      const globePosition = this.globePositions.get(node.id);
      mesh.position.copy(globePosition?.position ?? new THREE.Vector3());
      mesh.userData.nodeId = node.id;
      this.root.add(mesh);

      const glowMaterial = new THREE.SpriteMaterial({
        map: glowTexture,
        color,
        transparent: true,
        opacity: (node.isActive ? 0.88 : 0.48) * this.settings.nodeGlow,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const glow = new THREE.Sprite(glowMaterial);
      const glowSize = radius * (node.isActive ? 5.4 : 4.1) * Math.max(0.3, this.settings.nodeGlow);
      glow.scale.set(glowSize, glowSize, 1);
      glow.position.copy(mesh.position);
      this.root.add(glow);

      const visual: NodeVisual = {
        node,
        mesh,
        glow,
        baseDirection: globePosition?.normal.clone() ?? new THREE.Vector3(0, 1, 0),
        patchNormal: globePosition?.patchNormal.clone() ?? new THREE.Vector3(0, 1, 0),
        normal: globePosition?.normal.clone() ?? new THREE.Vector3(0, 1, 0),
        elevation: globePosition?.elevation ?? 0.45,
        patchPhase: globePosition?.patchPhase ?? 0,
        glowSize,
        speed: 0.42 + (index % 7) * 0.055,
        phase: index * 0.73,
      };
      this.nodeVisuals.push(visual);
      this.visualByPath.set(node.id, visual);

      if (labelPaths.has(node.id) && labelLayer) {
        const label = labelLayer.createDiv({
          text: node.label,
          cls: `graph-styler-three-label${node.isActive ? " is-active" : ""}`,
        });
        label.style.fontSize = `${this.settings.labelFontSize}px`;
        label.addEventListener("click", () => this.openNode(node));
        this.labels.push({ node, element: label });
      }
    });

    this.buildEdges();
  }

  private buildEdges(): void {
    this.edgePositions = new Float32Array(this.data.edges.length * 6);
    const edgeColors = new Float32Array(this.data.edges.length * 6);
    this.data.edges.forEach((edge, index) => {
      const source = this.visualByPath.get(edge.source.id);
      const target = this.visualByPath.get(edge.target.id);
      if (!source || !target) return;
      const offset = index * 6;
      this.edgePositions.set([
        source.mesh.position.x,
        source.mesh.position.y,
        source.mesh.position.z,
        target.mesh.position.x,
        target.mesh.position.y,
        target.mesh.position.z,
      ], offset);
      const sourceColor = new THREE.Color(
        this.settings.edgeColorMode === "group" ? edge.source.color : "#717583",
      );
      edgeColors.set([
        sourceColor.r, sourceColor.g, sourceColor.b,
        sourceColor.r, sourceColor.g, sourceColor.b,
      ], offset);
    });

    this.edgeGeometry.setAttribute("position", new THREE.BufferAttribute(this.edgePositions, 3));
    this.edgeGeometry.setAttribute("color", new THREE.BufferAttribute(edgeColors, 3));
    const edgeMaterial = new THREE.LineBasicMaterial({
      color: this.settings.edgeColorMode === "neutral" ? 0x717583 : 0xffffff,
      transparent: true,
      opacity: this.settings.alwaysShowLinks ? 0.55 : this.settings.edgeColorMode === "group" ? 0.42 : 0.24,
      vertexColors: this.settings.edgeColorMode === "group",
      linewidth: this.settings.edgeThickness,
      depthTest: !this.settings.alwaysShowLinks,
      depthWrite: false,
    });
    const lines = new THREE.LineSegments(this.edgeGeometry, edgeMaterial);
    lines.renderOrder = this.settings.alwaysShowLinks ? 3 : 0;
    this.root.add(lines);
  }

  private animate(timestamp: number): void {
    if (this.destroyed) return;
    this.timer.update(timestamp);
    const time = this.timer.getElapsed();
    for (const visual of this.nodeVisuals) {
      const stretch = 1 + Math.sin(time * 0.34 + visual.patchPhase) * this.settings.globePulse;
      const direction = visual.patchNormal.clone().lerp(visual.baseDirection, stretch).normalize();
      const lift = Math.sin(time * visual.speed + visual.phase) * 0.12;
      visual.normal.copy(direction);
      visual.mesh.position.copy(direction).multiplyScalar(this.globeRadius + visual.elevation + lift);
      visual.glow.position.copy(visual.mesh.position);
      const pulse = 1 + Math.sin(time * visual.speed * 1.25 + visual.phase) * 0.12;
      visual.glow.scale.set(visual.glowSize * pulse, visual.glowSize * pulse, 1);
    }
    this.updateEdgePositions();
    this.controls.update();
    this.updateLabels();
    this.renderer.render(this.scene, this.camera);
  }

  private updateEdgePositions(): void {
    const positionAttribute = this.edgeGeometry.getAttribute("position") as THREE.BufferAttribute | undefined;
    if (!positionAttribute) return;
    this.data.edges.forEach((edge, index) => {
      const source = this.visualByPath.get(edge.source.id);
      const target = this.visualByPath.get(edge.target.id);
      if (!source || !target) return;
      const offset = index * 6;
      this.edgePositions[offset] = source.mesh.position.x;
      this.edgePositions[offset + 1] = source.mesh.position.y;
      this.edgePositions[offset + 2] = source.mesh.position.z;
      this.edgePositions[offset + 3] = target.mesh.position.x;
      this.edgePositions[offset + 4] = target.mesh.position.y;
      this.edgePositions[offset + 5] = target.mesh.position.z;
    });
    positionAttribute.needsUpdate = true;
  }

  private updateLabels(): void {
    const rect = this.container.getBoundingClientRect();
    for (const label of this.labels) {
      const visual = this.visualByPath.get(label.node.id);
      if (!visual) continue;
      const projected = visual.mesh.position.clone().project(this.camera);
      const cameraDirection = this.camera.position.clone().sub(this.controls.target).normalize();
      const distance = this.camera.position.distanceTo(visual.mesh.position);
      const projectedRadius = (this.nodeRadius(label.node) * 0.055 / Math.max(1, distance))
        * (rect.height / (2 * Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2))));
      const activeLabel = label.node.isActive && this.settings.alwaysShowOpenNoteLabel;
      const visible = projected.z > -1
        && projected.z < 1
        && visual.normal.dot(cameraDirection) > -0.04
        && (activeLabel || projectedRadius * 2 >= this.settings.labelFadeThreshold);
      label.element.style.display = visible ? "block" : "none";
      if (!visible) continue;
      const labelOffset = 12 + this.nodeRadius(label.node) * 0.55;
      label.element.style.transform = `translate(-50%, -50%) translate(${(projected.x * 0.5 + 0.5) * rect.width}px, ${(-projected.y * 0.5 + 0.5) * rect.height + labelOffset}px)`;
      label.element.style.opacity = String(Math.max(0.56, visual.normal.dot(cameraDirection)));
    }
  }

  private pickNode(event: PointerEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer.set(
      ((event.clientX - rect.left) / rect.width) * 2 - 1,
      -((event.clientY - rect.top) / rect.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hit = this.raycaster.intersectObjects(this.nodeVisuals.map((visual) => visual.mesh), false)[0];
    const nodeId = hit?.object.userData.nodeId as string | undefined;
    const node = nodeId ? this.data.nodes.find((candidate) => candidate.id === nodeId) : undefined;
    if (node) this.openNode(node);
  }

  private resize(): void {
    const rect = this.container.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    this.renderer.setSize(rect.width, rect.height, false);
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
  }

  private fitCamera(): void {
    if (this.nodeVisuals.length === 0) return;
    const bounds = new THREE.Box3().setFromObject(this.root);
    const sphere = bounds.getBoundingSphere(new THREE.Sphere());
    const distance = Math.max(18, this.globeRadius * 2.55);
    this.camera.position.set(0, this.globeRadius * 0.18, distance);
    this.controls.minDistance = this.globeRadius * 1.18;
    this.controls.maxDistance = this.globeRadius * 5;
    this.controls.target.set(0, 0, 0);
    this.controls.update();
  }

  private buildStarfield(): void {
    const count = 240;
    const positions = new Float32Array(count * 3);
    for (let index = 0; index < count; index += 1) {
      const radius = 28 + Math.random() * 38;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[index * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
      positions[index * 3 + 2] = radius * Math.cos(phi);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.11,
      transparent: true,
      opacity: 0.42,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.scene.add(new THREE.Points(geometry, material));
  }

  private makeGlowTexture(): THREE.CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = 128;
    canvas.height = 128;
    const context = canvas.getContext("2d");
    if (!context) return new THREE.CanvasTexture(canvas);
    const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "rgba(255,255,255,1)");
    gradient.addColorStop(0.36, "rgba(255,255,255,0.5)");
    gradient.addColorStop(1, "rgba(255,255,255,0)");
    context.fillStyle = gradient;
    context.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(canvas);
  }

  private makeGeometry(shape: NodeShape, radius: number): THREE.BufferGeometry {
    if (shape === "square") return new THREE.BoxGeometry(radius * 1.55, radius * 1.55, radius * 1.55);
    if (shape === "diamond") return new THREE.OctahedronGeometry(radius * 1.12);
    if (shape === "hexagon") return new THREE.CylinderGeometry(radius, radius, radius * 0.9, 6);
    return new THREE.SphereGeometry(radius, 18, 18);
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

  private buildGlobePositions(): void {
    this.globePositions.clear();
    this.globePatches.length = 0;
    const sourceClusters = new Map<string, GraphNode[]>();
    for (const node of this.data.nodes) {
      const nodes = sourceClusters.get(node.clusterId) ?? [];
      nodes.push(node);
      sourceClusters.set(node.clusterId, nodes);
    }

    const patches: GraphNode[][] = [];
    for (const nodes of [...sourceClusters.values()].sort((left, right) => right.length - left.length)) {
      const ordered = [...nodes].sort((left, right) => right.connections - left.connections || left.id.localeCompare(right.id));
      for (let index = 0; index < ordered.length; index += 18) patches.push(ordered.slice(index, index + 18));
    }

    const patchCount = Math.max(1, patches.length);
    const spacing = this.settings.layoutSpacing;
    this.globeRadius = this.settings.globeRadius;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    patches.forEach((patch, patchIndex) => {
      const y = 1 - ((patchIndex + 0.5) / patchCount) * 2;
      const radial = Math.sqrt(Math.max(0, 1 - y * y));
      const angle = goldenAngle * patchIndex;
      const centerNormal = new THREE.Vector3(Math.cos(angle) * radial, y, Math.sin(angle) * radial).normalize();
      const reference = Math.abs(centerNormal.y) > 0.88
        ? new THREE.Vector3(1, 0, 0)
        : new THREE.Vector3(0, 1, 0);
      const tangent = new THREE.Vector3().crossVectors(reference, centerNormal).normalize();
      const bitangent = new THREE.Vector3().crossVectors(centerNormal, tangent).normalize();
      const patchPhase = patchIndex * 0.83;
      const coverage = (1.6 + Math.sqrt(Math.max(1, patch.length)) * 0.64) * Math.min(1.7, spacing);
      this.globePatches.push({
        normal: centerNormal.clone(),
        color: patch[0]?.color ?? "#7f8392",
        coverage,
        phase: patchPhase,
      });
      patch.forEach((node, nodeIndex) => {
        const hash = this.hashString(node.id);
        const localAngle = goldenAngle * nodeIndex + ((hash & 0xffff) / 0xffff - 0.5) * 0.46;
        const localRadius = (0.68 + Math.sqrt(nodeIndex) * 0.56) * Math.min(1.7, spacing);
        const surfacePoint = centerNormal.clone().multiplyScalar(this.globeRadius)
          .addScaledVector(tangent, Math.cos(localAngle) * localRadius)
          .addScaledVector(bitangent, Math.sin(localAngle) * localRadius);
        const normal = surfacePoint.normalize();
        const elevation = 0.38 + (((hash >>> 16) & 0xff) / 255) * 0.34;
        this.globePositions.set(node.id, {
          normal,
          position: normal.clone().multiplyScalar(this.globeRadius + elevation),
          patchNormal: centerNormal.clone(),
          elevation,
          patchPhase,
        });
      });
    });
  }

  private buildGlobeShell(glowTexture: THREE.Texture): void {
    const surface = new THREE.Mesh(
      new THREE.SphereGeometry(this.globeRadius, 40, 28),
      new THREE.MeshBasicMaterial({ color: 0x121722, transparent: true, opacity: 0.28, depthWrite: true }),
    );
    const latitudeLines = new THREE.Mesh(
      new THREE.SphereGeometry(this.globeRadius * 1.002, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0x6f83a9, wireframe: true, transparent: true, opacity: 0.095, depthWrite: false }),
    );
    this.root.add(surface, latitudeLines);
    for (const patch of this.globePatches) {
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTexture,
        color: patch.color,
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }));
      const size = patch.coverage * 4.2;
      halo.scale.set(size, size, 1);
      halo.position.copy(patch.normal).multiplyScalar(this.globeRadius * 1.001);
      this.root.add(halo);
    }
  }

  private hashString(value: string): number {
    let hash = 2166136261;
    for (let index = 0; index < value.length; index += 1) {
      hash ^= value.charCodeAt(index);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  private disposeObject(object: THREE.Object3D): void {
    object.traverse((child) => {
      const mesh = child as THREE.Mesh;
      mesh.geometry?.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        if (!material) continue;
        const spriteMaterial = material as THREE.SpriteMaterial;
        spriteMaterial.map?.dispose();
        material.dispose();
      }
    });
  }
}
