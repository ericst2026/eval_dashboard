#!/usr/bin/env python3
"""Educational MMLU evaluator: zero-shot or five-shot answer-letter log-likelihood.

This is for learning, not an exact reproduction of official published scores.
Usage:
  pip install -U torch transformers datasets
  python mmlu_tutorial.py --samples 20 --shots 0
  python mmlu_tutorial.py --samples 20 --shots 5
"""

import argparse
import math
from collections import defaultdict

import torch
from datasets import load_dataset
from transformers import AutoModelForCausalLM, AutoTokenizer

LETTERS = "ABCD"


def format_question(item, reveal_answer=False):
    parts = [item["question"].strip()]
    parts += [f"{letter}. {choice}" for letter, choice in zip(LETTERS, item["choices"])]
    parts.append("Answer:" + (" " + LETTERS[item["answer"]] if reveal_answer else ""))
    return "\n".join(parts)


def build_prompt(item, shots_by_subject, shots):
    subject = item["subject"]
    header = (
        "The following are multiple choice questions (with answers) about "
        + subject.replace("_", " ") + "."
    )
    demos = [format_question(example, reveal_answer=True)
             for example in shots_by_subject.get(subject, [])[:shots]]
    return header + "\n\n" + "\n\n".join(demos + [format_question(item)])


@torch.inference_mode()
def score_answers(model, tokenizer, prompt, device):
    """Return four log P(' A'/' B'/' C'/' D' | prompt) scores.

    Candidate text is tokenized separately and appended to prompt tokens.
    Single-token continuations use one forward pass; multi-token ones are
    summed token-by-token. This educational protocol may differ slightly
    from official harness tokenization/boundary conventions.
    """
    context_ids = tokenizer.encode(prompt, add_special_tokens=False)
    if not context_ids:
        raise ValueError("Empty prompt")
    option_ids = [tokenizer.encode(" " + letter, add_special_tokens=False)
                  for letter in LETTERS]
    if any(not ids for ids in option_ids):
        raise ValueError("Tokenizer created an empty answer continuation")

    if all(len(ids) == 1 for ids in option_ids):
        input_ids = torch.tensor([context_ids], dtype=torch.long, device=device)
        logits = model(input_ids=input_ids).logits[0, -1].float()
        log_probs = torch.log_softmax(logits, dim=-1)
        return [log_probs[ids[0]].item() for ids in option_ids]

    scores = []
    for ids in option_ids:
        tokens = context_ids + ids
        input_ids = torch.tensor([tokens], dtype=torch.long, device=device)
        logits = model(input_ids=input_ids).logits[0].float()
        # The score for a token at index t comes from logits at index t-1.
        start = len(context_ids) - 1
        target_logits = logits[start:start + len(ids)]
        target_ids = torch.tensor(ids, dtype=torch.long, device=device)
        token_log_probs = torch.log_softmax(target_logits, dim=-1)
        scores.append(token_log_probs.gather(1, target_ids.unsqueeze(1)).sum().item())
    return scores


def main():
    parser = argparse.ArgumentParser(description="Learn MMLU answer-choice scoring")
    parser.add_argument("--model", default="Qwen/Qwen3-0.6B-Base",
                        help="Hugging Face model ID or local HF model path")
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--shots", type=int, choices=(0, 5), default=0)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()
    if args.samples < 1:
        parser.error("--samples must be positive")

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Loading model: {args.model} on {device}")
    tokenizer = AutoTokenizer.from_pretrained(args.model)
    model = AutoModelForCausalLM.from_pretrained(args.model, dtype="auto").to(device)
    model.eval()

    print("Loading held-out MMLU test questions...")
    test = load_dataset("cais/mmlu", "all", split="test")
    test = test.shuffle(seed=args.seed).select(range(min(args.samples, len(test))))

    examples_by_subject = defaultdict(list)
    if args.shots:
        dev = load_dataset("cais/mmlu", "all", split="dev")
        for example in dev:
            examples_by_subject[example["subject"]].append(example)

    correct = 0
    for i, item in enumerate(test, 1):
        prompt = build_prompt(item, examples_by_subject, args.shots)
        scores = score_answers(model, tokenizer, prompt, device)
        best = max(range(4), key=lambda index: scores[index])
        answer = int(item["answer"])
        correct += int(best == answer)
        # Normalize *among the four allowed answers* for display only.
        relative = torch.softmax(torch.tensor(scores), dim=0).tolist()
        print(f"{i:3d}  [{item['subject']}]  "
              f"predicted={LETTERS[best]}  gold={LETTERS[answer]}  "
              f"{'OK' if best == answer else 'WRONG'}  "
              f"choice_probs={[round(p, 3) for p in relative]}")

    total = len(test)
    accuracy = correct / total
    print(f"\nAccuracy: {correct}/{total} = {accuracy:.1%}")
    print("Note: A small shuffled sample and custom prompt are NOT an official MMLU score.")


if __name__ == "__main__":
    main()
