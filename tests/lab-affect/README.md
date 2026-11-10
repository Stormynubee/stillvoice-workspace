# Affect lab

This folder is an adult research harness. It is not part of the student workspace, not a medical check, and not a measure of emotion or stress.

`pulse.mjs` reads a list of synthetic red, green, and blue averages with timestamps. It looks for one repeating color change in the range of a resting pulse. When the checks pass, the result is a rate in beats per minute. Otherwise the result says the signal was not good enough, and it gives a short reason. It does not open a camera, save frames, or score how someone feels.

Run the checks with:

```powershell
node --test tests/lab-affect/pulse.test.mjs
```

The student Private check-in in Focus and Write is separate. It only shows words a person chooses, and it does not call this lab.
