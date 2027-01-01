// O3, phase 3: the place for a shadow model (logistic regression on correction patterns). No model yet.
// It may only watch: nothing it returns reaches a decision. Off unless SHADOW_MODEL=on.

/** @returns {null | {wrong: number}} how likely an officer would call this decision wrong. */
export function predict(pattern) {
  return null;
}

/** Called after each decision, not awaited. A model would log predict(pattern) next to the decision here. */
export async function observe(pattern, decision) {
  predict(pattern);
}
