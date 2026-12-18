RISKGuard AI — MACHINE-LEARNING GUIDE
=====================================

WHY THIS FILE EXISTS
--------------------
This guide explains the machine-learning part of the project in everyday
language. It follows the journey from the original CSV files to the prediction
shown by the app. You do not need a machine-learning background to follow it.

DATA DIRECTORY CONTENTS
-----------------------
- credit_risk_dataset.csv: the credit-risk training dataset.
- samples/: small CSV examples used for manual application uploads; these are
  not the model training or held-out test sets.
- creditcard.csv: required by the fraud training/evaluation scripts, but not
  included in this repository because of its size. Place the source file here
  before running those scripts.

THE SHORT VERSION
-----------------
The model is a pattern-finding tool. We show it many past examples where the
outcome is already known. It learns which combinations of details tend to go
with each outcome. Later, we give it a new example and ask it to estimate the
chance of an outcome.

This project has two separate models:

1. Fraud detection estimates whether a card transaction looks like past fraud.
2. Credit-risk estimation estimates whether a loan may end in default.

A model gives an estimate, not proof. A high fraud score does not prove a
person committed fraud, and a high credit-risk score does not prove someone
will fail to repay. Treat results as decision support for a person to review.

THE WHOLE JOURNEY
-----------------

Raw CSV files
  -> check the data and target labels
  -> choose input columns and prepare their values
  -> split examples into training, validation, and test groups
  -> train several candidate models
  -> compare candidates on examples they did not train on
  -> save the chosen fitted model and its preprocessing steps
  -> load the saved model in the Flask backend
  -> send a new example from the application
  -> receive an estimated probability and risk label
  -> have a person review the result

1. THE DATA: EXAMPLES WITH ANSWERS
----------------------------------
A dataset is a spreadsheet. Each row represents one past transaction or loan.
Columns describing the row are called features (the clues). The column with
the known outcome is called the target (the answer the model is learning).

Fraud data: datasets/creditcard.csv

- Time: time value associated with the transaction.
- V1 through V28: anonymized numeric inputs. Their original meanings are not
  supplied, so we should not guess what each one represents.
- Amount: transaction amount.
- Class: target label; 0 means non-fraud and 1 means fraud.

Credit data: datasets/credit_risk_dataset.csv

- person_income: applicant income.
- person_emp_length: years employed.
- loan_amnt: requested loan amount.
- loan_percent_income: loan amount as a share of income.
- cb_person_cred_hist_length: length of credit history.
- person_home_ownership: home-ownership category.
- loan_intent: loan-purpose category.
- cb_person_default_on_file: whether a prior default is recorded.
- loan_status: target label. The training code treats 1 as the positive class
  and 0 as the other class. Confirm the dataset documentation to make sure
  that 1 means default before interpreting results.

The dataset is the model's experience. It cannot learn facts that are missing
from the data, and it can learn bad patterns if the labels or data are wrong.

2. CHECK AND UNDERSTAND THE DATA FIRST
--------------------------------------
Before training, make sure that:

- The expected CSV is present and is the intended dataset.
- The target and every required feature column exist.
- The target labels mean what we think they mean.
- Missing values, duplicate rows, unusual values, and categories are understood.
- Numeric units are consistent. For example, loan_percent_income may be a
  fraction such as 0.25 rather than 25.
- No feature gives away information that would only be known after the event.

A data leak is like giving a student the answer key during an exam. The model
may score very well during testing but fail when it sees genuinely new cases.

3. PREPARE THE INPUTS
---------------------
Credit data includes both numbers and words. Its preprocessing pipeline does
these jobs:

- If a numeric value is missing, fill it with the median (the middle value).
- Scale numeric values so that very large units do not overwhelm smaller
  units for logistic regression.
- If a category is missing, fill it with the most common category.
- Turn words such as RENT or MORTGAGE into yes/no indicator columns. This is
  called one-hot encoding; a computer cannot directly calculate with words.

Fraud inputs in this dataset are numeric. Logistic regression uses scaling.
Random forest and XGBoost use tree-based rules and generally can work directly
with the original numeric scales.

These transformations are fitted on training data and then reused as-is for
validation, testing, and future requests. For credit, preprocessing is saved
inside the same pipeline as the model. This keeps future inputs treated the
same way as training inputs.

4. SPLIT THE DATA: PRACTICE, MOCK EXAM, FINAL EXAM
------------------------------------------------
We do not teach the model with every row. Some known examples are held back to
check whether the model learned general patterns instead of memorizing.

- Training set: examples the model learns from.
- Validation set: examples used to compare candidate models and choose one.
- Test set: a final, separate exam used to estimate performance after choices
  have been made.

Credit training currently uses about 80% for training, 10% for validation,
and 10% for testing. It uses stratification so each group keeps roughly the
same share of positive and negative outcomes.

Fraud training intends to use a time-ordered split: 70% earlier transactions
for training, the next 15% for validation, and the final 15% for testing. This
is important because fraud patterns change over time, and in real life we use
past data to predict future activity.

IMPORTANT CHECK IN THE CURRENT FRAUD SCRIPT: train.py creates X and y before
sorting df by Time. Sorting df afterwards does not reorder the already-created
X and y. Therefore this split is only truly chronological if the original CSV
was already sorted by Time. To guarantee a time-based test, sort df first and
then create X and y. Also ensure evaluate.py uses the exact same split logic.

Never change the validation or test labels to improve a score. If you try a
balancing technique such as NearMiss or SMOTE, only apply it to training data
(or inside each training fold). The current training scripts use class
weights rather than NearMiss/SMOTE.

5. WHY FRAUD NEEDS SPECIAL CARE
-------------------------------
Fraud is rare. Imagine 10,000 transactions where only 10 are fraudulent. A
model that calls every transaction legitimate would be 99.9% accurate while
missing all 10 fraud cases. This is why accuracy by itself can be misleading.

Class weighting tells the learner to pay more attention to mistakes on the
rare positive class. It can help find more fraud, but may also flag more
legitimate transactions. We must measure that trade-off instead of assuming
class weighting fixed the problem.

6. THE CANDIDATE MODELS
-----------------------
The training scripts compare three kinds of models:

LOGISTIC REGRESSION — a useful starting point. It combines input signals into
a score and converts that score to a probability. It is simpler to inspect
than the tree ensembles, but may not capture every complicated pattern.

RANDOM FOREST — builds many decision trees. A tree asks a series of questions
about values; combining many trees can capture nonlinear patterns and reduce
dependence on one tree.

XGBOOST — builds trees one after another. Each new tree tries to improve on
mistakes made by the earlier trees. It can learn complicated patterns. The
project uses class weighting for the rare positive class.

The candidate that wins is selected from actual validation results. Do not
assume which model is best before the script runs. The credit training script
selects using validation PR-AUC. The fraud script also compares validation
PR-AUC.

7. HOW A PROBABILITY AND THRESHOLD WORK
---------------------------------------
The model returns a number from 0 to 1. For example, 0.80 can be read as an
estimated 80% chance, but only if the model's probabilities have been checked
for calibration. It is not a guarantee.

A threshold turns a probability into a yes/no prediction:

    If probability is at least the threshold, predict positive.
    Otherwise, predict negative.

A lower threshold usually catches more positive cases, but also creates more
false alarms. A higher threshold usually reduces false alarms, but can miss
more real cases.

The evaluation scripts initially use 0.50 to make yes/no predictions. The API
also applies demonstration risk bands: fraud uses 0.01 and 0.50; credit uses
0.10 and 0.30. These API bands are policy rules, not something the model
learns. They must be checked and approved for the intended use.

8. METRICS IN PLAIN LANGUAGE
----------------------------

- Precision: when the model flags something, how often is it truly positive?
  Higher precision means fewer false alarms.
- Recall: of all truly positive cases, how many did the model find? Higher
  recall means fewer missed cases.
- F1: one score balancing precision and recall. Always look at precision and
  recall separately too.
- PR-AUC: summarizes the precision/recall trade-off across thresholds. It is
  especially helpful when positives, such as fraud, are rare.
- ROC-AUC: measures how well the model ranks positives above negatives across
  thresholds. It does not choose the right real-world threshold for us.
- Brier score: measures how close probabilities are to actual 0/1 outcomes.
  Lower is better.
- Confusion matrix: counts true positives, true negatives, false alarms, and
  missed positives at one particular threshold.
- Calibration: checks whether predicted probabilities match real frequencies.
  For example, among cases scored near 20%, about 20% should be positive if
  those probabilities are well calibrated on representative data.

The most important error depends on the situation. A missed fraudulent
transaction can cost money; a false alarm can inconvenience a customer. A
wrongly high credit-risk label can unfairly affect a borrower. Choose
thresholds using measured trade-offs, business policy, and appropriate review.

9. THE SMALL AMOUNT OF MATH BEHIND IT
------------------------------------
For logistic regression, the model combines learned weights and input values
into a score z, then turns it into a number between 0 and 1:

    probability = 1 / (1 + exp(-z))

In everyday terms, each input can push the score up or down. The formula turns
the combined score into a probability-like value. Tree models instead follow
learned questions and combine the answers from many trees. XGBoost adds trees
in sequence to improve earlier predictions.

For a threshold t, the basic rule is:

    predicted class = 1 when probability >= t; otherwise predicted class = 0.

This is a mathematical estimate based on examples. It does not explain the
cause of a particular person's behavior and does not establish certainty.

10. TRAINING: FROM SCRIPT TO MODEL FILE
---------------------------------------
When a training script runs, it broadly:

1. Reads the correct CSV file.
2. Separates the target (answer) from the input features (clues).
3. Splits rows into training, validation, and sometimes test groups.
4. Fits each candidate using only training examples.
5. Predicts for validation examples the models have not trained on.
6. Calculates metrics and selects the candidate using the script's rule.
7. Saves the fitted model and writes metadata, including its feature list and
   validation scores.

The result is a fitted model: it has learned patterns from its training set.
For credit, the saved pipeline also includes the filling, scaling, and
encoding steps. It is like saving the entire recipe, not just the final oven.

Expected artifacts:

    app/ml/artifacts/fraud/fraud_model.joblib
    app/ml/artifacts/fraud/metadata.json
    app/ml/artifacts/credit/credit_model.joblib
    app/ml/artifacts/credit/metadata.json

After changing the data, feature list, or training code, retrain and evaluate
the model. Keep track of which data and code version created each artifact.

11. EVALUATION: THE FINAL EXAM
------------------------------
The evaluate scripts load the saved model and report performance on held-back
test examples. This estimates how the selected model may perform on unseen
data, but it does not guarantee future performance.

Do not repeatedly adjust a model based on test results. Once we use the test
set to make choices, it stops being a fair final exam. Use training and
validation data for development, then reserve the test set for a final check.

Fraud evaluation should match the same time-ordered test period used by the
training design. Credit evaluation should use the same split seed and feature
schema as training. If those don't match, the reported score may not describe
the artifact accurately.

12. HOW THE APP USES A MODEL
----------------------------
The Flask backend loads the Joblib files named by FRAUD_MODEL_PATH and
CREDIT_MODEL_PATH in backend/.env when the server starts. Check
http://127.0.0.1:5000/api/v1/health to see whether both models loaded. If a
path is missing or points to a missing/unreadable file, that model cannot
make predictions.

The request path is:

1. The frontend collects values and sends JSON to the backend.
2. The backend checks the request and authentication.
3. The backend turns the values into a one-row table.
4. The saved pipeline applies the same preprocessing used during training.
5. The estimator returns a probability.
6. Backend policy turns that probability into a risk band/decision response.
7. The frontend displays the response for human review.

The model probability and the risk label are different. The probability comes
from the model. The label comes from thresholds configured in the backend.

13. INPUTS MUST MATCH TRAINING
------------------------------
A model is trained with a particular set of feature names, types, and order.
Prediction requests must follow that same schema. The backend should validate
the required names and order columns explicitly.

An error saying feature names do not match usually means a field is missing,
extra, spelled differently, or supplied in a different order. Do not guess a
replacement name. For example, the credit model uses
cb_person_default_on_file; a frontend field named previous_default is not
automatically the same thing. The fraud model expects the feature set used at
training, including Time, Amount, and V1 through V28 if those were fitted.

Credit request shape (illustrative values only):

    {
      "features": {
        "person_income": 50000,
        "person_emp_length": 5,
        "loan_amnt": 12000,
        "loan_percent_income": 0.24,
        "cb_person_cred_hist_length": 8,
        "person_home_ownership": "RENT",
        "loan_intent": "EDUCATION",
        "cb_person_default_on_file": "N"
      }
    }

Fraud requests should include Time, Amount, and V1 through V28, with values
using the units and representations of the source dataset. An all-zero feature
example is not automatically a realistic or safe transaction.

14. SAMPLE PAYLOADS ARE NOT GUARANTEED OUTCOMES
-----------------------------------------------
The sample requests below are only examples of request structure. They do
not guarantee a High, Medium, or Low result. Actual output depends on the
fitted artifact, values, preprocessing, and backend thresholds. Do not label
invented payloads as definitely high/medium/low without running the deployed
model and inspecting its response.

Credit sample — illustrative only:

    {
      "features": {
        "person_income": 24000,
        "person_emp_length": 1.0,
        "loan_amnt": 18000,
        "loan_percent_income": 0.75,
        "cb_person_cred_hist_length": 2,
        "person_home_ownership": "RENT",
        "loan_intent": "DEBTCONSOLIDATION",
        "cb_person_default_on_file": "Y"
      }
    }

Fraud sample — illustrative only; use a complete, realistic feature row:

    {
      "features": {
        "Time": 406.0,
        "V1": -2.312227, "V2": 1.951992, "V3": -1.609851,
        "V4": 3.997906, "V5": -0.522188, "V6": -1.426545,
        "V7": -2.537387, "V8": 1.391657, "V9": -2.770089,
        "V10": -2.772272, "V11": 3.202033, "V12": -2.899907,
        "V13": -0.595222, "V14": -4.289254, "V15": 0.389724,
        "V16": -1.140747, "V17": -2.830056, "V18": -0.016822,
        "V19": 0.416956, "V20": 0.126911, "V21": 0.517232,
        "V22": -0.035049, "V23": -0.465211, "V24": 0.320198,
        "V25": 0.044519, "V26": 0.177840, "V27": 0.261145,
        "V28": -0.143276,
        "Amount": 500000
      }
    }

15. KEEPING THE MODEL RESPONSIBLE AND USEFUL
--------------------------------------------
Before using these models for real decisions:

- Confirm target meanings, units, and dataset documentation.
- Test on later and representative data, not only the data used in development.
- Review precision, recall, calibration, and false-positive/false-negative
  rates, including across relevant groups where legally and ethically allowed.
- Have qualified people approve thresholds and policy.
- Keep human review and a way to challenge or correct outcomes.
- Monitor for data drift: the world and transaction patterns change.
- Version datasets, code, and model artifacts; document retraining.
- Protect customer data and avoid logging credentials or sensitive payloads.

This project is a learning and decision-support system. It is not a certified
fraud determination, a final lending decision, or a substitute for legal,
compliance, fairness, and model-risk review.