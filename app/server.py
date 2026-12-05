"""Aplikasi ASR lokal untuk audio mikrofon."""
import asyncio
import io
import json
import logging
import time
import unicodedata
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import torch
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from peft import LoraConfig, get_peft_model, set_peft_model_state_dict
from scipy.io import wavfile
from transformers import WhisperForConditionalGeneration, WhisperProcessor

ROOT = Path(__file__).resolve().parent
PROJECT = ROOT.parent
MODEL_PATH = PROJECT / "models" / "whisper-base"
CHECKPOINT = PROJECT / "checkpoints" / "model_b" / "notebook_05_v1" / "E3" / "latest.pt"
SAMPLE_RATE = 16000
NOISE_SNR_DB = 15.0
NOISE_PROBABILITY = 0.5
CHUNK_SAMPLES = SAMPLE_RATE * 4
OVERLAP_SAMPLES = SAMPLE_RATE
logger = logging.getLogger("lingua")
app = FastAPI(title="Lingua", docs_url=None, redoc_url=None)
app.mount("/static", StaticFiles(directory=ROOT / "static"), name="static")
model = None
processor = None
model_error = None
model_lock = asyncio.Lock()


def load_model():
    global model, processor, model_error
    try:
        state = torch.load(CHECKPOINT, map_location="cpu", weights_only=True)
        settings = state["settings"]
        best = min(state["history"], key=lambda row: row["dev"]["macro_wer"])
        if (settings["name"] != "E3" or settings["config"] != {"lr": 1e-4, "noise": True}
                or best["epoch"] != 6 or state["best_adapter"] is None):
            raise ValueError("Checkpoint E3 terbaik epoch 6 tidak sesuai.")
        processor = WhisperProcessor.from_pretrained(MODEL_PATH, local_files_only=True)
        base = WhisperForConditionalGeneration.from_pretrained(MODEL_PATH, local_files_only=True)
        base.config.forced_decoder_ids = None
        base.generation_config.forced_decoder_ids = None
        config = LoraConfig(r=settings["rank"], lora_alpha=settings["alpha"],
                            lora_dropout=settings["dropout"],
                            target_modules=["q_proj", "v_proj"], bias="none")
        model = get_peft_model(base, config)
        set_peft_model_state_dict(model, state["best_adapter"])
        model.eval()
        model_error = None
    except Exception as exc:
        model = processor = None
        model_error = str(exc)
        logger.exception("Model tidak dapat dimuat")


@app.on_event("startup")
async def startup():
    await asyncio.to_thread(load_model)


@app.get("/", include_in_schema=False)
def index():
    return FileResponse(ROOT / "static" / "index.html")


@app.get("/api/status")
def status():
    return {"recognition_available": model is not None, "error": model_error}


def transcribe(audio: np.ndarray, language: str, max_new_tokens: int = 128) -> str:
    if np.max(np.abs(audio), initial=0.0) < 0.005:
        return ""
    encoded = processor.feature_extractor(audio, sampling_rate=SAMPLE_RATE,
                                          return_tensors="pt", return_attention_mask=True)
    with torch.inference_mode():
        tokens = model.generate(input_features=encoded.input_features,
                                attention_mask=encoded.attention_mask,
                                language={"id": "indonesian", "en": "english"}[language],
                                task="transcribe", max_new_tokens=max_new_tokens)
    return processor.tokenizer.batch_decode(tokens, skip_special_tokens=True)[0].strip()


def add_synthetic_noise(audio: np.ndarray, rng: np.random.Generator):
    """Terapkan noise Gaussian seperti E3 pada sebagian potongan yang bersuara."""
    signal_rms = float(np.sqrt(np.mean(np.square(audio, dtype=np.float64))))
    if signal_rms < 1e-10 or rng.random() >= NOISE_PROBABILITY:
        return audio
    noise = rng.normal(0, 1, len(audio)).astype(np.float32)
    noise_rms = float(np.sqrt(np.mean(np.square(noise, dtype=np.float64))))
    noise *= signal_rms / (10 ** (NOISE_SNR_DB / 20) * noise_rms)
    return audio + noise


def merge_overlap(previous: str, current: str) -> str:
    """Hapus pengulangan kata yang persis sama pada batas dua potongan."""
    if not previous:
        return current.strip()
    if not current:
        return previous
    before, after = previous.split(), current.split()
    def normal(word):
        return "".join(c for c in unicodedata.normalize("NFC", word).casefold()
                       if c.isalnum() or c in ("'", "’")).replace("’", "'")
    limit = min(len(before), len(after), 20)
    match = 0
    for length in range(limit, 0, -1):
        left = [normal(w) for w in before[-length:]]
        right = [normal(w) for w in after[:length]]
        if all(left) and left == right:
            match = length
            break
    if not match:
        left = [normal(w) for w in before[-20:]]
        right = [normal(w) for w in after[:20]]
        blocks = SequenceMatcher(None, left, right, autojunk=False).get_matching_blocks()
        candidates = [block for block in blocks
                      if block.size >= 2 and block.a + block.size == len(left) and block.b <= 2]
        if candidates:
            block = max(candidates, key=lambda item: (item.size, -item.b))
            match = block.b + block.size
    return " ".join(before + after[match:])


def compare_strategies(audio: np.ndarray, language: str) -> dict:
    outputs = {}
    start = time.perf_counter()
    outputs["full"] = {"text": transcribe(audio, language, max_new_tokens=440),
                       "seconds": time.perf_counter() - start}
    for name, overlap in (("chunks", 0), ("overlap", OVERLAP_SAMPLES)):
        start = time.perf_counter()
        text = ""
        previous = np.empty(0, dtype=np.float32)
        for index in range(0, len(audio), CHUNK_SAMPLES):
            chunk = audio[index:index + CHUNK_SAMPLES]
            if overlap and len(previous):
                current = np.concatenate((previous, chunk))
            else:
                current = chunk
            predicted = transcribe(current, language)
            text = merge_overlap(text, predicted) if overlap else " ".join(filter(None, (text, predicted)))
            previous = chunk[-overlap:] if overlap else previous
        outputs[name] = {"text": text, "seconds": time.perf_counter() - start}
    return outputs


@app.post("/api/testing/transcribe")
async def testing_transcribe(request: Request, language: str, noise: bool = False):
    if language not in ("id", "en"):
        raise HTTPException(400, "Pilih bahasa Indonesia atau Inggris.")
    if model is None:
        raise HTTPException(503, "Model belum siap.")
    payload = await request.body()
    if not payload or len(payload) > SAMPLE_RATE * 4 * 30 + 4096:
        raise HTTPException(400, "Rekaman maksimal 30 detik.")
    try:
        rate, audio = wavfile.read(io.BytesIO(payload))
    except (ValueError, OSError, EOFError):
        raise HTTPException(400, "File audio tidak valid.")
    if (rate != SAMPLE_RATE or audio.ndim != 1 or audio.dtype != np.float32
            or not 0 < len(audio) <= SAMPLE_RATE * 30
            or not np.isfinite(audio).all() or np.max(np.abs(audio)) > 1.0):
        raise HTTPException(400, "Audio harus WAV mono 16 kHz float32, maksimal 30 detik.")
    applied = 0
    if noise:
        rng = np.random.default_rng(42)
        audio = audio.copy()
        for index in range(0, len(audio), CHUNK_SAMPLES):
            chunk = audio[index:index + CHUNK_SAMPLES]
            if np.max(np.abs(chunk), initial=0.0) >= 0.005:
                augmented = add_synthetic_noise(chunk, rng)
                if augmented is not chunk:
                    applied += 1
                audio[index:index + CHUNK_SAMPLES] = augmented
    async with model_lock:
        result = await asyncio.to_thread(compare_strategies, audio, language)
    return {"results": result, "noise": noise, "noise_chunks": applied,
            "noise_seed": 42 if noise else None}


@app.websocket("/ws/transcribe")
async def stream_audio(websocket: WebSocket):
    await websocket.accept()
    try:
        options = await websocket.receive_json()
        language = options.get("language")
        use_noise = options.get("noise", False)
        if language not in ("id", "en") or model is None or not isinstance(use_noise, bool):
            await websocket.send_json({"error": "Model belum siap atau bahasa tidak valid."})
            return
        await websocket.send_json({"ready": True})
        rng = np.random.default_rng()
        transcript = ""
        while True:
            payload = await websocket.receive_bytes()
            if len(payload) < 2 or len(payload) > SAMPLE_RATE * 2 * 6 or len(payload) % 2:
                await websocket.send_json({"error": "Ukuran audio tidak valid."})
                break
            audio = np.frombuffer(payload, dtype="<i2").astype(np.float32) / 32768.0
            if use_noise and np.max(np.abs(audio), initial=0.0) >= 0.005:
                audio = add_synthetic_noise(audio, rng)
            active = np.max(np.abs(audio), initial=0.0) >= 0.005
            async with model_lock:
                text = await asyncio.to_thread(transcribe, audio, language) if active else ""
            transcript = " ".join(filter(None, (transcript, text.strip())))
            await websocket.send_json({"text": transcript})
    except WebSocketDisconnect:
        pass
    except Exception:
        logger.exception("Transkripsi gagal")
        try:
            await websocket.send_json({"error": "Transkripsi gagal. Coba mulai kembali."})
        except RuntimeError:
            pass
