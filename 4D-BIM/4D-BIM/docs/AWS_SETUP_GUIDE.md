# 4D BIM Dashboard – AWS Setup and Deployment Guide

| | |
|---|---|
| Region | `ap-south-1` (Mumbai) |
| Environments | `dev`, `production` (same steps, different names and sizes) |
| Naming | `bim4d-<env>-<resource>`, e.g. `bim4d-prod-jobs` |
| Related | `PROJECT_WORKFLOW.md` (what the system does), `../architecture.md` (technical design) |

The application code is the same as in local Docker. On AWS only the drivers change (`STORAGE_DRIVER=s3`, `QUEUE_DRIVER=sqs`, `ANALYTICS_DRIVER=quicksight`) and credentials come from **IAM roles** – no access keys anywhere.

---

## 1. Target architecture

```mermaid
flowchart TB
  User((Users)) -->|HTTPS| R53[Route 53<br/>4dbim.example.com]
  R53 --> ALB[Application Load Balancer<br/>ACM certificate]

  subgraph VPC["VPC (2 Availability Zones)"]
    subgraph Pub["Public subnets"]
      ALB
      NAT[NAT Gateway]
    end
    subgraph App["Private app subnets"]
      EC2[EC2: Docker<br/>frontend :3000<br/>backend :8000]
      LMB[Lambda worker<br/>container image]
    end
    subgraph Data["Private data subnets"]
      RDS[(RDS PostgreSQL)]
      RED[(ElastiCache Redis)]
    end
  end

  ALB -->|/api/*| EC2
  ALB -->|everything else| EC2
  EC2 --> RDS
  EC2 --> RED
  EC2 -->|presigned URLs, files| S3[(S3 bucket)]
  EC2 -->|SendMessage| SQS[[SQS bim4d-jobs + DLQ]]
  SQS -->|event source mapping| LMB
  LMB --> RDS
  LMB --> S3
  LMB -->|CreateIngestion| QS[QuickSight]
  EVB[EventBridge Scheduler<br/>daily] --> SQS
  S3 --> GLUE[Glue Data Catalog] --> ATH[Athena] --> QS
  EC2 -->|GenerateEmbedUrl| QS
  User -. iframe .-> QS
  User -. presigned PUT/GET .-> S3
  ECR[(ECR images)] --> EC2
  ECR --> LMB
  SSM[SSM Parameter Store /<br/>Secrets Manager] --> EC2
  SSM --> LMB
  CW[CloudWatch Logs + Alarms]
```

| Service | Purpose |
|---|---|
| EC2 (+ ALB, ACM, Route 53) | Runs the website: Next.js frontend and FastAPI backend in Docker |
| S3 | All files: uploads, generated 3D models, reporting Parquet, Athena results |
| RDS PostgreSQL | Application database |
| ElastiCache (Redis) | Login rate limits, logged-out tokens |
| SQS (+ dead-letter queue) | Job queue between API and worker |
| Lambda (container image) | Worker: IFC → 3D model, reporting export |
| ECR | Docker images |
| Glue Data Catalog + Athena | Table definitions and SQL over the Parquet files |
| QuickSight | Reporting dashboard, embedded in the website |
| EventBridge Scheduler | Daily reporting export |
| SSM Parameter Store / Secrets Manager | Passwords, JWT secret, database URL |
| CloudWatch | Logs, metrics, alarms |
| IAM | Roles for EC2, Lambda, QuickSight |

---

## 2. Order of setup

1. Network (VPC, subnets, security groups)
2. S3 bucket
3. RDS PostgreSQL and ElastiCache Redis
4. Secrets in SSM Parameter Store
5. SQS queue and dead-letter queue
6. ECR repositories and images
7. IAM roles
8. Lambda worker
9. EC2 + ALB (website)
10. Glue database and Athena workgroup
11. QuickSight (datasets, dashboard, embedding)
12. EventBridge daily export
13. CloudWatch alarms
14. Verification

Infrastructure should be written as code (AWS CDK in Python, folder `infra/`) once the manual steps below are agreed; the guide describes each resource so it can be created by console, CLI or CDK.

---

## 3. Network

| Item | Setting |
|---|---|
| VPC | `10.20.0.0/16`, DNS hostnames on |
| Subnets | 2 public, 2 private-app, 2 private-data (one of each per AZ) |
| NAT Gateway | 1 (dev) or 2 (production, one per AZ) – needed by EC2 / Lambda to reach AWS APIs (SQS, QuickSight, ECR, SSM) |
| S3 Gateway Endpoint | Attached to private route tables (free, keeps S3 traffic inside AWS) |

Security groups:

| Group | Inbound | Used by |
|---|---|---|
| `sg-alb` | 443, 80 from `0.0.0.0/0` | ALB |
| `sg-app` | 3000, 8000 from `sg-alb` | EC2 |
| `sg-worker` | none | Lambda |
| `sg-db` | 5432 from `sg-app`, `sg-worker` | RDS |
| `sg-redis` | 6379 from `sg-app` | ElastiCache |

No SSH port is opened; administrators connect to EC2 with **SSM Session Manager**.

---

## 4. S3 bucket

Bucket: `bim4d-prod-data-<account-id>` in `ap-south-1`.

| Setting | Value |
|---|---|
| Block Public Access | All four options **on** |
| Default encryption | SSE-S3 (or SSE-KMS) |
| Versioning | On (protects against accidental overwrite) |
| Object ownership | Bucket owner enforced |
| Lifecycle | Abort incomplete multipart uploads after 7 days; expire `_athena-results/` after 30 days |

Folder layout (created automatically by the application):

```
<construction>/ifc/  <construction>/schedule/  <construction>/progress/  <construction>/processed/v<n>/
_analytics/tasks/  _analytics/elements/  _analytics/status_daily/
_athena-results/
```

CORS (the browser uploads files directly to S3 with presigned URLs and downloads the 3D model):

```json
[
  {
    "AllowedOrigins": ["https://4dbim.example.com"],
    "AllowedMethods": ["PUT", "GET", "HEAD"],
    "AllowedHeaders": ["Content-Type"],
    "ExposeHeaders": ["ETag"],
    "MaxAgeSeconds": 3000
  }
]
```

To move the local sample data: `aws s3 sync ./data/construction1 s3://bim4d-prod-data-<account-id>/construction1 --exclude "processed/*"`, then run the seed command once (section 9.6).

---

## 5. Database and Redis

**RDS PostgreSQL**

| Setting | dev | production |
|---|---|---|
| Engine | PostgreSQL 16 | PostgreSQL 16 |
| Class | `db.t4g.small` | `db.t4g.medium` or larger, **Multi-AZ** |
| Storage | 20 GB gp3, autoscaling | 50 GB gp3, autoscaling |
| Subnets / SG | private-data / `sg-db` | same |
| Public access | No | No |
| Encryption, backups | On, 7 days | On, 14–30 days, deletion protection on |
| Database / user | `bim4d` / `bim4d_app` | same |

Tables are created by the application on start (`alembic upgrade head`); no manual SQL is needed.

**ElastiCache**: Redis OSS / Valkey, `cache.t4g.micro`, private-data subnets, `sg-redis`, encryption in transit on → `REDIS_URL=rediss://<endpoint>:6379/0`.

---

## 6. Secrets (SSM Parameter Store)

Store every setting under one path; secrets as **SecureString**:

| Parameter | Type | Example |
|---|---|---|
| `/bim4d/prod/APP_ENV` | String | `production` |
| `/bim4d/prod/DATABASE_URL` | SecureString | `postgresql+psycopg://bim4d_app:<pw>@<rds-endpoint>:5432/bim4d` |
| `/bim4d/prod/REDIS_URL` | SecureString | `rediss://<redis-endpoint>:6379/0` |
| `/bim4d/prod/JWT_SECRET` | SecureString | 64 random characters |
| `/bim4d/prod/ADMIN_EMAIL` / `ADMIN_PASSWORD` | String / SecureString | first admin (change password after first login) |
| `/bim4d/prod/S3_BUCKET` | String | `bim4d-prod-data-<account-id>` |
| `/bim4d/prod/SQS_QUEUE_URL` | String | `https://sqs.ap-south-1.amazonaws.com/<acc>/bim4d-prod-jobs` |
| `/bim4d/prod/QUICKSIGHT_*` | String | account id, dashboard id, dataset ids |
| other non-secret settings | String | see section 15 |

At start the EC2 host (and the Lambda deploy step) turns this path into the environment file the containers read:

```bash
aws ssm get-parameters-by-path --path /bim4d/prod/ --with-decryption --recursive \
  --query "Parameters[].[Name,Value]" --output text \
  | sed -E 's#^/bim4d/prod/##; s#\t#=#' > /opt/bim4d/backend.env
chmod 600 /opt/bim4d/backend.env
```

---

## 7. SQS queue

| Queue | Setting |
|---|---|
| `bim4d-prod-jobs-dlq` | Message retention 14 days |
| `bim4d-prod-jobs` | Standard queue; **visibility timeout ≥ 6 × Lambda timeout** (e.g. 5400 s for a 15-min Lambda); redrive to DLQ after 3 receives; SSE on |

Message body sent by the API: `{"job_id": "<id>"}`. The job's details, status, attempts and errors are in the `jobs` table, so the queue only carries the id.

---

## 8. Container images (ECR)

Repositories: `bim4d-backend`, `bim4d-worker-lambda`, `bim4d-frontend`.

```bash
ACC=<account-id>; REG=ap-south-1; ECR=$ACC.dkr.ecr.$REG.amazonaws.com
aws ecr get-login-password --region $REG | docker login --username AWS --password-stdin $ECR

docker build -t $ECR/bim4d-backend:api        --target api           backend
docker build -t $ECR/bim4d-backend:worker     --target worker        backend   # ECS option
docker build -t $ECR/bim4d-worker-lambda:latest --target worker-lambda backend
docker build -t $ECR/bim4d-frontend:latest    --build-arg BACKEND_INTERNAL_URL=http://backend:8000 frontend

docker push $ECR/bim4d-backend:api
docker push $ECR/bim4d-worker-lambda:latest
docker push $ECR/bim4d-frontend:latest
```

Use a version tag (git commit) in addition to `latest` so a deployment can be rolled back.

---

## 9. IAM roles

Least privilege, scoped to our resources. Replace `<acc>`, bucket and queue names.

### 9.1 `bim4d-prod-app-role` (EC2 instance profile – website)

Managed policy: `AmazonSSMManagedInstanceCore` (Session Manager) and `CloudWatchAgentServerPolicy`. Inline:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "Files", "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::bim4d-prod-data-<acc>", "arn:aws:s3:::bim4d-prod-data-<acc>/*"] },
    { "Sid": "Queue", "Effect": "Allow", "Action": ["sqs:SendMessage"],
      "Resource": "arn:aws:sqs:ap-south-1:<acc>:bim4d-prod-jobs" },
    { "Sid": "Config", "Effect": "Allow", "Action": ["ssm:GetParametersByPath", "ssm:GetParameters"],
      "Resource": "arn:aws:ssm:ap-south-1:<acc>:parameter/bim4d/prod/*" },
    { "Sid": "Images", "Effect": "Allow",
      "Action": ["ecr:GetAuthorizationToken", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer"], "Resource": "*" },
    { "Sid": "Embed", "Effect": "Allow",
      "Action": ["quicksight:GenerateEmbedUrlForAnonymousUser"],
      "Resource": ["arn:aws:quicksight:ap-south-1:<acc>:namespace/default",
                   "arn:aws:quicksight:ap-south-1:<acc>:dashboard/<dashboard-id>"] }
  ]
}
```

### 9.2 `bim4d-prod-worker-role` (Lambda execution role)

Managed: `AWSLambdaVPCAccessExecutionRole`, `AWSLambdaSQSQueueExecutionRole`. Inline:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    { "Sid": "Files", "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:ListBucket"],
      "Resource": ["arn:aws:s3:::bim4d-prod-data-<acc>", "arn:aws:s3:::bim4d-prod-data-<acc>/*"] },
    { "Sid": "RequeueRetry", "Effect": "Allow", "Action": ["sqs:SendMessage"],
      "Resource": "arn:aws:sqs:ap-south-1:<acc>:bim4d-prod-jobs" },
    { "Sid": "Refresh", "Effect": "Allow", "Action": ["quicksight:CreateIngestion", "quicksight:DescribeIngestion"],
      "Resource": "arn:aws:quicksight:ap-south-1:<acc>:dataset/*" },
    { "Sid": "Partitions", "Effect": "Allow",
      "Action": ["athena:StartQueryExecution", "athena:GetQueryExecution",
                 "glue:GetTable", "glue:GetPartition", "glue:BatchCreatePartition", "glue:CreatePartition"],
      "Resource": ["arn:aws:athena:ap-south-1:<acc>:workgroup/bim4d",
                   "arn:aws:glue:ap-south-1:<acc>:catalog",
                   "arn:aws:glue:ap-south-1:<acc>:database/bim4d",
                   "arn:aws:glue:ap-south-1:<acc>:table/bim4d/*"] }
  ]
}
```

### 9.3 QuickSight service role

In QuickSight → *Manage QuickSight* → *Security & permissions*: allow **Amazon Athena** and **Amazon S3** for bucket `bim4d-prod-data-<acc>` (read `_analytics/`, write `_athena-results/`).

---

## 10. Lambda worker

### 10.1 What the Lambda code does

The Lambda is the same Python worker that runs locally (`backend/app/worker/`), packaged as a container image (`--target worker-lambda`, handler `app.worker.lambda_handler.handler`).

```mermaid
sequenceDiagram
  participant API as Website API (EC2)
  participant DB as RDS
  participant Q as SQS
  participant L as Lambda worker
  participant S3
  participant QS as QuickSight

  API->>DB: insert job (process_model / export_analytics)
  API->>Q: {"job_id": "..."}
  Q->>L: event (batch size 1)
  L->>DB: lock job, status = running
  alt process_model
    L->>S3: download <construction>/ifc/<file>.ifc to /tmp
    L->>L: IfcOpenShell: elements, TaskCodes, geometry → model.glb
    L->>S3: put processed/v<n>/model.glb, elements.json
    L->>DB: insert elements + task codes, model version ready + active
  else export_analytics
    L->>DB: read tasks, progress, elements
    L->>L: same status rules as website
    L->>S3: put _analytics/*.parquet
    L->>QS: CreateIngestion (each dataset)
  end
  L->>DB: job done (or failed → retry with delay, then DLQ / failed)
```

Retries: up to 3 attempts with growing delay (re-sent to SQS); bad input (invalid IFC) fails at once with a readable error shown on the Uploads page.

### 10.2 Configuration

| Setting | Value |
|---|---|
| Package | Container image `bim4d-worker-lambda:<tag>` |
| Architecture | x86_64 |
| Memory | 3008 MB (start); up to 10240 MB for big models |
| Ephemeral storage `/tmp` | 4096 MB (up to 10240 MB) – holds the IFC and GLB while processing |
| Timeout | 900 s (standard Lambda maximum) |
| VPC | private-app subnets, `sg-worker` (to reach RDS) |
| Environment | same keys as the backend env file (section 15), from SSM at deploy time |
| Trigger | SQS `bim4d-prod-jobs`, batch size 1, maximum concurrency e.g. 5 |
| Reserved concurrency | e.g. 10 (protects the database) |

### 10.3 Large models (longer than 15 minutes)

| Option | When | How |
|---|---|---|
| **Lambda Managed Instances** | Jobs up to 90 minutes | Since Sept 2026 Lambda functions on Managed Instances can run up to 90 min for asynchronous and event-source (SQS) invocations. Same image and handler; set timeout up to 5400 s and SQS visibility timeout accordingly. |
| **ECS Fargate** | No time limit / very large IFC | Same backend image `--target worker`, command `ecs-worker` (long-polls SQS). Set `WORKER_RUNTIME=ecs`. |

AWS Glue jobs are **not** used for this: Glue is a Spark/ETL service for tabular data and does not suit IfcOpenShell geometry processing. Only the Glue **Data Catalog** is used (section 12).

### 10.4 Deploy / update

```bash
aws lambda update-function-code --function-name bim4d-prod-worker \
  --image-uri <acc>.dkr.ecr.ap-south-1.amazonaws.com/bim4d-worker-lambda:<tag>
```

---

## 11. Website on EC2

### 11.1 Instance

| Setting | Value |
|---|---|
| AMI | Amazon Linux 2023 |
| Type | `t3.large` (2 vCPU, 8 GB) to start |
| Subnet / SG | private-app / `sg-app` |
| IAM instance profile | `bim4d-prod-app-role` |
| Disk | 30 GB gp3, encrypted |
| Access | SSM Session Manager (no SSH key, no public IP) |

Install Docker:

```bash
sudo dnf install -y docker
sudo systemctl enable --now docker
sudo mkdir -p /usr/local/lib/docker/cli-plugins
sudo curl -SL https://github.com/docker/compose/releases/latest/download/docker-compose-linux-x86_64 \
  -o /usr/local/lib/docker/cli-plugins/docker-compose && sudo chmod +x /usr/local/lib/docker/cli-plugins/docker-compose
```

### 11.2 Production compose file (`/opt/bim4d/docker-compose.prod.yml`)

On AWS the database, Redis, queue and worker are managed services, so EC2 runs only two containers:

```yaml
name: 4d-bim
services:
  backend:
    image: <acc>.dkr.ecr.ap-south-1.amazonaws.com/bim4d-backend:<tag>
    env_file: /opt/bim4d/backend.env
    environment:
      WEB_CONCURRENCY: "4"
      SEED_ON_START: "false"
    ports: ["8000:8000"]
    restart: always
    logging:
      driver: awslogs
      options: { awslogs-region: ap-south-1, awslogs-group: /bim4d/prod/backend, awslogs-create-group: "true" }
  frontend:
    image: <acc>.dkr.ecr.ap-south-1.amazonaws.com/bim4d-frontend:<tag>
    environment:
      BACKEND_INTERNAL_URL: http://backend:8000
    ports: ["3000:3000"]
    depends_on: [backend]
    restart: always
    logging:
      driver: awslogs
      options: { awslogs-region: ap-south-1, awslogs-group: /bim4d/prod/frontend, awslogs-create-group: "true" }
```

### 11.3 Start on boot (`/etc/systemd/system/bim4d.service`)

```ini
[Unit]
Description=4D BIM website
After=docker.service
Requires=docker.service

[Service]
Type=oneshot
RemainAfterExit=yes
WorkingDirectory=/opt/bim4d
ExecStartPre=/opt/bim4d/render-env.sh
ExecStartPre=/bin/sh -c 'aws ecr get-login-password --region ap-south-1 | docker login --username AWS --password-stdin <acc>.dkr.ecr.ap-south-1.amazonaws.com'
ExecStart=/usr/bin/docker compose -f docker-compose.prod.yml up -d
ExecStop=/usr/bin/docker compose -f docker-compose.prod.yml down

[Install]
WantedBy=multi-user.target
```

`render-env.sh` contains the SSM command from section 6. Then `sudo systemctl enable --now bim4d`.

On every start the backend container runs the database migrations and creates the admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if missing.

### 11.4 Load balancer, HTTPS and domain

| Item | Setting |
|---|---|
| ACM certificate | `4dbim.example.com` in `ap-south-1`, DNS validation |
| Target group `tg-backend` | HTTP 8000, health check `/api/v1/health` |
| Target group `tg-frontend` | HTTP 3000, health check `/login` |
| Listener 443 | Rule 1: path `/api/*` → `tg-backend`; default → `tg-frontend` |
| Listener 80 | Redirect to 443 |
| Idle timeout | 300 s |
| Route 53 | Alias `4dbim.example.com` → ALB |

Browser and API share one domain, so session cookies work and no CORS is needed for the API. Large files are uploaded by the browser **directly to S3** with presigned URLs (they never pass through EC2).

### 11.5 Updating the website

```bash
# on EC2 (Session Manager)
cd /opt/bim4d && sed -i 's/:<old-tag>/:<new-tag>/' docker-compose.prod.yml
docker compose -f docker-compose.prod.yml pull && docker compose -f docker-compose.prod.yml up -d
```

### 11.6 First data load (optional)

After syncing a construction folder to S3 (section 4): `docker compose -f docker-compose.prod.yml exec backend python -m app.cli seed-folder`.

---

## 12. Glue Data Catalog and Athena

Athena workgroup `bim4d`, query result location `s3://bim4d-prod-data-<acc>/_athena-results/`, Athena engine v3.

```sql
CREATE DATABASE IF NOT EXISTS bim4d;

CREATE EXTERNAL TABLE bim4d.tasks (
  task_code string, task_name string, wbs string, contractor string,
  planned_start date, planned_end date, baseline_start date, baseline_end date,
  planned_cost double, in_current_schedule boolean,
  status string, percent_complete double, planned_percent double, actual_cost double, as_of date)
PARTITIONED BY (construction string)
STORED AS PARQUET
LOCATION 's3://bim4d-prod-data-<acc>/_analytics/tasks/';

CREATE EXTERNAL TABLE bim4d.elements (
  global_id string, ifc_class string, name string, level string, task_codes string)
PARTITIONED BY (construction string)
STORED AS PARQUET
LOCATION 's3://bim4d-prod-data-<acc>/_analytics/elements/';

CREATE EXTERNAL TABLE bim4d.status_daily (
  global_id string, level string, status string, percent_complete double)
PARTITIONED BY (construction string, `date` date)
STORED AS PARQUET
LOCATION 's3://bim4d-prod-data-<acc>/_analytics/status_daily/';
```

The partition values (`construction`, `date`) come from the folder names (`construction=construction1/date=2026-11-18/`). After writing new files, the export job registers the new partitions (`ALTER TABLE … ADD IF NOT EXISTS PARTITION`) so Athena and QuickSight see them immediately; a daily Glue crawler is an alternative.

Useful views for QuickSight:

```sql
CREATE OR REPLACE VIEW bim4d.v_delayed AS
SELECT construction, task_code, task_name, contractor, planned_end, status, percent_complete,
       date_diff('day', planned_end, as_of) AS days_late
FROM bim4d.tasks
WHERE status IN ('delayed', 'stalled', 'late_start') AND in_current_schedule;

CREATE OR REPLACE VIEW bim4d.v_progress_by_level AS
SELECT construction, "date", level, status, count(*) AS elements
FROM bim4d.status_daily GROUP BY construction, "date", level, status;
```

---

## 13. QuickSight setup

### 13.1 Account

1. Sign up for **QuickSight Enterprise edition** (needed for embedding and row-level security), identity region `ap-south-1`.
2. *Manage QuickSight → Security & permissions*: allow Athena and the S3 bucket (section 9.3).
3. *Manage QuickSight → Domains and embedding*: add `https://4dbim.example.com` (and the dev domain). The API call also passes up to three allowed domains.
4. Pricing: **anonymous embedding** (our users have no QuickSight accounts) requires **capacity (session) pricing**. Alternative: one shared Reader user with `QUICKSIGHT_EMBED_MODE=registered`. Choose before go-live.

### 13.2 Data source and datasets

| Dataset | Source | Mode | Row-level security |
|---|---|---|---|
| `bim4d-tasks` | Athena `bim4d.tasks` | SPICE | tag `construction` → column `construction` |
| `bim4d-status-daily` | Athena `bim4d.status_daily` (+ join `elements` if needed) | SPICE (incremental on `date`) | same |
| `bim4d-delayed` | Athena view `bim4d.v_delayed` | SPICE | same |

Steps: *Datasets → New → Athena* (workgroup `bim4d`) → select table → *Import to SPICE* → *Row-level security → Tag-based rules*: key `construction`, column `construction` → *Activate*. Note each dataset ID (from the URL or `aws quicksight list-data-sets`).

Add a daily scheduled refresh as a backup to the API-triggered refresh. If refreshes must happen more often than the SPICE limits allow, switch the dataset to **Direct Query** on Athena.

### 13.3 Dashboard

Create an analysis with these sheets, then *Publish* as dashboard `bim4d-dashboard`:

| Sheet | Visuals |
|---|---|
| Overview | KPIs: % complete, planned %, variance, tasks completed / delayed / stalled; planned vs earned vs actual cost (SPI, CPI) |
| Progress | S-curve (planned vs actual % by week), elements by floor and status (stacked bar), status donut |
| Schedule | Table / Gantt-style bar chart: task, planned start-end, actual start-end, status, % |
| Delays | Delayed and stalled activities: days late, contractor, last remark; trend of delayed count over time |

Parameter `asOfDate` (date) with a filter on `status_daily.date` and `tasks.as_of`; the website sets it when the user changes the date. Note the **dashboard ID**.

### 13.4 How the website shows it

1. User opens *Dashboard → QuickSight* in our site (already signed in with our login).
2. Backend (EC2 role) calls `GenerateEmbedUrlForAnonymousUser` with the dashboard ARN and session tag `construction=<code>`.
3. Browser loads the short-lived URL with the QuickSight Embedding SDK in an iframe; row-level security shows only that construction.
4. Changing the date on the page sets the `asOfDate` parameter.

Settings in the environment: `ANALYTICS_DRIVER=quicksight`, `QUICKSIGHT_ACCOUNT_ID`, `QUICKSIGHT_DASHBOARD_ID`, `QUICKSIGHT_DATASET_IDS` (comma separated), `QUICKSIGHT_EMBED_MODE=anonymous`, `QUICKSIGHT_NAMESPACE=default`.

---

## 14. Sync between the site database and QuickSight

| Trigger | What runs |
|---|---|
| Admin confirms a schedule or progress import | API queues `export_analytics` for that construction |
| A new model version finishes processing | Worker queues `export_analytics` |
| Every day at 00:30 IST | EventBridge Scheduler sends an "export all constructions" message to SQS (statuses such as *stalled* / *delayed* change with the date even without uploads, and the daily snapshot builds the history) |

`export_analytics` = read the database → apply the status rules → write Parquet to `_analytics/` → register partitions → `CreateIngestion` for each dataset → QuickSight shows the new numbers a few minutes later.

EventBridge Scheduler: schedule `bim4d-prod-daily-export`, cron `30 0 * * ? *`, time zone `Asia/Kolkata`, target SQS `bim4d-prod-jobs`, role allowed `sqs:SendMessage`.

---

## 15. Production environment settings

```
APP_ENV=production
APP_TIMEZONE=Asia/Kolkata
LOG_LEVEL=INFO
LOG_FORMAT=json
API_DOCS_ENABLED=false
CORS_ORIGINS=https://4dbim.example.com
DATABASE_URL=<from SSM>
REDIS_URL=<from SSM>
JWT_SECRET=<from SSM>
COOKIE_SECURE=true
COOKIE_SAMESITE=strict
ADMIN_EMAIL=<from SSM>
ADMIN_PASSWORD=<from SSM>
STORAGE_DRIVER=s3
QUEUE_DRIVER=sqs
ANALYTICS_DRIVER=quicksight
SEED_ON_START=false
AWS_REGION=ap-south-1
S3_BUCKET=bim4d-prod-data-<acc>
S3_PRESIGN_SECONDS=900
SQS_QUEUE_URL=https://sqs.ap-south-1.amazonaws.com/<acc>/bim4d-prod-jobs
WORKER_RUNTIME=lambda
QUICKSIGHT_ACCOUNT_ID=<acc>
QUICKSIGHT_DASHBOARD_ID=<dashboard-id>
QUICKSIGHT_DATASET_IDS=<tasks-id>,<status-daily-id>,<delayed-id>
QUICKSIGHT_EMBED_MODE=anonymous
MAX_IFC_MB=500
MAX_SCHEDULE_MB=20
MAX_PROGRESS_MB=20
DEFAULT_STALL_DAYS=7
```

No `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`: the SDK uses the EC2 / Lambda role automatically.

---

## 16. Monitoring

| Alarm | Condition |
|---|---|
| ALB 5xx | > 5 in 5 minutes |
| Target health | any unhealthy target |
| SQS DLQ | `ApproximateNumberOfMessagesVisible` > 0 |
| Lambda | errors > 0, duration near timeout |
| RDS | CPU > 80 %, free storage < 20 % |
| EC2 | status check failed |

Logs: CloudWatch groups `/bim4d/prod/backend`, `/bim4d/prod/frontend`, `/aws/lambda/bim4d-prod-worker`. Every API response and log line carries a `request_id`; jobs log `job_id`.

---

## 17. Go-live checklist

- [ ] `https://4dbim.example.com/api/v1/ready` returns database, redis and storage `ok`
- [ ] Admin can sign in; change the initial admin password; create a viewer account
- [ ] Create a construction, upload the sample IFC → model version becomes *ready* (Lambda log shows `model_ready`)
- [ ] Upload schedule and progress → previews correct → confirm
- [ ] 4D viewer shows colors; clicking an element shows details; timeline works
- [ ] Files appear under the construction folder in S3; uploads work from the browser (S3 CORS)
- [ ] `_analytics/` Parquet files appear; Athena `SELECT * FROM bim4d.tasks LIMIT 10` works
- [ ] QuickSight datasets refresh after an import; dashboard opens inside the site and shows only the opened construction
- [ ] Daily export ran (check the schedule and CloudWatch)
- [ ] Alarms created and notification email confirmed
- [ ] RDS backups and S3 versioning on; no public S3 access; no SSH open
