# Moor — Winter Donation Coordination Platform

**Moor** is a winter donation coordination platform modelled as a **harbour in winter**:

- **Donation Centres** are docks drawn on the north shore.
- **Stock Batches** are boats drawn on the water with their available/total counts written directly on the hull.
- **Shelters** are lanterns drawn on the south shore that glow warmly as need increases below their configured thresholds.
- **Claims** are curved ropes that pull taut on success and sag on expiry, returning expired stock to the dock automatically.
- **Deliveries** sail across the channel with a status flag (`reserved` → `in_transit` → `delivered`, or `cancelled`).

Everything—centres, shelters, categories, sizes, stock batches, volunteers, need thresholds, and reservation expiry time—is stored in **Amazon DynamoDB** and configured at runtime through the UI or REST API. **Zero domain data or limits are hardcoded**, and the app runs cleanly with an empty database.

---

## Architecture

- **Frontend (`frontend/`)**: React + TypeScript + Vite. Full-screen cream paper harbour chart with subtle grain, navy ink lines, hand-lettered labels, two-volunteer animated rope race (`"Already moored"`), and a slide-out Harbour Logbook drawer for setup and voyage/alert logs.
- **API (`backend/app/`)**: FastAPI REST API + background reservation-expiry sweep worker (`expiry_worker.py`).
- **Inventory Lambda (`backend/lambdas/inventory.py`)**: AWS Lambda handler executing all inventory mutations via DynamoDB `TransactWriteItems` and `ConditionExpression`:
  - Atomic claims (`available_qty >= :qty`) so concurrent volunteers can never over-claim stock.
  - Atomic idempotency lock (`attribute_not_exists(PK)` on `IDEMPOTENCY#<key>`) so retries never double-reserve.
  - Automatic reservation expiry (`sweep_expired_claims`) and cancellation returns.
  - Shelter stock adjustments and Amazon SNS low-stock publishing (`sns.publish`) when stock drops below a shelter's configured threshold.
- **AWS Infrastructure (`template.yaml`)**: AWS SAM template provisioning DynamoDB (`MoorTable` with `GSI1`), `MoorInventoryFunction` (with scheduled EventBridge expiry sweep), and `MoorVolunteerAlertsTopic` (SNS).

---

## Python Virtual Environment Setup (`.venv` in `backend/`)

A Python virtual environment is located at `backend/.venv`.

### Activate & Install (Windows PowerShell)

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

### Activate & Install (macOS / Linux)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

---

## Environment Variables

Copy `.env.example` to `.env` at the project root (or inside `backend/`):

| Variable | Description | Default / Example |
|---|---|---|
| `AWS_REGION` | AWS region for DynamoDB, Lambda, SNS | `us-east-1` |
| `AWS_ACCESS_KEY_ID` | AWS credentials (use `test` for local mock / DynamoDB Local) | `test` |
| `AWS_SECRET_ACCESS_KEY` | AWS secret key (use `test` for local mock / DynamoDB Local) | `test` |
| `DYNAMODB_TABLE_NAME` | Single-table DynamoDB table name | `moor_data` |
| `DYNAMODB_ENDPOINT_URL` | Optional custom endpoint (e.g., `http://localhost:8000` for DynamoDB Local or `http://127.0.0.1:5000` for `moto_server`). Leave empty for real AWS. | *(empty)* |
| `SNS_ENDPOINT_URL` | Optional custom SNS endpoint (e.g., LocalStack or `moto_server`). Leave empty for real AWS. | *(empty)* |
| `LAMBDA_ENDPOINT_URL` | Optional custom Lambda endpoint. Leave empty for real AWS. | *(empty)* |
| `INVENTORY_EXECUTION_MODE` | `local` invokes `backend/lambdas/inventory.py` directly with an AWS Lambda event; `aws_lambda` invokes the deployed function via `boto3.client("lambda").invoke()`. | `local` |
| `INVENTORY_LAMBDA_NAME` | Deployed Lambda function name (used when `INVENTORY_EXECUTION_MODE=aws_lambda`) | `moor-inventory-lambda` |
| `SNS_TOPIC_ARN` | Optional Amazon SNS Topic ARN for volunteer low-stock notifications. Can also be set at runtime via `/api/settings`, or auto-provisioned on first alert. | *(empty)* |
| `USE_LOCAL_AWS_MOCK` | Set `true` to run an in-process `moto` AWS mock (DynamoDB + SNS) with zero external AWS/Docker setup. Set `false` for DynamoDB Local, LocalStack, or real AWS. | `true` in `.env.example` |
| `EXPIRY_SWEEP_INTERVAL_SECONDS` | Background worker polling interval (infrastructure cadence, not reservation TTL) | `5` |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins | `http://localhost:5173,http://127.0.0.1:5173` |

---

## Running Locally

### 1. Start the Backend (FastAPI + Inventory Lambda)

From `backend/` with `.venv` activated:

```powershell
# Using in-process AWS mock (zero external dependencies)
$env:USE_LOCAL_AWS_MOCK = "true"
uvicorn app.main:app --reload --port 8000
```

> **Note:** With `USE_LOCAL_AWS_MOCK=true`, state lives in memory for the lifetime of the server process. For persistent local storage across restarts, run `moto_server -p 5000` (or DynamoDB Local on port `8000`) and set `USE_LOCAL_AWS_MOCK=false`, `DYNAMODB_ENDPOINT_URL=http://127.0.0.1:5000`, `SNS_ENDPOINT_URL=http://127.0.0.1:5000`.

### 2. Start the Frontend (React + Vite)

```powershell
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`. Even with a completely empty database, the app starts cleanly and invites you to open the **Logbook** drawer or run the seed script.

### 3. Optional: Seed Sample Data

With the backend running on `http://127.0.0.1:8000`:

```powershell
cd backend
.\.venv\Scripts\python.exe scripts/seed.py
```

---

## Running Tests

From `backend/` with `.venv` activated:

```powershell
pytest -v
```

Tests verify:
- Running with an empty database and zero hardcoded domain data
- Full runtime CRUD (create, edit, delete) across settings, categories, sizes, centres, shelters, volunteers, and batches
- Concurrent volunteer race on the same boat (`201` winner vs `409 Already moored` loser)
- Claim idempotency key replay (`200` without double-reserving) and payload conflict (`409`)
- Automatic reservation expiry returning stock to dock, manual cancellation returns, and full `reserved → in_transit → delivered` lifecycle
- Amazon SNS low-stock notification delivery when shelter stock falls below its configured threshold

---

## Adding & Editing Data Without Touching Code

### Option A: Using the Web UI (**Harbour Logbook** Drawer)

1. Click **Logbook** in the top-right corner of the chart to slide out the logbook drawer.
2. **Harbour Settings**: Set `harbour_name`, `reservation_expiry_seconds` (claim TTL in seconds), and optionally an `sns_topic_arn`.
3. **Supplies & Sizes**: Create, edit, or delete item categories (e.g., `Wool Blankets`, `Winter Jackets`) and sizes (e.g., `S`, `M`, `L`, `Twin`).
4. **North Docks (Centres)**: Register north-shore docks.
5. **South Lanterns (Shelters)**: Register south-shore shelters and add `(supply, size)` pairs with a **Need limit** and **On hand** count. Whenever stock falls below the limit, the lantern lights up on the chart and dispatches an Amazon SNS alert.
6. **Boats on the Water**: Launch stock batches at any dock; boats appear on the water immediately with counts on their hulls.
7. **Volunteers & Alerts**: Register volunteers and optionally subscribe their contact directly to SNS alerts.

### Option B: Using the REST API (`curl`)

```bash
# 1. Configure reservation expiry time (required before claiming)
curl -X PUT http://127.0.0.1:8000/api/settings \
  -H "Content-Type: application/json" \
  -d '{"harbour_name":"Harbour North","reservation_expiry_seconds":30}'

# 2. Create a category and size
curl -X POST http://127.0.0.1:8000/api/categories \
  -H "Content-Type: application/json" \
  -d '{"name":"Winter Jackets","unit":"coats"}'

curl -X POST http://127.0.0.1:8000/api/sizes \
  -H "Content-Type: application/json" \
  -d '{"name":"L","label":"Large","sort_order":1}'

# 3. Create a donation centre, shelter (with threshold), volunteer, and stock boat
# Use the returned IDs in subsequent requests:
curl -X POST http://127.0.0.1:8000/api/centres \
  -H "Content-Type: application/json" \
  -d '{"name":"North Pier","pier_code":"PIER-1"}'

curl -X POST http://127.0.0.1:8000/api/shelters \
  -H "Content-Type: application/json" \
  -d '{"name":"South Haven","berth_code":"B-1","thresholds":{"<CAT_ID>::<SIZE_ID>":10},"stock":{"<CAT_ID>::<SIZE_ID>":4}}'

curl -X POST http://127.0.0.1:8000/api/batches \
  -H "Content-Type: application/json" \
  -d '{"centre_id":"<CENTRE_ID>","category_id":"<CAT_ID>","size_id":"<SIZE_ID>","boat_name":"MV Frost","quantity":12}'
```

---

## Deploying to AWS (SAM)

Use `template.yaml` to deploy the DynamoDB table, Inventory Lambda (including the scheduled EventBridge expiry sweep), and SNS topic:

```bash
sam build
sam deploy --guided
```

Then configure the FastAPI backend `.env` with `USE_LOCAL_AWS_MOCK=false`, `INVENTORY_EXECUTION_MODE=aws_lambda`, `INVENTORY_LAMBDA_NAME=moor-inventory-lambda`, `DYNAMODB_TABLE_NAME=<stack-table>`, and `SNS_TOPIC_ARN=<stack-topic-arn>`.
