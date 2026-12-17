"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";

const BUG_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const BUG_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uTexture;
  uniform vec2 uMouse;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uTexture, vUv);
    vec3 color = tex.rgb;

    // Identify the bug silhouette vs the #F7F9FC porcelain studio backdrop (no vertex tearing!)
    float luma = dot(color, vec3(0.299, 0.587, 0.114));
    float sat = max(color.r, max(color.g, color.b)) - min(color.r, min(color.g, color.b));
    float bugMask = clamp(
      max(smoothstep(0.95, 0.72, luma), smoothstep(0.035, 0.18, sat)),
      0.0,
      1.0
    );

    // 1. Live pulsing electric-cobalt glow strictly inside the bug's translucent wing circuits
    float blueDominance = clamp((color.b - max(color.r, color.g)) * 2.6, 0.0, 1.0);
    float circuitPulse = 0.5 + 0.5 * sin(uTime * 2.1);
    color += vec3(0.06, 0.28, 0.72) * blueDominance * circuitPulse * 0.24;

    // 2. Smooth cursor-tracked studio metallic reflection sheen across the titanium carapace
    vec2 lightPos = vec2(0.5 + uMouse.x * 0.32, 0.5 + uMouse.y * 0.28);
    float lightDist = length(vUv - lightPos);
    float sheen = smoothstep(0.42, 0.04, lightDist) * bugMask;
    color += vec3(0.75, 0.88, 1.0) * sheen * 0.14;

    // 3. Diagonal optical inspection scan sweep across the cyber-bug every ~5.5s
    float diag = vUv.x * 0.75 + vUv.y * 0.65;
    float scanPos = mod(uTime * 0.24, 1.7) - 0.25;
    float scanLine = smoothstep(0.09, 0.0, abs(diag - scanPos)) * bugMask;
    color += vec3(0.22, 0.52, 1.0) * scanLine * 0.20;

    // Seamless edge feathering so the canvas dissolves invisibly into #F7F9FC
    float edgeX = smoothstep(0.0, 0.06, vUv.x) * smoothstep(1.0, 0.94, vUv.x);
    float edgeY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
    float alpha = edgeX * edgeY;

    gl_FragColor = vec4(color, alpha);
  }
`;

const BOKEH_VERTEX_SHADER = /* glsl */ `
  attribute float aSize;
  attribute float aPhase;
  uniform float uTime;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.y += sin(uTime * 0.55 + aPhase) * 0.14;
    p.x += cos(uTime * 0.36 + aPhase * 1.2) * 0.10;
    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    gl_PointSize = aSize * (210.0 / -mvPos.z);
    vAlpha = 0.22 + 0.18 * sin(uTime * 0.9 + aPhase);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const BOKEH_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.1, d);
    gl_FragColor = vec4(0.145, 0.388, 0.922, soft * vAlpha);
  }
`;

export function HeroCyberEngine3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: true,
        powerPreference: "high-performance",
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    const width = container.clientWidth || 640;
    const height = container.clientHeight || 500;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 100);
    camera.position.set(0, 0, 6.2);

    const loader = new THREE.TextureLoader();
    const bugTexture = loader.load("/images/hero-cyber-bug.jpg");
    bugTexture.colorSpace = THREE.SRGBColorSpace;
    bugTexture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());

    // Flat 1x1 plane guarantees 100% razor-sharp silhouette with zero vertex distortion
    const planeGeo = new THREE.PlaneGeometry(5.5, 4.125, 1, 1);
    const shaderUniforms = {
      uTexture: { value: bugTexture },
      uMouse: { value: new THREE.Vector2(0, 0) },
      uTime: { value: 0 },
    };
    const planeMat = new THREE.ShaderMaterial({
      vertexShader: BUG_VERTEX_SHADER,
      fragmentShader: BUG_FRAGMENT_SHADER,
      uniforms: shaderUniforms,
      transparent: true,
    });
    const bugMesh = new THREE.Mesh(planeGeo, planeMat);
    scene.add(bugMesh);

    // 3D Depth-of-Field Bokeh Optical Motes floating around the hovering Cyber-Bug
    const moteCount = 46;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSizes = new Float32Array(moteCount);
    const motePhases = new Float32Array(moteCount);

    for (let i = 0; i < moteCount; i++) {
      const angle = (i / moteCount) * Math.PI * 2 + Math.random() * 0.4;
      const radius = 1.7 + Math.random() * 1.4;
      motePositions[i * 3] = Math.cos(angle) * radius * 1.2;
      motePositions[i * 3 + 1] = Math.sin(angle) * radius * 0.82;
      motePositions[i * 3 + 2] = (Math.random() - 0.35) * 1.6;
      moteSizes[i] = 0.08 + Math.random() * 0.13;
      motePhases[i] = Math.random() * Math.PI * 2;
    }

    const bokehGeo = new THREE.BufferGeometry();
    bokehGeo.setAttribute(
      "position",
      new THREE.BufferAttribute(motePositions, 3)
    );
    bokehGeo.setAttribute("aSize", new THREE.BufferAttribute(moteSizes, 1));
    bokehGeo.setAttribute("aPhase", new THREE.BufferAttribute(motePhases, 1));

    const bokehUniforms = { uTime: { value: 0 } };
    const bokehMat = new THREE.ShaderMaterial({
      vertexShader: BOKEH_VERTEX_SHADER,
      fragmentShader: BOKEH_FRAGMENT_SHADER,
      uniforms: bokehUniforms,
      transparent: true,
      depthWrite: false,
    });
    const bokehPoints = new THREE.Points(bokehGeo, bokehMat);
    scene.add(bokehPoints);

    let targetX = 0;
    let targetY = 0;
    let currX = 0;
    let currY = 0;

    const onPointerMove = (e: PointerEvent) => {
      const rect = container.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = -(((e.clientY - rect.top) / rect.height) * 2 - 1);
      targetX = Math.max(-1, Math.min(1, nx));
      targetY = Math.max(-1, Math.min(1, ny));
    };

    const onPointerLeave = () => {
      targetX = 0;
      targetY = 0;
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    container.addEventListener("pointerleave", onPointerLeave);

    const resizeObserver = new ResizeObserver(() => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(container);

    let inViewport = true;
    const io = new IntersectionObserver(
      (entries) => {
        inViewport = entries[0]?.isIntersecting ?? true;
      },
      { threshold: 0.05 }
    );
    io.observe(container);

    const clock = new THREE.Clock();
    let rafId = 0;

    const renderFrame = () => {
      rafId = window.requestAnimationFrame(renderFrame);
      if (!inViewport) return;

      const t = clock.getElapsedTime();
      currX += (targetX - currX) * 0.055;
      currY += (targetY - currY) * 0.055;

      shaderUniforms.uMouse.value.set(currX, currY);
      if (!prefersReducedMotion) {
        shaderUniforms.uTime.value = t;
        bokehUniforms.uTime.value = t;

        // Smooth hovering levitation + responsive 3D perspective pitch & yaw
        bugMesh.position.y = Math.sin(t * 1.05) * 0.085;
        bugMesh.rotation.y = currX * 0.16 + Math.sin(t * 0.55) * 0.03;
        bugMesh.rotation.x = -currY * 0.11 + Math.cos(t * 0.5) * 0.02;
        bugMesh.rotation.z = -currX * 0.025;

        bokehPoints.rotation.y = currX * 0.2 + t * 0.025;
        bokehPoints.rotation.x = -currY * 0.12;
      }

      // Subtle scroll-linked camera dolly
      const scrollRatio = Math.min(1, (window.scrollY || 0) / 700);
      camera.position.z = 6.2 - scrollRatio * 0.5;
      camera.position.y = -scrollRatio * 0.2;
      camera.lookAt(0, 0, 0);

      renderer.render(scene, camera);
    };

    renderFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      io.disconnect();
      resizeObserver.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerleave", onPointerLeave);

      planeGeo.dispose();
      planeMat.dispose();
      bokehGeo.dispose();
      bokehMat.dispose();
      bugTexture.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  if (webglFailed) {
    return (
      <div className="relative flex h-[430px] w-full items-center justify-center sm:h-[510px]">
        <img
          src="/images/hero-cyber-bug.jpg"
          alt="SentinelScan precision 3D mechanical cyber-bug"
          className="h-full w-full object-contain"
        />
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      aria-label="Interactive 3D SentinelScan mechanical cyber-bug"
      className="relative h-[430px] w-full select-none sm:h-[520px]"
    />
  );
}
