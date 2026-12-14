#
# eval_dashboard image: Node 22 (API server + built UI + docs) and Python 3.12 with eval_project's
# environment (evalkit + its vendored lm-evaluation-harness), so evaluations run inside the container.
#
# Build through docker compose (it passes the two named build contexts):
#   docker compose build
# or by hand from the eval_dashboard folder:
#   docker build -f docker/Dockerfile --build-context evalproject=../eval_project \
#     --build-context npmcache=.tools/npm-cache -t eval-dashboard .
#
# The build needs NO internet once the base images are local (scripts/docker-images.sh pull/load):
#   npm packages come from .tools/npm-cache (scripts/offline-npm-cache.mjs), Python packages from
#   eval_project's wheels/ (bind-mounted, so they never end up in an image layer).
# Only eval_project's Python sources are copied in; its data, configs and tasks come from the
# eval_project folder mounted at runtime (/workspace/eval_project, read-only).
# (No "# syntax=" line on purpose: the frontend built into BuildKit is used, nothing is pulled.)

ARG NODE_IMAGE=node:22-bookworm-slim
ARG PYTHON_IMAGE=python:3.12-slim-bookworm

# ---------------------------------------------------------------- web UI
FROM ${NODE_IMAGE} AS client
WORKDIR /src/client
COPY client/package.json client/package-lock.json ./
RUN --mount=type=bind,from=npmcache,target=/npm-cache,rw \
    npm ci --prefer-offline --cache /npm-cache --no-audit --no-fund
COPY client/ ./
RUN npm run build

# ---------------------------------------------------------------- server dependencies
FROM ${NODE_IMAGE} AS server-deps
WORKDIR /src/server
COPY server/package.json server/package-lock.json ./
RUN --mount=type=bind,from=npmcache,target=/npm-cache,rw \
    npm ci --omit=dev --prefer-offline --cache /npm-cache --no-audit --no-fund

FROM ${NODE_IMAGE} AS node

# ---------------------------------------------------------------- runtime
FROM ${PYTHON_IMAGE}
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1
COPY --from=node /usr/local/bin/node /usr/local/bin/node

# eval_project's Python environment, installed offline from its own wheels (bind-mounted, no internet).
# HF_LOCAL=1 also installs torch 2.10 CPU (eval_project's wheels/torch) and accelerate / peft for lm-eval's
# in-process `hf` backend; leave it at 0 when models are served by vLLM (the usual case).
ARG HF_LOCAL=0
RUN --mount=type=bind,from=evalproject,source=requirements,target=/ek/requirements \
    --mount=type=bind,from=evalproject,source=wheels,target=/ek/wheels \
    pip install --no-cache-dir --no-index \
      --find-links /ek/wheels/manylinux_x86_64 --find-links /ek/wheels/common \
      -r /ek/requirements/base.txt \
 && if [ "$HF_LOCAL" = "1" ]; then \
      pip install --no-cache-dir --no-index --find-links /ek/wheels/torch \
        --find-links /ek/wheels/manylinux_x86_64 --find-links /ek/wheels/common \
        -c /ek/requirements/base.txt "torch==2.10.0+cpu" \
      && pip install --no-cache-dir --no-index --no-deps --find-links /ek/wheels/common \
        --find-links /ek/wheels/manylinux_x86_64 -r /ek/requirements/hf-local.txt; \
    fi

# lm_eval and evalkit as editable installs pointing at /workspace/eval_project: at runtime the mounted
# eval_project replaces these copies, so the code always matches the mounted folder (lm_eval needs its
# package metadata, which lives in site-packages)
COPY --from=evalproject lm-evaluation-harness /workspace/eval_project/lm-evaluation-harness
COPY --from=evalproject pyproject.toml /workspace/eval_project/pyproject.toml
COPY --from=evalproject src /workspace/eval_project/src
RUN pip install --no-cache-dir --no-index --no-deps --no-build-isolation \
      -e /workspace/eval_project/lm-evaluation-harness -e /workspace/eval_project \
 && python -c "import lm_eval, evalkit; print('lm_eval', lm_eval.__version__)"

# the dashboard
WORKDIR /app
COPY server/ /app/server/
COPY --from=server-deps /src/server/node_modules /app/server/node_modules
COPY --from=client /src/client/dist /app/client/dist
COPY docs/ /app/docs/
COPY references/ /app/references/
COPY datasets/ /app/datasets/
COPY scripts/ /app/scripts/
COPY .env.example /app/.env.example

ENV NODE_ENV=production \
    PORT=4000 \
    MONGO_URI=mongodb://mongo:27017/eval_dashboard \
    EVAL_PROJECT=/workspace/eval_project \
    IMPORT_JOB_DIRS=/workspace/eval_project/outputs/jobs \
    PYTHON=python3

RUN useradd --create-home --uid 1000 evd \
 && mkdir -p /app/runtime /app/docs/papers \
 && chown -R evd:evd /app/runtime /app/datasets
USER evd
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/src/index.js"]
