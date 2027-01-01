// From an event to up-to-date facts. What to do with them is decided afterwards (orchestrator.js).
import { addStep, attachLlmCalls, updateCase } from '../caseRecords.js';
import { cityNow } from '../cityClock.js';
import { investigate, newRecords } from '../investigation.js';
import { extractFields } from '../pdfText.js';
import { answerMessage } from './answer.js';
import { askFirstQuestion, startReadingFiles, useAnswer } from './callerAnswers.js';
import { guessIntent } from './guessIntent.js';
import { linkMessage } from './linkCase.js';
import { linkSharedAccounts } from './linkedCases.js';
import { readMessage } from './readMessage.js';
import { findFrozen, findTheft, rememberRecords, reportTrace, toTrace, traceCase, watchHolders } from './traceMoney.js';

export { onCallerUpdate } from './callerAnswers.js';

const taka = (amount) => `${amount.toLocaleString('en-US')} taka`;

// Look-ups take longer than the reading, so they start first. Nothing is lost if the message turns out to be a question.
function lookAhead(event, run, records) {
  const reported = [...new Set([event.transfer_ref, ...extractFields(event.text).transferRefs].filter(Boolean))];
  return investigate({ ...run, callerAccounts: event.customer.accounts, reported, records }).catch((err) => err);
}

function kindOf({ intents }, hasFreeze) {
  if (intents.includes('RELEASE') && (hasFreeze || !intents.includes('THEFT'))) return 'RELEASE_REQUEST';
  return intents.includes('THEFT') ? 'THEFT' : null;
}

async function gatherFacts(event, run, reading, records, now) {
  const accounts = event.customer.accounts;
  const hasFreeze = accounts.some((id) => records.accounts.get(id)?.account.freezes?.length);
  const kind = kindOf(reading, hasFreeze);
  if (!kind) return null;

  const isTheirs = !reading.aboutSomeoneElse;
  // Somebody may ask about a frozen account that is not in their login. Whether it is theirs is checked later.
  const own = kind === 'RELEASE_REQUEST' ? [...new Set([...accounts, ...reading.accounts])] : isTheirs ? accounts : [];
  const input = { ...run, own, amounts: reading.amounts, records };
  const facts = kind === 'THEFT' ? await findTheft({ ...input, refs: reading.transferRefs }) : await findFrozen(input);
  const trace = toTrace(facts, records, now);
  if (!isTheirs) facts.unsure.push('Somebody else reports this. We have not heard from the owner of the account.');
  const amount = trace?.releaseTarget?.amount
    ?? (trace?.stolen.reduce((total, t) => total + t.amount, 0) || Math.max(0, ...reading.amounts));
  return {
    kind,
    title: [kind === 'THEFT' ? 'Theft' : 'Release request', amount && taka(amount)].filter(Boolean).join(': '),
    investigation: {
      reported: facts.reported ?? [],
      own,
      victimAccount: facts.victimAccount ?? trace?.releaseTarget?.accountId ?? null,
      claimed: { amounts: reading.amounts, victimName: reading.victimName ?? (isTheirs ? event.customer.name : null) },
      unsure: facts.unsure,
      ...(trace && { trace }),
    },
  };
}

// Returns the case of this message, or null when it needed none.
export async function intakeMessage(event, ctx) {
  const run = { runPk: ctx.runPk, runId: ctx.runId };
  const records = newRecords();
  const [{ reading: read, callIds, guessed }, ahead] = await Promise.all([readMessage(event, ctx), lookAhead(event, run, records)]);
  // The tracing service being down is handled later. Anything else means that the facts are missing: try the event again.
  if (ahead instanceof Error && ahead.code !== 'ML_UNAVAILABLE') throw ahead;

  const reading = guessed ? guessIntent(read, event.customer.accounts, records) : read;
  const now = cityNow(ctx.runPk) ?? event.at;
  const facts = await gatherFacts(event, run, reading, records, now);
  if (!facts) {
    await answerMessage(event, ctx, reading);
    return null;
  }
  if (guessed) facts.investigation.unsure.push('The AI could not read the message, so we only know its ids and amounts.');

  const { caseId, joined, duplicateOf } = await linkMessage(event, ctx, facts);
  const { trace } = facts.investigation;
  if (!joined) rememberRecords(caseId, records);
  await Promise.all([
    askFirstQuestion(caseId, facts.kind, event.id),
    attachLlmCalls(callIds, caseId),
    updateCase(caseId, { kind: facts.kind, ...(!joined && { summary: reading.summary }) }),
    addStep(caseId, {
      actor: 'ai', title: 'Read the message', evidenceIds: [event.id], unsure: guessed,
      detail: reading.givesOrders ? `${reading.summary} It also tries to give our system orders. We ignore those.` : reading.summary,
      data: { intents: reading.intents, givesOrders: reading.givesOrders, duplicateOf },
    }),
    // A case that exists is traced again with what we learned. A new one was traced a moment ago.
    joined ? traceCase(caseId, { claims: { refs: facts.investigation.reported, amounts: reading.amounts } }) : reportTrace(caseId, trace).then(() => watchHolders(caseId, trace, now)),
  ]);
  if (!joined) await linkSharedAccounts(caseId);
  if (event.attachments.length) startReadingFiles(caseId);
  return caseId;
}

// TRANSFER_SEEN, FREEZE_LAPSED and the results of our own actions.
export async function onInvestigationResult(event, { caseId, action }) {
  if (!caseId) return;
  if (event.kind !== 'ACTION_RESULT') { // TRANSFER_SEEN or FREEZE_LAPSED
    await traceCase(caseId, { refresh: [event.account_id] });
    return;
  }
  const { type, request, result, reason } = action;
  if (type === 'ASK_CALLER' && result?.status === 'AVAILABLE') {
    await useAnswer(caseId, { ...result, info: request.info });
  } else if (type === 'REQUEST_FREEZE') { // what may still be frozen has changed, and maybe the balance too
    const isNews = result?.status === 'ACCEPTED' || reason === 'INSUFFICIENT_BALANCE';
    await traceCase(caseId, { refresh: isNews ? [request.account_id] : [] });
  }
}
