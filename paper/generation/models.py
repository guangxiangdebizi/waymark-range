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
from dataclasses import dataclass
from typing import Callable

import numpy as np
import torch
import torch.nn.functional as F
from torch import nn

import movement
from movement import Way, decode, place

DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
STEPS_OF = {"flow": 16, "gan": 1, "adversarial": 2}  # from noise to a movement
SELDOM = 4
torch.backends.cuda.matmul.allow_tf32 = True
# Half precision only where the card has bf16 itself. Older cards (a V100) can imitate it, which is slower than full precision.
HALF = DEVICE == "cuda" and torch.cuda.is_bf16_supported(including_emulation=False)
MACHINE = {"device": torch.cuda.get_device_name() if DEVICE == "cuda" else "cpu", "precision": "bf16" if HALF else "full", "torch": str(torch.__version__)}


class Given:
    """What is known before: numbers for the whole piece [N, C], and for the second channel numbers for every step [N, T, R]."""

    def __init__(self, whole: torch.Tensor, each: torch.Tensor | None = None):
        self.whole, self.each = whole, each

    def __len__(self) -> int:
        return len(self.whole)

    def __getitem__(self, i) -> "Given":
        return Given(self.whole[i], None if self.each is None else self.each[i])

    @classmethod
    def of(cls, whole: np.ndarray, each: np.ndarray | None = None) -> "Given":
        return cls(torch.tensor(whole, device=DEVICE), None if each is None else torch.tensor(each, device=DEVICE))

    def beside(self, steps: int, scale: int = 1) -> torch.Tensor:
        """[N, C + R, steps], to stand beside a sequence."""
        whole = self.whole[:, :, None].expand(-1, -1, steps)
        if self.each is None:
            return whole
        each = self.each.transpose(1, 2)
        return torch.cat([whole, F.avg_pool1d(each, scale, ceil_mode=True) if scale > 1 else each], 1)


@dataclass
class Channel:
    """What is made: pointer movements (here) or typing (keys.py). The network and the teaching are the same for both."""
    name: str
    steps: int
    channels: int
    whole: int  # numbers known of a piece
    each: int   # numbers known of a step
    moments: Callable[[torch.Tensor, Given], torch.Tensor]
    tidy: Callable[[torch.Tensor, Given], torch.Tensor]  # what of a piece reaches a page, as far as it can be differentiated

    def net(self) -> "Net":
        return Net(channels=self.channels, steps=self.steps, whole=self.whole, each=self.each)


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
    """[N, steps, channels] noise or half-finished piece, time of the flow, what is given -> the same form."""

    def __init__(self, width: int = 160, depth: int = 5, heads: int = 5, channels: int = 3, steps: int = movement.STEPS, whole: int = 4, each: int = 0):
        super().__init__()
        self.size = {"width": width, "depth": depth, "heads": heads, "channels": channels, "steps": steps, "whole": whole, "each": each}
        self.into = nn.Linear(channels, width)
        self.where = nn.Parameter(torch.randn(1, steps, width) * 0.02)
        self.when = nn.Sequential(nn.Linear(64, width), nn.SiLU(), nn.Linear(width, width))
        self.about = nn.Sequential(nn.Linear(whole, width), nn.SiLU(), nn.Linear(width, width))
        self.beside = nn.Linear(each, width) if each else None
        self.blocks = nn.ModuleList(Block(width, heads) for _ in range(depth))
        self.norm, self.out = nn.LayerNorm(width), nn.Linear(width, channels)
        nn.init.zeros_(self.out.bias)
        nn.init.normal_(self.out.weight, std=0.02)

    def forward(self, x: torch.Tensor, when: torch.Tensor, given: Given) -> torch.Tensor:
        f = when[:, None] * torch.exp(torch.linspace(0, math.log(1000), 32, device=x.device))[None]
        c = self.when(torch.cat([f.sin(), f.cos()], -1)) + self.about(given.whole)
        h = self.into(x) + self.where
        if self.beside is not None:
            h = h + self.beside(given.each)
        for block in self.blocks:
            h = block(h, c)
        return self.out(self.norm(h))


def run(net: Net, noise: torch.Tensor, given: Given, steps: int) -> torch.Tensor:
    """From noise to a movement. One step is what a GAN does; more are the flow (midpoint rule)."""
    x, n = noise, len(noise)
    if steps == 1:
        return net(x, torch.zeros(n, device=x.device), given)
    for i in range(steps):
        a, h = i / steps, 1 / steps
        half = x + h / 2 * net(x, torch.full((n,), a, device=x.device), given)
        x = x + h * net(half, torch.full((n,), a + h / 2, device=x.device), given)
    return x


def moments(x: torch.Tensor, given: Given) -> torch.Tensor:
    """[N, STEPS, 3] -> [N, K]: differentiable numbers about time, speed and turning, for comparing whole distributions."""
    steps, lasting = torch.sinh(x[..., :2].clamp(-4, 4) * 2.5) * 0.004, x[..., 2].mean(1)
    speed = steps.pow(2).sum(-1).add(1e-10).sqrt()
    change = steps.diff(dim=1).pow(2).sum(-1).add(1e-10).sqrt()
    at = torch.linspace(0, 1, x.shape[1], device=x.device)
    share = speed / speed.sum(1, keepdim=True)
    across = steps[..., 1].cumsum(1)
    soft_peak = (speed * 200).logsumexp(1) / 200
    still = torch.sigmoid((0.002 - speed) * 2000)
    return torch.stack([lasting, speed.sum(1).log(), soft_peak.log(), (share * at).sum(1), change.sum(1).log(), across.abs().amax(1).add(1e-4).log(),
                        steps[..., 0].clamp(max=0).sum(1).neg().add(1e-4).log(), still.mean(1), still[:, -10:].mean(1)], 1)


def tidy(x: torch.Tensor, given: Given) -> torch.Tensor:
    """As movement.decode and movement.as_seen treat it: it arrives, has one duration, and lies on whole pixels somewhere. Critics
    look at this for people and for generated pieces alike. Otherwise they find the fractions of a pixel and teach nothing."""
    steps = torch.sinh(x[..., :2].clamp(-4, 4) * movement.SPREAD) * movement.FINE
    size, end = steps.abs().sum(-1, keepdim=True) + 1e-9, steps.new_tensor([1.0, 0.0])
    steps = steps + (end - steps.sum(1))[:, None] * size / size.sum(1, keepdim=True)
    distance = torch.exp(given.whole[:, :1]) * 300
    at = steps[:, :-1].cumsum(1)
    at = at + (torch.rand_like(at) - 0.5) * 0.6 / distance[:, :, None]
    at = torch.cat([at.new_zeros(len(x), 1, 2), at, end.expand(len(x), 1, 2)], 1)
    return torch.cat([torch.asinh(at.diff(dim=1) / movement.FINE) / movement.SPREAD, x[..., 2:].mean(1, keepdim=True).expand(-1, x.shape[1], -1)], -1)


POINTER = Channel("pointer", movement.STEPS, 3, 4, 0, moments, tidy)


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

    def __init__(self, channels: int, known: int, width: int = 96):
        super().__init__()
        self.into = nn.Conv1d(channels + known, width, 1)
        self.layers = nn.ModuleList(nn.Sequential(nn.LeakyReLU(0.2), nn.Conv1d(width, width, 3, padding=d, dilation=d), nn.LeakyReLU(0.2), nn.Conv1d(width, width, 1)) for d in (1, 2, 4, 8, 16))
        self.out = nn.Sequential(nn.LeakyReLU(0.2), nn.Linear(2 * width, width), nn.LeakyReLU(0.2), nn.Linear(width, 1))

    def forward(self, x: torch.Tensor, given: Given, scale: int = 1) -> torch.Tensor:
        h = self.into(torch.cat([x.transpose(1, 2), given.beside(x.shape[1], scale)], 1))
        for layer in self.layers:
            h = h + layer(h)
        return self.out(torch.cat([h.mean(-1), h[..., -8:].mean(-1)], 1)).squeeze(-1)


class Views(nn.Module):
    """Four critics that look at different things: the piece as it is, how its steps change, the coarse course of it, and the
    numbers of `moments`, which are near to those that detectors by trees decide on."""

    def __init__(self, channel: Channel):
        super().__init__()
        n, known = channel.channels, channel.whole + channel.each
        self.channel, self.whole, self.change, self.coarse = channel, Critic(n, known), Critic(2 * n, known), Critic(n, known)
        probe = channel.moments(torch.randn(2, channel.steps, n), Given(torch.zeros(2, channel.whole), torch.zeros(2, channel.steps, channel.each) if channel.each else None))
        self.scale = nn.BatchNorm1d(probe.shape[1], affine=False)
        self.numbers = nn.Sequential(nn.Linear(probe.shape[1] + channel.whole, 192), nn.LeakyReLU(0.2), nn.Linear(192, 192), nn.LeakyReLU(0.2), nn.Linear(192, 1))

    def fit(self, x: torch.Tensor, given: Given) -> None:
        """The scale of the numbers comes from people once and stays: it must not tell which batch is which."""
        self.scale.train(); self.scale.momentum = None
        with torch.no_grad():
            self.scale(self.channel.moments(self.channel.tidy(x, given), given))
        self.scale.eval()

    def forward(self, x: torch.Tensor, given: Given) -> torch.Tensor:
        change = torch.cat([x, F.pad(x.diff(dim=1), (0, 0, 1, 0))], -1)
        coarse = F.avg_pool1d(x.transpose(1, 2), 4, ceil_mode=True).transpose(1, 2)
        numbers = self.numbers(torch.cat([self.scale(self.channel.moments(x, given)).clamp(-8, 8), given.whole], 1)).squeeze(-1)
        return torch.stack([self.whole(x, given), self.change(change, given), self.coarse(coarse, given, 4), numbers], 1)


def penalty(critic: Views, x: torch.Tensor, given: Given) -> torch.Tensor:
    x = x.detach().requires_grad_(True)
    grad, = torch.autograd.grad(critic(x, given).sum(), x, create_graph=True)
    return grad.pow(2).sum((1, 2)).mean()


def matching(net: Net, x: torch.Tensor, given: Given) -> torch.Tensor:
    t = torch.rand(len(x), device=x.device)
    z = torch.randn_like(x)
    at = (1 - t)[:, None, None] * z + t[:, None, None] * x
    return F.mse_loss(net(at, t, given), x - z)


class Batches:
    def __init__(self, x: np.ndarray, given: Given, size: int, seed: int):
        self.x, self.given = torch.tensor(x, device=DEVICE), given
        self.size, self.rng = min(size, len(x)), torch.Generator(device=DEVICE).manual_seed(seed)

    def __call__(self) -> tuple[torch.Tensor, Given]:
        i = torch.randint(len(self.x), (self.size,), device=DEVICE, generator=self.rng)
        return self.x[i], self.given[i]


def follow(slow: Net, fast: Net, keep: float) -> None:
    with torch.no_grad():
        for a, b in zip(slow.parameters(), fast.parameters()):
            a.lerp_(b, 1 - keep)


def teach(kind: str, x: np.ndarray, given: np.ndarray | Given, *, channel: Channel = POINTER, steps: int, seed: int, start: Net | None = None, size: int | None = None, say=print,
          weights: dict | None = None, ahead: int = 1500) -> tuple[Net, list[dict]]:
    """-> the network (a running mean of it) and the course of its losses."""
    torch.manual_seed(seed)
    batch = Batches(x, given if isinstance(given, Given) else Given.of(given), size or (512 if kind == "flow" else 256), seed)
    net = copy.deepcopy(start).to(DEVICE).train() if start is not None else channel.net().to(DEVICE)
    slow, log, began = copy.deepcopy(net).eval(), [], time.time()
    # `critics` is the pull of the critics as a share of the pull of people's movements, measured at the last layer: a fixed weight
    # was nothing at first and too much later. The penalty is small on purpose. At 0.5 critics learned next to nothing (area 0.62 on
    # people they had not met, where trees reach 0.84), and a generator without an opponent proves nothing about opponents.
    w = {"people": 1.0, "critics": 0.5, "distribution": 0.1, "variety": 0.05, "penalty": 0.02 if kind == "gan" else 0.002, **(weights or {})}
    rate = {"flow": 3e-4, "gan": 2e-4, "adversarial": 5e-5}[kind]
    beta = (0.9, 0.999) if kind == "flow" else (0.0, 0.99)
    opt = torch.optim.AdamW(net.parameters(), rate, betas=beta, weight_decay=1e-4 if kind == "flow" else 0.0, fused=DEVICE == "cuda")
    rise = torch.optim.lr_scheduler.LambdaLR(opt, lambda i: min(1, (i + 1) / 500) * (0.5 * (1 + math.cos(math.pi * i / steps)) if kind == "flow" else 1.0))
    critic = Views(channel).to(DEVICE) if kind != "flow" else None
    judge = torch.optim.AdamW(critic.parameters(), 3e-4, betas=(0.0, 0.99), weight_decay=0.0) if critic else None
    if critic:
        critic.fit(batch.x[:8192], batch.given[:8192])
    count, clean, pull = STEPS_OF[kind], channel.tidy, 0.05
    # Critics first learn alone, `ahead` steps, against the generator as it is.
    ahead = ahead if kind == "adversarial" else 0

    def sample(z, c):
        with torch.autocast(DEVICE, torch.bfloat16, enabled=HALF):
            return run(net, z, c, count)
    sample_ = lambda z, c: sample(z, c).float()

    for i in range(-ahead, steps):
        row = {}
        if critic:
            real, c = batch()
            with torch.no_grad():
                fake = sample_(torch.randn_like(real), c)
            a, b = clean(real, c), clean(fake, c)
            both = critic(a, c) - critic(b, c)
            loss = F.softplus(-both).mean()
            if i % SELDOM == 0:  # the dearest part of a step; seldom and heavier does the same (Karras et al., CVPR 2020, "lazy regularization")
                loss = loss + SELDOM * w["penalty"] / 2 * (penalty(critic, a, c) + penalty(critic, b, c))
            judge.zero_grad(set_to_none=True); loss.backward(); judge.step()
            # Of pairs of a person's piece and a generated one, how many the critics put in the right order. Near a half: no opponent.
            row["critics_right"] = (both.mean(1) > 0).float()
            if i < 0:
                if i == -1:
                    say(kind, {"critics alone": ahead, "critics_right": round(float(row["critics_right"].mean()), 3)})
                    log.append({"step": -1, "critics_right": round(float(row["critics_right"].mean()), 4)})
                continue
        real, c = batch()
        total = 0.0
        if kind != "gan":
            with torch.autocast(DEVICE, torch.bfloat16, enabled=HALF):
                row["people"] = matching(net, real, c)
            total = total + w["people"] * row["people"]
        if critic:
            z = torch.randn_like(real)
            fake = sample_(z, c)
            critic.requires_grad_(False)
            shown = clean(fake, c)
            row["fooled"] = F.softplus(-(critic(shown, c) - critic(clean(real, c), c))).mean()
            if kind == "adversarial":
                if i % 10 == 0:
                    size = lambda loss: torch.autograd.grad(loss, net.out.weight, retain_graph=True)[0].norm()
                    pull = 0.9 * pull + 0.1 * float((w["critics"] * size(row["people"]) / (size(row["fooled"]) + 1e-8)).clamp(max=20))
                row["distribution"], row["variety"] = sliced(channel.moments(shown, c), channel.moments(clean(real, c), c)), variety(fake, z)
                total = total + w["distribution"] * row["distribution"] + w["variety"] * F.relu(variety(real, z).detach() - row["variety"])
            total = total + (1.0 if kind == "gan" else pull) * row["fooled"]
            critic.requires_grad_(True)
        opt.zero_grad(set_to_none=True); total.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step(); rise.step(); follow(slow, net, min(0.999, (i + 1) / (i + 10)))
        if i % 250 == 0 or i == steps - 1:
            log.append({"step": i, "s": round(time.time() - began, 1), **{k: round(float(v.detach().mean()), 4) for k, v in row.items()}})
            if i % 500 == 0 or i == steps - 1:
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
    given, rng, out = Given.of(way.condition()), torch.Generator(device=DEVICE).manual_seed(seed), []
    for i in range(0, len(way), size):
        c = given[i:i + size]
        out.append(run(net, torch.randn(len(c), net.size["steps"], net.size["channels"], device=DEVICE, generator=rng), c, steps).float().cpu().numpy())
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
