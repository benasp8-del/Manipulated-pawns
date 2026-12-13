"""Verify an existing V4 checkpoint without retraining."""

import argparse
import json
from pathlib import Path

import torch
from train_v3 import save_report
from train_v4 import development, export_checkpoint, new_model, tensors


def export(output):
    torch.set_num_threads(4)
    summary = json.loads((output/"summary.json").read_text())
    variant = summary["winner_by_validation_loss"]
    path = output/variant
    checkpoint = torch.load(path/"piece-cnn.pt", map_location="cpu", weights_only=True)
    model = new_model(variant).eval()
    model.load_state_dict(checkpoint["state_dict"])
    size = checkpoint["input"]
    val, *_ = tensors(development()["val"],size)
    summary["onnx"] = export_checkpoint(model,path/"piece-cnn.onnx",val)
    save_report(output/"summary.json",summary)
    print(summary["onnx"])


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output",type=Path)
    export(parser.parse_args().output)
