"""Every AI feature, each held to a JSON schema and then checked by code.

The AI may interpret what the student said, but it can never add words they didn't say.
"""

import asyncio
import random
import re
import unicodedata
from typing import TYPE_CHECKING, Literal

from pydantic import BaseModel, TypeAdapter

from ..schemas import (
    LANGUAGE_NAMES,
    LANGUAGES,
    CommandOutcome,
    CommandRequest,
    EditAction,
    FormulaResult,
    LessonAnswer,
    LessonSection,
    PaperDraft,
    QuestionInput,
    QuizQuestion,
    QuizVerdict,
    SentenceText,
    UnsureWord,
)
from .hashing import normalize_text
from .sarvam import Sarvam, SarvamError

if TYPE_CHECKING:
    from ..ml.manager import ModelManager

ACTIONS = (
    "delete", "replace", "spell", "write_formula", "new_paragraph", "undo", "read", "read_question",
    "go_to_question", "next_question", "previous_question", "where_am_i", "time_left", "check_unsure", "help",
    "submit", "confirm", "cancel", "go_to_sentence", "go_to_paragraph", "go_to", "read_from_here",
    "insert_after_this", "move_sentence", "set_voice", "word_count", "read_all_questions", "rewrite", "read_flagged", "skim", "choose", "unanswered", "explore_formula", "unknown",
)  # fmt: skip
PLACES = ("start", "end", "next", "previous")
VOICE_CHANGES = ("faster", "slower", "reset_speed", "next_voice", "brief", "normal", "detailed")

_EDIT_ACTION = TypeAdapter(EditAction)


def _nullable(kind: str) -> dict:
    return {"type": [kind, "null"]}


COMMAND_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": [
        "action",
        "target",
        "find",
        "replaceWith",
        "letters",
        "spoken",
        "number",
        "paragraph",
        "place",
        "direction",
        "change",
        "say",
    ],  # fmt: skip
    "properties": {
        "action": {"type": "string", "enum": list(ACTIONS)},
        "target": {"type": ["string", "null"], "enum": ["sentence", "paragraph", "answer", None]},
        "find": _nullable("string"),
        "replaceWith": _nullable("string"),
        "letters": _nullable("string"),
        "spoken": _nullable("string"),
        "number": _nullable("integer"),
        "paragraph": _nullable("integer"),
        "place": {"type": ["string", "null"], "enum": [*PLACES, None]},
        "direction": {"type": ["string", "null"], "enum": ["up", "down", None]},
        "change": {"type": ["string", "null"], "enum": [*VOICE_CHANGES, None]},
        "say": _nullable("string"),
    },
}


class _CommandJson(BaseModel):
    action: Literal[ACTIONS]  # type: ignore[valid-type]
    target: Literal["sentence", "paragraph", "answer"] | None
    find: str | None
    replaceWith: str | None  # noqa: N815 - mirrors the AI's JSON keys
    letters: str | None
    spoken: str | None
    number: int | None
    paragraph: int | None = None
    place: Literal[PLACES] | None = None  # type: ignore[valid-type]
    direction: Literal["up", "down"] | None = None
    change: Literal[VOICE_CHANGES] | None = None  # type: ignore[valid-type]
    say: str | None


# ── Text helpers (code, not AI) ───────────────────────────


def _is_word_char(c: str) -> bool:
    return unicodedata.category(c)[0] in "LNM"


def words(text: str) -> list[str]:
    """Lower-cased words: runs of letters, digits and combining marks (so Devanagari stays whole)."""
    out: list[str] = []
    current: list[str] = []
    for c in normalize_text(text).lower():
        if _is_word_char(c):
            current.append(c)
        elif current:
            out.append("".join(current))
            current = []
    if current:
        out.append("".join(current))
    return out


def edit_distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, row[0] = row[0], i
        for j in range(1, len(b) + 1):
            prev, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] != b[j - 1]))
    return row[len(b)]


def comes_from_speech(candidate: str, spoken: str) -> bool:
    """True if every word in `candidate` is a word the student actually said, exactly (case aside).

    No spelling tolerance: if the AI "corrects" a word the student said ("Baber" → "Babur", or a misspelling
    in a strict-mode language paper), the answer would hold words nobody said, and attestation would rightly
    flag it. Sound-alike matching applies only to the words being *found* (closest_phrase), never to new text.
    """
    from .attest import from_speech

    return bool(words(candidate)) and from_speech(candidate, [spoken])


def sound_key(word: str) -> str:
    """Rough sound-alike key for misheard words: g/k, b/p, d/t merge; vowels after the first drop. "Agba" → "akp"."""
    w = re.sub(r"[^a-z]", "", unicodedata.normalize("NFKD", word.lower()))
    if not w:
        return ""
    for pattern, repl in (
        (r"ph", "f"),
        (r"(sh|ch|zh)", "s"),
        (r"[gqc]", "k"),
        (r"b", "p"),
        (r"d", "t"),
        (r"w", "v"),
        (r"[zjx]", "s"),
        (r"h", ""),
    ):
        w = re.sub(pattern, repl, w)
    if not w:
        return ""
    return re.sub(r"(.)\1+", r"\1", w[0] + re.sub(r"[aeiouy]", "", w[1:]))


def _trim_token(token: str) -> str:
    start, end = 0, len(token)
    while start < end and not _is_word_char(token[start]):
        start += 1
    while end > start and not _is_word_char(token[end - 1]):
        end -= 1
    return token[start:end]


def closest_phrase(misheard: str, sentences: list[SentenceText]) -> str | None:
    """The phrase in the answer that best matches a misheard one, by sound and spelling, exactly as written."""
    target = misheard.split()
    if not target or len(target) > 5:
        return None
    target_key = " ".join(sound_key(t) for t in target)
    target_lower = " ".join(target).lower()
    best: tuple[str, float] | None = None
    for sentence in sentences:
        tokens = [t for t in (_trim_token(x) for x in sentence.text.split()) if t]
        for i in range(len(tokens) - len(target) + 1):
            window = tokens[i : i + len(target)]
            phrase = " ".join(window)
            key = " ".join(sound_key(t) for t in window)
            sound_distance = edit_distance(key, target_key) / max(1, max(len(key), len(target_key)))
            spell_distance = edit_distance(phrase.lower(), target_lower) / max(len(phrase), len(target_lower))
            same_start = bool(key) and bool(target_key) and key[0] == target_key[0]
            score = min(sound_distance, spell_distance) + (0 if same_start else 0.3)
            if score <= 0.4 and (best is None or score < best[1]):
                best = (phrase, score)
    return best[0] if best else None


def repair_latex(latex: str) -> str:
    """Restore LaTeX commands that JSON turned into control characters (\\r, \\t, \\f, \\b, \\v, \\n)."""
    for char, command in (("\r", "\\r"), ("\t", "\\t"), ("\f", "\\f"), ("\b", "\\b"), ("\v", "\\v"), ("\n", "\\n")):
        latex = latex.replace(char, command)
    return latex.strip()


_QUESTION_PREFIX = re.compile(r"^(?:q(?:uestion)?\.?\s*\d+[a-z]?|प्रश्न\s*\d+|\d+)\s*[.):-]?\s*", re.IGNORECASE)
_MARKS_SUFFIX = re.compile(r"\s*[(\[]\s*\d+(?:\.\d+)?\s*(?:marks?|m|अंक)\s*[)\]]\s*$", re.IGNORECASE)


def clean_question_text(text: str) -> str:
    """ "Q1. What is X? (3 marks)" → "What is X?": numbering and marks have their own fields."""
    return _MARKS_SUFFIX.sub("", _QUESTION_PREFIX.sub("", text.strip())).strip()


def usable_formula(latex: str, spoken: str) -> bool:
    """False for an empty or placeholder answer ("...", "…") and for the spoken words copied back as they are."""
    if not re.sub(r"[\s.…]|\\ldots|\\dots|\\cdots", "", latex):
        return False
    words = " ".join(spoken.lower().split())
    return not (len(words.split()) > 1 and " ".join(latex.lower().split()) == words)


# ── AI features ───────────────────────────────────────────


class _Formula(BaseModel):
    latex: str
    readBack: str  # noqa: N815


class _Unsure(BaseModel):
    words: list[UnsureWord]


class _Terms(BaseModel):
    terms: list[str]


class _PaperQuestion(BaseModel):
    text: str
    marks: float
    lang: Literal[LANGUAGES]  # type: ignore[valid-type]


class _Paper(BaseModel):
    title: str
    subject: str
    questions: list[_PaperQuestion]


class _Cleanup(BaseModel):
    text: str


class _LessonReply(BaseModel):
    quote: str
    answer: str


class _QuizItem(BaseModel):
    question: str
    answer: str


class _Check(BaseModel):
    verdict: Literal["right", "partly", "wrong"]
    feedback: str


def _position(number: int | None) -> str:
    """An EditTarget ref: a 1-based position, or the sentence or paragraph at the cursor."""
    return str(number) if number and number > 0 else "this"


OFFLINE_COMMANDS = "I can't reach the language service, so I only understand the usual commands. Say help to hear them."


class Ai:
    def __init__(self, sarvam: Sarvam, ml: "ModelManager | None" = None):
        self.sarvam = sarvam
        self.ml = ml

    async def interpret_command(self, req: CommandRequest) -> CommandOutcome:
        """Fallback when fixed rules don't understand a command: first by meaning (any language, offline,
        TASKS 5.5), then the language model, which also resolves misheard words in a replace."""
        matcher = self.ml.get("commands") if self.ml else None
        if matcher is not None:
            fields = await self.ml.run(matcher.understand, req.text)
            if fields is not None:
                return CommandOutcome(action=_EDIT_ACTION.validate_python({"type": "action", **fields}), say=None)
        try:
            return await self._interpret_with_llm(req)
        except SarvamError as err:
            if err.code in ("unreachable", "not_configured", "timeout") or err.status >= 500:
                return CommandOutcome(action=None, say=OFFLINE_COMMANDS)
            raise

    async def _interpret_with_llm(self, req: CommandRequest) -> CommandOutcome:
        answer = "\n".join(f"[{s.id}] {s.text}" for s in req.sentences) or "(empty)"
        system = " ".join(
            [
                "You turn a spoken exam command into one structured action for a voice scribe used by students who cannot write.",
                "The command was transcribed by speech recognition and may contain misheard words. Commands may be in English, Hindi or Marathi.",
                "Actions: delete (target sentence|paragraph; number: which one, or null for the one at the cursor), replace (find, replaceWith),",
                "spell (letters: the word spelled out, joined), write_formula (spoken: the maths as said), new_paragraph, undo,",
                "read (target sentence|paragraph|answer; number: which one, or null for the one at the cursor), read_question,",
                "go_to_question (number), next_question, previous_question, where_am_i, time_left, check_unsure, help, submit,",
                "word_count (how many words have I written), read_all_questions (read every question on the paper),",
                "rewrite (number: the sentence to say again; null for the one at the cursor), read_flagged (read the words that may be misheard),",
                "skim (the start of each sentence with its number), choose (multiple choice; number: 1 for option A, 2 for B…),",
                "unanswered (which questions have no answer yet), explore_formula (go through a formula part by part),",
                "confirm (yes), cancel (no). Moving within the answer: go_to_sentence (number; paragraph if named),",
                "go_to_paragraph (number), go_to (place: start|end|next|previous sentence), read_from_here, insert_after_this,",
                "move_sentence (direction up|down). Voice: set_voice (change: faster|slower|reset_speed|next_voice|brief|normal|detailed).",
                'Use "unknown" if the command is unclear, with a short question in "say".',
                'Rules: NEVER write answer content. For replace, "find" must be copied EXACTLY from the answer below, character for character.',
                'The command\'s words may be misheard (for example the student said "Akbar" but it was transcribed as "Agba"), so choose the',
                'words IN THE ANSWER that sound most like what was said — never copy a word that is not in the answer; "replaceWith" must be',
                "the student's own replacement words. Set unused fields to null.",
            ]
        )
        user = f'Question {req.question_number} of {req.question_count}.\nCurrent answer:\n{answer}\n\nSpoken command: "{req.text}"'
        result = await self.sarvam.chat_json(
            "edit_command",
            COMMAND_SCHEMA,
            [{"role": "system", "content": system}, {"role": "user", "content": user}],
            _CommandJson,
            600,
        )

        def reject(say: str) -> CommandOutcome:
            return CommandOutcome(action=None, say=say)

        def action(**fields) -> CommandOutcome:
            return CommandOutcome(action=_EDIT_ACTION.validate_python({"type": "action", **fields}), say=None)

        match result.action:
            case "unknown":
                return reject(result.say or f"Sorry, I didn't understand: {req.text}")
            case "replace":
                find = (result.find or "").strip()
                replace_with = (result.replaceWith or "").strip()

                def in_answer(phrase: str) -> bool:
                    return any(phrase.lower() in s.text.lower() for s in req.sentences)

                # The model sometimes copies the misheard word; resolve it to what is really in the answer.
                if find and not in_answer(find):
                    find = closest_phrase(find, req.sentences) or ""
                if not find or not in_answer(find):
                    return reject(
                        "I couldn't find those words in your answer. Try spelling the word, or say the whole sentence again."
                    )
                if not replace_with or not comes_from_speech(replace_with, req.text):
                    return reject("Please say the replacement words again.")
                return action(action="replace", find=find, replaceWith=replace_with)
            case "spell":
                letters = "".join(c for c in (result.letters or "") if _is_word_char(c))
                if not letters or len(letters) > 40:
                    return reject("Please spell the word again, letter by letter.")
                return action(action="spell", letters=letters)
            case "write_formula":
                spoken = (result.spoken or "").strip()
                if not spoken or not comes_from_speech(spoken, req.text):
                    return reject("Please say the formula again.")
                return action(action="write_formula", spoken=spoken)
            case "choose":
                if not result.number or not 1 <= result.number <= 8:
                    return reject("Which option? Say answer and the letter, for example answer B.")
                return action(action="choose", option=chr(64 + result.number))
            case "rewrite":
                return action(action="rewrite", target={"kind": "sentence", "ref": _position(result.number)})
            case "delete":
                kind = "paragraph" if result.target == "paragraph" else "sentence"
                return action(action="delete", target={"kind": kind, "ref": _position(result.number)})
            case "read":
                target = (
                    {"kind": "answer"}
                    if result.target in (None, "answer")
                    else {"kind": result.target, "ref": _position(result.number)}
                )
                return action(action="read", target=target)
            case "go_to_sentence" | "go_to_paragraph":
                if not result.number or result.number < 1:
                    return reject("Which number?")
                extra = (
                    {"paragraph": result.paragraph} if result.action == "go_to_sentence" and result.paragraph else {}
                )
                return action(action=result.action, number=result.number, **extra)
            case "go_to":
                if not result.place:
                    return reject("Where should I go: start, end, next or previous?")
                return action(action="go_to", place=result.place)
            case "move_sentence":
                if not result.direction:
                    return reject("Move the sentence up or down?")
                return action(action="move_sentence", direction=result.direction)
            case "set_voice":
                if not result.change:
                    return reject("Say faster, slower, change voice, brief or detailed.")
                return action(action="set_voice", change=result.change)
            case "go_to_question":
                if not result.number or not 1 <= result.number <= req.question_count:
                    return reject("Which question number?")
                return action(action="go_to_question", number=result.number)
            case other:
                return action(action=other)

    async def formula(self, spoken: str) -> FormulaResult:
        """Spoken maths → LaTeX, plus a plain-words read-back so the student can confirm it.

        Live, the model sometimes answered with the placeholder "..." in both fields, or copied the spoken
        words back unchanged; the student then heard "point point point". One firmer retry, then a refusal.
        """
        system = (
            "Convert spoken mathematics into LaTeX exactly as said, without solving, simplifying or adding anything. "
            'Return "latex" (no $ delimiters) and "readBack": the formula read aloud in plain English words, so a blind student can check it.'
        )
        for attempt in range(2):
            if attempt:
                system += (
                    ' Your last answer was not LaTeX. Write the real formula, for example "half of m v squared" → '
                    '"\\frac{1}{2} m v^2". Never answer "..." or repeat the words.'
                )
            result = await self.sarvam.chat_json(
                "formula",
                {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["latex", "readBack"],
                    "properties": {"latex": {"type": "string"}, "readBack": {"type": "string"}},
                },
                [{"role": "system", "content": system}, {"role": "user", "content": spoken}],
                _Formula,
                400,
            )
            latex = repair_latex(result.latex)[:500]
            if usable_formula(latex, spoken):
                return FormulaResult(latex=latex, read_back=result.readBack[:500])
        raise SarvamError("I could not write that formula. Please say it again.", 502, "bad_ai_output")

    async def unsure_words(self, question: str, sentences: list[SentenceText]) -> list[UnsureWord]:
        """Words speech recognition probably got wrong. The student checks each one."""
        if not sentences:
            return []
        item = {
            "type": "object",
            "additionalProperties": False,
            "required": ["sentenceId", "word", "reason"],
            "properties": {"sentenceId": {"type": "string"}, "word": {"type": "string"}, "reason": {"type": "string"}},
        }
        result = await self.sarvam.chat_json(
            "unsure_words",
            {
                "type": "object",
                "additionalProperties": False,
                "required": ["words"],
                "properties": {"words": {"type": "array", "items": item}},
            },
            [
                {
                    "role": "system",
                    "content": "A student dictated an exam answer and speech recognition transcribed it. List up to 8 words that were most likely "
                    "MISHEARD (wrong names, wrong subject terms, words that do not fit). Do not judge whether the answer is correct, and do not "
                    'suggest content. Copy each word exactly as it appears. "reason" is a few words, e.g. "unusual name here".',
                },
                {
                    "role": "user",
                    "content": f"Question: {question}\nAnswer:\n" + "\n".join(f"[{s.id}] {s.text}" for s in sentences),
                },
            ],
            _Unsure,
            800,
        )
        by_id = {s.id: s.text.lower() for s in sentences}
        return [w for w in result.words if w.word.lower() in by_id.get(w.sentence_id, "")][:8]

    async def terms_for(self, question: str, subject: str, language: str) -> list[str]:
        """Subject vocabulary that helps speech recognition for one question."""
        schema = {
            "type": "object",
            "additionalProperties": False,
            "required": ["terms"],
            # maxItems stops the model's runaway lists ("Ambedkar", "Ambedkar", … until max_tokens), which cut the
            # JSON off and lost every term: 3 in 10 answers without it, none in our test with it.
            "properties": {"terms": {"type": "array", "items": {"type": "string"}, "maxItems": 15}},
        }
        system = (
            "List up to 15 specific words or short phrases (names, technical terms, places) a student is likely to SAY when "
            "answering this exam question. These tune speech recognition. Include the spelling in the question's script and, for "
            "Indian-language questions, common English terms too. No generic words."
        )
        user = (
            f"Subject: {subject or 'unknown'}\nLanguage: {LANGUAGE_NAMES.get(language, language)}\nQuestion: {question}"
        )
        # The model occasionally answers with an empty list (even at temperature 0); one firmer retry fixes it.
        for nudge in ("", "\nReturn at least 5 terms."):
            result = await self.sarvam.chat_json(
                "terms",
                schema,
                [{"role": "system", "content": system + nudge}, {"role": "user", "content": user}],
                _Terms,
                800,
            )
            terms = list(dict.fromkeys(t.strip() for t in result.terms if t.strip() and len(t.strip()) <= 64))[:15]
            if terms:
                return terms
        return []

    async def structure_paper(self, text: str) -> PaperDraft:
        """Text read from a scanned paper → editable questions."""
        question = {
            "type": "object",
            "additionalProperties": False,
            "required": ["text", "marks", "lang"],
            "properties": {
                "text": {"type": "string"},
                "marks": {"type": "number"},
                "lang": {"type": "string", "enum": list(LANGUAGES)},
            },
        }
        result = await self.sarvam.chat_json(
            "question_paper",
            {
                "type": "object",
                "additionalProperties": False,
                "required": ["title", "subject", "questions"],
                "properties": {
                    "title": {"type": "string"},
                    "subject": {"type": "string"},
                    "questions": {"type": "array", "items": question},
                },
            },
            [
                {
                    "role": "system",
                    "content": "Extract the exam questions from this text, read from a scanned question paper. Keep each question's wording "
                    "exactly, in its original language and script. Merge sub-parts into one question only if they share a single mark total. "
                    "Use 0 marks when none are shown. Ignore instructions, headers and page numbers. Give a short title and the subject.",
                },
                {"role": "user", "content": text[:30_000]},
            ],
            _Paper,
            4000,
        )
        questions = [
            QuestionInput(text=cleaned, marks=max(0.0, q.marks), lang=q.lang, terms=[])
            for q in result.questions
            if (cleaned := clean_question_text(q.text))
        ]
        if not questions:
            raise ValueError("No questions were found in this file.")
        return PaperDraft(
            title=result.title.strip() or "Imported paper", subject=result.subject.strip(), questions=questions
        )

    async def cleanup(self, text: str, language: str) -> str:
        """Study mode only (never in exams): tidy dictated notes without changing their meaning.

        A short instruction got the notes back word for word (seen live, English and Hindi); a copy-editor
        role with one worked example tidies them. An empty reply keeps the student's notes.
        """
        lang = LANGUAGE_NAMES.get(language, language)
        result = await self.sarvam.chat_json(
            "cleanup",
            {
                "type": "object",
                "additionalProperties": False,
                "required": ["text"],
                "properties": {"text": {"type": "string"}},
            },
            [
                {
                    "role": "system",
                    "content": f"You are a copy editor for a blind student's dictated study notes in {lang}. Rewrite the notes "
                    "with: sentences split and capitalised, full stops and commas added, filler words (um, uh, so at the start, "
                    "उम) removed, and obvious speech-recognition errors fixed. Keep the student's meaning, words and order; "
                    'add no facts. Example: "um so the heart pumps blood uh it has four chambers" → "The heart pumps blood. '
                    'It has four chambers." Return the rewritten notes as "text".',
                },
                {"role": "user", "content": f"Notes:\n{text}"},
            ],
            _Cleanup,
            3000,
        )
        return result.text.strip() or text

    async def lesson_answer(
        self, title: str, sections: list[LessonSection], current: int, question: str, language: str
    ) -> LessonAnswer:
        """Lesson mode: answer a student's question from the lesson text only, never from general knowledge.

        The model must copy the lesson sentence that answers the question; the server checks that sentence really
        is in the lesson. Without one, the student hears a fixed "not in this lesson" reply, never the model's own
        words (seen live: it answered "Who was Akbar?" from its own knowledge while saying the lesson didn't cover
        it). "Explain this section" has no single answering sentence, so it rewrites only that section, simpler.
        """
        here = sections[current] if sections else LessonSection(heading="", text="")
        if _EXPLAIN.search(question):
            return await self._lesson_explain(here, language)
        parts = []
        for i, sec in enumerate(sections):
            mark = "  <- the student is here" if i == current else ""
            head = f": {sec.heading}" if sec.heading else ""
            parts.append(f"[Section {i + 1}{head}]{mark}\n{sec.text}")
        lesson = "\n\n".join(parts)[:14000]
        lang = LANGUAGE_NAMES.get(language, language)
        # Lesson sentences that share a key word with the question ("Diwan" / "Diwans"): if the model finds no
        # answer but these exist, it is asked once more with them in front of it (seen live: it missed "nobles,
        # called Diwans" when the student was in that very section).
        hints = _sentences_about(question, sections)
        hint = ""
        for attempt in range(2 if hints else 1):
            if attempt:
                hint = " Look again: these lesson sentences mention the question's words: " + " | ".join(hints[:4])
            result = await self.sarvam.chat_json(
                "lesson_answer",
                {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["quote", "answer"],
                    "properties": {"quote": {"type": "string"}, "answer": {"type": "string"}},
                },
                [
                    {
                        "role": "system",
                        "content": "A blind student is listening to the lesson below and asks a question. First copy into "
                        '"quote" the exact sentence from the lesson that answers it, word for word (from the section marked as '
                        'where the student is, for questions about "this section"). A sentence that names or describes something '
                        'answers what it means ("nobles, called Diwans" says what Diwans are). If no sentence in the lesson '
                        'answers it, set quote to an empty string. Then write "answer": one to three short, plain sentences in '
                        f"{lang}, for reading aloud, using only what the lesson says, never your own knowledge. No lists, no "
                        "markdown." + hint,
                    },
                    {"role": "user", "content": f"Lesson: {title}\n\n{lesson}\n\nQuestion: {question}"},
                ],
                _LessonReply,
                500,
            )
            # A quote that isn't really in the lesson ("...", seen live) counts as none: try again with the hints.
            if _in_lesson(result.quote.strip(), sections):
                break
        quote = result.quote.strip()
        if not _in_lesson(quote, sections):
            if hints:
                # The model failed twice (seen live: "..." both times), but a lesson sentence shares the question's
                # key words: read the lesson's own sentence. Nothing outside the lesson can get in this way.
                said = _LESSON_SAYS.get(language[:2], _LESSON_SAYS["en"])
                return LessonAnswer(answer=f"{said} {hints[0]}"[:1500], covered=True)
            return LessonAnswer(answer=_NOT_IN_LESSON.get(language[:2], _NOT_IN_LESSON["en"]), covered=False)
        # The quote is the lesson's own words: if the model wrote nothing else, read the lesson sentence itself.
        return LessonAnswer(answer=(result.answer.strip() or quote)[:1500], covered=True)

    async def _lesson_explain(self, section: LessonSection, language: str) -> LessonAnswer:
        """'Explain this section more simply': the same section in shorter, simpler sentences, adding nothing."""
        lang = LANGUAGE_NAMES.get(language, language)
        result = await self.sarvam.chat_json(
            "lesson_explain",
            {
                "type": "object",
                "additionalProperties": False,
                "required": ["text"],
                "properties": {"text": {"type": "string"}},
            },
            [
                {
                    "role": "system",
                    "content": f"Explain this part of a lesson to a student in simpler {lang}: short sentences and everyday "
                    "words, for reading aloud. Use only what it says; add no new facts. No lists, no markdown. Return it as "
                    '"text".',
                },
                {"role": "user", "content": f"Heading: {section.heading or '(none)'}\nText to explain: {section.text}"},
            ],
            _Cleanup,
            800,
        )
        text = result.text.strip()
        # Seen live: only the heading came back. Too little to be an explanation: read the section itself.
        if len(text) < min(40, len(section.text)) or _plain(text) == _plain(section.heading):
            if not section.text.strip():
                raise SarvamError("I couldn't explain that just now. Please ask again.", 502, "bad_ai_output")
            return LessonAnswer(answer=section.text[:1500], covered=True)
        return LessonAnswer(answer=text[:1500], covered=True)

    async def lesson_quiz(
        self, title: str, sections: list[LessonSection], section: int | None, count: int, language: str
    ) -> list[QuizQuestion]:
        """Lesson mode, "quiz me": short questions on one section (or the whole lesson), each from one lesson sentence.

        The server picks the sentences (ones with facts: numbers and names first, different ones each time) and asks
        the AI for one question per sentence. Asked for several questions at once, it failed 4 times in 5 (broken JSON,
        an empty list, or questions on made-up quotes). An answer must be words of its sentence; when the AI fails, the
        question is the sentence with a gap to fill. So a quiz always works and never tests what the lesson doesn't say.
        """
        chosen = [section] if section is not None else list(range(len(sections)))
        picked = _quiz_sentences(sections, chosen, count)
        lang = LANGUAGE_NAMES.get(language, language)

        async def one(at: int, sentence: str) -> QuizQuestion:
            try:
                result = await self.sarvam.chat_json(
                    "lesson_quiz",
                    {
                        "type": "object",
                        "additionalProperties": False,
                        "required": ["question", "answer"],
                        "properties": {"question": {"type": "string"}, "answer": {"type": "string"}},
                    },
                    [
                        {
                            "role": "system",
                            "content": f"Write one short quiz question in {lang} for a blind student who has just listened "
                            "to a lesson. The answer must be in the sentence given: a name, a year, a place, a cause or what "
                            'something means. Ask about the most important fact, not always the year. Put the answer in "answer": '
                            "a few words copied from the sentence. The question must not contain the answer. It is read aloud: plain words, no markdown, no multiple choice.",
                        },
                        {"role": "user", "content": f"Lesson: {title}\nSentence: {sentence}"},
                    ],
                    _QuizItem,
                    250,
                )
                # Seen live: "Question: After Aurangzeb died…"; the label is dropped.
                question = re.sub(r"^\s*(?:question|q|प्रश्न|सवाल)\s*[:.]\s*", "", result.question, flags=re.I).strip()
                answer = result.answer.strip()
                if (
                    question
                    and _plain(answer)
                    and _from_sentence(answer, sentence)
                    and not _from_sentence(answer, question)
                ):
                    return QuizQuestion(question=question[:500], answer=answer[:300], quote=sentence, section=at)
            except SarvamError:
                pass
            return _gap_question(sentence, at, language)

        return list(await asyncio.gather(*(one(at, sentence) for at, sentence in picked)))

    async def quiz_check(self, question: str, expected: str, quote: str, said: str, language: str) -> QuizVerdict:
        """Is the student's spoken answer right? Judged on meaning (speech recognition slips don't count); if the AI
        can't be reached, by the answer's key words. The feedback adds nothing beyond the lesson sentence."""
        if not _plain(said):
            return QuizVerdict(verdict="wrong", feedback="")
        if _plain(expected) and _plain(expected) in _plain(said):
            return QuizVerdict(verdict="right", feedback="")  # the expected answer, said: no need to ask the AI
        lang = LANGUAGE_NAMES.get(language, language)
        try:
            result = await self.sarvam.chat_json(
                "lesson_quiz_check",
                {
                    "type": "object",
                    "additionalProperties": False,
                    "required": ["verdict", "feedback"],
                    "properties": {
                        "verdict": {"type": "string", "enum": ["right", "partly", "wrong"]},
                        "feedback": {"type": "string"},
                    },
                },
                [
                    {
                        "role": "system",
                        "content": "A blind student answered a quiz question about a lesson by voice; speech recognition wrote "
                        "it down, so ignore spelling and obvious mishearings and judge the meaning. Compare it with the lesson "
                        'sentence and the expected answer. "verdict": "right" if it means the same as the answer, in any words '
                        '("not strong" for "weak", "Plassey" for "the Battle of Plassey"); "partly" if it gives only part of '
                        'it; "wrong" otherwise, including "I don\'t know". "feedback": empty if right; otherwise at most one '
                        f"short, kind sentence in {lang} saying what was missing or mixed up. Don't repeat the lesson sentence "
                        "(it is read out after your feedback) and add nothing it doesn't say. No markdown.",
                    },
                    {
                        "role": "user",
                        "content": f"Question: {question}\nLesson sentence: {quote}\nExpected answer: {expected}\n"
                        f"Student's answer: {said}",
                    },
                ],
                _Check,
                300,
            )
        except SarvamError:
            return QuizVerdict(verdict=_by_words(expected, said), feedback="")
        return QuizVerdict(verdict=result.verdict, feedback=result.feedback.strip()[:400])


def _quiz_sentences(sections: list[LessonSection], chosen: list[int], count: int) -> list[tuple[int, str]]:
    """Sentences worth a question, in the lesson's order: ones with numbers and names first, a different few each
    time (so "quiz me" again asks new ones), spread over the sections."""
    found: list[tuple[int, int, str]] = []
    for at in chosen:
        for sentence in re.split(r"(?<=[.!?।])\s+|\n+", sections[at].text):
            sentence = sentence.strip()
            if 25 <= len(sentence) <= 400 and len(sentence.split()) >= 5:
                found.append((at, len(found), sentence))
    random.shuffle(found)
    found.sort(key=lambda f: -_fact_score(f[2]))
    picked: list[tuple[int, int, str]] = []
    for f in found:  # one per section first, then any
        if f[0] not in {p[0] for p in picked} and len(picked) < count:
            picked.append(f)
    for f in found:
        if f not in picked and len(picked) < count:
            picked.append(f)
    return [(at, sentence) for at, _, sentence in sorted(picked, key=lambda p: p[1])]


def _fact_score(sentence: str) -> int:
    """1 for a sentence with a number or a name in it. Only yes or no, so the shuffle decides among them: scored by
    how many, every quiz on a history lesson asked "What year…?" (seen live)."""
    words = sentence.split()
    return int(any(ch.isdigit() for ch in sentence) or any(w[:1].isupper() for w in words[1:]))


def _from_sentence(answer: str, sentence: str) -> bool:
    """Most of the answer's words are in the sentence (first five letters, so plurals and endings count)."""
    words = {w[:5] for w in _plain(answer).split()}
    return bool(words) and len(words & {w[:5] for w in _plain(sentence).split()}) >= 0.75 * len(words)


_GAP = {
    "en": ("Fill in the gap:", "blank"),
    "hi": ("खाली जगह भरिए:", "खाली"),
    "mr": ("रिकामी जागा भरा:", "रिकामी जागा"),
}


def _gap_question(sentence: str, at: int, language: str) -> QuizQuestion:
    """Without the AI: the sentence with one fact taken out (a number, else a name, else its longest word)."""
    words = sentence.split()
    stripped = [w.strip(",.;:!?।()\"'") for w in words]
    pick = next((i for i, w in enumerate(stripped) if any(c.isdigit() for c in w)), None)
    if pick is None:
        pick = next((i for i, w in enumerate(stripped) if i and w[:1].isupper() and w.lower() not in _STOP), None)
    if pick is None:
        pick = max(range(len(words)), key=lambda i: len(stripped[i]))
    end = pick + 1  # a name of several words ("Nadir Shah") is taken out whole
    while end < len(words) and stripped[end][:1].isupper() and not any(c.isdigit() for c in stripped[pick]):
        end += 1
    answer = " ".join(stripped[pick:end])
    lead, blank = _GAP.get(language[:2], _GAP["en"])
    gapped = " ".join([*words[:pick], f"… {blank} …", *words[end:]])
    return QuizQuestion(question=f"{lead} {gapped}", answer=answer, quote=sentence, section=at)


def _by_words(expected: str, said: str) -> Literal["right", "partly", "wrong"]:
    """Without the AI: how many of the expected answer's key words were said (first five letters, so plurals count)."""
    keys = {w[:5] for w in _plain(expected).split() if w not in _STOP}
    if not keys:
        return "wrong"
    share = len(keys & {w[:5] for w in _plain(said).split()}) / len(keys)
    return "right" if share >= 0.6 else "partly" if share > 0 else "wrong"


_EXPLAIN = re.compile(
    r"\b(?:explain|simpl|summar|easier|in\s+easy\s+words)|समझा|आसान|सरल|सोप|समजाव|सारांश", re.IGNORECASE
)
_LESSON_SAYS = {"en": "The lesson says:", "hi": "पाठ में लिखा है:", "mr": "धड्यात लिहिले आहे:"}
_NOT_IN_LESSON = {
    "en": "This lesson doesn't cover that. You could ask your teacher.",
    "hi": "यह पाठ इस बारे में नहीं बताता। आप अपने शिक्षक से पूछ सकते हैं।",
    "mr": "हा धडा याबद्दल सांगत नाही. तुम्ही तुमच्या शिक्षकांना विचारू शकता.",
}


_STOP = frozenset(
    "what does mean means meaning who whom whose which when where why how is are was were the a an of in on to and "
    "did do this that these those about tell me explain lesson section word".split()
    # Hindi and Marathi question and helper words: matching on "होता" ("was") once read out an unrelated sentence.
    + "है हैं था थे थी होता होते होती होगा कौन क्या क्यों कब कहाँ कहां कैसे किसने किसको किया किए करता करते "
    "कहते मतलब अर्थ बताओ बताइए समझाओ पाठ भाग शब्द आहे आहेत होत्या होतो कोण काय कधी कुठे कसे कोणी केले "
    "करतात म्हणजे सांगा धडा".split()
)


def _sentences_about(question: str, sections: list[LessonSection]) -> list[str]:
    """Lesson sentences sharing a key word with the question (matched on the first five letters, so plurals count)."""
    keys = {w[:5] for w in _plain(question).split() if len(w) >= 4 and w not in _STOP}
    if not keys:
        return []
    found: list[tuple[int, str]] = []
    for s in sections:
        for sentence in re.split(r"(?<=[.!?।])\s+", s.text):
            shared = len(keys & {w[:5] for w in _plain(sentence).split()})
            if shared:
                found.append((shared, sentence.strip()))
    # Most shared key words first; ties keep the lesson's order.
    return [sentence for _, sentence in sorted(found, key=lambda x: -x[0])]


def _in_lesson(quote: str, sections: list[LessonSection]) -> bool:
    """The quote is the lesson's own words: 3 in 4 of its words are in one sentence of the lesson (the model copies
    with small slips; a sentence it made up doesn't come close)."""
    words = set(_plain(quote).split())
    if len(words) < 3:
        return bool(words) and _plain(quote) in _plain(" ".join(f"{s.heading} {s.text}" for s in sections))
    sentences = [
        set(_plain(part).split())
        for s in sections
        for part in re.split(r"(?<=[.!?।])\s+|\n+", f"{s.heading}\n{s.text}")
    ]
    return any(len(words & sentence) >= 0.75 * len(words) for sentence in sentences)


def _plain(text: str) -> str:
    """Lower case, letters, vowel signs and digits only, single spaces: so a quote matches the lesson despite
    punctuation. Vowel signs (ा, ि) are kept: `\\w` drops them and split "नादिर" into "न द र"."""
    kept = "".join(ch if unicodedata.category(ch)[0] in "LMN" else " " for ch in text.lower())
    return re.sub(r"\s+", " ", kept).strip()


class _Point(BaseModel):
    point: str
    marks: float


class _Mark(BaseModel):
    points: list[_Point]
    reason: str


async def suggest_mark(sarvam, question: str, out_of: float, rubric: str, answer: str) -> tuple[float, str]:
    """A suggested mark with reasons, for the teacher to accept or change (TASKS 7.6). Never shown to students.

    The model lists each point of the scheme the answer earns, with its marks, and the code adds them up:
    asked for a single number, it often wrote a total that disagreed with its own reason (seen live).
    """
    if not answer.strip():
        return 0.0, "No answer."
    point = {
        "type": "object",
        "additionalProperties": False,
        "required": ["point", "marks"],
        "properties": {"point": {"type": "string"}, "marks": {"type": "number"}},
    }
    for _ in range(2):  # an empty reply (no points, no reason) was seen live; one retry
        result = await _ask_mark(sarvam, point, question, out_of, rubric, answer)
        if result.points or result.reason.strip():
            break
    else:
        return 0.0, "The AI gave no assessment; mark this by hand."
    total = sum(max(p.marks, 0.0) for p in result.points)
    marks = min(round(total * 2) / 2, out_of)
    earned = "; ".join(f"{p.point} ({p.marks:g})" for p in result.points if p.marks > 0)
    reason = result.reason.strip() + (f" Credit: {earned}." if earned else "")
    return marks, reason[:1000]


async def _ask_mark(sarvam, point: dict, question: str, out_of: float, rubric: str, answer: str) -> _Mark:
    return await sarvam.chat_json(
        "suggest_mark",
        {
            "type": "object",
            "additionalProperties": False,
            "required": ["points", "reason"],
            "properties": {"points": {"type": "array", "items": point}, "reason": {"type": "string"}},
        },
        [
            {
                "role": "system",
                "content": "You help a teacher mark an exam answer. Follow the teacher's marking scheme exactly. The answer was "
                "dictated by a student with a disability and transcribed by speech recognition: ignore spelling, punctuation and "
                'obvious mishearings; judge the content. In "points", list each point of the scheme the answer earns credit for, '
                'with the marks for that point (steps of 0.5); leave out points it misses. "reason" is one or two sentences for '
                "the teacher: what the answer covers and what it misses. The teacher decides; you only suggest.",
            },
            {
                "role": "user",
                "content": f"Question ({out_of:g} marks): {question}\nMarking scheme: {rubric or '(none given: use the question)'}\n"
                f"Answer:\n{answer}",
            },
        ],
        _Mark,
        700,
    )
