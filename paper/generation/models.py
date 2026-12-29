"""One network, three ways to teach it. Only the teaching differs between the learned arms, so a difference between them comes from it.

`flow`         learns people's movements alone (conditional flow matching, Lipman et al., ICLR 2023). It never sees a judge.
`gan`          the same network from nothing against critics alone (relativistic pairing with penalties on both sides, Huang et al.,
               NeurIPS 2024). The classic way, kept to see whether it runs into few shapes.
`adversarial`  starts from `flow` and goes on with four losses: people's movements (the largest), critics, the distributions of
               speed, time and turning, and variety. Critics are taught here, on the people who teach the generators. The detectors that
               judge the result are others, taught later on other people (detect.py).
"""

from __future__ import annotations

import copy
import math
import time

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

from movement import STEPS, Way, decode, place

COND = 4
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
STEPS_OF = {"flow": 16, "gan": 1, "adversarial": 2}  # from noise to a movement
torch.backends.cuda.matmul.allow_tf32 = True


class Block(nn.Module):
    def __init__(self, width: int, heads: int):
        super().__init__()
        self.norm1, self.norm2 = nn.LayerNorm(width, elementwise_affine=False), nn.LayerNorm(width, elementwise_affine=False)
        self.heads, self.qkv, self.out = heads, nn.Linear(width, 3 * width), nn.Linear(width, width)
        self.mlp = nn.Sequential(nn.Linear(width, 3 * width), nn.GELU(), nn.Linear(3 * width, width))
        self.shift = nn.Linear(width, 6 * width)
        nn.init.zeros_(self.shift.weight); nn.init.zeros_(self.shift.bias)

    def forward(self, x: torch.Tensor, c: torch.Tensor) -> torch.Tensor:
        a, b, g, d, e, h = self.shift(F.silu(c))[:, None].chunk(6, -1)
        n, t, w = x.shape
        q, k, v = self.qkv(self.norm1(x) * (1 + b) + a).view(n, t, 3, self.heads, w // self.heads).permute(2, 0, 3, 1, 4)
        # Queries and keys of one length: without it the loss jumped back up after some thousand steps.
        q, k = (F.normalize(s, dim=-1) * (w // self.heads) ** 0.5 for s in (q, k))
        x = x + (1 + g) * self.out(F.scaled_dot_product_attention(q, k, v).transpose(1, 2).reshape(n, t, w))
        return x + (1 + h) * self.mlp(self.norm2(x) * (1 + e) + d)


class Net(nn.Module):
    """[N, STEPS, 3] noise or half-finished movement, time of the flow, condition -> [N, STEPS, 3]."""

    def __init__(self, width: int = 160, depth: int = 5, heads: int = 5, channels: int = 3):
        super().__init__()
        self.size = {"width": width, "depth": depth, "heads": heads, "channels": channels}
        self.into = nn.Linear(channels, width)
        self.where = nn.Parameter(torch.randn(1, STEPS, width) * 0.02)
        self.when = nn.Sequential(nn.Linear(64, width), nn.SiLU(), nn.Linear(width, width))
        self.about = nn.Sequential(nn.Linear(COND, width), nn.SiLU(), nn.Linear(width, width))
        self.blocks = nn.ModuleList(Block(width, heads) for _ in range(depth))
        self.norm, self.out = nn.LayerNorm(width), nn.Linear(width, channels)
        nn.init.zeros_(self.out.bias)
        nn.init.normal_(self.out.weight, std=0.02)

    def forward(self, x: torch.Tensor, when: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        f = when[:, None] * torch.exp(torch.linspace(0, math.log(1000), 32, device=x.device))[None]
        c = self.when(torch.cat([f.sin(), f.cos()], -1)) + self.about(cond)
        h = self.into(x) + self.where
        for block in self.blocks:
            h = block(h, c)
        return self.out(self.norm(h))


def run(net: Net, noise: torch.Tensor, cond: torch.Tensor, steps: int) -> torch.Tensor:
    """From noise to a movement. One step is what a GAN does; more are the flow (midpoint rule)."""
    x, n = noise, len(noise)
    if steps == 1:
        return net(x, torch.zeros(n, device=x.device), cond)
    for i in range(steps):
        a, h = i / steps, 1 / steps
        half = x + h / 2 * net(x, torch.full((n,), a, device=x.device), cond)
        x = x + h * net(half, torch.full((n,), a + h / 2, device=x.device), cond)
    return x


def moments(x: torch.Tensor) -> torch.Tensor:
    """[N, STEPS, 3] -> [N, K]: differentiable numbers about time, speed and turning, for comparing whole distributions."""
    steps, lasting = torch.sinh(x[..., :2].clamp(-4, 4) * 2.5) * 0.004, x[..., 2].mean(1)
    speed = steps.pow(2).sum(-1).add(1e-10).sqrt()
    change = steps.diff(dim=1).pow(2).sum(-1).add(1e-10).sqrt()
    at = torch.linspace(0, 1, STEPS, device=x.device)
    share = speed / speed.sum(1, keepdim=True)
    across = steps[..., 1].cumsum(1)
    soft_peak = (speed * 200).logsumexp(1) / 200
    still = torch.sigmoid((0.002 - speed) * 2000)
    return torch.stack([lasting, speed.sum(1).log(), soft_peak.log(), (share * at).sum(1), change.sum(1).log(), across.abs().amax(1).add(1e-4).log(),
                        steps[..., 0].clamp(max=0).sum(1).neg().add(1e-4).log(), still.mean(1), still[:, -10:].mean(1)], 1)


def sliced(a: torch.Tensor, b: torch.Tensor, lines: int = 48) -> torch.Tensor:
    """Distance of two clouds of numbers along random lines (sliced Wasserstein)."""
    mean, std = b.mean(0, keepdim=True).detach(), b.std(0, keepdim=True).detach().clamp(min=0.05)
    w = F.normalize(torch.randn(a.shape[1], lines, device=a.device), dim=0)
    return (((a - mean) / std @ w).sort(0).values - ((b - mean) / std @ w).sort(0).values).abs().mean()


def variety(x: torch.Tensor, z: torch.Tensor) -> torch.Tensor:
    """How much two movements differ for how much their noise differs. Falls to nothing when a model knows one shape only."""
    other = torch.roll(x, 1, 0)
    return ((x - other).abs().mean((1, 2)) / (z - torch.roll(z, 1, 0)).abs().mean((1, 2))).mean()


class Critic(nn.Module):
    """Convolutions with growing reach: the last ones see the whole movement."""

    def __init__(self, channels: int, width: int = 96):
        super().__init__()
        self.into = nn.Conv1d(channels + COND, width, 1)
        self.layers = nn.ModuleList(nn.Sequential(nn.LeakyReLU(0.2), nn.Conv1d(width, width, 3, padding=d, dilation=d), nn.LeakyReLU(0.2), nn.Conv1d(width, width, 1)) for d in (1, 2, 4, 8, 16))
        self.out = nn.Sequential(nn.LeakyReLU(0.2), nn.Linear(2 * width, width), nn.LeakyReLU(0.2), nn.Linear(width, 1))

    def forward(self, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        h = self.into(torch.cat([x.transpose(1, 2), cond[:, :, None].expand(-1, -1, x.shape[1])], 1))
        for layer in self.layers:
            h = h + layer(h)
        return self.out(torch.cat([h.mean(-1), h[..., -8:].mean(-1)], 1)).squeeze(-1)


class Views(nn.Module):
    """Three critics that look at different things: the movement as it is, how its steps change, and the coarse course of it."""

    def __init__(self):
        super().__init__()
        self.whole, self.change, self.coarse = Critic(3), Critic(6), Critic(3)

    def forward(self, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
        change = torch.cat([x, F.pad(x.diff(dim=1), (0, 0, 1, 0))], -1)
        coarse = F.avg_pool1d(x.transpose(1, 2), 4, ceil_mode=True).transpose(1, 2)
        return torch.stack([self.whole(x, cond), self.change(change, cond), self.coarse(coarse, cond)], 1)


def penalty(critic: Views, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
    x = x.detach().requires_grad_(True)
    grad, = torch.autograd.grad(critic(x, cond).sum(), x, create_graph=True)
    return grad.pow(2).sum((1, 2)).mean()


def matching(net: Net, x: torch.Tensor, cond: torch.Tensor) -> torch.Tensor:
    t = torch.rand(len(x), device=x.device)
    z = torch.randn_like(x)
    at = (1 - t)[:, None, None] * z + t[:, None, None] * x
    return F.mse_loss(net(at, t, cond), x - z)


class Batches:
    def __init__(self, x: np.ndarray, cond: np.ndarray, size: int, seed: int):
        self.x, self.cond = torch.tensor(x, device=DEVICE), torch.tensor(cond, device=DEVICE)
        self.size, self.rng = min(size, len(x)), torch.Generator(device=DEVICE).manual_seed(seed)

    def __call__(self) -> tuple[torch.Tensor, torch.Tensor]:
        i = torch.randint(len(self.x), (self.size,), device=DEVICE, generator=self.rng)
        return self.x[i], self.cond[i]


def follow(slow: Net, fast: Net, keep: float) -> None:
    with torch.no_grad():
        for a, b in zip(slow.parameters(), fast.parameters()):
            a.lerp_(b, 1 - keep)


def teach(kind: str, x: np.ndarray, cond: np.ndarray, *, steps: int, seed: int, start: Net | None = None, size: int | None = None, say=print,
          weights: dict | None = None) -> tuple[Net, list[dict]]:
    """-> the network (a running mean of it) and the course of its losses."""
    torch.manual_seed(seed)
    batch = Batches(x, cond, size or (512 if kind == "flow" else 256), seed)
    net = copy.deepcopy(start).to(DEVICE).train() if start is not None else Net().to(DEVICE)
    slow, log, began = copy.deepcopy(net).eval(), [], time.time()
    w = {"people": 1.0, "critics": 0.05, "distribution": 0.1, "variety": 0.05, "penalty": 0.5, **(weights or {})}
    rate = {"flow": 3e-4, "gan": 2e-4, "adversarial": 5e-5}[kind]
    beta = (0.9, 0.999) if kind == "flow" else (0.0, 0.99)
    opt = torch.optim.AdamW(net.parameters(), rate, betas=beta, weight_decay=1e-4 if kind == "flow" else 0.0, fused=DEVICE == "cuda")
    rise = torch.optim.lr_scheduler.LambdaLR(opt, lambda i: min(1, (i + 1) / 500) * (0.5 * (1 + math.cos(math.pi * i / steps)) if kind == "flow" else 1.0))
    critic = Views().to(DEVICE) if kind != "flow" else None
    judge = torch.optim.AdamW(critic.parameters(), 2e-4, betas=(0.0, 0.99), weight_decay=0.0) if critic else None
    count = STEPS_OF[kind]
    for i in range(steps):
        row = {}
        if critic:
            real, c = batch()
            with torch.no_grad(), torch.autocast(DEVICE, torch.bfloat16, enabled=DEVICE == "cuda"):
                fake = run(net, torch.randn_like(real), c, count)
            fake = fake.float()
            both = critic(real, c) - critic(fake, c)
            loss = F.softplus(-both).mean() + w["penalty"] / 2 * (penalty(critic, real, c) + penalty(critic, fake, c))
            judge.zero_grad(set_to_none=True); loss.backward(); judge.step()
            row["critic"] = both
        real, c = batch()
        total = 0.0
        if kind != "gan":
            with torch.autocast(DEVICE, torch.bfloat16, enabled=DEVICE == "cuda"):
                row["people"] = matching(net, real, c)
            total = total + w["people"] * row["people"]
        if critic:
            z = torch.randn_like(real)
            with torch.autocast(DEVICE, torch.bfloat16, enabled=DEVICE == "cuda"):
                fake = run(net, z, c, count)
            fake = fake.float()
            critic.requires_grad_(False)
            row["fooled"] = F.softplus(-(critic(fake, c) - critic(real, c))).mean()
            critic.requires_grad_(True)
            total = total + (1.0 if kind == "gan" else w["critics"]) * row["fooled"]
            if kind == "adversarial":
                row["distribution"], row["variety"] = sliced(moments(fake), moments(real)), variety(fake, z)
                total = total + w["distribution"] * row["distribution"] + w["variety"] * F.relu(variety(real, z).detach() - row["variety"])
        opt.zero_grad(set_to_none=True); total.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step(); rise.step(); follow(slow, net, min(0.999, (i + 1) / (i + 10)))
        if i % 250 == 0 or i == steps - 1:
            log.append({"step": i, "s": round(time.time() - began, 1), **{k: round(float(v.detach().mean()), 4) for k, v in row.items()}})
            if i % 1000 == 0 or i == steps - 1:
                say(kind, log[-1])
            lately = [r["people"] for r in log[-3:] if "people" in r]
            if i > 2000 and len(lately) == 3 and min(lately) > 1.5 * min(r["people"] for r in log if "people" in r):
                raise RuntimeError(f"{kind} came apart at step {i}: {lately}. No model is kept.")
    slow.kind = kind
    return slow, log


@torch.no_grad()
def draw(net: Net, way: Way, seed: int, steps: int | None = None, size: int = 4096) -> tuple[np.ndarray, np.ndarray]:
    """Movements for the given ways: pixels [N, LENGTH, 2] and the time each takes."""
    steps = steps or STEPS_OF[getattr(net, "kind", "flow")]
    cond, rng, out = torch.tensor(way.condition(), device=DEVICE), torch.Generator(device=DEVICE).manual_seed(seed), []
    for i in range(0, len(way), size):
        c = cond[i:i + size]
        out.append(run(net, torch.randn(len(c), STEPS, 3, device=DEVICE, generator=rng), c, steps).float().cpu().numpy())
    course, ms = decode(np.concatenate(out))
    return place(course, way), ms


def save(net: Net, path, about: dict) -> None:
    torch.save({"size": net.size, "kind": net.kind, "state": net.state_dict(), "about": about}, path)


def read(path) -> Net:
    kept = torch.load(path, map_location=DEVICE, weights_only=True)
    net = Net(**kept["size"]).to(DEVICE).eval()
    net.load_state_dict(kept["state"])
    net.kind = kept["kind"]
    return net
