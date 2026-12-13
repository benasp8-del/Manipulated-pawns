"""Sensitivity checks on existing development images, with no training."""
import argparse
import csv
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
import torch

from diagnose_v3 import mask_background, transform_tile
from train_v3 import LABELS, ROOT, save_report
from train_v4 import development, evaluate, logits, new_model, tensors, v4_tile
from generate_synthetic import render_pieces
import random


def background(tile, replacement):
    values, mask, _ = mask_background(tile)
    if replacement == "mark":
        values[mask] = .65*values[mask] + .35*np.array((239,215,70))
    else:
        values[mask] = (120, 157, 195)
    return Image.fromarray(values.astype("uint8"))


def analyze(output):
    torch.set_num_threads(4)
    groups = development()
    entries = [item for group in groups.values() for item in group]
    operations = {
        "auto_geometry": lambda im: im,
        "center": lambda im: transform_tile(im,"center"),
        "gray_background": lambda im: transform_tile(im,"gray-background"),
        "blue_background": lambda im: background(im,"blue"),
        "yellow_mark_simulation": lambda im: background(im,"mark"),
        "background_only": lambda im: transform_tile(im,"background-only"),
        "downscaled_blurred": lambda im: im.resize((32,32), Image.Resampling.BILINEAR).resize(
            (64,64), Image.Resampling.BILINEAR).filter(ImageFilter.GaussianBlur(.35)),
    }
    results = {}
    summary = json.loads((output/"summary.json").read_text())
    winner = summary["winner_by_validation_loss"]
    for variant, path in (("V3B",ROOT/"cnn-v3/V3B"), (winner,output/winner)):
        checkpoint = torch.load(path/"piece-cnn.pt",weights_only=True,map_location="cpu")
        model = new_model("V4A" if variant=="V3B" else variant).eval()
        model.load_state_dict(checkpoint["state_dict"])
        size = checkpoint["input"]
        results[variant] = {}
        for name, operation in operations.items():
            images, target, rows = tensors([(operation(im),row) for im,row in entries],size)
            results[variant][name] = evaluate(logits(model,images,"cpu"),target,rows)
        matrix = results[variant]["auto_geometry"]["confusion_matrix"]
        with (output/f"{variant}-confusion.csv").open("w",encoding="utf-8",newline="") as fp:
            writer = csv.writer(fp)
            writer.writerow(["actual/predicted",*LABELS])
            writer.writerows([[label,*row] for label,row in zip(LABELS,matrix,strict=True)])
    sprites = dict(render_pieces("cburnett"))
    rng = random.Random(410)
    synth = [v4_tile(sprites[row["label"]],rng,"green",i%2,"plain") for i,(_,row) in enumerate(entries)]
    for name, images in (("real",[im for im,_ in entries]),("synthetic",synth)):
        shares = [mask_background(im)[1].mean() for im in images]
        results[name+"_dominant_background_fraction"] = {
            "median":float(np.median(shares)), "p10":float(np.quantile(shares,.1)), "p90":float(np.quantile(shares,.9))
        }
    save_report(output/"sensitivity.json",results)
    print({name:{case:r["correct"] for case,r in cases.items()} for name,cases in results.items() if name in {"V3B",winner}})


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    analyze(parser.parse_args().output)
