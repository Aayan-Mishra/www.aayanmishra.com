"""FRACTAL's folding step, made fast enough to answer within a web request.

`fold()` runs the same optimisation as `fractal.geometry.folding.fold_from_constraints`: the same
energy (distance restraints weighted by contacts, a soft clash term, a pull towards the predicted
torsions), the same Adam settings and the same number of rounds. The one change is how the
backbone is rebuilt from torsions on each round. FRACTAL places the atoms one by one in a Python
loop; `build_backbone()` writes each placement as a rigid transform and chains them all at once,
which gives the same atoms (to float precision) about 20-30 times faster. `self_check()` compares
the two when the Space starts, and app.py falls back to FRACTAL's own builder if they ever differ.

Also here: reading a sequence, writing the PDB file, and the small summaries the site shows.
"""

from __future__ import annotations

import base64
import math
import re

import numpy as np
import torch
from fractal.geometry.folding import (
    FoldingSettings,
    _bin_centers,
    _build_backbone_from_torsions,
    _sin_cos_to_angle,
)

AMINO_ACIDS = "ACDEFGHIKLMNPQRSTVWY"
THREE_LETTER = {
    "A": "ALA", "C": "CYS", "D": "ASP", "E": "GLU", "F": "PHE", "G": "GLY", "H": "HIS", "I": "ILE",
    "K": "LYS", "L": "LEU", "M": "MET", "N": "ASN", "P": "PRO", "Q": "GLN", "R": "ARG", "S": "SER",
    "T": "THR", "V": "VAL", "W": "TRP", "Y": "TYR",
}


class BadSequence(ValueError):
    pass


def read_sequence(text: str, *, min_len: int, max_len: int) -> str:
    """A protein sequence from pasted text or FASTA: header lines, spaces and numbers are ignored."""
    lines = [ln for ln in str(text or "").splitlines() if not ln.lstrip().startswith(">")]
    seq = re.sub(r"[\s\d*]", "", "".join(lines)).upper()
    if not seq:
        raise BadSequence("Paste a protein sequence first, in one-letter amino-acid codes.")
    bad = sorted(set(seq) - set(AMINO_ACIDS))
    if bad:
        raise BadSequence(
            f"{', '.join(bad[:6])} {'isn' if len(bad) == 1 else 'aren'}'t one of the 20 standard amino acids. "
            "Use one-letter codes, like MQIFVKTLTG."
        )
    if len(seq) < min_len:
        raise BadSequence(f"That's {len(seq)} residues; FRACTAL needs at least {min_len}.")
    if len(seq) > max_len:
        raise BadSequence(f"That's {len(seq)} residues; this demo folds up to {max_len}.")
    return seq


# --- The backbone, all at once -------------------------------------------------------------------

def _frame(a: torch.Tensor, b: torch.Tensor, c: torch.Tensor) -> torch.Tensor:
    """The frame FRACTAL's place_atom builds at c from (a, b, c), as columns (bc, m, n)."""
    bc = c - b
    bc = bc / bc.norm(dim=-1, keepdim=True).clamp(min=1e-8)
    n = torch.cross(b - a, c - b, dim=-1)
    n = n / n.norm(dim=-1, keepdim=True).clamp(min=1e-8)
    m = torch.cross(n, -bc, dim=-1)
    return torch.stack([bc, m, n], dim=-1)


def _offset(length: float, angle: float, dihedral: torch.Tensor) -> torch.Tensor:
    """Where place_atom puts the new atom, in the frame at c."""
    sa = math.sin(angle)
    return torch.stack(
        [torch.full_like(dihedral, -math.cos(angle)), sa * torch.cos(dihedral), sa * torch.sin(dihedral)], -1
    ) * length


def _steps(length: float, angle: float, dihedral: torch.Tensor) -> torch.Tensor:
    """Each placement as a 4x4 transform: the next frame, written in the current one.

    Every frame place_atom builds has the same handedness, so a placement doesn't depend on where
    the chain is: it can be worked out once from a reference frame (a = (-1, 1, 0), b = (-1, 0, 0),
    c = 0, whose frame is diag(1, -1, 1)) and reused anywhere along the chain.
    """
    k, like = dihedral.shape[0], dihedral
    ref = torch.diag(torch.tensor([1.0, -1.0, 1.0])).to(like)
    v = _offset(length, angle, dihedral)
    new_frame = _frame(
        torch.tensor([-1.0, 0.0, 0.0]).to(like).expand(k, 3),  # b
        torch.zeros(k, 3).to(like),                             # c
        v @ ref.T,                                              # the new atom
    )
    t = torch.zeros(k, 4, 4).to(like)
    t[:, :3, :3] = ref.T @ new_frame
    t[:, :3, 3] = v
    t[:, 3, 3] = 1.0
    return t


def _running_products(m: torch.Tensor) -> torch.Tensor:
    """p[k] = m[0] @ m[1] @ ... @ m[k], in log2(len) batched steps."""
    p, off = m, 1
    while off < m.shape[0]:
        p = torch.cat([p[:off], p[:-off] @ p[off:]], dim=0)
        off *= 2
    return p


def build_backbone(*, sequence_len: int, phi: torch.Tensor, psi: torch.Tensor, settings: FoldingSettings) -> torch.Tensor:
    """The same atoms as FRACTAL's _build_backbone_from_torsions: (L, 4, 3) in order N, CA, C, O."""
    L, dev, dt = int(sequence_len), phi.device, phi.dtype
    n0 = torch.tensor([0.0, 0.0, 0.0], device=dev, dtype=dt)
    ca0 = torch.tensor([settings.bond_n_ca, 0.0, 0.0], device=dev, dtype=dt)
    ang = math.radians(settings.angle_n_ca_c)
    c0 = ca0 + torch.tensor(
        [settings.bond_ca_c * math.cos(math.pi - ang), settings.bond_ca_c * math.sin(math.pi - ang), 0.0],
        device=dev,
        dtype=dt,
    )
    start = torch.eye(4, device=dev, dtype=dt)
    start[:3, :3] = _frame(n0, ca0, c0)
    start[:3, 3] = c0

    if L == 1:
        ncac = torch.stack([n0, ca0, c0])[None]
        frames_at_c = start[None]
    else:
        omega = torch.full((L - 1,), math.radians(settings.omega_trans), device=dev, dtype=dt)
        place_n = _steps(settings.bond_c_n, math.radians(settings.angle_ca_c_n), psi[:-1])
        place_ca = _steps(settings.bond_n_ca, math.radians(settings.angle_c_n_ca), omega)
        place_c = _steps(settings.bond_ca_c, math.radians(settings.angle_n_ca_c), phi[1:])
        chain = torch.stack([place_n, place_ca, place_c], dim=1).reshape(3 * (L - 1), 4, 4)  # N1, CA1, C1, N2, ...
        world = start @ _running_products(chain)
        ncac = torch.cat([torch.stack([n0, ca0, c0]), world[:, :3, 3]], dim=0).reshape(L, 3, 3)
        frames_at_c = torch.cat([start[None], world[2::3]], dim=0)

    o_offset = _offset(settings.bond_c_o, math.radians(settings.angle_ca_c_o), torch.zeros(1, device=dev, dtype=dt))[0]
    o = frames_at_c[:, :3, 3] + frames_at_c[:, :3, :3] @ o_offset
    return torch.cat([ncac, o[:, None]], dim=1)


def self_check() -> float:
    """Largest difference (Å) between build_backbone and FRACTAL's builder, on random torsions."""
    g = torch.Generator().manual_seed(0)
    settings = FoldingSettings(num_bins=64)
    worst = 0.0
    for L in (1, 2, 7, 60):
        phi = (torch.rand(L, generator=g, dtype=torch.float64) * 2 - 1) * math.pi
        psi = (torch.rand(L, generator=g, dtype=torch.float64) * 2 - 1) * math.pi
        ours = build_backbone(sequence_len=L, phi=phi, psi=psi, settings=settings)
        theirs = _build_backbone_from_torsions(sequence_len=L, phi=phi, psi=psi, settings=settings)
        worst = max(worst, float((ours - theirs).abs().max()))
    return worst


# --- Folding -------------------------------------------------------------------------------------

def fold(
    *,
    sequence: str,
    distance_logits: torch.Tensor,  # (L, L, bins)
    contact_logits: torch.Tensor,   # (L, L)
    torsion_angles: torch.Tensor,   # (L, 4): sin phi, cos phi, sin psi, cos psi
    confidence: torch.Tensor | None,  # (L,)
    steps: int = 500,
    lr: float = 1e-2,
    snapshots: int = 12,
    fast: bool = True,
) -> tuple[np.ndarray, list[np.ndarray]]:
    """fold_from_constraints, step for step, plus snapshots of the Cα trace along the way.

    Returns the final backbone (L, 4, 3) and `snapshots + 1` Cα traces from start to finish.
    """
    builder = build_backbone if fast else _build_backbone_from_torsions
    L = len(sequence)
    with torch.enable_grad():
        settings = FoldingSettings(num_bins=int(distance_logits.shape[-1]))
        centers = _bin_centers(settings.num_bins, settings.d_min, settings.d_max, torch.device("cpu"))
        probs = torch.softmax(distance_logits.float(), dim=-1)
        d_target = (probs * centers).sum(dim=-1).to(torch.float32)

        phi0 = _sin_cos_to_angle(torsion_angles[:, 0:2].float())
        psi0 = _sin_cos_to_angle(torsion_angles[:, 2:4].float())
        phi0[0] = 0.0
        psi0[-1] = 0.0
        phi = torch.nn.Parameter(phi0.clone())
        psi = torch.nn.Parameter(psi0.clone())
        opt = torch.optim.Adam([phi, psi], lr=float(lr))

        pair_w = 0.5 + 0.5 * torch.sigmoid(contact_logits.float()).clamp(0.0, 1.0)
        if confidence is not None:
            conf = torch.sigmoid(confidence.float())
            pair_w = pair_w * (conf[:, None] * conf[None, :])
        sep = torch.arange(L)
        valid = (sep[None, :] - sep[:, None]).abs() >= 3

        every = max(1, math.ceil(steps / max(1, snapshots)))
        trace: list[np.ndarray] = []
        for i in range(int(steps)):
            opt.zero_grad(set_to_none=True)
            atoms = builder(sequence_len=L, phi=phi, psi=psi, settings=settings)
            ca = atoms[:, 1, :]
            if i % every == 0:
                trace.append(ca.detach().numpy().copy())
            d_ca = torch.cdist(ca[None], ca[None]).squeeze(0).clamp(min=1e-6)
            e_dist = (pair_w[valid] * (d_ca[valid] - d_target[valid]).pow(2)).mean()
            e_clash = torch.relu(3.5 - d_ca)[valid].pow(2).mean()
            e_reg = 0.05 * ((phi - phi0).pow(2).mean() + (psi - psi0).pow(2).mean())
            (e_dist + 0.1 * e_clash + e_reg).backward()
            opt.step()

    final = builder(sequence_len=L, phi=phi.detach(), psi=psi.detach(), settings=settings)
    atoms = final.detach().numpy().astype(np.float32)
    trace.append(atoms[:, 1].copy())
    return atoms, trace


def superpose(trace: list[np.ndarray]) -> list[np.ndarray]:
    """Every snapshot turned and moved onto the last one (Kabsch), centred on the origin, so the
    fold plays in place instead of swinging around the first residue."""
    target = trace[-1] - trace[-1].mean(axis=0)
    out = []
    for x in trace:
        x = x - x.mean(axis=0)
        u, _, vt = np.linalg.svd(x.T @ target)
        d = np.sign(np.linalg.det(u @ vt)) or 1.0
        rot = u @ np.diag([1.0, 1.0, d]) @ vt
        out.append((x @ rot).astype(np.float32))
    return out


# --- What the site and the demo show -------------------------------------------------------------

def to_pdb(sequence: str, atoms: np.ndarray, *, model_name: str) -> str:
    """A PDB file of the backbone (N, CA, C, O), with each residue's real name."""
    lines = [
        f"REMARK   1 PREDICTED BY {model_name.upper()} FROM SEQUENCE ALONE",
        "REMARK   1 BACKBONE ONLY (N, CA, C, O). A RESEARCH MODEL, NOT AN EXPERIMENTAL STRUCTURE.",
    ]
    serial = 1
    for i, aa in enumerate(sequence):
        for j, name in enumerate(("N", "CA", "C", "O")):
            x, y, z = (float(v) for v in atoms[i, j])
            # PDB's fixed columns: the name in 13-16 (one-letter elements start in 14), the
            # coordinates in 31-54, the element in 77-78.
            lines.append(
                f"ATOM  {serial:5d}  {name:<3s} {THREE_LETTER[aa]} A{i + 1:4d}    "
                f"{x:8.3f}{y:8.3f}{z:8.3f}{1.0:6.2f}{0.0:6.2f}          {name[0]:>2s}"
            )
            serial += 1
    lines += [f"TER   {serial:5d}      {THREE_LETTER[sequence[-1]]} A{len(sequence):4d}", "END"]
    return "\n".join(lines) + "\n"


def contact_probabilities(contact_logits: torch.Tensor) -> np.ndarray:
    p = torch.sigmoid(contact_logits.float()).numpy()
    return (p + p.T) / 2


def long_range_contacts(p: np.ndarray, *, min_separation: int = 12, threshold: float = 0.5) -> int:
    """Residue pairs at least `min_separation` apart along the chain that FRACTAL predicts are in contact."""
    return int(np.triu(p >= threshold, k=min_separation).sum())


def contact_map(p: np.ndarray, *, size: int = 128) -> dict:
    """The contact map shrunk to at most size×size (keeping the strongest contact in each block),
    as one byte per cell, base64."""
    L = p.shape[0]
    n = min(L, size)
    edges = np.linspace(0, L, n + 1).astype(int)[:-1]
    pooled = np.maximum.reduceat(np.maximum.reduceat(p, edges, axis=0), edges, axis=1)
    data = np.clip(np.rint(pooled * 255), 0, 255).astype(np.uint8)
    return {"size": n, "data": base64.b64encode(data.tobytes()).decode()}
