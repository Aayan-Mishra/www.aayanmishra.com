"""FRACTAL on Hugging Face ZeroGPU.

A demo for people, and a small JSON API for Bloom, the agent on aayanmishra.com.

FRACTAL predicts a protein's backbone from its amino-acid sequence in two stages. ESM-2 3B reads
the sequence, and FRACTAL's heads predict distances, contacts and backbone angles between
residues: that runs on the GPU and takes about a second. Then a physics-guided optimisation folds
those predictions into 3D coordinates, on the CPU, in a few seconds (fast_fold.py).

API (Gradio's HTTP API; send `Authorization: Bearer hf_...` so GPU time counts against that account)

  POST /gradio_api/call/fold   {"data": [sequence, steps]}   -> {"event_id": "..."}
  GET  /gradio_api/call/fold/{event_id}
       -> server-sent events. The "complete" event's data is a one-item list:
          [{"model": "FRACTAL-1-3B", "sequence": "MQIF...", "length": 76,
            "pdb": "REMARK...\\nATOM ...",              backbone N, CA, C, O
            "frames": [[x, y, z, x, y, z, ...], ...],   the Cα trace as it folds, superposed on
                                                        the final shape, in Å (13 snapshots)
            "contacts": {"size": 76, "data": "<base64>"},  contact probabilities, one byte per cell
                                                        (0-255), shrunk to at most 128×128
            "longRangeContacts": 41,                    pairs 12+ residues apart predicted in contact
            "steps": 500, "seconds": {"predict": 0.9, "fold": 1.2, "total": 2.3}}]
          or, when the sequence can't be folded, [{"error": "bad_request", "message": "..."}].
          Anything else that goes wrong (such as running out of GPU time) arrives as an "error" event.

  sequence: one-letter amino-acid codes, 10-400 residues; FASTA headers, spaces and numbers are ignored
  steps:    folding rounds, 0 for FRACTAL's default (500), otherwise 100-1000

  POST /gradio_api/call/examples  {"data": []}  -> example proteins: [{"id", "name", "about", "sequence"}]

FRACTAL's confidence head isn't trained (its training loss covers distances, contacts and angles
only), so no confidence score is reported. Folding still uses it the way FRACTAL does.
"""

from __future__ import annotations

import html
import json
import os
import tempfile
import time

import gradio as gr
import numpy as np
import spaces
import torch
from fractal.models.heads import ConfidenceHead, PairwiseConstraintHead, TorsionAngleHead
from fractal.visualization import write_ngl_html
from huggingface_hub import hf_hub_download
from transformers import AutoTokenizer, EsmModel

import fast_fold as ff

MODEL_NAME = "FRACTAL-1-3B"
FRACTAL_REPO = "HuxleyResearch/FRACTAL-1-3B"
ESM_REPO = "facebook/esm2_t36_3B_UR50D"  # the same ESM-2 3B weights fair-esm loads, in transformers' format

MIN_LEN, MAX_LEN = 10, 400
DEFAULT_STEPS, MIN_STEPS, MAX_STEPS = 500, 100, 1000

# From FRACTAL's model card and repository.
EXAMPLES = [
    {
        "id": "ubiquitin",
        "name": "Ubiquitin",
        "about": "A small protein that tags others for breakdown (76 residues).",
        "sequence": "MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG",
    },
    {
        "id": "insulin",
        "name": "Insulin",
        "about": "The start of preproinsulin, the hormone's precursor (54 residues).",
        "sequence": "MALWMRLLPLLALLALWGPDPAAAFVNQHLCGSHLVEALYLVCGERGFFYTPKT",
    },
    {
        "id": "myoglobin",
        "name": "Myoglobin",
        "about": "The oxygen-storing protein in muscle, almost all helices (153 residues).",
        "sequence": "GLSDGEWQLVLNVWGKVEADIPGHGQEVLIRLFKGHPETLEKFDKFKHLKSEDEMKASEDLKKHGATVLTALGGILKKKGHHEAEIKPLAQSHATKHKIPVKYLEFISECIIQVLQSKHPGDFGADAQGAMNKALELFRKDMAAKYKEFGFQG",
    },
    {
        "id": "t4-lysozyme",
        "name": "T4 lysozyme",
        "about": "An enzyme from a virus that infects bacteria, a classic in structural biology (164 residues).",
        "sequence": "MNIFEMLRIDEGLRLKIYKDTEGYYTIGIGHLLTKSPSLNAAKSELDKAIGRNTNGVITKDEAEKLFNQDVDAAVRGILRNAKLKPVYDSLDAVRRAALINMVFQMGETGVAGFTNSLRMLQQKRWDEAAVNLAKSRWYNQTPNRAKRVITTFRTGTWDAYKNL",
    },
]


# --- Loading (at startup, so ZeroGPU can pack the weights for the GPU) ---------------------------

class Heads(torch.nn.Module):
    """FRACTAL's three prediction heads, under the names their checkpoint uses."""

    def __init__(self, cfg: dict, embedding_dim: int):
        super().__init__()
        self.pairwise_head = PairwiseConstraintHead(
            input_dim=embedding_dim,
            pairwise_dim=cfg["pairwise_dim"],
            hidden_dim=cfg["head_hidden_dim"],
            num_distance_bins=cfg["num_distance_bins"],
            chunk_size=cfg["pairwise_chunk_size"],
            symmetric=True,
        )
        self.torsion_head = TorsionAngleHead(input_dim=embedding_dim, hidden_dim=cfg["head_hidden_dim"])
        self.confidence_head = ConfidenceHead(input_dim=embedding_dim, hidden_dim=cfg["head_hidden_dim"])


cfg = json.loads(open(hf_hub_download(FRACTAL_REPO, "checkpoint/config.json")).read())
if cfg.get("esm_checkpoint") != "esm2_t36_3B_UR50D":
    raise RuntimeError(f"Expected FRACTAL heads for ESM-2 3B, but the checkpoint is for {cfg.get('esm_checkpoint')}.")

tokenizer = AutoTokenizer.from_pretrained(ESM_REPO)
esm = EsmModel.from_pretrained(ESM_REPO, dtype=torch.float16, add_pooling_layer=False).eval()

heads = Heads(cfg, esm.config.hidden_size)
payload = torch.load(hf_hub_download(FRACTAL_REPO, "checkpoint/pytorch_model.bin"), map_location="cpu", weights_only=True)
weights = {k.removeprefix("module."): v for k, v in payload.get("state_dict", payload).items()}  # in case it was saved from DataParallel
heads.load_state_dict(weights, strict=True)  # fails loudly if the heads don't match the checkpoint
heads.eval()

esm.to("cuda")
heads.to("cuda")

CLS, EOS = tokenizer.cls_token_id, tokenizer.eos_token_id
RESIDUE_IDS = {aa: tokenizer.convert_tokens_to_ids(aa) for aa in ff.AMINO_ACIDS}

# Fall back to FRACTAL's own (slower) backbone builder if the fast one ever disagrees with it.
CHECK = ff.self_check()
FAST = CHECK < 1e-6
print(f"fast backbone builder: {'on' if FAST else 'OFF'} (largest difference from FRACTAL's {CHECK:.1e} Å)")
# The fold is many small operations: past four threads, the overhead outweighs the gain.
torch.set_num_threads(min(4, os.cpu_count() or 1))


# --- Prediction (GPU) and folding (CPU) ----------------------------------------------------------

@spaces.GPU(duration=20)
def predict(sequence: str) -> dict[str, np.ndarray]:
    """Stage 1: ESM-2 3B reads the sequence; FRACTAL's heads predict distances, contacts and angles.

    The same as FRACTAL's predict_from_sequence: one sequence, BOS + residues + EOS, the last
    layer's representation of each residue.
    """
    ids = torch.tensor([[CLS, *(RESIDUE_IDS[aa] for aa in sequence), EOS]], device="cuda")
    with torch.no_grad():
        reps = esm(input_ids=ids, attention_mask=torch.ones_like(ids)).last_hidden_state[:, 1:-1].float()
        mask = torch.ones(reps.shape[:2], dtype=torch.bool, device="cuda")
        dist, contact = heads.pairwise_head(reps, mask)
        out = {
            "distance_logits": dist,
            "contact_logits": contact,
            "torsion_angles": heads.torsion_head(reps, mask),
            "confidence": heads.confidence_head(reps, mask),
        }
    return {k: v[0].float().cpu().numpy() for k, v in out.items()}


def run(sequence_text: str, steps) -> dict:
    """Both stages, and everything the site and the demo show."""
    started = time.perf_counter()
    sequence = ff.read_sequence(sequence_text, min_len=MIN_LEN, max_len=MAX_LEN)
    steps = int(steps or 0)
    steps = min(MAX_STEPS, max(MIN_STEPS, steps)) if steps else DEFAULT_STEPS

    out = {k: torch.from_numpy(v) for k, v in predict(sequence).items()}
    predicted = time.perf_counter()

    atoms, trace = ff.fold(
        sequence=sequence,
        distance_logits=out["distance_logits"],
        contact_logits=out["contact_logits"],
        torsion_angles=out["torsion_angles"],
        confidence=out["confidence"],
        steps=steps,
        fast=FAST,
    )
    folded = time.perf_counter()
    probs = ff.contact_probabilities(out["contact_logits"])
    return {
        "model": MODEL_NAME,
        "sequence": sequence,
        "length": len(sequence),
        "pdb": ff.to_pdb(sequence, atoms, model_name=MODEL_NAME),
        "frames": [np.round(f.astype(np.float64), 1).reshape(-1).tolist() for f in ff.superpose(trace)],  # float64 first, or 30.1 comes out as 30.100000381…
        "contacts": ff.contact_map(probs),
        "longRangeContacts": ff.long_range_contacts(probs),
        "steps": steps,
        "seconds": {
            "predict": round(predicted - started, 2),
            "fold": round(folded - predicted, 2),
            "total": round(folded - started, 2),
        },
        "_probs": probs,  # for the demo page only; removed from API answers
    }


# --- API -----------------------------------------------------------------------------------------

def fold_api(sequence, steps) -> dict:
    try:
        result = run(sequence, steps)
    except ff.BadSequence as e:
        return {"error": "bad_request", "message": str(e)}
    result.pop("_probs")
    return result


def examples_api() -> list[dict]:
    return EXAMPLES


# --- Demo ----------------------------------------------------------------------------------------

def viewer(pdb_path: str) -> str:
    """FRACTAL's own NGL viewer page, in a frame."""
    page = write_ngl_html(pdb_path=pdb_path, out_html=pdb_path.replace(".pdb", ".html"), title=MODEL_NAME)
    return (
        f'<iframe srcdoc="{html.escape(page.read_text(), quote=True)}" '
        'style="width:100%;height:520px;border:0;border-radius:12px"></iframe>'
    )


def fold_ui(sequence, steps):
    try:
        r = run(sequence, steps)
    except ff.BadSequence as e:
        raise gr.Error(str(e))
    folder = tempfile.mkdtemp()
    pdb_path = os.path.join(folder, f"fractal-{r['length']}aa.pdb")
    with open(pdb_path, "w") as f:
        f.write(r["pdb"])
    contacts = (255 - np.clip(np.rint(r["_probs"] * 255), 0, 255)).astype(np.uint8)  # dark = in contact
    s = r["seconds"]
    info = (
        f"**{MODEL_NAME}** · {r['length']} residues · {r['longRangeContacts']} long-range contacts · "
        f"{r['steps']} folding rounds · {s['predict']}s to predict, {s['fold']}s to fold"
    )
    return viewer(pdb_path), contacts, pdb_path, info


with gr.Blocks(title="FRACTAL", theme=gr.themes.Base(), css=".info { opacity: .7 }") as demo:
    gr.Markdown(
        "# FRACTAL\n"
        "Predicts a protein's backbone from its amino-acid sequence. ESM-2 3B reads the sequence, my heads "
        "predict the distances, contacts and angles between residues, and a physics-guided step folds those "
        "into 3D coordinates. A lightweight research model: it doesn't aim to match AlphaFold."
    )
    with gr.Row():
        with gr.Column(scale=2):
            sequence_in = gr.Textbox(
                label="Sequence",
                lines=5,
                placeholder="One-letter amino-acid codes, or a FASTA record",
                value=EXAMPLES[0]["sequence"],
            )
            steps_in = gr.Slider(MIN_STEPS, MAX_STEPS, value=DEFAULT_STEPS, step=50, label="Folding rounds")
            go = gr.Button("Fold", variant="primary")
            gr.Examples([[e["sequence"]] for e in EXAMPLES], inputs=sequence_in, example_labels=[e["name"] for e in EXAMPLES])
            contacts_out = gr.Image(label="Predicted contacts", type="numpy", image_mode="L", height=300)
        with gr.Column(scale=3):
            viewer_out = gr.HTML()
            info_out = gr.Markdown(elem_classes="info")
            pdb_out = gr.File(label="PDB (backbone only)")

    for trigger in (go.click, sequence_in.submit):
        trigger(fold_ui, [sequence_in, steps_in], [viewer_out, contacts_out, pdb_out, info_out], show_api=False, concurrency_limit=1)

    # The JSON API. Hidden components, so it works the same in any Gradio version.
    with gr.Group(visible=False):
        api_in = [gr.Textbox(label="sequence"), gr.Number(label="steps", precision=0)]
        api_out = gr.JSON(label="result")
        api_go = gr.Button()
        examples_go = gr.Button()
    api_go.click(fold_api, api_in, api_out, api_name="fold", concurrency_limit=2)
    examples_go.click(examples_api, None, api_out, api_name="examples")

demo.queue(max_size=20).launch()
