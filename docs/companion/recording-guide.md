# Recording a calm line

StillVoice prefers a real person for the short calm lines. Do not generate a voice and label it as a person. Do not record a student, a family member, a teacher, a celebrity, or Hansraj Tiwari and use that recording as the companion.

## What to record

One or two sentences, the words already in `resources/voice-human/manifest.json`. Read them calmly. Leave a little silence at the start and the end.

Record English, Hindi, and Odia as separate takes. Do not use a Hindi take for Odia.

## How

- A quiet room.
- Save each take as Ogg: `resources/voice-human/{en|hi|or}/{lineId}.ogg`.
- In the manifest, fill `credit` with the speaker’s name as they want it shown, the consent note, and the licence.
- The app shows “Recorded by {credit}”. If credit is empty, the line stays on screen and is not played.

## What not to ship

No voice cloning. No file that pretends to be someone who did not sit for the recording. The Ogg files stay out of git until a real recording exists. The manifest in git is only the script.
