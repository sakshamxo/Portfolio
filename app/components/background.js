"use client";
import React, { useEffect, useRef } from "react";

/*
  Floating background ring.
  Instead of a fixed CSS keyframe loop, the ring travels through an endless
  series of random waypoints. A Catmull-Rom spline joins them, so speed and
  direction change smoothly and the path never repeats.
*/

const SEGMENT_SECONDS = 6.5; // time to travel from one waypoint to the next
const X_RANGE = [0, 85]; // vw
const Y_RANGE = [0, 75]; // vh
const ROT_RANGE = [-12, 12]; // deg
const MIN_HOP = 30; // keep each new waypoint at least this far away (vw/vh units)

const rand = ([min, max]) => min + Math.random() * (max - min);

const randomPoint = (from) => {
  let p;
  let tries = 0;
  do {
    p = { x: rand(X_RANGE), y: rand(Y_RANGE), r: rand(ROT_RANGE) };
    tries++;
  } while (from && Math.hypot(p.x - from.x, p.y - from.y) < MIN_HOP && tries < 10);
  return p;
};

// Catmull-Rom interpolation between p1 and p2 (p0 and p3 shape the curve)
const cr = (p0, p1, p2, p3, t) => {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
};

const Background = () => {
  const ringRef = useRef(null);

  useEffect(() => {
    const el = ringRef.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const start = { x: 0, y: 0, r: 0 };
    const pts = [start, start, randomPoint(start)];
    pts.push(randomPoint(pts[2]));

    let t = 0;
    let last = performance.now();
    let raf;

    const frame = (now) => {
      // clamp so returning to a background tab doesn't cause a jump
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      t += dt / SEGMENT_SECONDS;
      while (t >= 1) {
        t -= 1;
        pts.shift();
        pts.push(randomPoint(pts[pts.length - 1]));
      }
      const [a, b, c, d] = pts;
      const x = cr(a.x, b.x, c.x, d.x, t);
      const y = cr(a.y, b.y, c.y, d.y, t);
      const r = cr(a.r, b.r, c.r, d.r, t);
      el.style.transform = `translate3d(${x}vw, ${y}vh, 0) rotate(${r}deg)`;
      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="fixed -z-10">
      <div
        ref={ringRef}
        className="background h-[28rem] w-[28rem] fixed flex justify-items-center items-center top-0 left-0 rounded-full blur-xl bg-brand dark:bg-azure transition-colors duration-500 will-change-transform">
        <div className="mx-auto h-96 w-96 self-center justify-self-center rounded-full bg-grey border-brand-dark border-[24px] dark:bg-pop dark:border-azure-dark transition duration-500 "></div>
      </div>
    </div>
  );
};

export default Background;
