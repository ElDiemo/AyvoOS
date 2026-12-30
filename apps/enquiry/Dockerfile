# AYVO website enquiry intake (ADR 0054): Node standard library only, no npm dependency.
# Build context: apps/enquiry. Runs unprivileged on a read-only filesystem; only /spool is writable.
FROM node:24.21.0-alpine@sha256:ebfe2f90462722a7a4de65e91990e97fe0d401c70e0e762c5b53302f905ec1c1
WORKDIR /app
COPY package.json ./
COPY src ./src
# The spool directory belongs to the unprivileged user; a new named volume copies this ownership.
RUN mkdir -p /spool && chown node:node /spool && chmod 0700 /spool \
	&& find /app -type d -exec chmod 0555 {} + && find /app -type f -exec chmod 0444 {} +
USER node
ENV NODE_ENV=production ENQUIRY_PORT=8081 ENQUIRY_SPOOL_DIR=/spool
EXPOSE 8081
HEALTHCHECK --interval=30s --timeout=3s --retries=3 --start-period=10s --start-interval=1s \
	CMD wget -q -O /dev/null http://127.0.0.1:8081/healthz || exit 1
CMD ["node", "src/main.mjs"]
