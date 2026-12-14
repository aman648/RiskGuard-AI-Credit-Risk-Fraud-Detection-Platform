# RiskGuard AI — React frontend

Enterprise-style React 18 + TypeScript workspace for fraud detection and credit risk assessment. The frontend is designed to connect to an existing Flask REST API; it does **not** contain a replacement backend or a simulated ML model.

## Requirements

- macOS 12+ (or another OS with Node.js support)
- Node.js 20 LTS recommended (Node 18.18+ supported by Vite 6)
- npm 9+
- Existing Flask service reachable from the browser

## macOS setup

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open **http://localhost:5173**. The default backend URL is **http://127.0.0.1:5000/api/v1**. Change `VITE_API_BASE_URL` in `.env` if your Flask service uses another host, port, or prefix. Restart Vite after changing environment variables.

### Run Flask and React simultaneously

Open two Terminal tabs/windows:

**Terminal 1 — Flask backend**

```bash
cd /path/to/your/flask-backend
# Activate the environment and install your backend's requirements first.
source .venv/bin/activate
# Use the entry point documented by your backend. Common examples:
flask --app app run --host 127.0.0.1 --port 5000
# or: python run.py
```

Use the actual Flask entry point and virtual environment from your backend README; the commands above are examples, not assumptions about your source tree.

**Terminal 2 — React frontend**

```bash
cd /path/to/riskguard-ai-react-frontend/frontend
npm install
cp .env.example .env   # only the first time
npm run dev
```

React: http://localhost:5173  ·  Flask: http://127.0.0.1:5000

The Flask app must allow CORS requests from `http://localhost:5173` (and `http://127.0.0.1:5173` if used). Configure CORS narrowly for local development; do not use wildcard origins with credentialed production requests.

## Features

- JWT login, session restoration through `GET /auth/me`, protected routes, logout, and handling for HTTP 401 expiry.
- Overview dashboard with API-fed KPI cards, fraud trend, credit risk distribution, recent transactions, and recent alerts. Missing values are displayed as unavailable; no sample metrics are fabricated.
- Fraud prediction form with amount, transaction time, and optional V1–V28 model features; response panel includes probability, classification and model metadata only when returned by the API.
- Credit assessment form with borrower/loan inputs and a decision-support disclaimer; displays model-returned probabilities, categories and indicators only.
- Search/filter/paginate transaction table with transaction detail view.
- Alert severity/status filters, detail view and review action.
- Customer search, add-customer form and customer transaction history.
- Central Axios client, bearer-token injection, consistent errors, configurable timeout, Zod form validation, reusable UI, Recharts, and Vitest/Testing Library tests.

## API integration configuration

Set this in `.env`:

```dotenv
VITE_API_BASE_URL=http://127.0.0.1:5000/api/v1
VITE_USE_COOKIE_AUTH=false
VITE_API_TIMEOUT=15000
```

The frontend calls the routes below relative to the base URL:

| Method | Path | Frontend use |
|---|---|---|
| POST | `/auth/login` | Login; expects an access token in `access_token` or `token`, optionally `user` |
| GET | `/auth/me` | Restore/validate the current user |
| POST | `/auth/register` | Registration API wrapper (no public registration screen) |
| GET | `/dashboard/stats` | Dashboard metrics and chart/table series |
| POST | `/fraud/predict` | Fraud model prediction |
| POST | `/credit/predict` | Credit model prediction |
| GET | `/transactions` | Transaction list; supports query parameters such as `page`, `per_page`, and `customer_id` |
| POST | `/transactions` | Transaction creation wrapper |
| GET | `/alerts` | Alert list |
| PATCH | `/alerts/{id}` | Alert status update |
| GET | `/customers` | Customer list |
| POST | `/customers` | Customer creation |
| GET | `/health` | Health-check wrapper |

### Contract assumptions to verify against your Flask source

The RiskGuard Flask source was not present among the available project files during frontend generation. Consequently, these are explicit integration expectations rather than claims about the deployed implementation:

1. **Authentication:** Login accepts `{ "email": "…", "password": "…" }`. It returns `access_token` (or `token`) and ideally a `user` object. `/auth/me` returns the authenticated user. The frontend supports an optional `{data: ...}` response envelope.
2. **Dashboard:** `/dashboard/stats` should return any subset of `total_customers`, `total_transactions`, `total_fraud_predictions`, `total_credit_assessments`, `open_fraud_alerts`, `fraud_trend: [{date,count}]`, `credit_risk_distribution: [{risk,count}]`, `recent_transactions`, and `recent_alerts`. The UI leaves absent values blank and chart areas explain which field is missing.
3. **Fraud input:** The form sends `amount`, optional `transaction_time`, and only populated numeric `V1`…`V28` fields. Confirm exact casing, timestamp format, mandatory feature set and any additional fields against your model pipeline. If the backend uses a different schema, update `src/pages/FraudDetection.tsx` payload construction.
4. **Credit input:** The form sends `person_income`, `person_emp_length`, `loan_amnt`, `loan_intent`, `cb_person_cred_hist_length`, `person_home_ownership`, and `previous_default`, plus non-empty optional `loan_int_rate`, `loan_grade`, and `loan_percent_income`. Confirm categorical encodings, names, units and required fields against the actual pipeline.
5. **Prediction response:** The result panel recognizes common response keys (`fraud_probability`/`probability`, `default_probability`, `risk_category`, `risk_level`, `prediction`, `model`/`model_name`, and `indicators`). If the backend uses different names, map them in the relevant page; raw response is available in the expandable details.
6. **Collections:** List routes may return a raw array or an object with `items`, `results`, `transactions`, `alerts`, or `customers`. Pagination metadata is read when present. Confirm the exact envelope and update `src/api/axios.ts` if your API differs.
7. **Alerts:** Review currently sends `PATCH /alerts/{id}` with `{ "status": "reviewed" }`. Confirm the accepted transition/value and any required audit fields.
8. **Customers:** The create form currently sends `{name,email}`. Add or change fields to match your customer schema before enabling production creation.

If an endpoint is absent, its screen will show the API error; this frontend does not silently replace the request with demo data. The API wrappers are centralized in `src/api/` for straightforward contract adjustments.

## Authentication and security notes

- For compatibility with the requested JWT REST API, the default implementation stores the short-lived access token in `localStorage` and attaches it as a Bearer token. This is vulnerable to token theft if an XSS vulnerability exists. For production, prefer a backend-issued `Secure`, `HttpOnly`, `SameSite` cookie and set `VITE_USE_COOKIE_AUTH=true`; configure CSRF protection and CORS credentials on Flask. Do not put refresh tokens or secrets in browser storage.
- Use HTTPS outside local development. Enforce authorization and validation in Flask; frontend route guards are not a security boundary.
- Avoid logging request bodies, tokens, customer PII, or prediction payloads. Review access policies and retention rules before deployment.
- Never interpret a model score as a final fraud finding or automatic credit decision. Apply analyst review, model governance and applicable regulations.

## Build and tests

```bash
npm run build
npm test
```

The build runs TypeScript project compilation followed by Vite production bundling. Tests use Vitest, jsdom, React Testing Library and a mocked API boundary. They cover login validation, authenticated dashboard rendering and dashboard API-fed rendering; extend with backend-contract fixtures for each model schema when the Flask source is available.

## Troubleshooting

- **Network Error / CORS:** Confirm Flask is running, the `.env` URL is correct, and Flask CORS allows the Vite origin.
- **401 Unauthorized:** The access token may have expired or the login response may use another token key. The client clears its stored token and redirects to login on 401.
- **404 Not Found:** Check that the Flask app mounts the expected `/api/v1` prefix and that the endpoint exists.
- **Dashboard metrics show —:** The API omitted the corresponding field or returned a different name. Inspect the actual JSON response and update the dashboard type/normalizer.
- **Prediction returns 400/422:** The model schema likely differs from the documented assumptions. Confirm required feature names, categorical values, date representation and units; adjust the page payload accordingly.
- **Customer create / alert review fails:** Verify the request body and permitted state values with the backend implementation.
- **Port 5173 is busy:** Run `npm run dev -- --port 5174` and allow that origin in Flask CORS.
- **TypeScript build failure:** Run `npm run build` and fix the reported file/line; do not suppress strict type errors.

## Project structure

```text
frontend/
├── public/
├── src/
│   ├── api/                 # Central Axios client and endpoint wrappers
│   ├── components/          # Layout, reusable UI, dashboard metrics and charts
│   ├── context/             # Authentication context
│   ├── hooks/               # Async data hook
│   ├── pages/               # Login and six application workspaces
│   ├── test/                # Vitest setup
│   ├── types/               # API and domain types
│   ├── utils/               # Formatting and risk display helpers
│   ├── App.tsx
│   ├── App.test.tsx
│   ├── index.css
│   └── main.tsx
├── .env.example
├── package.json
├── tailwind.config.js
├── tsconfig.json
├── vite.config.ts
└── README.md
```
