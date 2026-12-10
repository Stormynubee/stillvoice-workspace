import phrases from './phrases.json' with { type: 'json' };

export const SAFETY_CARD = {
  title: "I'm really glad you told me.",
  body: 'You deserve support from a person right now.',
  adult: 'Talk to a trusted adult',
  note: 'This is not a crisis service and it is not monitored.',
  helplines: [
    { name: 'Tele-MANAS', numbers: ['14416', '1-800 891 4416'], url: 'https://telemanas.mohfw.gov.in/home' },
    { name: 'Emergency', numbers: ['112'], url: 'https://ntf.education.gov.in/student-support-resources/' },
  ],
};

export function safetyMatch(text) {
  const folded = String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!folded) return false;
  return Object.values(phrases).flat().some(phrase => folded.includes(String(phrase).toLowerCase()));
}
