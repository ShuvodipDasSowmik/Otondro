// PART B (decision + action): F13 fixed texts in Bangla and English, no AI.
// The caller never gets account ids, names or balances. The report to the bank is always English.

const taka = (amount) => `৳${(Number(amount) || 0).toLocaleString('en-IN')}`;

// bn and banglish get Bangla script, en gets English, mixed gets English plus one Bangla line.
const isBangla = (language) => language === 'bn' || language === 'banglish';

// Free text from elsewhere goes to the caller only if it is in their script and names nobody's account or number.
const ACCOUNT_OR_NUMBER = /(?:BC|DW|NB|OH|SK)-[A-Z0-9-]*[0-9০-৯]|[0-9০-৯]{10,}|balance|ব্যালেন্স/i;
const callerSafe = (text, bangla) =>
  typeof text === 'string' && text && !ACCOUNT_OR_NUMBER.test(text) && /[ঀ-ৣ]/.test(text) === bangla ? text : '';

const OUTCOMES = {
  RECOVERED: {
    en: (v) => `Good news: we stopped ${v.frozen}${v.where}. That money is now held by the bank. Holding it is the first step; your bank will tell you how it comes back to you.`,
    bn: (v) => `সুখবর: আমরা ${v.frozen} আটকাতে পেরেছি${v.whereBn}। টাকাটি এখন ব্যাংকে আটকে রাখা আছে। কীভাবে ফেরত পাবেন তা আপনার ব্যাংক জানাবে।`,
    line: (v) => `${v.frozen} আটকে রাখা হয়েছে।`,
  },
  PARTIAL: {
    en: (v) => `We could stop ${v.frozen}${v.ofStolen}${v.where}. We are sorry that the rest could not be held. Please report this to the police and keep this reference.`,
    bn: (v) => `আমরা ${v.ofStolenBn}${v.frozen} আটকাতে পেরেছি${v.whereBn}। বাকি টাকা আটকানো যায়নি, এজন্য আমরা দুঃখিত। অনুগ্রহ করে পুলিশে অভিযোগ করুন।`,
    line: (v) => `${v.frozen} আটকানো গেছে, বাকিটা যায়নি।`,
  },
  LOST: {
    en: (v) => `We are very sorry. The money${v.stolenPart} had already left the accounts we could reach, so we could not stop it. Please report this to the police and your bank as soon as you can.`,
    bn: (v) => `আমরা খুবই দুঃখিত। ${v.stolenPartBn}টাকা আমাদের নাগালের অ্যাকাউন্ট থেকে আগেই সরিয়ে ফেলা হয়েছে, তাই আটকানো যায়নি। অনুগ্রহ করে দ্রুত পুলিশ ও আপনার ব্যাংকে জানান।`,
    line: (v) => `${v.stolenPartBn}টাকা আটকানো যায়নি।`,
  },
  REJECTED: {
    en: (v) => `We checked your report${v.aboutStolen} and did not find enough to hold any money. If you have more information or a police report, please contact your bank.`,
    bn: (v) => `আমরা আপনার ${v.aboutStolenBn}অভিযোগ যাচাই করেছি, কিন্তু কোনো টাকা আটকানোর মতো যথেষ্ট প্রমাণ পাইনি। আরও তথ্য বা পুলিশ রিপোর্ট থাকলে আপনার ব্যাংকে যোগাযোগ করুন।`,
    line: () => 'কোনো টাকা আটকানো হয়নি।',
  },
  DUPLICATE: {
    en: (v) => `Your report${v.aboutStolen} is about a matter we are already handling or have handled, so we did not start it again. You do not need to send it again.`,
    bn: (v) => `আপনার ${v.aboutStolenBn}অভিযোগটি আমরা আগেই দেখছি বা দেখেছি, তাই নতুন করে শুরু করা হয়নি। আবার পাঠানোর দরকার নেই।`,
    line: () => 'এই বিষয়টি আগেই দেখা হচ্ছে।',
  },
  RELEASED: {
    en: (v) => `We checked your request and the hold on ${v.held} has been released. We are sorry for the trouble.`,
    bn: (v) => `আপনার অনুরোধ যাচাই করে ${v.held}-এর ওপর থেকে আটকাদেশ তুলে নেওয়া হয়েছে। অসুবিধার জন্য আমরা দুঃখিত।`,
    line: (v) => `${v.held} ছেড়ে দেওয়া হয়েছে।`,
  },
  RELEASE_REFUSED: {
    en: (v) => `We checked your request, but the hold on ${v.held} stays for now. Please visit your bank with your ID and proof of where the money came from.`,
    bn: (v) => `আপনার অনুরোধ যাচাই করা হয়েছে, তবে ${v.held} আপাতত আটকই থাকবে। পরিচয়পত্র ও টাকার উৎসের প্রমাণ নিয়ে আপনার ব্যাংকে যোগাযোগ করুন।`,
    line: (v) => `${v.held} আপাতত আটক থাকবে।`,
  },
};

// The stolen money went to a shop and we did not freeze it. It did not "leave": it is there, for an officer to look at.
const AT_A_SHOP = {
  LOST: {
    en: (v) => `We are sorry. The money${v.shopPart} was paid to a shop or merchant account. We have not frozen it, because we do not freeze a merchant's account on our own. A bank officer must review it. Please ask your bank to raise a payment dispute (chargeback), and report this to the police.${v.shopRest}`,
    bn: (v) => `আমরা দুঃখিত। ${v.shopPartBn}টাকা একটি দোকান বা মার্চেন্ট অ্যাকাউন্টে পরিশোধ করা হয়েছে। আমরা নিজে থেকে কোনো মার্চেন্টের অ্যাকাউন্ট আটকাই না, তাই টাকাটি আটকানো হয়নি। ব্যাংকের একজন কর্মকর্তাকে বিষয়টি পর্যালোচনা করতে হবে। অনুগ্রহ করে আপনার ব্যাংকে লেনদেন নিয়ে আপত্তি (ডিসপিউট বা চার্জব্যাক) জানান এবং পুলিশে অভিযোগ করুন।${v.shopRestBn}`,
    line: (v) => `${v.shopPartBn}টাকা দোকানের অ্যাকাউন্টে আছে কি না তা কর্মকর্তা দেখবেন; আমরা আটকাইনি।`,
  },
  REJECTED: {
    en: (v) => `We checked your report. The money${v.shopPart} was paid to a shop or merchant account, and our check did not show a theft. We have not frozen it, because we do not freeze a merchant's account on our own. A bank officer must review it. If there is a problem with what you bought, please ask your bank to raise a payment dispute (chargeback).`,
    bn: (v) => `আমরা আপনার অভিযোগ যাচাই করেছি। ${v.shopPartBn}টাকা একটি দোকান বা মার্চেন্ট অ্যাকাউন্টে পরিশোধ করা হয়েছে, এবং আমাদের যাচাইয়ে চুরির প্রমাণ পাওয়া যায়নি। আমরা নিজে থেকে কোনো মার্চেন্টের অ্যাকাউন্ট আটকাই না, তাই টাকাটি আটকানো হয়নি। ব্যাংকের একজন কর্মকর্তাকে বিষয়টি পর্যালোচনা করতে হবে। কেনাকাটা নিয়ে সমস্যা থাকলে আপনার ব্যাংকে লেনদেন নিয়ে আপত্তি (ডিসপিউট বা চার্জব্যাক) জানান।`,
    line: () => 'আমরা টাকা আটকাইনি; ব্যাংকের কর্মকর্তা বিষয়টি দেখবেন।',
  },
};

// CN-02: somebody who doesn't own the account hears only that the report arrived and what to do next.
const NOT_THE_OWNER = {
  en: () => 'We received your report and have looked into it. For privacy we can only share the details with the owner of the account. Please ask them to contact their bank with this reference.',
  bn: () => 'আপনার অভিযোগ আমরা পেয়েছি এবং যাচাই করেছি। গোপনীয়তার কারণে বিস্তারিত শুধু অ্যাকাউন্টের মালিককে জানানো যায়। তাঁকে এই রেফারেন্স নিয়ে তাঁর ব্যাংকে যোগাযোগ করতে বলুন।',
  line: () => 'বিস্তারিত শুধু অ্যাকাউন্টের মালিককে জানানো যায়।',
};

const FALLBACK = {
  en: () => 'We have finished looking into your report. Your bank will tell you more.',
  bn: () => 'আপনার অভিযোগ দেখা শেষ হয়েছে। বিস্তারিত আপনার ব্যাংক জানাবে।',
  line: () => 'বিস্তারিত আপনার ব্যাংক জানাবে।',
};

function parts(values) {
  const frozen = Number(values.amountFrozen) || 0;
  const stolen = Number(values.stolenTotal) || 0;
  const banks = (values.banks ?? []).join(', ');
  const shop = (values.shops ?? []).reduce((total, s) => total + s.amount, 0);
  return {
    shopPart: shop ? ` (${taka(shop)})` : '',
    shopPartBn: shop ? `${taka(shop)} ` : '',
    shopRest: stolen > shop ? ' The rest of the money could not be held either.' : '',
    shopRestBn: stolen > shop ? ' বাকি টাকাও আটকানো যায়নি।' : '',
    frozen: taka(frozen),
    held: taka(frozen || stolen),
    where: banks ? ` at ${banks}` : '',
    whereBn: banks ? ` (${banks})` : '',
    ofStolen: stolen ? ` of ${taka(stolen)}` : '',
    ofStolenBn: stolen ? `${taka(stolen)}-এর মধ্যে ` : '',
    stolenPart: stolen ? ` (${taka(stolen)})` : '',
    stolenPartBn: stolen ? `${taka(stolen)} ` : '',
    aboutStolen: stolen ? ` about ${taka(stolen)}` : '',
    aboutStolenBn: stolen ? `${taka(stolen)}-এর ` : '',
  };
}

// Optional values.freezes [{accountId, bank, amount, documentId}] and values.unsure [string] add detail.
function report(outcome, values) {
  const { caseRef, reason, nextSteps, freezes = [], unsure = [], banks = [], accountsFrozen, shops = [] } = values;
  const frozen = Number(values.amountFrozen) || 0;
  const stolen = Number(values.stolenTotal) || 0;
  const count = accountsFrozen ?? freezes.length;
  const release = outcome === 'RELEASED' || outcome === 'RELEASE_REFUSED';
  const sentences = [`Case ${caseRef ?? '(no reference)'}: ${outcome}.`];
  if (release) {
    sentences.push(`Release request on a hold of ${taka(frozen || stolen)}: ${outcome === 'RELEASED' ? 'released' : 'refused, the hold stays'}.`);
  } else {
    sentences.push(`Traced stolen amount ${taka(stolen)}; frozen ${taka(frozen)} in ${count} account(s)${banks.length ? ` at ${banks.join(', ')}` : ''}.`);
    if (stolen > frozen) sentences.push(`Not held: ${taka(stolen - frozen)}.`);
  }
  if (freezes.length) {
    const list = freezes.map((f) =>
      `${f.accountId}${f.bank ? ` (${f.bank})` : ''} ${taka(f.amount)}${f.documentId ? ` under ${f.documentId}` : ''}`);
    sentences.push(`Freezes: ${list.join('; ')}.`);
  }
  if (shops.length) {
    const list = shops.map((s) => `${s.accountId}${s.bank ? ` (${s.bank})` : ''} ${taka(s.amount)}`);
    sentences.push(`Paid to a merchant account: ${list.join('; ')}. Not frozen by design; needs officer review (dispute or chargeback).`);
  }
  const sentence = (label, text) => text && sentences.push(`${label}: ${String(text).replace(/[.\s]+$/, '')}.`);
  sentence('Reason', reason);
  sentence('Unsure', unsure.join('; '));
  sentence('Next steps', nextSteps);
  return sentences.join(' ');
}

// Optional values.shops [{accountId, bank, amount}]: stolen money paid to a shop that we did not freeze.
/** @returns {{messageToCaller: string, reportToBank: string}} texts for one outcome. */
export function renderTemplate(outcome, language, values = {}) {
  const atShop = values.shops?.length ? AT_A_SHOP[outcome] : undefined;
  const text = values.ownerOnly ? NOT_THE_OWNER : atShop ?? OUTCOMES[outcome] ?? FALLBACK;
  const v = parts(values);
  const bangla = isBangla(language);
  const lines = [bangla ? text.bn(v) : text.en(v)];
  const next = callerSafe(values.nextSteps, bangla);
  if (next) lines.push(next);
  if (values.caseRef) lines.push(bangla ? `রেফারেন্স: ${values.caseRef}` : `Reference: ${values.caseRef}`);
  if (language === 'mixed') lines.push(text.line(v));
  return { messageToCaller: lines.join(' '), reportToBank: report(outcome, values) };
}

const REPLIES = {
  THANKS: {
    en: 'You are welcome. Stay safe, and never share your PIN or one-time code with anyone.',
    bn: 'আপনাকে ধন্যবাদ। সতর্ক থাকবেন, আপনার পিন বা ওটিপি কাউকে দেবেন না।',
  },
  SPAM: {
    en: 'Thank you for your message. We can only help with your bank account and payment problems.',
    bn: 'আপনার বার্তার জন্য ধন্যবাদ। আমরা শুধু আপনার ব্যাংক অ্যাকাউন্ট ও লেনদেন সংক্রান্ত সমস্যায় সাহায্য করতে পারি।',
  },
  ASK_AGAIN: {
    en: 'We need a little more detail to help you. Please tell us what happened, the amount, the time and the transaction id if you have it.',
    bn: 'সাহায্য করতে আমাদের আরেকটু তথ্য দরকার। কী হয়েছে, কত টাকা, কখন, এবং থাকলে ট্রানজেকশন আইডি জানান।',
  },
  NOT_YOUR_ACCOUNT: {
    en: 'For safety we cannot share information about another person or their account. The account owner should contact their own bank. If money left your account, tell us about it.',
    bn: 'নিরাপত্তার কারণে আমরা অন্য কারও বা তাঁর অ্যাকাউন্টের তথ্য জানাতে পারি না। অ্যাকাউন্টের মালিক নিজে তাঁর ব্যাংকে যোগাযোগ করবেন। আপনার অ্যাকাউন্ট থেকে টাকা গিয়ে থাকলে আমাদের জানান।',
  },
  RECEIVED: {
    en: 'We received your question. We cannot answer it here right now; please contact your bank and they will answer you.',
    bn: 'আমরা আপনার প্রশ্ন পেয়েছি। এই মুহূর্তে এখানে উত্তর দিতে পারছি না; অনুগ্রহ করে আপনার ব্যাংকে যোগাযোগ করুন, তারা উত্তর দেবে।',
  },
};

/** A fixed reply for a message with no case. kind: THANKS, SPAM, ASK_AGAIN, NOT_YOUR_ACCOUNT or RECEIVED. */
export function renderReply(kind, language, values = {}) {
  const reply = REPLIES[kind] ?? REPLIES.RECEIVED;
  const text = isBangla(language) ? reply.bn : language === 'mixed' ? `${reply.en} ${reply.bn}` : reply.en;
  if (!values.caseRef) return text;
  return `${text} ${isBangla(language) ? 'রেফারেন্স' : 'Reference'}: ${values.caseRef}`;
}
