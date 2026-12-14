# syntax=docker/dockerfile:1
# Targets:
#   api            FastAPI (no IFC libraries)
#   worker         local / ECS worker with IfcOpenShell
#   worker-lambda  AWS Lambda container image (SQS trigger)

FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1
WORKDIR /app
RUN useradd --create-home --uid 10001 app

FROM base AS api
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY . .
USER app
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/v1/health').status==200 else 1)"
ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["api"]

FROM base AS worker
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgomp1 libgl1 \
 && rm -rf /var/lib/apt/lists/*
COPY requirements.txt requirements-worker.txt ./
RUN pip install -r requirements-worker.txt
COPY . .
USER app
ENTRYPOINT ["sh", "/app/docker-entrypoint.sh"]
CMD ["worker"]

FROM public.ecr.aws/lambda/python:3.12 AS worker-lambda
COPY requirements.txt requirements-worker.txt ./
RUN pip install -r requirements-worker.txt
COPY app ${LAMBDA_TASK_ROOT}/app
CMD ["app.worker.lambda_handler.handler"]
