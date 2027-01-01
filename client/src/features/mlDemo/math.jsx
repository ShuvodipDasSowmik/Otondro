import { DECISIONS, MODELS, predictSample } from './sampleData.js'
import { percent } from './parts.jsx'

// Native MathML. Long formulas are split into rows because MathML does not wrap.
const M = ({ children }) => <math display="block" className="my-2 text-base">{children}</math>
const R = ({ children }) => <mrow>{children}</mrow>
const i = (t) => <mi>{t}</mi>
const o = (t) => <mo>{t}</mo>
const num = (t) => <mn>{t}</mn>
const sub = (a, b) => <msub><mi>{a}</mi><mi>{b}</mi></msub>
const hat = <mover><mi>p</mi><mo>^</mo></mover>
const phat = <msub><mover><mi>p</mi><mo>^</mo></mover><mi>i</mi></msub>
const frac = (a, b) => <mfrac><mrow>{a}</mrow><mrow>{b}</mrow></mfrac>
const sum = <munderover><mo>∑</mo><mrow><mi>i</mi><mo>=</mo><mn>1</mn></mrow><mi>n</mi></munderover>
const bold = (t) => <mi mathvariant="normal" style={{ fontWeight: 700 }}>{t}</mi>
const ell = <msub><mi>ℓ</mi><mi>i</mi></msub>
const norm2 = <R><msup><R>{o('‖')}{bold('w')}{o('‖')}</R><mn>2</mn></msup></R>

function Logistic() {
  const s = DECISIONS[0]
  const { wrong, parts } = predictSample('freeze', s.pattern)
  const z = Math.log(wrong / (1 - wrong))
  return (
    <>
      <M>{i('z')}{o('=')}{bold('w')}{o('·')}{bold('x')}{o('+')}{i('b')}</M>
      <M>{i('σ')}{o('(')}{i('z')}{o(')')}{o('=')}{frac(num(1), <R>{num(1)}{o('+')}<msup><mi>e</mi><R>{o('−')}{i('z')}</R></msup></R>)}</M>
      <p>The score <i>z</i> adds the weights of the facts that are present to the intercept <i>b</i>. The sigmoid σ turns any score into a probability between 0 and 1.</p>
      <p>Sample {s.id}: {parts.length} facts carry a weight, <i>z</i> = {z.toFixed(2)}, so σ(<i>z</i>) = {percent(wrong)} chance of “wrong”.</p>
    </>
  )
}

function Loss() {
  return (
    <>
      <M><R>{i('J')}<R>{o('(')}{bold('w')}{o(',')}{i('b')}{o(')')}</R></R>{o('=')}{o('−')}{frac(num(1), i('n'))}{sum}{ell}{o('+')}{frac(i('λ'), <R>{num(2)}{i('n')}</R>)}{norm2}</M>
      <p>where <i>ℓ</i><sub><i>i</i></sub>, the log-likelihood of row <i>i</i>, is</p>
      <M>{ell}{o('=')}{sub('y', 'i')}{o('log')}{phat}</M>
      <M>{o('+')}{o('(')}{num(1)}{o('−')}{sub('y', 'i')}{o(')')}{o('log')}{o('(')}{num(1)}{o('−')}{phat}{o(')')}</M>
      <p>Log-loss punishes confident wrong answers hardest. The L2 term pulls weights towards zero, so a fact seen only a few times cannot dominate. λ sets how hard it pulls (our code uses λ = 1); the intercept is not penalised.</p>
    </>
  )
}

function Descent() {
  return (
    <>
      <M>{bold('w')}{o('←')}{bold('w')}{o('−')}{i('η')}{o('∇')}{i('J')}</M>
      <M>{o('∇')}<msub><mi /><mi mathvariant="normal">w</mi></msub>{i('J')}{o('=')}{frac(num(1), i('n'))}{sum}{o('(')}{phat}{o('−')}{sub('y', 'i')}{o(')')}{sub('x', 'i')}{o('+')}{frac(i('λ'), i('n'))}{bold('w')}</M>
      <p>Start with all weights at zero. Each round moves them a small step (η, the learning rate) downhill. The loss is convex, so there is one best answer to walk towards.</p>
    </>
  )
}

function OneHot() {
  return (
    <>
      <M>{sub('x', 'j')}{o('=')}<mrow><mo>{'{'}</mo><mtable><mtr><mtd><mn>1</mn></mtd><mtd><mtext>fact j is present</mtext></mtd></mtr><mtr><mtd><mn>0</mn></mtd><mtd><mtext>otherwise</mtext></mtd></mtr></mtable></mrow></M>
      <p>A category such as “bank” becomes one column per value: <span className="font-mono">bank:NEON = 1</span>, the other banks 0. No false ordering between banks or scam types is invented, and each weight belongs to one readable fact.</p>
    </>
  )
}

function Weighting() {
  const { reviewed, wrong } = MODELS.freeze
  return (
    <>
      <M>{sub('α', 'c')}{o('=')}{frac(i('n'), <R>{num(2)}{sub('n', 'c')}</R>)}</M>
      <M>{i('J')}{o('=')}{o('−')}{frac(num(1), i('n'))}{sum}<msub><mi>α</mi><msub><mi>y</mi><mi>i</mi></msub></msub>{ell}{o('+')}{frac(i('λ'), <R>{num(2)}{i('n')}</R>)}{norm2}</M>
      <p>“Wrong” verdicts are rare, so each counts for more. Sample reviews: {wrong} of {reviewed} are wrong, giving α = {(reviewed / (2 * wrong)).toFixed(2)} for wrong and {(reviewed / (2 * (reviewed - wrong))).toFixed(2)} for correct.</p>
      <p>Weighting makes the model behave as if half were wrong, so our code then shifts the intercept back by log({wrong}/{reviewed - wrong}). Calibration still has to be checked.</p>
    </>
  )
}

function Calibration() {
  const y = 1
  const { wrong } = predictSample('freeze', DECISIONS[0].pattern)
  return (
    <>
      <M>{sub('o', 'k')}{o('=')}{frac(<mtext>marked wrong in bin k</mtext>, <mtext>decisions in bin k</mtext>)}</M>
      <p>Reliability: group held-out predictions into bins. In a calibrated model, about 30 in 100 decisions given “30%” are marked wrong.</p>
      <M><mtext>Brier</mtext>{o('=')}{frac(num(1), i('n'))}{sum}<msup><R>{o('(')}{phat}{o('−')}{sub('y', 'i')}{o(')')}</R><mn>2</mn></msup></M>
      <p>Lower is better; 0 is perfect. Sample S-101 was marked wrong (<i>y</i> = 1) and predicted {percent(wrong)}, so it adds {((wrong - y) ** 2).toFixed(2)}.</p>
    </>
  )
}

function Accuracy() {
  const { modelRight, alwaysRight, heldOut: tested } = MODELS.freeze
  return (
    <>
      <M><mtext>accuracy</mtext>{o('=')}{frac(<mtext>correct guesses</mtext>, <mtext>decisions tested</mtext>)}</M>
      <p>A decision is only tested by a model that did not train on it (our code uses leave-one-out up to 100 rows, then 10 folds). The baseline answers “the decision was correct” every time, which is already right most of the time.</p>
      <p>Sample freeze model: {modelRight}/{tested} = {percent(modelRight / tested)}. Baseline: {alwaysRight}/{tested} = {percent(alwaysRight / tested)}. Sample figures are not evidence about real cases.</p>
    </>
  )
}

function Why() {
  const rows = [
    ['Logistic regression', 'Works with few labels. Each weight is a change in log-odds that an officer can read. Probabilities are usually close to calibrated.'],
    ['Naive Bayes', 'Also cheap, but assumes facts are independent. Related facts get counted twice and probabilities become overconfident.'],
    ['Gradient boosting', 'Finds combinations of facts, but needs far more labels than this and is harder to explain.'],
  ]
  return (
    <>
      <M>{o('log')}{frac(hat, <R>{num(1)}{o('−')}{hat}</R>)}{o('=')}{bold('w')}{o('·')}{bold('x')}{o('+')}{i('b')}</M>
      <dl className="space-y-2">
        {rows.map(([name, text]) => <div key={name}><dt className="font-medium text-ink">{name}</dt><dd>{text}</dd></div>)}
      </dl>
    </>
  )
}

function Interval() {
  const { modelRight, heldOut: tested } = MODELS.freeze
  const margin = (p, n) => 1.96 * Math.sqrt((p * (1 - p)) / n)
  const p = modelRight / tested
  return (
    <>
      <M>{hat}{o('±')}{num('1.96')}<msqrt>{frac(<R>{hat}{o('(')}{num(1)}{o('−')}{hat}{o(')')}</R>, i('n'))}</msqrt></M>
      <p>An approximate 95% interval for a measured rate. Sample: {percent(p)} on {tested} decisions is ±{Math.round(margin(p, tested) * 100)} points.</p>
      <p>The margin shrinks with √<i>n</i>: at <i>n</i> = 738 and a rate of 25% it is about ±{Math.round(margin(0.25, 738) * 100)} points. The targets of 738 reviewed and 185 wrong are planning estimates, not a guarantee of readiness.</p>
    </>
  )
}

/** id -> [name, one-line plain explanation, dialog body] */
export const CONCEPTS = {
  logistic: ['Logistic function', 'Adds up the weighted facts, then squeezes the total into a probability from 0 to 100%.', Logistic],
  onehot: ['One-hot features', 'Every fact becomes its own yes/no column.', OneHot],
  loss: ['L2-regularised log-loss', 'The score training tries to make small: wrong guesses cost, and so do large weights.', Loss],
  descent: ['Gradient descent', 'Nudge the weights downhill, a little at a time, until the loss stops falling.', Descent],
  weighting: ['Class weighting', 'Rare “wrong” verdicts count for more, so the model cannot ignore them.', Weighting],
  accuracy: ['Held-out accuracy', 'How often it is right on decisions it never trained on, against always saying “correct”.', Accuracy],
  calibration: ['Calibration and Brier score', 'Whether “30%” really happens about 30 times in 100.', Calibration],
  why: ['Why logistic regression', 'Few labels, readable weights and usable probabilities.', Why],
  interval: ['Confidence interval', 'How far a measured rate could be from the truth; fewer decisions, wider range.', Interval],
}
