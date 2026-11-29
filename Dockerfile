FROM node:22-alpine AS runtime
WORKDIR /app
COPY package*.json ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund
COPY LICENSE README.md tsconfig.json ./
COPY src ./src
COPY skills ./skills
RUN npm install --ignore-scripts && npm run build && addgroup -S sau && adduser -S sau -G sau
USER sau
ENTRYPOINT ["node", "/app/dist/index.js"]
CMD ["--help"]
