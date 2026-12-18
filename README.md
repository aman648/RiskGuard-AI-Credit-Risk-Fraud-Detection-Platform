# RiskGuard AI

RiskGuard AI is a full-stack application for identifying potentially fraudulent card transactions and estimating credit default risk. It brings together a React dashboard, a Flask API, and trained machine-learning models in one project.




https://github.com/user-attachments/assets/3c8ae595-a15c-48c1-888d-e2ee5034a2b3






> Model predictions support human review. They should never be treated as an automatic final decision about a customer.

## What the app does

- Users register and log in with JWT authentication.
- Fraud and credit requests are validated by the Flask backend.
- Saved machine-learning pipelines return probability scores.
- The React interface presents risk levels, alerts, transactions, customers, and dashboard information.
- The backend stores users, customers, transactions, predictions, alerts, and audit-related records in SQLite locally or PostgreSQL in a configured environment.

![RiskGuard AI dashboard screenshot](images/image.png)
![RiskGuard AI application screenshot](images/image2.png)

## Project layout

```text
RiskGuard AI/
├── Fraud_Detection/       Fraud training and evaluation scripts
├── credit_risk/           Credit-risk training and evaluation scripts
├── data/                  Source datasets, samples, and data guide
├── app/ml/artifacts/      Saved Joblib models and metadata
├── backend/               Flask REST API and SQLite database
└── frontend/               React and TypeScript interface
```

## Machine-learning approach

### Fraud detection

Fraud is an unusually rare event. This project therefore uses the available transaction variables to estimate the probability that `Class == 1`.

The fraud data is sorted by `Time` and split chronologically:

- 70% for training
- 15% for validation
- 15% for testing

This avoids a common mistake: training on later activity and then using earlier activity for testing. The project compares:

- Logistic regression
- Random forest
- XGBoost

Logistic regression scales features. Random forest and XGBoost learn nonlinear relationships. XGBoost also uses class weighting because fraudulent examples are much less common than normal transactions.

### Credit-risk estimation

The credit model predicts `loan_status` using income, employment length, loan amount, loan-to-income ratio, credit-history length, home ownership, loan purpose, and previous default status.

Numeric values are median-imputed and standardized. Categorical values are most-frequent-imputed and converted to numeric columns using one-hot encoding. These steps run inside the saved pipeline, so preprocessing and prediction stay consistent.

The credit data is divided into:

- 80% training and temporary data
- 50% of the temporary data for validation
- 50% of the temporary data for testing

The project compares logistic regression, random forest, and XGBoost. It selects the credit model using PR-AUC on validation data.

### The basic mathematics

A model produces a probability $p$ between 0 and 1.

- For fraud, $p$ estimates the likelihood that a transaction is fraudulent.
- For credit risk, $p$ estimates the likelihood that a loan will default.

A binary prediction is made with a threshold:

$$
\hat{y} =
\begin{cases}
1 & p \geq t \\
0 & p < t
\end{cases}
$$

The code initially uses $t = 0.50$, while the API's demonstration risk bands are currently separate: 0.01/0.50 for fraud and 0.10/0.30 for credit. These thresholds should be reviewed using validation data and organizational policy because changing $t$ changes the balance between false alarms and missed risks.

### Metrics used

- **Precision:** of the cases identified as positive, how many were actually positive?
- **Recall:** of all positive cases, how many did the model find?
- **PR-AUC:** summarizes precision and recall across thresholds. This is especially useful for rare-event problems such as fraud.
- **ROC-AUC:** measures how well the model separates positive and negative cases across thresholds.
- **Brier score:** measures the accuracy of probability estimates. Lower is better.
- **Confusion matrix:** shows true positives, true negatives, false positives, and false negatives.

Because a wrong rejection can be costly in credit lending and a missed fraud can be costly in transactions, a model should be evaluated under the real cost of each error—not by accuracy alone.

### Test-set results

Fraud metrics were measured by training each candidate with the documented configuration and evaluating on the final 15% of the time-sorted dataset (42,722 rows; 52 frauds, 0.1217% prevalence). Credit metrics use the same stratified 10% held-out split used by `credit_risk/train.py` (3,258 rows; 711 positives, 21.82% prevalence). The large fraud source file (`data/creditcard.csv`) is excluded from Git, so provide it locally before rerunning fraud evaluation.

| Test set | Model | PR-AUC | ROC-AUC | Brier score |
|---|---|---:|---:|---:|
| Fraud | Logistic Regression | 0.706915 | 0.977237 | 0.015023 |
| Fraud | Random Forest | 0.778084 | 0.944224 | 0.000411 |
| Fraud | XGBoost | 0.765666 | 0.979122 | 0.000857 |
| Credit risk | Logistic Regression | 0.613479 | 0.802233 | 0.175335 |
| Credit risk | Random Forest | 0.785749 | 0.868531 | 0.109754 |
| Credit risk | XGBoost | 0.820961 | 0.901468 | 0.113179 |

The saved metadata reports validation PR-AUC of **0.8751** for the selected fraud Random Forest and **0.8118** for the selected credit XGBoost. Those are validation—not test—scores. The fraud test set has only 52 positive examples, so its metrics are sensitive to a small number of cases. On the shown splits, Random Forest has the highest fraud PR-AUC and lowest Brier score, while XGBoost has the highest fraud ROC-AUC. For credit, XGBoost has the highest PR-AUC and ROC-AUC, while Random Forest has the lowest (best) Brier score.

## Set up the project

Use Python 3.12 and Node.js 20.

From the project root:

```bash
python3.12 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

### Train the models

Train fraud:

```bash
cd Fraud_Detection
python train.py
python evaluate.py
```

Train credit:

```bash
cd ../credit_risk
python train.py
python predict.py
python evaluate.py
```

The saved artifacts should be created in:

```text
app/ml/artifacts/fraud/fraud_model.joblib
app/ml/artifacts/credit/credit_model.joblib
```

### Run the backend

```bash
cd backend
cp .env.example .env
python run.py
```

Set these values in `backend/.env`:

```dotenv
# Optional; these defaults resolve relative to the backend directory.
FRAUD_MODEL_PATH=../app/ml/artifacts/fraud/fraud_model.joblib
CREDIT_MODEL_PATH=../app/ml/artifacts/credit/credit_model.joblib
CORS_ORIGINS=http://localhost:5173
```

The model paths above are already the backend defaults; setting them in `.env` is optional.

Backend health check:

```text
http://127.0.0.1:5000/api/v1/health
```

### Run the frontend

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open:

```text
http://localhost:5173
```

Set `VITE_API_BASE_URL=http://127.0.0.1:5000/api/v1` in `frontend/.env`.

## Try the API

Register:

```bash
curl -X POST http://127.0.0.1:5000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"analyst@example.com","password":"ChangeThisPassword123","full_name":"Demo Analyst"}'
```

Log in:

```bash
curl -X POST http://127.0.0.1:5000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"analyst@example.com","password":"ChangeThisPassword123"}'
```

Copy the `access_token` from the response and replace `TOKEN` below.

Credit prediction:

```bash
curl -X POST http://127.0.0.1:5000/api/v1/credit/predict \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer TOKEN' \
  -d '{"features":{"person_income":50000,"person_emp_length":5,"loan_amnt":12000,"loan_percent_income":0.24,"cb_person_cred_hist_length":8,"person_home_ownership":"RENT","loan_intent":"EDUCATION","cb_person_default_on_file":"N"}}'
```

## Before production

- Use HTTPS and secure secret management.
- Use a PostgreSQL database instead of SQLite.
- Store production tokens in secure cookies or another approved secure flow.
- Restrict public registration and apply role-based permissions.
- Add input schemas and rate limits.
- Validate and calibrate the models on representative future data.
- Review false positives, false negatives, fairness, privacy, and audit requirements.
- Obtain approval for every risk threshold and lending or fraud decision policy.
