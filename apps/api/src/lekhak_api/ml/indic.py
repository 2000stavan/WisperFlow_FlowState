"""Offline speech-to-text for Indian languages with AI4Bharat IndicConformer 600M (TASKS 5.2).

MIT licence; gated on Hugging Face (accept the terms, set HF_TOKEN). About 2.3 GB of ONNX weights.
Whisper is weak in Hindi and Marathi, so when Sarvam can't be reached this model hears those languages.

The repository ships its own loader for `transformers` (`trust_remote_code`). Rather than run downloaded
code, the same steps are done here: the TorchScript preprocessor (log-mel features), the ONNX encoder and
the ONNX CTC decoder with greedy decoding. Only CTC is used (the RNNT decoder files are not downloaded).
Word probabilities are the mean, over a word's frames, of the probability of the token chosen there.
"""

import json
import time
from pathlib import Path

import numpy as np

from .whisper import LocalTranscript, LocalWord

REPO = "ai4bharat/indic-conformer-600m-multilingual"
#: Files the CTC path needs; the encoder's weights are the many external-data files next to encoder.onnx.
SKIP = ["assets/rnnt_decoder.onnx", "assets/joint_*", "*.py"]
LANGUAGES = {
    "as", "bn", "brx", "doi", "gu", "hi", "kn", "kok", "ks", "mai", "ml", "mni", "mr", "ne", "or", "pa", "sa",
    "sat", "sd", "ta", "te", "ur",
}  # fmt: skip
#: Sarvam/BCP-47 language codes that differ from the model's ('od-IN' is Odia).
ALIASES = {"od": "or"}
BLANK_ID = 256
FRAME_SECONDS = 0.08


def indic_language(code: str | None) -> str | None:
    base = (code or "").split("-")[0].lower()
    base = ALIASES.get(base, base)
    return base if base in LANGUAGES else None


class IndicConformer:
    def __init__(self, models_dir: Path, token: str | None, threads: int = 4):
        import onnxruntime as ort
        import torch

        if not (models_dir / "assets" / "encoder.onnx").exists():
            if not token:
                raise RuntimeError("needs HF_TOKEN (a Hugging Face token with the IndicConformer terms accepted)")
            from huggingface_hub import snapshot_download

            snapshot_download(REPO, local_dir=str(models_dir), token=token, ignore_patterns=SKIP, max_workers=4)
        assets = models_dir / "assets"
        options = ort.SessionOptions()
        options.intra_op_num_threads = threads
        cpu = ["CPUExecutionProvider"]
        self.preprocessor = torch.jit.load(str(assets / "preprocessor.ts"), map_location="cpu")
        self.encoder = ort.InferenceSession(str(assets / "encoder.onnx"), options, providers=cpu)
        self.ctc = ort.InferenceSession(str(assets / "ctc_decoder.onnx"), options, providers=cpu)
        self.vocab = json.loads((assets / "vocab.json").read_text("utf-8"))
        self.masks = json.loads((assets / "language_masks.json").read_text("utf-8"))

    @property
    def provider(self) -> str:
        return "local:indic-conformer-600m"

    def transcribe(self, audio: np.ndarray, language: str | None, hints: list[str] | None = None) -> LocalTranscript:
        import torch

        lang = indic_language(language)
        if lang is None:
            raise ValueError(f"IndicConformer does not support {language!r}")
        began = time.perf_counter()
        wav = torch.from_numpy(audio).unsqueeze(0)
        with torch.inference_mode():
            features, length = self.preprocessor(input_signal=wav, length=torch.tensor([wav.shape[-1]]))
        encoded, _ = self.encoder.run(
            ["outputs", "encoded_lengths"], {"audio_signal": features.numpy(), "length": length.numpy()}
        )
        logits = self.ctc.run(["logprobs"], {"encoder_output": encoded})[0][0][:, self.masks[lang]]
        probs = np.exp(logits - logits.max(axis=-1, keepdims=True))
        probs /= probs.sum(axis=-1, keepdims=True)
        best = probs.argmax(axis=-1)
        vocab = self.vocab[lang]

        words: list[LocalWord] = []
        current, frame_probs, start, previous = "", [], 0, None
        for t, token in enumerate(best):
            token = int(token)
            if token == BLANK_ID or token == previous:
                if token != BLANK_ID and current:
                    frame_probs.append(float(probs[t, token]))
                previous = token
                continue
            piece = vocab[token]
            if piece.startswith("▁") and current:  # a new word starts
                words.append(LocalWord(current, float(np.mean(frame_probs)), start * FRAME_SECONDS, t * FRAME_SECONDS))
                current, frame_probs = "", []
            if not current:
                start = t
            current += piece.replace("▁", "")
            frame_probs.append(float(probs[t, token]))
            previous = token
        if current:
            words.append(
                LocalWord(current, float(np.mean(frame_probs)), start * FRAME_SECONDS, len(best) * FRAME_SECONDS)
            )
        return LocalTranscript(" ".join(w.w for w in words), words, language, time.perf_counter() - began)
