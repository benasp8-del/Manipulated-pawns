"""Reproducible V4 experiments. Run from the project venv with a new output directory."""

import argparse
from collections import Counter
from io import BytesIO
import json
from pathlib import Path
import random
from time import perf_counter

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
import torch
from torch import nn
from torch.nn import functional as F

from evaluate_independent import fen_map
from generate_synthetic import MARKS, PALETTES, make_tile, render_pieces
from test_geometry import expected_positions, extract
from train_v3 import LABELS, ROOT, SmallCNN, export_and_check, save_report, summarize

SEED = 410
CLASSES = len(LABELS)


class DetailCNN(nn.Module):
    def __init__(self, split_head=False):
        super().__init__()
        self.encoder = nn.Sequential(
            nn.Conv2d(3, 16, 3, padding=1), nn.BatchNorm2d(16), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(16, 24, 3, padding=1), nn.BatchNorm2d(24), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(24, 40, 3, padding=1), nn.BatchNorm2d(40), nn.ReLU(), nn.MaxPool2d(2),
            nn.Conv2d(40, 48, 3, padding=1), nn.BatchNorm2d(48), nn.ReLU(),
            nn.AdaptiveAvgPool2d(3), nn.Flatten(), nn.Dropout(.18),
        )
        self.piece = nn.Linear(432, 6 if split_head else CLASSES)
        self.color = nn.Linear(432, 2) if split_head else None

    def forward(self, image):
        encoded = self.encoder(image)
        piece = self.piece(encoded)
        if self.color is None:
            return piece
        return (self.color(encoded).unsqueeze(2) + piece.unsqueeze(1)).flatten(1)


class StaticGridPool(nn.Module):
    """Exact 3×3 adaptive average at a fixed feature map size for ONNX."""
    def __init__(self, size):
        super().__init__()
        self.bands = [(i*size//3, ((i+1)*size+2)//3) for i in range(3)]

    def forward(self, image):
        return torch.cat([
            torch.cat([image[..., top:bottom, left:right].mean(dim=(2,3), keepdim=True)
                       for left,right in self.bands], dim=3)
            for top,bottom in self.bands
        ], dim=2)


@torch.inference_mode()
def export_checkpoint(model, path, images):
    model.eval()
    if isinstance(model, DetailCNN):
        expected = model(images.float()/255)
        index = next(i for i, layer in enumerate(model.encoder) if isinstance(layer, nn.AdaptiveAvgPool2d))
        model.encoder[index] = StaticGridPool(images.shape[-1]//8)
        torch.testing.assert_close(expected, model(images.float()/255))
    return export_and_check(model, path, images)


def new_model(variant):
    return SmallCNN() if variant == "V4A" else DetailCNN(variant == "V4C")


def v4_tile(sprite, rng, theme, tone, mark):
    resolution = rng.choice((32, 40, 56, 80, 112, 160))
    tile, _ = make_tile(sprite, rng, theme, tone, mark, resolution)
    if rng.random() < .35:
        stream = BytesIO()
        tile.save(stream, format="JPEG", quality=rng.randint(48, 94))
        stream.seek(0)
        with Image.open(stream) as compressed:
            tile = compressed.convert("RGB")
    # Include the diagonal crops we get when the detected grid is slightly off.
    margins = [rng.randint(2, 8) for _ in range(4)]
    if rng.random() < .20:
        tile = tile.filter(ImageFilter.GaussianBlur(rng.uniform(.25, .75)))
    return tile.crop((margins[0], margins[1], 64-margins[2], 64-margins[3])).resize(
        (64, 64), Image.Resampling.LANCZOS)


def synthetic(count, sheet_path):
    images, targets = [], []
    sheet = Image.new("RGB", (10*64, CLASSES*80), "#182318")
    draw = ImageDraw.Draw(sheet)
    for label, sprite in render_pieces("cburnett"):
        index = LABELS.index(label)
        rng = random.Random(f"{SEED}:{label}")
        extra = 1.25 if label.split("-")[1] in {"bishop", "rook", "queen", "king"} else 1
        draw.text((2, index*80), label, fill="white")
        for i in range(round(count*extra)):
            tile = v4_tile(sprite, rng, list(PALETTES)[i % 4], (i//4) % 2, list(MARKS)[(i//8) % 3])
            if i < 10:
                sheet.paste(tile, (i*64, index*80+14))
            images.append(tile)
            targets.append(index)
    sheet.save(sheet_path)
    return images, targets


def development():
    edges = json.loads((ROOT/"geometry-final/report.json").read_text())["rounds"]["1"]
    historical = json.loads((ROOT/"cnn-v3/summary.json").read_text())["source_split"]
    groups = {name: [] for name in ("train", "val", "historical_test", "development")}
    paths = sorted((ROOT.parent/"training-images").glob("*.png")) + sorted((ROOT/"independent-test").glob("*.png"))
    for path in paths:
        number = path.name[:2]
        split = historical.get(number, "development")
        if split == "test":
            split = "historical_test"
        geometry = edges[number]["geometry"]
        with Image.open(path) as source:
            tiles = extract(source.convert("RGB"), *(geometry[axis]["lines"] for axis in ("x", "y")), .12)
        for (square, label), image in zip(fen_map(expected_positions()[number]).items(), tiles, strict=True):
            if label != "empty":
                groups[split].append((image, {"image": number, "square": square, "label": label}))
    assert sum(map(len, groups.values())) == 544
    sources = [{row["image"] for _, row in entries} for entries in groups.values()]
    assert sum(map(len, sources)) == len(set.union(*sources))
    return groups


def encode(images, size):
    return torch.from_numpy(np.stack([
        np.asarray(image.resize((size, size), Image.Resampling.BILINEAR)).transpose(2, 0, 1)
        for image in images
    ]))


def tensors(entries, size):
    images, rows = zip(*entries)
    return encode(images, size), torch.tensor([LABELS.index(row["label"]) for row in rows]), rows


@torch.inference_mode()
def logits(model, images, device):
    model.eval()
    return torch.cat([model(x.to(device).float()/255).cpu() for x in images.split(96)])


def fit(model, real, synthetic_data, validation, device, rate, epochs, batch, synth_draws, output):
    age = 0
    best_loss = float("inf")
    history = []
    real_x, real_y, _ = real
    synth_x, synth_y = synthetic_data
    val_x, val_y, _ = validation
    generator = torch.Generator().manual_seed(SEED)
    weights = torch.bincount(real_y, minlength=CLASSES).clamp_min(1).float().rsqrt()[real_y]
    optimizer = torch.optim.AdamW(model.parameters(), lr=rate, weight_decay=.001)
    scheduler = torch.optim.lr_scheduler.ReduceLROnPlateau(optimizer, factor=.5, patience=1)
    start = perf_counter()
    for epoch in range(epochs):
        model.train()
        chosen = torch.randperm(len(synth_y), generator=generator)[:synth_draws]
        sampled = torch.multinomial(weights, len(chosen)//2, replacement=True, generator=generator)
        x = torch.cat((synth_x[chosen], real_x[sampled]))
        y = torch.cat((synth_y[chosen], real_y[sampled]))
        total_loss = 0.
        for idx in torch.randperm(len(y), generator=generator).split(batch):
            inputs = x[idx].to(device).float()/255
            # Photometric jitter preserves the annotated shape and color.
            gain = .88 + .24*torch.rand((len(idx),1,1,1), generator=generator).to(device)
            optimizer.zero_grad(set_to_none=True)
            loss = F.cross_entropy(model((inputs*gain).clamp(0,1)), y[idx].to(device), label_smoothing=.03)
            loss.backward()
            optimizer.step()
            total_loss += loss.item()*len(idx)
        val = logits(model, val_x, device)
        loss = F.cross_entropy(val, val_y).item()
        history.append({"epoch":epoch+1, "lr":optimizer.param_groups[0]["lr"], "train_loss":total_loss/len(y),
                        "val_loss":loss, "val_correct":int((val.argmax(1)==val_y).sum())})
        print(output.name, history[-1], flush=True)
        scheduler.step(loss)
        if loss < best_loss - 1e-4:
            best_loss, age = loss, 0
            torch.save({"state_dict":model.state_dict(),"labels":LABELS,"input":val_x.shape[-1]}, output/"piece-cnn.pt")
        else:
            age += 1
            if age == 4:
                break
    model.load_state_dict(torch.load(output/"piece-cnn.pt", map_location=device, weights_only=True)["state_dict"])
    return {"history":history, "seconds":perf_counter()-start, "best_epoch":min(history,key=lambda item:item["val_loss"])["epoch"]}


def evaluate(values, targets, rows):
    report = summarize(values, targets, .90, rows)
    matrix = torch.bincount(CLASSES*targets+values.argmax(1), minlength=CLASSES**2).reshape(CLASSES,CLASSES)
    report["confusion_matrix"] = matrix.tolist()
    report["threshold_sweep"] = {str(t): {k:r[k] for k in ("accepted_correct","accepted_wrong","withheld")}
                                 for t in (0.,.65,.8,.90,.95)
                                 for r in [summarize(values,targets,t,rows)]}
    return report


def main(args):
    torch.set_num_threads(args.threads)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    output = args.output
    output.mkdir(parents=True, exist_ok=False)
    images, targets = synthetic(args.per_class, output/"synthetic-contact.png")
    groups = development()
    by_group = {size:{k:tensors(v,size) for k,v in groups.items()} for size in (48,64)}
    settings = {"V4A":(48,.001), "V4B":(64,.0015), "V4C":(48,.0012)}
    all_scores, reports = {}, {}
    types = ("val", "historical_test", "development")
    for variant in ("V3B", *args.variants):
        size, rate = settings.get(variant,(48,0))
        torch.manual_seed(SEED)
        model = new_model(variant if variant != "V3B" else "V4A").to(device)
        folder = output/variant
        folder.mkdir()
        if variant == "V3B":
            model.load_state_dict(torch.load(ROOT/"cnn-v3/V3B/piece-cnn.pt", map_location=device, weights_only=True)["state_dict"])
            training = None
        else:
            training = fit(model, by_group[size]["train"], (encode(images,size),torch.tensor(targets)),
                           by_group[size]["val"],device,rate,args.epochs,args.batch,args.draws,folder)
        model_size = sum(t.numel()*t.element_size() for t in model.state_dict().values())
        data = {k:by_group[size][k] for k in types}
        all_scores[variant] = {k:logits(model,v[0],device) for k,v in data.items()}
        elapsed = []
        for _ in range(12):
            start = perf_counter()
            logits(model,data["development"][0][:32],device)
            elapsed.append((perf_counter()-start)*1000)
        report = {"training":training, "weights_bytes":model_size, "batch32_ms_median":float(np.median(elapsed)),
                  **{k:evaluate(all_scores[variant][k],*v[1:]) for k,v in data.items()}}
        reports[variant] = report
        save_report(folder/"report.json",report)
    winner = min(args.variants,key=lambda name:reports[name]["val"]["loss"])
    other = min((name for name in ("V3B",*args.variants) if name != winner),key=lambda name:reports[name]["val"]["loss"])
    # Run the alternate classifier only for weak maximum scores in production.
    cascade = {}
    for group in types:
        main, backup = all_scores[winner][group], all_scores[other][group]
        weak = main.softmax(1).max(1).values < .8
        combined = main.log_softmax(1)
        combined[weak] = (combined[weak]+backup[weak].log_softmax(1))/2
        cascade[group] = evaluate(combined,*by_group[48][group][1:])
        cascade[group]["second_model_calls"] = int(weak.sum())
    fitted = new_model(winner)
    fitted.load_state_dict(torch.load(output/winner/"piece-cnn.pt",map_location="cpu",weights_only=True)["state_dict"])
    summary = {"winner_by_validation_loss":winner,"device":str(device),"threads":args.threads,"seed":SEED,
               "labels":LABELS,"synthetic":dict(Counter(LABELS[t] for t in targets)),
               "real_sources":{k:sorted({r["image"] for _,r in v}) for k,v in groups.items()},
               "fresh_independent_test":False,"variants":reports,"V4D":{"base":winner,"backup":other,"results":cascade}}
    save_report(output/"summary.json",summary)
    summary["onnx"] = export_checkpoint(fitted,output/winner/"piece-cnn.onnx",by_group[settings[winner][0]]["val"][0])
    save_report(output/"summary.json",summary)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--per-class", type=int, default=1800)
    parser.add_argument("--epochs", type=int, default=14)
    parser.add_argument("--draws", type=int, default=3600)
    parser.add_argument("--batch", type=int, default=96)
    parser.add_argument("--threads", type=int, default=6)
    parser.add_argument("--variants", nargs="+", choices=("V4A","V4B","V4C"), default=("V4A","V4B","V4C"))
    main(parser.parse_args())
