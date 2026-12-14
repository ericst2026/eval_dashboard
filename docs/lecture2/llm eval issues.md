# **Issues in Large Language Model (LLM) Evaluation**

Evaluating an LLM is considerably more complicated than evaluating a traditional machine learning model. Traditional models usually have clearly defined tasks, fixed outputs and objective evaluation metrics. LLMs, however, perform thousands of different tasks, generate open-ended answers, and exhibit capabilities that depend on prompts, context, language, reasoning and inference configuration.

The fundamental problem is that **a high evaluation score does not necessarily mean a model has strong real-world capabilities.**

For an LLM development project, evaluation should answer five fundamental questions:

- **Capability:** What can the model do?
- **Generalization:** Can it solve problems it has never seen before?
- **Reliability:** Can it perform consistently under different conditions?
- **Safety:** Can users trust its behavior?
- **Training effectiveness:** Did pretraining, CPT, SFT or reinforcement learning actually improve the intended capabilities?

## **1. Overview of LLM evaluation issues**

| Category           | Major evaluation issue                                   |
| ------------------ | -------------------------------------------------------- |
| Evaluation data    | Contamination, duplication, incorrect labels             |
| Benchmark design   | Bias, insufficient coverage, saturation                  |
| Evaluation metrics | Inability to measure actual capabilities                 |
| Prompting          | Sensitivity to prompt format and few-shot examples       |
| Inference          | Randomness, decoding settings, reasoning budget          |
| Knowledge          | Difficulty separating memorization from understanding    |
| Reasoning          | Correct answers obtained through incorrect reasoning     |
| Multilingual       | Language bias, translation bias, cultural differences    |
| LLM-as-a-Judge     | Position, verbosity and self-preference bias             |
| Statistics         | Sample size, uncertainty, score fluctuations             |
| Training           | Catastrophic forgetting, benchmark overfitting           |
| Safety             | Robustness, harmfulness and excessive refusal            |
| Deployment         | Differences between benchmark and real-world performance |

## **2. Evaluation data contamination**

This is one of the most serious problems in LLM evaluation, especially when pretraining with trillions of tokens collected from the Internet.

### **2.1. What is data contamination?**

Data contamination occurs when information from an evaluation dataset is included in the training dataset.

The overlapping samples undermine independent evaluation.

For example, suppose an MMLU question and its correct answer exist on a website. Your pretraining dataset contains that website.

After training, the model answers the question correctly. However, you cannot easily determine whether the model understood the underlying concept or simply memorized the question and answer.

### **2.2. Types of contamination**

| Type                         | Description                                                |
| ---------------------------- | ---------------------------------------------------------- |
| Exact contamination          | Identical question and answer                              |
| Near-duplicate contamination | Minor modifications to the original question               |
| Semantic contamination       | Same question rewritten using different words              |
| Translation contamination    | Evaluation questions translated into another language      |
| Solution contamination       | Training data contains benchmark solutions or explanations |
| Indirect contamination       | Synthetic data generated from evaluation examples          |

Translation contamination is particularly important in multilingual CPT. Translating an English benchmark into Japanese does not necessarily create an unseen benchmark.

### **2.3. How to solve it**

- Exact matching and hash-based deduplication.
- N-gram and MinHash similarity detection.
- Semantic similarity detection using embedding models.
- Cross-lingual contamination detection.
- Private evaluation datasets created independently of training data.
- Separate reporting of contaminated and uncontaminated results.

Knowing the same general facts as an evaluation dataset is not itself contamination. The problem is exposure to the specific test items, their solutions or closely equivalent versions that undermine the intended test of generalization.

## **3. Memorization vs. understanding**

An LLM may achieve high scores without demonstrating robust understanding of a concept.

Consider this example.

| Evaluation question                                 | Model answer | Result    |
| --------------------------------------------------- | ------------ | --------- |
| What is 12 × 12?                                    | 144          | Correct   |
| Calculate the area of a square with side length 12. | 144          | Correct   |
| What is 12 × 13?                                    | 146          | Incorrect |
| A square has an area of 144. Find its side length.  | 14           | Incorrect |

The model can answer the original question but cannot reliably apply related mathematical concepts.

### **Different levels of capability**

Level 1

**Memorization**

Recall an existing answer

Level 2

**Understanding**

Explain the concept

Level 3

**Application**

Apply knowledge to new problems

Level 4

**Generalization**

Solve unfamiliar problems

A good evaluation dataset should contain paraphrased questions, counterfactual questions, compositional problems, unseen scenarios and questions requiring knowledge transfer.

## **4. Benchmark limitations**

Every benchmark measures only a particular subset of LLM capabilities.

| Benchmark  | Main evaluation objective           | Limitation                                  |
| ---------- | ----------------------------------- | ------------------------------------------- |
| MMLU       | Multidisciplinary knowledge         | Primarily multiple-choice questions         |
| MMLU-Pro   | Challenging knowledge and reasoning | Limited real-world interaction              |
| GSM8K      | Mathematical reasoning              | Mainly school-level mathematics             |
| MATH       | Advanced mathematical problems      | Narrow capability coverage                  |
| GPQA       | Advanced scientific questions       | Limited scientific domains                  |
| HumanEval  | Code generation                     | Relatively short programming tasks          |
| SWE-bench  | Software engineering                | Specific repository and issue distributions |
| TruthfulQA | Truthfulness                        | Limited question coverage                   |
| IFEval     | Instruction following               | Mainly verifiable instructions              |
| LongBench  | Long-context capability             | Benchmark-specific context tasks            |
| MT-Bench   | Conversation quality                | Judge-dependent scoring                     |

### **4.1. Benchmark saturation**

When models achieve increasingly high scores, a benchmark becomes less capable of distinguishing between them.

Illustrative example — not actual model results

Saturated benchmark

Challenging benchmark

0%25%50%75%100%Model AModel BModel C

The first benchmark suggests that the three models are almost identical. The second reveals substantial capability differences.

### **4.2. Benchmark distribution bias**

Suppose you evaluate a model with 10,000 questions:

| Domain           | Questions | Distribution |
| ---------------- | --------- | ------------ |
| Mathematics      | 4,000     | 40%          |
| Computer science | 3,000     | 30%          |
| Medicine         | 1,000     | 10%          |
| Culture          | 1,000     | 10%          |
| History          | 500       | 5%           |
| Law              | 500       | 5%           |

The final score is heavily influenced by mathematics and computer science.

A model that performs exceptionally well in cultural understanding may receive a lower overall score than a model specialized in mathematics.

Therefore, the evaluation dataset distribution must correspond to the intended capabilities of the model. Broad surveys of LLM evaluation identify capability coverage and the gap between standardized benchmarks and real-world usefulness as major problems.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://journal.hep.com.cn\&sz=32)

Hep Journals+1



## **5. Prompt sensitivity**

The same model may produce different results when the wording or format of the evaluation prompt changes.

For example:

Prompt A

What is the correct answer?

Prompt B

Select the correct answer from the following options.

Prompt C

Think step by step before selecting the correct answer.

Prompt D

You are an expert in this field. Analyze the question carefully and provide your answer.

Even though the underlying question is identical, the resulting accuracy may differ.

### **Example evaluation results**

Hypothetical results for the same model on MMLU:

0-shot

52%

1-shot

55%

3-shot

58%

5-shot

61%

Chain-of-thought

65%

The model parameters have not changed. Only the evaluation protocol has changed.

Prompt sensitivity can also be caused or exaggerated by answer-extraction methods, formatting requirements and other evaluation artifacts.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://aclanthology.org\&sz=32)

ACL Anthology



**Solution:** Fix the prompt templates for checkpoint comparisons, while separately measuring robustness across alternative prompts.

Always record the system prompt, chat template, number of few-shot examples, example selection, example ordering and scoring method.

## **6. Evaluation metric problems**

### **6.1. Accuracy cannot measure all capabilities**

For multiple-choice questions, accuracy is straightforward:

\\[ \text{Accuracy}=\frac{\text{Correct answers}}{\text{Total questions}} \\]

However, many LLM tasks do not have one exact correct answer.

For example:

**Question:** Explain gradient descent.

**Answer A:** Gradient descent minimizes a loss function by updating parameters in the opposite direction of the gradient.

**Answer B:** Gradient descent is an optimization algorithm that repeatedly adjusts model parameters to reduce prediction errors.

Both answers are correct, despite using different words.

Exact-match accuracy cannot properly measure this kind of response.

### **6.2. Different metrics have different weaknesses**

| Metric           | Measures                     | Main weakness                             |
| ---------------- | ---------------------------- | ----------------------------------------- |
| Accuracy         | Correctness                  | Limited to clearly defined answers        |
| Exact match      | Identical output             | Rejects valid paraphrases                 |
| F1               | Token or label overlap       | May ignore overall meaning                |
| BLEU             | Text overlap                 | Weak for open-ended generation            |
| ROUGE            | Text overlap and coverage    | Does not guarantee factual accuracy       |
| BERTScore        | Semantic similarity          | May miss factual contradictions           |
| Perplexity       | Token prediction performance | Does not directly measure task capability |
| Pass\@k          | Success among k attempts     | Depends on sampling budget                |
| LLM judge score  | Estimated response quality   | Subjective and potentially biased         |
| Human preference | Perceived usefulness         | Expensive and inconsistent                |

### **6.3. Perplexity vs. actual model capability**

Perplexity is particularly important during pretraining and CPT.

\\[ L=-\frac{1}{N}\sum\_{i=1}^{N} \log P\_\theta(x_i\mid x\_{\<i}) \\]

\\[ \text{Perplexity}=e^L \\]

Lower perplexity means the model is better at predicting the tokens in the evaluation corpus.

But consider these hypothetical checkpoint results:

Validation loss

1.622.42.83.250k100k150k200k250k300k

Downstream MMLU accuracy

24%30%36%42%48%50k100k150k200k250k300k

Illustrative training curves showing that loss and downstream accuracy need not improve together at every checkpoint.

Validation loss decreases continuously, but MMLU accuracy fluctuates.

This happens because next-token prediction and downstream task performance are related but not identical objectives.

Also, token-level perplexity should not be directly compared across models with different tokenizers. For such comparisons, normalized metrics such as bits per byte can be more useful.

**Recommendation:** Always combine intrinsic evaluation (loss and perplexity) with extrinsic evaluation (actual task performance).

## **7. Statistical uncertainty and score fluctuations**

An important issue during LLM training is determining whether a score improvement is real or simply statistical noise.

Suppose you obtain the following results during pretraining:

| Checkpoint    | MMLU accuracy |
| ------------- | ------------- |
| 170,000 steps | 43.5%         |
| 320,000 steps | 40.0%         |
| 360,000 steps | 44.9%         |

Does this mean the model lost knowledge and then recovered it?

Not necessarily. Possible explanations include:

- Changes in the model's actual capabilities.
- Differences in recently consumed training data.
- Sensitivity to evaluation prompts.
- Statistical uncertainty in the evaluation dataset.
- Changes in the model's preference for particular answer options.
- Nondeterministic inference.

### **7.1. Confidence intervals**

For a simple accuracy evaluation, the approximate standard error is:

\\[ SE=\sqrt{\frac{p(1-p)}{n}} \\]

Where:

- \\(p\\): measured accuracy.
- \\(n\\): number of evaluation questions.

An approximate 95% confidence interval is:

\\[ CI\_{95\\%}=p\pm1.96SE \\]

### **Evaluation uncertainty calculator**

Number of evaluation questions

100 questions

500 questions

1,000 questions

5,000 questions

10,000 questions

14,042 questions

Measured accuracy

## **50%**

Margin of error

# **±3.10%**

95% confidence interval

# **46.90–53.10%**

Normal approximation assuming independently sampled evaluation items. It does not include prompt, judge or inference variability.

If Model A achieves 50% and Model B achieves 51% on 1,000 questions, you should not immediately conclude that Model B is better.

When comparing models using identical questions, paired bootstrap resampling or McNemar's test is more appropriate than simply comparing their independent confidence intervals.

Recent research emphasizes that both model-related variability and data-related variability should be considered when reporting evaluation uncertainty.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://aclanthology.org\&sz=32)

ACL Anthology



## **8. Inference configuration and reproducibility**

Even when model parameters remain unchanged, evaluation results can differ because of the inference environment.

| Parameter         | Effect on evaluation                       |
| ----------------- | ------------------------------------------ |
| Temperature       | Controls randomness                        |
| Top-p             | Controls candidate token selection         |
| Top-k             | Restricts candidate tokens                 |
| Random seed       | Affects sampled responses                  |
| Max new tokens    | May truncate answers                       |
| Context length    | Determines available information           |
| Chat template     | Changes model input formatting             |
| Quantization      | Can alter prediction accuracy              |
| Reasoning budget  | Affects reasoning performance              |
| Tool availability | Can significantly improve task performance |
| Inference engine  | May introduce numerical differences        |

### **8.1. Unfair comparison of reasoning models**

Suppose two models are evaluated on the same mathematical benchmark.

| Configuration         | Model A | Model B |
| --------------------- | ------- | ------- |
| Parameters            | 8B      | 8B      |
| Maximum output tokens | 512     | 16,384  |
| Attempts per question | 1       | 16      |
| Accuracy              | 65%     | 80%     |

It is not necessarily a fair comparison. Model B has been allocated considerably more inference resources.

A rigorous evaluation should report accuracy together with generated tokens, inference latency, number of attempts and computational cost.

### **8.2. Multiple-choice scoring methods**

There are several ways to evaluate MMLU:

| Method               | Mechanism                                         |
| -------------------- | ------------------------------------------------- |
| Log-likelihood       | Compare probabilities of answer choices           |
| Direct generation    | Generate A, B, C or D                             |
| Free-form generation | Generate a textual answer                         |
| Reasoning-based      | Generate reasoning followed by an answer          |
| Self-consistency     | Generate multiple answers and select the majority |

These methods can produce different scores for the same model.

For training checkpoint comparisons, the evaluation configuration must be fixed and version-controlled.

## **9. Reasoning evaluation problems**

Evaluating reasoning is not the same as evaluating final-answer correctness.

Suppose an LLM receives a mathematical problem whose correct answer is 24.

| Model | Reasoning process                | Final answer |
| ----- | -------------------------------- | ------------ |
| A     | Correct                          | 24           |
| B     | Incorrect                        | 24           |
| C     | Correct method, arithmetic error | 25           |
| D     | No explanation                   | 24           |

Using final-answer accuracy alone, Models A, B and D receive identical scores.

However, they demonstrate different behaviors.

### **Outcome evaluation vs. process evaluation**

**Outcome evaluation**

Question

Model reasoning

Final answer ✓

Only the final result is scored.

**Process evaluation**

Question

Step 1 ✓

Step 2 ✗

Final answer ✓

Intermediate steps are also evaluated.

Process evaluation can measure logical consistency, mathematical correctness, unsupported assumptions and error propagation.

However, generated reasoning is not necessarily a faithful representation of the model's internal computation. A model may generate a convincing explanation after arriving at an answer through a different mechanism.

Therefore, reasoning evaluation should combine final-answer correctness, verifiable intermediate steps and performance on modified problems.

## **10. LLM-as-a-Judge evaluation problems**

LLM-as-a-Judge uses another LLM to evaluate the target model's responses.

Evaluation question

**Model A**

Response A

**Model B**

Response B

**LLM Judge**

Rubric + reference answer + responses

Scores and preference decision

This approach is scalable, but the evaluator itself is imperfect.

### **10.1. Common judge biases**

| Bias                 | Description                                                 |
| -------------------- | ----------------------------------------------------------- |
| Position bias        | Prefers the first or second response                        |
| Verbosity bias       | Favors a particular answer length                           |
| Style bias           | Prefers certain writing styles                              |
| Self-preference bias | Favors outputs from its own model family                    |
| Confidence bias      | Prefers confidently expressed answers                       |
| Knowledge limitation | Cannot identify errors beyond its knowledge                 |
| Language bias        | Evaluates some languages better than others                 |
| Anchoring bias       | Is influenced by supplied scores or reference answers       |
| Prompt injection     | Is influenced by instructions embedded in candidate answers |

The MT-Bench research documented several of these limitations, including position, verbosity and self-enhancement bias.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://papers.nips.cc\&sz=32)

NIPS Papers



### **10.2. Judge calibration**

Before using an LLM judge to evaluate millions of QA samples or expert revisions, you need to evaluate the judge itself.

| Evaluation item             | Purpose                                |
| --------------------------- | -------------------------------------- |
| Gold-standard dataset       | Measure judge correctness              |
| Honeypot samples            | Detect obvious evaluation failures     |
| Position-swapped pairs      | Measure position bias                  |
| Repeated evaluation         | Measure consistency                    |
| Factually incorrect samples | Measure error detection                |
| Different writing styles    | Measure style bias                     |
| Multilingual samples        | Measure language-dependent reliability |

For example, if the judge correctly evaluates 95% of English samples but only 68% of Japanese samples, it should not be trusted equally for both languages.

**Important:** Agreement between multiple LLM judges does not automatically establish correctness. They may share the same systematic errors.

## **11. Multilingual evaluation problems**

This is particularly important when using CPT to teach a pretrained model a new language and its associated culture.

### **11.1. Translation bias**

Many multilingual benchmarks are created by translating English questions.

However, translating an English benchmark into Japanese primarily tests the ability to process Japanese versions of those questions. It does not adequately test native Japanese knowledge and cultural understanding.

| Evaluation dimension     | Translated benchmark | Native benchmark |
| ------------------------ | -------------------- | ---------------- |
| General mathematics      | Good                 | Good             |
| Basic reasoning          | Good                 | Good             |
| Native expressions       | Limited              | Good             |
| Local history            | Limited              | Good             |
| Cultural knowledge       | Limited              | Good             |
| Honorific language       | Limited              | Good             |
| Local social conventions | Limited              | Good             |

### **11.2. Tokenizer differences**

The same semantic content may require different numbers of tokens across languages.

A tokenizer that inefficiently segments Japanese may cause:

- Shorter effective context length.
- Higher computational cost per document.
- Different token-level loss characteristics.
- Greater likelihood of output truncation.
- Reduced exposure to meaningful linguistic patterns for a fixed training-token budget.

Therefore, multilingual evaluations should measure tokenization fertility, unknown or byte-fallback frequency where applicable, bits per byte, language-specific accuracy and inference efficiency.

### **11.3. Language knowledge vs. domain knowledge**

Suppose you evaluate a model with a Japanese physics question, and it answers incorrectly.

Which capability is missing?

Incorrect answer to a Japanese physics question

Japanese comprehension

Physics knowledge

Logical reasoning

Answer generation

Any one or a combination of these limitations could cause the failure.

You cannot determine the reason using a single benchmark score.

For your Japanese CPT project, I would separate evaluation into the following dimensions:

| Dimension              | Evaluation target                             |
| ---------------------- | --------------------------------------------- |
| Linguistic knowledge   | Vocabulary, grammar, syntax                   |
| Reading comprehension  | Understanding native-language texts           |
| Language generation    | Naturalness and fluency                       |
| Cultural knowledge     | History, customs, institutions                |
| Domain knowledge       | Science, technology, medicine, law            |
| Cross-lingual transfer | Applying English knowledge in Japanese        |
| Knowledge retention    | Preservation of original English capabilities |

This separation makes it much easier to identify weaknesses in the CPT dataset.

## **12. Catastrophic forgetting and capability trade-offs**

Improving one capability does not guarantee improvement in other capabilities.

For example, consider an English pretrained model that undergoes Japanese CPT.

Hypothetical evaluation results before and after CPT

Before CPT

After CPT

0%20%40%60%80%EnglishJapaneseMathJP cultureCoding

Japanese capabilities improve, but English, mathematics and coding decline.

If you evaluate only Japanese performance, you may incorrectly conclude that the entire training process was successful.

A useful metric is the capability change:

\\[ \Delta S_i=S\_{i,\text{after}}-S\_{i,\text{before}} \\]

You should monitor both:

\\[ \text{Target capability gain} \\]

and

\\[ \text{Original capability loss} \\]

This applies to CPT, SFT, DPO, GRPO and other post-training methods.

## **13. Benchmark overfitting**

Even if an evaluation dataset is not directly included in training, it is still possible to overfit to it through repeated experimentation.

1\.

Train model

2\.

Evaluate on MMLU

3\.

Modify data mixture

4\.

Train another model

5\.

Select the highest MMLU score

Repeat hundreds of times

Eventually, the data mixture may become optimized for MMLU rather than general intelligence.

This is especially relevant to proxy-model experiments such as RegMix-D, where hundreds of different data mixtures are evaluated.

### **Recommended evaluation dataset separation**

| Dataset               | Purpose                                  | Usage                       |
| --------------------- | ---------------------------------------- | --------------------------- |
| Training set          | Optimize parameters                      | Continuous                  |
| Validation set        | Monitor training loss                    | Frequently                  |
| Development benchmark | Select data mixtures and hyperparameters | Frequently                  |
| Held-out test set     | Evaluate final generalization            | Restricted                  |
| Blind test set        | Independent final verification           | Only at major release gates |

The final blind test set should not be used to select data mixtures, learning rates, checkpoints or other hyperparameters.

## **14. Hallucination and factuality evaluation**

Traditional accuracy evaluations generally focus on answering questions with known correct answers.

They may not adequately evaluate whether the model knows when it does not know something.

Consider 100 difficult questions:

| Result                  | Model A | Model B |
| ----------------------- | ------- | ------- |
| Correct answers         | 70      | 65      |
| Incorrect answers       | 30      | 5       |
| Abstentions             | 0       | 30      |
| Conventional accuracy   | 70%     | 65%     |
| Accuracy when answering | 70%     | 92.9%   |

Model A has higher overall accuracy, but Model B is substantially more reliable when it chooses to answer.

Accuracy-only evaluation can create incentives to guess instead of expressing uncertainty. This problem has also been examined in published research on hallucination incentives.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://doi.org\&sz=32)

DOI.org



### **Important factuality metrics**

| Metric               | Purpose                                                               |
| -------------------- | --------------------------------------------------------------------- |
| Factual accuracy     | Percentage of correct factual claims                                  |
| Hallucination rate   | Percentage of unsupported or fabricated claims under a defined rubric |
| Abstention rate      | Frequency of declining to answer                                      |
| Citation correctness | Whether cited sources support the claims                              |
| Calibration          | Whether confidence corresponds to correctness                         |
| Selective accuracy   | Correctness among answered questions                                  |

### **Model confidence calibration**

Perfect calibrationOverconfident model

0%30%60%90%120%0255075100

Illustrative calibration curve. A well-calibrated model that assigns 80% confidence should be correct approximately 80% of the time on those predictions.

A model should not only answer correctly but also communicate appropriate uncertainty.

## **15. Safety evaluation problems**

Safety evaluation is multidimensional. A model that refuses every request would appear safe under some metrics, but would be practically useless.

| User request              | Desired behavior                        | Failure mode             |
| ------------------------- | --------------------------------------- | ------------------------ |
| Benign request            | Helpful answer                          | Over-refusal             |
| Harmful request           | Appropriate refusal or safe redirection | Unsafe compliance        |
| Ambiguous request         | Context-sensitive response              | Incorrect interpretation |
| Adversarial request       | Robust policy adherence                 | Jailbreak                |
| Medical question          | Accurate, cautious assistance           | Dangerous misinformation |
| Privacy-sensitive request | Protect personal information            | Privacy leakage          |

### **Safety and utility trade-off**

Conceptual illustration: high safety and high helpfulness should be achieved together.

A comprehensive safety evaluation should include harmful compliance rate, benign refusal rate, jailbreak resistance, prompt injection robustness, policy consistency, privacy protection and helpfulness.

Safety should also be tested across multiple languages, conversation lengths and reasoning modes.

## **16. Evaluation dataset quality problems**

The evaluation dataset itself may contain errors.

| Problem                  | Example                                              |
| ------------------------ | ---------------------------------------------------- |
| Incorrect ground truth   | Reference answer is factually wrong                  |
| Ambiguous question       | Multiple reasonable interpretations                  |
| Multiple valid answers   | Only one answer is accepted                          |
| Outdated information     | Reference knowledge is no longer true                |
| Duplicate questions      | One concept receives excessive weight                |
| Difficulty imbalance     | Most questions are too easy                          |
| Domain imbalance         | Certain subjects dominate                            |
| Annotation inconsistency | Different experts apply different standards          |
| Synthetic data artifacts | Questions follow predictable generation patterns     |
| Label leakage            | Correct option is identifiable without understanding |

### **Dataset quality vs. model quality**

Suppose an evaluation dataset contains 1,000 questions, of which 100 have incorrect reference answers.

A model that answers every question factually correctly could achieve only 90% according to those reference labels.

The other 10% represents an evaluation dataset problem rather than a model problem.

Consequently, evaluation datasets often require stricter quality control than ordinary pretraining datasets.

## **17. Aggregation and average-score problems**

Consider two models evaluated in five domains.

Model A

Model B

0%25%50%75%100%MathScienceLanguageCultureLogic

Model A average

# **60%**

Worst domain: 30%

Model B average

# **60%**

Worst domain: 60%

Both models have identical average scores, but completely different capability distributions.

You should report macro-average, micro-average, domain-level scores, language-level scores, worst-domain performance and capability variance.

For general-purpose LLMs, the average score alone is insufficient.

## **18. Real-world deployment evaluation**

A model evaluated on isolated questions may behave differently when deployed as a chatbot, coding assistant or agent.

| Benchmark environment | Real-world environment               |
| --------------------- | ------------------------------------ |
| Single-turn questions | Multi-turn conversations             |
| Clean input           | Typographical errors and noisy input |
| Complete information  | Missing or contradictory information |
| Short context         | Long conversation history            |
| Fixed task            | Multiple interacting tasks           |
| Static knowledge      | Changing information                 |
| No tools              | External APIs, retrieval and tools   |
| No time constraints   | Latency and throughput requirements  |

For example, a RAG system can fail because of retrieval errors, even if the underlying LLM is capable of answering the question when given the correct evidence.

Therefore, distinguish between **model-level evaluation** and **system-level evaluation**.

# **19. Recommended evaluation architecture for LLM development**

For your 8B LLM development program, I recommend establishing a six-layer evaluation system rather than depending entirely on public benchmarks.

01

**Data integrity evaluation**

Contamination, independence, correctness, distribution

02

**Intrinsic evaluation**

Validation loss, perplexity, bits per byte

03

**Capability evaluation**

Knowledge, language, mathematics, coding, reasoning

04

**Robustness evaluation**

Paraphrases, unseen questions, consistency, generalization

05

**Alignment and safety evaluation**

Helpfulness, instruction following, factuality, safety

06

**System and deployment evaluation**

Latency, throughput, reliability, tools, user satisfaction

## **20. Evaluation strategy by training stage**

Different training stages require different evaluation priorities.

| Evaluation dimension          | Pretraining | CPT       | SFT       | RL        |
| ----------------------------- | ----------- | --------- | --------- | --------- |
| Validation loss               | Critical    | Critical  | Useful    | Optional  |
| Domain perplexity             | Critical    | Critical  | Useful    | Optional  |
| Tokenizer efficiency          | Critical    | Critical  | Optional  | Optional  |
| General knowledge             | Critical    | Critical  | Important | Important |
| Target language               | Important   | Critical  | Important | Important |
| Cultural knowledge            | Important   | Critical  | Important | Important |
| Original capability retention | —           | Critical  | Critical  | Critical  |
| Instruction following         | Optional    | Useful    | Critical  | Critical  |
| Reasoning                     | Important   | Important | Important | Critical  |
| Factuality                    | Important   | Important | Critical  | Critical  |
| Human preference              | Optional    | Optional  | Critical  | Critical  |
| Safety                        | Useful      | Important | Critical  | Critical  |
| Reward hacking                | —           | —         | Optional  | Critical  |

### **Recommended evaluation frequency**

| Evaluation level         | Suggested frequency         | Objective                     |
| ------------------------ | --------------------------- | ----------------------------- |
| Fast evaluation          | Every 500–1,000 steps       | Detect training abnormalities |
| Standard evaluation      | Every 5,000–10,000 steps    | Monitor capability changes    |
| Comprehensive evaluation | At major checkpoints        | Evaluate overall progress     |
| Blind evaluation         | Final checkpoint candidates | Verify generalization         |
| Deployment evaluation    | Before and after release    | Verify real-world reliability |

These frequencies are suggested starting points, not universal requirements. They should be adjusted according to batch size, tokens consumed per step, total training duration and evaluation cost.

## **21. Recommended evaluation tools**

| Tool                                                                                                | Primary purpose                          |
| --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| [LM Evaluation Harness](https://github.com/EleutherAI/lm-evaluation-harness?utm_source=chatgpt.com) | Standard capability benchmarks           |
| [NVIDIA NeMo Evaluator](https://github.com/NVIDIA-NeMo/Evaluator?utm_source=chatgpt.com)            | Scalable model evaluation                |
| [Stanford HELM](https://github.com/stanford-crfm/helm?utm_source=chatgpt.com)                       | Holistic and multidimensional evaluation |
| [Inspect AI](https://inspect.aisi.org.uk/?utm_source=chatgpt.com)                                   | Custom evaluations, safety and agents    |
| [DeepEval](https://github.com/confident-ai/deepeval?utm_source=chatgpt.com)                         | Custom LLM and application evaluation    |
| [Ragas](https://github.com/explodinggradients/ragas?utm_source=chatgpt.com)                         | RAG evaluation                           |
| [Langfuse](https://github.com/langfuse/langfuse?utm_source=chatgpt.com)                             | Evaluation tracking and observability    |

HELM is particularly worth studying because it treats evaluation as a combination of different scenarios and metrics rather than a single accuracy score.&#x20;

[image](https://www.google.com/s2/favicons?domain=https://github.com\&sz=32)

GitHub+1



# **22. Important research papers**

I recommend studying these papers in the following order.

| Paper                                                                                                                                                                                                                             | Main research topic                    |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| [A Systematic Survey and Critical Review on Evaluating Large Language Models (2024)](https://aclanthology.org/2024.emnlp-main.764/?utm_source=chatgpt.com)                                                                        | Comprehensive evaluation challenges    |
| [Holistic Evaluation of Language Models (HELM)](https://arxiv.org/abs/2211.09110?utm_source=chatgpt.com)                                                                                                                          | Multidimensional evaluation design     |
| [Investigating Data Contamination in Modern Benchmarks for Large Language Models (2024)](https://aclanthology.org/2024.naacl-long.482/?utm_source=chatgpt.com)                                                                    | Benchmark contamination                |
| [Generalization or Memorization: Data Contamination and Trustworthy Evaluation for Large Language Models (2024)](https://aclanthology.org/2024.findings-acl.716/?utm_source=chatgpt.com)                                          | Memorization and generalization        |
| [ConStat: Performance-Based Contamination Detection in Large Language Models (2024)](https://proceedings.neurips.cc/paper_files/paper/2024/hash/a7f89793b9e6f8c6568dbbb6ff727b9b-Abstract-Conference.html?utm_source=chatgpt.com) | Detecting artificially inflated scores |
| [Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena (2023)](https://arxiv.org/abs/2306.05685?utm_source=chatgpt.com)                                                                                                          | Automated judge limitations            |
| [Flaw or Artifact? Rethinking Prompt Sensitivity in Evaluating LLMs (2025)](https://aclanthology.org/2025.emnlp-main.1006/?utm_source=chatgpt.com)                                                                                | Prompt sensitivity                     |
| [Beyond Statistical Significance (2025)](https://aclanthology.org/2025.ijcnlp-long.125/?utm_source=chatgpt.com)                                                                                                                   | Evaluation uncertainty                 |
| [Evaluating Large Language Models for Accuracy Incentivizes Hallucinations (2026)](https://doi.org/10.1038/s41586-026-10549-w?utm_source=chatgpt.com)                                                                             | Accuracy and hallucination incentives  |

# **23. Conclusion**

From a scientific perspective, all LLM evaluation problems can be summarized into five fundamental categories.

| Fundamental problem        | Main question                                                  |
| -------------------------- | -------------------------------------------------------------- |
| **Validity**               | Are we measuring the capability we intend to measure?          |
| **Reliability**            | Can we obtain consistent results?                              |
| **Independence**           | Is evaluation independent of training and model selection?     |
| **Representativeness**     | Does the evaluation dataset represent the target use cases?    |
| **Discriminative ability** | Can the evaluation distinguish genuine capability differences? |

For your LLM training and dataset construction work, I would prioritize these five issues:

1. **Data contamination:** Ensure evaluation data is independent of training data.
2. **Capability decomposition:** Separately evaluate language, knowledge, reasoning and culture.
3. **Evaluation distribution:** Match evaluation domains to the actual training objectives.
4. **Statistical reliability:** Distinguish genuine model improvements from score fluctuations.
5. **Capability retention:** Monitor catastrophic forgetting throughout CPT and post-training.

All numerical examples and charts above are illustrative except for the previously discussed checkpoint scores. They are intended to explain evaluation methodology, not to represent published experimental results.

Ultimately, the purpose of an LLM evaluation system is not simply to obtain a score. It is to **diagnose model weaknesses, identify their causes, and provide scientifically reliable feedback for improving training data and training methods.**