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
}

// Classic (non-slim) player model, 64×64 layout. Left limbs mirror the right.
const MODEL: BoxSpec[] = [
  { w: 8, h: 8, d: 8, pos: [0, -12, 0], uv: { top: [8, 0], bottom: [16, 0], right: [0, 8], front: [8, 8], left: [16, 8], back: [24, 8] } }, // head
  { w: 8, h: 12, d: 4, pos: [0, -2, 0], uv: { top: [20, 16], bottom: [28, 16], right: [16, 20], front: [20, 20], left: [28, 20], back: [32, 20] } }, // body
  { w: 4, h: 12, d: 4, pos: [-6, -2, 0], uv: { top: [44, 16], bottom: [48, 16], right: [40, 20], front: [44, 20], left: [48, 20], back: [52, 20] } }, // right arm
  { w: 4, h: 12, d: 4, pos: [6, -2, 0], uv: { top: [44, 16], bottom: [48, 16], right: [40, 20], front: [44, 20], left: [48, 20], back: [52, 20] } }, // left arm (mirror)
  { w: 4, h: 12, d: 4, pos: [-2, 10, 0], uv: { top: [4, 16], bottom: [8, 16], right: [0, 20], front: [4, 20], left: [8, 20], back: [12, 20] } }, // right leg
  { w: 4, h: 12, d: 4, pos: [2, 10, 0], uv: { top: [4, 16], bottom: [8, 16], right: [0, 20], front: [4, 20], left: [8, 20], back: [12, 20] } }, // left leg
];

function Box({ spec, src, S }: { spec: BoxSpec; src: string; S: number }) {
  const { w, h, d, pos, uv } = spec;
  const W = w * S, H = h * S, D = d * S;
  const faces: { k: keyof BoxSpec['uv']; fw: number; fh: number; t: string }[] = [
    { k: 'front', fw: w, fh: h, t: `translateZ(${D / 2}px)` },
    { k: 'back', fw: w, fh: h, t: `rotateY(180deg) translateZ(${D / 2}px)` },
    { k: 'right', fw: d, fh: h, t: `rotateY(-90deg) translateZ(${W / 2}px)` },
    { k: 'left', fw: d, fh: h, t: `rotateY(90deg) translateZ(${W / 2}px)` },
    { k: 'top', fw: w, fh: d, t: `rotateX(90deg) translateZ(${H / 2}px)` },
    { k: 'bottom', fw: w, fh: d, t: `rotateX(-90deg) translateZ(${H / 2}px)` },
  ];
  return (
    <div className="sk-box" style={{ transform: `translate3d(${pos[0] * S}px, ${pos[1] * S}px, 0)` }}>
      {faces.map((f) => {
        const [u, v] = uv[f.k];
        return (
          <div key={f.k} className="sk-face" style={{
            width: f.fw * S, height: f.fh * S,
            transform: `translate(-50%, -50%) ${f.t}`,
            backgroundImage: `url("${src}")`,
            backgroundSize: `${64 * S}px ${64 * S}px`,
            backgroundPosition: `-${u * S}px -${v * S}px`,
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
