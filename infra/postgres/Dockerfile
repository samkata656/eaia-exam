# Postgres 17 + pgvector, with first-boot init scripts baked in
# (Portainer git stacks can't bind-mount files from the repo, so we bake them into the image.)
FROM pgvector/pgvector:0.8.7-pg17-trixie
COPY init/ /docker-entrypoint-initdb.d/
