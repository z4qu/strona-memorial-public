FROM node:24-alpine

# Łatki bezpieczeństwa pakietów Alpine nowsze niż obraz bazowy
RUN apk upgrade --no-cache && npm install -g npm@latest && npm cache clean --force && rm -rf /root/.npm

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    DATA_DIR=/app/data

COPY package*.json ./
# npm jest potrzebny tylko do instalacji zależności — z obrazu końcowego usuwamy go (mniejsza powierzchnia ataku)
RUN npm ci --omit=dev && npm cache clean --force && rm -rf /root/.npm \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

COPY server.js worker.js ./
# Moduły turnieju 2027 (testy *.test.js są wykluczone przez .dockerignore)
COPY app ./app
COPY auth ./auth
COPY db ./db
COPY export ./export
COPY notify ./notify
COPY print ./print
COPY routes ./routes
COPY scripts ./scripts
COPY service ./service
COPY tournament ./tournament

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3001/vapid-public-key || exit 1

CMD ["node", "server.js"]
