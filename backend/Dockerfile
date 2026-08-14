FROM node:20-alpine

WORKDIR /app

COPY backend/package.json backend/package-lock.json* ./
RUN npm install --omit=dev

COPY backend/server.js ./
COPY frontend/404.html /frontend/404.html

ENV PORT=5050
EXPOSE 5050

USER node

CMD ["node", "server.js"]
