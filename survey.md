# What research says about our users, and how Lekhak measures up

Desk research on the problems students who can't write by hand face in exams, done on 29 Nov 2026. Each finding is checked against what Lekhak does, followed by the improvements the evidence suggests.

> **Status, 30 Nov 2026 (`main` at `8b5b9bb`).** Most of the gaps below have since been built; each ⚠️ line now says what changed, and section 3 has a status column. Details: `docs/implementation/16-survey-features.md` and `17-remaining-features-and-redesign.md`. **Still open:** S9 (testing with real students); parts of S4 (no invigilator approval or photo check), S13 (no CBSE or Maharashtra board preset: their circulars weren't read) and S14 (English, Hindi and Marathi only); slower reading of unsure words (S2, optional).
>
> **Correction to section 1:** a DEPwD memorandum of **30 Dec 2025** put the 2025 guidelines **on hold**: competitive exams notified up to 31 Mar 2026 follow the 2018 and 2022 guidelines. What applies after 31 Mar 2026 wasn't found. (Read in the original by the team; see file 16, "Sources".) Check the current position before the pitch quotes the 2025 guidelines as in force.

**How this was done:**
- web searches across government guidelines, court rulings, Indian and international studies, official statistics, journalism and HCI research;
- full reads of the key sources (the 2025 government exam guidelines, the Supreme Court judgment summary, the UK regulator's study, and two Indian investigations);
- each claim marked as **primary** (the official or original source, read) or **secondary** (reported by someone else, not checked against the original).

**Limits:** no new survey was run; we interviewed no one. Most Indian studies found are small and local. Several documents (one Springer chapter, a few PDFs) were paywalled or unreadable and are cited only from abstracts. The real-student interviews in our validation plan are still needed.

---

## 1. The headline: the policy direction now favours products like Lekhak

**India's revised exam guidelines, 1 August 2025** (Department of Empowerment of Persons with Disabilities, F. No. P-13013/75/2023-Policy-DD-III). *Primary; read in full.*

- **Independent mode first.** Examining bodies "shall encourage candidates to take the examination independently". The technology named is "software-enabled laptops, desktops, Braille/large print, or by recording their answers". They must provide this equipment "with comprehensive coverage for Indian Languages and English" (para 5A(i)).
- **Fewer scribes over time.** Bodies are "expected, in general, to decrease the need for scribes gradually" (5A(ii)).
- **Our kind of software is named.** The listed technology includes NVDA/JAWS, "voice recognition software" for locomotor disabilities, text-to-speech for dyslexia, and LaTeX/MathML for maths (note under 5A).
- **Scribes are now an integrity concern.** UPSC, DoPT and NRA raised "concern over the credibility and transparency" of scribe exams. The guidelines name "collusion between candidates and their privately arranged scribes", where scribes "wrote answers independently without adequate dictation" (5A(iii)). The "own scribe" option is to be phased out within 2 years.
- **Other rules that touch us:**
  - Candidates speak to the scribe only in the language they chose; invigilators must understand it (5B(xii)).
  - Compensatory time is not less than 20 minutes per hour, with or without a scribe (6(i)).
  - Examining bodies must set up a dedicated complaint system (9c) and a feedback system on scribe quality (9e).
  - Personal and disability data must be "securely stored, encrypted, and accessed only by authorized personnel" under the DPDP Act (9h).
  - Staff must be trained to handle assistive technology (7).
- **Scope:** these guidelines cover **competitive exams** (JEE, NEET, CUET, UPSC, SSC and similar), **not school boards or university exams**. Those still follow the 2018 and 2022 guidelines and board circulars (para 2).

**What it means for us:** Lekhak is the "independent mode with voice-recognition software in Indian languages, with recorded answers" that the government is asking examining bodies to provide. It also answers the government's stated reason for distrusting scribes: proof that every word was the candidate's own. That should be the opening line of the pitch.

**Supreme Court, *Gulshan Kumar v. IBPS*, 3 February 2025** (2025 INSC 142). *Secondary: the SC Observer case summary, read in full.*
- Scribes and compensatory time apply to **all** persons with disabilities, not only those above the 40% "benchmark".
- The court ordered a **choice of examination modes**, "such as scribe, braille, large print, audio recording of answers".
- It also ordered a grievance portal, training of scribes and exam staff, time to get familiar with the scribe before the exam, and longer certificate validity (previously six months).
- The government re-issued its guidelines (above) in response.

---

## 2. What students face today

### 2.1 Getting a scribe at all

| Evidence | Source |
| --- | --- |
| Students often have to find their own scribe; most institutions keep no scribe bank, so students rely on NGOs, relatives or friends. Rural students, far from NGOs, may not write at all. Scribes no-show or come late, and students "sometimes … miss the exam". | The News Minute, 12 Jun 2020 (Shiba Kurian). *Primary* |
| Qualification rules (scribe must be a year or more below the candidate) leave students unable to find anyone eligible; Haryana and Himachal boards had to relax them. | The Tribune. *Secondary* |
| Scribes meet the student only on exam day with no orientation; the 2025 guidelines allow a 20-minute meeting an hour before. Students lack time to build trust. | TNM; IDR, 10 Mar 2023; 2025 guidelines 5B(xv). *Primary* |
| Scribes are unpaid or underpaid (Telangana pays Rs 350–500), travel far, and often don't volunteer again. | TNM. *Primary* |

**Lekhak:** ✅ Removes the dependency entirely: no scribe to find, qualify, pay or wait for. Temporary injuries are covered, since nobody has to be arranged weeks ahead.

### 2.2 Accuracy, influence and subject knowledge

| Evidence | Source |
| --- | --- |
| Scribes from another stream can't follow formulae, jargon, graphs and diagrams ("first and last attempt" for a scribe on a maths paper); multiple-choice options are hard to read out. | TNM. *Primary* |
| A slow scribe left a student unable to answer 30 marks' worth of questions. | TNM. *Primary* |
| Words "spelt one way may be pronounced differently when dictated". | TNM, quoting an advocate. *Primary* |
| Blind students in Odisha said scribes "did not properly translate their thoughts", blaming them for poor marks. | Odisha report, 2015. *Secondary* |
| Some scribes write answers themselves ("collusion … without adequate dictation"). | 2025 guidelines 5A(iii). *Primary* |
| The guidelines now ask for scribes "from the same stream" for science and technical papers. | 2025 guidelines 5B(x). *Primary* |

**Lekhak:**
- ✅ Writes exactly what was said: verbatim recognition and no AI rewriting. Attestation proves every word came from the student's own speech.
- ✅ Subject terms from the paper tune recognition, and spoken maths becomes formulas.
- ✅ Spell mode handles words pronounced differently from their spelling.
- ✅ Speed isn't limited by someone else's handwriting.
- ✅ *(30 Nov)* **Multiple-choice questions:** options read out as A, B, C…; "answer B", "change to C"; "which questions are unanswered"; the server checks the chosen letter was said (S1).
- ⚠️ Diagrams are a preview only; maps and graphs aren't covered.

### 2.3 Independence, privacy and confidence

| Evidence | Source |
| --- | --- |
| Using a scribe "can limit the student's autonomy"; students depend on another person for every word. | Chennai case study (ResearchGate). *Secondary* |
| Students who can't choose their scribe struggle to trust them. | IDR. *Primary* |
| Class 10 board candidates at a school for the blind reported anxiety about the paper and scribe arrangements (15 students, Madurai). | ResearchGate study. *Secondary* |

**Lekhak:** ✅ The student writes alone, revises freely and hears exactly what they submitted. ⚠️ Confidence comes from practice, and no real student has used it yet (S9).

### 2.4 Time

| Evidence | Source |
| --- | --- |
| 20 extra minutes per hour isn't enough when every answer is dictated and explained. | TNM (Class 12 student). *Primary* |
| Blind users spend about **80% of their time reviewing and editing** in speech dictation tasks; finding recognition errors by ear is hard, even for experienced screen-reader users (12 blind and 12 sighted participants). | "Reviewing Speech Input with Audio: Differences between Blind and Sighted Users". *Secondary* (via abstract) |
| Speech input was almost five times faster than an on-screen keyboard for visually impaired users. | Azenkot and Lee, 2013, cited in arXiv 2301.02546. *Secondary* |

**Lekhak:**
- ✅ Extra time is configurable, and invigilators can add more for one student.
- ✅ Review tools: read-back, a cursor, spoken landmarks, and both engines' disagreements marked.
- ✅ *(30 Nov)* **Review without sight:** a soft tone and "N words to check" when words are flagged (A1); "read flagged words" and "skim" (S2). Not yet: reading unsure words more slowly.
- ⚠️ We have no measurement of time per answer compared with a scribe (S9).

### 2.5 Technology that exists but isn't used

| Evidence | Source |
| --- | --- |
| A survey of visually impaired students at four Indian universities (316 responses) found many **prefer scribes** because assistive technology is slow to use and they lack training. | *Information system for visually impaired in Indian universities*, Emerald, 2021. *Secondary* (abstract) |
| Computer-based independent exams "not practised much in Karnataka or other parts of India"; students "not confident about writing independently". | TNM. *Primary* |
| A 2026 chapter names low awareness of accommodations, eligibility and procedures as a major barrier, and a lack of resources for students who want to take exams independently with technology. | Manocha and Sachdev, *The Right to Right Your Way*, Springer, 2026. *Secondary* (abstract) |
| An advocacy submission to the consultation on new scribe guidelines asked for **official mock exams** so students can practise. | AccessIndia mailing list. *Secondary* |
| The UK study found students must practise with their technology beforehand ("the child needs to get used to it"), and many schools lack the expertise. | Ofqual, *The use of assistive technologies for assessment*, 2021 (Cadwallader and Tonin; 9 centres, 20 students). *Primary* |
| UK rules require speech-to-text to match the student's **usual way of working**, with spelling and grammar checks turned off. | JCQ Access Arrangements regulations (via Ofqual statistics). *Secondary* |

**Lekhak:**
- ✅ Practice mode with guided exercises.
- ✅ Study mode for daily homework, so the exam tool is the student's usual way of working.
- ✅ Strict mode with no automatic spelling or punctuation, matching the JCQ rule.
- ✅ *(30 Nov)* **Help for the people around the student:** a "Your rights" page with a printable request letter in English, Hindi and Marathi (S5); a one-click sample mock exam and an invigilator guide (S6).

### 2.6 Recognition accuracy for Indian speech

| Evidence | Source |
| --- | --- |
| Speech recognition makes **30–50% relatively more word errors** on Hindi–English code-mixed speech than on single-language speech, and earlier public datasets lacked children's speech. | HiACC corpus paper, 2025 (PMC). *Secondary* |
| Baseline word error rates of 30–32% on the MUCS 2021 code-mixed Hindi–English and Bengali–English benchmarks. | Interspeech 2021. *Secondary* |
| In the classic US study of speech recognition as a test accommodation, 68% of students reached 85% accuracy and 40% reached 90%. Essays dictated to a human scribe were still better than speech-recognition essays. | MacArthur and Cavalier, *Exceptional Children*, 2004. *Secondary* |

**Lekhak:**
- ✅ Sarvam's Indian-language models handle code-mixed speech.
- ✅ Paper vocabulary and each student's names and frequent words boost recognition.
- ✅ Offline IndicConformer: 0% word errors on our Hindi test sentences.
- ✅ Words the two engines heard differently are flagged.
- ⚠️ **All our accuracy numbers come from clean recorded or TTS speech.** We have none for real teenagers speaking Hinglish in a noisy classroom, and the research says that's exactly where error rates rise (S9).

### 2.7 Maths, science and diagrams

| Evidence | Source |
| --- | --- |
| Diagrams, equations and notation are the main barrier for blind students in science and maths; schools for the blind often have no tactile diagrams or 3D models. | IIIT Bangalore projects; XRCVC report *Numbers and Reactions*. *Secondary* |
| The 2025 guidelines name LaTeX/MathML software as a reasonable accommodation. | 2025 guidelines, note under 5A. *Primary* |

**Lekhak:** ✅ Spoken maths becomes LaTeX, read back from the LaTeX for confirmation. ✅ *(30 Nov)* Formulas carry MathML on screen for screen readers, are written in Nemeth Code in the Braille (BRF) download, and can be gone through part by part by voice ("explore formula", then next, inside: numerator, denominator, under the root…) (S7). ⚠️ Diagrams are a simple preview.

### 2.8 Cheating, impersonation and trust

| Evidence | Source |
| --- | --- |
| Own-scribe collusion is the official reason for phasing out private scribes. | 2025 guidelines 5A(iii). *Primary* |
| Impersonation in Indian exams (NEET, JEE, CBSE recruitment, UPSSSC, board exams) is caught mainly by **biometric verification** at the centre. | Careers360, Scroll, Free Press Journal, 2020–2025. *Secondary* |
| The UK regulator works to reduce malpractice risk with assistive technology without blocking good practice. | Ofqual, 2021. *Primary* |

**Lekhak:** ✅ Goes beyond anything in the literature:
- a server-witnessed, attested transcript of every word;
- a voiceprint check, recording detection and second-voice detection;
- one device per session;
- signed answer sheets with a QR code.

✅ *(30 Nov)* **Joining PINs:** a teacher can give each student a PIN, needed with the code and roll number (B1). ⚠️ There's still no photo or biometric check, and no invigilator approval of each join (S4).

### 2.9 Data protection

| Evidence | Source |
| --- | --- |
| The DPDP Rules were notified on 14 Nov 2025. Most obligations, including **verifiable parental consent for under-18s**, apply 18 months later (about May 2027). Schools and educational institutions get a limited exemption for academic and safety purposes. **Ed-tech vendors acting as processors are not exempt in the same way.** | LiveLaw, Chambers, ORF, BiometricUpdate. *Secondary*; check the Fourth Schedule in the gazette |
| The 2025 guidelines require exam data to be encrypted and accessed only by authorised staff (9h); a parent countersigns the scribe undertaking for minors (Appendix II). | 2025 guidelines. *Primary* |

**Lekhak:**
- ✅ Encryption at rest with a separate key per session.
- ✅ Teacher-only playback, audio retention settings, a deletion log, and student data export and delete.
- ✅ *(30 Nov)* **Consent and notice cover the answer audio**, not only the voiceprint (A2).
- ✅ *(30 Nov)* **Guardian consent for minors** is recorded with the student: who gave it and when (C7, S8).

### 2.10 Scale: who this is for

| Figure | Source |
| --- | --- |
| About 2.1 million of 247 million enrolled school students (0.86%) are identified as Children with Special Needs. | UDISE+ 2023–24, via a research paper. *Secondary* |
| Local studies find dysgraphia in about 7–14% and dyslexia in 5–20% of sampled Indian school children. That's far more than are identified, so most are never given an accommodation. | Mogasale et al. 2012; Shah and Buch 2019; others. *Secondary*, not national |
| Access to assistive technology can be as low as **3% of need** in low- and middle-income countries. One co-author put India's unmet need at 71%. | WHO–UNICEF *Global Report on Assistive Technology*, 2022 (primary); India figure from The Wire (secondary) |
| England, 2023/24: **49,080** approvals for a scribe or speech recognition, 3.5% of all exam candidates; the third most common arrangement. | Ofqual official statistics. *Secondary* |
| UK exams also need spelling and grammar tools off, and the tool must be the student's usual way of working. | JCQ AARA. *Secondary* |

**What it means for us:** the target group is large and badly under-served: identified students, plus far more undiagnosed students with writing difficulties, plus temporary injuries. The UK figures support the "relevant worldwide" claim in the pitch.

### 2.11 Editing without seeing (HCI research)

| Evidence | Source |
| --- | --- |
| Text editing "remains a significant challenge for blind people", mainly because navigating text is hard. Combining gestures with voice cut editing time by 53.8% (8 blind users). | GestureVoice, ASSETS '25. *Secondary* |
| A voice-based editor (EDITE) was faster than TalkBack, and blind users preferred voice to review and correct text (12 participants). | EDITE thesis, Técnico Lisboa. *Secondary* |
| Showing recognition confidence improves eyes-free detection of errors. | arXiv 2410.20564. *Secondary* |
| Earlier work on commanding and re-dictation for editing dictated text, eyes-free. | CHI '18, cited. *Secondary* |

**Lekhak:**
- ✅ Voice commands with sentence and paragraph navigation.
- ✅ Cursor, insert after, move, read from here.
- ✅ A held key separates commands from dictation, with its own sounds.
- ✅ *(30 Nov)* Unsure words have a tone and "read flagged words" (A1, S2), and "rewrite sentence 2" re-dictates a sentence as a new, witnessed insert (S3).

---

## 3. Gaps the research points to, and what to build

| # | Improvement | Evidence | Effort | Status (30 Nov) |
| --- | --- | --- | --- | --- |
| S1 | **Multiple-choice and short-answer questions**: options read aloud, "answer B", "change to C", a review of unanswered MCQs. Needed for the competitive exams the 2025 guidelines cover (JEE, NEET, CUET, SSC are largely MCQ and computer-based) | 2025 guidelines scope; TNM (MCQ options hard for scribes) | M | ✅ Done |
| S2 | **Eyes-free review**: a sound cue when a word is flagged; "read flagged words"; "skim" (first words of each sentence); words read with lower confidence slower or in another voice | 80% of time spent reviewing; confidence research; `improvements.md` A1 | S–M | ✅ Done (slower reading not built) |
| S3 | **Re-dictate a sentence by number** ("rewrite sentence 2" then speak), with attestation treating it as a new insert | CHI '18 commanding and re-dictation; GestureVoice | S | ✅ Done |
| S4 | **Identity at join**: invigilator admits each student, or a per-student PIN, plus an optional photo check; the voiceprint as a second factor | Impersonation caught by biometrics; 2025 guidelines integrity concerns; `improvements.md` B1 | M | ⚠️ Partly: PINs; no invigilator approval or photo |
| S5 | **"Your rights" helper**: what the student is entitled to (2018/2022 guidelines for school and university, 2025 for competitive exams, the board circular), how to request it, and a printable request letter, in Hindi, Marathi and English | Manocha and Sachdev (low awareness); IDR (certification hurdles) | S | ✅ Done |
| S6 | **Mock-exam and invigilator training mode**: a sample paper the school can run as a dress rehearsal, plus a short guide for invigilators (what to watch, what the warnings mean, how to admit a rejoin) | Advocacy for official mock exams; Supreme Court direction (x); 2025 guidelines para 7; Ofqual on practice and centre capacity | S–M | ✅ Done |
| S7 | **Structured maths review and MathML export**: step through a formula ("numerator, denominator"), read it in parts, export MathML or Nemeth/UEB maths Braille | 2025 guidelines name LaTeX/MathML; science-access barriers (XRCVC, IIIT-B) | M | ✅ Done |
| S8 | **Parent or guardian consent** for minors, with a record of who gave it and when, and consent that covers the answer audio too | DPDP Rules (verifiable parental consent, from about May 2027); Appendix II countersignature; `improvements.md` A2, C7 | S–M | ✅ Done |
| S9 | **Real-student validation**, measured: word accuracy on subject terms, Hinglish accuracy, edits done unaided, time vs. their scribe, the "I know what I submitted" rating. Use `lekhak_api.livetest`; include noisy rooms and teenagers' voices | HiACC (code-mixing and children are hard); MacArthur and Cavalier (individual variation); Emerald survey (training and trust); our validation plan | People | ❌ Not done (people) |
| S10 | **Complaint and feedback after the exam**: the student rates the experience and can raise a grievance attached to the session | Supreme Court direction (iii); 2025 guidelines 9(c) and 9(e) | S | ✅ Done |
| S11 | **A scribe-assist mode** for students who still choose a scribe: the scribe types or dictates, the student hears every sentence read back and approves it, and the log shows who produced each sentence | 2025 guidelines keep scribes as a choice; TNM and IDR (accuracy and trust problems) | M | ✅ Done |
| S12 | **Phones and low-end laptops**: the student side on a phone, with the heavy models on one hall machine | Rural access gap (TNM); AT access as low as 3% (WHO–UNICEF); 4.5 GB of RAM for the full server | M | ✅ Done |
| S13 | **Board presets with sources**: CBSE (60 extra minutes for a 3-hour paper; computer use permitted for some), Maharashtra boards, universities, and the 2025 competitive-exam rules (20 min/hour) | CBSE circular 2019; 2025 guidelines; `improvements.md` B6 | S | ⚠️ Partly: 2025 preset; no board presets |
| S14 | **Language parity**: spoken feedback and command phrases in the paper's language; the 2025 guidelines require coverage "for Indian Languages and English" | 2025 guidelines 5A(i), 5B(xii); `improvements.md` A3 | M | ⚠️ Partly: English, Hindi, Marathi |

---

## 4. How this changes the pitch

1. **Lead with the 2025 guidelines.** The government has asked examining bodies to move candidates to independent, technology-based writing "with comprehensive coverage for Indian Languages and English". Lekhak is that, and it answers the integrity concern the same document gives for distrusting scribes.
2. **Use real numbers:**
   - 2.1 million identified children with special needs in school, and many more undiagnosed with dysgraphia or dyslexia;
   - assistive-technology access as low as 3% of need in poorer countries;
   - England's 49,080 scribe and speech-recognition approvals a year, for the global slide.

   Mark the secondary ones as such.
3. **Don't overclaim accuracy.** Research shows code-mixed and children's speech are harder. State our measured numbers (clean test speech) and that the real-student study is the next step.
4. **Know the scope.** The 2025 guidelines cover competitive exams; school boards and universities follow the 2018/2022 guidelines and board circulars, which already allow a computer for some candidates. Start with school internal exams and practice, as the product definition says.

---

## 5. Sources

**Government and courts**
- DEPwD, *Revised Comprehensive Guidelines for conducting competitive written public examinations … for Persons with Disabilities*, 1 Aug 2025: [PDF](https://cdnbbsr.s3waas.gov.in/s3e58aea67b01fa747687f038dfde066f6/uploads/2025/08/20250804901462826.pdf)
- DEPwD guidelines of 29 Aug 2018 (as published by NTA): [PDF](https://nta.ac.in/Download/Notice/Guidelines_29_08_2018.pdf)
- Supreme Court, *Gulshan Kumar v. IBPS*, 3 Feb 2025, case summary: [SC Observer](https://www.scobserver.in/supreme-court-observer-law-reports-scolr/facility-of-scribe-for-persons-with-disabilities-gulshan-kumar-v-institute-of-banking-personnel-selection/)
- CBSE circular on candidates with disabilities (2019): [PDF](https://www.cbse.gov.in/cbsenew/documents//CWSN%20April%202019.pdf) and [circular](https://www.cbse.gov.in/cbsenew/Examination_circular/2019/5_CIRCULAR.pdf)
- UGC accessibility guidelines: [PDF](https://www.ugc.gov.in/pdfnews/8572354_Final-Accessibility-Guidelines.pdf)

**Indian reporting and studies**
- The News Minute, "Why exam season is a nightmare for students with visual impairments and scribes", 12 Jun 2020: [link](https://www.thenewsminute.com/article/why-exam-season-nightmare-students-visual-impairments-and-scribes-126425)
- IDR, "Not all disabled students in India are treated equally", 10 Mar 2023: [link](https://idronline.org/article/rights/not-all-disabled-students-in-india-are-treated-equally/)
- The Tribune on scribe qualification rules: [link](https://www.tribuneindia.com/news/schools/visually-impaired-students-in-a-fix-over-qualification-criterion-for-scribe-381846/)
- Careers360 on the Supreme Court scribe ruling: [link](https://news.careers360.com/all-disabled-candidates-can-use-scribes-write-exam-supreme-court/amp)
- AccessIndia, consultation on new scribe guidelines: [link](http://www.mail-archive.com/accessindia@accessindia.org.in/msg149170.html)
- *Information system for visually impaired in Indian universities: a user's perspectives* (Emerald): [link](https://emerald.com/insight/content/doi/10.1108/idd-05-2021-0053/full/html)
- *Challenges faced by visually impaired students appearing for board examination*: [ResearchGate](https://www.researchgate.net/publication/378996673_CHALLENGES_FACED_BY_VISUALLY_IMPAIRED_STUDENTS_APPEARING_FOR_BOARD_EXAMINATION)
- Manocha and Sachdev, *The Right to Right Your Way* (Springer, 2026): [link](https://link.springer.com/chapter/10.1007/978-981-95-5624-3_1)
- NCPEDP, education work and surveys: [link](https://ncpedp.org/Education); India CSR summary: [link](https://indiacsr.in/disabled-students-are-unable-to-cope-with-online-learning/)
- XRCVC, *Numbers and Reactions*: [PDF](https://www.xrcvc.org/docs/making-numbers-and-reactions-accessible.pdf); IIIT Bangalore tactile diagrams: [link](https://ehrc.iiitb.ac.in/project/tactile-diagrams-in-science-and-mathematics-for-the-visually-impaired)
- SLD prevalence: [Mogasale et al.](https://doi.org/10.1007%2Fs12098-011-0553-3), [PMC review](https://pmc.ncbi.nlm.nih.gov/articles/PMC10159575)
- UDISE+ analysis (CWSN share): [ResearchGate](https://www.researchgate.net/publication/414113454_Disability_And_Education_in_India_Policy_Access_And_Barriers)
- Impersonation cases: [Careers360, CBSE recruitment](https://news.careers360.com/delhi-police-busts-proxy-racket-in-cbse-recruitment-exam-4-arrested/amp), [Scroll, Assam JEE](https://scroll.in/latest/977068/scroll_in)

**Data protection**
- DPDP Rules and children's data: [LiveLaw](https://www.livelaw.in/articles/dpdp-child-data-rules-demand-edtech-platforms-555317), [Chambers](https://chambers.com/articles/schools-coaching-centres-platforms-processing-children-s-data-are-you-compliant), [ORF](https://www.orfonline.org/expert-speak/dpdp-rules-and-the-future-of-child-data-safety), [BiometricUpdate](https://www.biometricupdate.com/202511/india-notifies-its-sweeping-digital-personal-data-protection-rules)

**International**
- Ofqual, *The use of assistive technologies for assessment* (2021): [link](https://www.gov.uk/government/publications/the-use-of-assistive-technologies-for-assessment/the-use-of-assistive-technologies-for-assessment)
- Ofqual, access arrangements statistics 2023/24: [link](https://www.gov.uk/government/statistics/access-arrangements-for-gcse-as-and-a-level-2023-to-2024-academic-year/access-arrangements-for-gcse-as-and-a-level-2023-to-2024-academic-year)
- JCQ Access Arrangements and Reasonable Adjustments 2025: [PDF](https://www.jcq.org.uk/wp-content/uploads/2025/08/JCQ-AARA-2025_FINAL.pdf)
- WHO–UNICEF, *Global Report on Assistive Technology* (2022): [link](https://www.unicef.org/reports/global-report-assistive-technology); India figure: [The Wire](https://thewire.in/health/half-of-people-with-disabilities-globally-dont-have-access-to-assistive-products-report)
- MacArthur and Cavalier (2004), dictation and speech recognition as test accommodations: [ERIC](https://eric.ed.gov/?id=EJ696633)

**Speech recognition and HCI**
- HiACC, Hinglish adult and children code-switched corpus: [PMC](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12329218/)
- MUCS 2021 code-switching challenge: [PDF](https://www.isca-archive.org/interspeech_2021/diwan21_interspeech.pdf)
- GestureVoice, ASSETS '25: [ACM](https://dl.acm.org/doi/full/10.1145/3663547.3746388)
- *Reviewing Speech Input with Audio: Differences between Blind and Sighted Users*: [ResearchGate](https://www.researchgate.net/publication/341128954_Reviewing_Speech_Input_with_Audio_Differences_between_Blind_and_Sighted_Users)
- Confidence scores for eyes-free error detection: [arXiv 2410.20564](https://arxiv.org/pdf/2410.20564)
- EDITE, voice-based mobile text editing: [PDF](https://fenix.tecnico.ulisboa.pt/downloadFile/1689244997260163/79175-beatriz-portugal-resumo.pdf)
- Conversational document editing for visually impaired users: [arXiv 2301.02546](https://arxiv.org/pdf/2301.02546)
