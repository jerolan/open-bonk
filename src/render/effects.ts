import * as THREE from 'three';

const PARTICLES = 700;
const DIGITS = 480;
const ARCS = 48;
/** Damage numbers this close together, this soon, would only cover each other. */
const NUMBER_GAP = 2.4;
const NUMBER_PAUSE = 0.45;

interface Particle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  life: number;
  total: number;
  color: THREE.Color;
}

interface Arc {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  life: number;
  total: number;
}

/** Pooled hit sparks, sweeping arcs and floating damage numbers. */
export class Effects {
  readonly group = new THREE.Group();
  /** Lowers flashes and particle counts for players sensitive to them. */
  reduced = false;
  /** Share of the particles worth drawing on this device. */
  density = 1;
  private readonly particles: Particle[] = [];
  private nextParticle = 0;
  private readonly cubes: THREE.InstancedMesh;
  private readonly arcs: Arc[] = [];
  private nextArc = 0;
  private readonly digits: THREE.InstancedMesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly digitBirth: THREE.InstancedBufferAttribute;
  private readonly digitData: THREE.InstancedBufferAttribute;
  private readonly digitColor: THREE.InstancedBufferAttribute;
  private nextDigit = 0;
  private readonly numbers = Array.from({ length: 24 }, () => ({ x: 0, z: 0, at: -100, big: false }));
  private nextNumber = 0;
  private time = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly tint = new THREE.Color();

  constructor() {
    // Confetti shrinks away close to the camera, where one piece would cover the view.
    const confetti = new THREE.MeshBasicMaterial();
    confetti.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        'vec3 transformed = position * smoothstep(2.0, 6.0, -(modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0)).z);',
      );
    };
    this.cubes = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), confetti, PARTICLES);
    this.cubes.frustumCulled = false;
    this.cubes.count = 0;
    this.cubes.setColorAt(0, new THREE.Color());
    for (let i = 0; i < PARTICLES; i++) {
      this.particles.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, life: 0, total: 1, color: new THREE.Color() });
    }

    const ring = new THREE.RingGeometry(0, 1, 28, 1).rotateX(-Math.PI / 2);
    for (let i = 0; i < ARCS; i++) {
      const material = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: { tint: { value: new THREE.Color() }, progress: { value: 0 }, halfArc: { value: 1 }, thickness: { value: 0.45 } },
        vertexShader: `varying vec2 p; void main() { p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `varying vec2 p; uniform vec3 tint; uniform float progress, halfArc, thickness;
          void main() {
            float r = length(p), a = atan(p.x, p.y);
            if (abs(a) > halfArc) discard;
            float sweep = clamp((a / halfArc + 1.0) * 0.5, 0.0, 1.0);
            float edge = smoothstep(1.0 - thickness, 1.0, r) * step(r, 1.0);
            float reveal = step(sweep, progress * 2.2) * smoothstep(0.0, 0.25, sweep - progress * 1.3 + 0.55);
            float alpha = floor(edge * reveal * (1.0 - progress) * 5.0 + 0.5) / 5.0;
            if (alpha < 0.05) discard;
            gl_FragColor = vec4(mix(tint, vec3(1.0), step(0.86, r) * 0.8), alpha);
            #include <colorspace_fragment>
          }`,
      });
      const mesh = new THREE.Mesh(ring, material);
      mesh.visible = false;
      this.arcs.push({ mesh, life: 0, total: 1 });
      this.group.add(mesh);
    }

    const quad = new THREE.PlaneGeometry(1, 1);
    this.digitBirth = new THREE.InstancedBufferAttribute(new Float32Array(DIGITS).fill(-100), 1);
    this.digitData = new THREE.InstancedBufferAttribute(new Float32Array(DIGITS * 3), 3);
    this.digitColor = new THREE.InstancedBufferAttribute(new Float32Array(DIGITS * 3), 3);
    quad.setAttribute('birth', this.digitBirth);
    quad.setAttribute('data', this.digitData);
    quad.setAttribute('tone', this.digitColor);
    this.digits = new THREE.InstancedMesh(
      quad,
      new THREE.ShaderMaterial({
        transparent: true,
        depthTest: false,
        uniforms: { atlas: { value: digitAtlas() }, now: { value: 0 } },
        vertexShader: `attribute float birth; attribute vec3 data; attribute vec3 tone; uniform float now; varying vec2 vUv; varying vec3 vTone;
          void main() {
            float age = now - birth; vTone = tone;
            vUv = vec2((uv.x + data.x) / 10.0, uv.y);
            if (age > 0.75) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
            vec4 view = viewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
            float pop = data.z * (age < 0.08 ? 0.6 + age * 8.0 : 1.24 - min(age, 0.4) * 0.6) * (age > 0.6 ? (0.75 - age) / 0.15 : 1.0);
            pop *= min(1.0, -view.z / 10.0); // Never larger on screen than at the cat's distance.
            view.xy += vec2((position.x * 0.8 + data.y * 0.62) * pop, position.y * pop + age * 1.8);
            gl_Position = projectionMatrix * view;
          }`,
        fragmentShader: `uniform sampler2D atlas; varying vec2 vUv; varying vec3 vTone;
          void main() { vec4 t = texture2D(atlas, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(vTone * t.r, 1.0);
          #include <colorspace_fragment>
          }`,
      }),
      DIGITS,
    );
    this.digits.frustumCulled = false;
    this.digits.renderOrder = 10;
    this.group.add(this.cubes, this.digits);
  }

  burst(x: number, y: number, z: number, count: number, color: number, speed = 5, size = 0.16): void {
    const n = Math.ceil(count * this.density * (this.reduced ? 1 / 3 : 1));
    for (let i = 0; i < n; i++) {
      const p = this.particles[this.nextParticle];
      this.nextParticle = (this.nextParticle + 1) % PARTICLES;
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      p.x = x;
      p.y = y;
      p.z = z;
      p.vx = Math.cos(a) * v;
      p.vz = Math.sin(a) * v;
      p.vy = 2 + Math.random() * speed;
      p.size = size * (0.6 + Math.random() * 0.9);
      p.life = p.total = 0.35 + Math.random() * 0.3;
      p.color.set(color);
    }
  }

  arc(x: number, y: number, z: number, angle: number, arc: number, reach: number, color: number, life = 0.24, thickness = 0.5): void {
    const slot = this.arcs[this.nextArc];
    this.nextArc = (this.nextArc + 1) % ARCS;
    slot.life = slot.total = life;
    slot.mesh.visible = true;
    slot.mesh.position.set(x, y, z);
    slot.mesh.rotation.y = angle;
    slot.mesh.scale.setScalar(reach);
    const u = slot.mesh.material.uniforms;
    u.tint.value.set(color);
    u.halfArc.value = arc / 2;
    u.thickness.value = thickness;
  }

  number(x: number, y: number, z: number, amount: number, big: boolean): void {
    // Crowds take dozens of hits at once: show a readable sample, critical hits first.
    if (this.numbers.some((n) => this.time - n.at < NUMBER_PAUSE && (n.big || !big) && Math.hypot(n.x - x, n.z - z) < NUMBER_GAP)) return;
    Object.assign(this.numbers[this.nextNumber], { x, z, at: this.time, big });
    this.nextNumber = (this.nextNumber + 1) % this.numbers.length;
    const text = String(Math.max(1, Math.round(amount)));
    const color = this.tint.set(big ? 0xffd23e : 0xffffff);
    const jitter = (Math.random() - 0.5) * 0.8;
    this.dummy.position.set(x + jitter, y + 0.5, z + jitter);
    this.dummy.updateMatrix();
    for (let i = 0; i < text.length; i++) {
      const slot = this.nextDigit;
      this.nextDigit = (this.nextDigit + 1) % DIGITS;
      this.digits.setMatrixAt(slot, this.dummy.matrix);
      this.digitBirth.setX(slot, this.time);
      this.digitData.setXYZ(slot, Number(text[i]), i - (text.length - 1) / 2, big ? 1 : 0.62);
      this.digitColor.setXYZ(slot, color.r, color.g, color.b);
    }
    this.digits.instanceMatrix.needsUpdate = true;
    this.digitBirth.needsUpdate = this.digitData.needsUpdate = this.digitColor.needsUpdate = true;
  }

  update(dt: number): void {
    this.time += dt;
    this.digits.material.uniforms.now.value = this.time;
    let count = 0;
    for (const p of this.particles) {
      if (p.life <= 0) continue;
      p.life -= dt;
      p.vy -= 16 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 9, p.life * 7, 0);
      this.dummy.scale.setScalar(Math.max(0.001, p.size * Math.min(1, (p.life / p.total) * 2)));
      this.dummy.updateMatrix();
      this.cubes.setMatrixAt(count, this.dummy.matrix);
      this.cubes.setColorAt(count++, p.color);
    }
    this.dummy.rotation.set(0, 0, 0);
    this.dummy.scale.setScalar(1);
    this.cubes.count = count;
    this.cubes.instanceMatrix.needsUpdate = true;
    this.cubes.instanceColor!.needsUpdate = true;
    for (const a of this.arcs) {
      if (!a.mesh.visible) continue;
      a.life -= dt;
      a.mesh.visible = a.life > 0;
      a.mesh.material.uniforms.progress.value = 1 - a.life / a.total;
    }
  }

  clear(): void {
    for (const p of this.particles) p.life = 0;
    for (const a of this.arcs) a.mesh.visible = false;
    (this.digitBirth.array as Float32Array).fill(-100);
    this.digitBirth.needsUpdate = true;
  }
}

/** 5x7 bitmap digits with an outline, so numbers stay sharp at low resolution. */
function digitAtlas(): THREE.DataTexture {
  const glyphs = [
    '01110100011001110101110011000101110',
    '00100011000010000100001000010001110',
    '01110100010000100110010001000011111',
    '11110000010000101110000010000111110',
    '00010001100101010010111110001000010',
    '11111100001111000001000011000101110',
    '01110100001000011110100011000101110',
    '11111000010001000100010000100001000',
    '01110100011000101110100011000101110',
    '01110100011000101111000010000101110',
  ];
  const w = 80;
  const h = 10;
  const data = new Uint8Array(w * h * 4);
  const lit = (d: number, x: number, y: number) => x >= 0 && x < 5 && y >= 0 && y < 7 && glyphs[d][y * 5 + x] === '1';
  for (let d = 0; d < 10; d++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < 8; x++) {
        const gx = x - 1;
        const gy = y - 1;
        const on = lit(d, gx, gy);
        let outline = false;
        for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) outline ||= lit(d, gx + ox, gy + oy);
        const at = ((h - 1 - y) * w + d * 8 + x) * 4;
        data.set([on ? 255 : 20, 0, 0, on || outline ? 255 : 0], at);
      }
    }
  }
  const texture = new THREE.DataTexture(data, w, h);
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
}
