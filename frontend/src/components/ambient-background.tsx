import { motion, useReducedMotion } from 'motion/react';

export function AmbientBackground() {
  const prefersReducedMotion = useReducedMotion();

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden select-none"
    >
      {/* Subtle radial-masked dot grid for tactile depth */}
      <div className="ambient-dot-grid absolute inset-0" />

      {/* Primary teal acoustic aurora orb */}
      <motion.div
        animate={
          prefersReducedMotion
            ? undefined
            : {
                x: ['-12%', '14%', '-6%', '-12%'],
                y: ['-10%', '8%', '-4%', '-10%'],
                scale: [1, 1.14, 0.96, 1],
              }
        }
        transition={{
          duration: 18,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className="absolute -top-36 left-[12%] h-[420px] w-[520px] rounded-full bg-[radial-gradient(circle,var(--aurora-1)_0%,transparent_70%)] blur-3xl will-change-transform sm:h-[520px] sm:w-[680px]"
      />

      {/* Secondary sapphire / ocean aurora orb */}
      <motion.div
        animate={
          prefersReducedMotion
            ? undefined
            : {
                x: ['10%', '-14%', '6%', '10%'],
                y: ['6%', '-12%', '10%', '6%'],
                scale: [1.06, 0.94, 1.12, 1.06],
              }
        }
        transition={{
          duration: 22,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className="absolute top-[18%] -right-28 h-[400px] w-[500px] rounded-full bg-[radial-gradient(circle,var(--aurora-2)_0%,transparent_70%)] blur-3xl will-change-transform sm:h-[500px] sm:w-[640px]"
      />

      {/* Lower horizon soft glow behind composer dock */}
      <motion.div
        animate={
          prefersReducedMotion
            ? undefined
            : {
                x: ['-8%', '10%', '-4%', '-8%'],
                y: ['8%', '-6%', '4%', '8%'],
                scale: [0.96, 1.1, 1, 0.96],
              }
        }
        transition={{
          duration: 25,
          repeat: Infinity,
          ease: 'easeInOut',
        }}
        className="absolute -bottom-44 left-1/2 h-[380px] w-[640px] -translate-x-1/2 rounded-full bg-[radial-gradient(circle,var(--aurora-3)_0%,transparent_72%)] blur-3xl will-change-transform sm:h-[460px] sm:w-[820px]"
      />
    </div>
  );
}
