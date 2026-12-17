"use client";

// Magic UI "Smooth Cursor" (https://magicui.design/docs/components/smooth-cursor), adapted:
// - arrow colours follow the light/dark theme
// - grows slightly over links and buttons (there's no hand cursor any more)
// - steps aside over text fields so the normal I-beam shows
// - off for touch devices and for people who prefer reduced motion
// - native cursor is hidden via the `custom-cursor` class (see globals.css)
// - stays on top of modal dialogs (components/ui/dialog.tsx) and fullscreen videos: those are drawn in the
//   browser's top layer, above everything else whatever its z-index, so the cursor goes there too (as a
//   popover) and is brought back to the front whenever one opens

import { useEffect, useRef, useState, type FC } from "react";
import { motion, useSpring } from "motion/react";

interface Position {
  x: number;
  y: number;
}

export interface SmoothCursorProps {
  cursor?: React.ReactNode;
  springConfig?: {
    damping: number;
    stiffness: number;
    mass: number;
    restDelta: number;
  };
}

const ENABLE_QUERY = "(any-hover: hover) and (any-pointer: fine) and (prefers-reduced-motion: no-preference)";
const TEXT_TARGETS = 'input, textarea, select, [contenteditable="true"]';
const CLICK_TARGETS = 'a, button:not(:disabled), [role="button"], [role="tab"], [role="radio"], label, summary';

function isTrackablePointer(pointerType: string) {
  return pointerType !== "touch";
}

const DefaultCursorSVG: FC = () => {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={50}
      height={54}
      viewBox="0 0 50 54"
      fill="none"
      style={{ scale: 0.5 }}
    >
      <g filter="url(#smooth-cursor-shadow)">
        <path
          className="fill-foreground"
          d="M42.6817 41.1495L27.5103 6.79925C26.7269 5.02557 24.2082 5.02558 23.3927 6.79925L7.59814 41.1495C6.75833 42.9759 8.52712 44.8902 10.4125 44.1954L24.3757 39.0496C24.8829 38.8627 25.4385 38.8627 25.9422 39.0496L39.8121 44.1954C41.6849 44.8902 43.4884 42.9759 42.6817 41.1495Z"
        />
        <path
          className="stroke-background"
          d="M43.7146 40.6933L28.5431 6.34306C27.3556 3.65428 23.5772 3.69516 22.3668 6.32755L6.57226 40.6778C5.3134 43.4156 7.97238 46.298 10.803 45.2549L24.7662 40.109C25.0221 40.0147 25.2999 40.0156 25.5494 40.1082L39.4193 45.254C42.2261 46.2953 44.9254 43.4347 43.7146 40.6933Z"
          strokeWidth={2.25825}
        />
      </g>
      <defs>
        <filter
          id="smooth-cursor-shadow"
          x={0.602397}
          y={0.952444}
          width={49.0584}
          height={52.428}
          filterUnits="userSpaceOnUse"
          colorInterpolationFilters="sRGB"
        >
          <feFlood floodOpacity={0} result="BackgroundImageFix" />
          <feColorMatrix
            in="SourceAlpha"
            type="matrix"
            values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"
            result="hardAlpha"
          />
          <feOffset dy={2.25825} />
          <feGaussianBlur stdDeviation={2.25825} />
          <feComposite in2="hardAlpha" operator="out" />
          <feColorMatrix type="matrix" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.08 0" />
          <feBlend mode="normal" in2="BackgroundImageFix" result="effect1_dropShadow" />
          <feBlend mode="normal" in="SourceGraphic" in2="effect1_dropShadow" result="shape" />
        </filter>
      </defs>
    </svg>
  );
};

export function SmoothCursor({
  cursor = <DefaultCursorSVG />,
  springConfig = {
    damping: 45,
    stiffness: 400,
    mass: 1,
    restDelta: 0.001,
  },
}: SmoothCursorProps) {
  const lastMousePos = useRef<Position>({ x: 0, y: 0 });
  const velocity = useRef<Position>({ x: 0, y: 0 });
  const lastUpdateTime = useRef(0);
  const previousAngle = useRef(0);
  const accumulatedRotation = useRef(0);
  const baseScale = useRef(1);
  const [isEnabled, setIsEnabled] = useState(false);
  const [isVisible, setIsVisible] = useState(false);
  const [overText, setOverText] = useState(false);
  const el = useRef<HTMLDivElement>(null);

  const cursorX = useSpring(0, springConfig);
  const cursorY = useSpring(0, springConfig);
  const rotation = useSpring(0, {
    ...springConfig,
    damping: 60,
    stiffness: 300,
  });
  const scale = useSpring(1, {
    ...springConfig,
    stiffness: 500,
    damping: 35,
  });

  useEffect(() => {
    lastUpdateTime.current = Date.now();
  }, []);

  useEffect(() => {
    const mediaQuery = window.matchMedia(ENABLE_QUERY);

    const updateEnabled = () => {
      const nextIsEnabled = mediaQuery.matches;
      setIsEnabled(nextIsEnabled);

      if (!nextIsEnabled) {
        setIsVisible(false);
      }
    };

    updateEnabled();
    mediaQuery.addEventListener("change", updateEnabled);

    return () => {
      mediaQuery.removeEventListener("change", updateEnabled);
    };
  }, []);

  // in the top layer, and newest there, so nothing that opens in it covers the cursor
  useEffect(() => {
    const cursor = el.current;
    if (!isEnabled || !cursor || typeof cursor.showPopover !== "function") return;
    const toFront = () => {
      try {
        if (cursor.matches(":popover-open")) cursor.hidePopover();
        cursor.showPopover();
      } catch {}
    };
    toFront();
    const opened = new MutationObserver((changes) => {
      if (changes.some((c) => c.target instanceof HTMLDialogElement && c.target.open)) toFront();
    });
    opened.observe(document.body, { subtree: true, attributes: true, attributeFilter: ["open"] });
    // going fullscreen hides popovers
    document.addEventListener("fullscreenchange", toFront);
    return () => {
      opened.disconnect();
      document.removeEventListener("fullscreenchange", toFront);
      try {
        cursor.hidePopover();
      } catch {}
    };
  }, [isEnabled]);

  useEffect(() => {
    if (!isEnabled) {
      return;
    }

    let timeout: ReturnType<typeof setTimeout> | null = null;

    const updateVelocity = (currentPos: Position) => {
      const currentTime = Date.now();
      const deltaTime = currentTime - lastUpdateTime.current;

      if (deltaTime > 0) {
        velocity.current = {
          x: (currentPos.x - lastMousePos.current.x) / deltaTime,
          y: (currentPos.y - lastMousePos.current.y) / deltaTime,
        };
      }

      lastUpdateTime.current = currentTime;
      lastMousePos.current = currentPos;
    };

    const smoothPointerMove = (e: PointerEvent) => {
      if (!isTrackablePointer(e.pointerType)) {
        return;
      }

      setIsVisible(true);

      const target = e.target instanceof Element ? e.target : null;
      setOverText(!!target?.closest(TEXT_TARGETS));
      const nextBase = target?.closest(CLICK_TARGETS) ? 1.25 : 1;
      if (nextBase !== baseScale.current) {
        baseScale.current = nextBase;
        scale.set(nextBase);
      }

      const currentPos = { x: e.clientX, y: e.clientY };
      updateVelocity(currentPos);

      const speed = Math.sqrt(Math.pow(velocity.current.x, 2) + Math.pow(velocity.current.y, 2));

      cursorX.set(currentPos.x);
      cursorY.set(currentPos.y);

      if (speed > 0.1) {
        const currentAngle = Math.atan2(velocity.current.y, velocity.current.x) * (180 / Math.PI) + 90;

        let angleDiff = currentAngle - previousAngle.current;
        if (angleDiff > 180) angleDiff -= 360;
        if (angleDiff < -180) angleDiff += 360;
        accumulatedRotation.current += angleDiff;
        rotation.set(accumulatedRotation.current);
        previousAngle.current = currentAngle;

        scale.set(baseScale.current * 0.95);

        if (timeout !== null) {
          clearTimeout(timeout);
        }

        timeout = setTimeout(() => {
          scale.set(baseScale.current);
        }, 150);
      }
    };

    let rafId = 0;
    const throttledPointerMove = (e: PointerEvent) => {
      if (!isTrackablePointer(e.pointerType)) {
        return;
      }

      if (rafId) return;

      rafId = requestAnimationFrame(() => {
        smoothPointerMove(e);
        rafId = 0;
      });
    };

    // hide when the pointer leaves the window
    const onMouseOut = (e: MouseEvent) => {
      if (!e.relatedTarget) setIsVisible(false);
    };

    const root = document.documentElement;
    root.classList.add("custom-cursor");
    window.addEventListener("pointermove", throttledPointerMove, { passive: true });
    window.addEventListener("mouseout", onMouseOut);

    return () => {
      window.removeEventListener("pointermove", throttledPointerMove);
      window.removeEventListener("mouseout", onMouseOut);
      root.classList.remove("custom-cursor");
      if (rafId) cancelAnimationFrame(rafId);
      if (timeout !== null) {
        clearTimeout(timeout);
      }
    };
  }, [cursorX, cursorY, rotation, scale, isEnabled]);

  if (!isEnabled) {
    return null;
  }

  const shown = isVisible && !overText;

  return (
    <motion.div
      ref={el}
      aria-hidden
      popover="manual"
      style={{
        position: "fixed",
        // a popover is centred in a box of its own by default: none of that here
        right: "auto",
        bottom: "auto",
        margin: 0,
        padding: 0,
        border: 0,
        background: "transparent",
        overflow: "visible",
        left: cursorX,
        top: cursorY,
        translateX: "-50%",
        translateY: "-50%",
        rotate: rotation,
        scale: scale,
        zIndex: 9999,
        pointerEvents: "none",
        willChange: "transform",
        opacity: shown ? 1 : 0,
      }}
      initial={false}
      animate={{ opacity: shown ? 1 : 0 }}
      transition={{
        duration: 0.15,
      }}
    >
      {cursor}
    </motion.div>
  );
}
