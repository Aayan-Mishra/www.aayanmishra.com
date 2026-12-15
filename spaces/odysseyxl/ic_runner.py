"""Runs NVIDIA's Open-H3-Regenerate-2K-IC infer.py on one GPU, fitted to ZeroGPU's 96 GB card.

    python ic_runner.py <code dir> -- <infer.py arguments>

infer.py is NVIDIA's, unchanged. Before running it this swaps three of its helpers:

- The H3 transformer (66 GB in bfloat16) and the Qwen3-VL text encoder (66 GB) load straight onto the GPU
  instead of through the computer's memory first, which may not hold them.
- The IC LoRA is merged into the transformer's weights on the GPU, instead of kept beside them in 32-bit
  (8 GB). NVIDIA's lora.py notes this gives the same result up to the weights' rounding.
- The clip is written at a smaller file size (CRF 20 rather than 12), since it's sent to a browser.

The caller picks PyTorch's own attention (`--attention native`) and the released VAE decoder
(`--vae standard`), because NVIDIA's faster kernels are for other GPUs.
"""

import runpy
import sys
from pathlib import Path

import torch
from safetensors.torch import load_file


def main() -> None:
    code = Path(sys.argv[1])
    args = sys.argv[sys.argv.index("--") + 1:]
    sys.path.insert(0, str(code))

    import diffusers
    from ref2va_ic import encode, lora, media

    transformer_cls = diffusers.MiniMaxH3Transformer3DModel
    load_transformer = transformer_cls.from_pretrained.__func__

    def transformer_on_gpu(cls, *a, **kw):
        kw.setdefault("device_map", "cuda")
        return load_transformer(cls, *a, **kw)

    transformer_cls.from_pretrained = classmethod(transformer_on_gpu)

    load_text_encoder = encode.load_text_encoder

    def text_encoder_on_gpu(model_dir, device="cuda"):
        from diffusers.modular_pipelines.minimax_h3.encoders import MiniMaxH3Ref2VATextEncoderStep

        try:
            encoder = MiniMaxH3Ref2VATextEncoderStep().init_pipeline(str(model_dir))
            others = [n for n in encoder.component_names if n != "text_encoder"]
            encoder.load_components(names=["text_encoder"], dtype=torch.bfloat16,
                                    pretrained_model_name_or_path=str(model_dir), device_map="cuda")
            if others:
                encoder.load_components(names=others, pretrained_model_name_or_path=str(model_dir))
            encoder.text_encoder.to(device)
            return encoder
        except Exception as e:  # noqa: BLE001
            print(f"[runner] text encoder straight to the GPU failed ({e!r}); loading it NVIDIA's way", flush=True)
            torch.cuda.empty_cache()
            return load_text_encoder(model_dir, device)

    encode.load_text_encoder = text_encoder_on_gpu

    def merged_lora(model, path, alpha=384.0):
        device = torch.device("cuda")
        model.to(device)
        state = load_file(str(path), device="cpu")
        roots = sorted(k[: -len(lora.A)] for k in state if k.endswith(lora.A))
        assert len(roots) == 312 and set(state) == {r + s for r in roots for s in (lora.A, lora.B)}, len(roots)
        with torch.no_grad():
            for root in roots:
                layer = model.get_submodule(root[len("transformer."):])
                a = state[root + lora.A].to(device, torch.float32)
                b = state[root + lora.B].to(device, torch.float32)
                assert isinstance(layer, torch.nn.Linear) and a.shape[1] == layer.in_features \
                    and b.shape[0] == layer.out_features, root
                merged = layer.weight.float().addmm_(b, a, alpha=alpha / a.shape[0])
                layer.weight.copy_(merged.to(layer.weight.dtype))
                del merged, a, b
        torch.cuda.empty_cache()
        print(f"[runner] IC LoRA merged into {len(roots)} linears; "
              f"{torch.cuda.memory_allocated() / 2**30:.1f} GB on the GPU", flush=True)
        return len(roots)

    lora.install = merged_lora

    write_video = media.write_video

    def smaller_video(frames, path, audio_from=None, crf=12):
        return write_video(frames, path, audio_from=audio_from, crf=max(crf, 20))

    media.write_video = smaller_video

    sys.argv = [str(code / "infer.py"), *args]
    runpy.run_path(str(code / "infer.py"), run_name="__main__")


if __name__ == "__main__":
    main()
