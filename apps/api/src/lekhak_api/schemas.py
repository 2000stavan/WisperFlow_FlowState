"""Pydantic schemas: the same contracts as packages/contracts (TypeScript), field for field.

Python attributes are snake_case; the JSON on the wire is camelCase, exactly as the web app sends and expects.
"""

import re
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints
from pydantic.alias_generators import to_camel


class Model(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        serialize_by_alias=True,
        # Responses always include defaulted fields, so the generated TypeScript marks them required.
        json_schema_serialization_defaults_required=True,
    )

    def wire(self) -> dict:
        """The camelCase JSON form, as the browser sees it."""
        return self.model_dump(by_alias=True, mode="json")


Hash = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
Language = Literal["en-IN", "hi-IN", "mr-IN", "bn-IN", "gu-IN", "kn-IN", "ml-IN", "od-IN", "pa-IN", "ta-IN", "te-IN"]
LANGUAGES: tuple[str, ...] = Language.__args__  # type: ignore[attr-defined]
LANGUAGE_NAMES = {
    "en-IN": "English", "hi-IN": "Hindi", "mr-IN": "Marathi", "bn-IN": "Bengali", "gu-IN": "Gujarati", "kn-IN": "Kannada",
    "ml-IN": "Malayalam", "od-IN": "Odia", "pa-IN": "Punjabi", "ta-IN": "Tamil", "te-IN": "Telugu",
}  # fmt: skip
Term = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
InputMode = Literal["dictation", "command"]

# ── Speech ────────────────────────────────────────────────


class TranscriptWord(Model):
    w: str
    conf: Annotated[float, Field(ge=0, le=1)] | None
    start: float | None
    end: float | None


class SttResult(Model):
    text: str
    words: list[TranscriptWord]
    language_code: str | None
    provider: str


class AttestedSttResult(SttResult):
    """The exam's speech result, plus the server's id for its own record of what it heard."""

    transcript_id: str
    #: True when the local engine is still checking this clip: ask /stt/{id}/second-opinion for unsure words.
    second_opinion: bool = False


class SecondOpinion(Model):
    """Words the main engine heard that the local engine heard differently (TASKS 5.3)."""

    ready: bool
    words: list[str]


# ── Edit actions (contract 2) ─────────────────────────────


class SentenceRef(Model):
    kind: Literal["sentence"]
    ref: str


class ParagraphRef(Model):
    kind: Literal["paragraph"]
    ref: str


class AnswerRef(Model):
    kind: Literal["answer"]


EditTarget = Annotated[SentenceRef | ParagraphRef | AnswerRef, Field(discriminator="kind")]


class _Action(Model):
    type: Literal["action"] = "action"


class DeleteAction(_Action):
    action: Literal["delete"]
    target: Annotated[SentenceRef | ParagraphRef, Field(discriminator="kind")]


class ChooseAction(_Action):
    """Survey S1: "answer B" on a multiple-choice question."""

    action: Literal["choose"]
    option: Annotated[str, StringConstraints(pattern=r"^[A-H]$")]


class RewriteAction(_Action):
    """Survey S3: the next dictation replaces this sentence (a delete plus an insert from the new transcript)."""

    action: Literal["rewrite"]
    target: SentenceRef


class ReplaceAction(_Action):
    action: Literal["replace"]
    find: Annotated[str, StringConstraints(min_length=1)]
    replace_with: str


class SpellAction(_Action):
    action: Literal["spell"]
    letters: Annotated[str, StringConstraints(min_length=1)]


class FormulaAction(_Action):
    action: Literal["write_formula"]
    spoken: Annotated[str, StringConstraints(min_length=1)]


class ReadAction(_Action):
    action: Literal["read"]
    target: EditTarget


class GoToQuestionAction(_Action):
    action: Literal["go_to_question"]
    number: Annotated[int, Field(gt=0)]


class SimpleAction(_Action):
    action: Literal[
        "new_paragraph", "undo", "read_question", "next_question", "previous_question", "where_am_i",
        "time_left", "check_unsure", "help", "submit", "confirm", "cancel", "read_from_here", "insert_after_this",
        "word_count", "read_all_questions", "read_flagged", "skim", "unanswered", "explore_formula",
    ]  # fmt: skip


# ── Phase 4: the cursor ──

Place = Literal["start", "end", "next", "previous"]
VoiceChange = Literal["faster", "slower", "reset_speed", "next_voice", "brief", "normal", "detailed"]


class GoToSentenceAction(_Action):
    """Sentence N of the current paragraph, or of paragraph `paragraph` when given."""

    action: Literal["go_to_sentence"]
    number: Annotated[int, Field(gt=0)]
    paragraph: Annotated[int, Field(gt=0)] | None = None


class GoToParagraphAction(_Action):
    action: Literal["go_to_paragraph"]
    number: Annotated[int, Field(gt=0)]


class GoToAction(_Action):
    action: Literal["go_to"]
    place: Place


class MoveSentenceAction(_Action):
    action: Literal["move_sentence"]
    direction: Literal["up", "down"]


class SetVoiceAction(_Action):
    action: Literal["set_voice"]
    change: VoiceChange


class DiagramAction(_Action):
    """Voice-built diagrams (TASKS 9.2): labels are the student's own words."""

    action: Literal["diagram"]
    op: Literal["new", "add_box", "remove_box", "arrow", "read"]
    label: str | None = None
    from_: str | None = Field(default=None, alias="from")
    to: str | None = None
    via: str | None = None


EditAction = Annotated[
    DeleteAction
    | RewriteAction
    | ChooseAction
    | ReplaceAction
    | SpellAction
    | FormulaAction
    | ReadAction
    | GoToQuestionAction
    | SimpleAction
    | GoToSentenceAction
    | GoToParagraphAction
    | GoToAction
    | MoveSentenceAction
    | SetVoiceAction
    | DiagramAction,
    Field(discriminator="action"),
]

# ── Answer document (contract 3) ──────────────────────────


class Sentence(Model):
    id: str
    text: str
    #: "diagram": Mermaid flowchart source built by voice (TASKS 9.2).
    #: "choice" (survey S1): the letter of the chosen option of a multiple-choice question.
    kind: Literal["text", "formula", "diagram", "choice"] = "text"
    source: Literal["voice", "keyboard"]
    audio_id: str | None


class Paragraph(Model):
    id: str
    sentences: list[Sentence]


class QuestionAnswer(Model):
    question_id: str
    number: Annotated[int, Field(gt=0)]
    paragraphs: list[Paragraph]


class AnswerDocument(Model):
    session_id: str
    paper_id: str
    answers: list[QuestionAnswer]
    current_question: Annotated[int, Field(gt=0)]
    submitted: bool

    def sentences(self) -> list[Sentence]:
        return [s for a in self.answers for p in a.paragraphs for s in p.sentences]


class Question(Model):
    id: str
    number: Annotated[int, Field(gt=0)]
    text: Annotated[str, StringConstraints(min_length=1)]
    marks: Annotated[float, Field(ge=0)]
    lang: Language
    terms: Annotated[list[Annotated[str, StringConstraints(max_length=64)]], Field(max_length=50)]
    #: About how many words the answer should be (audit C1); None: not stated.
    words: Annotated[int, Field(gt=0, le=5000)] | None = None
    #: Multiple choice (survey S1): the options, read out as A, B, C…; None for a written answer.
    options: (
        Annotated[
            list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]],
            Field(min_length=2, max_length=8),
        ]
        | None
    ) = None


class QuestionPaper(Model):
    id: str
    title: Annotated[str, StringConstraints(min_length=1)]
    subject: str
    questions: Annotated[list[Question], Field(min_length=1)]


# ── Integrity log (contract 4) ────────────────────────────

#: `move` (Phase 4): order or paragraphs changed with no change of text; its layoutHash has the new structure.
LogOp = Literal["session_start", "insert", "replace", "delete", "event", "submit", "move"]


class LogEntry(Model):
    session_id: str
    seq: Annotated[int, Field(ge=0)]
    op: LogOp
    sentence_id: str | None
    text_hash: Hash | None
    audio_hash: Hash | None
    source: Literal["voice", "keyboard", "command", "system"]
    detail: Annotated[str, StringConstraints(max_length=200)] | None
    client_time: str
    prev_hash: Hash
    entry_hash: Hash
    #: The server's transcript behind this change (TASKS 2.2); absent for typed edits.
    transcript_id: Annotated[str, StringConstraints(max_length=64)] | None = None
    #: The answer's structure after this change (hash_layout); required on changes since Phase 4.
    layout_hash: Hash | None = None


class WitnessReceipt(Model):
    session_id: str
    seq: int
    entry_hash: Hash
    received_at: str
    #: Ed25519 over the receipt's canonical message (services/signing.py), base64url; None before Phase 6.
    signature: str | None = None
    key_id: str | None = None


class WitnessRecord(Model):
    entry: LogEntry
    receipt: WitnessReceipt


class VerifyRequest(Model):
    document: AnswerDocument
    chain: list[LogEntry] | None = None


#: "scribe" (survey S11): typed by a human scribe and confirmed by the student's own spoken yes.
SentenceOrigin = Literal["spoken", "voice_edit", "typed", "scribe"]


class SentenceVoice(Model):
    """Voice checks on the clips behind a sentence. Flags only: they never change `status`."""

    #: match / check (below the voiceprint threshold) / unchecked (not enrolled, too short, model off).
    speaker: Literal["match", "check", "unchecked"]
    #: Lowest similarity to the student's voiceprint among the sentence's clips.
    similarity: float | None
    #: ok / suspected (anti-spoofing score at or above its threshold) / unchecked.
    recording: Literal["ok", "suspected", "unchecked"]
    #: Highest anti-spoofing score among the sentence's clips.
    spoof_score: float | None
    #: none / suspected (a second person spoke for long enough) / unchecked (model off or clip too short).
    second_voice: Literal["none", "suspected", "unchecked"] = "unchecked"
    #: Most seconds a second person spoke in any of the sentence's clips.
    second_voice_seconds: float | None = None


class SentenceVerdict(Model):
    sentence_id: str
    status: Literal["ok", "modified", "not_witnessed", "missing", "unattested"]
    origin: SentenceOrigin | None
    #: Null for typed sentences and sentences nothing was witnessed for.
    voice: SentenceVoice | None = None
    witnessed_at: str | None
    audio_hash: Hash | None


class VerifyResult(Model):
    session_id: str
    ok: bool
    server_chain_intact: bool
    entries: int
    sentences: list[SentenceVerdict]
    #: Submitted order of sentences and paragraphs vs the witnessed one; unchecked for chains from before Phase 4.
    layout: Literal["ok", "modified", "unchecked"] = "unchecked"
    chain_diverges_at: int | None
    checked_at: str


# ── Teachers and students ─────────────────────────────────


# The same pattern zod's .email() uses in the TypeScript contracts, so both sides accept the same addresses
# (including school intranet domains such as .test or .local, which strict validators reject).
_EMAIL = re.compile(r"^(?!\.)(?!.*\.\.)([A-Z0-9_'+\-\.]*)[A-Z0-9_+-]@([A-Z0-9][A-Z0-9\-]*\.)+[A-Z]{2,}$", re.IGNORECASE)


def _email(value: str) -> str:
    value = value.strip().lower()
    if not _EMAIL.match(value):
        raise ValueError("Invalid email")
    return value


Email = Annotated[str, AfterValidator(_email)]


class Teacher(Model):
    id: str
    name: str
    email: str
    school: str | None


class SignupRequest(Model):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    email: Email
    password: Annotated[str, StringConstraints(min_length=8, max_length=200)]
    school: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None


class LoginRequest(Model):
    email: Email
    password: Annotated[str, StringConstraints(min_length=1)]


class ResetPasswordRequest(Model):
    """Setting a new password with a one-time reset link an administrator made (TASKS 8.4)."""

    token: Annotated[str, StringConstraints(min_length=20, max_length=200)]
    password: Annotated[str, StringConstraints(min_length=8, max_length=200)]


GuardianRelation = Literal["parent", "guardian", "school_authority"]
ConsentMethod = Literal["signed_form", "in_person", "email", "phone"]
ConsentCovers = Literal["answer_audio", "voiceprint"]


class GuardianConsent(Model):
    """A parent's or guardian's consent for a student under 18 (audit C7; DPDP Act 2023, section 9: verifiable
    consent of the parent for a child's data). The teacher records how it was given; the server adds when."""

    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    relationship: GuardianRelation
    method: ConsentMethod
    #: The day consent was given, YYYY-MM-DD.
    given_on: Annotated[str, StringConstraints(pattern=r"^\d{4}-\d{2}-\d{2}$")]
    #: What it covers: keeping answer recordings for the teacher, and making a voiceprint.
    covers: Annotated[list[ConsentCovers], Field(min_length=1, max_length=2)]
    #: A form number or where the signed copy is kept.
    reference: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    #: When the teacher recorded it (set by the server).
    recorded_at: str | None = None


class StudentBase(Model):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    roll_number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    language: Language
    needs: Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] = ""
    keyterms: Annotated[list[Term], Field(max_length=50)] = []


class StudentInput(StudentBase):
    #: Joining PIN (audit B1): 4 to 8 digits sets it, "" removes it, absent keeps it.
    pin: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^(\d{4,8})?$")] | None = None
    #: Under 18 (audit C7). Absent keeps the saved value, so a roster import can't clear it.
    minor: bool | None = None
    #: A new consent record; absent keeps the saved one; remove_guardian clears it.
    guardian: GuardianConsent | None = None
    remove_guardian: bool = False


class Student(StudentBase):
    id: str
    created_at: str
    #: The student needs a PIN to join (the PIN itself is never sent back).
    has_pin: bool = False
    minor: bool = False
    guardian: GuardianConsent | None = None


# ── Papers ────────────────────────────────────────────────


class QuestionInput(Model):
    text: Annotated[str, StringConstraints(min_length=1)]
    marks: Annotated[float, Field(ge=0)]
    lang: Language
    terms: Annotated[list[Term], Field(max_length=50)] = []
    words: Annotated[int, Field(gt=0, le=5000)] | None = None
    #: Multiple choice (survey S1): the options, read out as A, B, C…; None for a written answer.
    options: (
        Annotated[
            list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]],
            Field(min_length=2, max_length=8),
        ]
        | None
    ) = None


class PaperDraft(Model):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    subject: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    questions: Annotated[list[QuestionInput], Field(min_length=1, max_length=100)]


class PaperInput(PaperDraft):
    generate_terms: bool = True


class Paper(QuestionPaper):
    created_at: str
    updated_at: str


class PaperImport(Model):
    id: str
    status: Literal["reading", "structuring", "done", "failed"]
    file_name: str
    error: str | None
    draft: PaperDraft | None
    created_at: str


# ── Exams ─────────────────────────────────────────────────


class ExamRules(Model):
    duration_minutes: Annotated[int, Field(ge=1, le=600)]
    extra_time_minutes: Annotated[int, Field(ge=0, le=300)]
    strict_mode: bool
    allow_keyboard: bool
    allow_formulas: bool
    lock_screen: bool
    practice: bool
    #: Survey S11: a human scribe types; each sentence joins the answer only when the student says yes.
    scribe_assist: bool = False


class RulesProfileInput(Model):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
    rules: ExamRules


class RulesProfile(RulesProfileInput):
    id: str
    created_at: str


ExamStatus = Literal["draft", "open", "closed"]


class ExamInput(Model):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    paper_id: str
    rules: ExamRules


class Exam(Model):
    id: str
    title: str
    paper_id: str
    paper_title: str
    join_code: str
    status: ExamStatus
    rules: ExamRules
    created_at: str
    candidates: int
    submitted: int
    #: Days after closing before the candidates' audio is deleted (TASKS 8.1); None keeps it.
    audio_retention_days: Annotated[int, Field(ge=0, le=3650)] | None
    #: When the exam was closed; the retention period counts from here.
    closed_at: str | None


class RetentionRequest(Model):
    audio_retention_days: Annotated[int, Field(ge=0, le=3650)] | None


class DeletionRecord(Model):
    """One deletion of student data, as the teacher sees it (TASKS 8.1, 8.6). Never answer content."""

    id: int
    exam_id: str | None
    exam_title: str | None
    student: str | None
    what: Literal["audio", "student", "exam"]
    reason: Literal["retention", "request"]
    items: Annotated[int, Field(ge=0)]
    bytes: Annotated[int, Field(ge=0)]
    at: str


class RubricItem(Model):
    number: Annotated[int, Field(gt=0)]
    rubric: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)]


class ExamDetail(Exam):
    paper: QuestionPaper
    rubric: list[RubricItem] = []


class RubricInput(Model):
    questions: Annotated[list[RubricItem], Field(max_length=100)]


# ── Invigilator tools (Phase 7) ───────────────────────────


class TimerChange(Model):
    action: Literal["pause", "resume", "extend"]
    minutes: Annotated[int, Field(ge=1, le=180)] | None = None


class TimerEvent(Model):
    at: str
    action: Literal["pause", "resume", "extend"]
    minutes: int | None = None


class AnnouncementInput(Model):
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class Announcement(Model):
    id: int
    text: str
    created_at: str


class Pulse(Model):
    """What the exam page asks for every few seconds: the clock, a pause, and new announcements."""

    server_time: str
    deadline: str
    paused: bool
    submitted_at: str | None
    exam_status: str
    announcements: list[Announcement]
    #: Minutes the invigilator has added in all. The page announces a change in this, not a later deadline:
    #: starting the clock (audit B2) also moves the deadline, and that isn't extra time.
    extended_minutes: int = 0


class RosterImportRequest(Model):
    csv: Annotated[str, StringConstraints(max_length=200_000)]
    #: False: only check and preview. True: add the rows that are fine.
    commit: bool = False


class RosterRow(Model):
    line: int
    name: str
    roll_number: str
    language: str
    needs: str
    status: Literal["new", "exists", "error"]
    error: str | None = None


class RosterImport(Model):
    rows: list[RosterRow]
    created: int


class MarkSuggestion(Model):
    number: int
    marks: float
    out_of: float
    reason: str


class MarkingSuggestions(Model):
    suggestions: list[MarkSuggestion]


class MarkInput(Model):
    number: Annotated[int, Field(gt=0)]
    marks: Annotated[float, Field(ge=0)]
    reason: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] = ""
    #: The AI's suggestion the teacher saw, kept for the record; None if marked by hand.
    suggested: float | None = None


class MarksInput(Model):
    marks: Annotated[list[MarkInput], Field(max_length=100)]


class QuestionMark(MarkInput):
    out_of: float


class StatusRequest(Model):
    status: ExamStatus


# ── Candidates ────────────────────────────────────────────


class JoinRequest(Model):
    join_code: Annotated[str, StringConstraints(strip_whitespace=True, to_upper=True, min_length=4, max_length=12)]
    roll_number: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
    #: Only for students whose teacher set a joining PIN (audit B1).
    pin: Annotated[str, StringConstraints(strip_whitespace=True, max_length=8)] | None = None


class CandidateExam(Model):
    id: str
    title: str
    rules: ExamRules
    status: ExamStatus


class CandidateStudent(Model):
    name: str
    roll_number: str
    language: Language
    keyterms: list[str]


VoiceConsent = Literal["accepted", "declined"]


#: Sarvam bulbul:v3 voices, checked against the live API (28 Nov 2026). Same list as TTS_SPEAKERS in the contracts.
TTS_SPEAKERS = (
    "shubh", "aditya", "ritu", "priya", "neha", "rahul", "pooja", "rohan", "simran", "kavya", "amit", "dev", "ishita",
    "shreya", "ratan", "varun", "manan", "sumit", "roopa", "kabir", "aayan", "ashutosh", "advait", "anand", "tanya",
    "tarun", "sunny", "mani", "gokul", "vijay", "shruti", "suhani", "mohit", "kavitha", "rehan", "soham", "rupali",
)  # fmt: skip
TtsSpeaker = Literal[TTS_SPEAKERS]  # type: ignore[valid-type]
#: Sarvam's allowed pace range for bulbul:v3.
Pace = Annotated[float, Field(ge=0.5, le=2.0)]


class SpeechSettings(Model):
    """How the exam speaks to this student (TASKS 4.5); saved on the student."""

    pace: Pace = 1.0
    #: None: the server's default voice.
    speaker: TtsSpeaker | None = None  # type: ignore[valid-type]
    verbosity: Literal["brief", "normal", "detailed"] = "normal"


class VoiceSetup(Model):
    """What the exam page needs to run the consent screen and the enrolment recording."""

    #: False while the voiceprint model is off or still loading: the exam then skips voice set-up.
    available: bool
    consent: VoiceConsent | None
    enrolled: bool
    consent_version: str
    #: Under 18 without a guardian's consent to a voiceprint: voice set-up is skipped (audit C7).
    guardian_needed: bool = False


class SttPreview(Model):
    """Audit B4: what recognition hears so far in the sentence being spoken. Shown, never stored or written."""

    text: str


class CorrectionRequest(Model):
    """Audit C9: a word the student corrected. heard: what recognition wrote ("" when the word was spelled out);
    meant: the student's word."""

    heard: Annotated[str, StringConstraints(strip_whitespace=True, max_length=64)] = ""
    meant: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class CorrectionLearned(Model):
    #: The word joined the student's voice profile (recognition favours it from now on).
    added: bool


class PhraseCheck(Model):
    """One subject word said by the student before the exam (audit C6)."""

    term: str
    #: What speech recognition heard, without any hints.
    heard: str
    #: Recognition got the word right on its own.
    matched: bool
    #: It didn't, so the word was added to the student's voice profile (recognition favours it from now on).
    added: bool


class VoiceConsentRequest(Model):
    accepted: bool
    version: Annotated[str, StringConstraints(max_length=32)]


class VoiceEnrolment(Model):
    speech_seconds: float
    enrolled: bool


class ClockStart(Model):
    """The exam time began (audit B2): the new deadline, and when the clock started."""

    deadline: str
    clock_started_at: str | None


class CandidateSession(Model):
    session_id: str
    exam: CandidateExam
    paper: QuestionPaper
    student: CandidateStudent
    started_at: str
    deadline: str
    server_time: str
    submitted_at: str | None
    paused: bool = False
    document: AnswerDocument | None
    chain: list[WitnessRecord]
    voice: VoiceSetup
    speech: SpeechSettings
    #: AES-256 key (base64url) for the browser's IndexedDB copy (TASKS 8.3), derived from the session's data key.
    local_key: str
    #: When the exam time started (the student pressed Start or first wrote); None before. The page shows the
    #: questions only after this, so nobody reads the paper before the clock runs.
    clock_started_at: str | None = None


class CandidateStatus(Model):
    session_id: str
    student_name: str
    roll_number: str
    state: Literal["writing", "submitted", "time_over"]
    paused: bool = False
    submitted_by: str | None = None
    questions_answered: int
    words: int
    entries: int
    integrity_events: int
    last_activity_at: str | None
    started_at: str
    deadline: str
    verified: bool | None
    #: Clips flagged "check voice" or "possible recording" so far.
    voice_warnings: int
    #: Times the exam was opened; each join signs the previous device out (more than 1: reopened elsewhere).
    joins: int = 1
    #: When the exam page last checked in (every 5 s while open) (audit B3).
    last_seen_at: str | None = None
    #: Changes and recordings the page had not yet got to the server at its last check-in.
    unsynced: int = 0


class LiveSnapshot(Model):
    type: Literal["snapshot"] = "snapshot"
    candidates: list[CandidateStatus]


class LiveCandidate(Model):
    type: Literal["candidate"] = "candidate"
    candidate: CandidateStatus


class AudioInfo(Model):
    audio_hash: str
    bytes: int
    #: The recording was deleted under the exam's retention setting (TASKS 8.1).
    deleted_at: str | None


class ReviewExam(Model):
    id: str
    title: str
    rules: ExamRules


class VoiceProfile(Model):
    consent: VoiceConsent | None
    consent_at: str | None
    enrolled_at: str | None
    #: Seconds of speech in the enrolment recording.
    enrol_seconds: float | None
    #: Anti-spoofing score of the enrolment recording itself.
    enrol_spoof_score: float | None
    warnings: int
    match_threshold: float
    spoof_threshold: float
    second_voice_threshold: float = 0.5


class FeedbackRequest(Model):
    """After submitting (survey S10): how it went, 1 to 5, and anything that went wrong."""

    rating: Annotated[int, Field(ge=1, le=5)] | None = None
    comment: Annotated[str, StringConstraints(strip_whitespace=True, max_length=2000)] = ""


class Feedback(Model):
    rating: int | None
    comment: str
    at: str


class SessionReview(Model):
    session_id: str
    exam: ReviewExam
    student: Student
    paper: QuestionPaper
    started_at: str
    deadline: str
    submitted_at: str | None
    document: AnswerDocument | None
    verify: VerifyResult | None
    records: list[WitnessRecord]
    audio: list[AudioInfo]
    voice_profile: VoiceProfile
    sealed: "SealedSubmission | None" = None
    paused: bool = False
    submitted_by: str | None = None
    timer_log: list[TimerEvent] = []
    marks: list[QuestionMark] = []
    rubric: list[RubricItem] = []
    #: The student's rating and complaint after submitting (survey S10).
    feedback: Feedback | None = None


class SnapshotRequest(Model):
    document: AnswerDocument


class SubmitRequest(Model):
    document: AnswerDocument
    chain: list[LogEntry]


class SubmissionSeal(Model):
    """What a signed answer sheet says (TASKS 6.2): who, when, and hashes. Never answer text."""

    type: Literal["lekhak.submission"]
    v: int
    key_id: str
    session_id: str
    exam: str
    roll_number: str
    submitted_at: str
    #: SHA-256 of the canonical JSON of the submitted answer document.
    document_hash: Hash
    #: entryHash of the last witnessed log entry, and how many there were.
    chain_head: Hash
    entries: int
    #: Words in each question's answer, in question order, to compare with the printed sheet.
    words: list[int]


class SealedSubmission(Model):
    seal: SubmissionSeal
    signature: str
    #: What the QR code carries: base64url(canonical JSON of the seal) + "." + signature.
    payload: str


class BoxResult(Model):
    """One submitted answer in an exam-box bundle (audit B8)."""

    name: str
    roll_number: str
    submitted_at: str
    submitted_by: str | None = None
    #: The exam box's own verification at submission (its witness log stays on the box).
    verified: bool | None = None
    #: The signed seal, as printed in the QR code.
    payload: str
    document: AnswerDocument


class ExamBoxBundle(Model):
    """Audit B8: a hall server's ("exam box") signed results, to carry to the school's server."""

    format: Literal["lekhak-exam-box/1"]
    exported_at: str
    key_id: str
    #: The exam box's Ed25519 public key, base64url.
    public_key: str
    exam_title: str
    rules: "ExamRules"
    paper: QuestionPaper
    results: Annotated[list[BoxResult], Field(max_length=2000)]


class BoxImportRequest(Model):
    bundle: ExamBoxBundle
    #: Read off the exam box's screen: the trust anchor for its signatures.
    expected_key_id: Annotated[str, StringConstraints(strip_whitespace=True, min_length=4, max_length=64)]


class BoxImportSummary(Model):
    id: str
    exam_title: str
    key_id: str
    imported_at: str
    exported_at: str
    results: int


class BoxImportDetail(BoxImportSummary):
    paper: QuestionPaper
    rows: list[BoxResult]


class SubmitResponse(Model):
    submitted_at: str | None
    sealed: SealedSubmission | None = None


class RetiredKey(Model):
    key_id: str
    public_key: str


class PublicKey(Model):
    algorithm: Literal["Ed25519"]
    key_id: str
    #: The raw 32-byte public key, base64url.
    public_key: str
    #: Keys used before a rotation: sheets printed with them still verify (audit B7).
    previous: list[RetiredKey] = []


class SealCheckRequest(Model):
    #: The QR code's text: the payload, or the whole /verify#payload link.
    payload: Annotated[str, StringConstraints(min_length=1, max_length=4000)]


class SealCheck(Model):
    """The public verify page's answer (TASKS 6.4)."""

    valid: bool
    reason: str | None
    seal: SubmissionSeal | None
    #: Does this server's own record of the session have the same submitted answer?
    on_record: Literal["match", "mismatch", "unknown"]


class AudioReceipt(Model):
    audio_hash: str


# ── AI helpers ────────────────────────────────────────────


class SentenceText(Model):
    id: str
    text: str


class CommandRequest(Model):
    text: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    sentences: Annotated[list[SentenceText], Field(max_length=400)]
    question_number: Annotated[int, Field(gt=0)]
    question_count: Annotated[int, Field(gt=0)]


class CommandOutcome(Model):
    action: EditAction | None
    say: str | None


class FormulaRequest(Model):
    spoken: Annotated[str, StringConstraints(min_length=1, max_length=500)]
    #: The spoken command the formula came from; its words must contain the maths words.
    transcript_id: Annotated[str, StringConstraints(max_length=64)] | None = None


class FormulaResult(Model):
    latex: str
    read_back: str


class UnsureRequest(Model):
    question: str
    sentences: Annotated[list[SentenceText], Field(max_length=400)]


class UnsureWord(Model):
    sentence_id: str
    word: str
    reason: str


class UnsureResult(Model):
    words: list[UnsureWord]


class CleanupRequest(Model):
    text: Annotated[str, StringConstraints(min_length=1, max_length=8000)]
    language: Language


class CleanupResult(Model):
    text: str


class SpeechRequest(Model):
    text: Annotated[str, StringConstraints(min_length=1, max_length=2500)]
    language: Language
    pace: Pace | None = None
    speaker: TtsSpeaker | None = None  # type: ignore[valid-type]


# ── Lesson mode ──


class LessonSection(Model):
    heading: str
    text: str


class LessonInput(Model):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    subject: Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)] = ""
    language: Language
    #: Plain text; lines starting with # are section headings, otherwise each paragraph is a section.
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100_000)]


class Lesson(Model):
    id: str
    title: str
    subject: str
    language: Language
    text: str
    share_code: str | None
    sections: list[LessonSection]
    question_count: int
    created_at: str
    updated_at: str


class LessonShareRequest(Model):
    shared: bool


class PublicLesson(Model):
    """What a student gets with the lesson code: the lesson, already split into sections."""

    code: str
    title: str
    subject: str
    #: The language the sections are in: the student's choice when translated, else the teacher's.
    language: Language
    #: The language the teacher wrote the lesson in.
    source_language: Language
    #: True when the sections are a machine translation of the teacher's lesson.
    translated: bool
    sections: list[LessonSection]


class LessonAskRequest(Model):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    #: The section the student is on (0-based), so "this section" means something.
    section: Annotated[int, Field(ge=0)] = 0
    #: The language the student listens in; answers come in it, from the lesson translated into it.
    language: Language | None = None


class LessonAnswer(Model):
    answer: str
    #: False when the lesson doesn't contain the answer (the AI says so instead of guessing).
    covered: bool


class LessonQuestion(Model):
    question: str
    section: int
    covered: bool
    created_at: str


class LessonQuizRequest(Model):
    #: The section to be quizzed on (0-based); None: the whole lesson.
    section: Annotated[int, Field(ge=0)] | None = None
    #: The language the student listens in: questions come from the lesson in that language.
    language: Language | None = None
    count: Annotated[int, Field(ge=1, le=5)] = 3


class QuizQuestion(Model):
    question: str
    #: The short expected answer.
    answer: str
    #: The lesson sentence the question comes from (checked to be in the lesson); read after each answer.
    quote: str
    #: The section the quote is in (0-based).
    section: int


class LessonQuiz(Model):
    questions: list[QuizQuestion]


class QuizCheckRequest(Model):
    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    expected: Annotated[str, StringConstraints(strip_whitespace=True, max_length=500)]
    quote: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)]
    #: What the student said (or typed) as the answer.
    said: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)]
    section: Annotated[int, Field(ge=0)] = 0
    language: Language | None = None


QuizVerdictKind = Literal["right", "partly", "wrong"]


class QuizVerdict(Model):
    verdict: QuizVerdictKind
    #: One short sentence about the answer (may be empty); Lekhak adds the verdict and the lesson sentence.
    feedback: str


class LessonQuizStat(Model):
    """How a class did on one section's quiz questions; no names are kept."""

    section: int
    answered: int
    right: int
    partly: int


class Ok(Model):
    ok: bool = True


class ModelInfo(Model):
    status: Literal["disabled", "unavailable", "loading", "ready", "failed"]
    error: str | None
    description: str


class Health(Model):
    ok: bool
    sarvam: bool
    backend: str
    models: dict[str, ModelInfo]
