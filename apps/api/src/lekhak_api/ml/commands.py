"""Command matching by meaning with multilingual-e5-small, TASKS 5.5.

The browser's fixed rules know English and Hindi. A command in Marathi, Gujarati, Tamil... (or an
English phrasing the rules don't know) comes to the server, which compares its meaning with example
commands before asking the language model. e5 places sentences with the same meaning close together
across about 100 languages, so the examples below are written once, mostly in English.

Only commands without content are matched this way: nothing that carries the student's words
(replace, spell, formula) or a number. Those still go to the language model, with its guards.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

SOURCE = "intfloat/multilingual-e5-small"

#: Accept a match only when it is this similar to an example... (e5 scores bunch up between 0.8 and 1)
MIN_SCORE = 0.90
#: ...and clearly closer than any example of a different action. Measured on commands not in the bank
#: (Marathi, Kannada, Telugu, Punjabi, English): without this, 4 of 17 ran the wrong action; with it, none.
MIN_MARGIN = 0.015
#: Longer utterances are dictation or carry content: never matched.
MAX_WORDS = 8
FILES = ["config.json", "model.safetensors", "tokenizer.json", "tokenizer_config.json", "special_tokens_map.json"]

#: (action fields, example phrasings). A few Hindi examples anchor the Indian-language side.
EXAMPLES: list[tuple[dict, list[str]]] = [
    ({"action": "undo"}, ["undo", "undo that", "take that back", "undo the last change", "वापस करो", "पूर्ववत करें"]),
    (
        {"action": "delete", "target": {"kind": "sentence", "ref": "this"}},
        ["delete this sentence", "delete that", "remove this sentence", "erase that sentence", "यह वाक्य हटाओ"],
    ),
    (
        {"action": "delete", "target": {"kind": "paragraph", "ref": "this"}},
        ["delete this paragraph", "remove the whole paragraph"],
    ),
    ({"action": "new_paragraph"}, ["new paragraph", "start a new paragraph", "नया पैराग्राफ"]),
    (
        {"action": "read", "target": {"kind": "answer"}},
        ["read my answer", "read the whole answer to me", "मेरा उत्तर पढ़ो"],
    ),
    (
        {"action": "read", "target": {"kind": "sentence", "ref": "this"}},
        ["read this sentence", "read that sentence again"],
    ),
    ({"action": "read", "target": {"kind": "paragraph", "ref": "this"}}, ["read this paragraph"]),
    ({"action": "read_question"}, ["read the question", "what is the question", "प्रश्न पढ़ो"]),
    (
        {"action": "next_question"},
        ["next question", "go to the next question", "skip to the next question", "अगला प्रश्न"],
    ),
    ({"action": "previous_question"}, ["previous question", "go back to the last question", "पिछला प्रश्न"]),
    ({"action": "where_am_i"}, ["where am I", "which question am I on", "मैं कहाँ हूँ"]),
    ({"action": "time_left"}, ["how much time is left", "how many minutes remain", "कितना समय बचा है"]),
    ({"action": "word_count"}, ["how many words have I written", "word count", "कितने शब्द हुए"]),
    ({"action": "read_flagged"}, ["read the flagged words", "which words might be wrong", "संदिग्ध शब्द पढ़ो"]),
    ({"action": "skim"}, ["skim my answer", "give me a quick overview of my sentences"]),
    ({"action": "unanswered"}, ["which questions are unanswered", "which questions have I not answered yet"]),
    (
        {"action": "explore_formula"},
        ["read the formula part by part", "take me through the equation", "सूत्र भागों में पढ़ो"],
    ),
    (
        {"action": "read_all_questions"},
        ["read all the questions", "what are the questions on the paper", "सारे प्रश्न पढ़ो"],
    ),
    ({"action": "check_unsure"}, ["check my words", "check for mistakes in what you heard"]),
    ({"action": "help"}, ["help", "what can I say", "मदद"]),
    ({"action": "submit"}, ["submit my answers", "I am finished, submit the exam", "hand in the exam", "उत्तर जमा करो"]),
    ({"action": "confirm"}, ["yes", "yes, do it", "हाँ"]),
    ({"action": "cancel"}, ["no", "cancel that", "नहीं"]),
    ({"action": "go_to", "place": "start"}, ["go to the start of the answer", "go to the beginning"]),
    ({"action": "go_to", "place": "end"}, ["go to the end of the answer", "go to the end"]),
    ({"action": "go_to", "place": "next"}, ["next sentence", "go to the next sentence", "अगला वाक्य"]),
    ({"action": "go_to", "place": "previous"}, ["previous sentence", "go back one sentence", "पिछला वाक्य"]),
    ({"action": "read_from_here"}, ["read from here", "read from here to the end"]),
    ({"action": "insert_after_this"}, ["insert after this", "write after this sentence"]),
    ({"action": "move_sentence", "direction": "up"}, ["move this sentence up", "move it up", "यह वाक्य ऊपर ले जाओ"]),
    (
        {"action": "move_sentence", "direction": "down"},
        ["move this sentence down", "move it down", "यह वाक्य नीचे ले जाओ"],
    ),
    ({"action": "set_voice", "change": "faster"}, ["speak faster", "talk faster", "तेज़ बोलो"]),
    ({"action": "set_voice", "change": "slower"}, ["speak slower", "talk more slowly", "धीरे बोलो"]),
    ({"action": "set_voice", "change": "next_voice"}, ["change the voice", "use a different voice"]),
    ({"action": "set_voice", "change": "brief"}, ["be brief", "say less"]),
    ({"action": "set_voice", "change": "detailed"}, ["tell me more", "be more detailed"]),
]


#: Commands that carry the student's words or a number go to the language model (with its guards), and
#: anything that isn't a command at all is refused. Examples of both, so they win over a near miss.
DEFER: list[str] = [
    "replace Akbar with Aurangzeb",
    "change weak to powerful",
    "spell the word",
    "spell A K B A R",
    "formula x squared plus two x",
    "write the formula a plus b whole squared",
    "go to question three",
    "question number five",
    "go to sentence two",
    "go to paragraph three",
    "delete sentence four",
    "delete the second paragraph",
    "read sentence three",
    "read paragraph two",
    "अकबर की जगह औरंगज़ेब लिखो",
    "तीसरा प्रश्न",
    "दूसरा वाक्य हटाओ",
    "प्रश्न पाँच पर जाओ",
    "the Mughal empire declined because the rulers were weak",
    "plants make food from sunlight",
    "मुगल साम्राज्य कमजोर शासकों के कारण टूटा",
    "hello",
    "नमस्ते",
]


@dataclass
class Match:
    fields: dict | None  # None: not a simple command (leave it to the language model)
    phrase: str
    score: float
    margin: float  # how much better than the best different action


class E5Commands:
    def __init__(self, models_dir: Path):
        import torch
        from transformers import AutoModel, AutoTokenizer

        if not (models_dir / "model.safetensors").exists():
            from huggingface_hub import snapshot_download

            snapshot_download(SOURCE, local_dir=str(models_dir), allow_patterns=FILES)
        torch.set_num_threads(max(1, torch.get_num_threads()))
        self.tokenizer = AutoTokenizer.from_pretrained(str(models_dir))
        self.model = AutoModel.from_pretrained(str(models_dir)).eval()
        self.labels: list[int] = []  # an index into EXAMPLES, or -1 for DEFER
        phrases: list[str] = []
        for i, (_, examples) in enumerate(EXAMPLES):
            phrases.extend(examples)
            self.labels.extend([i] * len(examples))
        phrases.extend(DEFER)
        self.labels.extend([-1] * len(DEFER))
        self.phrases = phrases
        self.bank = self.embed(phrases)

    def embed(self, texts: list[str]) -> np.ndarray:
        import torch

        batch = self.tokenizer(
            [f"query: {t}" for t in texts], padding=True, truncation=True, max_length=64, return_tensors="pt"
        )
        with torch.inference_mode():
            hidden = self.model(**batch).last_hidden_state
        mask = batch["attention_mask"].unsqueeze(-1).float()
        vectors = ((hidden * mask).sum(1) / mask.sum(1)).numpy()
        return vectors / np.linalg.norm(vectors, axis=1, keepdims=True)

    def match(self, text: str) -> Match:
        scores = self.bank @ self.embed([text])[0]
        order = np.argsort(-scores)
        best = int(order[0])
        rival = next((float(scores[j]) for j in order[1:] if self.labels[j] != self.labels[best]), 0.0)
        fields = dict(EXAMPLES[self.labels[best]][0]) if self.labels[best] >= 0 else None
        return Match(fields, self.phrases[best], float(scores[best]), float(scores[best]) - rival)

    def understand(self, text: str) -> dict | None:
        """The action fields for a simple command, or None to leave it to the language model."""
        if not text.strip() or len(text.split()) > MAX_WORDS:
            return None
        m = self.match(text)
        if m.fields is None or m.score < MIN_SCORE or m.margin < MIN_MARGIN:
            return None
        return m.fields
