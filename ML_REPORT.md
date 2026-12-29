# AniScope AI: minimal review-sentiment model (prototype)

## Status

**The model still has to be trained on the full review data.** `data/raw/reviews.csv` (~683 MB) is too large for GitHub, so it is not in this repository. Every figure below comes from synthetic test files and says nothing about model quality. The real numbers appear after running the training command.

## Commands (Windows, in the AniScopeAI folder)

```powershell
.\.venv313\Scripts\activate
pip install -r requirements.txt               # only addition: scikit-learn
python scripts\train_sentiment.py             # train on data\raw\reviews.csv → models\sentiment\
python scripts\train_sentiment.py evaluate    # show models\sentiment\evaluation.md
python run_web.py                             # http://127.0.0.1:8000 → Audience
python -m pytest -q
```

**Outputs:** `models/sentiment/model.joblib` (fitted TF-IDF and classifier), `metadata.json`, `evaluation.md` (accuracy, macro F1, per-class precision/recall/F1, confusion matrix, majority baseline).

If the file is missing, or training fails, the script says so, exits with code 2, and saves no model or metrics.

## What the model is

- **Model:** TF-IDF (word 1–2 grams) plus logistic regression with `class_weight="balanced"`. It uses scikit-learn, no tuning, and a fixed seed of 42.
- **Labels:** derived from the reviewer's own score: 1–4 negative, 5–6 mixed, 7–10 positive. These are the same bands `review_analysis.review_level` already uses. The model learns to predict this **rating-derived category from text**. The labels are not human sentiment annotations, and a score can disagree with the tone of its own review.
- **Data preparation:**
  - The CSV is streamed in 5,000-row chunks and never modified.
  - Only `uid` (for de-duplication), `anime_uid` (for the split only), `text` and `score` are read.
  - Rows are dropped for: an invalid score, missing text or text under 40 characters, a repeated `uid`, or an exact duplicate text (removed before splitting).
  - The `Overall 8 Story 7 …` score table at the start of Kaggle texts is stripped because it reveals the label.
- **Split:** by title. A seeded hash of `anime_uid` holds out 20% of titles, so all reviews of a title fall on one side, and the test measures performance on titles the model has never seen. TF-IDF and the classifier are fitted on the training titles only.
- **Split limitations:**
  - Near-duplicate texts (e.g. one user posting similar reviews for different titles) are not detected.
  - Class balance can differ slightly between train and test. Both distributions are printed in the report.

## App integration

- **`POST /api/ml/sentiment`** with `{"text": "The animation was beautiful and the story was engaging."}` returns `label` and `probabilities` for negative, mixed and positive, plus `model_id`.
  - Empty, invalid or longer than 20k characters: 422.
  - No trained model: 503.
  - Text with no words the model knows: a warning is added.
- **`GET /api/audience/{id}`** (existing endpoint) now also returns `ml`: the mean class probabilities over the title's stored reviews, or `available: false` with a reason.
- The model loads once and reloads only if its files change. It is never retrained when the app starts.
- **Audience screen:** one card, "Review sentiment · trained model". It shows the predicted sentiment and the probability of each class for the selected title, and a small "Try it on your own review text" box.
- **Unchanged:** VADER, trends, catalog, Hidden Gems selection, Lab, Planner, Brief, exports, Data & Methods and the companion.

## Changed files (relative to the version before any ML work)

| File | Why |
| --- | --- |
| `src/ml_sentiment.py` (new) | Data preparation, training, evaluation, save/load, prediction |
| `scripts/train_sentiment.py` (new) | Training CLI (`train`, `evaluate`) |
| `tests/test_ml_sentiment.py` (new) | 11 focused test cases on synthetic data |
| `models/sentiment/.gitkeep` (new) | Model directory |
| `config/settings.py` | `ML_MODEL_DIR` (override with env `ANISCOPE_MODEL_DIR`) |
| `server/api.py` | `ml_sentiment` import, `ml` field on Audience, one prediction endpoint |
| `web/app.js` | Audience card and try-it box (`mlCard`, `bindMlTry`) |
| `web/aniscope.css` | Probability bars and the `Trained ML` badge |
| `requirements.txt` | `scikit-learn>=1.4` (nothing else upgraded) |
| `README.md` | Commands and method notes |
| `.gitignore` | Ignore trained artifacts |
| `server/data.py` | **Restored to the original.** The earlier, larger ML version had changed it |

## Verified here (synthetic data only)

- **`python -m pytest -q`: 47 passed** (36 existing plus 11 new). The new tests cover:
  - prediction output
  - empty and invalid input
  - missing model files
  - response structure and that probabilities sum to 1
  - load and inference
  - training and evaluation on a small synthetic dataset
  - the title split never putting one title on both sides
- **Synthetic 177 MB Kaggle-format file:** 42,000 usable reviews, 34 s. Every text starts with "Overall N …" and the scores are random relative to the text. The model scored at chance level, which confirms the score table did not leak.
- **Browser:** the Audience card and try-it box work, empty input shows "Text is empty.", and there were no JavaScript errors on any screen.

## Limitations

- Rating-derived labels, not human sentiment annotations.
- International MyAnimeList reviews with unknown reviewer location: **not Indian audience sentiment**.
- Bag-of-words model: no sarcasm, no negation across sentences, no aspect awareness.
- Sentiment is not popularity, demand or commercial potential.
- On the full file, expect a few GB of RAM.
- The mixed (5–6) class is usually the hardest. Check its F1 in `evaluation.md`.
