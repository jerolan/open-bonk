import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Virtual screen the vertices snap to. Shared by every retro material. */
export const snapResolution = { value: new THREE.Vector2(320, 240) };

interface RetroOptions {
  map?: THREE.Texture;
  /** Dissolves geometry close to the camera so trees never hide the Character. */
  fadeNear?: number;
  /** Share of pixels always left out, so whatever is behind stays visible. */
  sheer?: number;
  color?: THREE.ColorRepresentation;
  transparent?: boolean;
  opacity?: number;
}

/** Flat-lit, vertex-snapped material that gives the game its PS1 wobble. */
export function retroMaterial(options: RetroOptions = {}): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
    color: options.color ?? 0xffffff,
    map: options.map ?? null,
    transparent: options.transparent ?? false,
    opacity: options.opacity ?? 1,
  });
  const fade = options.fadeNear ?? 0;
  const sheer = options.sheer ?? 0;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.snapResolution = snapResolution;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform vec2 snapResolution;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        if (gl_Position.w > 0.0) {
          vec2 snapped = floor(gl_Position.xy / gl_Position.w * snapResolution + 0.5) / snapResolution;
          gl_Position.xy = snapped * gl_Position.w;
        }`,
      );
    if (fade > 0 || sheer > 0) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        float nearness = clamp((vViewPosition.z - ${(fade * 0.55).toFixed(2)}) / ${(fade * 0.45 + 0.001).toFixed(3)}, 0.0, 1.0) * ${(1 - sheer).toFixed(2)};
        vec2 cell = mod(gl_FragCoord.xy, 4.0);
        float dither = fract(dot(floor(cell), vec2(0.5, 0.3125)) + 0.0625);
        if (nearness < 1.0 && nearness <= dither) discard;`,
      );
    }
  };
  material.customProgramCacheKey = () => `retro-${fade}-${sheer}`;
  return material;
}

export function basicMaterial(options: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ vertexColors: false, ...options });
}

type Paint = THREE.ColorRepresentation | ((x: number, y: number, z: number) => THREE.ColorRepresentation);

interface Placement {
  at?: [number, number, number];
  rotate?: [number, number, number];
  scale?: [number, number, number] | number;
}

/** Collects painted primitives and bakes them into one flat-shaded geometry. */
export class Sculpture {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, paint: Paint, place: Placement = {}): this {
    const geometry = source.index ? source.toNonIndexed() : source;
    if (geometry !== source) source.dispose();
    geometry.deleteAttribute('uv');
    geometry.deleteAttribute('normal');
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...(place.at ?? [0, 0, 0])),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(place.rotate ?? [0, 0, 0]))),
      typeof place.scale === 'number' ? new THREE.Vector3().setScalar(place.scale) : new THREE.Vector3(...(place.scale ?? [1, 1, 1])),
    );
    geometry.applyMatrix4(matrix);
    const position = geometry.getAttribute('position');
    const colors = new Float32Array(position.count * 3);
    const color = new THREE.Color();
    for (let i = 0; i < position.count; i += 3) {
      // Painting whole faces keeps patches of fur crisp instead of blended.
      const cx = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3;
      const cy = (position.getY(i) + position.getY(i + 1) + position.getY(i + 2)) / 3;
      const cz = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3;
      color.set(typeof paint === 'function' ? paint(cx, cy, cz) : paint);
      for (let v = 0; v < 3; v++) color.toArray(colors, (i + v) * 3);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(geometry);
    return this;
  }

  box(w: number, h: number, d: number, paint: Paint, place?: Placement): this {
    return this.add(new THREE.BoxGeometry(w, h, d), paint, place);
  }

  ball(radius: number, paint: Paint, place?: Placement, detail = 1): this {
    return this.add(new THREE.IcosahedronGeometry(radius, detail), paint, place);
  }

  tube(top: number, bottom: number, height: number, sides: number, paint: Paint, place?: Placement): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), paint, place);
  }

  cone(radius: number, height: number, sides: number, paint: Paint, place?: Placement): this {
    return this.add(new THREE.ConeGeometry(radius, height, sides), paint, place);
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    for (const part of this.parts) part.dispose();
    this.parts.length = 0;
    merged.computeVertexNormals();
    return merged;
  }
}

/** Tiny tiling noise texture, sampled without filtering. */
export function speckleTexture(size: number, low: number, high: number, seed = 1): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  let s = seed;
  for (let i = 0; i < size * size; i++) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const v = low + (((s >>> 16) & 255) / 255) * (high - low);
    data.set([v, v, v, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}
