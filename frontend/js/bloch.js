/* 3D Bloch spheres (Three.js). One sphere per qubit, side by side; arrows glide to new states and can leave a trail.
   Bloch (x, y, z) is drawn as three.js (y, z, x): |0> up, |+> towards the viewer, |+i> to the right. */
import * as THREE from 'three';
import { OrbitControls } from '../vendor/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from '../vendor/CSS2DRenderer.js';

const toThree = (v) => new THREE.Vector3(v.y, v.z, v.x);
const GAP = 2.9;

export class BlochView {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.labels = new CSS2DRenderer();
    Object.assign(this.labels.domElement.style, { position: 'absolute', inset: '0', pointerEvents: 'none' });
    container.prepend(this.labels.domElement);
    container.prepend(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    Object.assign(this.controls, { enableDamping: true, enablePan: false, minDistance: 3, maxDistance: 30 });
    this.scene.add(new THREE.HemisphereLight(0xcfe0ff, 0x0a1020, 1.0));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2); sun.position.set(3, 5, 4); this.scene.add(sun);
    this.spheres = [];
    new ResizeObserver(() => this.resize()).observe(container);
    this.setCount(1);
    this.loop();
  }

  label(text, pos, cls = 'blabel') {
    const d = document.createElement('div'); d.className = cls; d.innerHTML = text;
    const o = new CSS2DObject(d); o.position.copy(pos); return o;
  }

  setCount(n) {
    this.spheres.forEach((s) => { this.scene.remove(s.group); s.group.traverse((o) => { if (o.element) o.element.remove(); }); });
    this.spheres = [];
    for (let i = 0; i < n; i++) this.spheres.push(this.makeSphere((i - (n - 1) / 2) * GAP, n > 1 ? `q${i}` : ''));
    const d = n === 1 ? 4.6 : 3.2 + n * 2.2;
    this.camera.position.set(d * 0.55, d * 0.42, d * 0.78);
    this.controls.target.set(0, 0, 0);
    this.resize();
  }

  makeSphere(x, title) {
    const g = new THREE.Group(); g.position.x = x;
    g.add(new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), new THREE.MeshStandardMaterial({ color: 0x5b7bd5, transparent: true, opacity: 0.1, depthWrite: false })));
    const ring = (rot, color, op) => {
      const pts = []; for (let k = 0; k <= 96; k++) { const a = (k / 96) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a))); }
      const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color, transparent: true, opacity: op }));
      l.rotation.set(...rot); g.add(l);
    };
    ring([0, 0, 0], 0x7dd3fc, 0.55); ring([Math.PI / 2, 0, 0], 0x334a73, 0.6); ring([0, 0, Math.PI / 2], 0x334a73, 0.6);
    const axis = (a, b) => g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0x475a7c })));
    axis(new THREE.Vector3(0, -1.25, 0), new THREE.Vector3(0, 1.25, 0));
    axis(new THREE.Vector3(-1.25, 0, 0), new THREE.Vector3(1.25, 0, 0));
    axis(new THREE.Vector3(0, 0, -1.25), new THREE.Vector3(0, 0, 1.25));
    g.add(this.label('|0⟩', new THREE.Vector3(0, 1.42, 0)), this.label('|1⟩', new THREE.Vector3(0, -1.42, 0)),
      this.label('|+⟩', new THREE.Vector3(0, 0, 1.45)), this.label('|−⟩', new THREE.Vector3(0, 0, -1.45)),
      this.label('|+i⟩', new THREE.Vector3(1.45, 0, 0)), this.label('|−i⟩', new THREE.Vector3(-1.45, 0, 0)));
    let titleObj = null;
    if (title) { titleObj = this.label(title, new THREE.Vector3(0, -1.9, 0), 'blabel title'); g.add(titleObj); }
    const mat = new THREE.MeshStandardMaterial({ color: 0x2dd4bf, emissive: 0x2dd4bf, emissiveIntensity: 0.55 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1, 12), mat);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 16), mat);
    const tip = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffffff }));
    const arrow = new THREE.Group(); arrow.add(shaft, head); g.add(arrow, tip);
    const proj = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineDashedMaterial({ color: 0x94a3b8, dashSize: 0.06, gapSize: 0.05 }));
    g.add(proj);
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * 1200), 3));
    trailGeo.setDrawRange(0, 0);
    const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.85 }));
    g.add(trail);
    this.scene.add(g);
    const s = { group: g, arrow, shaft, head, tip, mat, proj, trail, trailN: 0, cur: new THREE.Vector3(0, 1, 0), target: new THREE.Vector3(0, 1, 0), titleObj, trailOn: false };
    this.place(s, s.cur);
    return s;
  }

  place(s, v) {
    const len = v.length();
    const dir = len > 1e-6 ? v.clone().normalize() : new THREE.Vector3(0, 1, 0);
    const L = Math.max(len, 0.001);
    s.shaft.scale.y = Math.max(0.001, L - 0.2); s.shaft.position.y = (L - 0.2) / 2;
    s.head.position.y = Math.max(0.11, L - 0.11);
    s.arrow.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    s.arrow.visible = len > 0.02;
    s.tip.position.copy(v);
    const c = new THREE.Color(0x2dd4bf).lerp(new THREE.Color(0xa78bfa), 1 - Math.min(1, len));
    s.mat.color.copy(c); s.mat.emissive.copy(c);
    s.proj.geometry.setFromPoints([v, new THREE.Vector3(v.x, 0, v.z)]); s.proj.computeLineDistances();
  }

  /* v in Bloch coordinates {x, y, z}; instant = jump without gliding */
  setVector(i, v, instant = false) {
    const s = this.spheres[i]; if (!s) return;
    s.target = toThree(v);
    if (instant) { s.cur.copy(s.target); this.place(s, s.cur); this.addTrail(s); }
  }

  setTrail(i, on) { const s = this.spheres[i]; if (s) s.trailOn = on; }
  clearTrails() { this.spheres.forEach((s) => { s.trailN = 0; s.trail.geometry.setDrawRange(0, 0); }); }
  setTitle(i, html) { const s = this.spheres[i]; if (s && s.titleObj) s.titleObj.element.innerHTML = html; }

  addTrail(s) {
    if (!s.trailOn || s.trailN >= 1200) return;
    s.trail.geometry.attributes.position.array.set([s.cur.x * 1.002, s.cur.y * 1.002, s.cur.z * 1.002], s.trailN * 3);
    s.trailN++; s.trail.geometry.setDrawRange(0, s.trailN); s.trail.geometry.attributes.position.needsUpdate = true;
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h); this.labels.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }

  loop() {
    requestAnimationFrame(() => this.loop());
    if (this.container.offsetParent === null) return;
    this.spheres.forEach((s) => {
      if (s.cur.distanceTo(s.target) > 1e-4) { s.cur.lerp(s.target, 0.25); this.place(s, s.cur); this.addTrail(s); }
    });
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
  }
}
