import type { MotiTransitionProp } from 'moti';

/** Moti transition settings this app uses (timing or spring, optional delay / looping). */
export interface Transition {
  type: 'timing' | 'spring';
  duration?: number;
  delay?: number;
  damping?: number;
  stiffness?: number;
  mass?: number;
  loop?: boolean;
  repeat?: number;
  repeatReverse?: boolean;
}

/**
 * Typed Moti `transition` prop. Since SDK 58 (Reanimated 4.7), Moti 0.30's `MotiTransitionProp` type no
 * longer accepts a plain `{ type: 'timing', ... }` object, although it still works at runtime.
 * Wrap transitions with this so the shape is checked here and the cast lives in one place:
 * `transition={mt({ type: 'timing', duration: 160 })}`.
 */
export const mt = (t: Transition): MotiTransitionProp => t as unknown as MotiTransitionProp;
