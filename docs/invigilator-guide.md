# Invigilator guide

One page for the person running a Lekhak exam in the hall. Keep the exam's live page open on your laptop the whole time.

## Before the exam

- Open the exam (**Open exam**) when students are seated. Tell them the **join code** on the exam page.
- If a student has a **joining PIN**, give it to them privately. Without it, their roll number alone can't open their exam.
- Each student first does a short **microphone check** and, if they agreed, a 30-second **voice check**. Their exam time starts only when they press **Start**, so set-up doesn't cost them minutes.
- On a classroom network, student laptops must open Lekhak at the **https** address (see `docs/hall-https.md`), or the microphone won't work.

## What the live view shows

Each row is one student. The pills on the right mean:

- **N witnessed**: changes the server has received and signed. This number going up means the student is writing.
- **offline 1 min ago** (red): the exam page hasn't reached the server for over 20 seconds. The laptop may be asleep, closed, or off the network. Nothing is lost: the work stays on the laptop and is sent when it reconnects. Check the laptop and the Wi-Fi.
- **N not synced** (amber): the page is online but still has changes or recordings waiting to reach the server. It usually clears by itself. If it stays, check the network.
- **N exits** (amber): the student left the exam screen (another tab or window) N times. Ask them what happened; it is recorded for the teacher.
- **opened 2×** (amber): the exam was opened again, which signs out the earlier device. Usually a browser restart; check it is the same student on the same laptop.
- **N voice** (amber): N recordings didn't match the student's voiceprint, or sounded like a recording or a second voice. It is a reason to look and listen, not proof. The teacher can play those sentences on the review page.
- **Verified** (green) / **Mismatch** (red): after submitting, whether the answer matches what the server witnessed. Open the student's review to see which sentences differ.
- **Auto-submitted**: time ran out and the server submitted the last saved answer.

With a screen reader, these changes are also announced as they happen ("Aarti (roll 12) is offline"), and the last three stay at the top of the list.

## Time controls

- **Pause** stops one student's clock (for example a medical break or a fire drill). Lekhak tells the student. Press **Resume** to continue; the paused time is given back.
- **+5 min** gives one student five more minutes. Lekhak tells the student how much time they now have.
- **Announce to everyone** sends a short message that every student hears within a few seconds (for example "Question 3 has a typo: read 1857, not 1875").

## If something goes wrong

- **The network drops:** students keep writing. Their words and recordings wait on the laptop and are sent when the network is back. Spoken recordings wait too, and are written as soon as the connection returns. Lekhak tells the student. Don't close the browser.
- **A laptop dies or must change:** the student joins again on another laptop with the same code and roll number (and PIN, if they have one). Their saved work comes back, and Lekhak tells them where they were. The row shows **opened 2×**.
- **The microphone doesn't work:** the browser may have blocked it (allow it from the icon next to the address bar), another program may be using it, or the page isn't on https. The microphone check says which. If typing is allowed in this exam, the student can type instead.
- **A student needs more time because of a problem:** use **+5 min** as often as needed. Every change is in the record the teacher sees.

## After the exam

- Close the exam (**Close exam**) when everyone is done. Students still writing can no longer save.
- Each student can rate the exam and leave a complaint after submitting. The teacher sees it on the review page.
- Open each student's review to check **Verified**, listen to any sentence with a voice warning, and print the signed answer sheet.
