---
title: FRACTAL
emoji: 🧬
colorFrom: gray
colorTo: green
sdk: gradio
sdk_version: 5.50.0
app_file: app.py
pinned: false
short_description: Protein backbone prediction from sequence, on ZeroGPU
models:
  - HuxleyResearch/FRACTAL-1-3B
  - facebook/esm2_t36_3B_UR50D
# Downloaded when the Space is built, so restarts don't wait on ~11 GB of ESM-2 weights.
# (Only the files the Space uses: the ESM repo also holds a TensorFlow copy that isn't needed.)
preload_from_hub:
  - facebook/esm2_t36_3B_UR50D config.json,vocab.txt,tokenizer_config.json,special_tokens_map.json,pytorch_model.bin.index.json,pytorch_model-00001-of-00002.bin,pytorch_model-00002-of-00002.bin
  - HuxleyResearch/FRACTAL-1-3B checkpoint/config.json,checkpoint/pytorch_model.bin
---

# FRACTAL

Predicts a protein's backbone from its amino-acid sequence, running on ZeroGPU. The page is a
demo; `app.py` also serves a small JSON API that Bloom, the agent on
[aayanmishra.com](https://www.aayanmishra.com), calls when a visitor asks it to fold a protein.

1. **Predict** (GPU, about a second): ESM-2 3B reads the sequence, and FRACTAL's heads predict the
   distances, contacts and backbone angles between residues.
2. **Fold** (CPU, a few seconds): a physics-guided optimisation turns those into 3D coordinates.
   It's FRACTAL's own `fold_from_constraints`, with the backbone rebuilt from its angles all at once
   rather than atom by atom, which gives the same atoms about 20–30× faster (`fast_fold.py`). The
   Space checks the two agree when it starts, and uses FRACTAL's own version if they ever don't.

## Setting it up

1. Create a Gradio Space and upload these four files: `app.py`, `fast_fold.py`, `requirements.txt`
   and this `README.md`.
2. In **Settings → Space hardware**, choose **ZeroGPU** (needs a PRO account or an organization).

## API

Send `Authorization: Bearer hf_...` with each request, so GPU time comes out of that account's
ZeroGPU allowance rather than an anonymous one.

```bash
curl -s -X POST https://<owner>-<space>.hf.space/gradio_api/call/fold \
  -H "Authorization: Bearer $HF_TOKEN" -H "Content-Type: application/json" \
  -d '{"data": ["MQIFVKTLTGKTITLEVEPSDTIENVKAKIQDKEGIPPDQQRLIFAGKQLEDGRTLSDYNIQKESTLHLVLRLRGG", 0]}'
# -> {"event_id": "..."}

curl -sN https://<owner>-<space>.hf.space/gradio_api/call/fold/<event_id> \
  -H "Authorization: Bearer $HF_TOKEN"
# event: complete
# data: [{"model": "FRACTAL-1-3B", "length": 76, "pdb": "...", "frames": [...], "contacts": {...}, ...}]
```

The inputs, in order: `sequence` (one-letter codes, 10–400 residues; FASTA headers, spaces and
numbers are ignored) and `steps` (folding rounds, 0 for FRACTAL's default of 500, otherwise
100–1000). A sequence that can't be folded comes back as `{"error": "bad_request", "message": "..."}`.

The answer has the backbone as a PDB file (N, CA, C, O, with each residue's real name), the Cα
trace at 13 points as it folds (superposed on the final shape), the predicted contact map (one
byte per cell, at most 128×128), the number of long-range contacts (pairs 12 or more residues
apart), and timings. See the top of `app.py` for every field.

`POST /gradio_api/call/examples` with `{"data": []}` lists the example proteins.

## Limits

- FRACTAL is a lightweight research model trained on about 1,000 structures. It predicts the
  backbone only and doesn't aim to match AlphaFold's accuracy.
- Its confidence head isn't trained (the training loss covers distances, contacts and angles), so
  no confidence score is reported.
