// Gemini prices, used for the cost of each case (R26).
// Source: aistudio.google.com/docs/pricing, paid tier, standard, read on 2027-01-01 (the Flash price rose that day).
// US dollars for 1 million tokens: [input, output]. Output includes thinking tokens.
const PRICES = {
  'gemini-3.5-flash-lite': [0.3, 2.5],
  'gemini-3.1-flash-lite': [0.25, 1.5],
  'gemini-2.5-flash-lite': [0.1, 0.4],
  'gemini-3.8-flash': [1.5, 7.5],
  'gemini-3-flash-preview': [0.5, 3],
  'gemini-3.1-pro-preview': [2, 12],
  'gemini-4-neon': [3, 15],
};
const LONG_PROMPT = { model: 'gemini-3.1-pro-preview', above: 200_000, price: [4, 18] };

// The "-latest" names and unlisted models get the price of their family. Pass the model version that
// Gemini returns in its answer to get an exact price.
const familyOf = (model) => {
  if (model.includes('lite')) return 'gemini-3.5-flash-lite';
  return model.includes('flash') ? 'gemini-3.8-flash' : 'gemini-3.1-pro-preview';
};

export function costUsd(model, tokensIn, tokensOut) {
  const priced = PRICES[model] ? model : familyOf(model);
  const long = priced === LONG_PROMPT.model && tokensIn > LONG_PROMPT.above;
  const [input, output] = long ? LONG_PROMPT.price : PRICES[priced];
  return (tokensIn * input + tokensOut * output) / 1_000_000;
}
