import * as THREE from 'three';
import type { Run } from '../sim/run.ts';
import type { CharacterId, Gem } from '../sim/types.ts';
import { createWorld } from '../sim/world.ts';
import type { HatId } from '../unlocks.ts';
import { CatModel } from './cat.ts';
import { CreatureRenderer } from './creatures.ts';
import { DiscoveryRenderer } from './discoveries.ts';
import { Effects } from './effects.ts';
import { buildForest, SKY_COLOR } from './forest.ts';
import { HazardRenderer } from './hazards.ts';
import { DETAILS, type Detail } from './quality.ts';
import { Sculpture, snapResolution } from './retro.ts';
import { ShotRenderer } from './shots.ts';

const CAMERA_DISTANCE = 9;
/** Lines of the virtual screen at full detail; lower is chunkier. */
const LINES = 480;
const GEMS = 400;
const SHADOWS = 600;
/** One color per player; the HUD uses the same ones. */
export const PLAYER_COLORS = [0xffcf3f, 0x59d7ff];

/** How the cats pose behind a menu: beside it, or above it. */
export type Stage = 'side' | 'above';

export interface ViewAngles {
  yaw: number;
  pitch: number;
}

/** Draws the shared world. It reads the Run and never changes it. */
export class GameRenderer {
  readonly effects = new Effects();
  private lines = DETAILS[0].lines;
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cameras: THREE.PerspectiveCamera[] = [];
  private readonly creatures = new CreatureRenderer();
  private readonly shots = new ShotRenderer();
  private readonly gems: THREE.InstancedMesh;
  private readonly shadows: THREE.InstancedMesh;
  private readonly world = createWorld();
  private readonly discoveries = new DiscoveryRenderer(this.world);
  private readonly hazards = new HazardRenderer(this.world);
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();
  private cats: CatModel[] = [];
  private stage: Stage = 'side';
  private readonly shake: number[] = [0, 0];
  private time = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.gl.info.autoReset = false;
    this.scene.background = new THREE.Color(SKY_COLOR);
    this.scene.fog = new THREE.Fog(SKY_COLOR, 38, 105);
    this.scene.add(new THREE.HemisphereLight(0xe8f6ff, 0x7f9a4a, 2.1));
    const sun = new THREE.DirectionalLight(0xfff0c9, 2.3);
    sun.position.set(30, 50, 18);
    this.scene.add(sun, buildForest(this.world), this.creatures.group, this.shots.group, this.hazards.group, this.discoveries.group, this.effects.group);

    const gem = new Sculpture()
      .cone(0.2, 0.3, 4, 0xffffff, { at: [0, 0.15, 0] })
      .cone(0.2, 0.3, 4, 0xc8d8ff, { at: [0, -0.15, 0], rotate: [Math.PI, 0, 0] })
      .build();
    this.gems = new THREE.InstancedMesh(gem, new THREE.MeshBasicMaterial({ vertexColors: true }), GEMS);
    this.gems.setColorAt(0, this.color);
    const disc = new THREE.CircleGeometry(1, 8).rotateX(-Math.PI / 2);
    this.shadows = new THREE.InstancedMesh(
      disc,
      new THREE.MeshBasicMaterial({ color: 0x1c3a14, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      SHADOWS,
    );
    for (const mesh of [this.gems, this.shadows]) {
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.scene.add(mesh);
    }
  }

  set detail({ lines, sparks }: Detail) {
    this.lines = lines;
    this.effects.density = sparks;
  }

  /** Creates the cats for a Run or a menu and releases the previous ones. */
  setCharacters(characters: CharacterId[], { rings = false, stage = 'side' as Stage, hats = [] as (HatId | null)[] } = {}): void {
    this.stage = stage;
    for (const cat of this.cats) cat.dispose();
    this.cats = characters.map((id, i) => new CatModel(id, rings ? PLAYER_COLORS[i] : undefined, hats[i]));
    for (const cat of this.cats) this.scene.add(cat.root);
    this.effects.clear();
    this.shake.fill(0);
  }

  addShake(player: number, amount: number): void {
    this.shake[player] = Math.min(0.5, this.shake[player] + amount);
  }

  /** Live GPU resource counts, used to prove restarts do not leak. */
  resources(): { geometries: number; textures: number; drawCalls: number; triangles: number } {
    const { memory, render } = this.gl.info;
    return { geometries: memory.geometries, textures: memory.textures, drawCalls: render.calls, triangles: render.triangles };
  }

  /** Shows the Run once for each of the players in `seats`. */
  renderRun(run: Run, seats: readonly number[], views: ViewAngles[], alpha: number, dt: number): void {
    this.time += dt;
    this.creatures.update(run.enemies, alpha);
    this.shots.update(run.shots, alpha, this.time);
    this.hazards.update(run.hazards, run.enemies, this.time);
    this.discoveries.update(run.discoveries.list, this.time);
    this.drawGems(run.gems);
    let shadow = 0;
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    run.players.forEach((p, i) => {
      const cat = this.cats[i];
      cat.root.position.set(lerp(p.prevX, p.x), lerp(p.prevY, p.y), lerp(p.prevZ, p.z));
      const turn = Math.atan2(Math.sin(p.facing - cat.root.rotation.y), Math.cos(p.facing - cat.root.rotation.y));
      cat.root.rotation.y += turn * Math.min(1, dt * 14);
      cat.animate(p, dt, this.time);
      this.putShadow(shadow++, cat.root.position.x, cat.root.position.z, 0.75);
    });
    for (const e of run.enemies) if (shadow < SHADOWS) this.putShadow(shadow++, e.x, e.z, e.radius * 1.15);
    this.shadows.count = shadow;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.effects.update(dt);
    this.draw(seats.map((player, i) => this.follow(player, views[i], dt)));
  }

  /** The cats pose behind the menus while the camera sways. */
  renderShowcase(dt: number): void {
    this.time += dt;
    this.creatures.update([], 1);
    this.shots.update([], 1, this.time);
    this.hazards.update([], [], this.time);
    this.discoveries.update([], this.time);
    this.drawGems([]);
    const y = this.world.height(0, 0);
    const count = this.cats.length;
    const spacing = count > 2 ? 1.75 : 3.4;
    this.cats.forEach((cat, i) => {
      const x = (i - (count - 1) / 2) * spacing;
      // The outer cats stand a little closer, like a group photo.
      const z = count > 2 ? Math.abs(i - (count - 1) / 2) * 0.5 : 0;
      const floor = this.world.height(x, z);
      cat.root.position.set(x, floor, z);
      cat.root.rotation.y = 0.25 - x * 0.12;
      cat.animate({ moving: false, grounded: true, dodgeTime: 0, downed: false, invulnerable: 0, vy: 0 }, dt, this.time + i * 1.7);
      this.putShadow(i, x, z, 0.75);
    });
    this.shadows.count = count;
    this.shadows.instanceMatrix.needsUpdate = true;
    this.effects.update(dt);
    const camera = this.camera(0);
    const a = Math.sin(this.time * 0.18) * 0.35;
    const distance = this.stage === 'above' ? 8.5 : count > 2 ? 8.6 : 5.2;
    // Aiming to the left of the cats leaves that side of the screen to the menu.
    const aside = this.stage === 'above' ? 0 : count > 2 ? -2.9 : -1.9;
    camera.position.set(Math.sin(a) * distance + aside * 0.8, y + 2.1, Math.cos(a) * distance);
    camera.lookAt(aside, y + (this.stage === 'above' ? -1.5 : 1.2), 0);
    this.draw([camera]);
  }

  private camera(index: number): THREE.PerspectiveCamera {
    return (this.cameras[index] ??= new THREE.PerspectiveCamera(62, 1, 0.3, 320));
  }

  private follow(index: number, view: ViewAngles, dt: number): THREE.PerspectiveCamera {
    const camera = this.camera(index);
    const { x, y, z } = this.cats[index].root.position;
    const flat = Math.cos(view.pitch) * CAMERA_DISTANCE;
    camera.position.set(x - Math.sin(view.yaw) * flat, y + 1.5 + Math.sin(view.pitch) * CAMERA_DISTANCE, z - Math.cos(view.yaw) * flat);
    camera.position.y = Math.max(camera.position.y, this.world.height(camera.position.x, camera.position.z) + 0.7);
    const shake = this.effects.reduced ? 0 : this.shake[index];
    this.shake[index] = Math.max(0, this.shake[index] - dt * 1.4);
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    camera.lookAt(x, y + 1.5, z);
    return camera;
  }

  private putShadow(index: number, x: number, z: number, radius: number): void {
    this.dummy.position.set(x, this.world.height(x, z) + 0.06, z);
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.set(radius, 1, radius);
    this.dummy.updateMatrix();
    this.shadows.setMatrixAt(index, this.dummy.matrix);
  }

  private drawGems(gems: readonly Gem[]): void {
    const count = Math.min(GEMS, gems.length);
    for (let i = 0; i < count; i++) {
      const g = gems[i];
      const size = g.value >= 20 ? 1.9 : g.value >= 5 ? 1.4 : 1;
      this.dummy.position.set(g.x, g.y + Math.sin(this.time * 4 + i) * 0.1, g.z);
      this.dummy.rotation.set(0, this.time * 3 + i, 0);
      this.dummy.scale.setScalar(size);
      this.dummy.updateMatrix();
      this.gems.setMatrixAt(i, this.dummy.matrix);
      this.gems.setColorAt(i, this.color.set(g.value >= 20 ? 0xff5ad0 : g.value >= 5 ? 0x6dff7c : 0x4fd8ff));
    }
    this.gems.count = count;
    this.gems.instanceMatrix.needsUpdate = true;
    this.gems.instanceColor!.needsUpdate = true;
  }

  /** Renders each camera into its own column of the single canvas. */
  private draw(cameras: THREE.PerspectiveCamera[]): void {
    const canvas = this.gl.domElement;
    const height = Math.max(1, Math.round(Math.min(LINES, canvas.clientHeight) * this.lines));
    const width = Math.max(1, Math.round((canvas.clientWidth / Math.max(1, canvas.clientHeight)) * height));
    if (canvas.width !== width || canvas.height !== height) this.gl.setSize(width, height, false);
    const column = Math.floor(width / cameras.length);
    snapResolution.value.set(column / 2.2, height / 2.2);
    this.gl.info.reset();
    this.gl.setScissorTest(cameras.length > 1);
    cameras.forEach((camera, i) => {
      camera.aspect = column / height;
      // Half-width views would hide too much of the sides.
      camera.fov = cameras.length > 1 ? 70 : 62;
      camera.updateProjectionMatrix();
      this.gl.setViewport(i * column, 0, column, height);
      this.gl.setScissor(i * column, 0, column, height);
      this.gl.render(this.scene, camera);
    });
  }
}
