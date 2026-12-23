"""Runs a language model on the GPU and streams what it writes.

Every runtime has the same `stream(messages, options, deadline, tools)`, a generator of dicts:

  {"prompt_tokens": 42, "max_tokens": 1024, "thinking": False, "load_seconds": 6.1}   once, when it starts
  {"text": "..."}                                                                     as it writes
  {"finish": "stop" | "length" | "time", "completion_tokens": 310}                    once, at the end

`thinking` means the model's chat template already opened its thinking. A request the model can't take raises
BadChat. `tools` are descriptions for the chat template (tools.py). `stream` can be called again to carry on a
conversation without loading the model again; `close` ends it. To support another engine, write a class with
both and add it to RUNTIMES (and registry.py).
"""

from __future__ import annotations

import hashlib
import json
import os
import shutil
import socket
import subprocess
import tarfile
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

from .registry import LLM

# The least room there has to be left for a reply
MIN_REPLY = 64


class BadChat(Exception):
    """The conversation can't be given to this model. The message is for the caller."""


def fit(model: LLM, prompt_tokens: int, wanted: int) -> int:
    """How long the reply may be, given how long the conversation is."""
    room = model.context - prompt_tokens
    if room < MIN_REPLY:
        raise BadChat(f"This conversation is too long for {model.name}: {prompt_tokens} tokens, of {model.context}.")
    return min(wanted, room)


def opened(model: LLM, prompt: str) -> bool:
    return bool(model.reasoning) and prompt.rstrip().endswith(model.reasoning[0])


# --- Transformers --------------------------------------------------------------------------------

def model_class(model: LLM, config):
    """The class for whatever architecture config.json names."""
    import transformers

    if not model.custom_code:
        for name in config.architectures or []:
            if found := getattr(transformers, name, None):
                return found
    return transformers.AutoModelForCausalLM


class Transformers:
    # The model on the GPU now. ZeroGPU can give the next request to the same worker process, and then it's
    # still there. Only ever set inside that process.
    held: tuple[str, object, object] | None = None

    def __init__(self, model: LLM, path: Path):
        self.model, self.path = model, path

    def load(self):
        import gc

        import torch
        from transformers import AutoConfig, AutoTokenizer
        from transformers.utils.logging import disable_progress_bar

        key = str(self.path)
        if Transformers.held and Transformers.held[0] == key:
            return Transformers.held[1:]
        Transformers.held = None
        gc.collect()
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
        code = {"trust_remote_code": self.model.custom_code}
        config = AutoConfig.from_pretrained(self.path, **code)
        tokenizer = AutoTokenizer.from_pretrained(self.path, **code)
        device = "cuda" if torch.cuda.is_available() else "cpu"
        disable_progress_bar()
        net = model_class(self.model, config).from_pretrained(
            self.path, dtype=getattr(torch, self.model.dtype), device_map=device, **code).eval()
        net.generation_config.max_length = None  # each request sets its own
        Transformers.held = (key, net, tokenizer)
        return net, tokenizer

    def close(self) -> None:
        """The model stays on the GPU, for the next request."""

    def stream(self, messages: list[dict], options: dict, deadline: float, tools: list[dict] | None = None):
        import torch
        from transformers import StoppingCriteria, StoppingCriteriaList, TextIteratorStreamer

        started = time.perf_counter()
        net, tokenizer = self.load()
        load_seconds = time.perf_counter() - started
        try:
            prompt = tokenizer.apply_chat_template(messages, tools=tools or None, tokenize=False, add_generation_prompt=True)
        except Exception as e:  # noqa: BLE001  (templates raise their own errors, e.g. for a role they don't have)
            raise BadChat(f"{self.model.name} can't take this conversation: {str(e)[:200]}") from None
        # the template already wrote the special tokens
        inputs = tokenizer(prompt, return_tensors="pt", add_special_tokens=False)
        inputs = {k: v.to(net.device) for k, v in inputs.items() if k in ("input_ids", "attention_mask")}
        prompt_tokens = int(inputs["input_ids"].shape[1])
        max_tokens = fit(self.model, prompt_tokens, options["max_tokens"])
        yield {"prompt_tokens": prompt_tokens, "max_tokens": max_tokens, "thinking": opened(self.model, prompt),
               "load_seconds": round(load_seconds, 1)}

        halt = threading.Event()
        written = 0
        out_of_time = False

        class Halt(StoppingCriteria):
            def __call__(self, input_ids, scores, **kwargs):
                nonlocal written, out_of_time
                written = int(input_ids.shape[1]) - prompt_tokens
                out_of_time = time.perf_counter() > deadline
                return torch.full((input_ids.shape[0],), halt.is_set() or out_of_time,
                                  dtype=torch.bool, device=input_ids.device)

        sampling = {"do_sample": False, "temperature": None, "top_p": None, "top_k": None}
        if options["temperature"] > 0:
            sampling = {"do_sample": True, "temperature": options["temperature"], "top_p": options["top_p"],
                        "top_k": options["top_k"]}
        streamer = TextIteratorStreamer(tokenizer, skip_prompt=True, skip_special_tokens=True)
        failure: list[Exception] = []

        def generate():
            try:
                torch.manual_seed(options["seed"])
                net.generate(**inputs, **sampling, max_new_tokens=max_tokens, repetition_penalty=options["repetition_penalty"],
                             streamer=streamer, stopping_criteria=StoppingCriteriaList([Halt()]))
            except Exception as e:  # noqa: BLE001
                failure.append(e)
                streamer.end()

        thread = threading.Thread(target=generate, daemon=True)
        thread.start()
        try:
            for piece in streamer:
                if piece:
                    yield {"text": piece}
        finally:
            halt.set()  # the caller may have gone away mid-reply
            thread.join(timeout=30)
        if failure:
            raise failure[0]
        yield {"finish": "time" if out_of_time else "length" if written >= max_tokens else "stop", "completion_tokens": written}


# --- llama.cpp -----------------------------------------------------------------------------------

# Prebuilt CUDA builds, pinned with their published checksums.
RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/b13171/"
PROGRAMS = {
    "llama": (RELEASE + "llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
              "cf3216ad10c759152cefae78fd99ed06c3463a0fbe0ca90d03acf237cf666742"),
    "cudart": (RELEASE + "cudart-llama-b13171-bin-ubuntu-cuda-12.8-x64.tar.gz",
               "ae71fc04fd352174d58f64280ffec8fef0b082e78abab54cf32b711581878699"),
}
PROGRAM_DIR = Path(os.environ.get("LLM_PROGRAM_DIR", str(Path.home() / ".cache" / "llama.cpp")))


def fetch_program(name: str) -> Path:
    url, sha256 = PROGRAMS[name]
    dest = PROGRAM_DIR / name
    if (dest / ".ready").exists():
        return dest
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir(parents=True)
    archive = PROGRAM_DIR / f"{name}.download"
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=300) as res, open(archive, "wb") as f:
        while chunk := res.read(1 << 20):
            digest.update(chunk)
            f.write(chunk)
    if digest.hexdigest() != sha256:
        archive.unlink(missing_ok=True)
        raise RuntimeError(f"{name}: the download's checksum doesn't match, so it wasn't used")
    with tarfile.open(archive) as tar:
        tar.extractall(dest, filter="data")
    archive.unlink()
    (dest / ".ready").touch()
    return dest


def llama_program() -> tuple[str, dict]:
    """llama-server and the environment to run it in, fetched the first time."""
    roots = [fetch_program("llama"), fetch_program("cudart")]
    server = next((p for p in roots[0].rglob("llama-server") if p.is_file()), None)
    if server is None:
        raise RuntimeError("llama-server isn't in the download")
    server.chmod(server.stat().st_mode | 0o111)
    libraries = list(dict.fromkeys(str(lib.parent) for root in roots for lib in sorted(root.rglob("*.so*"))))
    return str(server), {**os.environ, "LD_LIBRARY_PATH": ":".join(filter(None, [*libraries, os.environ.get("LD_LIBRARY_PATH")]))}


class LlamaCpp:
    """llama-server, for one request: started when it's first asked, and stopped by `close`, so it never outlives
    its GPU time."""

    def __init__(self, model: LLM, path: Path):
        self.model, self.file = model, path / model.file
        self.process: subprocess.Popen | None = None

    def stream(self, messages: list[dict], options: dict, deadline: float, tools: list[dict] | None = None):
        started = time.perf_counter()
        try:
            if self.process is None:
                self._start()
                self._wait(self.process, deadline)
            yield from self._reply(messages, options, deadline, round(time.perf_counter() - started, 1), tools)
        except BadChat:
            raise
        except Exception:
            if self.process:
                self.log.seek(0)
                print(f"[llm] llama-server output:\n{self.log.read()[-3000:]}", flush=True)
            raise

    def _start(self) -> None:
        program, env = llama_program()
        port = free_port()
        self.url = f"http://127.0.0.1:{port}"
        self.log = tempfile.TemporaryFile(mode="w+")
        self.process = subprocess.Popen(
            [program, "-m", str(self.file), "--host", "127.0.0.1", "--port", str(port), "-ngl", "999",
             "-c", str(self.model.context), "--parallel", "1", "--jinja",
             # Read the file through the computer's memory, where store.py keeps it. The default goes to the
             # disk every time: 38 s for 8 GB.
             "--load-mode", "mmap"],
            env=env, stdout=self.log, stderr=subprocess.STDOUT)

    def close(self) -> None:
        if self.process is None:
            return
        self.process.terminate()
        try:
            self.process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.log.close()
        self.process = None

    def _wait(self, process, deadline: float) -> None:
        while True:
            if process.poll() is not None:
                raise RuntimeError(f"llama-server stopped (exit {process.returncode})")
            if time.perf_counter() > deadline:
                raise RuntimeError("llama-server took too long to load")
            try:
                with urllib.request.urlopen(f"{self.url}/health", timeout=2) as res:
                    if res.status == 200:
                        return
            except OSError:
                pass
            time.sleep(0.2)

    def _post(self, path: str, body: dict, timeout: float):
        req = urllib.request.Request(self.url + path, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
        return urllib.request.urlopen(req, timeout=timeout)

    def _reply(self, messages: list[dict], options: dict, deadline: float, load_seconds: float, tools: list[dict] | None):
        # it wants a call's arguments as text, and an id to match each result to its call
        messages = [{**m, "tool_calls": [
            {**c, "id": f"call{i}", "function": {**c["function"], "arguments": json.dumps(c["function"]["arguments"])}}
            for i, c in enumerate(m["tool_calls"])]} if m.get("tool_calls") else m for m in messages]
        try:
            with self._post("/apply-template", {"messages": messages, **({"tools": tools} if tools else {})}, 20) as res:
                prompt = json.load(res)["prompt"]
        except urllib.error.HTTPError as e:
            raise BadChat(f"{self.model.name} can't take this conversation: {e.read().decode(errors='replace')[:200]}") from None
        with self._post("/tokenize", {"content": prompt, "add_special": True, "parse_special": True}, 20) as res:
            tokens = json.load(res)["tokens"]
        if len(tokens) > 1 and tokens[0] == tokens[1]:
            tokens = tokens[1:]  # the template and the tokenizer each added the "start of text" token
        max_tokens = fit(self.model, len(tokens), options["max_tokens"])
        yield {"prompt_tokens": len(tokens), "max_tokens": max_tokens, "thinking": opened(self.model, prompt),
               "load_seconds": load_seconds}

        body = {
            "prompt": tokens, "stream": True, "n_predict": max_tokens, "seed": options["seed"],
            "temperature": options["temperature"], "top_p": options["top_p"], "top_k": options["top_k"], "min_p": 0.0,
            "repeat_penalty": options["repetition_penalty"],
        }
        written, finish = 0, "stop"
        with self._post("/completion", body, max(5.0, deadline - time.perf_counter())) as res:
            for line in res:
                if not line.startswith(b"data: ") or line.strip() == b"data: [DONE]":
                    continue
                event = json.loads(line[6:])
                if "error" in event:
                    raise RuntimeError(str(event["error"])[:300])
                if event.get("content"):
                    yield {"text": event["content"]}
                if event.get("stop"):
                    written = event.get("tokens_predicted", written)
                    finish = "length" if event.get("stop_type") == "limit" else "stop"
                    break
                written += len(event.get("tokens") or [0])
                if time.perf_counter() > deadline:
                    finish = "time"
                    break
        yield {"finish": finish, "completion_tokens": written}


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


RUNTIMES = {"transformers": Transformers, "llama.cpp": LlamaCpp}
