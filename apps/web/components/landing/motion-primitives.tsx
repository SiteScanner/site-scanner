"use client";

import { useEffect, useRef, useState } from "react";
import {
  animate,
  motion,
  useInView,
  useMotionTemplate,
  useMotionValue,
  useScroll,
  useSpring,
  useTransform,
} from "framer-motion";

export const SPRING_SNAPPY = {
  type: "spring" as const,
  stiffness: 320,
  damping: 30,
  mass: 0.8,
};

export const EASE_PREMIUM = [0.22, 1, 0.36, 1] as const;

/** Razor-thin spring-smoothed reading progress bar under the sticky header */
export function ScrollProgressBar() {
  const { scrollYProgress } = useScroll();
  const scaleX = useSpring(scrollYProgress, {
    stiffness: 220,
    damping: 32,
    restDelta: 0.001,
  });

  return (
    <motion.div
      style={{ scaleX, transformOrigin: "0% 50%" }}
      className="pointer-events-none absolute inset-x-0 bottom-0 h-[2.5px] bg-gradient-to-r from-[#1d4ed8] via-[#2563eb] to-[#60a5fa]"
    />
  );
}

/** 3D perspective mouse-tracking tilt container with specular glass sheen */
export function TiltCard3D({
  children,
  className = "",
  maxTilt = 7,
}: {
  children: React.ReactNode;
  className?: string;
  maxTilt?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mx = useMotionValue(0.5);
  const my = useMotionValue(0.5);

  const rotateX = useSpring(useTransform(my, [0, 1], [maxTilt, -maxTilt]), {
    stiffness: 220,
    damping: 24,
  });
  const rotateY = useSpring(useTransform(mx, [0, 1], [-maxTilt, maxTilt]), {
    stiffness: 220,
    damping: 24,
  });

  const glareX = useSpring(useTransform(mx, [0, 1], [0, 100]), {
    stiffness: 180,
    damping: 28,
  });
  const glareY = useSpring(useTransform(my, [0, 1], [0, 100]), {
    stiffness: 180,
    damping: 28,
  });

  const glareBg = useMotionTemplate`radial-gradient(420px circle at ${glareX}% ${glareY}%, rgba(255,255,255,0.28), transparent 65%)`;

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    mx.set((e.clientX - rect.left) / rect.width);
    my.set((e.clientY - rect.top) / rect.height);
  }

  function handleMouseLeave() {
    mx.set(0.5);
    my.set(0.5);
  }

  return (
    <div style={{ perspective: 1200 }} className={className}>
      <motion.div
        ref={ref}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        style={{
          rotateX,
          rotateY,
          transformStyle: "preserve-3d",
        }}
        className="relative will-change-transform"
      >
        {children}
        <motion.div
          style={{ background: glareBg }}
          className="pointer-events-none absolute inset-0 rounded-[22px] opacity-0 transition-opacity duration-300 hover:opacity-100"
        />
      </motion.div>
    </div>
  );
}

/** Smooth Apple-style 3D perspective unfold driven by scroll position */
export function ScrollUnfoldFrame({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ["start 0.92", "start 0.35"],
  });

  const smooth = useSpring(scrollYProgress, {
    stiffness: 160,
    damping: 26,
    mass: 0.5,
  });

  const rotateX = useTransform(smooth, [0, 1], [11, 0]);
  const scale = useTransform(smooth, [0, 1], [0.94, 1]);
  const y = useTransform(smooth, [0, 1], [36, 0]);
  const opacity = useTransform(smooth, [0, 0.45, 1], [0.55, 0.92, 1]);

  return (
    <div ref={ref} style={{ perspective: 1400 }} className={className}>
      <motion.div
        style={{
          rotateX,
          scale,
          y,
          opacity,
          transformOrigin: "50% 0%",
        }}
        className="will-change-transform"
      >
        {children}
      </motion.div>
    </div>
  );
}

/** Animated count-up number triggered once when scrolled into view */
export function CountUpMetric({
  to,
  prefix = "",
  suffix = "",
  duration = 1.4,
}: {
  to: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const [val, setVal] = useState(0);

  useEffect(() => {
    if (!inView) return;
    const controls = animate(0, to, {
      duration,
      ease: EASE_PREMIUM,
      onUpdate: (latest) => setVal(Math.round(latest)),
    });
    return () => controls.stop();
  }, [inView, to, duration]);

  return (
    <span ref={ref}>
      {prefix}
      {val}
      {suffix}
    </span>
  );
}

/** Interactive cursor-tracking spotlight card for dark Royal Navy band */
export function SpotlightCard({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const [hovered, setHovered] = useState(false);

  const spotlight = useMotionTemplate`radial-gradient(280px circle at ${x}px ${y}px, rgba(96, 165, 250, 0.22), transparent 72%)`;

  function handleMove(e: React.MouseEvent<HTMLDivElement>) {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    x.set(e.clientX - rect.left);
    y.set(e.clientY - rect.top);
  }

  return (
    <motion.div
      ref={ref}
      onMouseMove={handleMove}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      whileHover={{ y: -4 }}
      transition={SPRING_SNAPPY}
      className={`relative overflow-hidden rounded-2xl border border-white/10 bg-white/[0.04] p-6 transition-colors hover:border-[#60a5fa]/35 ${className}`}
    >
      <motion.div
        style={{ background: spotlight }}
        animate={{ opacity: hovered ? 1 : 0 }}
        transition={{ duration: 0.25 }}
        className="pointer-events-none absolute inset-0"
      />
      <div className="relative z-10">{children}</div>
    </motion.div>
  );
}

/** Crisp optical blue scan-line sweep over studio 3D visuals */
export function OpticalScanSweep({ delay = 0 }: { delay?: number }) {
  return (
    <motion.div
      initial={{ y: "-120%", opacity: 0 }}
      animate={{
        y: ["-120%", "220%"],
        opacity: [0, 0.85, 0.85, 0],
      }}
      transition={{
        duration: 3.4,
        delay,
        repeat: Infinity,
        repeatDelay: 2.8,
        ease: [0.45, 0, 0.55, 1],
      }}
      className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-transparent via-[#3b82f6]/20 to-transparent"
    >
      <div className="absolute inset-x-0 top-1/2 h-[1.5px] bg-gradient-to-r from-transparent via-[#60a5fa]/80 to-transparent shadow-[0_0_16px_rgba(59,130,246,0.65)]" />
    </motion.div>
  );
}
