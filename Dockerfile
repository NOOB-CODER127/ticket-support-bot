FROM node:24-slim

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm install --omit=dev && npm cache clean --force

COPY src ./src

ENV NODE_ENV=production
ENV DATA_DIR=/app/data

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD kill -0 1 || exit 1

CMD ["sh", "-c", "if [ \"$DEPLOY_COMMANDS\" = \"true\" ]; then node src/deploy.js; fi && exec node src/index.js"]
