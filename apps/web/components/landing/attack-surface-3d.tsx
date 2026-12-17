"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

const BLUE = 0x2457ff;
const BLUE_DEEP = 0x1a3fd6;
const VIOLET = 0x7c5cff;
const RED = 0xf43f5e;
const INK = 0x7c5cff;

/** Evenly spaced points on a sphere (Fibonacci lattice). */
function spherePoints(count: number, radius: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const theta = golden * i;
    pts.push(
      new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r).multiplyScalar(
        radius
      )
    );
  }
  return pts;
}

/**
 * A restrained 3D "attack surface" visual: a wireframe globe of mapped hosts,
 * a scan ring sweeping over it, and a few vulnerable nodes that flare as the
 * ring passes. Pauses off-screen and honours prefers-reduced-motion.
 */
export function AttackSurface3D({ className }: { className?: string }) {
  const hostRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const reduceMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)"
    ).matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      return; // WebGL unavailable: the page still works without the visual.
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.setAttribute("aria-hidden", "true");

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 100);
    camera.position.set(0, 0.4, 11.8);
    camera.lookAt(0, 0, 0);

    const world = new THREE.Group();
    scene.add(world);

    const R = 2.5;
    const disposables: Array<{ dispose: () => void }> = [];
    const track = <T extends { dispose: () => void }>(o: T): T => {
      disposables.push(o);
      return o;
    };

    // Soft filled core so the globe has volume against the light page.
    const coreGeo = track(new THREE.IcosahedronGeometry(R * 0.985, 3));
    const coreMat = track(
      new THREE.MeshBasicMaterial({
        color: 0xf3f1ff,
        transparent: true,
        opacity: 0.92,
      })
    );
    world.add(new THREE.Mesh(coreGeo, coreMat));

    // Latitude / longitude wireframe.
    const wireGeo = track(
      new THREE.WireframeGeometry(new THREE.IcosahedronGeometry(R, 2))
    );
    const wireMat = track(
      new THREE.LineBasicMaterial({
        color: BLUE_DEEP,
        transparent: true,
        opacity: 0.16,
      })
    );
    world.add(new THREE.LineSegments(wireGeo, wireMat));

    // Mapped hosts and the links between close neighbours.
    const nodes = spherePoints(84, R * 1.0);
    const linkPositions: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        if (nodes[i].distanceTo(nodes[j]) < 1.05) {
          linkPositions.push(
            nodes[i].x, nodes[i].y, nodes[i].z,
            nodes[j].x, nodes[j].y, nodes[j].z
          );
        }
      }
    }
    const linkGeo = track(new THREE.BufferGeometry());
    linkGeo.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(linkPositions, 3)
    );
    const linkMat = track(
      new THREE.LineBasicMaterial({
        color: VIOLET,
        transparent: true,
        opacity: 0.5,
      })
    );
    world.add(new THREE.LineSegments(linkGeo, linkMat));

    // Host nodes.
    const vulnIdx = new Set([6, 19, 33, 47, 58, 71]);
    const nodeGeo = track(new THREE.SphereGeometry(0.052, 12, 12));
    const hostMat = track(new THREE.MeshBasicMaterial({ color: BLUE_DEEP }));
    const vulnGeo = track(new THREE.SphereGeometry(0.095, 16, 16));
    const vulnMat = track(new THREE.MeshBasicMaterial({ color: RED }));
    const haloGeo = track(new THREE.RingGeometry(0.13, 0.17, 32));

    type Vuln = { mesh: THREE.Mesh; halo: THREE.Mesh; y: number; phase: number };
    const vulns: Vuln[] = [];

    nodes.forEach((p, i) => {
      if (vulnIdx.has(i)) {
        const mesh = new THREE.Mesh(vulnGeo, vulnMat);
        mesh.position.copy(p);
        world.add(mesh);
        const haloMat = track(
          new THREE.MeshBasicMaterial({
            color: RED,
            transparent: true,
            opacity: 0,
            side: THREE.DoubleSide,
          })
        );
        const halo = new THREE.Mesh(haloGeo, haloMat);
        halo.position.copy(p);
        halo.lookAt(p.clone().multiplyScalar(2));
        world.add(halo);
        vulns.push({ mesh, halo, y: p.y, phase: i });
      } else {
        const m = new THREE.Mesh(nodeGeo, hostMat);
        m.position.copy(p);
        world.add(m);
      }
    });

    // Scan ring that sweeps the surface top to bottom.
    const scanGeo = track(new THREE.TorusGeometry(1, 0.012, 8, 160));
    const scanMat = track(
      new THREE.MeshBasicMaterial({
        color: BLUE,
        transparent: true,
        opacity: 0.9,
      })
    );
    const scan = new THREE.Mesh(scanGeo, scanMat);
    scan.rotation.x = Math.PI / 2;
    world.add(scan);

    const trailGeo = track(new THREE.TorusGeometry(1, 0.05, 8, 160));
    const trailMat = track(
      new THREE.MeshBasicMaterial({
        color: BLUE,
        transparent: true,
        opacity: 0.12,
      })
    );
    const trail = new THREE.Mesh(trailGeo, trailMat);
    trail.rotation.x = Math.PI / 2;
    world.add(trail);

    // Orbit rings with a "request" travelling around each.
    const orbitGeo = track(new THREE.TorusGeometry(R * 1.24, 0.006, 6, 220));
    const orbitMat = track(
      new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.35 })
    );
    const packetGeo = track(new THREE.SphereGeometry(0.06, 12, 12));
    const packetMat = track(new THREE.MeshBasicMaterial({ color: INK }));

    const orbits: Array<{ ring: THREE.Group; packet: THREE.Mesh; speed: number; offset: number }> = [];
    const orbitSetups = [
      { rx: 1.15, rz: 0.2, speed: 0.55, offset: 0 },
      { rx: -0.6, rz: 0.9, speed: -0.38, offset: 2.1 },
    ];
    orbitSetups.forEach((o) => {
      const group = new THREE.Group();
      group.rotation.set(o.rx, 0, o.rz);
      group.add(new THREE.Mesh(orbitGeo, orbitMat));
      const packet = new THREE.Mesh(packetGeo, packetMat);
      group.add(packet);
      world.add(group);
      orbits.push({ ring: group, packet, speed: o.speed, offset: o.offset });
    });

    // Size handling.
    const resize = () => {
      const w = host.clientWidth || 1;
      const h = host.clientHeight || 1;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(host);

    // Pointer parallax, eased.
    const target = { x: 0, y: 0 };
    const current = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      target.x = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      target.y = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    };
    if (!reduceMotion) window.addEventListener("pointermove", onMove, { passive: true });

    let visible = true;
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
      },
      { threshold: 0 }
    );
    io.observe(host);

    const SWEEP = 4.6; // seconds per scan pass
    let raf = 0;
    const t0 = performance.now();

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!visible && !reduceMotion) return;

      const t = reduceMotion ? 1.5 : (now - t0) / 1000;

      current.x += (target.x - current.x) * 0.05;
      current.y += (target.y - current.y) * 0.05;

      world.rotation.y = t * 0.16 + current.x * 0.45;
      world.rotation.x = 0.28 + current.y * 0.22;

      // Scan ring position: eased sweep from top to bottom, then rest.
      const phase = (t % SWEEP) / SWEEP;
      const sweep = Math.min(phase / 0.78, 1);
      const eased = sweep < 0.5 ? 2 * sweep * sweep : 1 - Math.pow(-2 * sweep + 2, 2) / 2;
      const scanY = R * (1 - eased * 2);
      const ringR = Math.sqrt(Math.max(R * R - scanY * scanY, 0.0001)) * 1.005;
      scan.position.y = scanY;
      scan.scale.setScalar(ringR);
      trail.position.y = scanY;
      trail.scale.setScalar(ringR);
      const fade = sweep >= 1 ? Math.max(0, 1 - (phase - 0.78) / 0.1) : 1;
      scanMat.opacity = 0.9 * fade;
      trailMat.opacity = 0.14 * fade;

      // Vulnerable nodes flare when the scan ring passes their height
      // (both live in the rotating group, so local y values compare directly).
      vulns.forEach((v) => {
        const d = Math.abs(v.y - scanY);
        const hit = sweep < 1 ? Math.max(0, 1 - d / 0.5) : 0;
        const pulse = 1 + 0.18 * Math.sin(t * 3 + v.phase);
        v.mesh.scale.setScalar(pulse + hit * 0.9);
        const haloMat = v.halo.material as THREE.MeshBasicMaterial;
        haloMat.opacity = Math.max(hit * 0.9, 0.12 + 0.1 * Math.sin(t * 2.4 + v.phase));
        v.halo.scale.setScalar(1 + hit * 1.6 + 0.2 * Math.sin(t * 2.4 + v.phase));
      });

      orbits.forEach((o) => {
        const a = t * o.speed + o.offset;
        o.packet.position.set(
          Math.cos(a) * R * 1.24,
          Math.sin(a) * R * 1.24,
          0
        );
      });

      renderer.render(scene, camera);
      if (reduceMotion) {
        cancelAnimationFrame(raf);
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      disposables.forEach((d) => d.dispose());
      vulns.forEach((v) => (v.halo.material as THREE.Material).dispose());
      renderer.dispose();
      if (renderer.domElement.parentNode === host) {
        host.removeChild(renderer.domElement);
      }
    };
  }, []);

  return <div ref={hostRef} className={className} />;
}
