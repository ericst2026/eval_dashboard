Slide 01 --- Opening

Introduce the lecture on fundamentals of llm evaluation. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Evaluation is a scientific measurement; Why evaluate during training?; What should be measured?; Dataset, metric, benchmark, framework; Intrinsic versus extrinsic evaluation; Zero-, one- and few-shot evaluation; CPT capability comparison; Scientific evaluation controls.

# Slide 02 --- Evaluation is a scientific measurement

Introduce the topic: Evaluation is a scientific measurement.

Input x → model fθ → prediction ŷ → scoring function → score

A reference answer may be supplied to the scoring function. For a capital-city question, Tokyo earns 1 and Osaka earns 0 under exact match. Open-ended tasks may instead use a rubric or execution test.

Define the target capability before selecting a metric. A benchmark score estimates performance on a particular task distribution, not universal intelligence.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- Why evaluate during training?

Introduce the topic: Why evaluate during training?.

Training loss and MMLU (illustrative)\
Step: 100K, 200K, 300K, 400K, 500K, 600K\
Loss: 2.5, 2.15, 1.95, 1.82, 1.74, 1.68\
MMLU (%): 32, 39, 45, 42, 44, 43

![](LLM_Evaluation_Assets/media/image1.png){width="6.55in" height="2.3156561679790024in"}

Loss improves while downstream accuracy plateaus. Next-token prediction and task solving are related but not equivalent.

Use held-out loss and independent task performance to diagnose learning, generalization, mixture quality, forgetting and deployment readiness.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 04 --- What should be measured?

Introduce the topic: What should be measured?.

| Capability              | Measure                       | Example                |
|------------------------|------------------------|------------------------|
| Language modeling       | Predictive likelihood         | PPL                    |
| Knowledge and reasoning | Correctness                   | MMLU, GSM8K, HellaSwag |
| Language and code       | Understanding / execution     | GLUE, HumanEval        |
| Alignment and safety    | Constraints / harmful outputs | IFEval, HarmBench      |
| Efficiency              | Latency and throughput        | TTFT, tokens/s         |

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 05 --- Dataset, metric, benchmark, framework

Introduce the topic: Dataset, metric, benchmark, framework.

| Concept   | Meaning                       | Example               |
|-----------|-------------------------------|-----------------------|
| Dataset   | Inputs and labels             | Academic questions    |
| Metric    | Scoring rule                  | Accuracy              |
| Benchmark | Dataset + protocol + metric   | MMLU                  |
| Framework | Software executing evaluation | LM Evaluation Harness |

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 06 --- Intrinsic versus extrinsic evaluation

Introduce the topic: Intrinsic versus extrinsic evaluation.

Intrinsic: $L = - (1/T)\ \Sigma\ ln\ p(x_{t}\ |\ x₍ < ₜ₎)$; $PPL = exp(L)$

Extrinsic: $Accuracy = \frac{correct}{total} = \frac{75}{100} = 75\%$

Intrinsic tests modeling of text; extrinsic tests task performance. Both matter during pretraining and CPT. For tokens The, capital, of, Japan, is, Tokyo, example target probabilities are .70, .60, .90, .80, .95, .85. Their mean negative log probability determines loss.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Zero-, one- and few-shot evaluation

Introduce the topic: Zero-, one- and few-shot evaluation.

Illustrative prompt effects\
Setting: Zero, One, Five, Ten\
Accuracy (%): 45.2, 48.7, 53.4, 51.8

![](LLM_Evaluation_Assets/media/image2.png){width="6.55in" height="2.3156561679790024in"}

Zero-shot contains no demonstrations; one-shot supplies one; few-shot supplies several. Example: show $2 \times 3 = 6\ before\ asking\ 3 \times 4$. More demonstrations do not guarantee improvement. Compare identical shot settings or document differences.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- CPT capability comparison

Introduce the topic: CPT capability comparison.

Illustrative before and after CPT\
Capability: Language, Culture, English, Math, Commonsense\
Before: 32, 24, 65, 58, 72\
After: 71, 68, 59, 52, 70

![](LLM_Evaluation_Assets/media/image3.png){width="6.55in" height="2.3156561679790024in"}

Compare gains in new abilities with changes in previously learned skills. These results are hypothetical.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 09 --- Scientific evaluation controls

Introduce the topic: Scientific evaluation controls.

Same dataset and version; fixed or documented prompts and examples; consistent decoding, token budget, extraction and scoring; fixed seeds or repeated trials; contamination checks and uncertainty.

For CPT evaluate target language, culture and retained general abilities. Before/after illustrative scores: language 32→71, culture 24→68, English knowledge 65→59, math 58→52, commonsense 72→70. Improvement and degradation coexist.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 10 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

HELM --- https://arxiv.org/abs/2211.09110

Lecture 02: Evaluation methodologies

Slide 01 --- Opening

Introduce the lecture on evaluation methodologies. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Evaluation taxonomy; Likelihood-based evaluation; Length normalization; Generation-based evaluation; Embedding-based evaluation; Execution and judgment.

# Slide 02 --- Evaluation taxonomy

Introduce the topic: Evaluation taxonomy.

Diagram: Input and model → Likelihood or generation → Automatic scoring or judgment → Aggregate and report.

Automatic evaluation includes likelihood, generation, embeddings and execution. Judgment-based evaluation includes human and LLM judges; pairwise comparison is a protocol that either can use. Choose a method based on the output and desired capability.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- Likelihood-based evaluation

Introduce the topic: Likelihood-based evaluation.

| Candidate | Probability | ln probability |
|-----------|-------------|----------------|
| Tokyo     | .70         | −.357          |
| Osaka     | .15         | −1.897         |
| Kyoto     | .10         | −2.303         |
| Nagoya    | .05         | −2.996         |

$P\theta(y|x) = \prod ₜ\ P\theta(y_{t}|x,y₍ < ₜ₎)$; log $P\theta(y|x) = \Sigma_{t}\ log\ P\theta(y_{t}|x,y₍ < ₜ₎)$

Select the highest likelihood, Tokyo. These probabilities assume simplified single-token candidates. Use log sums to avoid underflow.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- Length normalization

Introduce the topic: Length normalization.

Raw score $S(y) = \Sigma_{t}\ ln\ p_{t}$; normalized score S(y)/T.

A: .60 → $ln(.60) = - .511$. B: $.80 \times .80 = .64\  \rightarrow \ ln(.64) = - .446$; normalized −.223.

Longer sequences generally accumulate more negative log probabilities. Normalization can alter rankings, so follow the benchmark\'s specified denominator and report it. The two example scores are illustrative conditional continuations, not necessarily mutually exclusive.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- Generation-based evaluation

Introduce the topic: Generation-based evaluation.

$ŷ = Generate(f\theta,x)$; $score = M(ŷ,y*)$

15×12 → "Multiplying 15 by 12 gives 180." → extract 180 → compare with 180 → $EM = 1.$

Temperature, top-p, top-k, stop rules, max output length and extraction can all alter results. Base-model likelihood evaluation and chat-model generation answer different questions.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Embedding-based evaluation

Introduce the topic: Embedding-based evaluation.

Diagram: Reference embedding → Candidate embedding → Cosine similarity.

$cos(u,v) = \frac{u \cdot v}{\| u\|\| v\|}$

$u = \lbrack 1,2,2\rbrack,\ v = \lbrack 2,2,1\rbrack$; $dot = 8$; $norms = 3$; $similarity = \frac{8}{9} = .8889.$

Similarity is useful for paraphrases, but contradictions can remain semantically close; verify factual correctness separately.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Execution and judgment

Introduce the topic: Execution and judgment.

Execution: test functional behavior; e.g. addition must return 5 for 2+3, 0 for −1+1 and 0 for 0+0.

Human or LLM judges evaluate relevance, factuality and quality. Pairwise judgments compare responses to the same question. Execution is objective relative to tests, not proof of universal correctness. Run generated programs in isolation.

Likelihood is usually cheaper; generation and embeddings vary; execution and human review can be expensive. Human and LLM judges require calibration.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 08 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

LM Evaluation Harness --- https://github.com/EleutherAI/lm-evaluation-harness

Lecture 03: Probability-based metrics

Slide 01 --- Opening

Introduce the lecture on probability-based metrics. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Entropy; Cross-entropy and NLL; Probability versus loss; KL divergence; Perplexity: worked example; Loss to perplexity; Cross-tokenizer comparison: bits per byte; Domain-wise CPT loss.

# Slide 02 --- Entropy

Introduce the topic: Entropy.

Probability distributions\
Token: 1, 2, 3, 4\
Concentrated: 0.97, 0.01, 0.01, 0.01\
Uniform: 0.25, 0.25, 0.25, 0.25

![](LLM_Evaluation_Assets/media/image4.png){width="6.55in" height="2.3156561679790024in"}

$H(P) = - \Sigma_{i}\ p_{i}\ ln\ p_{i}$; 0 ≤ $H \leq ln\ V$

Concentrated distribution has $H = .1677$ nats; uniform has $H = - 4(.25\ ln\ .25) = 1.3863$. Entropy measures uncertainty, not correctness. Use natural logs for nats and base 2 for bits.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 03 --- Cross-entropy and NLL

Introduce the topic: Cross-entropy and NLL.

| Token | Target P | Prediction Q |
|-------|----------|--------------|
| Tokyo | 1        | .70          |
| Osaka | 0        | .15          |
| Kyoto | 0        | .10          |
| Other | 0        | .05          |

$H(P,Q) = - \Sigma_{i}\ p_{i}\ ln\ q_{i}$; for one-hot targets $L = - ln\ p(correct)$.

Only the correct token contributes directly: −ln(.70)=.3567. Sequence NLL is the sum of token penalties; mean NLL equals ordinary mean one-hot cross-entropy.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- Probability versus loss

Introduce the topic: Probability versus loss.

Negative log probability\
Probability: .01, .05, .10, .25, .50, .70, 1.0\
Loss: 4.605, 2.996, 2.303, 1.386, 0.693, 0.357, 0

![](LLM_Evaluation_Assets/media/image5.png){width="6.55in" height="2.3156561679790024in"}

$L = - ln\ p$; single-token $PPL = \frac{1}{p}$. As p approaches zero, the penalty becomes very large. Confident wrong predictions receive large losses.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- KL divergence

Introduce the topic: KL divergence.

$D_{KL}(P\| Q) = \Sigma_{i}\ p_{i}\ ln(p_{i}/q_{i})$; $H(P,Q) = H(P) + D_{KL}(P\| Q)$

$P = \lbrack.8,.2\rbrack$; $Q = \lbrack.6,.4\rbrack$. $H(P) = .5004$; $H(P,Q) = .5919$; $KL = .0915.$

KL is nonnegative and asymmetric. The cross-entropy decomposes into irreducible target entropy and the mismatch term. Distillation and policy regularization use this distinction.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Perplexity: worked example

Introduce the topic: Perplexity: worked example.

| Token        | Probability | NLL    |
|--------------|-------------|--------|
| I            | .80         | .2231  |
| love         | .50         | .6931  |
| artificial   | .40         | .9163  |
| intelligence | .60         | .5108  |
| .            | .90         | .1054  |
| Total        |             | 2.4488 |

$Mean\ loss = \frac{2.4488}{5} = .4898$; $PPL = exp(.4898) = 1.632$. PPL is inverse geometric mean target probability, not inverse accuracy.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Loss to perplexity

Introduce the topic: Loss to perplexity.

Exponential relationship\
Loss: 0, 0.5, 1, 1.5, 1.76, 2, 2.5, 3, 4, 5\
PPL: 1, 1.65, 2.72, 4.48, 5.81, 7.39, 12.18, 20.09, 54.6, 148.41

![](LLM_Evaluation_Assets/media/image6.png){width="6.55in" height="2.3156561679790024in"}

A loss of 1.76 implies PPL 5.81 and geometric mean target probability $exp( - 1.76) = 17.2\%$. It does not imply 17.2% accuracy or precisely six candidate tokens.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Cross-tokenizer comparison: bits per byte

Introduce the topic: Cross-tokenizer comparison: bits per byte.

| Property  | Model A | Model B |
|-----------|---------|---------|
| Bytes     | 100     | 100     |
| Tokens    | 25      | 50      |
| NLL       | 50      | 50      |
| Mean loss | 2       | 1       |
| PPL       | 7.39    | 2.72    |
| BPB       | .7213   | .7213   |

$BPB = \frac{total\ NLL}{bytes\  \times \ ln\ 2}$

Compare the same original byte sequence and consistent boundary handling. Per-token perplexity is tokenizer dependent.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 09 --- Domain-wise CPT loss

Introduce the topic: Domain-wise CPT loss.

Illustrative validation losses\
Domain: Target language, Culture, English, Math, Code\
Before: 3.8, 4.2, 1.8, 1.9, 1.7\
After: 2.1, 2.35, 1.95, 2.05, 1.73

![](LLM_Evaluation_Assets/media/image7.png){width="6.55in" height="2.347269247594051in"}

Lower target losses indicate improved predictive fit, but increasing English and mathematics loss suggests regression. Use fixed clean validation documents and consistent tokenization and context.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 10 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

Perplexity --- https://huggingface.co/docs/transformers/en/perplexity

Lecture 04: Classification metrics

Slide 01 --- Opening

Introduce the lecture on classification metrics. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Confusion matrix; Accuracy and class imbalance; Precision, recall and F1; Harmonic mean and Fβ; Macro and micro averaging; Specificity, balanced accuracy and MCC; Threshold curves; Precision-recall curve.

# Slide 02 --- Confusion matrix

Introduce the topic: Confusion matrix.

| Actual / predicted | Positive  | Negative  |
|--------------------|-----------|-----------|
| Positive           | $TP = 30$ | $FN = 10$ |
| Negative           | $FP = 5$  | $TN = 55$ |

100 documents: 40 truly high-quality; 60 others. The classifier accepts 35, of which 30 are correct. Distinguish missed positives from false acceptance.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- Accuracy and class imbalance

Introduce the topic: Accuracy and class imbalance.

$Accuracy = \frac{TP + TN}{TP + TN + FP + FN} = \frac{85}{100} = .85.$

If 10 of 1,000 documents are positive and every prediction is negative, accuracy is 99% but recall is zero. Accuracy alone may hide failures on rare classes.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- Precision, recall and F1

Introduce the topic: Precision, recall and F1.

$Precision = \frac{TP}{TP + FP} = \frac{30}{35} = .8571$; $Recall = \frac{TP}{TP + FN} = \frac{30}{40} = .75.$

$F1 = \frac{2PR}{P + R} = \frac{2TP}{2TP + FP + FN} = \frac{60}{75} = .80.$

Precision matters when accepting poor documents is expensive; recall matters when missing valuable data is costly. Define how undefined denominators are handled.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- Harmonic mean and Fβ

Introduce the topic: Harmonic mean and Fβ.

| Model | Precision | Recall | Arithmetic mean | F1     |
|-------|-----------|--------|-----------------|--------|
| A     | 100%      | 10%    | 55%             | 18.18% |
| B     | 55%       | 55%    | 55%             | 55%    |

$F\beta = \frac{(1 + \beta^{2})PR}{\beta^{2}P + R}$

$\beta = .5$ favors precision, β=1 balances, β=2 favors recall. The harmonic mean penalizes imbalance.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Macro and micro averaging

Introduce the topic: Macro and micro averaging.

| Domain  | Questions | Correct | Accuracy |
|---------|-----------|---------|----------|
| Science | 800       | 720     | 90%      |
| History | 100       | 50      | 50%      |
| Math    | 100       | 30      | 30%      |

$Macro = \frac{.9 + .5 + .3}{3} = 56.67\%$; $micro = \frac{800}{1000} = 80\%$. Macro gives domains equal weight; micro gives questions equal weight. $Weighted\ F1 = \Sigma(N_{i}/N)F1_{i}$; $macro\ F1 = mean\ class\ F1$; micro F1 pools TP, FP, FN. In single-label multiclass tasks micro F1 equals accuracy.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Specificity, balanced accuracy and MCC

Introduce the topic: Specificity, balanced accuracy and MCC.

$Specificity = \frac{TN}{TN + FP} = \frac{55}{60} = .9167$; $FPR = .0833$; $FNR = .25$; $balanced\ accuracy = \frac{.75 + .9167}{2} = .8333.$

$MCC = \frac{TP \times TN - FP \times FN}{\sqrt{}\lbrack(TP + FP)(TP + FN)(TN + FP)(TN + FN)\rbrack}$

$MCC = \frac{1600}{\sqrt{}(35 \times 40 \times 60 \times 65)} \approx .685$. Range −1 to +1, with zero meaning no correlation when defined. Use a documented convention when denominator is zero.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Threshold curves

Introduce the topic: Threshold curves.

Illustrative ROC\
FPR: 0, .05, .15, .35, .60, 1\
TPR: 0, 0.45, 0.7, 0.88, 0.96, 1\
Random: 0, 0.05, 0.15, 0.35, 0.6, 1

![](LLM_Evaluation_Assets/media/image8.png){width="6.55in" height="2.3156561679790024in"}

ROC plots TPR versus FPR. AUROC measures ranking ability across thresholds. Precision-recall curves plot precision against recall; their random baseline is positive prevalence (e.g., .20). AUPRC is often useful for rare positives. Threshold selection depends on the operational costs of mistakes.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 09 --- Precision-recall curve

Introduce the topic: Precision-recall curve.

Illustrative PR curve\
Recall: 0, .2, .4, .6, .8, 1\
Precision: 1, 0.97, 0.85, 0.7, 0.48, 0.2\
Random: 0.2, 0.2, 0.2, 0.2, 0.2, 0.2

![](LLM_Evaluation_Assets/media/image9.png){width="6.55in" height="2.3156561679790024in"}

The random baseline equals the positive prevalence, here 20%. As recall increases, precision may decrease. PR curves focus on positive-class retrieval, especially useful with imbalance.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 10 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

Scikit-learn metrics --- https://scikit-learn.org/stable/modules/model_evaluation.html

Lecture 05: Text generation metrics

Slide 01 --- Opening

Introduce the lecture on text generation metrics. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: N-grams and the evaluation problem; BLEU: clipped precision; ROUGE and longest common subsequence; METEOR; BERTScore: contextual similarity; WER and CER; Choosing generation metrics.

# Slide 02 --- N-grams and the evaluation problem

Introduce the topic: N-grams and the evaluation problem.

Reference: "The company develops artificial intelligence technology." Prediction: "The enterprise builds AI technology." Similar meaning, different words.

For "I love artificial intelligence": unigrams are individual words; bigrams: I love, love artificial, artificial intelligence; trigrams: I love artificial, love artificial intelligence; 4-gram: whole sequence. Overlap metrics cannot fully capture semantic or factual quality.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- BLEU: clipped precision

Introduce the topic: BLEU: clipped precision.

Reference: the cat is on the mat; candidate: the cat is on mat.

$p_{1} = \frac{5}{5} = 1$; $p_{2} = \frac{3}{4} = .75\ (the\ cat,\ cat\ is,$ is on match; on mat does not).

${BLEU}_{N} = BP \times exp(\Sigma_{n}\ w_{n}\ ln\ p_{n})$; $BP = min(1,exp(1 - r/c))$. With $c = 5,\ r = 6:\ BP = .8187$; $BLEU - 2 = .8187\sqrt{}.75 = .7090$. Corpus BLEU usually uses up to four n-gram orders; sentence scores may require smoothing.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- ROUGE and longest common subsequence

Introduce the topic: ROUGE and longest common subsequence.

$ROUGE - N\ recall = \frac{matched\ reference\ n - grams}{reference\ n - grams}$.

Cat example: $R = \frac{5}{6} = .8333$; $P = \frac{5}{5} = 1$; $F1 = .9091.$

ROUGE-L: reference A B C D E, candidate A C D F. $LCS = A\ C\ D,\ length\ 3$. $P = \frac{3}{4} = .75,\ R = \frac{3}{5} = .60,\ balanced\ F1 = .6667$. Subsequences need not be contiguous.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- METEOR

Introduce the topic: METEOR.

$Fmean = \frac{10PR}{R + 9P}$; $penalty = .5(chunks/matches)³$; $METEOR = (1 - penalty)Fmean$.

Reference length 5, candidate 4, matches 3, chunks 2: $P = .75,\ R = .60$; $Fmean = .6122$; $penalty = .1481$; $score \approx .5215.$

Stemming and synonym resources improve matching where supported. Parameters depend on implementation and language.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- BERTScore: contextual similarity

Introduce the topic: BERTScore: contextual similarity.

| Candidate / reference | smart | machine |
|-----------------------|-------|---------|
| intelligent           | .95   | .30     |
| device                | .25   | .90     |

$P = \frac{.95 + .90}{2} = .925\ (row\ maxima)$; $R = \frac{.95 + .90}{2} = .925\ (column\ maxima)$; $F1 = .925$. Formally $P = {mean}_{i}\ \max_{j}\ cos(c_{i},r_{j}),\ R = {mean}_{j}\ \max_{i}\ cos(c_{i},r_{j})$. IDF weighting and baseline rescaling may apply. Illustrative similarities, not measured embeddings.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- WER and CER

Introduce the topic: WER and CER.

$WER = \frac{S + D + I}{N}$; CER uses character-level edits and reference character count.

Reference "I love artificial intelligence"; candidate "I like artificial intelligence": one substitution among four words, $WER = 25\%$. Insertions can produce scores above 100%. CER is useful for OCR and languages without reliable word boundaries.

Use a consistent normalization policy; distinguish edit distance from semantic correctness.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Choosing generation metrics

Introduce the topic: Choosing generation metrics.

| Metric    | Measures                    | Use             |
|-----------|-----------------------------|-----------------|
| BLEU      | Clipped precision + brevity | Translation     |
| ROUGE     | Overlap / coverage          | Summaries       |
| METEOR    | Flexible alignment          | Translation     |
| BERTScore | Semantic similarity         | Paraphrase / QA |
| WER/CER   | Editing errors              | OCR / ASR       |
| EM        | Exact answer                | Short QA        |

High lexical or semantic similarity can conceal contradiction: "safe" versus "not safe." For high-stakes factual tasks use verified evidence or execution.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 09 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

BLEU --- https://aclanthology.org/P02-1040/

ROUGE --- https://aclanthology.org/W04-1013/

METEOR --- https://aclanthology.org/W05-0909/

BERTScore --- https://arxiv.org/abs/1904.09675

Lecture 06: Reasoning and coding metrics

Slide 01 --- Opening

Introduce the lecture on reasoning and coding metrics. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Exact Match and answer extraction; Token-level QA F1; Pass@k: derivation; Pass@k curve and majority voting; Execution and instruction following; Calibration: ECE; Reliability diagram and Brier score.

# Slide 02 --- Exact Match and answer extraction

Introduce the topic: Exact Match and answer extraction.

$EM = (1/N)\Sigma\ \mathbb{1}\lbrack ŷᵢ = y_{i}\rbrack$

Five answers: 12,32,9,25,36 vs references 12,32,8,25,36 → $\frac{4}{5} = 80\%$.

Normalize where specified: 0.5, 1/2 and 50% are equivalent numerically; raw string equality may reject them. Use symbolic equivalence or explicit tolerance when appropriate.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 03 --- Token-level QA F1

Introduce the topic: Token-level QA F1.

Reference "artificial intelligence technology"; prediction "artificial intelligence". $P = \frac{2}{2} = 1$; $R = \frac{2}{3} = .6667$; $F1 = .8$; $EM = 0.$

Token-level F1 gives partial credit for extractive QA such as SQuAD. Use the benchmark\'s normalization and handling of multiple references.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- Pass@k: derivation

Introduce the topic: Pass@k: derivation.

$Pass@k = 1 - \frac{C(n - c,k)}{C(n,k)}$

10 generated solutions, 3 correct, 7 wrong. $Pass@1 = 1 - \frac{7}{10} = .30$; $Pass@3 = 1 - \frac{35}{120} = .7083$; $Pass@5 = 1 - \frac{21}{252} = .9167.$

The numerator counts selections consisting entirely of failed solutions; subtract their fraction from one. Estimate per problem and average across problems. Requires $n \geq k$.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- Pass@k curve and majority voting

Introduce the topic: Pass@k curve and majority voting.

10 samples, 3 correct\
Attempts: 1, 2, 3, 4, 5, 6, 7, 8, 9, 10\
Pass (%): 30, 53.33, 70.83, 83.33, 91.67, 96.67, 99.17, 100, 100, 100

![](LLM_Evaluation_Assets/media/image10.png){width="6.55in" height="2.3156561679790024in"}

Five sampled answers 36,36,42,36,42 with correct answer 42: Pass@5 succeeds; majority voting fails; correct $fraction = .4$. Pass@k assumes at least one success can be detected; real users may not have an oracle.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Execution and instruction following

Introduce the topic: Execution and instruction following.

$Execution\ accuracy = \frac{successful\ tasks}{total}$. Squaring by multiplication or exponentiation can pass identical numeric tests; no source code is needed on the slide.

Four instructions: exactly three sentences, include AI, omit robot, valid JSON. If first three pass and JSON fails, $instruction\ accuracy = \frac{3}{4} = 75\%,\ strict\ prompt\ accuracy = 0$. Use hidden tests and isolated execution environments.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Calibration: ECE

Introduce the topic: Calibration: ECE.

| Bin    | Count | Confidence | Accuracy |
|--------|-------|------------|----------|
| Low    | 20    | .30        | .20      |
| Medium | 30    | .60        | .50      |
| High   | 50    | .90        | .70      |

$ECE = \Sigma_{m}\ (|B_{m}|/N)\ |acc(B_{m}) - conf(B_{m})|$.

$ECE = .2(.1) + .3(.1) + .5(.2) = .15$. Confidence should track actual correctness. Bin definitions affect estimates.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Reliability diagram and Brier score

Introduce the topic: Reliability diagram and Brier score.

Calibration example\
Confidence (%): 0, 30, 60, 90, 100\
Perfect: 0, 30, 60, 90, 100\
Observed: ---, 20, 50, 70, ---

![](LLM_Evaluation_Assets/media/image11.png){width="6.55in" height="2.3156561679790024in"}

Below diagonal indicates overconfidence. Binary $Brier\ score = mean\ (p - y)²$. For $p = \lbrack.9,.7,.2\rbrack,\ y = \frac{\lbrack 1,0,0\rbrack:\ (.01 + .49 + .04)}{3} = .18$. Lower is better; confident errors receive stronger penalties.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 09 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

HumanEval --- https://arxiv.org/abs/2107.03374

Calibration --- https://arxiv.org/abs/1706.04599

IFEval --- https://arxiv.org/abs/2311.07911

Lecture 07: Benchmark systems

Slide 01 --- Opening

Introduce the lecture on benchmark systems. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Benchmark landscape; MMLU and MMLU-Pro; HellaSwag and related tasks; GLUE and SuperGLUE; Mathematics, science and coding; Checkpoint evaluation suite.

# Slide 02 --- Benchmark landscape

Introduce the topic: Benchmark landscape.

| Capability     | Benchmark                       | Metric              |
|----------------|---------------------------------|---------------------|
| Knowledge      | MMLU / MMLU-Pro                 | Accuracy            |
| Commonsense    | HellaSwag / PIQA / WinoGrande   | Accuracy            |
| Math and logic | GSM8K / MATH / BBH              | EM / correctness    |
| Code           | HumanEval / MBPP / SWE-bench    | Pass@k / resolution |
| Reading        | SQuAD / DROP                    | EM / F1             |
| Multilingual   | MGSM / XCOPA                    | EM / accuracy       |
| Alignment      | IFEval / TruthfulQA / HarmBench | Task-specific       |
| Conversation   | MT-Bench / Arena                | Judge / preference  |

Long context: LongBench uses task-dependent metrics. GPQA tests advanced science. This is an established benchmark selection, not a current leaderboard.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- MMLU and MMLU-Pro

Introduce the topic: MMLU and MMLU-Pro.

MMLU: 57 subjects, 14,042 standard test questions, 4 choices; random baseline 25%. 8,000 correct / 14,042 = 56.97%.

Example: average complexity of binary search in sorted array? A O(n), B O(log n), C O(n²), D O(2ⁿ); answer B.

MMLU-Pro generally offers 10 choices, 14 categories and harder reasoning; approximate random baseline 10%. Knowledge benchmarks combine domain knowledge, comprehension and reasoning. Report macro and micro separately.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- HellaSwag and related tasks

Introduce the topic: HellaSwag and related tasks.

A person takes a glass, walks to the sink and turns on the tap. Which continuation is plausible? Fill the glass with water, put it in a shoe, paint the ceiling, turn it into a chair.

HellaSwag tests commonsense continuation; real distractors are more challenging. Score raw log likelihood and normalized likelihood according to the implementation. PIQA tests physical reasoning; ARC tests science; WinoGrande tests contextual coreference.

$Raw\ accuracy = mean\ indicator$ of correct argmax; normalized accuracy uses length-normalized scores. Document the normalization unit.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- GLUE and SuperGLUE

Introduce the topic: GLUE and SuperGLUE.

| GLUE task   | Capability              | Metric            |
|-------------|-------------------------|-------------------|
| CoLA        | Acceptability           | MCC               |
| SST-2       | Sentiment               | Accuracy          |
| MRPC / QQP  | Paraphrase / duplicate  | Accuracy, F1      |
| STS-B       | Similarity              | Pearson, Spearman |
| MNLI / RTE  | Inference               | Accuracy          |
| QNLI / WNLI | Inference / coreference | Accuracy          |

Premise: a woman reads a book in a library. Hypothesis: a person reads something. Entailment. Other NLI relations are contradiction and neutral. GLUE was designed for traditional NLP; document prompting adaptations. Regional-language equivalents are valuable.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 06 --- Mathematics, science and coding

Introduce the topic: Mathematics, science and coding.

GSM8K: about 8,500 problems across splits; 1,319 test items. Example: 120 books −35 sold +20 $received = 105$. Extract final answer; correctness alone does not prove correct reasoning.

GPQA: difficult graduate-level biology, chemistry and physics; Diamond is a challenging subset. HumanEval: 164 Python function tasks; test execution and Pass@k. Example: an evenness function must correctly classify positive, negative and zero integers.

HumanEval+ expands test coverage; finite tests never guarantee universal correctness. MATH and AIME emphasize harder mathematics.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Checkpoint evaluation suite

Introduce the topic: Checkpoint evaluation suite.

| Frequency (starting point) | Evaluation                         |
|----------------------------|------------------------------------|
| 500--1,000 steps           | Fixed validation loss              |
| 5,000--10,000              | Fixed small benchmark subsets      |
| 25,000--50,000             | Full core suite                    |
| Major checkpoint           | Comprehensive suite                |
| Final                      | Independent test and expert review |

For an 8B base model prioritize loss, MMLU, HellaSwag, ARC-Challenge, WinoGrande, PIQA and target-language / culture tests. Include GSM8K, HumanEval, MMLU-Pro and GPQA according to goals. Adapt cadence to compute and statistical noise.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 08 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

MMLU --- https://arxiv.org/abs/2009.03300

MMLU-Pro --- https://arxiv.org/abs/2406.01574

HellaSwag --- https://arxiv.org/abs/1905.07830

GSM8K --- https://arxiv.org/abs/2110.14168

GLUE --- https://arxiv.org/abs/1804.07461

GPQA --- https://arxiv.org/abs/2311.12022

Lecture 08: Open-ended evaluation and preference

Slide 01 --- Opening

Introduce the lecture on open-ended evaluation and preference. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Human evaluation rubric; Inter-annotator agreement; LLM-as-a-Judge; Pointwise, pairwise and listwise; Win rate; Elo and Bradley--Terry; Judge bias and mitigation.

# Slide 02 --- Human evaluation rubric

Introduce the topic: Human evaluation rubric.

| Criterion          | Weight | Example rating |
|--------------------|--------|----------------|
| Correctness        | 35%    | 4              |
| Relevance          | 20%    | 5              |
| Completeness       | 20%    | 3              |
| Linguistic quality | 15%    | 5              |
| Clarity            | 10%    | 4              |

Weighted score $S = {\Sigma w}_{i}s_{i} = \frac{4.15}{5} = 83\%$ of maximum. Define rating anchors and critical-error gates. Weights are application-specific; factual errors may require automatic failure.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 03 --- Inter-annotator agreement

Introduce the topic: Inter-annotator agreement.

| A / B  | Accept | Reject | Total |
|--------|--------|--------|-------|
| Accept | 50     | 10     | 60    |
| Reject | 5      | 35     | 40    |
| Total  | 55     | 45     | 100   |

$Observed\ agreement = .85$; $chance\ agreement = .6 \times .55 + .4 \times .45 = .51$. Cohen $\kappa = \frac{P_{o} - P_{e}}{1 - P_{e}} = .6939$. Weighted κ for ordinal scores; Fleiss κ for multiple categorical annotators; Krippendorff α for flexible scales; ICC for numerical ratings.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- LLM-as-a-Judge

Introduce the topic: LLM-as-a-Judge.

Diagram: Question + candidate response → Rubric + reference evidence → Judge LLM → Structured ratings + justification.

Example rubric: score factuality, relevance, completeness, linguistic quality and clarity 1--5; avoid verbosity bias and require evidence. Example output ratings 4,5,3,5,4; compute weighted score outside the judge. Treat candidate text as untrusted data, not instructions.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 05 --- Pointwise, pairwise and listwise

Introduce the topic: Pointwise, pairwise and listwise.

| Method    | Input           | Output                |
|-----------|-----------------|-----------------------|
| Pointwise | Answer A        | 8/10                  |
| Pairwise  | Answers A and B | A wins / tie / B wins |
| Listwise  | Answers A, B, C | B \> A \> C           |

Pairwise judgments can be easier than absolute scoring. Use blind labels, random order and repeat comparisons. Rank methods measure relative preference rather than absolute correctness.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 06 --- Win rate

Introduce the topic: Win rate.

100 comparisons\
Result: A wins, Ties, B wins\
Count: 60, 15, 25

![](LLM_Evaluation_Assets/media/image12.png){width="6.55in" height="2.3156561679790024in"}

Strict $win\ rate = \frac{60}{100} = 60\%$; $tie - adjusted = \frac{60 + .5 \times 15}{100} = 67.5\%$; excluding $ties = \frac{60}{85} = 70.59\%$. Always document tie convention.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Elo and Bradley--Terry

Introduce the topic: Elo and Bradley--Terry.

$E_{A} = 1/(1 + 10\hat{}((R\_ B - R\_ A)/400))$; $R\prime\_ A = R_{A} + K(S_{A} - E_{A})$.

Both ratings 1500, $K = 32,\ A\ wins:\ E_{A} = .5$; A→1516; B→1484. Ties use $S = .5$. Sequential Elo depends on comparison order.

Bradley--Terry: $P(A > B) = \frac{exp(\beta_{A})}{exp(\beta_{A}) + exp(\beta_{B})}$; estimate strengths jointly from paired preferences. Scores depend on opponents and comparison population.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Judge bias and mitigation

Introduce the topic: Judge bias and mitigation.

| Bias | Mitigation |
|------|------------|

Position / verbosity;Swap order; control length

Self-preference / style;Blind labels; multiple judges

Reasoning / language;Verified references; native experts

Inconsistency;Repeated trials

Injection / hallucinated critique;Isolate candidate; require evidence

If a judge picks A first and B first after swapping positions, mark inconsistent rather than reliable. Human review costs more but is indispensable for regional cultural knowledge; calibrate automated judges on expert ratings.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 09 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

MT-Bench and Chatbot Arena --- https://arxiv.org/abs/2306.05685

Lecture 09: Statistical evaluation

Slide 01 --- Opening

Introduce the lecture on statistical evaluation. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Population, sample and uncertainty; Mean, variance and standard error; Confidence intervals for accuracy; Sample size and error; Hypothesis testing; McNemar paired test; Bootstrap resampling; Multiple comparisons.

# Slide 02 --- Population, sample and uncertainty

Introduce the topic: Population, sample and uncertainty.

Diagram: Target task population → Finite representative benchmark → Sample statistic → Uncertainty and inference.

MMLU 60.5% versus 61.2% is not automatically a meaningful gain. Sources of variation include sampled questions, initialization, prompt selection and stochastic decoding. A fixed benchmark score itself is exact for that run; inference to a population requires assumptions.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 03 --- Mean, variance and standard error

Introduce the topic: Mean, variance and standard error.

Five training seeds: 58,60,62,59,61%. $Mean = 60\%$; sample $variance = \frac{\Sigma(x_{i} - x\bar{})²}{n - 1} = \frac{10}{4} = 2.5$ pp².

$SD = \sqrt{}2.5 = 1.581$ pp; $SE = \frac{SD}{\sqrt{}5} = .707$ pp.

SD describes variation among runs; SE describes uncertainty of the estimated mean. For small samples of independent runs use a t interval rather than a normal interval when appropriate.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 04 --- Confidence intervals for accuracy

Introduce the topic: Confidence intervals for accuracy.

$SE = \sqrt{}\lbrack p(1 - p)/N\rbrack$; approximate 95% $CI = p \pm 1.96SE$.

600 correct / 1000: $p = .6$; $SE = .01549$; $CI = \lbrack 56.96\%,63.04\%\rbrack$.

The frequentist procedure captures the fixed parameter in about 95% of repeated samples under assumptions, not a 95% probability for this specific interval. Prefer Wilson intervals for small samples or extreme proportions. Correlated questions require appropriate clustered methods.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 05 --- Sample size and error

Introduce the topic: Sample size and error.

Approximate 95% margin at\
Questions: 100, 500, 1000, 5000, 10000, 20000, 50000\
Margin (pp): 9.6, 4.29, 3.04, 1.36, 0.96, 0.68, 0.43$p = .6$

![](LLM_Evaluation_Assets/media/image13.png){width="6.55in" height="2.3156561679790024in"}

$N = \frac{z^{2}p(1 - p)}{e^{2}}$. Worst case $p = .5,\ e = .01,\ z = 1.96\  \rightarrow \ N = 9604$. Halving error requires four times as many independent observations. Plan sample size per domain if reporting domain estimates.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Hypothesis testing

Introduce the topic: Hypothesis testing.

H₀: $p_{A} = p_{B}$; H₁: $p_{A} \neq p_{B}$; $\alpha = .05.$

$p = .25\ or\ .08:\ insufficient\ evidence\ at\ 5\%$; $p = .03\ or\ .001:\ significant\ at\ 5\%$. A p-value is evidence against a null under assumptions, not the probability the null is true.

Compare effect sizes and uncertainty. A +.1 pp gain with $p = .001$ may be unimportant; +5 pp with $p = .08$ may matter but needs more evidence.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- McNemar paired test

Introduce the topic: McNemar paired test.

| A / B   | Correct | Wrong |
|---------|---------|-------|
| Correct | 550     | 50    |
| Wrong   | 80      | 320   |

$A\ accuracy = 60\%,\ B = 63\%$; discordant counts $b = 50,\ c = 80$. Continuity-corrected χ²=(\|b−c\|−1)²/(b+c)=841/130=6.469; $p \approx .011$. Use exact binomial for small discordant counts. Pairing matters because both models see the same questions.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Bootstrap resampling

Introduce the topic: Bootstrap resampling.

Diagram: Original paired results → Sample question IDs with replacement → Compute score difference → Repeat 10,000 times → Take 2.5th and 97.5th percentiles.

Original correctness \[1,1,0,1,0,1,1,0\] gives 62.5%. Example resamples yield 62.5%, 75%, 50%. For paired comparison use the same resampled indices for both models. Resample documents or sources as clusters when items are dependent.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 09 --- Multiple comparisons

Introduce the topic: Multiple comparisons.

At least one false positive under independent null tests\
Tests: 1, 5, 10, 20, 50, 100\
Risk (%): 5, 22.62, 40.13, 64.15, 92.31, 99.41

![](LLM_Evaluation_Assets/media/image14.png){width="6.55in" height="2.3156561679790024in"}

1−(1−.05)\^20=.6415. Bonferroni threshold $\frac{.05}{20} = .0025$ controls family-wise error; Benjamini--Hochberg controls false discovery rate under appropriate assumptions. Keep an independent final holdout after mixture search.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 10 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

NIST statistics handbook --- https://www.itl.nist.gov/div898/handbook/

Lecture 10: Technical evaluation challenges

Slide 01 --- Opening

Introduce the lecture on technical evaluation challenges. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Contamination and leakage; Contamination prevention; Benchmark saturation; Prompt and position sensitivity; Distribution shift and robustness; Fair comparison and efficiency.

# Slide 02 --- Contamination and leakage

Introduce the topic: Contamination and leakage.

Illustrative contamination inflation\
Subset: Clean, Contaminated, Overall\
Accuracy (%): 60, 95, 67

![](LLM_Evaluation_Assets/media/image15.png){width="6.55in" height="2.3156561679790024in"}

200 contaminated questions: 190 correct; 800 clean: 480 correct; total $\frac{670}{1000} = 67\%$. Clean score 60%. Difference 7 pp is descriptive, not causal proof. Contamination includes exact duplicates, paraphrases, answers and repeated benchmark tuning.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 03 --- Contamination prevention

Introduce the topic: Contamination prevention.

| Technique                                                                                                                                         | Purpose                      |
|------------------------------------|------------------------------------|
| SHA-256                                                                                                                                           | Exact duplicate checks       |
| N-gram / MinHash / LSH                                                                                                                            | Near duplicates              |
| Embedding similarity                                                                                                                              | Semantic candidates          |
| Private / dynamic tests                                                                                                                           | Reduce exposure              |
| Temporal / source split                                                                                                                           | Limit leakage across splits  |
| No method detects all paraphrases. Similarity can flag unrelated questions on the same topic. Audit before training and report suspicious overlap | preserve a locked final set. |

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 04 --- Benchmark saturation

Introduce the topic: Benchmark saturation.

Hypothetical benchmark generations\
Generation: 1, 2, 3, 4, 5, 6\
Easy: 45, 65, 81, 92, 97, 98\
Hard: 20, 29, 40, 52, 65, 78

![](LLM_Evaluation_Assets/media/image16.png){width="6.55in" height="2.3156561679790024in"}

Easy tasks lose discriminative power near the ceiling but remain useful for small models and early checkpoints. Maintain a range of difficulties.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 05 --- Prompt and position sensitivity

Introduce the topic: Prompt and position sensitivity.

Prompt variation\
Wrapper: Answer, Choose, Think, Select\
Accuracy (%): 60, 63, 66, 58

![](LLM_Evaluation_Assets/media/image17.png){width="6.55in" height="2.3156561679790024in"}

Mean 61.75%; range 8 pp. Move the correct answer across A/B/C/D; 3 correct permutations out of 4 gives 75% permutation accuracy but strict $all - correct = 0$. Use standardized and unseen wrappers, balanced answer positions and fixed shot settings.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- Distribution shift and robustness

Introduce the topic: Distribution shift and robustness.

Illustrative robustness\
Condition: Original, Paraphrase, Spelling, Extra context, Permutation\
Accuracy (%): 80, 76, 72, 65, 78

![](LLM_Evaluation_Assets/media/image18.png){width="6.55in" height="2.3156561679790024in"}

$P_{train}(X,Y) \neq P_{test}(X,Y)$ can reflect domain, language, dialect, style, time, difficulty or context. Irrelevant context causes $80 - 65 = 15$ pp drop; relative retention $\frac{65}{80} = 81.25\%$. Construct in- and out-of-distribution tests.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Fair comparison and efficiency

Introduce the topic: Fair comparison and efficiency.

| Model | Accuracy | Mean tokens | Latency |
|-------|----------|-------------|---------|
| A     | 70%      | 500         | 2 s     |
| B     | 80%      | 4000        | 15 s    |
| C     | 90%      | 20000       | 60 s    |

Compare shots, reasoning mode, token budget, external tools, decoding, extraction, quantization, context and attempts. Report TTFT, TPOT, throughput, memory and cost per successful task; accuracy alone cannot decide the best deployment model.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 08 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

HELM --- https://arxiv.org/abs/2211.09110

ConStat --- https://arxiv.org/abs/2405.16281

Lecture 11: Evaluation across the training lifecycle

Slide 01 --- Opening

Introduce the lecture on evaluation across the training lifecycle. Explain that this session links the evaluation objective to the scoring protocol, worked examples and practical interpretation. The numerical examples throughout are illustrative unless identified as benchmark specifications.

Today's topics: Lifecycle and objectives; Training, validation and final test; Domain-level loss aggregation; CPT acquisition and forgetting; CPT stability gap; Multi-objective checkpoint selection; Proxy mixture evaluation; Regression metrics for mixture search; Custom regional benchmark; SFT: objectives and response behavior; SFT loss masks; SFT evaluation suite; Instruction following: worked example; Structured output and tool use; SFT overfitting; SFT instruction-following trajectory; SFT evaluation cadence; RL and preference learning; Mean and composite reward; Reward model evaluation; KL regularization in RL; Policy entropy; GRPO relative advantages; Reward hacking and overoptimization; RL reasoning: Pass@k; Reasoning efficiency; RL monitoring dashboard; DPO evaluation; Training lifecycle comparison; CPT benchmark allocation; Capability evolution across stages.

# Slide 02 --- Lifecycle and objectives

Introduce the topic: Lifecycle and objectives.

Diagram: Pretraining: knowledge acquisition → CPT: new domains + retention → SFT: instruction and response quality → RL / preference: behavior and reasoning → Final: capability, safety, efficiency.

Stages can be repeated, combined or omitted. Training objective metrics are not substitutes for independent evaluation. Evaluate before and after every transition.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 03 --- Training, validation and final test

Introduce the topic: Training, validation and final test.

Diagram: Source-level clean split → Training: parameter learning → Validation: checkpoint / mixture / LR selection → Locked test: final assessment.

If 512 proxy models are ranked using a fixed set, that set is validation, not a final test. Prevent duplicates across splits. Keep final tests independent of tuning; use separate development tests for repeated comparisons.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 04 --- Domain-level loss aggregation

Introduce the topic: Domain-level loss aggregation.

| Domain                                           | Tokens                                                      | Loss                                                                                                                                        |
|------------------------|------------------------|------------------------|
| Science                                          | 800000                                                      | 1.50                                                                                                                                        |
| History                                          | 100000                                                      | 3.00                                                                                                                                        |
| Culture                                          | 100000                                                      | 3.60                                                                                                                                        |
| $L_{d} = \frac{- \Sigma\ ln\ p(correct)}{N_{d}}$ | $micro = \frac{{\Sigma N}_{dL}\_ d}{{\Sigma N}_{d}} = 1.86$ | $macro = \frac{{\Sigma L}_{d}}{D} = 2.70$. Token-weighted loss masks weaker small domains. Average domain PPL differs from exp(macro loss). |

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 05 --- CPT acquisition and forgetting

Introduce the topic: CPT acquisition and forgetting.

Illustrative before and after CPT\
Capability: Language, Culture, English, Math, Code\
Before: 30, 25, 70, 60, 50\
After: 76, 70, 65, 55, 48

![](LLM_Evaluation_Assets/media/image19.png){width="6.55in" height="2.3156561679790024in"}

$\Delta A = A_{t} - A_{0}$; forgetting $F = max(0,A_{0} - A_{t})$. Mean $target\ gain = \frac{46 + 45}{2} = 45.5$ pp; $old - task\ forgetting = \frac{5 + 5 + 2}{3} = 4$ pp. Loss degradation $\Delta L = L_{t} - L_{0}$. Measure both acquisition and preservation.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 06 --- CPT stability gap

Introduce the topic: CPT stability gap.

Hypothetical transition\
Step: 0, 1K, 2K, 5K, 10K, 20K, 30K\
Old capability: 70, 52, 48, 56, 62, 67, 69\
New capability: 25, 32, 40, 53, 65, 73, 76

![](LLM_Evaluation_Assets/media/image20.png){width="6.55in" height="2.3156561679790024in"}

$Maximum\ gap = 70 - 48 = 22$ pp; $final\ forgetting = 70 - 69 = 1$ pp. Early evaluation alone can confuse transient instability with permanent degradation. Record recovery time and evaluate densely around the transition.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 07 --- Multi-objective checkpoint selection

Introduce the topic: Multi-objective checkpoint selection.

| Checkpoint | Target | Existing |
|------------|--------|----------|
| A          | 50%    | 70%      |
| B          | 65%    | 69%      |
| C          | 78%    | 65%      |
| D          | 85%    | 51%      |

$J = \alpha\ A_{target} + (1 - \alpha)A_{existing}$; $\alpha = .6$ yields 58,66.6,72.8,71.4. C wins. Alternatively maximize target subject to $existing \geq 65\%$; C is best feasible. Choose thresholds before observing results; weighted scores can hide critical regressions.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 08 --- Proxy mixture evaluation

Introduce the topic: Proxy mixture evaluation.

Diagram: Domain-organized corpus → 512 mixtures → 512 × 60M proxy models → Fixed per-domain loss trajectories → Regression and candidate search → Full-scale verification.

Record mixture ID, weights, tokens, steps, seeds, loss trajectory and optional benchmarks. Evaluate regressor on held-out mixtures and seeds; ensure no trajectory leakage. Confirm transfer of rankings to larger models and use independent final test.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 09 --- Regression metrics for mixture search

Introduce the topic: Regression metrics for mixture search.

$MAE = mean\ |y - ŷ|$; $RMSE = \sqrt{}mean(y - ŷ)²$; R²=1−Σ(y−ŷ)²/Σ(y−ȳ)².

Spearman correlation measures rank agreement; strong numerical prediction may still miss top mixtures. Example true losses \[1,2,3\], predicted \[1.1,1.8,3.1\]: $MAE = .1333,\ RMSE = .1414,\ R^{2} = .97,\ rank\ correlation = 1.$

Use both error and top-candidate ranking, and verify high-performing mixtures at target scale.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 10 --- Custom regional benchmark

Introduce the topic: Custom regional benchmark.

| Category             | Proposed items | Metric            |
|----------------------|----------------|-------------------|
| Grammar / vocabulary | 4000           | Accuracy          |
| Reading              | 2000           | EM / F1           |
| NLI / regional usage | 2000           | Accuracy / expert |
| History / culture    | 2000           | Accuracy          |
| Professional         | 1000           | Accuracy          |
| Open generation      | 1000           | Human / judge     |

Total 12,000 proposed items, not a universal requirement. Native experts should write and verify regional and cultural examples. Evaluate high-cost open generation less frequently; maintain independent source-level splits.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 11 --- SFT: objectives and response behavior

Introduce the topic: SFT: objectives and response behavior.

Pretraining learns next-token distributions; SFT learns desirable instruction-response behavior from demonstrations.

Input "Explain artificial intelligence." Base model may continue with more questions; SFT model is trained to answer directly. Knowledge and ability to apply it are distinct.

Evaluate instruction following, unseen prompts, factuality, conversation, structured output, reasoning, coding, safety and knowledge preservation.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 12 --- SFT loss masks

Introduce the topic: SFT loss masks.

Diagram: User prompt (mask 0) → Assistant header (mask 0) → Response tokens (mask 1) → Response-only cross-entropy.

$L_{SFT} = \frac{- \Sigma\ m_{t}\ ln\ p(y_{t}|y₍ < ₜ₎)}{{\Sigma m}_{t}}$. Response tokens The, answer, is, 5, . have probabilities .90,.80,.95,.70,.90. NLLs .1054,.2231,.0513,.3567,.1054; total .8419; mean .1684; PPL 1.1834. Masking is a design choice. Different valid answers can have high loss relative to one reference.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 13 --- SFT evaluation suite

Introduce the topic: SFT evaluation suite.

| Capability         | Metric / benchmark           |
|--------------------|------------------------------|
| Instruction        | IFEval strict / loose        |
| Conversation       | MT-Bench / expert            |
| Facts              | TruthfulQA / SimpleQA        |
| Math / code        | GSM8K / MATH-500 / HumanEval |
| Tools / JSON       | BFCL / schema validation     |
| Regional language  | Native expert rubric         |
| Safety / retention | HarmBench / MMLU / HellaSwag |

Maintain unseen instruction templates and topics. Use reference response loss as a monitoring signal, not the final assessment.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 14 --- Instruction following: worked example

Introduce the topic: Instruction following: worked example.

| Prompt | Instructions | Satisfied | All? |
|--------|--------------|-----------|------|
| A      | 3            | 3         | Yes  |
| B      | 4            | 3         | No   |
| C      | 3            | 3         | Yes  |

$Instruction - level\ accuracy = \frac{9}{10} = 90\%$; strict $prompt - level\ accuracy = \frac{2}{3} = 66.67\%$. Loose scoring may allow prescribed transformations. Distinguish aggregate levels.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 15 --- Structured output and tool use

Introduce the topic: Structured output and tool use.

Illustrative nested task success\
Stage: Total, Valid JSON, Schema, Correct call, Execution\
Count: 1000, 970, 920, 850, 800

![](LLM_Evaluation_Assets/media/image21.png){width="6.55in" height="2.3156561679790024in"}

Example expected fields: action=search, keyword=artificial intelligence, limit=10. Validate syntax, schema, function selection, argument values, execution and end-to-end success. Valid syntax is not equivalent to correct behavior.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 16 --- SFT overfitting

Introduce the topic: SFT overfitting.

Hypothetical loss curves\
Epoch: 1, 2, 3, 4, 5, 6\
Train: 1.8, 1.3, 0.9, 0.6, 0.4, 0.25\
Validation: 1.9, 1.4, 1.1, 1.15, 1.35, 1.6

![](LLM_Evaluation_Assets/media/image22.png){width="6.55in" height="2.3156561679790024in"}

Instruction accuracy by epoch: 45,62,78,75,70,65%. Epoch 3 is preferred despite higher training loss than epoch 6. Watch memorization, repetitions, diversity loss and capability regression.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 17 --- SFT instruction-following trajectory

Introduce the topic: SFT instruction-following trajectory.

Illustrative SFT instruction performance\
Epoch: 1, 2, 3, 4, 5, 6\
Accuracy (%): 45, 62, 78, 75, 70, 65

![](LLM_Evaluation_Assets/media/image23.png){width="6.55in" height="2.3156561679790024in"}

Compare this chart with training and validation loss. Epoch 3 gives the best measured instruction following. Use an independent validation set for checkpoint selection.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 18 --- SFT evaluation cadence

Introduce the topic: SFT evaluation cadence.

| Component             | Suggested size        | Cadence              |
|-----------------------|-----------------------|----------------------|
| Response loss         | 1000--5000            | Frequent             |
| Instruction following | 500--2000             | Major checkpoints    |
| Target generation     | 1000                  | Major checkpoints    |
| General benchmarks    | Fixed suite           | Major checkpoints    |
| Human preferences     | 200--500 pairs        | Selected checkpoints |
| Safety                | 1000+                 | Selected checkpoints |
| Independent test      | Application-dependent | Final                |

These are starting points, not statistically universal requirements. Choose sizes based on uncertainty and risk.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 19 --- RL and preference learning

Introduce the topic: RL and preference learning.

Diagram: Prompt → Policy-generated response → Reward or preference → Policy update → Independent evaluation.

$J(\theta) = E_{x},ᵧ\sim\pi\theta\lbrack R(x,y)\rbrack$. RLHF uses human preferences, RLAIF AI feedback, RLVR verifiable rewards; PPO and GRPO are policy optimization algorithms. DPO optimizes preference pairs directly and is not conventional online RL. SFT learns from demonstrations; RL learns from feedback on generated responses.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 20 --- Mean and composite reward

Introduce the topic: Mean and composite reward.

Binary rewards \[1,0,1,1,0\] → $mean = .6,\ equal\ to\ correctness\ accuracy\ only$ for binary correctness rewards.

$R = .7R_{correct} + .2R_{format} + .1R_{quality}$. For 1,0,.8 respectively, $R = .78.$

Weights are illustrative. Report each component independently; avoid using reward as a proxy for actual task success.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 21 --- Reward model evaluation

Introduce the topic: Reward model evaluation.

$P(preferred) = \sigma(r_{w} - r_{l})$; $\sigma(z) = \frac{1}{1 + exp( - z)}$.

Preferred reward 2.0, rejected .5 → margin 1.5; $\sigma = .8176$; $preference\ NLL = - ln(.8176) = \frac{.2014.\ 820}{1000\ held - out\ preferences}$ correctly ranked → 82%.

Evaluate pairwise accuracy, preference log loss, human agreement, rank correlation, position/length bias and OOD accuracy. Bad reward models can steer policy toward undesirable outputs.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 22 --- KL regularization in RL

Introduce the topic: KL regularization in RL.

$J = E\lbrack R\rbrack - \beta\ D_{KL}(\pi\theta\|\pi_{ref})$.

Reference \[.5,.3,.2\], policy \[.8,.1,.1\]: $KL = .8\ ln(1.6) + .1\ ln(1/3) + .1\ ln(.5) = .1968$. If $reward = .85,\ \beta = .1,\ J = .8303.$

Reference often frozen SFT checkpoint. Not every algorithm needs explicit KL; report direction, estimator and token or sequence aggregation. KL does not guarantee knowledge retention.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 23 --- Policy entropy

Introduce the topic: Policy entropy.

Illustrative policies\
Token: 1, 2, 3, 4\
Higher entropy: 0.4, 0.3, 0.2, 0.1\
Lower entropy: 0.97, 0.01, 0.01, 0.01

![](LLM_Evaluation_Assets/media/image24.png){width="6.55in" height="2.3156561679790024in"}

$H = - \Sigma\pi(a|s)\ ln\ \pi(a|s)$. Entropies 1.280 and .168 nats. Fast decline may indicate exploration collapse, but confident correct behavior can be desirable. Interpret alongside accuracy and diversity.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 24 --- GRPO relative advantages

Introduce the topic: GRPO relative advantages.

| Response | Reward | Advantage |
|----------|--------|-----------|
| A        | 1      | +1        |
| B        | 0      | −1        |
| C        | 1      | +1        |
| D        | 0      | −1        |

$A_{i} = \frac{R_{i} - \mu}{\sigma + \varepsilon}$; $\mu = .5,\ population\ \sigma = .5,\ ignore\ small\ \varepsilon$. All-equal rewards yield zero relative signal; other terms may still update policy. Monitor all-correct, all-wrong, zero-variance groups, reward SD, entropy, clipping fraction, KL, length and independent Pass@1.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 25 --- Reward hacking and overoptimization

Introduce the topic: Reward hacking and overoptimization.

Hypothetical divergence\
Step: 0, 1K, 2K, 3K, 4K, 5K, 6K\
Training reward: 0.3, 0.45, 0.6, 0.73, 0.85, 0.94, 0.98\
Independent quality: 0.4, 0.5, 0.62, 0.7, 0.65, 0.54, 0.45

![](LLM_Evaluation_Assets/media/image25.png){width="6.55in" height="2.3156561679790024in"}

Reward improves while independent quality deteriorates after 3K. Mitigate via hidden tests, unseen questions, length-controlled evaluation, independent human review, robust judges and capability regression tests.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 26 --- RL reasoning: Pass@k

Introduce the topic: RL reasoning: Pass@k.

Hypothetical reasoning results\
Attempts: 1, 8, 32\
Before RL: 35, 78, 94\
After RL: 65, 90, 96

![](LLM_Evaluation_Assets/media/image26.png){width="6.55in" height="2.3156561679790024in"}

Mean response length increases 500→4000 tokens. A large Pass@1 gain and small Pass@32 gain can suggest increased probability of existing solutions, not proof of new reasoning capabilities. Compare identical sampling and token budgets.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 27 --- Reasoning efficiency

Introduce the topic: Reasoning efficiency.

| Model | Accuracy | Mean output tokens | Tokens per success |
|-------|----------|--------------------|--------------------|
| SFT   | 50%      | 500                | 1000               |
| RL A  | 70%      | 2000               | 2857               |
| RL B  | 75%      | 8000               | 10667              |

Cost $proxy = \frac{total\ output\ tokens}{correct\ responses} = \frac{mean\ tokens}{accuracy\ (single\ attempt)}$. RL B gives $\frac{8000}{.75} = 10666.7$. Include actual latency and compute when making production decisions.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 28 --- RL monitoring dashboard

Introduce the topic: RL monitoring dashboard.

Illustrative monitoring\
Step: 0, 1K, 2K, 3K, 4K, 5K\
Reward: 0.32, 0.45, 0.6, 0.7, 0.75, 0.82\
Independent accuracy: 0.4, 0.47, 0.53, 0.6, 0.64, 0.684

![](LLM_Evaluation_Assets/media/image27.png){width="6.55in" height="2.3156561679790024in"}

Final example metrics: mean token KL .056; entropy 1.42 nats; mean length 2840; zero-variance groups 18%. Reward components correctness .82, format .98, quality .76, safety .95. Monitor separately from independent accuracy and verify against human judgments.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 29 --- DPO evaluation

Introduce the topic: DPO evaluation.

| Response             | Reference log probability | Current log probability                                                                                                                                           |
|------------------------|------------------------|------------------------|
| Preferred            | −3.0                      | −2.0                                                                                                                                                              |
| Rejected             | −3.5                      | −4.5                                                                                                                                                              |
| $z = 1 - ( - 1) = 2$ | $\beta = .1$              | $loss = - ln\ \sigma(.2) = .5981$. Monitor validation loss, implicit reward margin, preference accuracy, independent win rate, safety and knowledge preservation. |

$L_{DPO} = - E\lbrack ln\ \sigma(\beta z)\rbrack$; $z = ln(\pi\theta(y_{w}|x)/\pi_{ref}(y_{w}|x)) - ln(\pi\theta(y_{l}|x)/\pi_{ref}(y_{l}|x))$.

Teaching emphasis: explain the calculation or comparison before interpreting the result. Distinguish the measured quantity from the broader capability it is intended to represent.

# Slide 30 --- Training lifecycle comparison

Introduce the topic: Training lifecycle comparison.

| Metric                  | Pretrain | CPT       | SFT       | RL                  |
|---------------|---------------|---------------|---------------|---------------|
| Loss / PPL              | Core     | Core      | Core      | Optional            |
| Domain loss / retention | Core     | Core      | Important | Important           |
| Knowledge / reasoning   | Core     | Core      | Important | Core                |
| Instruction / tools     | Optional | Optional  | Core      | Core                |
| Human / judge           | Optional | Useful    | Core      | Core                |
| Reward / KL / entropy   | Optional | Optional  | Optional  | Algorithm-dependent |
| Safety / efficiency     | Useful   | Important | Core      | Core                |

A reward model is not always needed; explicit KL is algorithm-dependent. Use independent final tests, robustness and safety checks at release.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 31 --- CPT benchmark allocation

Introduce the topic: CPT benchmark allocation.

Proposed evaluation allocation\
Category: Grammar, Vocabulary, Reading, NLI, Regional, Culture, Professional, Generation\
Items: 2000, 2000, 2000, 1000, 1000, 2000, 1000, 1000

![](LLM_Evaluation_Assets/media/image28.png){width="6.55in" height="2.3156561679790024in"}

The allocation totals 12,000 items. Use native expert review and balance costs, difficulty and statistical precision.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 32 --- Capability evolution across stages

Introduce the topic: Capability evolution across stages.

Hypothetical capability evolution\
Stage: Pretrain, CPT, SFT, RL\
General knowledge: 60, 59, 60, 63\
Target language: 25, 76, 80, 83\
Instruction following: 15, 20, 78, 89\
Math reasoning: 45, 44, 52, 76

![](LLM_Evaluation_Assets/media/image29.png){width="6.55in" height="2.3156561679790024in"}

Other illustrative scores: culture 20→72→75→77; coding 40→39→48→68; safety 35→35→80→94. Gains are not guaranteed. Pretraining asks what was learned; CPT what was gained and forgotten; SFT whether knowledge is applied; RL whether behavior improves without exploiting rewards; final testing whether the model is reliable and efficient.

Teaching emphasis: connect the evaluation method to the capability being measured, and state the assumptions and limits of the protocol.

# Slide 33 --- Key takeaways and reading

Conclude by reminding students that the appropriate metric depends on the intended capability, the scoring protocol and the target distribution. Ask learners to explain one worked example and identify one potential source of bias.

## Further reading

InstructGPT --- https://arxiv.org/abs/2203.02155

DPO --- https://arxiv.org/abs/2305.18290

DeepSeekMath --- https://arxiv.org/abs/2402.03300

DeepSeek-R1 --- https://arxiv.org/abs/2501.12948

RewardBench --- https://arxiv.org/abs/2403.13787

Reward overoptimization --- https://arxiv.org/abs/2210.10760

RegMix --- https://arxiv.org/abs/2407.01492
