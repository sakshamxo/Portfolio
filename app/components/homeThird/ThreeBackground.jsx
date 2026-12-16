"use client";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import "./Homethird.css";

/*
  Interactive particle headline.
  Thousands of particles hold the shape of a phrase. The pointer pushes them
  away (they glow azure while moving), they spring back, and a click sends a
  shockwave that re-forms them into the next shape.
*/

const CREAM = new THREE.Color("#f4e7d4");
const AZURE = new THREE.Color("#8fd3ff");
const FONT = '"Radio Grotesk", "Helvetica Neue", Arial, sans-serif';
// heavier cut used on phones, where thin letters break up into dust
const FONT_BLACK = '"Radio Grotesk Black", "Radio Grotesk", Arial, sans-serif';
// max particles per sampled ink pixel; the rest become faint background dust
const DENSITY = 0.75;

// ---------- shape sampling ----------

function shuffle(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

// Render lines of text to an offscreen canvas and return N points in world space.
function sampleText(lines, N, worldW, worldH, scale = 0.86, font = FONT, density = DENSITY) {
  const cw = 1400;
  const ch = Math.round(cw * (worldH / worldW));
  const c = document.createElement("canvas");
  c.width = cw;
  c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  // fit the longest line to the width, and all lines to the height
  let size = 200;
  ctx.font = `${size}px ${font}`;
  const longest = Math.max(...lines.map((l) => ctx.measureText(l).width));
  size = Math.min((size * cw * scale) / longest, (ch * 0.8) / (lines.length * 1.08));
  ctx.font = `${size}px ${font}`;
  const lh = size * 1.08;
  const y0 = ch / 2 - ((lines.length - 1) * lh) / 2;
  lines.forEach((l, i) => ctx.fillText(l, cw / 2, y0 + i * lh));

  const data = ctx.getImageData(0, 0, cw, ch).data;
  const pts = [];
  const step = 2;
  for (let y = 0; y < ch; y += step) {
    for (let x = 0; x < cw; x += step) {
      if (data[(y * cw + x) * 4 + 3] > 128) pts.push([x, y]);
    }
  }
  shuffle(pts);
  // small shapes (like </>) can't hold every particle without turning into a
  // solid blob, so only `fill` particles are visible; the spare ones travel
  // with the shape but fade out completely (vis = 0)
  const fill = Math.min(N, Math.max(1, Math.floor(pts.length * density)));
  const pos = new Float32Array(N * 3);
  const vis = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const shown = i < fill && pts.length > 0;
    const [x, y] = pts.length ? pts[shown ? i : Math.floor(Math.random() * fill)] : [cw / 2, ch / 2];
    pos[i * 3] = ((x + (Math.random() - 0.5) * step) / cw - 0.5) * worldW;
    pos[i * 3 + 1] = -((y + (Math.random() - 0.5) * step) / ch - 0.5) * worldH;
    pos[i * 3 + 2] = (Math.random() - 0.5) * 0.18;
    vis[i] = shown ? 1 : 0;
  }
  return { pos, vis };
}

function sampleSphere(N, r) {
  const out = new Float32Array(N * 3);
  const g = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const rad = Math.sqrt(1 - y * y);
    const t = g * i;
    const rr = r * (0.96 + Math.random() * 0.08);
    out[i * 3] = Math.cos(t) * rad * rr;
    out[i * 3 + 1] = y * rr;
    out[i * 3 + 2] = Math.sin(t) * rad * rr;
  }
  return { pos: out, vis: new Float32Array(N).fill(1) };
}

function buildShapes(N, w, h) {
  const narrow = w / h < 1.1;
  const phrase = narrow
    ? ["Crafting", "code,", "creating", "experiences."]
    : ["Crafting code,", "creating experiences."];
  const name = narrow ? ["Saksham", "Soni"] : ["Saksham Soni"];
  const font = narrow ? FONT_BLACK : FONT;
  return [
    sampleText(phrase, N, w, h, narrow ? 0.92 : 0.86, font),
    // the sign has thick, short strokes, so it needs far fewer particles than words
    sampleText(["</>"], N, w, h, 0.5, FONT, narrow ? 0.22 : 0.45),
    sampleSphere(N, Math.min(w, h) * 0.34),
    sampleText(name, N, w, h, 0.8, font),
  ];
}

// ---------- shaders ----------

const vertex = /* glsl */ `
  attribute float aSize;
  attribute float aHeat;
  attribute float aAlpha;
  varying float vAlpha;
  uniform float uPixelRatio;
  uniform float uScale;
  varying float vHeat;
  varying float vDepth;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * uScale * uPixelRatio * (1.0 + aHeat * 0.8) / -mv.z;
    vHeat = aHeat;
    vAlpha = aAlpha;
    vDepth = clamp((position.z + 1.0) * 0.5, 0.0, 1.0);
  }
`;

const fragment = /* glsl */ `
  uniform vec3 uCream;
  uniform vec3 uAzure;
  uniform float uBright;
  varying float vHeat;
  varying float vAlpha;
  varying float vDepth;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d);
    a *= a;
    vec3 col = mix(uCream, uAzure, clamp(vHeat, 0.0, 1.0));
    gl_FragColor = vec4(col, min(1.0, a * (0.55 + 0.45 * vDepth) * (0.85 + vHeat * 0.6) * uBright) * vAlpha);
  }
`;

// ---------- particle system ----------

const Field = ({ count, shapeIndex, pulse, pointerActive, pointerPos, reducedMotion }) => {
  const { viewport, size, gl } = useThree();
  const pointsRef = useRef();
  const groupRef = useRef();

  const w = viewport.width;
  const h = viewport.height;
  const shapes = useMemo(() => buildShapes(count, w, h), [count, w, h]);

  const sim = useMemo(() => {
    const pos = new Float32Array(count * 3);
    const vel = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    const sizes = new Float32Array(count);
    const heat = new Float32Array(count);
    const alpha = new Float32Array(count).fill(1);
    for (let i = 0; i < count; i++) {
      // start scattered so the first frame assembles the headline
      pos[i * 3] = (Math.random() - 0.5) * w * 1.6;
      pos[i * 3 + 1] = (Math.random() - 0.5) * h * 1.6;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 4;
      phase[i] = Math.random() * Math.PI * 2;
      sizes[i] = 5 + Math.random() * 9;
    }
    return { pos, vel, phase, sizes, heat, alpha };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: vertex,
        fragmentShader: fragment,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uPixelRatio: { value: Math.min(gl.getPixelRatio(), 2) },
          uScale: { value: 1.9 },
          uCream: { value: CREAM },
          uAzure: { value: AZURE },
          uBright: { value: 1 },
        },
      }),
    [gl]
  );

  // particle size follows the stage; phones get finer particles so letters stay crisp
  useEffect(() => {
    material.uniforms.uScale.value =
      size.width < 640 ? 2.1 : Math.max(Math.min(size.width, size.height) / 260, 1.9);
  }, [size.width, size.height, material]);

  // click shockwave
  const lastPulse = useRef(pulse.current.id);
  const mouse = useRef(new THREE.Vector3(1e5, 1e5, 0));

  useFrame((state, delta) => {
    const dt = Math.min(delta * 60, 2.5); // normalised to 60fps
    const t = state.clock.elapsedTime;
    const target = shapes[shapeIndex].pos;
    const shown = shapes[shapeIndex].vis;
    const { pos, vel, phase, heat, alpha } = sim;

    if (pointerActive.current) {
      mouse.current.set((pointerPos.current.x * w) / 2, (pointerPos.current.y * h) / 2, 0);
    } else {
      mouse.current.set(1e5, 1e5, 0);
    }
    const mx = mouse.current.x;
    const my = mouse.current.y;
    const R = Math.min(w, h) * 0.2;
    const R2 = R * R;
    const push = reducedMotion ? 0.02 : 0.11;

    let shock = 0;
    let sx = 0;
    let sy = 0;
    if (pulse.current.id !== lastPulse.current) {
      lastPulse.current = pulse.current.id;
      shock = reducedMotion ? 0 : 1;
      sx = (pulse.current.x * w) / 2;
      sy = (pulse.current.y * h) / 2;
    }

    const spring = 0.035;
    const damp = Math.pow(0.86, dt);
    const breathe = reducedMotion ? 0 : 0.012;

    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const px = pos[i3];
      const py = pos[i3 + 1];
      const pz = pos[i3 + 2];
      const ph = phase[i];

      let ax = (target[i3] + Math.sin(t * 0.9 + ph) * breathe - px) * spring;
      let ay = (target[i3 + 1] + Math.cos(t * 0.7 + ph) * breathe - py) * spring;
      let az = (target[i3 + 2] - pz) * spring;

      const dx = px - mx;
      const dy = py - my;
      const d2 = dx * dx + dy * dy;
      if (d2 < R2) {
        const d = Math.sqrt(d2) + 1e-4;
        const f = (1 - d / R) * push;
        ax += (dx / d) * f;
        ay += (dy / d) * f;
        az += f * 0.6 * Math.sin(ph);
      }

      if (shock) {
        const ex = px - sx;
        const ey = py - sy;
        const ed = Math.sqrt(ex * ex + ey * ey) + 0.05;
        const s = 0.9 / (1 + ed * 1.5);
        vel[i3] += (ex / ed) * s;
        vel[i3 + 1] += (ey / ed) * s;
        vel[i3 + 2] += (Math.random() - 0.5) * s * 2.5;
      }

      vel[i3] = (vel[i3] + ax * dt) * damp;
      vel[i3 + 1] = (vel[i3 + 1] + ay * dt) * damp;
      vel[i3 + 2] = (vel[i3 + 2] + az * dt) * damp;
      pos[i3] = px + vel[i3] * dt;
      pos[i3 + 1] = py + vel[i3 + 1] * dt;
      pos[i3 + 2] = pz + vel[i3 + 2] * dt;

      const sp = Math.abs(vel[i3]) + Math.abs(vel[i3 + 1]) + Math.abs(vel[i3 + 2]);
      heat[i] += (Math.min(sp * 9, 1) - heat[i]) * 0.15;
      alpha[i] += (shown[i] - alpha[i]) * 0.04 * dt;
    }

    const geo = pointsRef.current.geometry;
    geo.attributes.position.needsUpdate = true;
    geo.attributes.aHeat.needsUpdate = true;
    geo.attributes.aAlpha.needsUpdate = true;

    // gentle parallax tilt toward the pointer; the sphere also turns slowly
    const g = groupRef.current;
    const tx = pointerActive.current ? -pointerPos.current.y * 0.08 : 0;
    const ty = pointerActive.current ? pointerPos.current.x * 0.12 : 0;
    const spin = shapeIndex === 2 && !reducedMotion ? t * 0.25 : 0;
    g.rotation.x += (tx - g.rotation.x) * 0.05;
    g.rotation.y += (ty + spin - g.rotation.y) * (shapeIndex === 2 ? 1 : 0.05);
  });

  return (
    <group ref={groupRef}>
      <points ref={pointsRef} material={material} frustumCulled={false}>
        <bufferGeometry>
          <bufferAttribute attach="attributes-position" args={[sim.pos, 3]} />
          <bufferAttribute attach="attributes-aSize" args={[sim.sizes, 1]} />
          <bufferAttribute attach="attributes-aHeat" args={[sim.heat, 1]} />
          <bufferAttribute attach="attributes-aAlpha" args={[sim.alpha, 1]} />
        </bufferGeometry>
      </points>
    </group>
  );
};

const AUTO_MS = 6000; // time each shape holds before auto-changing

const LABELS = [
  "Crafting code, creating experiences.",
  "Code",
  "A sphere of particles",
  "Saksham Soni",
];

const ThreeModel = () => {
  const wrapRef = useRef(null);
  const pointerActive = useRef(false);
  const pointerPos = useRef({ x: 0, y: 0 }); // -1..1 within the stage
  const pulse = useRef({ id: 0, x: 0, y: 0 });
  const [shapeIndex, setShapeIndex] = useState(0);
  const [visible, setVisible] = useState(false);
  const [fontReady, setFontReady] = useState(false);
  const [count, setCount] = useState(9000);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    setCount(9000);
    // sample the headline only once the site font has loaded
    const done = () => setFontReady(true);
    if (document.fonts?.load) {
      const black = new FontFace("Radio Grotesk Black", "url(/fonts/PPRadioGrotesk-Black.woff)");
      Promise.all([
        document.fonts.load(`100px ${FONT}`),
        black.load().then((f) => document.fonts.add(f)),
      ]).then(done, done);
      setTimeout(done, 1500);
    } else done();

    // only animate while the section is on screen
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), {
      rootMargin: "100px",
    });
    if (wrapRef.current) io.observe(wrapRef.current);
    return () => io.disconnect();
  }, []);

  // Auto-cycle: move to the next shape every few seconds while the section is
  // on screen. Pauses while the visitor's pointer is inside the stage, and the
  // timer restarts after every change (including manual clicks).
  useEffect(() => {
    if (!visible || reducedMotion) return;
    let timer;
    const tick = () => {
      if (pointerActive.current) {
        // visitor is playing with it; check again shortly
        timer = setTimeout(tick, 1500);
        return;
      }
      pulse.current = { id: pulse.current.id + 1, x: 0, y: 0 };
      setShapeIndex((i) => (i + 1) % LABELS.length);
    };
    timer = setTimeout(tick, AUTO_MS);
    return () => clearTimeout(timer);
  }, [visible, reducedMotion, shapeIndex]);

  const reshape = (clientX, clientY) => {
    const r = wrapRef.current.getBoundingClientRect();
    pulse.current = {
      id: pulse.current.id + 1,
      x: ((clientX - r.left) / r.width) * 2 - 1,
      y: -((clientY - r.top) / r.height) * 2 + 1,
    };
    setShapeIndex((i) => (i + 1) % LABELS.length);
    setTouched(true);
  };

  return (
    <div
      ref={wrapRef}
      className="particle-stage"
      onPointerMove={(e) => {
        const r = wrapRef.current.getBoundingClientRect();
        pointerPos.current = {
          x: ((e.clientX - r.left) / r.width) * 2 - 1,
          y: -((e.clientY - r.top) / r.height) * 2 + 1,
        };
        pointerActive.current = true;
      }}
      onPointerLeave={() => (pointerActive.current = false)}
      onPointerUp={(e) => {
        if (e.pointerType !== "mouse") pointerActive.current = false;
      }}
      onClick={(e) => reshape(e.clientX, e.clientY)}>
      {fontReady && (
        <Canvas
          frameloop={visible ? "always" : "never"}
          camera={{ position: [0, 0, 6], fov: 45 }}
          dpr={[1, 2]}
          gl={{ antialias: false, alpha: true, powerPreference: "high-performance" }}
          aria-hidden="true">
          <Field
            count={count}
            shapeIndex={shapeIndex}
            pulse={pulse}
            pointerActive={pointerActive}
            pointerPos={pointerPos}
            reducedMotion={reducedMotion}
          />
        </Canvas>
      )}

      <p className="sr-only" aria-live="polite">
        {LABELS[shapeIndex]}
      </p>

      <div className="particle-hint" data-hidden={touched}>
        <span className="particle-hint-dot" aria-hidden="true" />
        Move through it, click to reshape
      </div>

      <button
        type="button"
        className="particle-reshape"
        onClick={(e) => {
          e.stopPropagation();
          const r = wrapRef.current.getBoundingClientRect();
          reshape(r.left + r.width / 2, r.top + r.height / 2);
        }}>
        Reshape
        <span className="particle-count" aria-hidden="true">
          {shapeIndex + 1}/{LABELS.length}
        </span>
      </button>
    </div>
  );
};

export default ThreeModel;
