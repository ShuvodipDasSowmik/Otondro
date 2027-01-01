/** The seven stages of the proposed loop. `steps` are the walkthrough tabs where each one appears on screen. */
export const STAGES = [
  { n: 1, title: 'Decision made', short: 'The AI judge proposes, code checks it, the action is sent.', state: 'today',
    detail: 'Nobody waits for anything below this stage. The model is a side branch that reads afterwards.', steps: ['case', 'plug'], concepts: [] },
  { n: 2, title: 'Officer reviews', short: 'Correct or wrong, with a reason.', state: 'today',
    detail: 'The only source of labels. A decision nobody reviewed is left out: silence is not agreement.', steps: ['data', 'plug'], concepts: [] },
  { n: 3, title: 'Pattern features extracted', short: 'Bank, scam type, amount band, evidence, sign flags.', state: 'today',
    detail: 'The correction records already keep this pattern. The model code turns it into 0/1 columns plus the size of the amount. No names, numbers or the caller’s words.', steps: ['data'], concepts: ['onehot'] },
  { n: 4, title: 'Training', short: 'L2-regularised logistic regression, run on request.', state: 'today',
    detail: 'One model, with the kind of decision as a feature. Run with npm run train-shadow. It needs at least 20 reviews with 5 marked wrong, and its database migration.', steps: ['model', 'plug'], concepts: ['logistic', 'loss', 'descent', 'weighting', 'why'] },
  { n: 5, title: 'Shadow prediction logged', short: 'Written beside the judge’s decision. It changes nothing.', state: 'off',
    detail: 'The code logs a prediction only when SHADOW_MODEL is on and a trained model exists. It is off by default.', steps: ['case', 'plug'], concepts: ['logistic'] },
  { n: 6, title: 'Monitoring', short: 'Compare the guess with the officer’s verdict over time.', state: 'none',
    detail: 'Accuracy is always read against the “always correct” baseline, and probabilities are checked bin by bin.', steps: ['model', 'readiness'], concepts: ['accuracy', 'calibration'] },
  { n: 7, title: 'Go-live gate', short: 'Every criterion met and signed off. Never bypasses the safety check or bank rules.', state: 'none',
    detail: 'Even past the gate, every action still passes the code safety check, and a freeze still needs a rule document in force with its exact proof.', steps: ['readiness', 'plug'], concepts: ['interval'] },
]

export const STATES = {
  today: ['In the code today', 'check', 'bg-success-tint text-success'],
  off: ['Built, off by default', 'pause', 'bg-warning-tint text-warning'],
  none: ['Not built', 'x', 'border border-dashed border-rule-strong text-ink-muted'],
}
