import React from 'react';

type MobileOrbProps = {
  state?: 'idle' | 'thinking' | 'speaking';
};

/** Animated IsaiahAI core for the mobile chat landing screen. */
export function MobileOrb({ state = 'idle' }: MobileOrbProps) {
  return (
    <div className={`isaiah-orb-wrap isaiah-orb-${state}`} role="img" aria-label="Animated IsaiahAI blue energy orb">
      <div className="isaiah-orb-aura" />
      <div className="isaiah-orb-orbit isaiah-orbit-one" />
      <div className="isaiah-orb-orbit isaiah-orbit-two" />
      <div className="isaiah-orb-core">
        <div className="isaiah-orb-shine" />
        <div className="isaiah-orb-wave isaiah-wave-one" />
        <div className="isaiah-orb-wave isaiah-wave-two" />
        <div className="isaiah-orb-center" />
      </div>
      <div className="isaiah-orb-spark isaiah-spark-one" />
      <div className="isaiah-orb-spark isaiah-spark-two" />
      <div className="isaiah-orb-spark isaiah-spark-three" />
    </div>
  );
}
