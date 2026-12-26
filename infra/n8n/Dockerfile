# n8n with the HomeTech workflows, knowledge base and bootstrap baked in.
# Build context: repository root (see infra/docker-compose.dev.yml and .github/workflows/release.yml).
FROM n8nio/n8n:2.50.19

COPY --chown=node:node n8n/workflows/ /opt/hometech/workflows/
COPY --chown=node:node n8n/kb/ /opt/hometech/kb/
COPY --chown=node:node infra/n8n/bootstrap.mjs infra/n8n/entrypoint.sh /opt/hometech/

USER node
ENTRYPOINT ["tini", "--", "sh", "/opt/hometech/entrypoint.sh"]
