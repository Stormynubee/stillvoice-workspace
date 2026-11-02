# Offline attendance check-in

Attendance keeps the class roster, manual statuses, and CSV export. On the Windows app, a teacher can also enroll a student once and let that student check in from a separate screen.

1. Open **Class Roster** and add the class before attendance.
2. Open **Attendance**, create a staff passphrase, and unlock this PC.
3. Run `node scripts/Setup-AttendanceModels.mjs` once. It verifies the local YuNet and SFace models; recognition stays on this PC.
4. Choose one student and select **Enroll**. The student should be the only person in view. Enrollment stores an encrypted face template, not a photograph.
5. Choose the class and today’s date, then select **Start check-in**. The student enters a roll number and selects **Scan**.
6. A match marks **Present** once. It does not replace a status already set by a teacher. Scanning again does not create a second mark.
7. If the camera, lighting, or match is uncertain, use the attendance menu manually. Select **Remove face enrollment** to delete a template without deleting attendance history.

Face check-in is supervised. A normal webcam cannot prove that a photo or phone screen is a live person. Use it only with school approval and the appropriate student or guardian permission. Templates remain until removed or the student leaves the roster; agree a retention period with the school before a real deployment.

The local model check found one face in a standard sample image and none in a blank frame. On this PC’s USB webcam, two frames one second apart from the same person scored 0.833, while that person against the sample image scored 0.030. The acceptance threshold is 0.363, between those results. The frames were not saved. This is one camera and one comparison, not a test across ages, lighting, or printed photos. Keep check-in supervised and send uncertain scans to the teacher.
