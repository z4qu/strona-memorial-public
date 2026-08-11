FROM node:20-alpine

WORKDIR /app

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    DATA_DIR=/app/data

COPY package*.json ./
RUN npm install --omit=dev && npm cache clean --force

COPY server.js worker.js ./

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3001

CMD ["npm", "start"]
