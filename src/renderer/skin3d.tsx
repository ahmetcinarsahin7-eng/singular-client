import { useEffect, useRef, useState } from 'react';
import { t } from './i18n';

/** Bundled generic default avatar shown before a skin loads (not Mojang's Steve). */
const DEFAULT_SKIN = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAABaklEQVR4Xu3YIU/DQBjG8ZVUkQW1LGSiagayIFDLgkAhSQ0TE2SfgCDIgp5C8CFQFVMoBAoxgV74BBMLWabIQnDgmt6R3L1LxbV3/5/qlrbXe+7t3aVRw+I+ff81nXI9mhvvcDy8i2xtuLTnsvEqIIAqjIJLBOAy/SoggCqMgkvR+GxmXOcPW4nx+T43y1LP/zQfOt0nBF8B8eTGPIIdcwE0VsuyFVCqgEoTV8D+6VXeWPG47sQBdLtHeV+Lx3UnDmAxm+Z9LR7XXSztwGv2rJx6MUqll1aaOABfOqz7twb3B5fKvmC7/VKu+Vi8Gdft8e3KuK9Yr82rxkvW3+n+k0GmPN+u3x/Ec4CvCMDXkZWKeifnyjvbbB4o1+pzgC7pPSh/tdvmraNtDtA9pupWsZOo97ftRG1zQvAVQADSd8VXBODryEoRgDQpXwUfQPzzvVEGV//tu+ArIPgAAAAAAAAAAAAAAACA//4A40FC9aLfT4MAAAAASUVORK5CYII=';

/**
 * A pure-CSS 3D Minecraft skin viewer. Builds the player model out of six-faced
 * cuboids, each face mapping a region of the 64×64 skin texture, and lets the user
 * drag with the mouse to rotate. No external dependency.
 */

type UV = [number, number]; // top-left pixel of the face in the 64×64 texture
interface BoxSpec {
  w: number; h: number; d: number;       // size in skin units
  pos: [number, number, number];         // center position in units (y is down)
  uv: { front: UV; back: UV; right: UV; left: UV; top: UV; bottom: UV };
  grow?: number;                          // overlay inflation per side (skin units)
}

// Classic (non-slim) player model, 64×64 layout. Left limbs mirror the right.
// Base layer first, then the outer (overlay) layer — hat/hair, jacket, sleeves, pants —
// so skins that keep their hair in the hat layer don't render bald.
const MODEL: BoxSpec[] = [
  { w: 8, h: 8, d: 8, pos: [0, -12, 0], uv: { top: [8, 0], bottom: [16, 0], right: [0, 8], front: [8, 8], left: [16, 8], back: [24, 8] } }, // head
  { w: 8, h: 12, d: 4, pos: [0, -2, 0], uv: { top: [20, 16], bottom: [28, 16], right: [16, 20], front: [20, 20], left: [28, 20], back: [32, 20] } }, // body
  { w: 4, h: 12, d: 4, pos: [-6, -2, 0], uv: { top: [44, 16], bottom: [48, 16], right: [40, 20], front: [44, 20], left: [48, 20], back: [52, 20] } }, // right arm
  { w: 4, h: 12, d: 4, pos: [6, -2, 0], uv: { top: [44, 16], bottom: [48, 16], right: [40, 20], front: [44, 20], left: [48, 20], back: [52, 20] } }, // left arm (mirror)
  { w: 4, h: 12, d: 4, pos: [-2, 10, 0], uv: { top: [4, 16], bottom: [8, 16], right: [0, 20], front: [4, 20], left: [8, 20], back: [12, 20] } }, // right leg
  { w: 4, h: 12, d: 4, pos: [2, 10, 0], uv: { top: [4, 16], bottom: [8, 16], right: [0, 20], front: [4, 20], left: [8, 20], back: [12, 20] } }, // left leg
  // --- outer layer (64×64 second region) ---
  { w: 8, h: 8, d: 8, pos: [0, -12, 0], grow: 0.5, uv: { top: [40, 0], bottom: [48, 0], right: [32, 8], front: [40, 8], left: [48, 8], back: [56, 8] } }, // hat / hair
  { w: 8, h: 12, d: 4, pos: [0, -2, 0], grow: 0.4, uv: { top: [20, 32], bottom: [28, 32], right: [16, 36], front: [20, 36], left: [28, 36], back: [32, 36] } }, // jacket
  { w: 4, h: 12, d: 4, pos: [-6, -2, 0], grow: 0.4, uv: { top: [44, 32], bottom: [48, 32], right: [40, 36], front: [44, 36], left: [48, 36], back: [52, 36] } }, // right sleeve
  { w: 4, h: 12, d: 4, pos: [6, -2, 0], grow: 0.4, uv: { top: [52, 48], bottom: [56, 48], right: [48, 52], front: [52, 52], left: [56, 52], back: [60, 52] } }, // left sleeve
  { w: 4, h: 12, d: 4, pos: [-2, 10, 0], grow: 0.4, uv: { top: [4, 32], bottom: [8, 32], right: [0, 36], front: [4, 36], left: [8, 36], back: [12, 36] } }, // right pant
  { w: 4, h: 12, d: 4, pos: [2, 10, 0], grow: 0.4, uv: { top: [4, 48], bottom: [8, 48], right: [0, 52], front: [4, 52], left: [8, 52], back: [12, 52] } }, // left pant
];

function Box({ spec, src, S }: { spec: BoxSpec; src: string; S: number }) {
  const { w, h, d, pos, uv } = spec;
  const g = spec.grow ?? 0;
  const W = (w + 2 * g) * S, H = (h + 2 * g) * S, D = (d + 2 * g) * S;
  const faces: { k: keyof BoxSpec['uv']; rw: number; rh: number; t: string }[] = [
    { k: 'front', rw: w, rh: h, t: `translateZ(${D / 2}px)` },
    { k: 'back', rw: w, rh: h, t: `rotateY(180deg) translateZ(${D / 2}px)` },
    { k: 'right', rw: d, rh: h, t: `rotateY(-90deg) translateZ(${W / 2}px)` },
    { k: 'left', rw: d, rh: h, t: `rotateY(90deg) translateZ(${W / 2}px)` },
    { k: 'top', rw: w, rh: d, t: `rotateX(90deg) translateZ(${H / 2}px)` },
    { k: 'bottom', rw: w, rh: d, t: `rotateX(-90deg) translateZ(${H / 2}px)` },
  ];
  return (
    <div className="sk-box" style={{ transform: `translate3d(${pos[0] * S}px, ${pos[1] * S}px, 0)` }}>
      {faces.map((f) => {
        const [u, v] = uv[f.k];
        // Screen size grows with the overlay, but we still sample exactly rw×rh texture
        // pixels — so scale the background per face to avoid bleeding into neighbours.
        const sw = (f.rw + 2 * g) * S, sh = (f.rh + 2 * g) * S;
        const bgW = 64 * S * sw / (f.rw * S), bgH = 64 * S * sh / (f.rh * S);
        return (
          <div key={f.k} className="sk-face" style={{
            width: sw, height: sh,
            transform: `translate(-50%, -50%) ${f.t}`,
            backgroundImage: `url("${src}")`,
            backgroundSize: `${bgW}px ${bgH}px`,
            backgroundPosition: `-${u * (bgW / 64)}px -${v * (bgH / 64)}px`,
          }} />
        );
      })}
    </div>
  );
}

export function Skin3D({ src: rawSrc, size = 9 }: { src?: string; size?: number }) {
  const src = rawSrc || DEFAULT_SKIN;
  const [rot, setRot] = useState({ x: -8, y: -22 });
  const drag = useRef<{ x: number; y: number; rx: number; ry: number } | null>(null);
  const idle = useRef(true);

  // Gentle idle sway until the user grabs it.
  useEffect(() => {
    let raf = 0; let t = 0;
    const tick = () => {
      if (idle.current) { t += 0.016; setRot((r) => ({ x: r.x, y: -22 + Math.sin(t) * 10 })); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const onDown = (e: React.PointerEvent) => {
    idle.current = false;
    drag.current = { x: e.clientX, y: e.clientY, rx: rot.x, ry: rot.y };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const dx = e.clientX - drag.current.x, dy = e.clientY - drag.current.y;
    setRot({ x: Math.max(-40, Math.min(40, drag.current.rx - dy * 0.5)), y: drag.current.ry + dx * 0.5 });
  };
  const onUp = () => { drag.current = null; };

  return (
    <div className="skin3d-stage" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp} title={t('Döndürmek için sürükle')}>
      <div className="skin3d-model" style={{ transform: `rotateX(${rot.x}deg) rotateY(${rot.y}deg)` }}>
        {MODEL.map((spec, i) => <Box key={i} spec={spec} src={src} S={size} />)}
      </div>
      <div className="skin3d-shadow" />
    </div>
  );
}
