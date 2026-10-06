const group = (label, keys) => ({ label, keys: typeof keys === 'string' ? [...keys] : keys });
const split = text => text.split(' ');

const english = [
  group('ABC','abc'), group('DEF','def'), group('GHI','ghi'), group('JKL','jkl'),
  group('MNO','mno'), group('PQRS','pqrs'), group('TUV','tuv'), group('WXYZ','wxyz'),
];
const hindi = [
  group('अ–औ', split('अ आ इ ई उ ऊ ऋ ए ऐ ओ औ')),
  group('क–ङ', split('क ख ग घ ङ क़ ख़ ग़')),
  group('च–ञ', split('च छ ज झ ञ ज़')),
  group('ट–ण', split('ट ठ ड ढ ण ड़ ढ़')),
  group('त–न', split('त थ द ध न')),
  group('प–म', split('प फ ब भ म फ़')),
  group('य–ह', split('य र ल व श ष स ह ळ')),
  group('मात्राएँ', split('ा ि ी ु ू ृ े ै ो ौ ॉ')),
  group('चिह्न', split('् ़ ं ः ँ । ॥ ॐ')),
];
const odia = [
  group('ଅ–ଔ', split('ଅ ଆ ଇ ଈ ଉ ଊ ଋ ଏ ଐ ଓ ଔ')),
  group('କ–ଙ', split('କ ଖ ଗ ଘ ଙ')),
  group('ଚ–ଞ', split('ଚ ଛ ଜ ଝ ଞ')),
  group('ଟ–ଣ', split('ଟ ଠ ଡ ଢ ଣ ଡ଼ ଢ଼')),
  group('ତ–ନ', split('ତ ଥ ଦ ଧ ନ')),
  group('ପ–ମ', split('ପ ଫ ବ ଭ ମ')),
  group('ଯ–ହ', split('ଯ ୟ ର ଲ ଳ ଵ ୱ ଶ ଷ ସ ହ')),
  group('ମାତ୍ରା', split('ା ି ୀ ୁ ୂ ୃ େ ୈ ୋ ୌ')),
  group('ଚିହ୍ନ', split('୍ ଼ ଂ ଃ ଁ । ॥')),
];

export const keyboardLayouts = {
  en: {
    groups: english,
    rows: ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'].map(row => [...row]),
    scan: [group('ETAOIN','etaoin'), group('SHRDLU','shrdlu'), group('CMFWYG','cmfwyg'), group('PBVKXJ','pbvkxj'), group('QZ','qz')],
    symbols: [],
    phrases: ['I need a moment.', 'Could you help me?', 'I am ready.', 'Thank you.'],
    sample: 'I can take my time and write one sentence.',
  },
  hi: {
    groups: hindi, rows: hindi.map(item => item.keys), scan: hindi,
    symbols: [group('०–९', '०१२३४५६७८९')],
    phrases: ['मुझे थोड़ा समय चाहिए।', 'क्या आप मेरी मदद कर सकते हैं?', 'मैं तैयार हूँ।', 'धन्यवाद।'],
    sample: 'मैं धीरे-धीरे एक वाक्य लिख सकता हूँ।',
  },
  or: {
    groups: odia, rows: odia.map(item => item.keys), scan: odia,
    symbols: [group('୦–୯', '୦୧୨୩୪୫୬୭୮୯')],
    phrases: ['ମୋତେ ଟିକେ ସମୟ ଦରକାର।', 'ଦୟାକରି ସାହାଯ୍ୟ କରନ୍ତୁ।', 'ମୁଁ ପ୍ରସ୍ତୁତ।', 'ଧନ୍ୟବାଦ।'],
    sample: 'ମୁଁ ଧୀରେ ଧୀରେ ଗୋଟିଏ ବାକ୍ୟ ଲେଖିପାରିବି।',
  },
};

export const commonSymbols = [
  group('1–5', '12345'), group('6–0', '67890'),
  group('Punctuation', '.,!?;:\'"()-–—“”'),
  group('Operators', '+−=×÷%<>≈^'),
  group('Other symbols', '@#$&*/\\_[]{}€₹°'),
  group('Accents', 'áéíóúàèìòùäëïöüñç'),
];
