// PART A (intake + investigation): F6, reading one message (regex first, then one light AI call).

/** @returns {Promise<{reading: object, callIds: string[]}>} reading = Reading (types.js); callIds = llm_calls ids. */
export async function readMessage(event, ctx) {
  return {
    reading: {
      language: 'en', intents: ['OTHER'], amounts: [], transferRefs: [], accounts: [],
      victimName: null, aboutSomeoneElse: false, givesOrders: false, summary: '',
    },
    callIds: [],
  };
}
